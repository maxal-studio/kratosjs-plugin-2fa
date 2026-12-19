import {
  Plugin,
  Panel,
  AuthUser,
  AuthHookContext,
  KratosRequest,
  KratosReply,
  adminRoute,
  ChallengeAttemptLimiter,
  HttpError,
  TooManyRequestsError,
  sendError,
  getLogger,
  t,
} from "@maxal_studio/kratosjs";

import crypto from "crypto";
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

export interface TwoFactorPluginOptions {
  /** Issuer label shown in the authenticator app. Defaults to 'KratosJs'. */
  issuer?: string;
  /**
   * The key that encrypts TOTP secrets at rest (AES-256-GCM): 32 bytes, or a string of at
   * least 32 characters. Defaults to `panel.deriveKey('2fa-secrets')`, which changes when
   * the JWT secret changes: set your own key if you may rotate the JWT secret.
   */
  encryptionKey?: string | Buffer;
  /**
   * Keys secrets may still be encrypted with, after a key change. A secret opened with one
   * is re-encrypted with `encryptionKey` the next time it is used.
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
  /**
   * Wrong codes on enable/disable, per user: 5 in 15 minutes, then 429. (Login codes are
   * limited by core's challenge limiter.) Counted in the panel's rate-limit store, so
   * instances that share one (`panel.http({ rateLimitStore })`) share the limit.
   */
  private readonly manageAttempts = new ChallengeAttemptLimiter(
    { perUser: 5, windowSeconds: 900 },
    () => this.panel.getRateLimitStore(),
    "2fa-manage",
  );

  constructor(options: TwoFactorPluginOptions = {}) {
    super();
    this.options = options;
  }

  getName(): string {
    return "2fa";
  }

  register(panel: Panel): void {
    this.panel = panel;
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
        return this.useCode(ctx.getEm(), record, code, { recovery: true });
      },
      // Nothing sensitive is sent to the client — the secret never leaves the server here.
      getChallengeData: () => ({}),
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

  private async isRequiredFor(user: AuthUser): Promise<boolean> {
    const required = this.options.required;
    if (typeof required === "function") return (await required(user)) === true;
    return required === true;
  }

  private keyCache?: Buffer[];

  /** The current key first, then the previous ones. Resolved on first use. */
  private get keys(): Buffer[] {
    if (!this.keyCache) {
      const current = this.options.encryptionKey
        ? toKey(this.options.encryptionKey)
        : this.panel.deriveKey("2fa-secrets");
      if (!Buffer.isBuffer(current) || current.length !== 32) {
        throw new Error(
          "[kratosjs-plugin-2fa] No key to encrypt 2FA secrets: pass `encryptionKey` or configure panel.auth({ jwt: { secret } }).",
        );
      }
      this.keyCache = [current, ...(this.options.previousEncryptionKeys ?? []).map(toKey)];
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
    { recovery }: { recovery: boolean },
  ): Promise<boolean> {
    if (looksLikeRecoveryCode(code)) {
      return recovery && record.enabled === true && this.useRecoveryCode(em, record, code);
    }
    const secret = await this.openSecret(em, record);
    if (secret === null) return false;
    const step = matchStep(code.trim(), secret);
    if (step === null) return false;
    const claimed = await em.nativeUpdate(
      this.entity,
      {
        id: record.id,
        $or: [{ lastUsedStep: null }, { lastUsedStep: { $lt: step } }],
      } as any,
      { lastUsedStep: step } as any,
    );
    if (claimed !== 1) return false;
    record.lastUsedStep = step;
    return true;
  }

  /**
   * Check a code for enable/disable under the per-user attempt limit. Answers the reply
   * (429 or 400) and returns false when the code is refused.
   */
  private async checkManageCode(
    em: EntityManager,
    userId: string,
    record: IUserTwoFactor,
    code: string,
    res: KratosReply,
    recovery: boolean,
  ): Promise<boolean> {
    const attempt = crypto.randomUUID();
    const userKey = userId;
    const reservation = await this.manageAttempts.reserve(attempt, userKey, 60_000);
    if (!reservation.allowed) {
      // The block lasts until the window of the first failure ends
      const retryAfter = Math.ceil(reservation.retryAfterMs / 1000);
      sendError(
        res,
        new TooManyRequestsError(
          t("2fa:error.too_many_attempts", { minutes: Math.max(1, Math.ceil(retryAfter / 60)) }),
          { code: "too_many_attempts", retryAfter },
        ),
        undefined,
        LEGACY,
      );
      return false;
    }
    if (!(await this.useCode(em, record, code, { recovery }))) {
      // Someone typing a recovery code may have no phone: don't send them to the app
      if (recovery && looksLikeRecoveryCode(code)) {
        fail(res, 400, t("2fa:error.invalid_recovery_code"), "invalid_recovery_code");
      } else {
        fail(res, 400, t("2fa:error.invalid_code"), "invalid_code");
      }
      return false;
    }
    await this.manageAttempts.recordSuccess(attempt, userKey, 60_000);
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

    // A setup that was never confirmed has its secret replaced. Recovery codes are made
    // when the setup is confirmed.
    const secret = generateSecret();
    await this.savePending(em, user.id, record, secret, null);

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
    if (!(await this.checkManageCode(em, String(user.id), record, code, res, false))) {
      return;
    }

    const recovery = this.newRecoveryCodes();
    record.enabled = true;
    record.recoveryCodes = recovery.stored;
    await em.flush();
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
    // A recovery code works too: the way back for a user whose authenticator is lost
    if (!(await this.checkManageCode(em, String(user.id), record, code, res, true))) {
      return;
    }

    em.remove(record);
    await em.flush();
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
    if (!(await this.checkManageCode(em, String(user.id), record, code, res, false))) {
      return;
    }
    const recovery = this.newRecoveryCodes();
    record.recoveryCodes = recovery.stored;
    // New codes replace any still waiting to be saved from sign-in enrolment
    record.pendingRecoveryCodes = null;
    await em.flush();
    res.json({ recoveryCodes: recovery.codes });
  }
}
