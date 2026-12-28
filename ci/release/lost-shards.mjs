#!/usr/bin/env node
// node ci/release/lost-shards.mjs find | record <file>
//
// A release candidate's quality shards run on GitHub's hosted runners, and now and then GitHub
// loses one: "The hosted runner lost communication with the server", the job fails with its
// quality step never concluded, and nothing of the shard is left, no verdict, no reports, no log.
// One such shard used to fail the candidate: v1.1.2-rc.1 lost shard 392 29 hours into its run,
// and rc.2 shard 576 25 hours into its, each run about 38 hours long when whole. A candidate
// can't re-run a shard, since timing counts only a first attempt (timing-rerun,
// tests/quality/lib/perf/timing.ts). So release.yml's rc-quality-lost finds the shards GitHub
// lost, and rc-quality-standin runs each again, whole and fresh, in the same first attempt, as a
// job of its own that is rc-quality's job but for its name and where its shards come from.
//
// Or a shard's setup fails before its tests start: v1.1.2-rc.3 lost shard 547 to a runner whose
// fetch hung in both checkouts, so its quality step was skipped and nothing was measured.
//
// It stands in only for a shard lost in one of those two ways, and every one of these must hold for
// the shard (lostShardReasons, standinsFor):
//
// - the run is in its first attempt;
// - the shard's job failed, and either its quality step (pnpm ci:quality-full --shard=n/m) never
//   concluded and every failure annotation of the job is GitHub's own RUNNER_LOST, at least one of
//   them, or its quality step was skipped after a step before it failed (NEVER_STARTED);
// - the run holds no verdict artifact of the shard, under either of its names, so no numbers of
//   it were ever taken;
// - every shard of the plan has one job in this attempt, each of them ended, and at most
//   STANDIN_CAP of them failed.
//
// A shard that ran and failed, timed out or was cancelled, or any of the evidence unread, refuses,
// and the candidate fails as before. The no-loss path never runs this: rc-quality-lost runs only
// when a quality job failed.
//
// - find (rc-quality-lost) reads the run's jobs, the failed shards' annotations and the run's
//   verdict artifacts with the job's token (actions: read, checks: read), and writes `shards`, the
//   JSON list of the shards to stand in for, and `standins`, the record of each (STANDIN_FIELDS),
//   to GITHUB_OUTPUT, and the record to the job summary. It fails, naming why, when any shard
//   isn't one to stand in for.
// - record <file> (rc-quality-verdict) writes the record, STANDINS, to <file> and the job summary,
//   so the verdict's reports say which shards were stood in for and why.
//
// promote-check reads the candidate's run again and applies standinRunReasons, the same rule
// on the run's ended jobs, to accept a run whose one red is the lost shards it stood in for.
//
// Pure Node with no dependencies.

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubGet, githubList } from './github.mjs';

/** GitHub's annotation on a job whose hosted runner it lost, its first sentence. */
export const RUNNER_LOST = 'The hosted runner lost communication with the server.';
/** Why a shard whose setup failed left no result: its quality step was skipped. */
export const NEVER_STARTED = "The shard's setup failed, so its tests never started.";
/** The most shards a candidate may have stood in for. */
export const STANDIN_CAP = 2;
/** rc-quality's job names: `rc-quality (n/m)`. */
export const SHARD_JOB = /^rc-quality \(([1-9]\d*)\/([1-9]\d*)\)$/;
/** rc-quality-standin's job names: `rc-quality-standin (n/m)`. */
export const STANDIN_JOB = /^rc-quality-standin \(([1-9]\d*)\/([1-9]\d*)\)$/;
/** The job that finds the lost shards. */
export const LOST_JOB = 'rc-quality-lost';
/** A record entry's fields. */
export const STANDIN_FIELDS = ['shard', 'job', 'url', 'runner', 'started', 'ended', 'reason'];

/** The shard job's quality step, by its name in release.yml. */
export const qualityStep = (shard) => `pnpm ci:quality-full --shard=${shard}`;
/** The names a shard's verdict artifact can upload under (release.yml's two uploads). */
export const verdictArtifacts = (n) => [
  `verdict-quality-release-${n}`,
  `verdict-quality-release-retry-${n}`,
];

const isRunnerLost = (annotation) => String(annotation?.message ?? '').startsWith(RUNNER_LOST);

/** Whether `job`, a shard's job, never started its tests: a step before its quality step failed,
 * and the quality step, listed once, was skipped. */
export function neverStarted(job) {
  const match = SHARD_JOB.exec(String(job?.name ?? ''));
  if (!match) return false;
  const steps = Array.isArray(job.steps) ? job.steps : [];
  const quality = steps.filter((step) => step?.name === qualityStep(`${match[1]}/${match[2]}`));
  return (
    quality.length === 1 &&
    quality[0].status === 'completed' &&
    quality[0].conclusion === 'skipped' &&
    steps.some((step) => step?.conclusion === 'failure' && step.number < quality[0].number)
  );
}

