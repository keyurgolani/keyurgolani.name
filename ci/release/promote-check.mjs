#!/usr/bin/env node
// Promotion's first check: a final tag vX.Y.Z promotes only the newest
// release candidate for X.Y.Z, only when that candidate is on the same
// commit, and only when its release run passed its scan and its quality
// gate and tagged its digest (docs/releasing.md). A run that ended red counts
// only when its one red is up to two shards whose hosted runner GitHub lost,
// each stood in for by a green rc-quality-standin in the same first attempt,
// the lost-runner evidence read again here (lost-shards.mjs). It refuses, too, while
// tests/variants/baseline-pending.json names any composition: a final
// release compares every first-party composition's screenshots against its
// baselines, so it waits until the last of them is committed. And it refuses
// while the commit's quality scope (quality/release/scope.json,
// verify-scope.mjs) is narrowed, its records list names a failing cell, or it
// lists a timing reported, not gated: a final release keeps the full matrix
// clean.
//
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo TAG=v1.2.0 SHA=<commit> \
//     node ci/release/promote-check.mjs
//
// It reads the tags from the checkout (fetch-depth: 0) and the release runs
// from the API, and writes rc-tag (the candidate's image tag), source-ref
// (its git ref, which its attestation names), and targets (the image tags
// promotion moves, comma-separated) and standins (the JSON record of the
// shards the candidate's run stood in for, [] for a green run) to $GITHUB_OUTPUT.
//
// Pure Node with no dependencies, so the job that runs it needs no install.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubGet, githubList, repository } from './github.mjs';
import {
  annotationsOf,
  SHARD_JOB,
  STANDIN_CAP,
  standinRunReasons,
  standinsOfRun,
} from './lost-shards.mjs';
import { parseReleaseTag, promotionTargets, rcImageTag } from './tags.mjs';
import { finalScopeRefusal, readScope } from './verify-scope.mjs';

export const RELEASE_WORKFLOW = '.github/workflows/release.yml';
/** The candidate's jobs that must have succeeded: its scan, its quality gate, and the image tag it got after. */
export const REQUIRED_RC_JOBS = ['rc-scan', 'rc-quality-verdict', 'rc-tag'];
export const TAG_REF_FORMAT = '%(refname:strip=2) %(objectname) %(*objectname)';
const SHA = /^[0-9a-f]{40}$/;
/** The compositions whose screenshot baselines are pending (tests/variants/baseline-pending.ts). */
export const BASELINE_PENDING_FILE = 'tests/variants/baseline-pending.json';

/** The ids `tests/variants/baseline-pending.json`'s text lists, sorted. Throws on text that isn't a JSON object. */
export function pendingBaselines(text) {
  const list = JSON.parse(String(text));
  if (typeof list !== 'object' || list === null || Array.isArray(list)) {
    throw new Error(`${BASELINE_PENDING_FILE} is not an object keyed by composition id`);
  }
  return Object.keys(list).sort();
}

/**
 * `git for-each-ref refs/tags --format=TAG_REF_FORMAT` as [{ tag, commit }].
 * An annotated tag's commit is its peeled object; a lightweight tag's is the
 * object itself.
 */
export function parseTagRefs(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts[0] && SHA.test(parts[1] ?? ''))
    .map(([tag, object, peeled]) => ({ tag, commit: SHA.test(peeled ?? '') ? peeled : object }));
}

/** The release candidates for `version`, newest first. */
export function candidatesFor(version, tagRefs) {
  return tagRefs
    .map((ref) => ({ ...ref, release: parseReleaseTag(ref.tag) }))
    .filter(({ release }) => release?.kind === 'rc' && release.version === version)
    .sort((a, b) => b.release.rc - a.release.rc);
}

/**
 * The candidate's release runs that passed: release.yml, pushed, on its tag and commit, ended
 * green, or ended red only on shards GitHub lost that the run stood in for (lost-shards.mjs's
 * standinRunReasons on its jobs and `annotations`, each failed shard job's by job id).
 */
export function passedRuns(rcTag, sha, runs, jobsByRun, annotations = {}) {
  return (runs ?? []).filter((run) => {
    if (
      run?.path !== RELEASE_WORKFLOW ||
      run.event !== 'push' ||
      run.head_branch !== rcTag ||
      run.head_sha !== sha ||
      run.status !== 'completed' ||
      (run.conclusion !== 'success' && run.conclusion !== 'failure')
    ) {
      return false;
    }
    const jobs = jobsByRun?.[String(run.id)] ?? [];
    const required = REQUIRED_RC_JOBS.every((name) =>
      jobs.some((job) => job?.name === name && job.conclusion === 'success'),
    );
    if (run.conclusion === 'success') return required;
    return required && standinRunReasons(run, jobs, annotations).length === 0;
  });
}

/**
 * The verdict for a final tag: { ok, reasons, candidate, targets }.
 *
 * `pending` is the compositions whose baselines are pending on this commit
 * (pendingBaselines). Any refuses: a final release needs the list empty.
 * `quality` is the commit's quality scope file and records list (verify-scope.mjs's readScope):
 * a narrowed scope or a listed failure refuses, since a final keeps the full matrix clean.
 *
 * @param {{ tag: string, sha: string, tagRefs: {tag: string, commit: string}[], runs: object[], jobsByRun: Record<string, object[]>, pending: string[], quality: { scope: object, records: object[] } | null }} input
 */
