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
	.plugins([new TwoFactorPlugin({ issuer: 'My App' })]);
```

`issuer` is the label shown in the user's authenticator app (defaults to `KratosJs`).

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
- **`encryptionKey`**: the key that encrypts TOTP secrets at rest. A `Buffer` of 32 bytes or a
  string of at least 32 characters. Defaults to a key derived from the JWT secret
  (`panel.deriveKey('2fa-secrets')`).
- **`previousEncryptionKeys`**: keys secrets may still be encrypted with after you change
  `encryptionKey`. A secret opened with one is re-encrypted with the current key the next
  time it is used.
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

If a user has lost both the authenticator and the codes, turn their 2FA off from your own code
after checking who asks, for example in an admin action:

```ts
const twoFactor = new TwoFactorPlugin();
panel.plugins([twoFactor]);
// ...
await twoFactor.reset(userId); // true when the user had 2FA
```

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
recovery code that is wrong or used), `already_enabled`, `not_enabled` or `too_many_attempts`.

Sign-in steps (answered at the panel's `POST /auth/challenge`):

| Step                 | When                                            | Payload                  |
| -------------------- | ----------------------------------------------- | ------------------------ |
| `2fa-totp`           | 2FA is on                                       | `{ code }` (or recovery) |
| `2fa-enroll`         | `required`, not set up (30 minutes)             | `{ code }`               |
| `2fa-recovery-codes` | right after `2fa-enroll`, until saved (30 min.) | `{ acknowledged: true }` |

## Security

- The code step uses KratosJs auth challenges, so failed codes count against
  `panel.auth({ challengeAttempts })`: by default 5 wrong codes per challenge (then the
  password again) and 10 per user in 15 minutes. Recovery codes count the same way.
- Turning 2FA off needs a current code or a recovery code. Enabling and replacing the recovery
  codes need a code from the authenticator.
- Each code is accepted **once** (sign-in, enable, disable): the time step of the last
  accepted code is stored in `user_two_factor.last_used_step`, so an observed or reused code
  is refused. Right after enabling 2FA, the code that enabled it is used up: signing in or
  disabling within the same 30-second step needs the next code.
- Enable, disable and replacing the recovery codes allow 5 wrong codes per user in 15 minutes,
  then answer `429` with `Retry-After` (the seconds left of the block) and the wait in the
  message. These counts, and the sign-in step's (core's `challengeAttempts`), live in the
  panel's rate-limit store: with several instances, give the panel a shared one
  (`panel.http({ rateLimitStore })`, e.g. Redis), or each instance allows the full limit.
- While 2FA is on, `POST /auth/2fa/setup` answers `409`: a new secret can only be set up after
  turning 2FA off, so a stolen session cannot replace the user's authenticator.

### Secrets at rest

- TOTP secrets are encrypted with AES-256-GCM in `user_two_factor.secret`, bound to the user,
  so a value copied to another user's row does not decrypt. Secrets saved by version 3 (plain
  text) are still read, and encrypted the next time they are used.
- Recovery codes are stored as SHA-256 hashes only. Each has 80 random bits, too many to
  brute-force from a leaked hash.
- **Set `encryptionKey` in production** (from an environment variable, not in code). Without it
  the key is derived from the JWT secret, and changing the JWT secret makes every stored secret
  unreadable: those users can't sign in until you `reset()` them. To change `encryptionKey`,
  move the old one to `previousEncryptionKeys`. To move from the derived default to your own
  key, keep the JWT secret unchanged until every user has signed in once, or `reset()` the rest.

## License

[MIT](./LICENSE)
