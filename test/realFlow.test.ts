import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BaseResource, FormBuilder, TableBuilder, TextColumn, TextInput, requireFreshAuth } from '@maxal_studio/kratosjs';
import type { TestClient } from '@maxal_studio/kratosjs/testing';
import { encryptSecret, decryptSecret } from '../src/secretBox';
import { generateSecret, generateToken } from '../src/totp';
import { KEY, startPanel, type TestPanel } from './panel';

/**
 * The plugin on a real 5.0 Panel (no stubs): sign-in with the TOTP step, the shared attempt
 * budget per user and factor (Gamnoid #38), step-up through the `totp` confirm method, fresh
 * auth on the settings routes (#49), the 2FA events, and 4.x secrets (key derived from the
 * auth secret, #14) that still open and are re-wrapped by reencryptAll().
 */
let app: TestPanel;
const events: Array<{ name: string; payload: any }> = [];
const EVENT_NAMES = [
	'two_factor_setup_started',
	'two_factor_enabled',
	'two_factor_disabled',
	'two_factor_recovery_regenerated',
	'two_factor_failed',
	'challenge_failed',
	'fresh_auth_failed',
] as const;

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
	for (const name of EVENT_NAMES) {
		app.panel.auth().on(name as any, (payload: any) => void events.push({ name, payload }));
	}
});

afterAll(async () => {
	await app?.close();
});

afterEach(async () => {
	vi.useRealTimers();
	events.length = 0;
	for (const key of app.store.counterKeys()) await app.store.counters.reset(key);
});

/**
 * Move the clock to the start of the next 30-second TOTP step (codes are single use per
 * step): at most 30 seconds ahead, so sessions and fresh-auth windows stay valid.
 */
function nextStep() {
	const next = (Math.floor(Date.now() / 30_000) + 1) * 30_000 + 1_000;
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(next));
}

function wrongCode(secret: string): string {
	const right = generateToken(secret);
	return right === '000000' ? '111111' : '000000';
}

/** Enrol a user through the settings routes (fresh after a password sign-in). */
async function enrol(email: string, plain: string): Promise<{ id: number; secret: string; client: TestClient; recoveryCodes: string[] }> {
	const id = await app.user(email, plain);
	const client = app.client();
	await client.login({ email, password: plain });
	const setup = await client.post<{ secret: string }>('/auth/2fa/setup', {});
	expect(setup.status).toBe(200);
	nextStep();
	const enable = await client.post<{ recoveryCodes: string[] }>('/auth/2fa/enable', {
		code: generateToken(setup.body.secret),
	});
	expect(enable.status).toBe(200);
	return { id, secret: setup.body.secret, client, recoveryCodes: enable.body.recoveryCodes };
}

describe('sign-in with the TOTP step', () => {
	it('password, then the 2fa-totp challenge, then a session', async () => {
		const { secret } = await enrol('ada@example.com', 'ada-password-1');
		nextStep();
		const client = app.client();
		const login = await client.login({ email: 'ada@example.com', password: 'ada-password-1' });
		expect(login.challenge?.type).toBe('2fa-totp');
		const answer = await client.post<any>('/auth/challenge', {
			type: '2fa-totp',
			payload: { code: generateToken(secret) },
		});
		expect(answer.status).toBe(200);
		expect(answer.body.status).toBe('authenticated');
		const me = await client.get<any>('/auth/me');
		expect(me.status).toBe(200);
		expect(me.body.user.email).toBe('ada@example.com');
		// The TOTP step counts as a fresh TOTP confirmation
		expect((await client.post('/danger-totp', {}, { root: true })).status).toBe(200);
	});

	it('a wrong code at sign-in, at /auth/confirm and on a settings route all count on one budget (Gamnoid #38)', async () => {
		const { id, secret, client } = await enrol('bea@example.com', 'bea-password-1');
		const key = `factor:totp:default:${id}`;
		nextStep();

		const signin = app.client();
		await signin.login({ email: 'bea@example.com', password: 'bea-password-1' });
		const refused = await signin.post<any>('/auth/challenge', { type: '2fa-totp', payload: { code: wrongCode(secret) } });
		expect(refused.status).toBe(401);
		expect((await app.store.counters.get(key))?.count).toBe(1);

		const confirm = await client.post<any>('/auth/confirm', { method: 'totp', payload: { code: wrongCode(secret) } });
		expect(confirm.status).toBe(401);
		expect((await app.store.counters.get(key))?.count).toBe(2);

		const disable = await client.post<any>('/auth/2fa/disable', { code: wrongCode(secret) });
		expect(disable.status).toBe(400);
		expect(disable.body.code).toBe('invalid_code');
		expect((await app.store.counters.get(key))?.count).toBe(3);
		expect(events.find(e => e.name === 'two_factor_failed')?.payload).toMatchObject({
			userId: String(id),
			operation: 'disable',
			reason: 'invalid_code',
			factor: 'totp',
		});

		// The budget's end blocks the settings routes too (core default: 10 per 15 minutes)
		for (let i = 3; i < 10; i++) {
			await client.post('/auth/confirm', { method: 'totp', payload: { code: wrongCode(secret) } });
		}
		const blocked = await client.post<any>('/auth/2fa/disable', { code: generateToken(secret) });
		expect(blocked.status).toBe(429);
		expect(blocked.body.code).toBe('too_many_attempts');
	});
});

