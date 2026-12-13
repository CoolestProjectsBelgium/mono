'use strict';

/**
 * `PresentationCheckins` rows were unique per (accountId, ipAddress). At a
 * venue every Pi usually reaches the API through the same NAT, so they all
 * landed on one row. Rows are now unique per (accountId, ipAddress,
 * deviceName), with the Pi's hostname as `deviceName`.
 *
 * `sync({ alter: true })` adds the column but never drops the old unique
 * index, which would keep merging the Pis. It can't simply be dropped either:
 * it is the only index on `accountId`, which the foreign key to `Accounts`
 * needs. So one ALTER TABLE adds the column if it is missing (this runs
 * before the API restarts and syncs), drops the old index and adds the new
 * one, which starts with `accountId` and so serves the foreign key.
 *
 * Idempotent: a missing table is skipped (sync creates it with the new
 * index), and a table that already has the new index is left alone.
 */
const TABLE = 'PresentationCheckins';
const OLD_INDEX = 'presentation-checkin-account-ip-unique';
const NEW_INDEX = 'presentation-checkin-device-unique';
const NEW_COLUMNS = ['accountId', 'ipAddress', 'deviceName'];

function rowsOf(result) {
  return Array.isArray(result) && Array.isArray(result[0]) ? result[0] : [];
}

/**
 * The ALTER TABLE clauses still needed, given the table's columns and the
 * columns of each index by name. Empty when nothing is left to do.
 *
 * @param {string[]} columns
 * @param {Record<string, string[]>} indexes
 * @returns {string[]}
 */
function plan(columns, indexes) {
  const clauses = [];
  if (!columns.includes('deviceName')) {
    clauses.push(
      "ADD COLUMN `deviceName` VARCHAR(63) NOT NULL DEFAULT '' AFTER `ipAddress`",
    );
  }
  if (indexes[OLD_INDEX]) {
    clauses.push(`DROP INDEX \`${OLD_INDEX}\``);
  }
  const current = indexes[NEW_INDEX];
  if (current && current.join(',') !== NEW_COLUMNS.join(',')) {
    clauses.push(`DROP INDEX \`${NEW_INDEX}\``);
  }
  if (!current || current.join(',') !== NEW_COLUMNS.join(',')) {
    clauses.push(
      `ADD UNIQUE INDEX \`${NEW_INDEX}\` (${NEW_COLUMNS.map((c) => `\`${c}\``).join(', ')})`,
    );
  }
  return clauses;
}

module.exports = {
  description:
    'Key PresentationCheckins by (accountId, ipAddress, deviceName) so Pis behind one NAT get a row each',
  plan,
  async up({ query, log }) {
    const columns = rowsOf(
      await query(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}'`,
      ),
    ).map((row) => row.COLUMN_NAME);
    if (columns.length === 0) {
      log(`${TABLE}: table not found, skipped.`);
      return;
    }

    /** @type {Record<string, string[]>} */
    const indexes = {};
    for (const row of rowsOf(
      await query(
        `SELECT INDEX_NAME, COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${TABLE}' ORDER BY INDEX_NAME, SEQ_IN_INDEX`,
      ),
    )) {
      (indexes[row.INDEX_NAME] ??= []).push(row.COLUMN_NAME);
    }

    const clauses = plan(columns, indexes);
    if (clauses.length === 0) {
      log(`${TABLE}: already keyed by device name.`);
      return;
    }
    await query(`ALTER TABLE \`${TABLE}\` ${clauses.join(', ')}`);
    log(`${TABLE}: ${clauses.join('; ')}.`);
  },
};
