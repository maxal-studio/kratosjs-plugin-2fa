import { afterAll, beforeAll, expect, it } from 'vitest';
import { BaseResource, FormBuilder, TableBuilder, TextColumn, TextInput } from '@maxal_studio/kratosjs';
import { startPanel, type TestPanel } from './panel';

/**
 * Its own file (one panel per process): the README makes the reset action at module scope,
 * before the plugin registers its translations. Its labels must still be translated when the
 * table schema is served, never the bare keys.
 */
let admin: TestPanel;

beforeAll(async () => {
	admin = await startPanel({
		configure: (panel, plugin) => {
			const resetTwoFactor = plugin.resetAction({ authorize: () => true });
			class UserResource extends BaseResource {
				static slug = 'users';
				static entity = 'User';
				static form() {
					return FormBuilder.make().schema([TextInput.make('email')]);
				}
				static table() {
					return TableBuilder.make().columns([TextColumn.make('email')]).actions([resetTwoFactor]);
				}
				static actions() {
					return { [resetTwoFactor.getName()]: resetTwoFactor.getHandler()! };
				}
			}
			panel.resources([UserResource as any]);
		},
	});
	await admin.user('root@example.com', 'root-password-1');
});

afterAll(async () => {
	await admin?.close();
});

it('translates the labels of an action made before the plugin registered', async () => {
	const root = admin.client();
	await root.login({ email: 'root@example.com', password: 'root-password-1' });
	const schema = await root.get<any>('/users/schema/table');
	const action = schema.body.schema.actions.find((a: any) => a.name === 'reset-2fa');
	expect(action.label).toBe('Reset two-factor');
	expect(action.modalHeading).toBe('Reset two-factor authentication');
	expect(action.modalDescription).toMatch(/^This removes/);
	expect(JSON.stringify(action.form)).toContain('"label":"Reason"');
});

it('cannot be made without authorize (no default that allows everyone)', () => {
	for (const options of [undefined, {}, { authorize: true }]) {
		expect(() => admin.plugin.resetAction(options as any)).toThrow(/authorize/);
	}
});