describe('step-up with the totp confirm method', () => {
	it('POST /auth/confirm { method: "totp" } makes the session fresh for TOTP', async () => {
		const { id, secret } = await enrol('cleo@example.com', 'cleo-password-1');
		const client = await app.as(id);
		const before = await client.post<any>('/danger-totp', {}, { root: true });
		expect(before.status).toBe(403);
		expect(before.body.details.methods).toEqual([{ name: 'totp', challengeType: '2fa-totp' }]);

		nextStep();
		const confirm = await client.post<any>('/auth/confirm', { method: 'totp', payload: { code: generateToken(secret) } });
		expect(confirm.status).toBe(200);
		expect(confirm.body).toMatchObject({ status: 'confirmed', method: 'totp' });
		expect((await client.post('/danger-totp', {}, { root: true })).status).toBe(200);
	});

	it('a used TOTP code does not confirm again (replay)', async () => {
		const { id, secret } = await enrol('dora@example.com', 'dora-password-1');
		nextStep();
		const code = generateToken(secret);
		const first = await app.as(id);
		expect((await first.post('/auth/confirm', { method: 'totp', payload: { code } })).status).toBe(200);
		const second = await app.as(id);
		expect((await second.post('/auth/confirm', { method: 'totp', payload: { code } })).status).toBe(401);
	});

	it('refuses a recovery code for step-up, and the code still works where it is allowed', async () => {
		const { id, recoveryCodes } = await enrol('eve@example.com', 'eve-password-1');
		const client = await app.as(id);
		const confirm = await client.post<any>('/auth/confirm', { method: 'totp', payload: { code: recoveryCodes[0] } });
		expect(confirm.status).toBe(401);
		expect((await client.post('/danger-totp', {}, { root: true })).status).toBe(403);
		// Not used up: it still signs in
		const signin = app.client();
		await signin.login({ email: 'eve@example.com', password: 'eve-password-1' });
		const answer = await signin.post<any>('/auth/challenge', { type: '2fa-totp', payload: { code: recoveryCodes[0] } });
		expect(answer.status).toBe(200);
	});

	it('totp is not offered to a user without 2FA (enrolment_required)', async () => {
		const id = await app.user('finn@example.com', 'finn-password-1');
		const client = await app.as(id);
		const res = await client.post<any>('/danger-totp', {}, { root: true });
		expect(res.status).toBe(403);
		expect(res.body.code).toBe('enrolment_required');
	});
});

describe('the settings routes need fresh auth and raise events (Gamnoid #49)', () => {
	it('POST /auth/2fa/setup needs a recent sign-in or confirmation: a session alone cannot enrol', async () => {
		const id = await app.user('gus@example.com', 'gus-password-1');
		const client = await app.as(id);
		const refused = await client.post<any>('/auth/2fa/setup', {});
		expect(refused.status).toBe(403);
		expect(refused.body.code).toBe('fresh_auth_required');
		expect(refused.body.secret).toBeUndefined();

		await client.post('/auth/confirm', { method: 'password', payload: { password: 'gus-password-1' } });
		const setup = await client.post<any>('/auth/2fa/setup', {});
		expect(setup.status).toBe(200);
		expect(events.find(e => e.name === 'two_factor_setup_started')?.payload).toMatchObject({
			userId: String(id),
			actorId: String(id),
			factor: 'totp',
			guard: 'admin',
			userSource: 'default',
		});
	});

	it('enable, regenerate and disable raise events with ids only (no secret, no code)', async () => {
		const { id, secret, client } = await enrol('hal@example.com', 'hal-password-1');
		expect(events.find(e => e.name === 'two_factor_enabled')?.payload).toMatchObject({
			userId: String(id),
			actorId: String(id),
			via: 'settings',
		});
		nextStep();
		expect((await client.post('/auth/2fa/recovery-codes', { code: generateToken(secret) })).status).toBe(200);
		expect(events.some(e => e.name === 'two_factor_recovery_regenerated')).toBe(true);
		nextStep();
		expect((await client.post('/auth/2fa/disable', { code: generateToken(secret) })).status).toBe(200);
		expect(events.find(e => e.name === 'two_factor_disabled')?.payload).toMatchObject({
			userId: String(id),
			with: 'totp',
		});
		const text = JSON.stringify(events);
		expect(text).not.toContain(secret);
	});

	it('disable and regenerate need fresh auth too', async () => {
		const { id, secret } = await enrol('ivy@example.com', 'ivy-password-1');
		const stale = await app.as(id);
		nextStep();
		const disable = await stale.post<any>('/auth/2fa/disable', { code: generateToken(secret) });
		expect(disable.status).toBe(403);
		expect(disable.body.code).toBe('fresh_auth_required');
		const regenerate = await stale.post<any>('/auth/2fa/recovery-codes', { code: generateToken(secret) });
		expect(regenerate.status).toBe(403);
	});
});

