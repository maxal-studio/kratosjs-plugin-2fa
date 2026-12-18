import { Migration } from '@mikro-orm/migrations';
import { sqlDialect } from './dialect';

/**
 * 2FA plugin migration — stores the hashes of a user's unused recovery codes (4.0).
 */
export class Migration20261218000000AddRecoveryCodes extends Migration {
	async up(): Promise<void> {
		if (sqlDialect(this.driver.getPlatform()) === 'postgresql') {
			this.addSql('alter table "user_two_factor" add column "recovery_codes" text null;');
			return;
		}
		this.addSql('alter table `user_two_factor` add column `recovery_codes` text null;');
	}

	async down(): Promise<void> {
		if (sqlDialect(this.driver.getPlatform()) === 'postgresql') {
			this.addSql('alter table "user_two_factor" drop column "recovery_codes";');
			return;
		}
		this.addSql('alter table `user_two_factor` drop column `recovery_codes`;');
	}
}
