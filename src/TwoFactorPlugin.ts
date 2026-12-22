import {
  Plugin,
  Panel,
  AuthUser,
  AuthHookContext,
  KratosRequest,
  KratosReply,
  adminRoute,
  HttpError,
  TooManyRequestsError,
  sendError,
  getLogger,
  t,
  Action,
  FormBuilder,
  Textarea,
} from "@maxal_studio/kratosjs";

import en from "./lang/en";
import sq from "./lang/sq";
import type { EntityManager, EntitySchema } from "@mikro-orm/core";
import {
  createUserTwoFactorEntity,
  type IUserTwoFactor,
} from "./entities/UserTwoFactor";
import { Migration20260101000000CreateUserTwoFactor } from "./migrations/sql/Migration20260101000000CreateUserTwoFactor";
import { Migration20261215000000AddLastUsedStep } from "./migrations/sql/Migration20261215000000AddLastUsedStep";
import { Migration20261218000000AddRecoveryCodes } from "./migrations/sql/Migration20261218000000AddRecoveryCodes";
import { decryptSecret, encryptSecret, toKey } from "./secretBox";
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  looksLikeRecoveryCode,
} from "./recoveryCodes";
import {
  generateSecret,
  matchStep,
  buildOtpAuthUrl,
  buildQrDataUrl,
} from "./totp";
import { TwoFactorPage } from "./TwoFactorPage";

/** Older clients read `error`: answers keep it as a copy of `message` (KratosJs 4 error shape). */
const LEGACY = { legacyErrorField: true };

/** Answer an error in the panel's shape (`{ message, code, requestId }`, `formatError`). */
function fail(res: KratosReply, status: number, message: string, code: string): void {
  sendError(res, new HttpError(status, message, { code }), undefined, LEGACY);
}

/** The sign-in code step. Must match the client `authChallenges` key. */
export const TWO_FACTOR_CHALLENGE_TYPE = "2fa-totp";
/** The sign-in enrolment step for users who must set up 2FA (`required`). */
export const TWO_FACTOR_ENROLL_CHALLENGE_TYPE = "2fa-enroll";
/** The sign-in step that shows the recovery codes made at enrolment, until they are saved. */
export const TWO_FACTOR_RECOVERY_CODES_CHALLENGE_TYPE = "2fa-recovery-codes";
/** Time to set up an authenticator, or to save the codes, before the sign-in restarts. */
const SETUP_STEP_SECONDS = 30 * 60;

/** The factor the plugin's events and its confirm method name. */
export const TWO_FACTOR_FACTOR = "totp";

/** What every 2FA event carries: ids only, never a secret or a code. */
export interface TwoFactorEventBase {
  /** The guard of the request (absent for a call outside a request, such as a script). */
  guard?: string;
  /** The user source of the user whose 2FA changed. */
  userSource: string;
  /** The user whose 2FA changed (the subject). */
  userId: string;
  /** Who did it: the user themself, or an admin for a reset. */
  actorId?: string;
  /** Always `'totp'`. */
  factor: "totp";
  /** The client's IP (`req.ip`). */
  ip?: string;
}

/** What a failed code on a settings route says. */
export type TwoFactorOperation = "enable" | "disable" | "regenerate";

declare module "@maxal_studio/kratosjs" {
  /** The 2FA plugin's auth events (`panel.auth().on('two_factor_enabled', …)`), Gamnoid #49. */
  interface AuthEventMap {
    /** A setup started on the settings page (a new, unconfirmed secret). */
    two_factor_setup_started: TwoFactorEventBase;
    /** 2FA is on: confirmed on the settings page, or at sign-in (required 2FA). */
    two_factor_enabled: TwoFactorEventBase & { via: "settings" | "sign_in" };
    /** 2FA turned off by the user, with a TOTP code or a recovery code. */
    two_factor_disabled: TwoFactorEventBase & { with: "totp" | "recovery_code" };
    two_factor_recovery_regenerated: TwoFactorEventBase;
    /** A recovery code signed the user in (one fewer left). */
    two_factor_recovery_code_used: TwoFactorEventBase & { left: number };
    /** An admin (or a script) removed a user's 2FA. `reason` as the admin typed it. */
    two_factor_reset: TwoFactorEventBase & { reason?: string; sessionsRevoked: number; tokensRevoked: number };
    /** A wrong code (or the attempt budget's end) on a settings route. */
    two_factor_failed: TwoFactorEventBase & {
      operation: TwoFactorOperation;
      reason: "invalid_code" | "invalid_recovery_code" | "rate_limited";
    };
  }
}

/** `NODE_ENV` values where the plugin may run without its own key. */
const KEYLESS_ENVS = new Set(["development", "test"]);

