# @maxal_studio/kratosjs-plugin-2fa

Two-factor authentication (TOTP / Google Authenticator) for KratosJs panels.

Adds a verification step to the login flow and a self-service **Security › Two-factor
authentication** settings page where each user turns their own 2FA on or off.

![Two-factor authentication settings page](./images/panel.png)

![2FA code prompt on login](./images/login.png)

## Install

```bash
npm install @maxal_studio/kratosjs-plugin-2fa
```

Version 4 needs `@maxal_studio/kratosjs` `^4.0.0`. For KratosJs 3, install
`@maxal_studio/kratosjs-plugin-2fa@3`.

## Setup

The plugin has two halves — register both.

### 1. Server

Add the plugin after `panel.auth(...)`:

```ts
import { TwoFactorPlugin } from '@maxal_studio/kratosjs-plugin-2fa';

panel
	.auth({
		/* ...your auth config... */
	})
	.plugins([new TwoFactorPlugin({ issuer: 'My App', encryptionKey: process.env.TWO_FACTOR_KEY })]);
```

`issuer` is the label shown in the user's authenticator app (defaults to `KratosJs`).
`encryptionKey` (32+ characters) is **required** unless `NODE_ENV` is `development` or `test`:
`start()` fails without it (see [Secrets at rest](#secrets-at-rest)).

On a SQL driver the plugin registers its migration automatically; the `user_two_factor`
table is created on start, on MySQL, MariaDB, PostgreSQL or SQLite. The migrations can run
again after a run that failed half-way (MySQL keeps the changes it made).

### 2. Client

Nothing to do in an app scaffolded by the KratosJs CLI: the plugin declares its client in
`package.json`, and the admin entry's `virtual:kratos-client` import bundles it. If your admin
entry lists plugins by hand, add the client manifest there:

```ts
import { mountAdminPanel } from '@maxal_studio/kratosjs-react';
import twoFactorClient from '@maxal_studio/kratosjs-plugin-2fa/client';

mountAdminPanel({ plugins: [twoFactorClient] });
```

That's it. A **Two-factor authentication** page appears under a **Security** group in the navigation, and
the login screen prompts for a 6-digit code whenever a user has 2FA enabled.

## Options

```ts
new TwoFactorPlugin({
	issuer: 'My App',
	encryptionKey: process.env.TWO_FACTOR_KEY, // 32+ characters; see "Secrets at rest"
	required: (user) => user.email.endsWith('@my-company.com'), // or true for everyone
	recoveryCodes: 10,
});
```

- **`issuer`** (default `'KratosJs'`): the name shown for the account in authenticator apps.
- **`encryptionKey`** (required in production): the key that encrypts TOTP secrets at rest. A
  `Buffer` of 32 bytes or a string of at least 32 characters. Only when `NODE_ENV` is
  `development` or `test` may it be left out: then a key derived from the auth secret
  (`panel.deriveKey('2fa-secrets')`) is used.
- **`previousEncryptionKeys`**: keys secrets may still be encrypted with after you change
  `encryptionKey`. A secret opened with one is re-encrypted with the current key the next
  time it is used, or all at once by `reencryptAll()`. Default: the key derived from the auth
  secret (the 4.x default, with a warning at start), so an upgrade keeps working; run
  `reencryptAll()` once, then set `previousEncryptionKeys: []`.
- **`required`** (default `false`): users who must use 2FA. `true` for everyone, or a function
  `(user) => boolean | Promise<boolean>`. A user who must and hasn't set it up does so at sign-in,
  after the password, in two steps of 30 minutes each: `2fa-enroll` (QR code, a link that opens
  the authenticator app on the same phone, the key to type, then a code to confirm) and
  `2fa-recovery-codes` (the recovery codes, until the user ticks that they saved them; a user
  who leaves first sees the same codes at the next sign-in). It applies at sign-in: sessions
  that started before you turned it on last until they expire.
- **`recoveryCodes`** (default `10`): how many one-time recovery codes a user gets.

## Recovery codes

When a user enables 2FA (on the settings page or in the required sign-in step), they get
one-time recovery codes such as `7k3m-x9qa-2hcd-vw4e`, shown once with Copy and Download
buttons, after the set-up is confirmed. They use Crockford base32: no `i`, `l`, `o` or `u`,
and an `O`, `I` or `L` typed by mistake is read as `0`, `1` or `1`. Each code works once, in place of a 6-digit code at sign-in or to turn 2FA off (the
way back when the authenticator is lost: one code to sign in, another to turn 2FA off, then
set it up again). The settings page shows how many are left and replaces them, with a current
code (the old ones stop working).

If a user has lost both the authenticator and the codes, turn their 2FA off after checking who
asks. The plugin has a ready admin action for it, for the users resource:

```ts
const twoFactor = new TwoFactorPlugin({ encryptionKey: process.env.TWO_FACTOR_KEY });
panel.plugins([twoFactor]);

const resetTwoFactor = twoFactor.resetAction({
	// Who may reset (core has no "super admin": the permissions plugin's isSuperAdmin, a role check, …)
	authorize: (user) => isSuperAdmin(user),
	reason: true, // default: a reason is asked for and logged
});

class UserResource extends BaseResource {
	static table() {
		return TableBuilder.make().columns([/* … */]).actions([resetTwoFactor]);
	}
	// Core runs the handlers that actions() returns
	static actions() {
		return { [resetTwoFactor.getName()]: resetTwoFactor.getHandler()! };
	}
}
```

The action is offered only to users `authorize` allows (and checked again when it runs:
`403` otherwise), and never on the admin's own row: their own 2FA is turned off on the 2FA page,
with a code (a reset of one's own row would let a session made fresh by the password alone
remove the second factor). Its texts are translated when the table is served, so it may be made
at module scope as above.

The action needs a recent sign-in or confirmation (core's fresh-auth action `'2fa.reset'`), asks
for a reason, turns the user's 2FA off, ends their sessions and tokens
(`panel.auth().revokeSessions`), and emits the `two_factor_reset` auth event (actor, user,
reason; the logging plugin stores it). From your own code: `await twoFactor.reset(userId)`
(`true` when the user had 2FA; no sessions are ended, no event).

## Routes

All under the panel's base path, for the signed-in user only:

| Route                           | Body       | Answer                                         |
| ------------------------------- | ---------- | ---------------------------------------------- |
| `GET /auth/2fa/status`          |            | `{ enabled, required, recoveryCodesLeft? }`    |
| `POST /auth/2fa/setup`          |            | `{ secret, otpauthUrl, qrDataUrl }`            |
| `POST /auth/2fa/enable`         | `{ code }` | `{ enabled: true, recoveryCodes }`             |
| `POST /auth/2fa/disable`        | `{ code }` | `{ disabled: true }` (a recovery code works)   |
| `POST /auth/2fa/recovery-codes` | `{ code }` | `{ recoveryCodes }` (replaces the old ones)    |

Errors use the panel's shape `{ message, code, requestId }`; `code` is one of
`auth_required`, `code_required`, `run_setup`, `invalid_code`, `invalid_recovery_code` (a
recovery code that is wrong or used), `already_enabled`, `not_enabled`, `too_many_attempts` or
`fresh_auth_required` (see Security). The routes take JSON bodies only (core answers `415` to a
form post).

`POST /auth/2fa/setup`, `/disable` and `/recovery-codes` need a recent sign-in or confirmation
(core's fresh-auth actions `'2fa.setup'`, `'2fa.disable'`, `'2fa.regenerate'`, 5 minutes by
default): without one they answer `403 fresh_auth_required` and the admin panel asks the user to
confirm, then sends the request again. Tune or turn them off in
`auth({ freshAuth: { require: { '2fa.setup': … } } })`. A refused request uses up nothing: its
code still works. When the user confirmed in that dialog with the same TOTP code, the retried
`/disable` or `/recovery-codes` accepts it (once used, a code is refused everywhere else,
including by another session).

Sign-in steps (answered at the panel's `POST /auth/challenge`):

| Step                 | When                                            | Payload                  |
| -------------------- | ----------------------------------------------- | ------------------------ |
| `2fa-totp`           | 2FA is on                                       | `{ code }` (or recovery) |
| `2fa-enroll`         | `required`, not set up (30 minutes)             | `{ code }`               |
| `2fa-recovery-codes` | right after `2fa-enroll`, until saved (30 min.) | `{ acknowledged: true }` |

## Confirming with a code (step-up)

The plugin registers the confirm method **`totp`** with core: a user with 2FA on can confirm who
they are with a code from the authenticator (`POST /auth/confirm { method: 'totp', payload: {
code } }`; the admin panel's confirm dialog shows the code field). A route can ask for it:

```ts
import { requireFreshAuth } from '@maxal_studio/kratosjs';

panel.route('post', '/payouts', requireFreshAuth(panel, { within: '5m', methods: ['totp'] }), handler);
```

A sign-in that passed the `2fa-totp` step with a code from the authenticator counts as a `totp`
confirmation. One that passed it with a recovery code does not: the step answers core's
`{ passed: true, confirms: 'recovery' }`, so the session is stamped `recovery` and a route that
asks for `methods: ['totp']` still asks for a code (a recovery code is the way back in, not
step-up).
**Recovery codes are refused for step-up**: they work at sign-in and to turn 2FA off only (the
dialog shows no recovery link).

## Auth events

The settings routes and the reset action emit auth events through core's emitter
(`panel.auth().on(name, listener)`), with `userSource`, `userId`, `actorId` (who acted), `ip`,
`factor: 'totp'`; never a secret or a code: `two_factor_setup_started`, `two_factor_enabled`
(`via: 'settings' | 'sign_in'`), `two_factor_disabled` (`with: 'totp' | 'recovery_code'`),
`two_factor_recovery_regenerated`, `two_factor_recovery_code_used` (`left`),
`two_factor_failed` (`operation`, `reason`) and `two_factor_reset` (`reason`,
`sessionsRevoked`, `tokensRevoked`). Their types are added to core's `AuthEventMap`.

## Security

- Every wrong code counts on **one budget per user**: core's factor budget for `totp`
  (`auth({ factorAttempts })`, default 10 per 15 minutes), shared by the sign-in step, `POST
  /auth/confirm` and the settings routes. When it is spent, each of them refuses (`429` with
  `Retry-After` on the settings routes), even with the right code. Sign-in challenges also keep
  core's per-challenge limit (`challengeAttempts`, 5 wrong codes, then the password again).
  The settings routes count an attempt before checking the code (core's `factors.reserve()`, one
  atomic count), so of many requests sent at once at most the budget's worth are checked.
  The counts live in the auth store's counters: with several instances, use a shared store.
- Turning 2FA off needs a current code or a recovery code. Enabling and replacing the recovery
  codes need a code from the authenticator.
- Each code is accepted **once** (sign-in, enable, disable): the time step of the last
  accepted code is stored in `user_two_factor.last_used_step`, so an observed or reused code
  is refused. Right after enabling 2FA, the code that enabled it is used up: signing in or
  disabling within the same 30-second step needs the next code.
- While 2FA is on, `POST /auth/2fa/setup` answers `409`: a new secret can only be set up after
  turning 2FA off, so a stolen session cannot replace the user's authenticator.

### Secrets at rest

- TOTP secrets are encrypted with AES-256-GCM in `user_two_factor.secret`, bound to the user,
  so a value copied to another user's row does not decrypt. Secrets saved by version 3 (plain
  text) are still read, and encrypted the next time they are used.
- Recovery codes are stored as SHA-256 hashes only. Each has 80 random bits, too many to
  brute-force from a leaked hash.
- **`encryptionKey` is required in production** (from an environment variable, not in code):
  `start()` fails without it unless `NODE_ENV` is `development` or `test`. A key derived from
  the auth secret would make every stored secret unreadable when that secret changes.
- To change `encryptionKey`, move the old one to `previousEncryptionKeys` and run
  `reencryptAll()` once.
- **Upgrading from 4.x** (secrets under the key derived from the auth secret): set
  `encryptionKey`; `previousEncryptionKeys` defaults to the derived key, so every secret still
  opens (a warning at start says so). Then re-encrypt every row once, for example in a script
  that starts the panel without listening:

  ```ts
  const twoFactor = new TwoFactorPlugin({ encryptionKey: process.env.TWO_FACTOR_KEY });
  // build the panel as in your app, then:
  await panel.start(0);
  console.log(await twoFactor.reencryptAll()); // { checked, secrets, recoveryCodes, failed }
  await panel.stop();
  ```

  It re-wraps secrets and pending recovery codes (a set-up not confirmed yet) in batches;
  `failed` counts rows no key opens (those users need `reset()`). Once `failed` is 0, set
  `previousEncryptionKeys: []`: the auth secret alone then opens nothing.

## License

[MIT](./LICENSE)
