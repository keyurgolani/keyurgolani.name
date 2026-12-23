// The release scan's policy and its expiring exceptions, on fixture Grype
// output (ci/release/fixtures/grype-*.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import {
  EXCEPTIONS_FILE,
  evaluateDeps,
  evaluateImage,
  findingsOf,
  main,
  run,
  parseDate,
  readExceptions,
  renderReport,
} from './scan-gate.mjs';

const grype = (name) =>
  findingsOf(JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')));
const ON = parseDate('2026-10-23');
const entry = (fields = {}) => ({
  id: 'CVE-2026-1001',
  package: 'libcrypto3',
  reason: 'Test entry.',
  owner: 'keyurgolani',
  expires: '2026-11-30',
  ...fields,
});
const yaml = (entries) =>
  `exceptions:\n${entries
    .map(
      (e) =>
        `  - ${Object.entries(e)
          .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
          .join('\n    ')}`,
    )
    .join('\n')}\n`;
const exceptions = (entries) => readExceptions(yaml(entries), { on: ON });

test('the image fails on a fixable Critical or High finding, and only on one', () => {
  const verdict = evaluateImage(grype('grype-image'), []);
  assert.equal(verdict.ok, false);
  assert.deepEqual(
    verdict.failing.map((f) => `${f.severity} ${f.id} ${f.package}`),
    ['Critical CVE-2026-1001 libcrypto3', 'High GHSA-AAAA-BBBB-CCCC cross-spawn'],
  );
  // Not fixed and won't fix are reported, never failed. Medium is neither.
  assert.deepEqual(
    verdict.unfixable.map((f) => f.id),
    ['CVE-2026-1002', 'CVE-2026-1005'],
  );
  assert.equal(evaluateImage(grype('grype-clean'), []).ok, true);
});

test('an exception lets one finding through, by id or alias, in its package only', () => {
  const { exceptions: list, problems } = exceptions([
    entry(),
    entry({ id: 'CVE-2026-1003', package: 'cross-spawn' }),
  ]);
  assert.deepEqual(problems, []);
  const verdict = evaluateImage(grype('grype-image'), list);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.excepted.length, 2);
  // The same id in another package doesn't match.
  const elsewhere = exceptions([entry({ package: 'libssl3' })]).exceptions;
  assert.equal(evaluateImage(grype('grype-image'), elsewhere).failing.length, 2);
});

/** A fixture's findings as one platform's image report gives them: Grype's source names its os and architecture. */
const onPlatform = (name, os, architecture) => {
  const report = JSON.parse(
    readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'),
  );
  return findingsOf({
    ...report,
    source: { ...report.source, target: { ...report.source.target, os, architecture } },
  });
};
const RELEASE_PLATFORMS = parse(
  readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8'),
).env.PLATFORMS.split(',');