export interface TwoFactorPluginOptions {
  /** Issuer label shown in the authenticator app. Defaults to 'KratosJs'. */
  issuer?: string;
  /**
   * The key that encrypts TOTP secrets at rest (AES-256-GCM): 32 bytes, or a string of at
   * least 32 characters. **Required** unless `NODE_ENV` is `development` or `test` (5.0,
   * Gamnoid #14): `register()` refuses to start without it. Keep it apart from the auth
   * secret, so rotating that secret never touches 2FA. In development and tests the default
   * is `panel.deriveKey('2fa-secrets')`.
   */
  encryptionKey?: string | Buffer;
  /**
   * Keys secrets may still be encrypted with, after a key change. A secret opened with one
   * is re-encrypted with `encryptionKey` the next time it is used, or by `reencryptAll()`.
   * Default: the keys derived from the auth secrets (`panel.deriveKeys('2fa-secrets')`, the
   * 4.x default key), with a warning, so 4.x data still opens. Run `reencryptAll()` once,
   * then set `previousEncryptionKeys: []`.
   */
  previousEncryptionKeys?: Array<string | Buffer>;
  /**
   * Users who must use 2FA. `true`: everyone; a function decides per user. A user who must
   * and hasn't set it up does so at sign-in (the `2fa-enroll` step). Default `false`.
   */
  required?: boolean | ((user: AuthUser) => boolean | Promise<boolean>);
  /** How many one-time recovery codes a user gets. Default 10. */
  recoveryCodes?: number;
}

/** `plugin.resetAction()`: an action on the app's user resource that removes a user's 2FA. */
export interface TwoFactorResetActionOptions {
  /**
   * Who may reset (required): the super admin, say `(user) => isSuperAdmin(user)` from the
   * permissions plugin. Checked where the action is offered and again when it runs.
   */
  authorize: (user: AuthUser, record: any) => boolean | Promise<boolean>;
  /** Ask for a reason (stored in the `two_factor_reset` event). Default true. */
  reason?: boolean;
  /** The action name. Default `'reset-2fa'`. */
  name?: string;
  /** The user source of the resource's users. Default: the panel guard's source. */
  userSource?: string;
}

/** What `reencryptAll()` did. */
export interface ReencryptResult {
  /** Rows read. */
  checked: number;
  /** TOTP secrets saved again under the current key. */
  secrets: number;
  /** Pending recovery codes (from sign-in enrolment) saved again under the current key. */
  recoveryCodes: number;
  /** Rows no key opens (left as they are; `reset()` them). */
  failed: number;
}

/**
 * The reset action. Its texts are translated when the table schema is served (the request's
 * locale), not when the action is made: apps make it at module scope, before the plugin has
 * registered its translations.
 */
class ResetTwoFactorAction extends Action {
  constructor(
    name: string,
    private readonly reasonForm?: () => FormBuilder,
  ) {
    super(name);
  }

  toJSON(): ReturnType<Action["toJSON"]> {
    return {
      ...super.toJSON(),
      label: t("2fa:reset.label"),
      modalHeading: t("2fa:reset.heading"),
      modalDescription: t("2fa:reset.description"),
      ...(this.reasonForm ? { form: this.reasonForm().toJSON() } : {}),
    };
  }
}

/**
 * TwoFactorPlugin — adds TOTP (Google Authenticator) 2FA to the login flow using only the
 * public auth-extension surface: it registers a single `AuthChallengeProvider` and a few
 * authenticated enrollment routes. Nothing in core knows about 2FA.
 *
 * The secret lives on a side entity (`UserTwoFactor`) keyed by userId; the host `User`
 * entity is never modified.
 */
export class TwoFactorPlugin extends Plugin {
  private readonly options: TwoFactorPluginOptions;
  private panel!: Panel;
  private entity!: EntitySchema<IUserTwoFactor>;

  constructor(options: TwoFactorPluginOptions = {}) {
    super();
    this.options = options;
  }

  getName(): string {
    return "2fa";
  }

