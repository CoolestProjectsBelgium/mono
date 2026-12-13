'use strict';

/**
 * `Users` and `Registrations` used to have a unique index on `email` alone,
 * named `email-event-unique-user` / `email-event-unique`. The models now
 * declare the same names over (`eventId`, `email`) so returning participants
 * can register for a new event. `sync({ alter: true })` does not touch an
 * index that already exists under that name, so the old single-column index
 * would stay in place. Replace it with the composite one here.
 *
 * Idempotent: tables or columns that do not exist yet are skipped (sync
 * creates the index on a fresh table), and an index that already matches is
 * left alone.
 */
const INDEXES = [
  { table: 'Users', name: 'email-event-unique-user' },
  { table: 'Registrations', name: 'email-event-unique' },
];
const COLUMNS = ['eventId', 'email'];

function rowsOf(result) {
  return Array.isArray(result) && Array.isArray(result[0]) ? result[0] : [];
}

module.exports = {
  description:
    'Replace the email-only unique indexes with (eventId, email) composites on Users and Registrations',
  async up({ query, log }) {
    for (const { table, name } of INDEXES) {
      const columns = rowsOf(
        await query(
          `SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${table}'`,
        ),
      ).map((row) => row.COLUMN_NAME);
      if (columns.length === 0) {
        log(`${table}: table not found, skipped.`);
        continue;
      }

      const indexed = rowsOf(
        await query(
          `SELECT COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${table}' AND INDEX_NAME = '${name}' ORDER BY SEQ_IN_INDEX`,
        ),
      ).map((row) => row.COLUMN_NAME);

      if (indexed.join(',') === COLUMNS.join(',')) {
        log(`${table}: ${name} already composite.`);
        continue;
      }
      if (indexed.length > 0) {
        await query(`ALTER TABLE \`${table}\` DROP INDEX \`${name}\``);
        log(`${table}: dropped ${name} (${indexed.join(', ')}).`);
      }
      if (COLUMNS.every((column) => columns.includes(column))) {
        await query(
          `ALTER TABLE \`${table}\` ADD UNIQUE INDEX \`${name}\` (\`eventId\`, \`email\`)`,
        );
        log(`${table}: created ${name} (eventId, email).`);
      } else {
        log(`${table}: eventId/email missing, sync will create ${name}.`);
      }
    }
  },
};
