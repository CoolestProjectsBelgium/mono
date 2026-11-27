'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * Puppeteer was removed from the API: slides are rendered on the Pi and
 * certificates are printed from the browser. This drops the render-cache
 * tables and the PNG/PDF files they pointed at.
 *
 * Sequelize `sync({ alter: true })` never drops tables, and the leftover
 * `CertificateRenders` rows hold foreign keys (no ON DELETE) on Projects,
 * Users and Events, so they would block deleting those records.
 *
 * Only the cache files are removed. Slide backdrops
 * (`slide-<id>-upload.<ext>`) and the `assets/` folders stay.
 */
const CACHE_FILES = {
  presentations: /^slide-\d+(?:-\d+)?-\d+x\d+\.png$/,
  certificates: /^certificate-\d+-\d+\.pdf$/,
};

/**
 * @param {string} uploadRoot
 * @returns {string[]} removed file paths
 */
function removeCachedFiles(uploadRoot) {
  const removed = [];
  for (const [tree, pattern] of Object.entries(CACHE_FILES)) {
    const treeDir = path.join(uploadRoot, tree);
    if (!fs.existsSync(treeDir)) {
      continue;
    }
    for (const eventDir of fs.readdirSync(treeDir, { withFileTypes: true })) {
      if (!eventDir.isDirectory() || !/^\d+$/.test(eventDir.name)) {
        continue;
      }
      const dir = path.join(treeDir, eventDir.name);
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile() && pattern.test(entry.name)) {
          const file = path.join(dir, entry.name);
          fs.unlinkSync(file);
          removed.push(file);
        }
      }
    }
  }
  return removed;
}

module.exports = {
  description: 'Drop the Puppeteer render caches (tables and cached files)',
  removeCachedFiles,
  /**
   * @param {{ query: (sql: string) => Promise<unknown>, uploadRoot?: string, log: (msg: string) => void }} ctx
   */
  async up({ query, uploadRoot, log }) {
    await query('DROP TABLE IF EXISTS `CertificateRenders`, `PresentationRenders`');
    if (!uploadRoot) {
      log('UPLOAD_ROOT not set: cached render files left in place.');
      return;
    }
    const removed = removeCachedFiles(uploadRoot);
    log(`Removed ${removed.length} cached render file(s).`);
  },
};
