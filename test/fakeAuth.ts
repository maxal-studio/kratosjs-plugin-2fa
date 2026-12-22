import { HttpError } from '@maxal_studio/kratosjs';

/**
 * The part of core's AuthService the plugin's unit tests need (`panel.auth()`): fresh auth
 * (always fresh unless `stale`), the factor budget (`max` wrong codes per user per factor
 * in 15 minutes, like core's `factorAttempts`) and the event emitter.
 */
export function fakeAuth(options: { max?: number } = {}) {
	const max = options.max ?? 10;
	const counts = new Map<string, { count: number; resetAt: number }>();
	const events: Array<{ name: string; payload: any }> = [];
	const state = { stale: false };
	const key = (m: string, s: string, id: string) => `factor:${m}:${s}:${id}`;
	const wait = (resetAt: number) => Math.max(1, (resetAt - Date.now()) / 1000);
	return {
		state,
		events,
		counts,
		confirmMethods: [] as any[],
		auth: {
			getPanelGuard: () => 'admin',
			getGuard: () => ({ users: 'default' }),
			assertFreshAuth: async (_req: unknown, _action: unknown) => {
				if (state.stale) throw new HttpError(403, 'Confirm first', { code: 'fresh_auth_required' });
			},
			revokeSessions: async () => ({ sessions: 0, tokens: 0 }),
			factors: {
				blocked: async (m: string, s: string, id: string) => {
					const e = counts.get(key(m, s, id));
					return e && e.count >= max && e.resetAt > Date.now() ? wait(e.resetAt) : null;
				},
				failed: async (m: string, s: string, id: string) => {
					const k = key(m, s, id);
					const e = counts.get(k);
					const next =
						e && e.resetAt > Date.now() ? { ...e, count: e.count + 1 } : { count: 1, resetAt: Date.now() + 900_000 };
					counts.set(k, next);
					return next.count >= max ? wait(next.resetAt) : null;
				},
				// Core 5.0's reserve: count first (count > max refuses), so a wrong answer needs no `failed`
				reserve: async (m: string, s: string, id: string) => {
					const k = key(m, s, id);
					const e = counts.get(k);
					const next =
						e && e.resetAt > Date.now() ? { ...e, count: e.count + 1 } : { count: 1, resetAt: Date.now() + 900_000 };
					counts.set(k, next);
					return next.count > max ? wait(next.resetAt) : null;
				},
				release: async (m: string, s: string, id: string) => {
					const e = counts.get(key(m, s, id));
					if (e) e.count = Math.max(0, e.count - 1);
				},
				succeeded: async (m: string, s: string, id: string) => void counts.delete(key(m, s, id)),
			},
			events: { emit: async (name: string, payload: any) => void events.push({ name, payload }) },
		},
	};
}
