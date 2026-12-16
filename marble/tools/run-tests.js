'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, TARGET, DIR } = require('./test-target');

const tests = fs.readdirSync(__dirname)
  .filter(name => /^test-.*\.js$/.test(name) && name !== 'test-target.js')
  .sort();

function printSummary(passed, failed, notRun, elapsedMs) {
  const seconds = (elapsedMs / 1000).toFixed(1);
  console.log(`\nSummary: ${passed} passed, ${failed} failed, ${notRun} not run ` +
    `(MG_TEST_TARGET=${TARGET}, ${seconds}s)`);
}

function main() {
  const startedAt = Date.now();
  console.log(`Running ${tests.length} tests sequentially`);
  console.log(`Target: MG_TEST_TARGET=${TARGET} (${DIR})`);

  let passed = 0;
  for (let i = 0; i < tests.length; i++) {
    const name = tests[i];
    console.log(`\n[${i + 1}/${tests.length}] ${name}`);
    const result = spawnSync(process.execPath, [path.join(__dirname, name)], {
      cwd: ROOT,
      env: { ...process.env, MG_TEST_TARGET: TARGET },
      stdio: 'inherit'
    });

    if (result.error) {
      console.error(`Failed to start ${name}: ${result.error.message}`);
      printSummary(passed, 1, tests.length - i - 1, Date.now() - startedAt);
      return 1;
    }
    if (result.status !== 0) {
      const reason = result.signal ? `signal ${result.signal}` : `exit code ${result.status}`;
      console.error(`\nFAILED: ${name} (${reason}); stopping test run.`);
      printSummary(passed, 1, tests.length - i - 1, Date.now() - startedAt);
      return typeof result.status === 'number' && result.status > 0 ? result.status : 1;
    }
    passed++;
  }

  printSummary(passed, 0, 0, Date.now() - startedAt);
  return 0;
}

process.exitCode = main();
