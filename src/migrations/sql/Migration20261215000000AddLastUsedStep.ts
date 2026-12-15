import { Migration } from '@mikro-orm/migrations';

/**
 * 2FA plugin migration — stores the time step of the last accepted code, so a code can be
 * used only once (4.0).
 */
export class Migration20261215000000AddLastUsedStep extends Migration {
	async up(): Promise<void> {
		this.addSql('alter table `user_two_factor` add column `last_used_step` int null;');
	}

	async down(): Promise<void> {
		this.addSql('alter table `user_two_factor` drop column `last_used_step`;');
	}
}
