#!/usr/bin/env node
// The GitHub Release's notes for a candidate or a promotion
// (docs/releasing.md). They name the pull source by digest, say how to
// verify it, and carry the upgrade and rollback steps.
//
//   TAG=v1.2.0-rc.1 IMAGE=ghcr.io/owner/repo DIGEST=sha256:... SHA=<commit> \
//     REPOSITORY=owner/repo RUN_URL=<this run> [CANDIDATE=v1.2.0-rc.1] [TARGETS=1.2.0,1.2,1,latest] \
//     [STANDINS=<the record of the shards stood in for>] node ci/release/notes.mjs > notes.md
//
// STANDINS is rc-quality-lost's record for a candidate, promote-check's for a final
// (ci/release/lost-shards.mjs): the notes name each lost shard, why, and its job.
//
// Pure Node with no dependencies.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseStandins } from './lost-shards.mjs';
import { parseReleaseTag } from './tags.mjs';

const DIGEST = /^sha256:[0-9a-f]{64}$/;

/** The time and date of an ISO timestamp, as the notes write them: 13:30:05Z, 2026-12-27. */
const when = (iso) => {
  const [date, time] = String(iso ?? '').split('T');
  return { date, time: time ? time.replace(/\.\d+Z$/, 'Z') : '' };
};

/** The notes' section on the shards the release run stood in for, none when it stood in for none. */
function standinLines(standins, final) {
  if (!Array.isArray(standins) || standins.length === 0) return [];
  return [
    '## Quality shards stood in for',
    '',
    `${standins.length === 1 ? 'One quality shard' : `${standins.length} quality shards`} of ${final ? 'the candidate' : 'this candidate'} left no result, lost to ${standins.length === 1 ? 'its machine' : 'their machines'} and not to a failed check. Each ran again, whole and fresh, in the same first attempt of the release run, and passed:`,
    '',
    ...standins.map((each) => {
      const [start, end] = [when(each.started), when(each.ended)];
      const span =
        start.date === end.date
          ? `${start.time} to ${end.time} on ${start.date}`
          : `${each.started} to ${each.ended}`;
      return `- ${each.shard}: ${each.reason} [Job ${each.job}](${each.url}) on ${each.runner}, ${span}.`;
    }),
    '',
  ];
}

/**
 * The notes as Markdown.
 *
 * @param {{ tag: string, image: string, digest: string, sha: string, repository: string,
 *   runUrl?: string, candidate?: string, targets?: string[], dryRun?: boolean,
 *   standins?: object[] }} input
 */
export function renderNotes({
  tag,
  image,
  digest,
  sha,
  repository,
  runUrl,
  candidate,
  targets,
  dryRun,
  standins,
}) {
  const release = parseReleaseTag(tag);
  if (!release) throw new Error(`${tag} is not a release tag`);
  if (!DIGEST.test(String(digest ?? ''))) throw new Error(`${digest} is not a sha256 digest`);
  const source = `${image}@${digest}`;
  const final = release.kind === 'final';
  const lines = [
    ...(dryRun
      ? [
          '> Dry run: this image went to a registry on the CI runner and nowhere else. Nothing was published or attested.',
          '',
        ]
      : []),
    final
      ? `Promotes ${candidate} to ${release.version}, with no rebuild: the same digest, scanned again and with its attestation verified first.`
      : `Release candidate ${release.rc} for ${release.version}, built once from ${sha}, a commit of main, after rc-verify accepted its ci push run on main.`,
    '',
    ...standinLines(standins, final),
    '## Pull',
    '',
    'Pull by digest, so what you run is what was built and scanned:',
    '',
    '```sh',
    `docker pull ${source}`,
    '```',
    '',
    final
      ? `The tags ${(targets ?? []).map((t) => `\`${t}\``).join(', ')} point at the same digest.`
      : `The tag \`${release.version}-rc.${release.rc}\` points at the same digest. \`latest\` doesn't move until a final release.`,
    '',
    final
      ? 'The package is public, so pulling needs no login.'
      : 'The package on GHCR is private for now, so pulling needs a login first: `docker login ghcr.io` with a token that has `read:packages`.',
    '',
    '## Verify',
    '',
    "The build provenance is signed by this repository's release workflow:",
    '',
    '```sh',
    `gh attestation verify oci://${source} --repo ${repository}`,
    '```',
    '',
    "The image index also carries BuildKit's SLSA provenance (mode=max) and an SPDX SBOM for each platform:",
    '',
    '```sh',
    `docker buildx imagetools inspect ${source} --format '{{ json .Provenance }}'`,
    `docker buildx imagetools inspect ${source} --format '{{ json .SBOM }}'`,
    '```',
    '',
    'Grype scanned the image for linux/amd64 and linux/arm64, and the production dependencies, under ci/release/scan-exceptions.yml.',
    '',
    '## Upgrade',
    '',
    `1. Under \`owner\`, back up the data directory with the image you run now (\`portfolio-store backup --out <dir>\`, [Backups](https://github.com/${repository}/blob/${tag}/docs/deployment.md#backups)), and keep the backup with that image's digest.`,
    `2. Point your deployment at \`${source}\` and restart.`,
    '3. Check `/api/ready` and the site before you drop the old container.',
    '',
    '## Roll back',
    '',
    'Point the deployment back at the previous digest, from its release notes, and restore the backup you took with it if the new release changed the store.',
    ...(runUrl ? ['', `Built and checked in ${runUrl}.`] : []),
    '',
  ];
  return lines.join('\n');
}

function main() {
  const env = process.env;
  process.stdout.write(
    renderNotes({
      tag: env.TAG,
      image: env.IMAGE,
      digest: env.DIGEST,
      sha: env.SHA,
      repository: env.REPOSITORY,
      runUrl: env.RUN_URL,
      candidate: env.CANDIDATE,
      targets: env.TARGETS ? env.TARGETS.split(',') : undefined,
      dryRun: env.DRY_RUN === '1',
      standins: env.STANDINS && env.STANDINS !== '[]' ? parseStandins(env.STANDINS) : [],
    }),
  );
  return 0;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    process.exit(main());
  } catch (error) {
    console.log(`::error title=release notes::${error.message}`);
    process.exit(1);
  }
}