/** Why `job`, a shard's job with its `annotations`, isn't a lost shard: [] when it is, its runner
 * lost by GitHub or its tests never started. */
export function lostShardReasons(job, annotations) {
  const name = String(job?.name ?? 'a job');
  const match = SHARD_JOB.exec(name);
  if (!match) return [`${name} isn't a release shard's job`];
  const shard = `${match[1]}/${match[2]}`;
  const reasons = [];
  if (job.status !== 'completed' || job.conclusion !== 'failure') {
    reasons.push(`${name} ended ${job.conclusion ?? job.status ?? 'unknown'}, not failure`);
  }
  const steps = (Array.isArray(job.steps) ? job.steps : []).filter(
    (step) => step?.name === qualityStep(shard),
  );
  const unstarted = neverStarted(job);
  if (steps.length !== 1) {
    reasons.push(`${name} lists its step ${qualityStep(shard)} ${steps.length} times, not once`);
  } else if (
    !unstarted &&
    (steps[0].status === 'completed' || (steps[0].conclusion ?? null) !== null)
  ) {
    reasons.push(`${name}'s quality step concluded ${steps[0].conclusion ?? steps[0].status}`);
  }
  if (!Array.isArray(annotations)) {
    reasons.push(`${name}'s annotations weren't read`);
  } else if (!unstarted) {
    const failures = annotations.filter((each) => each?.annotation_level === 'failure');
    if (!failures.some(isRunnerLost)) reasons.push(`no annotation of ${name} says ${RUNNER_LOST}`);
    const other = failures.filter((each) => !isRunnerLost(each));
    if (other.length > 0) {
      reasons.push(
        `${name} has ${other.length} other failure annotation(s), the first: ${String(
          other[0]?.message ?? '',
        )
          .split('\n')[0]
          .slice(0, 160)}`,
      );
    }
  }
  return reasons;
}

/** A record entry for a lost shard's job. */
export function standinEntry(job) {
  const match = SHARD_JOB.exec(String(job?.name ?? ''));
  return {
    shard: match ? `${match[1]}/${match[2]}` : null,
    job: job?.id ?? null,
    url: job?.html_url ?? null,
    runner: job?.runner_name ?? null,
    started: job?.started_at ?? null,
    ended: job?.completed_at ?? null,
    reason: neverStarted(job) ? NEVER_STARTED : RUNNER_LOST,
  };
}

/** The shard jobs of `jobs` by shard number, or the reasons the plan's `count` doesn't fit them. */
function shardJobs(jobs, count) {
  const reasons = [];
  const byShard = new Map();
  for (const job of Array.isArray(jobs) ? jobs : []) {
    const match = SHARD_JOB.exec(String(job?.name ?? ''));
    if (!match) continue;
    const [n, m] = [Number(match[1]), Number(match[2])];
    if (m !== count) reasons.push(`${job.name} isn't a shard of the plan's ${count}`);
    if (byShard.has(n)) reasons.push(`shard ${n} has more than one job in this attempt`);
    byShard.set(n, job);
  }
  const missing = [];
  for (let n = 1; n <= count; n += 1) if (!byShard.has(n)) missing.push(n);
  if (missing.length > 0) {
    reasons.push(
      `${missing.length} of the plan's ${count} shards have no job in this attempt (${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ', ...' : ''})`,
    );
  }
  return { byShard, reasons };
}

/**
 * The shards rc-quality-lost stands in for: { ok, shards, standins, reasons }.
 *
 * `jobs` is this attempt's jobs, `annotations` each failed shard job's annotations by job id, and
 * `artifacts` the names of the run's verdict artifacts of each failed shard, by shard number,
 * each as read; anything unread is left out, and refuses.
 */