  register(panel: Panel): void {
    this.panel = panel;
    this.keyCache = undefined;
    // Gamnoid #14: a key derived from the auth secret changes when that secret is rotated
    // and locks everyone out of 2FA. Production needs a key of its own.
    if (this.options.encryptionKey === undefined || this.options.encryptionKey === null) {
      if (!KEYLESS_ENVS.has(process.env.NODE_ENV ?? "")) {
        throw new Error(
          "[kratosjs-plugin-2fa] encryptionKey is required (unless NODE_ENV is development or test): " +
            "pass new TwoFactorPlugin({ encryptionKey: process.env.TWO_FACTOR_KEY }) with 32 bytes or " +
            "a string of at least 32 characters. Upgrading from 4.x: secrets made with the old default " +
            "still open (previousEncryptionKeys defaults to the key derived from the auth secret).",
        );
      }
    } else {
      toKey(this.options.encryptionKey); // a short key fails now, not at the first sign-in
    }
    for (const key of this.options.previousEncryptionKeys ?? []) toKey(key);
    panel.registerTranslations("2fa", { en, sq });

    const driver = panel.getDriverKind();
    this.entity = createUserTwoFactorEntity(driver);
    panel.registerEntities([this.entity]);
    if (driver === "sql") {
      panel.registerMigrations([
        Migration20260101000000CreateUserTwoFactor,
        Migration20261215000000AddLastUsedStep,
        Migration20261218000000AddRecoveryCodes,
      ]);
    }

    // The universal extension point: pause login with a TOTP step when the user is enrolled.
    panel.registerAuthChallenge({
      type: TWO_FACTOR_CHALLENGE_TYPE,
      isRequired: async (user: AuthUser, ctx: AuthHookContext) => {
        const record = await this.findRecord(ctx.getEm(), user.id);
        return !!record && record.enabled === true;
      },
      verify: async (
        user: AuthUser,
        payload: unknown,
        ctx: AuthHookContext,
      ) => {
        const record = await this.findRecord(ctx.getEm(), user.id);
        if (!record || !record.enabled) {
          return false;
        }
        const code = (payload as { code?: unknown } | null)?.code;
        if (typeof code !== "string") {
          return false;
        }
        const ok = await this.useCode(ctx.getEm(), record, code, { recovery: true });
        if (ok && looksLikeRecoveryCode(code)) {
          await this.emit("two_factor_recovery_code_used", {
            ...this.who(ctx.req, user.id, ctx.userSource),
            left: this.recoveryHashes(record).length,
          });
          // A recovery code is the way back in, not a TOTP code: core stamps the session
          // `recovery`, so `requireFreshAuth({ methods: ['totp'] })` still asks for a code
          return { passed: true, confirms: "recovery" };
        }
        return ok;
      },
      // Nothing sensitive is sent to the client — the secret never leaves the server here.
      // `recovery`: the step takes a recovery code too (the step-up dialog renders the same
      // component without data, where recovery codes are refused).
      getChallengeData: () => ({ recovery: true }),
    });

    // Step-up (Gamnoid #38): POST /auth/confirm { method: 'totp', payload: { code } } and
    // requireFreshAuth({ methods: ['totp'] }). Core counts wrong codes on the factor budget
    // it shares with the 2fa-totp sign-in step and the settings routes below. A TOTP code
    // only: a recovery code is the way back in, not a confirmation.
    panel.registerConfirmMethod({
      name: TWO_FACTOR_FACTOR,
      challengeTypes: [TWO_FACTOR_CHALLENGE_TYPE],
      isAvailable: async (user: AuthUser) => {
        const record = await this.findRecord(this.panel.getEm(), user.id);
        return !!record && record.enabled === true;
      },
      verify: async (user: AuthUser, payload: unknown) => {
        const em = this.panel.getEm();
        const record = await this.findRecord(em, user.id);
        if (!record || record.enabled !== true) return false;
        const code = (payload as { code?: unknown } | null)?.code;
        if (typeof code !== "string") return false;
        return this.useCode(em, record, code, { recovery: false });
      },
    });

    // Required 2FA: a user who must use it and hasn't set it up does so before signing in.
    // The step comes after the password, so it shows the new secret only to someone who
    // just proved the password, as the settings page does.
    panel.registerAuthChallenge({
      type: TWO_FACTOR_ENROLL_CHALLENGE_TYPE,
      ttlSeconds: SETUP_STEP_SECONDS,
      isRequired: async (user: AuthUser, ctx: AuthHookContext) => {
        if (!(await this.isRequiredFor(user))) return false;
        const record = await this.findRecord(ctx.getEm(), user.id);
        return !record || record.enabled !== true;
      },
      getChallengeData: async (user: AuthUser, ctx: AuthHookContext) => {
        const em = ctx.getEm();
        const record = await this.findRecord(em, user.id);
        if (record?.enabled) return {};
        // A pending setup keeps its secret: a user who signs in again must not find the
        // authenticator entry they just added useless.
        const pending = record ? await this.openSecret(em, record) : null;
        const secret = pending ?? generateSecret();
        await this.savePending(em, user.id, record, secret, null);
        const otpauthUrl = buildOtpAuthUrl(user.email, this.issuer, secret);
        return { secret, otpauthUrl, qrDataUrl: await buildQrDataUrl(otpauthUrl) };
      },
      verify: async (user: AuthUser, payload: unknown, ctx: AuthHookContext) => {
        const em = ctx.getEm();
        const record = await this.findRecord(em, user.id);
        // Only a pending setup: an active secret is never confirmed (or replaced) here
        if (!record || record.enabled) return false;
        const code = (payload as { code?: unknown } | null)?.code;
        if (typeof code !== "string") return false;
        if (!(await this.useCode(em, record, code, { recovery: false }))) return false;
        // The recovery codes are made now that the authenticator works, and kept encrypted
        // for the next step, which shows them until the user says they saved them.
        const recovery = this.newRecoveryCodes();
        const pendingCodes = this.sealCodes(record.userId, recovery.codes);
        const enabled = await em.nativeUpdate(
          this.entity,
          { id: record.id, enabled: false } as any,
          { enabled: true, recoveryCodes: recovery.stored, pendingRecoveryCodes: pendingCodes } as any,
        );
        if (enabled !== 1) return false;
        Object.assign(record, { enabled: true, recoveryCodes: recovery.stored, pendingRecoveryCodes: pendingCodes });
        await this.emit("two_factor_enabled", { ...this.who(ctx.req, user.id, ctx.userSource), via: "sign_in" });
        return true;
      },
    });

    // The recovery codes made at enrolment, shown after the set-up is confirmed. Until the
    // user says they saved them, every sign-in shows them again.
    panel.registerAuthChallenge({
      type: TWO_FACTOR_RECOVERY_CODES_CHALLENGE_TYPE,
      ttlSeconds: SETUP_STEP_SECONDS,
      isRequired: async (user: AuthUser, ctx: AuthHookContext) => {
        const record = await this.findRecord(ctx.getEm(), user.id);
        if (record?.pendingRecoveryCodes) return true;
        // Decided at sign-in: a user about to enrol gets this step right after it
        return (!record || record.enabled !== true) && (await this.isRequiredFor(user));
      },
      getChallengeData: async (user: AuthUser, ctx: AuthHookContext) => {
        const record = await this.findRecord(ctx.getEm(), user.id);
        return { recoveryCodes: record ? this.openCodes(record) : [] };
      },
      verify: async (user: AuthUser, payload: unknown, ctx: AuthHookContext) => {
        if ((payload as { acknowledged?: unknown } | null)?.acknowledged !== true) return false;
        const em = ctx.getEm();
        const record = await this.findRecord(em, user.id);
        if (!record || record.enabled !== true) return false;
        if (record.pendingRecoveryCodes) {
          await em.nativeUpdate(this.entity, { id: record.id } as any, { pendingRecoveryCodes: null } as any);
          record.pendingRecoveryCodes = null;
        }
        return true;
      },
    });

    // Self-service settings page (navigation group "Security") + its custom block.
    panel.registerCustomBlock("two-factor-setup");
    panel.registerPage(TwoFactorPage);

    // Enrollment routes. `adminRoute` prepends the panel's base path and applies the
    // request-scoped ORM context AND the auth middleware, so these run only for an
    // authenticated user (available on `req.authUser`). It is required: without it
    // `route()` registers a bare, public, top-level path — these endpoints must never
    // be reachable unauthenticated.
    panel.route("get", "/auth/2fa/status", adminRoute(panel), (req, res) =>
      this.handleStatus(req, res),
    );
    panel.route("post", "/auth/2fa/setup", adminRoute(panel), (req, res) =>
      this.handleSetup(req, res),
    );
    panel.route("post", "/auth/2fa/enable", adminRoute(panel), (req, res) =>
      this.handleEnable(req, res),
    );
    panel.route("post", "/auth/2fa/disable", adminRoute(panel), (req, res) =>
      this.handleDisable(req, res),
    );
    panel.route(
      "post",
      "/auth/2fa/recovery-codes",
      adminRoute(panel),
      (req, res) => this.handleRecoveryCodes(req, res),
    );
  }

