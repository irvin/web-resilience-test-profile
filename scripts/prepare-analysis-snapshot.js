'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const RESEARCH_REVISION = '1f9e1980640ab497c493a8b0bbe53969ea522a41';
const RESULTS_REVISION = 'c1bf6c5912df6215def7591108aa88a8266b79e7';
const ROOT = path.resolve(__dirname, '..');
const RESULTS_DIR = path.join(ROOT, 'test-result');

function git(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
}

const [researchArg, outputArg, ...extra] = process.argv.slice(2);
assert.ok(researchArg && outputArg && !extra.length,
  'Usage: node scripts/prepare-analysis-snapshot.js <research-checkout> <new-output-directory>');
const research = fs.realpathSync(researchArg);
const output = path.resolve(outputArg);
assert.ok(!fs.existsSync(output), 'Choose a new output directory');
assert.equal(git(research, ['rev-parse', 'HEAD']), RESEARCH_REVISION,
  'Check out the documented research revision before exporting');
assert.equal(git(research, ['status', '--porcelain', '--', 'http-status.js',
  'response-header-location.js', 'cf-ray-location.js']), '', 'Research correction modules must be clean');
assert.equal(git(RESULTS_DIR, ['rev-parse', 'HEAD']), RESULTS_REVISION,
  'Initialize test-result at the documented revision before exporting');
assert.equal(git(RESULTS_DIR, ['status', '--porcelain']), '', 'The test-result submodule must be clean');

const { isHttpErrorStatus } = require(path.join(research, 'http-status.js'));
const { correctSavedHeaderLocations } = require(path.join(research, 'response-header-location.js'));

const readResult = file => fs.readFileSync(path.join(RESULTS_DIR, file), 'utf8');
const lines = readResult('statistic.tsv').trimEnd().split(/\r?\n/).slice(1);
const rows = new Map(lines.map(line => {
  const columns = line.split('\t');
  return [columns[0], columns];
}));
assert.equal(rows.size, lines.length, 'The published TSV must contain unique URLs');

const records = new Map();
for (const file of fs.readdirSync(RESULTS_DIR).filter(name => name.endsWith('.json')).sort()) {
  const raw = JSON.parse(readResult(file));
  if (isHttpErrorStatus(raw.httpStatus) || !rows.has(raw.url)) continue;
  const { data } = correctSavedHeaderLocations(raw);
  const { domestic, foreign } = data.test_results;
  assert.deepEqual([domestic.cloud, domestic.direct, foreign.cloud, foreign.direct],
    [2, 3, 5, 6].map(i => Number(rows.get(data.url)[i])), `TSV count mismatch: ${file}`);
  records.set(file, {
    ...data,
    analysis_snapshot: {
      rule: 'response-header-terminal-v1',
      raw_revision: RESULTS_REVISION,
      raw_file: file,
    },
  });
  rows.delete(data.url);
}
assert.equal(rows.size, 0, 'Every URL in the published TSV must have a matching JSON');
assert.equal(records.size, 2162, 'Expected 2,162 sites in the July 21 analysis snapshot');

fs.mkdirSync(output);
for (const [file, data] of records) {
  fs.writeFileSync(path.join(output, file), JSON.stringify(data) + '\n');
}
for (const file of ['statistic.tsv', 'overall-result.tsv']) {
  fs.copyFileSync(path.join(RESULTS_DIR, file), path.join(output, file));
}
fs.mkdirSync(path.join(output, 'img'));
for (const suffix of ['.png', '.svg', '.en.png', '.en.svg', '.zh-TW.png', '.zh-TW.svg']) {
  const file = 'overall-result' + suffix;
  fs.copyFileSync(path.join(RESULTS_DIR, 'img', file), path.join(output, 'img', file));
}
console.log(`Exported ${records.size} corrected results to ${output}`);