// v1.0.2's 12 busybox entries were arm64's: Alpine's aarch64 mirror still had busybox 1.37.0-r32
// when x86_64 built r35. An entry that matched by id and package alone would have let the same
// finding through on amd64 too, or at any other version.
test('an exception scoped to a platform and a version covers its finding there, and nowhere else', () => {
  const arm64 = onPlatform('grype-image', 'linux', 'arm64');
  const amd64 = onPlatform('grype-image', 'linux', 'amd64');
  assert.deepEqual([...new Set(arm64.map((f) => f.platform))], ['linux/arm64']);
  assert.deepEqual([...new Set(amd64.map((f) => f.platform))], ['linux/amd64']);
  const { exceptions: scoped, problems } = exceptions([
    entry({ platform: 'linux/arm64', version: '3.5.1-r0' }),
    entry({
      id: 'CVE-2026-1003',
      package: 'cross-spawn',
      platform: 'linux/arm64',
      version: '7.0.3',
    }),
  ]);
  assert.deepEqual(problems, []);
  // On arm64, at those versions, both are let through.
  assert.equal(evaluateImage(arm64, scoped).ok, true);
  // On amd64 the same findings fail, as with no entry at all.
  const failing = (verdict) => verdict.failing.map((f) => `${f.platform} ${f.id} ${f.package}`);
  assert.deepEqual(failing(evaluateImage(amd64, scoped)), [
    'linux/amd64 CVE-2026-1001 libcrypto3',
    'linux/amd64 GHSA-AAAA-BBBB-CCCC cross-spawn',
  ]);
  // And on arm64 at any other version.
  const later = arm64.map((f) => ({ ...f, version: `${f.version}.1` }));
  assert.equal(evaluateImage(later, scoped).failing.length, 2);
  // Both platforms' reports at once: each platform's finding is judged, though they share an id,
  // a package and a version.
  const both = evaluateImage([...amd64, ...arm64], scoped);
  assert.deepEqual(failing(both), [
    'linux/amd64 CVE-2026-1001 libcrypto3',
    'linux/amd64 GHSA-AAAA-BBBB-CCCC cross-spawn',
  ]);
  assert.deepEqual(
    both.excepted.map((f) => f.platform),
    ['linux/arm64', 'linux/arm64'],
  );
  // The one-day report says which platform each row is.
  const report = renderReport('image scan', both);
  assert.match(report, /\| libcrypto3 3\.5\.1-r0 on linux\/amd64 \|/);
  assert.match(report, /\| libcrypto3 3\.5\.1-r0 on linux\/arm64 \|/);
  // A scope of one kind leaves the other open: a version alone covers it on every platform, and a
  // platform alone at every version.
  const versioned = exceptions([
    entry({ version: '3.5.1-r0' }),
    entry({ id: 'CVE-2026-1003', package: 'cross-spawn', version: '7.0.3' }),
  ]).exceptions;
  assert.equal(evaluateImage([...amd64, ...arm64], versioned).ok, true);
  const amd64Only = exceptions([
    entry({ platform: 'linux/amd64' }),
    entry({ id: 'CVE-2026-1003', package: 'cross-spawn', platform: 'linux/amd64' }),
  ]).exceptions;
  assert.deepEqual(
    evaluateImage([...amd64, ...later], amd64Only).failing.map((f) => f.platform),
    ['linux/arm64', 'linux/arm64'],
  );
  // A dependency finding comes from the SBOM, of no platform, so an entry scoped to one never
  // covers it.
  const deps = grype('grype-deps-head').map((f) => ({ ...f, platform: '' }));
  const next = exceptions([
    entry({ id: 'CVE-2026-2003', package: 'next', platform: 'linux/amd64' }),
  ]).exceptions;
  assert.equal(evaluateDeps(deps, [], next).failing.length, 3);
});

