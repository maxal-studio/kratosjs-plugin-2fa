import { Migration } from '@mikro-orm/migrations';
import { sqlSchema } from '@maxal_studio/kratosjs';

/**
 * 2FA plugin migration (4.0): the hashes of a user's unused recovery codes, and the codes
 * made at sign-in enrolment, encrypted until the user saves them. Each column is added only
 * when missing: MySQL keeps the first column of a run that failed on the second.
 */
export class Migration20261218000000AddRecoveryCodes extends Migration {
	async up(): Promise<void> {
		const schema = sqlSchema(this);
		// One column per statement: SQLite adds one column at a time
		for (const column of ['recovery_codes', 'pending_recovery_codes']) {
			if (await schema.hasColumn('user_two_factor', column)) continue;
			this.addSql(`alter table ${schema.q('user_two_factor')} add column ${schema.q(column)} text null;`);
		}
	}

	async down(): Promise<void> {
		const schema = sqlSchema(this);
		for (const column of ['pending_recovery_codes', 'recovery_codes']) {
			if (!(await schema.hasColumn('user_two_factor', column))) continue;
			this.addSql(`alter table ${schema.q('user_two_factor')} drop column ${schema.q(column)};`);
		}
	}
}
