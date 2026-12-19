import { Migration } from '@mikro-orm/migrations';
import { sqlSchema } from '@maxal_studio/kratosjs';

/**
 * 2FA plugin migration — stores the time step of the last accepted code, so a code can be
 * used only once (4.0). Checks the column first: MySQL keeps the changes of a run that
 * failed, and the rerun must not add it twice.
 */
export class Migration20261215000000AddLastUsedStep extends Migration {
	async up(): Promise<void> {
		const schema = sqlSchema(this);
		if (await schema.hasColumn('user_two_factor', 'last_used_step')) return;
		const type = schema.dialect === 'sqlite' ? 'integer' : 'int';
		this.addSql(`alter table ${schema.q('user_two_factor')} add column ${schema.q('last_used_step')} ${type} null;`);
	}

	async down(): Promise<void> {
		const schema = sqlSchema(this);
		if (!(await schema.hasColumn('user_two_factor', 'last_used_step'))) return;
		this.addSql(`alter table ${schema.q('user_two_factor')} drop column ${schema.q('last_used_step')};`);
	}
}