  /**
   * Turn a user's 2FA off (delete the secret and recovery codes), for support when a user
   * has lost both the authenticator and the recovery codes. Call it from your own
   * admin action or script after checking who asks. True when there was 2FA to remove.
   */
  async reset(userId: string | number, em: EntityManager = this.panel.getEm()): Promise<boolean> {
    const removed = await em.nativeDelete(this.entity, { userId: String(userId) } as any);
    return removed > 0;
  }

  /**
   * An action for the app's user resource that removes a user's 2FA (Gamnoid #18): only
   * for `authorize`d users (the super admin), with a fresh sign-in or confirmation
   * (`'2fa.reset'` of core's fresh-auth list), a reason, and the `two_factor_reset` event.
   * The user's sessions and tokens end; they set up 2FA again at the next sign-in when it
   * is required.
   *
   * ```ts
   * const resetTwoFactor = twoFactor.resetAction({ authorize: user => isSuperAdmin(user) });
   * // in the user resource:
   * static table() {
   *   return TableBuilder.make().actions([resetTwoFactor]);
   * }
   * static actions() {
   *   // core runs the handlers actions() returns
   *   return { [resetTwoFactor.getName()]: resetTwoFactor.getHandler()! };
   * }
   * ```
   */
  resetAction(options: TwoFactorResetActionOptions): Action {
    if (typeof options?.authorize !== "function") {
      throw new Error("[kratosjs-plugin-2fa] resetAction() needs { authorize: (user, record) => boolean }.");
    }
    const askReason = options.reason !== false;
    const reasonForm = () =>
      FormBuilder.make().schema([Textarea.make("reason").label(t("2fa:reset.reason")).required()]);
    // One's own 2FA is turned off on the 2FA page, with a code: a reset of one's own row would
    // let a session made fresh by the password alone remove the second factor
    const isSelf = (actor: AuthUser, record: any) =>
      record != null && String(record.id ?? record._id) === String(actor.id);
    const action = new ResetTwoFactorAction(options.name ?? "reset-2fa", askReason ? reasonForm : undefined)
      .icon("ShieldOff")
      .color("danger")
      .requiresConfirmation()
      .writes()
      .visible(
        async ({ user, record }) => !!user && !isSelf(user, record) && (await options.authorize(user, record)),
      );
    if (askReason) action.form(reasonForm());
    return action.action(async (data: any) => {
      const req: KratosRequest | undefined = data?.request;
      const actor: AuthUser | undefined = data?.user;
      const records: any[] = Array.isArray(data?.records) ? data.records : [];
      if (!req || !actor) throw new HttpError(401, t("2fa:error.auth_required"), { code: "auth_required" });
      for (const record of records) {
        if (isSelf(actor, record)) {
          throw new HttpError(403, t("2fa:reset.own"), { code: "own_two_factor" });
        }
        if (!(await options.authorize(actor, record))) {
          throw new HttpError(403, t("2fa:reset.not_allowed"), { code: "not_allowed" });
        }
      }
      await this.panel.auth().assertFreshAuth(req, "2fa.reset");
      const reason = typeof data?.formData?.reason === "string" ? data.formData.reason.trim() : "";
      if (askReason && !reason) {
        throw new HttpError(400, t("2fa:reset.reason_required"), { code: "reason_required" });
      }
      const userSource = options.userSource ?? this.panelUserSource();
      const em: EntityManager = data?.em ?? this.panel.getEm();
      let count = 0;
      for (const record of records) {
        const userId = String(record?.id ?? record?._id);
        if (await this.reset(userId, em)) count++;
        // Whatever was signed in with the old factor ends now
        const revoked = await this.panel.auth().revokeSessions({ users: userSource, id: userId });
        await this.emit("two_factor_reset", {
          ...this.who(req, userId, userSource),
          ...(askReason ? { reason } : {}),
          sessionsRevoked: revoked.sessions,
          tokensRevoked: revoked.tokens,
        });
      }
      return { success: true, message: t("2fa:reset.done", { count }) };
    });
  }

