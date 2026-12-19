import { Migration } from '@mikro-orm/migrations';
import { sqlDialect } from '@maxal_studio/kratosjs';

/**
 * 2FA plugin migration — creates the table that stores per-user TOTP secrets
 * (MySQL/MariaDB, PostgreSQL or SQLite).
 */
export class Migration20260101000000CreateUserTwoFactor extends Migration {
	async up(): Promise<void> {
		const dialect = sqlDialect(this.driver.getPlatform());
		if (dialect === 'postgresql') {
			this.addSql(`
				create table if not exists "user_two_factor" (
					"id" serial primary key,
					"user_id" varchar(255) not null,
					"secret" varchar(255) not null,
					"enabled" boolean not null default false,
					"created_at" timestamptz not null,
					constraint "user_two_factor_user_id_unique" unique ("user_id")
				);
			`);
			return;
		}
		if (dialect === 'sqlite') {
			this.addSql(`
				create table if not exists \`user_two_factor\` (
					\`id\` integer not null primary key autoincrement,
					\`user_id\` text not null,
					\`secret\` text not null,
					\`enabled\` integer not null default 0,
					\`created_at\` datetime not null
				);
			`);
			this.addSql(
				'create unique index if not exists `user_two_factor_user_id_unique` on `user_two_factor` (`user_id`);',
			);
			return;
		}
		this.addSql(`
			create table if not exists \`user_two_factor\` (
				\`id\` int unsigned not null auto_increment primary key,
				\`user_id\` varchar(255) not null,
				\`secret\` varchar(255) not null,
				\`enabled\` tinyint(1) not null default 0,
				\`created_at\` datetime not null,
				unique key \`user_two_factor_user_id_unique\` (\`user_id\`)
			) default character set utf8mb4 engine = InnoDB;
		`);
	}

	async down(): Promise<void> {
		const quote = sqlDialect(this.driver.getPlatform()) === 'postgresql' ? '"' : '`';
		this.addSql(`drop table if exists ${quote}user_two_factor${quote};`);
	}
}