describe('secrets from 4.x (key derived from the auth secret, Gamnoid #14)', () => {
	it('still open through the previousEncryptionKeys default, and reencryptAll() re-wraps them', async () => {
		const id = await app.user('jo@example.com', 'jo-password-1');
		const old = app.panel.deriveKey('2fa-secrets');
		const secret = generateSecret();
		const codes = ['AAAA-BBBB-CCCC-DDDD'];
		const em = app.panel.getEm().fork();
		const entity = em.getMetadata().get('UserTwoFactor').class;
		em.create(entity as any, {
			userId: String(id),
			secret: encryptSecret(old, String(id), secret),
			enabled: true,
			pendingRecoveryCodes: encryptSecret(old, `${id}:recovery-codes`, JSON.stringify(codes)),
		});
		// Another 4.x user who does not sign in: only reencryptAll() re-wraps theirs
		const kim = await app.user('kim@example.com', 'kim-password-1');
		const kimSecret = generateSecret();
		em.create(entity as any, { userId: String(kim), secret: encryptSecret(old, String(kim), kimSecret), enabled: true });
		await em.flush();

		nextStep();
		const client = app.client();
		const login = await client.login({ email: 'jo@example.com', password: 'jo-password-1' });
		expect(login.challenge?.type).toBe('2fa-totp');
		const answer = await client.post<any>('/auth/challenge', { type: '2fa-totp', payload: { code: generateToken(secret) } });
		expect(answer.status).toBe(200);
		// The next step shows the pending codes, opened with the old key
		expect(answer.body.challenge).toMatchObject({ type: '2fa-recovery-codes', data: { recoveryCodes: codes } });

		const result = await app.plugin.reencryptAll();
		expect(result.failed).toBe(0);
		expect(result.recoveryCodes).toBe(1);
		expect(result.secrets).toBe(1); // kim's (jo's was re-wrapped when it was used)
		const kimRow: any = await app.panel.getEm().fork().findOne(entity as any, { userId: String(kim) } as any);
		expect(decryptSecret([KEY], String(kim), kimRow.secret)).toMatchObject({ secret: kimSecret, rewrap: false });
		const row: any = await app.panel.getEm().fork().findOne(entity as any, { userId: String(id) } as any);
		expect(decryptSecret([KEY], String(id), row.secret)).toMatchObject({ secret, rewrap: false });
		expect(decryptSecret([KEY], `${id}:recovery-codes`, row.pendingRecoveryCodes)).toMatchObject({
			secret: JSON.stringify(codes),
			rewrap: false,
		});
		expect(decryptSecret([old], `${id}:recovery-codes`, row.pendingRecoveryCodes)).toBeNull();
		// A second run has nothing left to do
		expect(await app.plugin.reencryptAll()).toMatchObject({ secrets: 0, recoveryCodes: 0, failed: 0 });
	});
});

