import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import { fakeAuth } from '../test/fakeAuth';
import { TwoFactorPlugin } from './TwoFactorPlugin';
import { generateSecret, generateToken } from './totp';

// Replacing an active secret turns 2FA off: a signed-in session alone (a stolen token,
// an unlocked laptop) must not be able to swap in its own authenticator.

const KEY = crypto.randomBytes(32);
const USER = { id: 'b1f8c7a2-0000-4000-8000-000000000001', email: 'ada@example.com' };
let record: any;
let routes: Record<string, (req: any, res: any) => Promise<void>>;
let challenge: any;

// The atomic "use this time step once" update: matches when the stored step is older
function matches(row: any, where: any): boolean {
	if (!row) return false;
	return Object.entries(where).every(([key, cond]: [string, any]) => {
		if (key === '$or') return cond.some((branch: any) => matches(row, branch));
		if (cond === null) return row[key] == null;
		if (cond && typeof cond === 'object' && '$lt' in cond) return row[key] != null && row[key] < cond.$lt;
		return row[key] === cond;
	});
}

const em = {
	findOne: async () => record,
	create: (_e: unknown, data: any) => data,
	persist: (data: any) => {
		record = data;
	},
	remove: () => {
		record = null;
	},
	flush: async () => {},
	nativeUpdate: async (_e: unknown, where: any, data: any) => {
		if (!matches(record, where)) return 0;
		Object.assign(record, data);
		return 1;
	},
};

let fake = fakeAuth({ max: 5 });

function fakePanel(auth = fake) {
	routes = {};
	return new Proxy(
		{
			auth: () => auth.auth,
			getAuthService: () => auth.auth,
			getDriverKind: () => 'sql',
			getEm: () => em,
			deriveKey: () => KEY,
			deriveKeys: () => [KEY],
			getBasePath: () => '/kratosjs/api',
			registerAuthChallenge: (provider: any) => {
				if (provider.type === '2fa-totp') challenge = provider;
			},
			route: (method: string, path: string, ...rest: any[]) => {
				routes[`${method} ${path}`] = rest[rest.length - 1];
			},
		},
		{
			get(target: any, prop: string) {
				return prop in target ? target[prop] : () => {};
			},
		},
	) as any;
}

function reply() {
	const r: any = { statusCode: 200, headers: {} };
	r.status = (c: number) => ((r.statusCode = c), r);
	r.header = (name: string, value: string) => ((r.headers[name] = value), r);
	r.json = (b: unknown) => ((r.body = b), r);
	return r;
}

const call = async (route: string, body: unknown = {}) => {
	const res = reply();
	await routes[route]({ authUser: USER, body }, res);
	return res;
};

beforeEach(() => {
	record = null;
	fake = fakeAuth({ max: 5 });
	new TwoFactorPlugin().register(fakePanel());
});

describe('2FA setup', () => {
	it('starts a setup and enables it with a valid code', async () => {
		const setup = await call('post /auth/2fa/setup');
		expect(setup.statusCode).toBe(200);
		expect(record).toMatchObject({ userId: USER.id, enabled: false });

		const enable = await call('post /auth/2fa/enable', { code: generateToken(setup.body.secret) });
		expect(enable.body).toMatchObject({ enabled: true });
		expect(record.enabled).toBe(true);
	});

	it('refuses to replace the secret while 2FA is active', async () => {
		const secret = generateSecret();
		record = { userId: USER.id, secret, enabled: true };

		const res = await call('post /auth/2fa/setup');
		expect(res.statusCode).toBe(409);
		expect(res.body.secret).toBeUndefined();
		expect(record).toEqual({ userId: USER.id, secret, enabled: true });
	});

	it('may restart a setup that was never confirmed', async () => {
		record = { userId: USER.id, secret: generateSecret(), enabled: false };
		const old = record.secret;
		const res = await call('post /auth/2fa/setup');
		expect(res.statusCode).toBe(200);
		expect(record.secret).not.toBe(old);
	});

	it('disables only with a current code', async () => {
		const secret = generateSecret();
		record = { userId: USER.id, secret, enabled: true };
		expect((await call('post /auth/2fa/disable', { code: '000000' })).statusCode).toBe(400);
		expect(record).not.toBeNull();
		expect((await call('post /auth/2fa/disable', { code: generateToken(secret) })).body).toEqual({
			disabled: true,
		});
		expect(record).toBeNull();
	});
});

