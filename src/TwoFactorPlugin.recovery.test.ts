import { beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import {
	TwoFactorPlugin,
	TWO_FACTOR_CHALLENGE_TYPE,
	TWO_FACTOR_ENROLL_CHALLENGE_TYPE,
	TWO_FACTOR_RECOVERY_CODES_CHALLENGE_TYPE,
} from './TwoFactorPlugin';
import { generateSecret, generateToken } from './totp';
import { encryptSecret } from './secretBox';
import { fakeAuth } from '../test/fakeAuth';

// Secrets at rest, recovery codes and required enrolment (4.0).

const USER = { id: 'b1f8c7a2-0000-4000-8000-000000000001', email: 'ada@example.com' };
const KEY = crypto.randomBytes(32);
/** What the 2fa-totp step answers for a recovery code: passed, but not a TOTP confirmation. */
const RECOVERY = { passed: true, confirms: 'recovery' };
let record: any;
let routes: Record<string, (req: any, res: any) => Promise<void>>;
let challenges: Record<string, any>;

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
	create: (_e: unknown, data: any) => ({ id: 1, ...data }),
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
	nativeDelete: async (_e: unknown, where: any) => {
		if (!matches(record, where)) return 0;
		record = null;
		return 1;
	},
};
const ctx = { getEm: () => em };

function fakePanel(derived: Buffer = KEY) {
	const fake = fakeAuth();
	routes = {};
	challenges = {};
	return new Proxy(
		{
			auth: () => fake.auth,
			getAuthService: () => fake.auth,
			getDriverKind: () => 'sql',
			getEm: () => em,
			deriveKey: (purpose: string) => (purpose === '2fa-secrets' ? derived : crypto.randomBytes(32)),
			deriveKeys: (purpose: string) => [purpose === '2fa-secrets' ? derived : crypto.randomBytes(32)],
			registerAuthChallenge: (provider: any) => {
				challenges[provider.type] = provider;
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

/** Set up and enable 2FA through the routes; returns the secret and the recovery codes. */
async function enroll() {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date('2026-12-18T10:00:05Z'));
	const setup = await call('post /auth/2fa/setup');
	const enable = await call('post /auth/2fa/enable', { code: generateToken(setup.body.secret) });
	vi.setSystemTime(new Date('2026-12-18T10:00:35Z'));
	return { secret: setup.body.secret as string, codes: enable.body.recoveryCodes as string[] };
}

beforeEach(() => {
	vi.useRealTimers();
	record = null;
});

describe('TOTP secrets are encrypted at rest', () => {
	beforeEach(() => new TwoFactorPlugin().register(fakePanel()));

	it('stores the secret encrypted, never as is', async () => {
		const setup = await call('post /auth/2fa/setup');
		expect(setup.statusCode).toBe(200);
		expect(record.secret).not.toBe(setup.body.secret);
		expect(record.secret).not.toContain(setup.body.secret);
		expect(record.secret.startsWith('enc1:')).toBe(true);
	});

	it('still accepts a plaintext secret saved before 4.0, and encrypts it on use', async () => {
		const secret = generateSecret();
		record = { id: 1, userId: USER.id, secret, enabled: true };
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: generateToken(secret) }, ctx)).toBe(
			true,
		);
		expect(record.secret.startsWith('enc1:')).toBe(true);
		expect(record.secret).not.toContain(secret);
	});

	it('opens a secret under the 4.x default key (derived from the auth secret) when encryptionKey is set and previousEncryptionKeys is not', async () => {
		const own = crypto.randomBytes(32);
		new TwoFactorPlugin({ encryptionKey: own }).register(fakePanel());
		const secret = generateSecret();
		const before = encryptSecret(KEY, USER.id, secret);
		record = { id: 1, userId: USER.id, secret: before, enabled: true };
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: generateToken(secret) }, ctx)).toBe(
			true,
		);
		// Re-wrapped under the plugin's own key
		expect(record.secret).not.toBe(before);
		new TwoFactorPlugin({ encryptionKey: own, previousEncryptionKeys: [] }).register(fakePanel());
		record.lastUsedStep = null;
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: generateToken(secret) }, ctx)).toBe(
			true,
		);
	});

	it('previousEncryptionKeys: [] turns the 4.x default key off', async () => {
		new TwoFactorPlugin({ encryptionKey: crypto.randomBytes(32), previousEncryptionKeys: [] }).register(fakePanel());
		const secret = generateSecret();
		record = { id: 1, userId: USER.id, secret: encryptSecret(KEY, USER.id, secret), enabled: true };
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: generateToken(secret) }, ctx)).toBe(
			false,
		);
	});

	it('uses the encryptionKey option over the key derived from the JWT secret', async () => {
		const own = crypto.randomBytes(32);
		new TwoFactorPlugin({ encryptionKey: own }).register(fakePanel());
		const secret = generateSecret();
		record = { id: 1, userId: USER.id, secret: encryptSecret(own, USER.id, secret), enabled: true };
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: generateToken(secret) }, ctx)).toBe(
			true,
		);
	});

	it('reads secrets under a previous key and re-encrypts them with the current one', async () => {
		const old = crypto.randomBytes(32);
		const current = crypto.randomBytes(32);
		new TwoFactorPlugin({ encryptionKey: current, previousEncryptionKeys: [old] }).register(fakePanel());
		const secret = generateSecret();
		const before = encryptSecret(old, USER.id, secret);
		record = { id: 1, userId: USER.id, secret: before, enabled: true };
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: generateToken(secret) }, ctx)).toBe(
			true,
		);
		expect(record.secret).not.toBe(before);
		// Now readable with the current key alone
		new TwoFactorPlugin({ encryptionKey: current }).register(fakePanel());
		record.lastUsedStep = null;
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: generateToken(secret) }, ctx)).toBe(
			true,
		);
	});

	it('refuses a code when the secret cannot be decrypted (wrong key), without throwing', async () => {
		const secret = generateSecret();
		record = { id: 1, userId: USER.id, secret: encryptSecret(crypto.randomBytes(32), USER.id, secret), enabled: true };
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: generateToken(secret) }, ctx)).toBe(
			false,
		);
	});
});

