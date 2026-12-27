import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderNotes } from './notes.mjs';

const NOTES = fileURLToPath(new URL('./notes.mjs', import.meta.url));

const DIGEST = `sha256:${'c'.repeat(64)}`;
const base = {
  image: 'ghcr.io/owner/repo',
  digest: DIGEST,
  sha: '1'.repeat(40),
  repository: 'owner/repo',
  runUrl: 'https://github.com/owner/repo/actions/runs/1',
};

test('candidate notes name the pull source by digest, the GHCR login, and verification', () => {
  const notes = renderNotes({ ...base, tag: 'v1.2.0-rc.3' });
  assert.match(notes, /Release candidate 3 for 1\.2\.0/);
  // True on either path rc-verify accepts: a green push run, or one red on listed records alone.
  assert.match(notes, /after rc-verify accepted its ci push run on main\./);
  assert.ok(notes.includes(`docker pull ghcr.io/owner/repo@${DIGEST}`));
  assert.match(notes, /private for now, so pulling needs a login/);
  assert.ok(
    notes.includes(`gh attestation verify oci://ghcr.io/owner/repo@${DIGEST} --repo owner/repo`),
  );
  assert.match(notes, /`1\.2\.0-rc\.3` points at the same digest\. `latest` doesn't move/);
  assert.match(notes, /## Upgrade/);
  assert.match(notes, /## Roll back/);
  assert.doesNotMatch(notes, /Dry run/);
});

test('promotion notes name the candidate and every tag that moved', () => {
  const notes = renderNotes({
    ...base,
    tag: 'v1.2.0',
    candidate: 'v1.2.0-rc.3',
    targets: ['1.2.0', '1.2', '1', 'latest'],
  });
  assert.match(notes, /Promotes v1\.2\.0-rc\.3 to 1\.2\.0, with no rebuild/);
  assert.match(notes, /`1\.2\.0`, `1\.2`, `1`, `latest` point at the same digest/);
});

test('dry-run notes say nothing was published', () => {
  assert.match(renderNotes({ ...base, tag: 'v0.0.0-rc.1', dryRun: true }), /^> Dry run/);
});

test('notes need a release tag and a digest', () => {
  assert.throws(() => renderNotes({ ...base, tag: 'main' }), /not a release tag/);
  assert.throws(() => renderNotes({ ...base, tag: 'v1.0.0', digest: 'latest' }), /not a sha256/);
});

test('promotion notes pull from the published package with no login, since only a candidate is private', () => {
  const notes = renderNotes({
    ...base,
    image: 'ghcr.io/owner/portfolio',
    tag: 'v1.2.0',
    candidate: 'v1.2.0-rc.3',
    targets: ['1.2.0', '1.2', '1', 'latest'],
  });
  assert.ok(notes.includes(`docker pull ghcr.io/owner/portfolio@${DIGEST}`));
  assert.match(notes, /The package is public, so pulling needs no login\./);
  assert.doesNotMatch(notes, /private for now/);
  assert.ok(
    notes.includes(
      `gh attestation verify oci://ghcr.io/owner/portfolio@${DIGEST} --repo owner/repo`,
    ),
  );
});

// A candidate whose run stood in for a shard GitHub lost (ci/release/lost-shards.mjs) says so, and
// so does its final: which shards, why, and the lost job; with none, the notes are as they were.
const STANDIN = {
  shard: '576/640',
  job: 160655589256,
  url: 'https://github.com/owner/repo/actions/runs/2/job/160655589256',
  runner: 'GitHub Actions 1000065109',
  started: '2026-12-27T13:30:05Z',
  ended: '2026-12-27T15:25:06Z',
  reason: 'The hosted runner lost communication with the server.',
};

test('notes name each shard the release run stood in for, and why, and say nothing of stand-ins when there were none', () => {
  for (const extra of [
    { tag: 'v1.2.0-rc.3' },
    { tag: 'v1.2.0', candidate: 'v1.2.0-rc.3', targets: ['1.2.0'] },
  ]) {
    const plain = renderNotes({ ...base, ...extra });
    assert.equal(renderNotes({ ...base, ...extra, standins: [] }), plain);
    assert.doesNotMatch(plain, /stood in/);
    const notes = renderNotes({ ...base, ...extra, standins: [STANDIN] });
    assert.match(notes, /## Quality shards stood in for/);
    assert.ok(
      notes.includes(
        `- 576/640: The hosted runner lost communication with the server. [Job 160655589256](${STANDIN.url}) on GitHub Actions 1000065109, 13:30:05Z to 15:25:06Z on 2026-12-27.`,
      ),
    );
    assert.match(
      notes,
      /ran again, whole and fresh, in the same first attempt of the release run, and passed/,
    );
    // It comes after the summary line, before Pull.
    assert.ok(notes.indexOf('## Quality shards stood in for') < notes.indexOf('## Pull'));
  }
});

test("the notes read STANDINS as rc-quality-lost and promote-check write it: unset, empty or [] is none, and anything else must be a lost shard's record", () => {
  const run = (standins) =>
    execFileSync('node', [NOTES], {
      env: {
        PATH: process.env.PATH,
        TAG: 'v1.2.0-rc.3',
        IMAGE: base.image,
        DIGEST,
        SHA: base.sha,
        REPOSITORY: base.repository,
        ...(standins === undefined ? {} : { STANDINS: standins }),
      },
      encoding: 'utf8',
      stdio: 'pipe',
    });
  const plain = run(undefined);
  assert.equal(run(''), plain);
  assert.equal(run('[]'), plain);
  assert.match(run(JSON.stringify([STANDIN])), /576\/640: The hosted runner lost communication/);
  for (const bad of [
    'x',
    JSON.stringify([{ ...STANDIN, reason: 'flaky' }]),
    JSON.stringify([STANDIN, STANDIN, STANDIN]),
  ]) {
    assert.throws(() => run(bad), undefined, bad);
  }
});