describe('codes are single-use and attempts are limited', () => {
	afterEach(() => vi.useRealTimers());

	it('refuses a login code that was already used', async () => {
		const secret = generateSecret();
		record = { id: 1, userId: USER.id, secret, enabled: true };
		const ctx = { getEm: () => em };
		const code = generateToken(secret);
		expect(await challenge.verify(USER, { code }, ctx)).toBe(true);
		expect(await challenge.verify(USER, { code }, ctx)).toBe(false);
	});

	it('refuses to disable with the code that just enabled 2FA, and accepts the next one', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-15T10:00:05Z'));
		const setup = await call('post /auth/2fa/setup');
		record.id = 1;
		const code = generateToken(setup.body.secret);
		expect((await call('post /auth/2fa/enable', { code })).body).toMatchObject({ enabled: true });
		expect((await call('post /auth/2fa/disable', { code })).statusCode).toBe(400);

		vi.setSystemTime(new Date('2026-12-15T10:00:35Z'));
		expect((await call('post /auth/2fa/disable', { code: generateToken(setup.body.secret) })).body).toEqual({
			disabled: true,
		});
	});

	it("blocks enable/disable at the end of core's factor budget (5 here), even with a right one", async () => {
		const secret = generateSecret();
		record = { id: 1, userId: USER.id, secret, enabled: true };
		const right = generateToken(secret);
		const wrong = right === '000000' ? '111111' : '000000';
		for (let i = 0; i < 5; i++) {
			expect((await call('post /auth/2fa/disable', { code: wrong })).statusCode).toBe(400);
		}
		const blocked = await call('post /auth/2fa/disable', { code: right });
		expect(blocked.statusCode).toBe(429);
		expect(blocked.body).toMatchObject({ code: 'too_many_attempts' });
		// The block lasts the 15-minute window, not a minute: don't invite retries before it ends
		expect(Number(blocked.headers['Retry-After'])).toBe(900);
		expect(record).not.toBeNull();
	});

	it("counts wrong enable/disable codes on core's factor budget, which instances share through the auth store", async () => {
		const secret = generateSecret();
		record = { id: 1, userId: USER.id, secret, enabled: true };
		const right = generateToken(secret);
		const wrong = right === '000000' ? '111111' : '000000';
		// Two processes behind a load balancer, one auth store (the database in production)
		const shared = fakeAuth({ max: 5 });
		new TwoFactorPlugin().register(fakePanel(shared));
		const first = routes;
		new TwoFactorPlugin().register(fakePanel(shared));
		const second = routes;
		const on = async (instance: typeof routes, code: string) => {
			const res = reply();
			await instance['post /auth/2fa/disable']({ authUser: USER, body: { code } }, res);
			return res;
		};
		for (const instance of [first, second, first, second, first]) {
			expect((await on(instance, wrong)).statusCode).toBe(400);
		}
		expect((await on(second, right)).statusCode).toBe(429);
		expect(record).not.toBeNull();
		expect([...shared.counts.keys()]).toEqual([`factor:totp:default:${USER.id}`]);
	});

	it('answers errors in the panel error shape (message, code), keeping `error` for older clients', async () => {
		const res = await call('post /auth/2fa/enable', {});
		expect(res.statusCode).toBe(400);
		expect(res.body).toMatchObject({ code: 'code_required', message: expect.any(String) });
		expect(res.body.error).toBe(res.body.message);

		const conflict = await (async () => {
			record = { userId: USER.id, secret: generateSecret(), enabled: true };
			return call('post /auth/2fa/setup');
		})();
		expect(conflict.body).toMatchObject({ code: 'already_enabled' });
	});
});

describe('the encryption key (Gamnoid #14)', () => {
	const env = process.env.NODE_ENV;
	afterEach(() => {
		process.env.NODE_ENV = env;
	});

	it('is required in production: register() refuses to start without one', () => {
		process.env.NODE_ENV = 'production';
		expect(() => new TwoFactorPlugin().register(fakePanel())).toThrow(/encryptionKey is required/);
		expect(() => new TwoFactorPlugin({ encryptionKey: crypto.randomBytes(32) }).register(fakePanel())).not.toThrow();
	});

	it('refuses a key that is too short at register(), not at the first sign-in', () => {
		expect(() => new TwoFactorPlugin({ encryptionKey: 'short' }).register(fakePanel())).toThrow(/at least 32/);
	});

	it('may be left out in development and tests (derived from the auth secret)', () => {
		for (const name of ['development', 'test']) {
			process.env.NODE_ENV = name;
			expect(() => new TwoFactorPlugin().register(fakePanel())).not.toThrow();
		}
	});
});

describe('fresh auth on the settings routes (Gamnoid #49)', () => {
	it('answers 403 on setup, disable and regenerate when the session is not fresh, and saves nothing', async () => {
		fake.state.stale = true;
		const setup = await call('post /auth/2fa/setup');
		expect(setup.statusCode).toBe(403);
		expect(setup.body).toMatchObject({ code: 'fresh_auth_required' });
		expect(record).toBeNull();

		const secret = generateSecret();
		record = { id: 1, userId: USER.id, secret, enabled: true };
		expect((await call('post /auth/2fa/disable', { code: generateToken(secret) })).statusCode).toBe(403);
		expect((await call('post /auth/2fa/recovery-codes', { code: generateToken(secret) })).statusCode).toBe(403);
		expect(record).not.toBeNull();
		// The code was not used up by the refused request
		expect(record.lastUsedStep ?? null).toBeNull();
	});
});