test("an exception's scope is a platform release.yml scans and a version, each named once, and its twin is an entry of the same scope", () => {
  for (const platform of RELEASE_PLATFORMS) {
    assert.deepEqual(exceptions([entry({ platform })]).problems, [], platform);
  }
  const cases = [
    [
      entry({ platform: 'arm64' }),
      /platform isn't one the release scans \(linux\/amd64, linux\/arm64\)/,
    ],
    [entry({ platform: 'linux/aarch64' }), /platform isn't one the release scans/],
    [entry({ platform: 'linux/386' }), /platform isn't one the release scans/],
    [entry({ platform: '' }), /platform isn't one the release scans/],
    [entry({ version: '' }), /version isn't a package version/],
    [entry({ version: 1.37 }), /version isn't a package version/],
    [entry({ arch: 'arm64' }), /unknown keys: arch/],
  ];
  for (const [bad, reason] of cases) {
    const result = exceptions([bad]);
    assert.match(result.problems.join(), reason, JSON.stringify(bad));
    assert.deepEqual(result.exceptions, [], JSON.stringify(bad));
  }
  // The same id and package on two platforms, or at two versions, are two entries.
  const ok = (entries) => exceptions(entries).problems;
  assert.deepEqual(
    ok([entry({ platform: 'linux/arm64' }), entry({ platform: 'linux/amd64' })]),
    [],
  );
  assert.deepEqual(ok([entry({ version: '1.0-r1' }), entry({ version: '1.0-r2' })]), []);
  assert.match(
    ok([
      entry({ platform: 'linux/arm64', version: '1.0-r1' }),
      entry({ platform: 'linux/arm64', version: '1.0-r1' }),
    ]).join(),
    /entry 2 \(CVE-2026-1001\) repeats an earlier entry/,
  );
  // A problem never names the version, as it never names the package.
  const quiet = exceptions([entry({ version: 'quiet-version-9.9', expires: '2026-01-01' })]);
  assert.ok(!quiet.problems.join().includes('quiet-version'));
});

test('production dependencies fail on a new High or Critical finding, fixable or not', () => {
  const verdict = evaluateDeps(grype('grype-deps-head'), grype('grype-deps-base'), []);
  assert.equal(verdict.ok, false);
  assert.deepEqual(
    verdict.failing.map((f) => `${f.id} ${f.package}`),
    ['GHSA-4444-5555-6666 postcss', 'CVE-2026-2003 next'],
  );
  // The High the base already had isn't new.
  assert.deepEqual(
    verdict.known.map((f) => f.package),
    ['sanitize-html'],
  );
  // With no baseline, the first release's, every High or Critical is new.
  assert.equal(evaluateDeps(grype('grype-deps-head'), [], []).failing.length, 3);
  const list = exceptions([
    entry({ id: 'GHSA-4444-5555-6666', package: 'postcss' }),
    entry({ id: 'CVE-2026-2003', package: 'next' }),
  ]).exceptions;
  assert.equal(evaluateDeps(grype('grype-deps-head'), grype('grype-deps-base'), list).ok, true);
});

test('an expired exception is a problem, and so is one more than 90 days out', () => {
  let result = exceptions([entry({ expires: '2026-10-22' })]);
  assert.deepEqual(result.exceptions, []);
  assert.match(result.problems.join(), /expired on 2026-10-22/);
  // The day it expires still counts.
  assert.deepEqual(exceptions([entry({ expires: '2026-10-23' })]).problems, []);
  assert.deepEqual(exceptions([entry({ expires: '2027-01-21' })]).problems, []);
  result = exceptions([entry({ expires: '2027-01-22' })]);
  assert.match(result.problems.join(), /more than 90 days out/);
  // An expired entry no longer lets its finding through.
  const expired = exceptions([entry({ expires: '2026-01-01' })]).exceptions;
  assert.equal(evaluateImage(grype('grype-image'), expired).failing.length, 2);
});

test('an entry that matches nothing changes no verdict until it expires, and then fails every mode', () => {
  const file = (name) => fileURLToPath(new URL(`./fixtures/${name}.json`, import.meta.url));
  const deps = file('grype-deps-base');
  const modes = [['exceptions'], ['image', file('grype-clean')], ['deps', deps, deps]];
  // Its package is in no fixture, as an entry's is once the fix has landed.
  const unmatched = entry({ package: 'no-such-package', expires: '2026-11-30' });
  const verdict = (argv, entries, on) => {
    const lines = [];
    const code = main(argv, {
      log: (line) => lines.push(String(line)),
      env: {},
      exceptionsText: entries.length ? yaml(entries) : 'exceptions: []\n',
      on: parseDate(on),
    });
    return { code, out: lines.join('\n') };
  };
  for (const argv of modes) {
    // The gate doesn't say an entry matches nothing: what it prints is the same as with no entry.
    const none = verdict(argv, [], '2026-11-30');
    assert.equal(none.code, 0, argv[0]);
    assert.deepEqual(verdict(argv, [unmatched], '2026-11-30'), none, argv[0]);
    const expired = verdict(argv, [unmatched], '2026-12-01');
    assert.equal(expired.code, 1, argv[0]);
    assert.match(expired.out, /entry 1 \(CVE-2026-1001\) expired on 2026-11-30/, argv[0]);
  }
});

test('an exception needs exactly its five fields, a real id and date, and no twin', () => {
  const cases = [
    [{ ...entry(), reason: '' }, /lacks reason/],
    [Object.fromEntries(Object.entries(entry()).filter(([k]) => k !== 'owner')), /lacks owner/],
    [entry({ extra: 'x' }), /unknown keys: extra/],
    [entry({ id: 'CVE-26-1' }), /isn't a CVE or GHSA id/],
    [entry({ id: 'GHSA-aaaa-bbbb-cccc' }), /isn't a CVE or GHSA id/],
    [entry({ expires: '2026-02-30' }), /isn't a YYYY-MM-DD date/],
    [entry({ expires: 'soon' }), /isn't a YYYY-MM-DD date/],
  ];
  for (const [bad, reason] of cases) {
    const result = exceptions([bad]);
    assert.match(result.problems.join(), reason, JSON.stringify(bad));
    assert.deepEqual(result.exceptions, []);
  }
  assert.match(exceptions([entry(), entry()]).problems.join(), /repeats an earlier entry/);
  assert.deepEqual(exceptions([entry({ id: 'GHSA-2c8m-3x7q-9wvp' })]).problems, []);
});

test('the exceptions file must be a list under exceptions:', () => {
  assert.match(readExceptions('', { on: ON }).problems.join(), /no exceptions: list/);
  assert.match(readExceptions('exceptions: {}', { on: ON }).problems.join(), /no exceptions: list/);
  assert.match(
    readExceptions('exceptions: []\nignore: []\n', { on: ON }).problems.join(),
    /unknown top-level keys: ignore/,
  );
  assert.match(readExceptions('exceptions: [', { on: ON }).problems.join(), /isn't valid YAML/);
  assert.deepEqual(readExceptions('exceptions: []\n', { on: ON }), {
    exceptions: [],
    problems: [],
  });
});

test('the committed exceptions file reads with no problem', () => {
  // Checked today: an entry that has expired fails this, as it fails the scan.
  assert.deepEqual(readExceptions(readFileSync(EXCEPTIONS_FILE, 'utf8')).problems, []);
});

test("anything but Grype's JSON is refused", () => {
  assert.throws(() => findingsOf({}), /isn't Grype JSON/);
  assert.throws(() => findingsOf(null), /isn't Grype JSON/);
});

test('a baseline finding counts only for the same package, at High or Critical', () => {
  const postcss = grype('grype-deps-head').find((f) => f.package === 'postcss');
  // The same id in another package at the base leaves this one new.
  const elsewhere = [{ ...postcss, package: 'autoprefixer' }];
  assert.deepEqual(evaluateDeps([postcss], elsewhere, []).failing, [postcss]);
  // The same id and package at Medium at the base: a rise to High is new.
  const milder = [{ ...postcss, severity: 'Medium' }];
  assert.deepEqual(evaluateDeps([postcss], milder, []).failing, [postcss]);
  // At High at the base, it's known.
  assert.deepEqual(evaluateDeps([postcss], [postcss], []).known, [postcss]);
});

test('a report where Grype ignored a match by its own rules is refused', () => {
  assert.throws(() => grype('grype-ignored'), /Grype ignored 1 match\(es\) by its own rules/);
  // An empty ignoredMatches list is fine.
  assert.deepEqual(findingsOf({ matches: [], ignoredMatches: [] }), []);
});

test('.grype.yaml holds only the app-update and database settings, so it ignores nothing', () => {
  const config = parse(readFileSync(new URL('../../.grype.yaml', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(config).sort(), ['check-for-app-update', 'db']);
  assert.equal(config['check-for-app-update'], false);
  assert.deepEqual(Object.keys(config.db).sort(), [
    'auto-update',
    'max-allowed-built-age',
    'validate-age',
  ]);
});

const findingDetail = (findings) => [
  ...new Set(
    findings.flatMap((f) => [f.package, f.version, ...f.ids, ...f.fixedIn]).filter(Boolean),
  ),
];

test('what the CLI prints, summarizes, and annotates names no finding, package, version, or fix', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scan-gate-'));
  try {
    const summary = path.join(dir, 'summary.md');
    const report = path.join(dir, 'report.md');
    const file = (name) => fileURLToPath(new URL(`./fixtures/${name}.json`, import.meta.url));
    const detail = findingDetail([
      ...grype('grype-image'),
      ...grype('grype-deps-head'),
      ...grype('grype-deps-base'),
    ]);
    assert.ok(detail.length > 20, 'the fixtures name plenty that could leak');
    for (const argv of [
      ['image', file('grype-image')],
      ['deps', file('grype-deps-head'), file('grype-deps-base')],
    ]) {
      const lines = [];
      const code = main([...argv, `--report=${report}`], {
        log: (line) => lines.push(String(line)),
        env: { GITHUB_STEP_SUMMARY: summary },
        exceptionsText: 'exceptions: []\n',
        on: ON,
      });
      assert.equal(code, 1, `${argv[0]} fails on the fixture`);
      const stdout = lines.join('\n');
      const written = readFileSync(summary, 'utf8');
      const annotations = lines.filter((line) => line.startsWith('::')).join('\n');
      assert.match(annotations, /::error title=/, 'it annotates the failure');
      assert.match(stdout, /\d+ failing \(\d+ Critical, \d+ High\)/);
      for (const [where, text] of [
        ['stdout', stdout],
        ['the summary', written],
        ['the annotations', annotations],
      ]) {
        for (const value of detail) assert.ok(!text.includes(value), `${where} names ${value}`);
        assert.doesNotMatch(text, /CVE-|GHSA-/i, where);
      }
      // The one-day artifact's report names them.
      assert.match(readFileSync(report, 'utf8'), /CVE-2026-|GHSA-/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an exception problem names the entry and its id, never its package', () => {
  const lines = [];
  const code = main(['exceptions'], {
    log: (line) => lines.push(String(line)),
    env: {},
    exceptionsText: yaml([entry({ package: 'quiet-package-name', expires: '2026-01-01' })]),
    on: ON,
  });
  assert.equal(code, 1);
  const out = lines.join('\n');
  assert.match(out, /entry 1 \(CVE-2026-1001\) expired on 2026-01-01/);
  assert.ok(!out.includes('quiet-package-name'));
});

/** run() over `argv` in a scratch directory: { code, stdout, summary, annotations }. */
function runIn(dir, argv, exceptionsText = 'exceptions: []\n') {
  const summaryFile = path.join(dir, `summary-${Math.random()}.md`);
  const lines = [];
  const code = run(argv, {
    log: (line) => lines.push(String(line)),
    env: { GITHUB_STEP_SUMMARY: summaryFile },
    exceptionsText,
    on: ON,
  });
  let summary = '';
  try {
    summary = readFileSync(summaryFile, 'utf8');
  } catch {
    // A run that stopped before its summary wrote none.
  }
  const stdout = lines.join('\n');
  return {
    code,
    stdout,
    summary,
    annotations: lines.filter((line) => line.startsWith('::')).join('\n'),
  };
}

test('every way the CLI stops fails closed and names no finding, package, version, or file text', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scan-gate-run-'));
  try {
    const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}.json`, import.meta.url));
    const write = (name, text) => {
      const file = path.join(dir, name);
      writeFileSync(file, text);
      return file;
    };
    const leaky = 'leaky-package-name';
    const malformed = write(
      'malformed.json',
      `{"matches":[{"vulnerability":{"id":"CVE-2026-9999"},"artifact":{"name":"${leaky}","version":"9.9.9"`,
    );
    const empty = write('empty.json', '');
    const ignored = write('ignored.json', readFileSync(fixture('grype-ignored'), 'utf8'));
    const covering = yaml([entry(), entry({ id: 'CVE-2026-1003', package: 'cross-spawn' })]);
    const cases = [
      ['malformed JSON', ['image', malformed], 1, /malformed\.json isn't JSON/],
      // Bare text, which V8's own message would quote back in full.
      [
        'bare text',
        ['image', write('bare.json', leaky)],
        1,
        /^::error title=scan::bare\.json isn't JSON$/,
      ],
      ["Grype's own ignores", ['image', ignored], 1, /Grype ignored 1 match/],
      ['an empty report', ['image', empty], 1, /empty\.json isn't JSON/],
      ['an empty object', ['image', write('object.json', '{}')], 1, /isn't Grype JSON/],
      [
        'a missing file',
        ['deps', path.join(dir, 'gone.json'), malformed],
        1,
        /gone\.json can't be read/,
      ],
    ];
    const detail = [...findingDetail(grype('grype-image')), leaky, '9.9.9', 'CVE-2026-9999'];
    const check = (label, result) => {
      for (const [where, text] of [
        ['stdout', result.stdout],
        ['the summary', result.summary],
        ['the annotations', result.annotations],
      ]) {
        for (const value of detail)
          assert.ok(!text.includes(value), `${label}: ${where} names ${value}`);
        assert.doesNotMatch(text, /CVE-|GHSA-/i, `${label}: ${where}`);
      }
    };
    for (const [label, argv, code, message] of cases) {
      const result = runIn(dir, argv);
      assert.equal(result.code, code, label);
      assert.match(result.annotations, message, label);
      check(label, result);
    }
    // A report whose every failing finding an exception covers passes, and
    // still names none of them.
    const excepted = runIn(dir, ['image', fixture('grype-image')], covering);
    assert.equal(excepted.code, 0);
    assert.match(excepted.stdout, /2 let through by an exception \(1 Critical, 1 High\)/);
    check('a matching exception', excepted);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unexpected error fails the scan without its message', () => {
  const lines = [];
  const code = run(['image', '/dev/null'], {
    log: (line) => lines.push(String(line)),
    env: {},
    exceptionsText: 'exceptions: []\n',
    on: ON,
  });
  assert.equal(code, 1);
  // /dev/null reads as empty, a ScanError; a non-ScanError prints no message.
  assert.match(lines.join('\n'), /isn't JSON/);
  const thrown = [];
  assert.equal(
    run(['image', 'x'], {
      log: (line) => thrown.push(String(line)),
      env: {},
      get exceptionsText() {
        throw new TypeError('quoted secret-ish text');
      },
    }),
    1,
  );
  assert.deepEqual(thrown, [
    '::error title=scan::scan-gate stopped on an unexpected error, so the scan fails',
  ]);
});
