import crypto from 'crypto';
import { EntitySchema } from '@mikro-orm/core';
import { SqliteDriver } from '@mikro-orm/sqlite';
import { Panel, entityUsers, hashPassword, password, type AuthConfig } from '@maxal_studio/kratosjs';
import { InMemoryHttpAdapter, MemoryAuthStore, createTestClient, type TestClient } from '@maxal_studio/kratosjs/testing';
import { TwoFactorPlugin, type TwoFactorPluginOptions } from '../src/TwoFactorPlugin';

process.env.NODE_ENV ??= 'test';

export const SECRET = 'a-test-secret-that-is-long-enough-for-the-panel-0123456789';
/** The plugin's own key (5.0: required in production). */
export const KEY = crypto.randomBytes(32);

export interface TestPanel {
	panel: Panel;
	plugin: TwoFactorPlugin;
	store: MemoryAuthStore;
	User: EntitySchema<any>;
	/** A user with this email and password; returns its id. */
	user(email: string, plain: string): Promise<number>;
	/** A client without a session. */
	client(): TestClient;
	/** A client with a session for the user that is not fresh (the test client's actingAs). */
	as(userId: number): Promise<TestClient>;
	close(): Promise<void>;
}

/**
 * A real core Panel over in-memory SQLite (users and the plugin's table), a MemoryAuthStore
 * and the in-memory HTTP adapter: sign-in, challenges, /auth/confirm and the plugin's routes
 * run as in an app.
 */
export async function startPanel(
	options: {
		plugin?: TwoFactorPluginOptions;
		auth?: Partial<AuthConfig>;
		configure?: (panel: Panel, plugin: TwoFactorPlugin) => void;
	} = {},
): Promise<TestPanel> {
	const User = new EntitySchema<any>({
		name: 'User',
		properties: {
			id: { type: 'number', primary: true, autoincrement: true },
			email: { type: 'string', unique: true },
			password: { type: 'string', nullable: true },
			name: { type: 'string', nullable: true },
		} as any,
	});
	const store = new MemoryAuthStore();
	const plugin = new TwoFactorPlugin({ encryptionKey: KEY, ...options.plugin });
	const panel = Panel.make('admin')
		.httpAdapter(new InMemoryHttpAdapter())
		.adminClient(false)
		.orm(
			{ driver: SqliteDriver, dbName: ':memory:', entities: [User], allowGlobalContext: true },
			{ migrate: false, updateSchema: true },
		)
		.auth({
			secret: SECRET,
			store,
			users: { default: entityUsers({ entity: User }) },
			methods: [password({ cost: 4 })],
			...options.auth,
		} as AuthConfig);
	options.configure?.(panel, plugin);
	panel.plugins([plugin]);
	await panel.start(0);
	return {
		panel,
		plugin,
		store,
		User,
		async user(email, plain) {
			const em = panel.getEm().fork();
			const row: any = em.create(User, { email, password: await hashPassword(plain) });
			await em.flush();
			return row.id;
		},
		client: () => createTestClient(panel),
		as: userId => createTestClient(panel).actingAs({ id: userId }),
		close: () => panel.stop(),
	};
}
