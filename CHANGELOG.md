# Changelog

## 4.0.0

For KratosJs 4 (`@maxal_studio/kratosjs` `^4.0.0`). For KratosJs 3, stay on `3.x`.

### Changed

- The `/auth/2fa/*` routes answer errors in the panel's error shape: `{ message, code,
  requestId }` (`code_required`, `invalid_code`, `already_enabled`, `run_setup`,
  `auth_required`, `too_many_attempts`), through `panel.http({ formatError })`. `error` stays
  as a copy of `message` for older clients. The 429 sends `Retry-After`.

### Action needed

- Upgrade `@maxal_studio/kratosjs` and `@maxal_studio/kratosjs-react` to `^4.0.0` together with this plugin.
- On PostgreSQL or SQLite, start the panel with `{ migrate: false, updateSchema: true }`: the bundled migrations are written for MySQL and MariaDB.
- Run migrations: `Migration20261215000000AddLastUsedStep` adds the `last_used_step` column (MySQL/MariaDB; `updateSchema` adds it elsewhere).

### Security

- `POST /auth/2fa/setup` answers `409` while 2FA is on. Before, it replaced the active secret and turned 2FA off, so a signed-in session alone (a stolen token, an unlocked laptop) could swap in its own authenticator. Turn 2FA off with a current code, then set it up again.
- Failed codes at sign-in now count against KratosJs's `panel.auth({ challengeAttempts })` limit (5 by default).
- A code is accepted once: the time step of the last accepted code is stored (`last_used_step`) and claimed with a conditional update, so a code seen over a shoulder or sent twice can't be reused at sign-in, enable or disable.
- `POST /auth/2fa/enable` and `/disable` allow 5 wrong codes per user in 15 minutes, then answer `429 { code: 'too_many_attempts' }`. Before, they had no limit.

### Added

- Tests for the setup, enable and disable routes, single-use codes and the attempt limit.

### Documentation

- README: the client loads itself in CLI-scaffolded apps, the database note, and a Security section.