  /**
   * Save every secret and pending recovery code that is not under the current
   * `encryptionKey` (a previous key, the 4.x default key, or plaintext) again under it. Run
   * it once after setting a new key, then drop the old one from `previousEncryptionKeys`.
   * Rows no key opens are counted as `failed` and left as they are.
   *
   * ```ts
   * await panel.start(0); // or after the ORM is up in a script
   * console.log(await twoFactor.reencryptAll());
   * ```
   */
  async reencryptAll(
    em: EntityManager = this.panel.getEm().fork(),
    options: { batchSize?: number } = {},
  ): Promise<ReencryptResult> {
    const batchSize = Math.max(1, Math.floor(options.batchSize ?? 200));
    const result: ReencryptResult = { checked: 0, secrets: 0, recoveryCodes: 0, failed: 0 };
    for (let offset = 0; ; offset += batchSize) {
      const rows = (await em.find(this.entity, {} as any, {
        orderBy: { id: "asc" } as any,
        limit: batchSize,
        offset,
      })) as IUserTwoFactor[];
      if (rows.length === 0) break;
      for (const row of rows) {
        result.checked++;
        const userId = String(row.userId);
        const patch: Partial<IUserTwoFactor> = {};
        const secret = decryptSecret(this.keys, userId, row.secret);
        if (!secret) result.failed++;
        else if (secret.rewrap) patch.secret = this.seal(userId, secret.secret);
        if (row.pendingRecoveryCodes) {
          const codes = decryptSecret(this.keys, `${userId}:recovery-codes`, row.pendingRecoveryCodes);
          if (!codes) {
            if (secret) result.failed++;
          } else if (codes.rewrap) {
            patch.pendingRecoveryCodes = encryptSecret(this.keys[0], `${userId}:recovery-codes`, codes.secret);
          }
        }
        if (Object.keys(patch).length === 0) continue;
        // Conditional on the values read: a sign-in that changed the row meanwhile wins
        const saved = await em.nativeUpdate(
          this.entity,
          { id: row.id, secret: row.secret, pendingRecoveryCodes: row.pendingRecoveryCodes ?? null } as any,
          patch as any,
        );
        if (saved === 1) {
          if (patch.secret) result.secrets++;
          if (patch.pendingRecoveryCodes) result.recoveryCodes++;
        }
      }
      em.clear();
      if (rows.length < batchSize) break;
    }
    return result;
  }

  /** The panel guard's user source (the admin's users). */
  private panelUserSource(): string {
    const auth = this.panel.auth();
    const guard = auth.getGuard(auth.getPanelGuard());
    return (guard as { users?: string } | undefined)?.users ?? "default";
  }

  /** The ids of an event: the subject, the actor (the request's user), guard and IP. */
  private who(req: KratosRequest | undefined, userId: string | number, userSource?: string): TwoFactorEventBase {
    const auth = req?.auth;
    return {
      ...(auth?.guard ? { guard: auth.guard } : {}),
      userSource: userSource ?? auth?.userSource ?? this.panelUserSource(),
      userId: String(userId),
      ...(auth?.user?.id !== undefined ? { actorId: String(auth.user.id) } : {}),
      factor: TWO_FACTOR_FACTOR,
      ...(req?.ip ? { ip: req.ip } : {}),
    };
  }

  /** Raise a 2FA auth event (listeners never fail the request: core logs their errors). */
  private async emit<E extends keyof import("@maxal_studio/kratosjs").AuthEventMap>(
    name: E,
    payload: import("@maxal_studio/kratosjs").AuthEventMap[E],
  ): Promise<void> {
    const auth = this.panel.getAuthService?.();
    if (!auth) return;
    await auth.events.emit(name, payload);
  }

  /**
   * Fresh auth for a settings operation (core's list: `2fa.setup`, `2fa.disable`,
   * `2fa.regenerate`; tune or turn off in `auth({ freshAuth: { require } })`). Answers 403
   * itself and returns false when the session is not fresh enough.
   */
  private async fresh(req: KratosRequest, res: KratosReply, action: string): Promise<boolean> {
    try {
      await this.panel.auth().assertFreshAuth(req, action);
      return true;
    } catch (error) {
      if (error instanceof HttpError) {
        sendError(res, error, req, LEGACY);
        return false;
      }
      throw error;
    }
  }

  private async isRequiredFor(user: AuthUser): Promise<boolean> {
    const required = this.options.required;
    if (typeof required === "function") return (await required(user)) === true;
    return required === true;
  }

  private keyCache?: Buffer[];