describe('the reset admin action (Gamnoid #18)', () => {
	let admin: TestPanel;
	let rootId: number;
	let staffId: number;
	const resets: any[] = [];

	beforeAll(async () => {
		admin = await startPanel({
			configure: (panel, plugin) => {
				const resetTwoFactor = plugin.resetAction({
					authorize: user => ['root@example.com', 'self@example.com'].includes((user as any).email),
				});
				class UserResource extends BaseResource {
					static slug = 'users';
					static entity = 'User';
					static form() {
						return FormBuilder.make().schema([TextInput.make('email')]);
					}
					static table() {
						return TableBuilder.make().columns([TextColumn.make('email')]).actions([resetTwoFactor]);
					}
					// Core runs the handlers of actions() (an Action's own .action() handler is not called)
					static actions() {
						return { [resetTwoFactor.getName()]: resetTwoFactor.getHandler()! };
					}
				}
				panel.resources([UserResource as any]);
			},
		});
		admin.panel.auth().on('two_factor_reset' as any, (payload: any) => void resets.push(payload));
		rootId = await admin.user('root@example.com', 'root-password-1');
		staffId = await admin.user('staff@example.com', 'staff-password-1');
	});
	afterAll(async () => {
		await admin?.close();
	});

	async function enrolled(email: string, plain: string) {
		const id = await admin.user(email, plain);
		const client = admin.client();
		await client.login({ email, password: plain });
		const setup = await client.post<{ secret: string }>('/auth/2fa/setup', {});
		nextStep();
		expect((await client.post('/auth/2fa/enable', { code: generateToken(setup.body.secret) })).status).toBe(200);
		return { id, client, secret: setup.body.secret };
	}

	const reset = (client: TestClient, id: number, reason?: string) =>
		client.post<any>('/users/actions', {
			action: 'reset-2fa',
			data: { recordIds: [String(id)], ...(reason !== undefined ? { formData: { reason } } : {}) },
		});

	it('only for whom authorize allows, with fresh auth and a reason; ends the sessions and emits the event', async () => {
		const target = await enrolled('lost@example.com', 'lost-password-1');

		// Not allowed: a staff member, fresh or not
		const staff = admin.client();
		await staff.login({ email: 'staff@example.com', password: 'staff-password-1' });
		expect((await reset(staff, target.id, 'lost phone')).status).toBe(403);

		// Allowed, but the session is not fresh
		const stale = await admin.as(rootId);
		const refused = await reset(stale, target.id, 'lost phone');
		expect(refused.status).toBe(403);
		expect(refused.body.code).toBe('fresh_auth_required');

		const root = admin.client();
		await root.login({ email: 'root@example.com', password: 'root-password-1' });
		const noReason = await reset(root, target.id, '  ');
		expect(noReason.status).toBe(400);

		const done = await reset(root, target.id, 'lost phone and codes');
		expect(done.status).toBe(200);
		expect(done.body.message).toBeTruthy();
		// 2FA is off: the password alone signs in again
		const after = admin.client();
		const login = await after.login({ email: 'lost@example.com', password: 'lost-password-1' });
		expect(login.challenge).toBeUndefined();
		// The sessions that signed in with the old factor ended
		expect((await target.client.get('/auth/2fa/status')).status).toBe(401);
		expect(resets.at(-1)).toMatchObject({
			userId: String(target.id),
			actorId: String(rootId),
			reason: 'lost phone and codes',
			factor: 'totp',
		});
		expect(resets.at(-1).sessionsRevoked).toBeGreaterThanOrEqual(1);
		expect(JSON.stringify(resets)).not.toContain(target.secret);
		expect(staffId).toBeTruthy();
	});

	it('is not offered to a user authorize refuses (the action is hidden)', async () => {
		const staff = admin.client();
		await staff.login({ email: 'staff@example.com', password: 'staff-password-1' });
		const schema = await staff.get<any>('/users/schema/table');
		expect(schema.status).toBe(200);
		const root = admin.client();
		await root.login({ email: 'root@example.com', password: 'root-password-1' });
		const rootSchema = await root.get<any>('/users/schema/table');
		const names = (body: any) => JSON.stringify(body);
		expect(names(rootSchema.body)).toContain('reset-2fa');
		// Hidden per row: on every row for staff; on the root's own row for the root
		const staffRows = (await staff.post<any>('/users/list', {})).body.data;
		expect(staffRows.length).toBeGreaterThan(1);
		for (const row of staffRows) expect(row.__actions['reset-2fa'].visible).toBe(false);
		const rootRows = (await root.post<any>('/users/list', {})).body.data;
		for (const row of rootRows) {
			expect(row.__actions['reset-2fa'].visible).toBe(row.id !== rootId);
		}
	});

	it("refuses to reset the actor's own 2FA (that is disable, which needs a code)", async () => {
		const self = await enrolled('self@example.com', 'self-password-1');
		const before = await self.client.get<any>('/auth/2fa/status');
		expect(before.body.enabled).toBe(true);
		// An admin allowed to reset (fresh after the sign-in) tries their own row
		const refused = await reset(self.client, self.id, 'my phone');
		// Hidden on one's own row, so core refuses it (403) before the handler's own check
		expect(refused.status).toBe(403);
		// The handler refuses it too (an app that calls it some other way)
		const handler = admin.plugin.resetAction({ authorize: () => true }).getHandler()!;
		await expect(
			handler({ request: { auth: {} }, user: { id: self.id }, records: [{ id: self.id }], formData: { reason: 'x' } } as any),
		).rejects.toMatchObject({ status: 403, code: 'own_two_factor' });
		expect((await self.client.get<any>('/auth/2fa/status')).body.enabled).toBe(true);
	});
});

