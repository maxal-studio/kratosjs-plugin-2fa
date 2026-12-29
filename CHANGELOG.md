# Changelog

## 5.0.2 (unreleased)

No action needed. Works with KratosJs `^5.0.0`.

### Fixed

- The plugin loads in an app that does not have `@mikro-orm/migrations` (an optional peer: only an app that runs migrations
  needs it). Importing the plugin failed there with "Cannot find package".

## 5.0.1

### Security

- The code that signed in no longer disables two-factor or replaces the recovery codes. `POST /auth/2fa/disable`
  and `/recovery-codes` take a code a second time only after a confirmation made with it through
  `POST /auth/confirm` (the admin's confirm dialog sends the request again with the same code); the sign-in's own
  `totp` stamp, made when the session was created, no longer vouches for it. Before, a stolen password and one
  observed code could turn 2FA off within 90 seconds of signing in. Pair it with core 5.1's
  `auth({ freshAuth: { signInCounts: ['password'] } })` so the sign-in's TOTP step does not count as a `totp`
  step-up either.

## 5.0.0

For KratosJs 5 (`@maxal_studio/kratosjs` and `@maxal_studio/kratosjs-react` `^5.0.0`). For
KratosJs 4, stay on `4.x`.

### Action needed

- Upgrade `@maxal_studio/kratosjs` and `@maxal_studio/kratosjs-react` to `^5.0.0` together with
  this plugin.
- **`encryptionKey` is required in production.** `start()` fails without it unless `NODE_ENV`
  is `development` or `test` (4.x derived a key from the JWT secret, so rotating that secret
  made every stored TOTP secret unreadable). Set it from an environment variable (32+
  characters). Existing secrets still open: `previousEncryptionKeys` defaults to the 4.x
  derived key (a warning at the first 2FA use). Run `twoFactor.reencryptAll()` once (see the README), then
  set `previousEncryptionKeys: []`. (Gamnoid #14)
- **Setting up, turning off and replacing recovery codes need a recent sign-in or
  confirmation** (core's fresh-auth actions `'2fa.setup'`, `'2fa.disable'`,
  `'2fa.regenerate'`): `403 fresh_auth_required` otherwise. The admin panel asks the user to
  confirm and retries; API clients call `POST /auth/confirm` first. Tune them in
  `auth({ freshAuth: { require } })`. (Gamnoid #49)
- **One attempt budget per user.** Wrong codes on the settings routes, the sign-in step and
  `POST /auth/confirm` count on core's factor budget for `totp` (`auth({ factorAttempts })`,
  default 10 per 15 minutes). The settings routes' own limit (5 per 15 minutes in the panel's
  rate-limit store) is gone. (Gamnoid #38)

### Added

- The `totp` confirm method: users with 2FA confirm with a code (`POST /auth/confirm`,
  `requireFreshAuth(panel, { methods: ['totp'] })`); a `2fa-totp` sign-in with an
  authenticator code counts as one, a sign-in with a recovery code does not (the step answers
  `{ passed: true, confirms: 'recovery' }`; taken as recommended, owner to confirm).
  Recovery codes are refused for step-up, and the confirm dialog shows no recovery link.
  (Gamnoid #38)
- `resetAction({ authorize, reason })`: an admin action that turns a user's 2FA off, with a
  reason, fresh auth (`'2fa.reset'`), the user's sessions and tokens ended, and a
  `two_factor_reset` event. (Gamnoid #18)
- `reencryptAll({ batchSize })`: re-wraps every secret and pending recovery codes under the
  current key; answers `{ checked, secrets, recoveryCodes, failed }`. (Gamnoid #14)
- Auth events (core's emitter, typed on `AuthEventMap`): `two_factor_setup_started`,
  `two_factor_enabled`, `two_factor_disabled`, `two_factor_recovery_regenerated`,
  `two_factor_recovery_code_used`, `two_factor_failed`, `two_factor_reset`, with actor and
  user ids, never a secret or a code. (Gamnoid #49)

### Fixed

- Codes are checked through one replay-safe path (`useCode`) on every route and step.
- A secret no key opens is logged (it failed silently).
- The reset action is never offered on (and refuses) the admin's own row: one's own 2FA is
  turned off with a code. Its labels are translated when the table is served (made at module
  scope, they showed the bare keys).
- After the admin's confirm dialog, a `/disable` or `/recovery-codes` request sent again with the
  TOTP code the user just confirmed with is accepted (the code was refused as used).
- The settings routes reserve an attempt on the factor budget before checking a code (core's
  `factors.reserve()`): with `blocked` then `failed`, parallel wrong codes could each be checked
  before the first one was counted. (Gamnoid #38)

## 4.0.0

For KratosJs 4 (`@maxal_studio/kratosjs` `^4.0.0`). For KratosJs 3, stay on `3.x`.

### License

- MIT (was ISC), with a `LICENSE` file in the package.

### Added

- **Recovery codes.** Enabling 2FA gives 10 one-time recovery codes (`recoveryCodes` option),
  shown once with Copy and Download. A recovery code works in place of a 6-digit code at
  sign-in and to turn 2FA off. The settings page shows how many are left and replaces them
  with a current code (`POST /auth/2fa/recovery-codes`). `POST /auth/2fa/enable` answers
  `{ enabled: true, recoveryCodes }`; `GET /auth/2fa/status` adds `required` and
  `recoveryCodesLeft`.
- **`required`** (`true` or `(user) => boolean`): users who must use 2FA set it up at sign-in,
  after the password, in two new steps of 30 minutes each: `2fa-enroll` (QR code, an "open in
  the authenticator app" link, the key, confirm with a code) and `2fa-recovery-codes` (the
  recovery codes, made once the set-up works and kept encrypted until the user confirms they
  saved them).
- **`encryptionKey` / `previousEncryptionKeys`**: TOTP secrets are encrypted at rest (see
  Security).
- `plugin.reset(userId)` turns a user's 2FA off, for support when both the authenticator and
  the recovery codes are lost.
- The migrations are exported from the package, for apps that list their migrations by hand.

### Fixed

- The migrations run on PostgreSQL and SQLite as well as MySQL and MariaDB (they used MySQL-only
  SQL; `{ migrate: false, updateSchema: true }` is no longer needed there). Tested on all three.
- The column migrations (`last_used_step`, the recovery code columns) check each column
  before adding it, so they can run again after a run that failed half-way on MySQL (MySQL
  keeps the first column; the rerun failed with `Duplicate column name`). They use core's
  `sqlSchema()`; the plugin's own `dialect.ts` is gone.
- The enable, disable and recovery-code limit (5 wrong codes in 15 minutes) is counted in the
  panel's rate-limit store (`panel.http({ rateLimitStore })`), so instances that share a store
  share it. It was counted in each process.

### Changed

- The `/auth/2fa/*` routes answer errors in the panel's error shape: `{ message, code,
  requestId }` (`code_required`, `invalid_code`, `already_enabled`, `run_setup`,
  `auth_required`, `too_many_attempts`), through `panel.http({ formatError })`. `error` stays
  as a copy of `message` for older clients. The 429 sends `Retry-After` with the seconds left
  of the 15-minute block, and says the minutes in its message.

### Accessibility and wording

- Code fields accept a pasted code with spaces or dashes, explain an incomplete code at the field
  instead of disabling the button, and link their hint and error (`aria-describedby`,
  `aria-invalid`). A refused code moves the focus back to the field; switching to a recovery code
  focuses the new field; each new step and settings section starts at its heading.
- Copy shows and announces the result, says so when copying fails, and is hidden where the
  browser can't copy. The key shows in groups of four, with Copy key.
- Hints meet AA contrast, buttons are 40px high, and every class the client uses exists in the
  panel stylesheet (a test checks it): `w-44`, `max-w-xl`, `list-decimal` and the
  `/10` and `/30` colour classes had no CSS.
- The settings page warns when 2 or fewer recovery codes are left, says how to turn 2FA off after
  losing the phone, reports a failed status load, and says "You have no recovery codes left."
- The page is **Security › Two-factor authentication** (was "2 Factor Auth" under "System"), and
  the texts avoid jargon. The 429 says how long to wait.
- A sign-in step that expired or is locked (`errorCode` from kratosjs-react 4) shows the reason
  as a page error and focuses **Back to sign in**, instead of marking the code field. The
  recovery-codes step has **Back to sign in** too, and shows a server error as a page error
  (not on the checkbox).
- Recovery codes are one column on narrow screens and never break across lines; the list keeps
  its list role in Safari. The downloaded file starts with a line saying what it is and when it
  was made.
- A wrong or used recovery code when turning 2FA off says so (`invalid_recovery_code`), not
  "enter the code your authenticator app shows". An incomplete recovery code there asks for 16
  characters.
- The settings page says "Something went wrong. Try again." when the server can't be reached
  (not the browser's "Failed to fetch"), shows only the error when the status can't be read
  (not the "off" state), and names the "on" status it focuses. "Then enter the 6-digit code the
  app shows." is the code field's hint. A repeated error is announced again, and the error is
  read before the hint.

### Action needed

- Upgrade `@maxal_studio/kratosjs` and `@maxal_studio/kratosjs-react` to `^4.0.0` together with this plugin.
- The page moved from the **System** navigation group to **Security**.
- Run migrations: `Migration20261215000000AddLastUsedStep` adds the `last_used_step` column and
  `Migration20261218000000AddRecoveryCodes` the `recovery_codes` and `pending_recovery_codes`
  columns. Apps that list their
  migrations by hand import both from the package.
- Set `encryptionKey` (32+ characters, from an environment variable). Without it the key is
  derived from the JWT secret, and a later change of the JWT secret makes the stored secrets
  unreadable. Existing secrets are encrypted the next time each user signs in; keep the key
  (and the JWT secret, if you use the default) unchanged from then on.
- Users who enabled 2FA before 4.0 have no recovery codes: they create them on the settings
  page (Generate new recovery codes).
- Codes are single-use across sign-in, enable and disable. A user who enables 2FA and signs in (or disables it) within the same 30-second step is refused with the code that enabled it: they wait for the next code. Scripts and tests that enable 2FA and sign in right away must wait for the next step.

### Security

- TOTP secrets are encrypted at rest with AES-256-GCM, bound to the user id. Before, they were
  stored as plain text, so a database dump or backup gave every user's second factor.
- `POST /auth/2fa/enable` answers `409` while 2FA is on (it can't be used to mint recovery codes).
- `POST /auth/2fa/setup` answers `409` while 2FA is on. Before, it replaced the active secret and turned 2FA off, so a signed-in session alone (a stolen token, an unlocked laptop) could swap in its own authenticator. Turn 2FA off with a current code, then set it up again.
- Failed codes at sign-in now count against KratosJs's `panel.auth({ challengeAttempts })` limits: by default 5 wrong codes per challenge token (then the user signs in with the password again) and 10 per user in 15 minutes.
- A code is accepted once: the time step of the last accepted code is stored (`last_used_step`) and claimed with a conditional update, so a code seen over a shoulder or sent twice can't be reused at sign-in, enable or disable. The clock is read once per check, so a check that straddles a 30-second step boundary can't let one code through twice.
- `POST /auth/2fa/enable` and `/disable` allow 5 wrong codes per user in 15 minutes, then answer `429 { code: 'too_many_attempts' }`. Before, they had no limit.

### Added

- Tests for the setup, enable and disable routes, single-use codes and the attempt limit.

### Documentation

- README: the client loads itself in CLI-scaffolded apps, the database note, and a Security section.
