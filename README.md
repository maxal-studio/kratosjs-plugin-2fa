# @maxal_studio/kratosjs-plugin-2fa

Two-factor authentication (TOTP / Google Authenticator) for KratosJs panels.

Adds a verification step to the login flow and a self-service **Security › 2 Factor Auth**
settings page where each user enables, configures, or disables their own 2FA.

![2 Factor Auth settings page](./images/panel.png)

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
table is created on start. The migration is written for MySQL and MariaDB: on PostgreSQL or
SQLite, start the panel with `{ migrate: false, updateSchema: true }` so the schema generator
creates the table.

### 2. Client

Nothing to do in an app scaffolded by the KratosJs CLI: the plugin declares its client in
`package.json`, and the admin entry's `virtual:kratos-client` import bundles it. If your admin
entry lists plugins by hand, add the client manifest there:

```ts
import { mountAdminPanel } from '@maxal_studio/kratosjs-react';
import twoFactorClient from '@maxal_studio/kratosjs-plugin-2fa/client';

mountAdminPanel({ plugins: [twoFactorClient] });
```

That's it. A **2 Factor Auth** page appears under a **Security** group in the navigation, and
the login screen prompts for a 6-digit code whenever a user has 2FA enabled.

## Options

- **`issuer`** (default `'KratosJs'`) — name shown for the account in authenticator apps.

## Security

- The code step uses KratosJs auth challenges, so failed codes count against
  `panel.auth({ challengeAttempts })`: by default 5 wrong codes per challenge (then the
  password again) and 10 per user in 15 minutes.
- Turning 2FA off needs a current code.
- Each code is accepted **once** (sign-in, enable, disable): the time step of the last
  accepted code is stored in `user_two_factor.last_used_step`, so an observed or reused code
  is refused. Right after enabling 2FA, the code that enabled it is used up: signing in or
  disabling within the same 30-second step needs the next code.
- Enable and disable allow 5 wrong codes per user in 15 minutes, then answer `429` with
  `Retry-After: 900`.
- While 2FA is on, `POST /auth/2fa/setup` answers `409`: a new secret can only be set up after
  turning 2FA off, so a stolen session cannot replace the user's authenticator.
- The TOTP secret is stored as is in `user_two_factor.secret`: protect database access and
  backups accordingly.
