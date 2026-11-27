'use strict';

const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

/**
 * @param {string} envPath
 */
function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) {
    return;
  }
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eq = line.indexOf('=');
    if (eq === -1) {
      continue;
    }
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1);
    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/**
 * Deploy-time database changes that Sequelize `sync({ alter: true })` cannot
 * make (it never drops tables). Each file in `db-migrations/` exports
 * `up({ query, uploadRoot, log })`. They run on every API deploy, in file-name
 * order, so each one must be idempotent (`DROP TABLE IF EXISTS`, ...).
 *
 * @param {import('mysql2/promise').Connection} connection
 * @param {string} migrationsDir
 */
async function runMigrations(connection, migrationsDir) {
  if (!fs.existsSync(migrationsDir)) {
    return;
  }
  const files = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.cjs'))
    .map((entry) => entry.name)
    .sort();

  for (const file of files) {
    const migration = require(path.join(migrationsDir, file));
    process.stdout.write(`Migration ${file}: ${migration.description || ''}\n`);
    await migration.up({
      query: (sql) => connection.query(sql),
      uploadRoot: process.env.UPLOAD_ROOT,
      log: (message) => process.stdout.write(`  ${message}\n`),
    });
  }
}

/** @param {string} viewsDir */
function listViewFiles(viewsDir) {
  if (!fs.existsSync(viewsDir)) {
    return [];
  }
  return fs
    .readdirSync(viewsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
}

async function main() {
  loadDotEnv(path.join(process.cwd(), '.env'));

  const migrationsDir = path.join(process.cwd(), 'db-migrations');
  const viewsDir = path.join(process.cwd(), 'sql-views');
  const viewFiles = listViewFiles(viewsDir);

  if (!fs.existsSync(migrationsDir) && viewFiles.length === 0) {
    console.log('No db-migrations or SQL view files: skipping.');
    return;
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    multipleStatements: true,
  });

  try {
    await runMigrations(connection, migrationsDir);
    for (const file of viewFiles) {
      const sql = fs.readFileSync(path.join(viewsDir, file), 'utf8');
      process.stdout.write(`Applying ${file}...\n`);
      await connection.query(sql);
    }
    process.stdout.write('Database changes and SQL views applied.\n');
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

module.exports = { runMigrations };
