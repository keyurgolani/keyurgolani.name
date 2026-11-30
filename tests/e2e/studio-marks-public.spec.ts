import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DEFAULT_PORTFOLIO } from '../harness/app-server.mjs';
import { test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { ownerApp } from '../harness/profile-matrix';
import { unmarked, workLink } from './studio-marks-public';

// Public pages carry no Studio marker (Studio v1.1, §5.4.2): the owner's site, home and a work
// page. studio-marks-public-demo.spec.ts reads Demo's sample.

const OWNER = { type: 'profile', description: 'owner' };
const secret = ownerSecret();

/** The default fixture with a case study on its one work, so the owner's site has a work page. */
function withCase(): string {
  const work = '  - id: fixture-garden\n';
  const summary = '    summary: A garden of deterministic fixtures.\n';
  const text = readFileSync(DEFAULT_PORTFOLIO, 'utf8');
  if (!text.includes(work) || !text.includes(summary)) throw new Error('the fixture moved');
  const dir = path.join(tmpdir(), 'kgn-studio-marks-public');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'portfolio.yml');
  // Written aside and renamed in, so a worker never copies a half-written file.
  writeFileSync(
    `${file}.${process.pid}`,
    text
      .replace(work, `${work}    slug: fixture-garden\n`)
      .replace(
        summary,
        `${summary}    caseStudy:\n      challenge: Grow the same garden every run.\n`,
      ),
  );
  renameSync(`${file}.${process.pid}`, file);
  return file;
}

test.use({ appOptions: { ...ownerApp(secret.hash), portfolio: withCase() } });

test(
  "public pages carry no Studio marker: the owner's / and a work page, in HTML and RSC",
  {
    annotation: [
      { type: 'route', description: '/' },
      { type: 'route', description: '/work/[slug]' },
      OWNER,
    ],
  },
  async ({ request }) => {
    const home = await unmarked(request, '/');
    await unmarked(request, workLink(home, ''));
  },
);
