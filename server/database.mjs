import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function connect(filename = process.env.VINEA_DB || "data/vinea.sqlite") {
  mkdirSync(dirname(resolve(filename)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
  const migrations = ["0000_vineyard_routes.sql", "0001_field_teams.sql", "0002_accounts.sql"];
  db.exec("BEGIN IMMEDIATE");
  try {
    const version = db.prepare("PRAGMA user_version").get().user_version;
    if (version > migrations.length) throw Error("Database requires a newer server");
    for (const file of migrations.slice(version)) {
      db.exec(readFileSync(new URL("../sync/" + file, import.meta.url), "utf8"));
    }
    db.exec("PRAGMA user_version=" + migrations.length);
    db.exec("COMMIT");
    return db;
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }
}

// Adapt the existing paired-route queries to the local SQLite transaction API.
export function routeDatabase(db) {
  return {
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        bind(...values) {
          const all = () => ({ results: statement.all(...values) });
          const run = () => statement.run(...values);
          return { first: () => statement.get(...values), all, run: statement.columns().length ? all : run };
        },
      };
    },
    batch(statements) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((statement) => statement.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