export function standinsFor({ attempt, count, jobs, annotations, artifacts }) {
  const refuse = (reasons) => ({ ok: false, shards: [], standins: [], reasons });
  if (attempt !== 1) {
    return refuse([
      `this is attempt ${attempt} of the run: a shard is stood in for only in a first attempt, where its numbers are a first run's`,
    ]);
  }
  if (!Number.isInteger(count) || count < 1)
    return refuse([`the plan's shard count, ${count}, isn't a count`]);
  const { byShard, reasons } = shardJobs(jobs, count);
  if (reasons.length > 0) return refuse(reasons);
  const open = [...byShard.values()].filter((job) => job.status !== 'completed');
  if (open.length > 0)
    return refuse([`${open.length} shard job(s) haven't ended, ${open[0].name} the first`]);
  const failed = [...byShard.entries()]
    .filter(([, job]) => job.conclusion !== 'success')
    .sort(([a], [b]) => a - b);
  if (failed.length === 0) return refuse(['no shard failed, so none is stood in for']);
  if (failed.length > STANDIN_CAP) {
    return refuse([
      `${failed.length} shards failed (${failed.map(([n]) => n).join(', ')}), past the ${STANDIN_CAP} a candidate may have stood in for`,
    ]);
  }
  const why = [];
  for (const [n, job] of failed) {
    why.push(...lostShardReasons(job, annotations?.[String(job.id)]));
    const found = artifacts?.[String(n)];
    if (!Array.isArray(found)) why.push(`the run's verdict artifacts of shard ${n} weren't read`);
    else {
      const verdicts = found.filter((name) => verdictArtifacts(n).includes(name));
      if (verdicts.length > 0)
        why.push(
          `shard ${n} uploaded a verdict (${verdicts.join(', ')}), so it isn't stood in for`,
        );
    }
  }
  if (why.length > 0) return refuse(why);
  return {
    ok: true,
    shards: failed.map(([n]) => n),
    standins: failed.map(([, job]) => standinEntry(job)),
    reasons: [],
  };
}

/**
 * Why `run`, a candidate's release run whose latest attempt's jobs are `jobs`, isn't one whose
 * only red is lost shards the run stood in for: [] when it is. `annotations` holds each
 * failed shard job's annotations by job id, as read. promote-check's rule for a run that didn't
 * end green: its first attempt, every job green or skipped but at most STANDIN_CAP shard jobs,
 * each one lost (lostShardReasons), rc-quality-lost green, and a green stand-in for each
 * lost shard and for no other.
 */
export function standinRunReasons(run, jobs, annotations) {
  const reasons = [];
  if (run?.conclusion !== 'failure')
    reasons.push(`the run ended ${run?.conclusion ?? 'unknown'}, not failure`);
  if (run?.run_attempt !== 1)
    reasons.push(`the run is on attempt ${run?.run_attempt}, not its first`);
  const list = Array.isArray(jobs) ? jobs : [];
  const red = list.filter((job) => job?.conclusion !== 'success' && job?.conclusion !== 'skipped');
  const lost = red.filter((job) => SHARD_JOB.test(String(job?.name ?? '')));
  for (const job of red.filter((each) => !lost.includes(each))) {
    reasons.push(`${job?.name ?? 'a job'} ended ${job?.conclusion ?? job?.status ?? 'unknown'}`);
  }
  if (lost.length === 0) reasons.push('no shard job failed');
  if (lost.length > STANDIN_CAP) {
    reasons.push(
      `${lost.length} shard jobs failed, past the ${STANDIN_CAP} a candidate may have stood in for`,
    );
  } else {
    for (const job of lost) reasons.push(...lostShardReasons(job, annotations?.[String(job.id)]));
  }
  if (!list.some((job) => job?.name === LOST_JOB && job.conclusion === 'success')) {
    reasons.push(`${LOST_JOB} didn't succeed`);
  }
  const shardOf = (job, pattern) =>
    pattern
      .exec(String(job?.name ?? ''))
      ?.slice(1, 3)
      .join('/');
  const want = lost.map((job) => shardOf(job, SHARD_JOB)).sort();
  const stood = list
    .filter((job) => STANDIN_JOB.test(String(job?.name ?? '')) && job.conclusion === 'success')
    .map((job) => shardOf(job, STANDIN_JOB))
    .sort();
  if (want.join(',') !== stood.join(',')) {
    reasons.push(
      `the green stand-ins (${stood.join(', ') || 'none'}) aren't the lost shards (${want.join(', ') || 'none'})`,
    );
  }
  return reasons;
}

/** The stand-ins of a run standinRunReasons accepts, as rc-quality-lost recorded them. */
export function standinsOfRun(jobs) {
  return (Array.isArray(jobs) ? jobs : [])
    .filter((job) => SHARD_JOB.test(String(job?.name ?? '')) && job.conclusion === 'failure')
    .map(standinEntry)
    .sort((a, b) => Number(a.shard.split('/')[0]) - Number(b.shard.split('/')[0]));
}

