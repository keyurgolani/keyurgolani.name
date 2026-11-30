import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// #306: v1.0.1-rc.3's release plan failed before any shard ran, on HTTP 429 from
// registry.npmjs.org/pnpm/latest. The plan job starts tsx through `pnpm exec`, which sets no
// npm_execpath, so run.mjs ran the `pnpm` on PATH: Corepack's. The folder the reference is packed
// in has no packageManager field over it, and a fresh runner's Corepack home has no
// LastKnownGood, so Corepack asked the registry for the latest pnpm. Packing needs nothing from
// the registry, so here it runs against one that answers every request with 429, from a Corepack
// home like that runner's: the pinned pnpm installed, and nothing else. It asks that registry
// nothing.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MODULE = new URL('./run.mjs', import.meta.url).href;
/** The pnpm version the root's packageManager field pins. */
const PINNED = /^pnpm@([^+]+)/.exec(
  JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).packageManager,
)?.[1];

/** Where Corepack installed the pinned pnpm on this machine, or null when it didn't. */
function pinnedInstall() {
  const cache = process.env.XDG_CACHE_HOME ?? path.join(homedir(), '.cache');
  const home = process.env.COREPACK_HOME ?? path.join(cache, 'node', 'corepack');
  const dir = path.join(home, 'v1', 'pnpm', PINNED ?? '');
  return PINNED && existsSync(dir) ? dir : null;
}

test(
  'the reference packs as the release plan starts it, from a Corepack home with no LastKnownGood, asking a registry that answers 429 nothing (#306)',
  { timeout: 180_000 },
  async (t) => {
    const installed = pinnedInstall();
    if (!installed) {
      t.skip(`Corepack hasn't installed pnpm@${PINNED} here, so the pnpm on PATH isn't its`);
      return;
    }
    const work = mkdtempSync(path.join(tmpdir(), 'portfolio-reference-pack-'));
    // The registry as rc.3's plan met it: every request rate-limited.
    const asked = [];
    const registry = createServer((request, response) => {
      asked.push(request.url);
      response.writeHead(429).end();
    });
    registry.listen(0, '127.0.0.1');
    await once(registry, 'listening');
    const url = `http://127.0.0.1:${registry.address().port}`;
    try {
      const home = path.join(work, 'corepack');
      cpSync(installed, path.join(home, 'v1', 'pnpm', PINNED), { recursive: true });
      const env = {
        ...process.env,
        COREPACK_HOME: home,
        COREPACK_NPM_REGISTRY: url,
        npm_config_registry: url,
      };
      // As `pnpm exec` starts it: no npm_execpath, so run.mjs takes the pnpm on PATH.
      delete env.npm_execpath;
      delete env.COREPACK_DEFAULT_TO_LATEST;
      const script = `
        import { packReference } from ${JSON.stringify(MODULE)};
        console.log(packReference(${JSON.stringify(ROOT)}, ${JSON.stringify(work)}));
      `;
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
        cwd: ROOT,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 170_000,
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => (stdout += chunk));
      child.stderr.on('data', (chunk) => (stderr += chunk));
      const [status] = await once(child, 'close');
      assert.deepEqual(asked, [], 'packing asks the registry nothing');
      assert.equal(status, 0, `packing failed:\n${stderr}`);
      const tarball = stdout.trim().split('\n').at(-1) ?? '';
      assert.match(tarball, /\.tgz$/);
      assert.ok(existsSync(tarball), `${tarball} exists`);
    } finally {
      registry.close();
      rmSync(work, { recursive: true, force: true });
    }
  },
);