  /**
   * The current key first, then the previous ones. Resolved on first use. Without
   * `previousEncryptionKeys`, the keys derived from the auth secrets come after the current
   * one (the 4.x default key), with a warning.
   */
  private get keys(): Buffer[] {
    if (!this.keyCache) {
      const derived = (): Buffer[] => {
        try {
          return this.panel.deriveKeys("2fa-secrets");
        } catch {
          return [];
        }
      };
      const own = this.options.encryptionKey;
      const current = own !== undefined && own !== null ? toKey(own) : derived()[0];
      if (!Buffer.isBuffer(current) || current.length !== 32) {
        throw new Error(
          "[kratosjs-plugin-2fa] No key to encrypt 2FA secrets: pass `encryptionKey` (or, in development, configure panel.auth({ secret })).",
        );
      }
      let previous: Buffer[];
      if (this.options.previousEncryptionKeys !== undefined) {
        previous = this.options.previousEncryptionKeys.map(toKey);
      } else {
        previous = derived();
        if (own !== undefined && own !== null && previous.length > 0) {
          getLogger().warn(
            "[kratosjs-plugin-2fa] previousEncryptionKeys defaults to the key derived from the auth secret (the 4.x default), " +
              "so 2FA secrets made with it still open. Run plugin.reencryptAll() once, then set previousEncryptionKeys: [].",
          );
        }
      }
      const keys = [current];
      for (const key of previous) if (!keys.some((k) => k.equals(key))) keys.push(key);
      this.keyCache = keys;
    }
    return this.keyCache;
  }

  private seal(userId: string | number, secret: string): string {
    return encryptSecret(this.keys[0], String(userId), secret);
  }

  /**
   * The record's TOTP secret in the clear. A plaintext secret (saved before 4.0) or one
   * under a previous key is saved again under the current key. Null when no key opens it.
   */
  private async openSecret(em: EntityManager, record: IUserTwoFactor): Promise<string | null> {
    const opened = decryptSecret(this.keys, String(record.userId), record.secret);
    if (!opened) {
      getLogger().warn("[kratosjs-plugin-2fa] A 2FA secret could not be decrypted (wrong encryptionKey?)", {
        userId: String(record.userId),
      });
      return null;
    }
    if (opened.rewrap) {
      const sealed = this.seal(record.userId, opened.secret);
      await em.nativeUpdate(this.entity, { id: record.id, secret: record.secret } as any, { secret: sealed } as any);
      record.secret = sealed;
    }
    return opened.secret;
  }

  /** The enrolment recovery codes, encrypted until the user saves them. */
  private sealCodes(userId: string | number, codes: string[]): string {
    return encryptSecret(this.keys[0], `${userId}:recovery-codes`, JSON.stringify(codes));
  }

  private openCodes(record: IUserTwoFactor): string[] {
    if (!record.pendingRecoveryCodes) return [];
    const opened = decryptSecret(this.keys, `${record.userId}:recovery-codes`, record.pendingRecoveryCodes);
    if (!opened) {
      getLogger().warn("[kratosjs-plugin-2fa] Pending recovery codes could not be decrypted (wrong encryptionKey?)", {
        userId: String(record.userId),
      });
    }
    try {
      const codes = opened ? JSON.parse(opened.secret) : [];
      return Array.isArray(codes) ? codes.filter((c) => typeof c === "string") : [];
    } catch {
      return [];
    }
  }

  private get recoveryCodeCount(): number {
    const count = this.options.recoveryCodes ?? 10;
    return Number.isInteger(count) && count > 0 ? count : 10;
  }

  private newRecoveryCodes(): { codes: string[]; stored: string } {
    const codes = generateRecoveryCodes(this.recoveryCodeCount);
    return { codes, stored: JSON.stringify(codes.map(hashRecoveryCode)) };
  }

  private recoveryHashes(record: IUserTwoFactor): string[] {
    try {
      const hashes = JSON.parse(record.recoveryCodes ?? "[]");
      return Array.isArray(hashes) ? hashes.filter((h) => typeof h === "string") : [];
    } catch {
      return [];
    }
  }

  /**
   * Use a recovery code once: it is removed with one conditional update (on the list as it
   * was read), so two requests with the same code can't both pass.
   */
  private async useRecoveryCode(em: EntityManager, record: IUserTwoFactor, code: string): Promise<boolean> {
    const hashes = this.recoveryHashes(record);
    const hash = hashRecoveryCode(code);
    if (!hashes.includes(hash)) return false;
    const next = JSON.stringify(hashes.filter((h) => h !== hash));
    const claimed = await em.nativeUpdate(
      this.entity,
      { id: record.id, recoveryCodes: record.recoveryCodes } as any,
      { recoveryCodes: next } as any,
    );
    if (claimed !== 1) return false;
    record.recoveryCodes = next;
    return true;
  }

  /** Save a pending (not yet confirmed) setup: a new secret and recovery codes. */
  private async savePending(
    em: EntityManager,
    userId: string | number,
    record: IUserTwoFactor | null,
    secret: string,
    recoveryCodes: string | null,
  ): Promise<IUserTwoFactor> {
    const sealed = this.seal(userId, secret);
    if (record) {
      record.secret = sealed;
      record.enabled = false;
      record.lastUsedStep = null;
      record.recoveryCodes = recoveryCodes;
    } else {
      record = em.create(this.entity, {
        userId: String(userId),
        secret: sealed,
        enabled: false,
        recoveryCodes,
      } as IUserTwoFactor);
      em.persist(record);
    }
    await em.flush();
    return record;
  }