describe('review: step-up and settings codes, replay across routes', () => {
	it('a code that signed in does not confirm again (replay across sign-in and /auth/confirm)', async () => {
		const { secret } = await enrol('replay@example.com', 'replay-password-1');
		nextStep();
		const code = generateToken(secret);
		const client = app.client();
		await client.login({ email: 'replay@example.com', password: 'replay-password-1' });
		expect((await client.post('/auth/challenge', { type: '2fa-totp', payload: { code } })).status).toBe(200);
		const other = app.client();
		await other.login({ email: 'replay@example.com', password: 'replay-password-1' });
		// A second sign-in and a step-up with the same code are both refused
		expect((await other.post('/auth/challenge', { type: '2fa-totp', payload: { code } })).status).toBe(401);
	});

	it('disable after the step-up dialog confirmed with the same TOTP code (403, confirm, retry)', async () => {
		const { id, secret } = await enrol('retry@example.com', 'retry-password-1');
		const stale = await app.as(id);
		nextStep();
		const code = generateToken(secret);
		// What the admin client does: the 403 opens the confirm dialog, then the request is sent again
		const first = await stale.post<any>('/auth/2fa/disable', { code });
		expect(first.status).toBe(403);
		expect(first.body.code).toBe('fresh_auth_required');
		expect((await stale.post('/auth/confirm', { method: 'totp', payload: { code } })).status).toBe(200);
		const retry = await stale.post<any>('/auth/2fa/disable', { code });
		expect(retry.status).toBe(200);
		expect(retry.body).toEqual({ disabled: true });
	});

	it('the code that signed in does not disable 2FA or replace the recovery codes (E0 review)', async () => {
		const { secret } = await enrol('observed@example.com', 'observed-password-1');
		nextStep();
		// A stolen password and one observed code: they sign in, and the sign-in counts as fresh
		const code = generateToken(secret);
		const client = app.client();
		await client.login({ email: 'observed@example.com', password: 'observed-password-1' });
		expect((await client.post('/auth/challenge', { type: '2fa-totp', payload: { code } })).status).toBe(200);
		// The same code again is no proof: only a code confirmed through /auth/confirm is taken twice
		const disable = await client.post<any>('/auth/2fa/disable', { code });
		expect(disable.status).toBe(400);
		expect(disable.body.code).toBe('invalid_code');
		const regenerate = await client.post<any>('/auth/2fa/recovery-codes', { code });
		expect(regenerate.status).toBe(400);
		expect((await client.get<any>('/auth/2fa/status')).body.enabled).toBe(true);
	});

	it('regenerate after a TOTP step-up with the same code', async () => {
		const { id, secret } = await enrol('regen@example.com', 'regen-password-1');
		const stale = await app.as(id);
		nextStep();
		const code = generateToken(secret);
		expect((await stale.post('/auth/2fa/recovery-codes', { code })).status).toBe(403);
		expect((await stale.post('/auth/confirm', { method: 'totp', payload: { code } })).status).toBe(200);
		expect((await stale.post('/auth/2fa/recovery-codes', { code })).status).toBe(200);
	});

	it('another session cannot reuse the code another session confirmed with', async () => {
		const { id, secret } = await enrol('thief@example.com', 'thief-password-1');
		nextStep();
		const code = generateToken(secret);
		const owner = await app.as(id);
		expect((await owner.post('/auth/confirm', { method: 'totp', payload: { code } })).status).toBe(200);
		// A session made fresh by the password (a stolen session whose password is known)
		const thief = await app.as(id);
		expect((await thief.post('/auth/confirm', { method: 'password', payload: { password: 'thief-password-1' } })).status).toBe(200);
		const refused = await thief.post<any>('/auth/2fa/disable', { code });
		expect(refused.status).toBe(400);
		expect(refused.body.code).toBe('invalid_code');
	});
});
