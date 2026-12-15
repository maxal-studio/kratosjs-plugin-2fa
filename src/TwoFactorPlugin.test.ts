import { beforeEach, describe, expect, it } from 'vitest';
import { TwoFactorPlugin } from './TwoFactorPlugin';
import { generateSecret, generateToken } from './totp';

// Replacing an active secret turns 2FA off: a signed-in session alone (a stolen token,
// an unlocked laptop) must not be able to swap in its own authenticator.

const USER = { id: 'b1f8c7a2-0000-4000-8000-000000000001', email: 'ada@example.com' };
let record: any;
let routes: Record<string, (req: any, res: any) => Promise<void>>;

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
};

function fakePanel() {
	routes = {};
	return new Proxy(
		{
			getDriverKind: () => 'sql',
			getEm: () => em,
			getBasePath: () => '/kratosjs/api',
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
	const r: any = { statusCode: 200 };
	r.status = (c: number) => ((r.statusCode = c), r);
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
	new TwoFactorPlugin().register(fakePanel());
});

describe('2FA setup', () => {
	it('starts a setup and enables it with a valid code', async () => {
		const setup = await call('post /auth/2fa/setup');
		expect(setup.statusCode).toBe(200);
		expect(record).toMatchObject({ userId: USER.id, enabled: false });

		const enable = await call('post /auth/2fa/enable', { code: generateToken(setup.body.secret) });
		expect(enable.body).toEqual({ enabled: true });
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
