#!/usr/bin/env node
// Usage: node build_tools/bin/count-tests.mjs <test-output.log>
// Prints the shields.io endpoint JSON for the README's unit-test badge.
import { readFileSync } from 'node:fs';
import { badgeFor, countTests } from '../lib/test-counts.mjs';

const [file] = process.argv.slice(2);
if (!file) {
  console.error('Usage: count-tests.mjs <test-output.log>');
  process.exit(2);
}

const counts = countTests(readFileSync(file, 'utf8'));
if (counts.passed === 0 && counts.failed === 0) {
  console.error(`No test summaries found in ${file}`);
  process.exit(1);
}
console.error(
  `${counts.passed} passed, ${counts.failed} failed in ${counts.suites} suites`,
);
console.log(JSON.stringify(badgeFor(counts)));