  /**
   * GET /auth/2fa/status — whether the current user has 2FA enabled. Drives the settings UI.
   */
  private async handleStatus(
    req: KratosRequest,
    res: KratosReply,
  ): Promise<void> {
    const user = req.authUser;
    if (!user) {
      fail(res, 401, t("2fa:error.auth_required"), "auth_required");
      return;
    }
    const record = await this.findRecord(this.panel.getEm(), user.id);
    const enabled = !!record && record.enabled === true;
    res.json({
      enabled,
      required: await this.isRequiredFor(user),
      ...(enabled ? { recoveryCodesLeft: this.recoveryHashes(record!).length } : {}),
    });
  }

  /**
   * Accept `code` once: it must match the secret, and its time step must be newer than the
   * last accepted one. The step is claimed with one conditional update, so two requests
   * with the same code can't both pass.
   */
  private async useCode(
    em: EntityManager,
    record: IUserTwoFactor,
    code: string,
    { recovery, confirmedAt }: { recovery: boolean; confirmedAt?: number },
  ): Promise<boolean> {
    if (looksLikeRecoveryCode(code)) {
      return recovery && record.enabled === true && this.useRecoveryCode(em, record, code);
    }
    const secret = await this.openSecret(em, record);
    if (secret === null) return false;
    const now = Date.now();
    const step = matchStep(code.trim(), secret, now);
    if (step === null) return false;
    const claimed = await em.nativeUpdate(
      this.entity,
      {
        id: record.id,
        $or: [{ lastUsedStep: null }, { lastUsedStep: { $lt: step } }],
      } as any,
      { lastUsedStep: step } as any,
    );
    if (claimed === 1) {
      record.lastUsedStep = step;
      return true;
    }
    // The admin's step-up dialog: a settings request answered 403, the user confirmed with
    // this very code (POST /auth/confirm claimed its step), and the request is sent again.
    // This session's own TOTP confirmation, made in this code's time step, proves the same
    // code: accept it without claiming the step again. Another session has no such stamp.
    if (typeof confirmedAt === "number" && record.lastUsedStep === step) {
      const confirmedStep = Math.floor(confirmedAt / 1000 / 30);
      if (Math.abs(confirmedStep - step) <= 1 && confirmedAt <= now && now - confirmedAt <= 90_000) return true;
    }
    return false;
  }

  /**
   * Check a code on a settings route against the user's TOTP factor budget, the one core
   * shares between the 2fa-totp sign-in step and POST /auth/confirm (`factor:totp:<source>:<id>`
   * on the auth store's counters; `auth({ factorAttempts })`, default 10 per 15 minutes).
   * Answers the reply (429 or 400) and returns false when the code is refused.
   */
  private async checkManageCode(
    req: KratosRequest,
    em: EntityManager,
    userId: string,
    record: IUserTwoFactor,
    code: string,
    res: KratosReply,
    recovery: boolean,
    operation: TwoFactorOperation,
  ): Promise<boolean> {
    const factors = this.panel.auth().factors;
    const userSource = req.auth?.userSource ?? this.panelUserSource();
    const who = this.who(req, userId, userSource);
    // Reserved before the check (one atomic count, core 5.0): parallel wrong codes can't
    // each find the budget open. A wrong code needs nothing more; a right one clears it.
    const blocked = await factors.reserve(TWO_FACTOR_FACTOR, userSource, userId);
    if (blocked !== null) {
      const retryAfter = Math.ceil(blocked);
      await this.emit("two_factor_failed", { ...who, operation, reason: "rate_limited" });
      sendError(
        res,
        new TooManyRequestsError(
          t("2fa:error.too_many_attempts", { minutes: Math.max(1, Math.ceil(retryAfter / 60)) }),
          { code: "too_many_attempts", retryAfter },
        ),
        req,
        LEGACY,
      );
      return false;
    }
    // Only where fresh auth was checked first (disable, regenerate): the session's own TOTP
    // confirmation through POST /auth/confirm may vouch for the code it was made with. A
    // sign-in's TOTP step never does (its stamp is the session's `createdAt`; core stamps a
    // later confirmation after it): the code that signed in is not taken a second time.
    const session = req.auth?.session;
    const stamp = operation === "enable" ? undefined : session?.confirmations?.[TWO_FACTOR_FACTOR];
    const confirmedAt =
      typeof stamp === "number" && session && stamp > session.createdAt.getTime() ? stamp : undefined;
    if (!(await this.useCode(em, record, code, { recovery, confirmedAt }))) {
      // Someone typing a recovery code may have no phone: don't send them to the app
      const reason = recovery && looksLikeRecoveryCode(code) ? "invalid_recovery_code" : "invalid_code";
      await this.emit("two_factor_failed", { ...who, operation, reason });
      fail(res, 400, t(`2fa:error.${reason}`), reason);
      return false;
    }
    await factors.succeeded(TWO_FACTOR_FACTOR, userSource, userId);
    return true;
  }

  private get issuer(): string {
    return this.options.issuer ?? "KratosJs";
  }

  private findRecord(
    em: EntityManager,
    userId: string,
  ): Promise<IUserTwoFactor | null> {
    return em.findOne(this.entity, {
      userId: String(userId),
    } as any) as Promise<IUserTwoFactor | null>;
  }

