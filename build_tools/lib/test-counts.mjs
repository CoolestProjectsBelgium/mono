// Counts the tests in a CI log for the README's unit-test badge.
// Understands Vitest's summary line and node --test's summary (spec or TAP).

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

// Vitest: "      Tests  406 passed (406)" or "Tests  2 failed | 404 passed (406)".
// Two spaces after "Tests" keep "Test Files  62 passed" out.
const VITEST_TESTS = /^\s*Tests\s{2,}(.*)$/;
// node --test: "ℹ pass 9" (spec reporter) or "# pass 9" (TAP reporter).
const NODE_SUMMARY = /^\s*(?:ℹ|#)\s+(pass|fail)\s+(\d+)\s*$/;

/**
 * @param {string} log
 * @returns {{ passed: number, failed: number, suites: number }}
 */
export function countTests(log) {
  let passed = 0;
  let failed = 0;
  let suites = 0;
  for (const raw of log.split(/\r?\n/)) {
    const line = raw.replace(ANSI, '');
    const vitest = VITEST_TESTS.exec(line);
    if (vitest) {
      const pass = /(\d+) passed/.exec(vitest[1]);
      const fail = /(\d+) failed/.exec(vitest[1]);
      if (pass || fail) {
        passed += pass ? Number(pass[1]) : 0;
        failed += fail ? Number(fail[1]) : 0;
        suites += 1;
      }
      continue;
    }
    const node = NODE_SUMMARY.exec(line);
    if (node) {
      if (node[1] === 'pass') {
        passed += Number(node[2]);
        suites += 1;
      } else {
        failed += Number(node[2]);
      }
    }
  }
  return { passed, failed, suites };
}

/**
 * A shields.io endpoint document: https://shields.io/badges/endpoint-badge
 * @param {{ passed: number, failed: number }} counts
 */
export function badgeFor({ passed, failed }) {
  return {
    schemaVersion: 1,
    label: 'unit tests',
    message:
      failed > 0 ? `${failed} failed, ${passed} passed` : `${passed} passed`,
    color: failed > 0 ? 'red' : 'brightgreen',
  };
}
