# Changelog

## 4.0.0

For KratosJs 4 (`@maxal_studio/kratosjs` `^4.0.0`). For KratosJs 3, stay on `3.x`.

### Action needed

- Upgrade `@maxal_studio/kratosjs` and `@maxal_studio/kratosjs-react` to `^4.0.0` together with this plugin.
- On PostgreSQL or SQLite, start the panel with `{ migrate: false, updateSchema: true }`: the bundled migration is written for MySQL and MariaDB.

### Security

- `POST /auth/2fa/setup` answers `409` while 2FA is on. Before, it replaced the active secret and turned 2FA off, so a signed-in session alone (a stolen token, an unlocked laptop) could swap in its own authenticator. Turn 2FA off with a current code, then set it up again.
- Failed codes at sign-in now count against KratosJs's `panel.auth({ challengeAttempts })` limit (5 by default).

### Added

- Tests for the setup, enable and disable routes.

### Documentation

- README: the client loads itself in CLI-scaffolded apps, the database note, and a Security section.