export function evaluatePromotion({
  tag,
  sha,
  tagRefs,
  runs,
  jobsByRun,
  annotations,
  pending,
  quality,
}) {
  const release = parseReleaseTag(tag);
  if (!release || release.kind !== 'final') {
    return {
      ok: false,
      reasons: [`${tag} is not a vX.Y.Z tag`],
      candidate: null,
      targets: [],
      standins: [],
    };
  }
  const [newest] = candidatesFor(release.version, tagRefs);
  if (!newest) {
    return {
      ok: false,
      reasons: [
        `no release candidate exists for ${release.version}. Push v${release.version}-rc.1 first`,
      ],
      candidate: null,
      targets: [],
      standins: [],
    };
  }
  const reasons = [];
  let standins = [];
  if (newest.commit !== sha) {
    reasons.push(
      `the newest candidate, ${newest.tag}, is on ${newest.commit}, not on ${sha}. Tag the newest candidate's commit`,
    );
  } else {
    const passed = passedRuns(newest.tag, sha, runs, jobsByRun, annotations);
    if (passed.length === 0) {
      reasons.push(
        `${newest.tag} has no passed release run on ${sha}: its scan and its image tag (${REQUIRED_RC_JOBS.join(', ')}) must have succeeded`,
      );
    } else if (!passed.some((run) => run.conclusion === 'success')) {
      // A green run of the candidate needs no stand-in; with none, the stand-ins of the one that passed.
      standins = standinsOfRun(jobsByRun?.[String(passed[0].id)]);
    }
  }
  if (!Array.isArray(pending)) {
    reasons.push(`the baseline-pending list on ${sha} wasn't read`);
  } else if (pending.length > 0) {
    reasons.push(
      `${BASELINE_PENDING_FILE} on ${sha} still lists ${pending.length} composition${pending.length === 1 ? '' : 's'} with no screenshot baselines (${pending.join(', ')}). Commit their baselines and empty the list, then cut a new candidate`,
    );
  }
  const scoped = finalScopeRefusal(quality?.scope, quality?.records);
  if (scoped) reasons.push(`${scoped} (on ${sha})`);
  const finals = tagRefs.map((ref) => ref.tag);
  return {
    ok: reasons.length === 0,
    reasons,
    candidate: newest.tag,
    targets: reasons.length === 0 ? promotionTargets(tag, finals) : [],
    standins: reasons.length === 0 ? standins : [],
  };
}

/**
 * The latest attempt's jobs of each of `runs` that succeeded or failed, by run id, every page of
 * each listing: a release run at RC1's shards lists more than one page, its rc-tag among the last.
 */
export async function releaseJobs(base, runs, get = githubGet) {
  const jobsByRun = {};
  for (const run of (runs ?? []).filter(
    (each) => each?.conclusion === 'success' || each?.conclusion === 'failure',
  )) {
    jobsByRun[String(run.id)] = await githubList(
      `${base}/actions/runs/${run.id}/jobs?filter=latest`,
      'jobs',
      { get },
    );
  }
  return jobsByRun;
}

/**
 * Each failed shard job's annotations, by job id, of each of `runs` that failed: only where at
 * most STANDIN_CAP shard jobs failed, since past it the run is refused whatever they say.
 */
export async function releaseAnnotations(base, runs, jobsByRun, get = githubGet) {
  const annotations = {};
  for (const run of (runs ?? []).filter((each) => each?.conclusion === 'failure')) {
    const failed = (jobsByRun?.[String(run.id)] ?? []).filter(
      (job) => SHARD_JOB.test(String(job?.name ?? '')) && job.conclusion === 'failure',
    );
    if (failed.length > STANDIN_CAP) continue;
    for (const job of failed) annotations[String(job.id)] = await annotationsOf(base, job.id, get);
  }
  return annotations;
}

/** promote-verify's outputs for a verdict that promotes, as GITHUB_OUTPUT lines. */
export function promotionOutputs(verdict) {
  return [
    `rc-tag=${rcImageTag(verdict.candidate)}`,
    `source-ref=refs/tags/${verdict.candidate}`,
    `targets=${verdict.targets.join(',')}`,
    `standins=${JSON.stringify(verdict.standins)}`,
  ];
}

async function main() {
  const tag = process.env.TAG ?? '';
  const sha = process.env.SHA ?? '';
  if (!SHA.test(sha)) throw new Error(`SHA ${sha} is not a full commit SHA`);
  const tagRefs = parseTagRefs(
    execFileSync('git', ['for-each-ref', 'refs/tags', `--format=${TAG_REF_FORMAT}`], {
      encoding: 'utf8',
    }),
  );
  const [owner, repo] = repository();
  const base = `/repos/${owner}/${repo}`;
  const runs = await githubList(
    `${base}/actions/workflows/release.yml/runs?event=push&head_sha=${sha}&status=completed`,
    'workflow_runs',
  );
  const jobsByRun = await releaseJobs(base, runs);
  const annotations = await releaseAnnotations(base, runs, jobsByRun);
  // The checkout is this tag's commit, the candidate's own.
  const pending = pendingBaselines(readFileSync(BASELINE_PENDING_FILE, 'utf8'));
  let quality = null;
  try {
    quality = readScope(process.cwd());
  } catch {
    quality = null;
  }
  const verdict = evaluatePromotion({
    tag,
    sha,
    tagRefs,
    runs,
    jobsByRun,
    annotations,
    pending,
    quality,
  });
  const summary = verdict.ok
    ? `### ${tag}: promotes ${verdict.candidate}\n\nMoves ${verdict.targets.map((t) => `\`${t}\``).join(', ')}.\n`
    : `### ${tag}: refused\n\n${verdict.reasons.map((reason) => `- ${reason}.`).join('\n')}\n`;
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log(summary);
  for (const reason of verdict.reasons) console.log(`::error title=promotion::${reason}`);
  if (!verdict.ok) return 1;
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `${promotionOutputs(verdict).join('\n')}\n`);
  return 0;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.log(`::error title=promotion::${error.message}`);
      process.exit(1);
    },
  );
}
