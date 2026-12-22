import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { requireFreshAuth } from '@maxal_studio/kratosjs';
import type { TestClient } from '@maxal_studio/kratosjs/testing';
import { generateToken } from '../src/totp';
import { startPanel, type TestPanel } from './panel';

/**
 * 5.0 follow-ups on core's wave-7 auth: a recovery code at sign-in is not a TOTP confirmation
 * (the 2fa-totp step answers a ChallengeVerdict `{ passed: true, confirms: 'recovery' }`), and
 * the settings routes reserve an attempt on the factor budget before checking a code, so
 * parallel wrong codes can't each be checked.
 */
let app: TestPanel;

beforeAll(async () => {
	app = await startPanel({
		configure: panel => {
			panel.route(
				'post',
				'/danger-totp',
				{ auth: 'required' },
				requireFreshAuth(panel, { within: '5m', methods: ['totp'] }),
				(_req, reply) => reply.json({ ok: true }),
			);
		},
	});
});

afterAll(async () => {
	await app?.close();
});

afterEach(async () => {
	vi.restoreAllMocks();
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

describe('a recovery code at sign-in', () => {
	it('signs in but is not a fresh totp confirmation (requireFreshAuth methods totp answers 403)', async () => {
		const { recoveryCodes } = await enrol('rec@example.com', 'rec-password-1');
		const client = app.client();
		const login = await client.login({ email: 'rec@example.com', password: 'rec-password-1' });
		expect(login.challenge?.type).toBe('2fa-totp');
		const answer = await client.post<any>('/auth/challenge', { type: '2fa-totp', payload: { code: recoveryCodes[0] } });
		expect(answer.status).toBe(200);
		expect(answer.body.status).toBe('authenticated');
		const res = await client.post<any>('/danger-totp', {}, { root: true });
		expect(res.status).toBe(403);
		expect(res.body.code).toBe('fresh_auth_required');
	});

	it('a TOTP code at sign-in still is one', async () => {
		const { secret } = await enrol('tot@example.com', 'tot-password-1');
		nextStep();
		const client = app.client();
		await client.login({ email: 'tot@example.com', password: 'tot-password-1' });
		expect((await client.post('/auth/challenge', { type: '2fa-totp', payload: { code: generateToken(secret) } })).status).toBe(200);
		expect((await client.post('/danger-totp', {}, { root: true })).status).toBe(200);
	});
});

describe('the settings routes reserve an attempt before checking a code', () => {
	it('of parallel wrong codes (slow check) at most factorAttempts.max are checked, the rest answer 429', async () => {
		const { id, secret, client } = await enrol('race@example.com', 'race-password-1');
		const plugin = app.plugin as any;
		const useCode = plugin.useCode.bind(plugin);
		let checked = 0;
		vi.spyOn(plugin, 'useCode').mockImplementation(async (...args: any[]) => {
			checked++;
			await new Promise(resolve => setTimeout(resolve, 100));
			return useCode(...args);
		});
		const max = 10; // core's default factorAttempts.max
		const answers = await Promise.all(
			Array.from({ length: 16 }, () => client.post<any>('/auth/2fa/disable', { code: wrongCode(secret) })),
		);
		const statuses = answers.map(a => a.status);
		expect(checked).toBeLessThanOrEqual(max);
		expect(statuses.filter(s => s === 400).length).toBeLessThanOrEqual(max);
		expect(statuses.filter(s => s === 429).length).toBeGreaterThanOrEqual(16 - max);
		expect(statuses.every(s => s === 400 || s === 429)).toBe(true);
		// Still enrolled
		expect((await client.get<any>('/auth/2fa/status')).body.enabled).toBe(true);
		expect(id).toBeGreaterThan(0);
	});

	it('a right code clears the budget (succeeded)', async () => {
		const { id, secret, client } = await enrol('ok@example.com', 'ok-password-1');
		await client.post('/auth/2fa/recovery-codes', { code: wrongCode(secret) });
		expect((await app.store.counters.get(`factor:totp:default:${id}`))?.count).toBe(1);
		nextStep();
		expect((await client.post('/auth/2fa/recovery-codes', { code: generateToken(secret) })).status).toBe(200);
		expect((await app.store.counters.get(`factor:totp:default:${id}`))?.count ?? 0).toBe(0);
	});
});