describe('recovery codes', () => {
	beforeEach(() => new TwoFactorPlugin().register(fakePanel()));

	it('gives 10 codes once, when 2FA is enabled, and stores only their hashes', async () => {
		const { codes } = await enroll();
		expect(codes).toHaveLength(10);
		const stored = String(record.recoveryCodes);
		for (const code of codes) expect(stored).not.toContain(code.replace(/-/g, ''));
		const status = await call('get /auth/2fa/status');
		expect(status.body).toMatchObject({ enabled: true, recoveryCodesLeft: 10 });
		expect(status.body.recoveryCodes).toBeUndefined();
	});

	it('signs in with a recovery code once', async () => {
		const { codes } = await enroll();
		const totp = challenges[TWO_FACTOR_CHALLENGE_TYPE];
		expect(await totp.verify(USER, { code: codes[0] }, ctx)).toEqual(RECOVERY);
		expect(await totp.verify(USER, { code: codes[0] }, ctx)).toBe(false);
		// Typed in capitals with spaces instead of dashes
		expect(await totp.verify(USER, { code: codes[1].toUpperCase().replace(/-/g, ' ') }, ctx)).toEqual(RECOVERY);
		expect((await call('get /auth/2fa/status')).body.recoveryCodesLeft).toBe(8);
	});

	it('reports 0 codes left once every code is used', async () => {
		new TwoFactorPlugin({ recoveryCodes: 1 }).register(fakePanel());
		const { codes } = await enroll();
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: codes[0] }, ctx)).toEqual(RECOVERY);
		expect((await call('get /auth/2fa/status')).body).toMatchObject({ enabled: true, recoveryCodesLeft: 0 });
	});

	it('accepts a code typed with look-alikes (O for 0, I or L for 1)', async () => {
		const { codes } = await enroll();
		const typed = codes[2].replace(/0/g, 'O').replace(/1/g, 'l').toUpperCase();
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: typed }, ctx)).toEqual(RECOVERY);
	});

	it('says how long to wait after too many wrong codes on the settings page', async () => {
		await enroll();
		let last: any;
		// Core's factor budget for totp (10 per 15 minutes by default)
		for (let i = 0; i < 11; i++) last = await call('post /auth/2fa/recovery-codes', { code: '000000' });
		expect(last.statusCode).toBe(429);
		expect(last.body.code).toBe('too_many_attempts');
		// The block lasts until 15 minutes after the first failure (the message says how long)
		expect(Number(last.headers['Retry-After'])).toBeGreaterThan(800);
	});

	it('refuses an unknown recovery code', async () => {
		await enroll();
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: 'aaaa-bbbb-cccc-dddd' }, ctx)).toBe(
			false,
		);
	});

	it('says a refused recovery code is the problem, not the authenticator code', async () => {
		const { codes } = await enroll();
		await call('post /auth/2fa/disable', { code: codes[0] });
		await call('post /auth/2fa/setup');
		const again = await enroll();
		const used = await call('post /auth/2fa/disable', { code: codes[0] });
		expect(used.statusCode).toBe(400);
		expect(used.body).toMatchObject({ code: 'invalid_recovery_code', message: 'error.invalid_recovery_code' });
		const wrongTotp = await call('post /auth/2fa/disable', { code: '000000' });
		expect(wrongTotp.body).toMatchObject({ code: 'invalid_code' });
		expect(again.codes).toHaveLength(10);
	});

	it('turns 2FA off with a recovery code (lost authenticator)', async () => {
		const { codes } = await enroll();
		expect((await call('post /auth/2fa/disable', { code: codes[3] })).body).toEqual({ disabled: true });
		expect(record).toBeNull();
	});

	it('regenerates the codes only with a current code, and the old ones stop working', async () => {
		const { secret, codes } = await enroll();
		expect((await call('post /auth/2fa/recovery-codes', {})).statusCode).toBe(400);
		expect((await call('post /auth/2fa/recovery-codes', { code: '000000' })).statusCode).toBe(400);
		const res = await call('post /auth/2fa/recovery-codes', { code: generateToken(secret) });
		expect(res.statusCode).toBe(200);
		expect(res.body.recoveryCodes).toHaveLength(10);
		expect(res.body.recoveryCodes).not.toContain(codes[0]);
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: codes[0] }, ctx)).toBe(false);
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: res.body.recoveryCodes[0] }, ctx)).toEqual(
			RECOVERY,
		);
	});

	it('refuses to regenerate codes while 2FA is off', async () => {
		const res = await call('post /auth/2fa/recovery-codes', { code: '123456' });
		expect(res.statusCode).toBe(400);
		expect(res.body).toMatchObject({ code: 'not_enabled' });
	});

	it('takes the recoveryCodes option for how many codes', async () => {
		new TwoFactorPlugin({ recoveryCodes: 4 }).register(fakePanel());
		const { codes } = await enroll();
		expect(codes).toHaveLength(4);
	});
});

