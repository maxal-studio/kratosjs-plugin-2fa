# Changelog

## 4.0.0

For KratosJs 4 (`@maxal_studio/kratosjs` `^4.0.0`). For KratosJs 3, stay on `3.x`.

### Fixed

- The migrations run on PostgreSQL and SQLite as well as MySQL and MariaDB (they used MySQL-only
  SQL; `{ migrate: false, updateSchema: true }` is no longer needed there). Tested on all three.

### Changed

- The `/auth/2fa/*` routes answer errors in the panel's error shape: `{ message, code,
  requestId }` (`code_required`, `invalid_code`, `already_enabled`, `run_setup`,
  `auth_required`, `too_many_attempts`), through `panel.http({ formatError })`. `error` stays
  as a copy of `message` for older clients. The 429 sends `Retry-After: 900`, the length of
  the 15-minute window the block lasts at most.

### Action needed

- Upgrade `@maxal_studio/kratosjs` and `@maxal_studio/kratosjs-react` to `^4.0.0` together with this plugin.
- Run migrations: `Migration20261215000000AddLastUsedStep` adds the `last_used_step` column.
- Codes are single-use across sign-in, enable and disable. A user who enables 2FA and signs in (or disables it) within the same 30-second step is refused with the code that enabled it: they wait for the next code. Scripts and tests that enable 2FA and sign in right away must wait for the next step.

### Security

- `POST /auth/2fa/setup` answers `409` while 2FA is on. Before, it replaced the active secret and turned 2FA off, so a signed-in session alone (a stolen token, an unlocked laptop) could swap in its own authenticator. Turn 2FA off with a current code, then set it up again.
- Failed codes at sign-in now count against KratosJs's `panel.auth({ challengeAttempts })` limits: by default 5 wrong codes per challenge token (then the user signs in with the password again) and 10 per user in 15 minutes.
- A code is accepted once: the time step of the last accepted code is stored (`last_used_step`) and claimed with a conditional update, so a code seen over a shoulder or sent twice can't be reused at sign-in, enable or disable. The clock is read once per check, so a check that straddles a 30-second step boundary can't let one code through twice.
- `POST /auth/2fa/enable` and `/disable` allow 5 wrong codes per user in 15 minutes, then answer `429 { code: 'too_many_attempts' }`. Before, they had no limit.

### Added

- Tests for the setup, enable and disable routes, single-use codes and the attempt limit.

### Documentation

- README: the client loads itself in CLI-scaffolded apps, the database note, and a Security section.
