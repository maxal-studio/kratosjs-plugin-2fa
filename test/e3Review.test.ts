import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestClient } from '@maxal_studio/kratosjs/testing';
import { generateToken } from '../src/totp';
import { startPanel, type TestPanel } from './panel';

/**
 * E3 review on a real core 5.0 panel: a recovery-code sign-in is the way back in for a user who
 * lost the authenticator (it must still let them turn 2FA off with a recovery code), a request
 * refused for fresh auth spends no attempt, and the sign-in step's attempt is counted once (core
 * reserves it; the step's verify does not count again).
 */
let app: TestPanel;

beforeAll(async () => {
	app = await startPanel();
});

afterAll(async () => {
	await app?.close();
});

afterEach(async () => {
	vi.useRealTimers();
	for (const key of app.store.counterKeys()) await app.store.counters.reset(key);
});

function nextStep() {
	const next = (Math.floor(Date.now() / 30_000) + 1) * 30_000 + 1_000;
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(next));
}

function wrongCode(secret: string): string {
	return generateToken(secret) === '000000' ? '111111' : '000000';
}

async function enrol(email: string, plain: string): Promise<{ id: number; secret: string; client: TestClient; recoveryCodes: string[] }> {
	const id = await app.user(email, plain);
	const client = app.client();
	await client.login({ email, password: plain });
	const setup = await client.post<{ secret: string }>('/auth/2fa/setup', {});
	expect(setup.status).toBe(200);
	nextStep();
	const enable = await client.post<{ recoveryCodes: string[] }>('/auth/2fa/enable', { code: generateToken(setup.body.secret) });
	expect(enable.status).toBe(200);
	return { id, secret: setup.body.secret, client, recoveryCodes: enable.body.recoveryCodes };
}

describe('a user who lost the authenticator', () => {
	it('signs in with a recovery code, then turns 2FA off with another one', async () => {
		const { id, recoveryCodes } = await enrol('lost@example.com', 'lost-password-1');
		const client = app.client();
		await client.login({ email: 'lost@example.com', password: 'lost-password-1' });
		const answer = await client.post<any>('/auth/challenge', { type: '2fa-totp', payload: { code: recoveryCodes[0] } });
		expect(answer.body.status).toBe('authenticated');
		// The sign-in is fresh for '2fa.disable' (any method, the password), not for 'totp' only
		const disable = await client.post<any>('/auth/2fa/disable', { code: recoveryCodes[1] });
		expect(disable.status).toBe(200);
		expect(disable.body).toEqual({ disabled: true });
		expect((await client.get<any>('/auth/2fa/status')).body.enabled).toBe(false);
		expect((await app.store.counters.get(`factor:totp:default:${id}`))?.count ?? 0).toBe(0);
	});
});

describe('the attempt budget', () => {
	it('a request refused for fresh auth (403) spends no attempt', async () => {
		const { id, secret } = await enrol('stale@example.com', 'stale-password-1');
		const stale = await app.as(id);
		const key = `factor:totp:default:${id}`;
		expect((await stale.post<any>('/auth/2fa/disable', { code: wrongCode(secret) })).status).toBe(403);
		expect((await stale.post<any>('/auth/2fa/recovery-codes', { code: wrongCode(secret) })).status).toBe(403);
		expect((await app.store.counters.get(key))?.count ?? 0).toBe(0);
	});

	it('a wrong recovery code at sign-in counts once; a right one clears the budget', async () => {
		const { id, recoveryCodes } = await enrol('once@example.com', 'once-password-1');
		const key = `factor:totp:default:${id}`;
		const client = app.client();
		await client.login({ email: 'once@example.com', password: 'once-password-1' });
		const wrong = await client.post<any>('/auth/challenge', { type: '2fa-totp', payload: { code: 'aaaa-aaaa-aaaa-aaaa' } });
		expect(wrong.status).toBe(401);
		expect((await app.store.counters.get(key))?.count).toBe(1);
		const right = await client.post<any>('/auth/challenge', { type: '2fa-totp', payload: { code: recoveryCodes[0] } });
		expect(right.body.status).toBe('authenticated');
		expect((await app.store.counters.get(key))?.count ?? 0).toBe(0);
	});
});