describe('required enrolment', () => {
	it('is off by default: no enrolment challenge for a user without 2FA', async () => {
		new TwoFactorPlugin().register(fakePanel());
		expect(await challenges[TWO_FACTOR_ENROLL_CHALLENGE_TYPE].isRequired(USER, ctx)).toBe(false);
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].isRequired(USER, ctx)).toBe(false);
	});

	it('makes a user without 2FA set it up at sign-in, then shows the recovery codes, then asks for codes as usual', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-18T10:00:05Z'));
		new TwoFactorPlugin({ required: true }).register(fakePanel());
		const enrollStep = challenges[TWO_FACTOR_ENROLL_CHALLENGE_TYPE];
		const codesStep = challenges[TWO_FACTOR_RECOVERY_CODES_CHALLENGE_TYPE];
		expect(await enrollStep.isRequired(USER, ctx)).toBe(true);
		// Decided at sign-in, with the set-up step: the codes come right after it
		expect(await codesStep.isRequired(USER, ctx)).toBe(true);
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].isRequired(USER, ctx)).toBe(false);

		const data = await enrollStep.getChallengeData(USER, ctx);
		expect(data).toMatchObject({
			secret: expect.any(String),
			otpauthUrl: expect.stringContaining('otpauth://'),
			qrDataUrl: expect.stringContaining('data:image/png'),
		});
		// No recovery codes before the set-up is confirmed
		expect(data.recoveryCodes).toBeUndefined();
		expect(record.enabled).toBe(false);
		expect(record.secret).not.toContain(data.secret);

		expect(await enrollStep.verify(USER, { code: '000000' }, ctx)).toBe(false);
		expect(await enrollStep.verify(USER, { code: generateToken(data.secret) }, ctx)).toBe(true);
		expect(record.enabled).toBe(true);

		// The next step shows the codes; they are kept encrypted until the user saves them
		const shown = await codesStep.getChallengeData(USER, ctx);
		expect(shown.recoveryCodes).toHaveLength(10);
		for (const code of shown.recoveryCodes) {
			expect(String(record.pendingRecoveryCodes)).not.toContain(code);
			expect(String(record.recoveryCodes)).not.toContain(code.replace(/-/g, ''));
		}
		expect(await codesStep.verify(USER, {}, ctx)).toBe(false);
		expect(await codesStep.verify(USER, { acknowledged: 'yes' }, ctx)).toBe(false);
		expect(await codesStep.verify(USER, { acknowledged: true }, ctx)).toBe(true);
		expect(record.pendingRecoveryCodes).toBeNull();

		// The codes shown work
		vi.setSystemTime(new Date('2026-12-18T10:00:35Z'));
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].verify(USER, { code: shown.recoveryCodes[0] }, ctx)).toEqual(RECOVERY);

		// Next sign-in: the usual code step, nothing else
		expect(await enrollStep.isRequired(USER, ctx)).toBe(false);
		expect(await codesStep.isRequired(USER, ctx)).toBe(false);
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].isRequired(USER, ctx)).toBe(true);
	});

	it('gives the set-up steps 30 minutes, and the code step the default', () => {
		new TwoFactorPlugin({ required: true }).register(fakePanel());
		expect(challenges[TWO_FACTOR_ENROLL_CHALLENGE_TYPE].ttlSeconds).toBe(1800);
		expect(challenges[TWO_FACTOR_RECOVERY_CODES_CHALLENGE_TYPE].ttlSeconds).toBe(1800);
		expect(challenges[TWO_FACTOR_CHALLENGE_TYPE].ttlSeconds).toBeUndefined();
	});

	it('shows the same codes at the next sign-in when the user left before saving them', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-18T10:00:05Z'));
		new TwoFactorPlugin({ required: true }).register(fakePanel());
		const data = await challenges[TWO_FACTOR_ENROLL_CHALLENGE_TYPE].getChallengeData(USER, ctx);
		await challenges[TWO_FACTOR_ENROLL_CHALLENGE_TYPE].verify(USER, { code: generateToken(data.secret) }, ctx);
		const codesStep = challenges[TWO_FACTOR_RECOVERY_CODES_CHALLENGE_TYPE];
		const first = await codesStep.getChallengeData(USER, ctx);
		// Left here. Next sign-in: the code step, then the same codes again
		expect(await challenges[TWO_FACTOR_CHALLENGE_TYPE].isRequired(USER, ctx)).toBe(true);
		expect(await codesStep.isRequired(USER, ctx)).toBe(true);
		expect((await codesStep.getChallengeData(USER, ctx)).recoveryCodes).toEqual(first.recoveryCodes);
	});

	it('does not ask for the codes step when nothing waits to be saved', async () => {
		new TwoFactorPlugin().register(fakePanel());
		await enroll();
		expect(await challenges[TWO_FACTOR_RECOVERY_CODES_CHALLENGE_TYPE].isRequired(USER, ctx)).toBe(false);
	});

	it('shows the same secret again when the sign-in is restarted', async () => {
		new TwoFactorPlugin({ required: true }).register(fakePanel());
		const step = challenges[TWO_FACTOR_ENROLL_CHALLENGE_TYPE];
		const first = await step.getChallengeData(USER, ctx);
		const again = await step.getChallengeData(USER, ctx);
		// The authenticator entry added the first time keeps working
		expect(again.secret).toBe(first.secret);
		expect(await step.verify(USER, { code: generateToken(first.secret) }, ctx)).toBe(true);
	});

	it('does not replace an active secret from the enrolment step', async () => {
		new TwoFactorPlugin({ required: true }).register(fakePanel());
		const before = { id: 1, userId: USER.id, secret: encryptSecret(KEY, USER.id, generateSecret()), enabled: true };
		record = { ...before };
		expect(await challenges[TWO_FACTOR_ENROLL_CHALLENGE_TYPE].verify(USER, { code: '123456' }, ctx)).toBe(false);
		expect(record).toEqual(before);
	});

	it('decides per user with a function', async () => {
		const required = vi.fn(async (user: any) => user.email.endsWith('@staff.test'));
		new TwoFactorPlugin({ required }).register(fakePanel());
		const step = challenges[TWO_FACTOR_ENROLL_CHALLENGE_TYPE];
		expect(await step.isRequired(USER, ctx)).toBe(false);
		expect(await step.isRequired({ ...USER, email: 'bo@staff.test' }, ctx)).toBe(true);
		expect(required).toHaveBeenCalledTimes(2);
	});

	it('reports in the status whether 2FA is required for the user', async () => {
		new TwoFactorPlugin({ required: true }).register(fakePanel());
		expect((await call('get /auth/2fa/status')).body).toMatchObject({ enabled: false, required: true });
	});
});

describe('reset', () => {
	it('lets the app turn a user\'s 2FA off (support, lost device and codes)', async () => {
		const plugin = new TwoFactorPlugin();
		plugin.register(fakePanel());
		await enroll();
		expect(await plugin.reset(USER.id, em as any)).toBe(true);
		expect(record).toBeNull();
		expect(await plugin.reset(USER.id, em as any)).toBe(false);
	});
});