/** The record STANDINS holds, checked: a list of at most STANDIN_CAP entries of lost shards. */
export function parseStandins(text) {
  let list;
  try {
    list = JSON.parse(String(text ?? ''));
  } catch {
    throw new Error('STANDINS is not JSON');
  }
  if (!Array.isArray(list) || list.length === 0 || list.length > STANDIN_CAP) {
    throw new Error(`STANDINS isn't a list of 1 to ${STANDIN_CAP} stand-ins`);
  }
  for (const entry of list) {
    const keys = Object.keys(entry ?? {}).sort();
    if (keys.join(',') !== [...STANDIN_FIELDS].sort().join(',')) {
      throw new Error(
        `a stand-in's fields are ${keys.join(', ')}, not ${STANDIN_FIELDS.join(', ')}`,
      );
    }
    if (
      !/^[1-9]\d*\/[1-9]\d*$/.test(String(entry.shard)) ||
      ![RUNNER_LOST, NEVER_STARTED].includes(entry.reason)
    ) {
      throw new Error(`${JSON.stringify(entry.shard)} isn't a lost shard's stand-in`);
    }
  }
  return list;
}

/** The job summary's lines for `standins`. */
export function standinSummary(standins) {
  return [
    `### Quality shards stood in for: ${standins.length}`,
    '',
    ...standins.map(
      (each) =>
        `- ${each.shard}: ${each.reason} ([job ${each.job}](${each.url}), runner ${each.runner}, ${each.started} to ${each.ended}). Run again, whole and fresh, in this first attempt.`,
    ),
    '',
  ].join('\n');
}

/** A job's annotations, every one of them: the list answers at most 100 a page. */
export async function annotationsOf(base, id, get = githubGet) {
  const all = [];
  for (let page = 1; page <= 10; page += 1) {
    const list = await get(`${base}/check-runs/${id}/annotations?per_page=100&page=${page}`);
    if (!Array.isArray(list)) throw new Error(`GET the annotations of job ${id} answered no list`);
    all.push(...list);
    if (list.length < 100) return all;
  }
  throw new Error(`job ${id} has more than 1,000 annotations, so they aren't read in part`);
}

/** Reads what standinsFor decides on, for run `runId`'s attempt `attempt`. */
export async function readEvidence({ base, runId, attempt, count, get = githubGet }) {
  const jobs = await githubList(`${base}/actions/runs/${runId}/attempts/${attempt}/jobs`, 'jobs', {
    get,
  });
  const failed = jobs.filter(
    (job) => SHARD_JOB.test(String(job?.name ?? '')) && job.conclusion !== 'success',
  );
  const annotations = {};
  const artifacts = {};
  // Past the cap the decision is a refusal whatever they hold, so they aren't read.
  if (failed.length <= STANDIN_CAP) {
    for (const job of failed) {
      annotations[String(job.id)] = await annotationsOf(base, job.id, get);
      const n = SHARD_JOB.exec(job.name)[1];
      const names = [];
      for (const name of verdictArtifacts(n)) {
        const body = await get(
          `${base}/actions/runs/${runId}/artifacts?name=${encodeURIComponent(name)}`,
        );
        if (!Array.isArray(body?.artifacts) || body.total_count !== body.artifacts.length) {
          throw new Error(`GET the run's artifacts named ${name} answered no whole list`);
        }
        names.push(...body.artifacts.map((each) => each?.name));
      }
      artifacts[n] = names;
    }
  }
  return { attempt, count, jobs, annotations, artifacts };
}

async function main(argv) {
  const env = process.env;
  const [command, file] = argv;
  if (command === 'find' && file === undefined) {
    const count = /^[1-9]\d*$/.test(env.SHARD_COUNT ?? '') ? Number(env.SHARD_COUNT) : NaN;
    const attempt = /^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT ?? '')
      ? Number(env.GITHUB_RUN_ATTEMPT)
      : NaN;
    if (!/^[1-9]\d*$/.test(env.GITHUB_RUN_ID ?? ''))
      throw new Error('GITHUB_RUN_ID is not a run id');
    if (!/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY ?? ''))
      throw new Error('GITHUB_REPOSITORY is not owner/repo');
    const evidence = await readEvidence({
      base: `/repos/${env.GITHUB_REPOSITORY}`,
      runId: env.GITHUB_RUN_ID,
      attempt,
      count,
    });
    const verdict = standinsFor(evidence);
    if (!verdict.ok) {
      for (const reason of verdict.reasons) console.log(`::error title=lost shards::${reason}`);
      return 1;
    }
    const summary = standinSummary(verdict.standins);
    console.log(summary);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
    if (env.GITHUB_OUTPUT) {
      appendFileSync(
        env.GITHUB_OUTPUT,
        `shards=${JSON.stringify(verdict.shards)}\nstandins=${JSON.stringify(verdict.standins)}\n`,
      );
    }
    return 0;
  }
  if (command === 'record' && file) {
    const standins = parseStandins(env.STANDINS);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ standins }, null, 2)}\n`);
    const summary = standinSummary(standins);
    console.log(summary);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
    return 0;
  }
  console.error('usage: node ci/release/lost-shards.mjs find | record <file>');
  return 2;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.log(`::error title=lost shards::${error.message}`);
      process.exit(1);
    },
  );
}
