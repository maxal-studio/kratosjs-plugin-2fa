import { MikroORM } from "@mikro-orm/core";
import { Migrator } from "@mikro-orm/migrations";
import { MySqlDriver } from "@mikro-orm/mysql";
import { PostgreSqlDriver } from "@mikro-orm/postgresql";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { describe, expect, it } from "vitest";
import { createUserTwoFactorEntity } from "../../entities/UserTwoFactor";
import { Migration20260101000000CreateUserTwoFactor } from "./Migration20260101000000CreateUserTwoFactor";
import { Migration20261215000000AddLastUsedStep } from "./Migration20261215000000AddLastUsedStep";
import { Migration20261218000000AddRecoveryCodes } from "./Migration20261218000000AddRecoveryCodes";

/**
 * The plugin's migrations on every SQL database it supports: up, a row written and read
 * back through the plugin's entity (the table matches it), then down. SQLite always runs;
 * set TEST_POSTGRES_URL / TEST_MYSQL_URL to run PostgreSQL and MySQL too.
 */
const migrations = [
  Migration20260101000000CreateUserTwoFactor,
  Migration20261215000000AddLastUsedStep,
  Migration20261218000000AddRecoveryCodes,
];

const databases = [
  { name: "sqlite", options: { driver: SqliteDriver, dbName: ":memory:" } },
  ...(process.env.TEST_POSTGRES_URL
    ? [
        {
          name: "postgresql",
          options: {
            driver: PostgreSqlDriver,
            clientUrl: process.env.TEST_POSTGRES_URL,
          },
        },
      ]
    : []),
  ...(process.env.TEST_MYSQL_URL
    ? [
        {
          name: "mysql",
          options: {
            driver: MySqlDriver,
            clientUrl: process.env.TEST_MYSQL_URL,
          },
        },
      ]
    : []),
];

async function initOrm(options: object) {
  return MikroORM.init({
    ...(options as any),
    entities: [createUserTwoFactorEntity("sql")],
    extensions: [Migrator],
    allowGlobalContext: true,
    migrations: {
      tableName: "plugin_migrations_test",
      snapshot: false,
      migrationsList: migrations.map((MigrationClass) => ({
        name: MigrationClass.name,
        class: MigrationClass,
      })),
    },
  });
}

describe.each(databases)("migrations on $name", ({ name, options }) => {
  // MySQL keeps the schema changes of a migration that failed half-way: the rerun must
  // finish the job instead of failing on the column the first run added.
  it.each([
    [Migration20260101000000CreateUserTwoFactor.name, "last_used_step", "int"],
    [Migration20261215000000AddLastUsedStep.name, "recovery_codes", "text"],
  ])("reruns after a failed run kept a column (after %s: %s)", async (doneUpTo, column, type) => {
    const orm = await initOrm(options);
    try {
      await orm.migrator.up({ to: doneUpTo });
      const q = name === "postgresql" ? '"' : "`";
      await orm.em
        .getConnection()
        .execute(`alter table ${q}user_two_factor${q} add column ${q}${column}${q} ${type} null;`);
      await orm.migrator.up();
      expect(await orm.migrator.getPending()).toHaveLength(0);
      await orm.migrator.down({ to: 0 });
    } finally {
      await orm.schema.drop({ dropMigrationsTable: true }).catch(() => undefined);
      await orm.close(true);
    }
  });


  it("create a table the entity can use, and drop it again", async () => {
    const Entity = createUserTwoFactorEntity("sql");
    const orm = await MikroORM.init({
      ...(options as any),
      entities: [Entity],
      extensions: [Migrator],
      allowGlobalContext: true,
      migrations: {
        tableName: "plugin_migrations_test",
        snapshot: false,
        migrationsList: migrations.map((MigrationClass) => ({
          name: MigrationClass.name,
          class: MigrationClass,
        })),
      },
    });
    try {
      await orm.migrator.up();
      const em = orm.em.fork();
      em.create(Entity as any, {
        userId: "user-1",
        secret: "enc1:" + "S".repeat(120),
        enabled: true,
        lastUsedStep: 12345,
        recoveryCodes: JSON.stringify(["a".repeat(64), "b".repeat(64)]),
        pendingRecoveryCodes: "enc1:" + "P".repeat(600),
      });
      await em.flush();
      const [row] = await orm.em.fork().find(Entity as any, {});
      expect(row).toMatchObject({
        userId: "user-1",
        enabled: true,
        lastUsedStep: 12345,
      });
      expect(JSON.parse((row as any).recoveryCodes)).toHaveLength(2);
      // Encrypted codes waiting to be saved: longer than a varchar(255)
      expect((row as any).pendingRecoveryCodes).toHaveLength(605);
      await orm.migrator.down({ to: 0 });
      await expect(orm.em.fork().find(Entity as any, {})).rejects.toThrow();
    } finally {
      await orm.schema
        .drop({ dropMigrationsTable: true })
        .catch(() => undefined);
      await orm.close(true);
    }
  });
});
