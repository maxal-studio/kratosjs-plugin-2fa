import { Migration } from '@mikro-orm/migrations';
import { sqlDialect } from './dialect';

/**
 * 2FA plugin migration (4.0): the hashes of a user's unused recovery codes, and the codes
 * made at sign-in enrolment, encrypted until the user saves them.
 */
export class Migration20261218000000AddRecoveryCodes extends Migration {
	async up(): Promise<void> {
		const q = sqlDialect(this.driver.getPlatform()) === 'postgresql' ? '"' : '`';
		// One column per statement: SQLite adds one column at a time
		for (const column of ['recovery_codes', 'pending_recovery_codes']) {
			this.addSql(`alter table ${q}user_two_factor${q} add column ${q}${column}${q} text null;`);
		}
	}

	async down(): Promise<void> {
		const q = sqlDialect(this.driver.getPlatform()) === 'postgresql' ? '"' : '`';
		for (const column of ['pending_recovery_codes', 'recovery_codes']) {
			this.addSql(`alter table ${q}user_two_factor${q} drop column ${q}${column}${q};`);
		}
	}
}