  /**
   * POST /auth/2fa/setup — generate a fresh (unconfirmed) secret and return the otpauth
   * URL + QR data URL so the user can add it to their authenticator app.
   *
   * Refused (409) while 2FA is active: replacing the secret would turn the protection
   * off, so a signed-in session alone (a stolen token, an unlocked laptop) could swap in
   * its own authenticator. Disabling first needs a current code.
   */
  private async handleSetup(
    req: KratosRequest,
    res: KratosReply,
  ): Promise<void> {
    const user = req.authUser;
    if (!user) {
      fail(res, 401, t("2fa:error.auth_required"), "auth_required");
      return;
    }

    const em = this.panel.getEm();
    const record = await this.findRecord(em, user.id);
    if (record?.enabled) {
      fail(res, 409, t("2fa:error.already_enabled"), "already_enabled");
      return;
    }
    // A session alone (a stolen cookie, an unlocked laptop) must not enrol its own
    // authenticator: a recent sign-in or confirmation first (Gamnoid #49)
    if (!(await this.fresh(req, res, "2fa.setup"))) return;

    // A setup that was never confirmed has its secret replaced. Recovery codes are made
    // when the setup is confirmed.
    const secret = generateSecret();
    await this.savePending(em, user.id, record, secret, null);
    await this.emit("two_factor_setup_started", this.who(req, user.id));

    const otpauthUrl = buildOtpAuthUrl(user.email, this.issuer, secret);
    const qrDataUrl = await buildQrDataUrl(otpauthUrl);

    res.json({ secret, otpauthUrl, qrDataUrl });
  }

  /**
   * POST /auth/2fa/enable — confirm enrollment by verifying a code against the pending
   * secret, then enforce 2FA on subsequent logins.
   */
  private async handleEnable(
    req: KratosRequest,
    res: KratosReply,
  ): Promise<void> {
    const user = req.authUser;
    if (!user) {
      fail(res, 401, t("2fa:error.auth_required"), "auth_required");
      return;
    }

    const code = (req.body as { code?: unknown })?.code;
    if (typeof code !== "string") {
      fail(res, 400, t("2fa:error.code_required"), "code_required");
      return;
    }

    const em = this.panel.getEm();
    const record = await this.findRecord(em, user.id);
    if (!record) {
      fail(res, 400, t("2fa:error.run_setup"), "run_setup");
      return;
    }

    if (record.enabled) {
      fail(res, 409, t("2fa:error.already_enabled"), "already_enabled");
      return;
    }
    // Enabling proves the authenticator works: a TOTP code, never a recovery code
    if (!(await this.checkManageCode(req, em, String(user.id), record, code, res, false, "enable"))) {
      return;
    }

    const recovery = this.newRecoveryCodes();
    record.enabled = true;
    record.recoveryCodes = recovery.stored;
    await em.flush();
    await this.emit("two_factor_enabled", { ...this.who(req, user.id), via: "settings" });
    // The codes are shown this once: only their hashes are stored
    res.json({ enabled: true, recoveryCodes: recovery.codes });
  }

  /**
   * POST /auth/2fa/disable — verify a current code, then remove the secret.
   */
  private async handleDisable(
    req: KratosRequest,
    res: KratosReply,
  ): Promise<void> {
    const user = req.authUser;
    if (!user) {
      fail(res, 401, t("2fa:error.auth_required"), "auth_required");
      return;
    }

    const code = (req.body as { code?: unknown })?.code;
    if (typeof code !== "string") {
      fail(res, 400, t("2fa:error.code_required"), "code_required");
      return;
    }

    const em = this.panel.getEm();
    const record = await this.findRecord(em, user.id);
    if (!record) {
      // Nothing to disable (and no secret to guess against)
      fail(res, 400, t("2fa:error.invalid_code"), "invalid_code");
      return;
    }
    if (!(await this.fresh(req, res, "2fa.disable"))) return;
    // A recovery code works too: the way back for a user whose authenticator is lost
    if (!(await this.checkManageCode(req, em, String(user.id), record, code, res, true, "disable"))) {
      return;
    }

    em.remove(record);
    await em.flush();
    await this.emit("two_factor_disabled", {
      ...this.who(req, user.id),
      with: looksLikeRecoveryCode(code) ? "recovery_code" : "totp",
    });
    res.json({ disabled: true });
  }

  /**
   * POST /auth/2fa/recovery-codes — replace the recovery codes (the old ones stop working).
   * Needs a current TOTP code.
   */
  private async handleRecoveryCodes(req: KratosRequest, res: KratosReply): Promise<void> {
    const user = req.authUser;
    if (!user) {
      fail(res, 401, t("2fa:error.auth_required"), "auth_required");
      return;
    }
    const code = (req.body as { code?: unknown })?.code;
    if (typeof code !== "string") {
      fail(res, 400, t("2fa:error.code_required"), "code_required");
      return;
    }
    const em = this.panel.getEm();
    const record = await this.findRecord(em, user.id);
    if (!record || !record.enabled) {
      fail(res, 400, t("2fa:error.not_enabled"), "not_enabled");
      return;
    }
    if (!(await this.fresh(req, res, "2fa.regenerate"))) return;
    if (!(await this.checkManageCode(req, em, String(user.id), record, code, res, false, "regenerate"))) {
      return;
    }
    const recovery = this.newRecoveryCodes();
    record.recoveryCodes = recovery.stored;
    // New codes replace any still waiting to be saved from sign-in enrolment
    record.pendingRecoveryCodes = null;
    await em.flush();
    await this.emit("two_factor_recovery_regenerated", this.who(req, user.id));
    res.json({ recoveryCodes: recovery.codes });
  }
}
