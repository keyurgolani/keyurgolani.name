import { readFileSync } from 'node:fs';
import type { Page, Route } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { DEMO_APP } from '../harness/profile-matrix';
import { demoReady } from '../harness/studio-tasks';

// Demo Studio when a chunk it needs after its shell doesn't arrive (#9): the
// browser backend, which the shell's loader asks for beside the shell, or
// yaml, which a YAML working copy this tab kept needs before it shows. Either
// way the demo says it couldn't load, with Reload, as it does when the
// backend doesn't arrive: never the loader for good, and no page error.
// demo-studio-load-failure.spec.ts covers the shell's own chunks; the
// import's answer when yaml doesn't arrive is in demo-studio-import.spec.ts.

const ANNOTATION = [
  { type: 'route', description: '/studio' },
  { type: 'profile', description: 'demo' },
];

test.use({ appOptions: DEMO_APP });

const FAILED =
  "Demo Studio couldn't load: part of it didn't arrive. Check your connection, then reload the page.";

/** A string only the browser backend's chunk holds (lib/demo/browser-backend.ts). */
const BACKEND = 'The demo changes the appearance only.';
/** A string only the yaml library's chunk holds: its core schema's tag prefix. */
const YAML = 'tag:yaml.org,2002:';

/** The same closed-target messages demo-studio-load-failure.spec.ts lets go (#214). */
const CLOSED = /Target page, context or browser has been closed|Test ended/;

async function unlessGone(page: Page, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (page.isClosed() || CLOSED.test(String(error))) return;
    throw error;
  }
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

/** Refuses every script chunk whose bytes hold `marker`, and lists them; every other chunk arrives as it is. */
async function refuseChunksHolding(page: Page, marker: string): Promise<string[]> {
  const refused: string[] = [];
  await page.route('**/_next/static/chunks/**', (route: Route) =>
    unlessGone(page, async () => {
      const response = await route.fetch();
      const body = await response.body();
      if (body.includes(marker)) {
        refused.push(route.request().url());
        return route.abort('failed');
      }
      return route.fulfill({ response, body });
    }),
  );
  return refused;
}

/** The page's errors, which none of these may raise. */
function pageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

/** Shows the demo's failed state, with Reload, and no loader left. */
async function failed(page: Page): Promise<void> {
  const alert = page.getByRole('alert').filter({ hasText: FAILED });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Reload' })).toBeVisible();
  await expect(page.locator('.studio-state__waiting')).toHaveCount(0);
}

/** A YAML pair as this tab's working copy, before the page's own scripts run: the bundled example. */
async function keepYamlPair(page: Page): Promise<void> {
  const text = (name: string) =>
    readFileSync(new URL(`../../${name}.example.yml`, import.meta.url), 'utf8');
  const working = JSON.stringify({
    sources: {
      portfolio: { name: 'portfolio.yml', format: 'yaml', text: text('portfolio') },
      site: { name: 'site.yml', format: 'yaml', text: text('site') },
    },
  });
  await page.addInitScript((value) => {
    if (location.pathname === '/studio') sessionStorage.setItem('portfolio-demo:v1:working', value);
  }, working);
}

test(
  "with the browser backend's chunk refused, Demo Studio says it couldn't load, with Reload, and raises no page error (#9)",
  { annotation: ANNOTATION },
  async ({ page }) => {
    const errors = pageErrors(page);
    const refused = await refuseChunksHolding(page, BACKEND);
    await page.goto('/studio');
    await failed(page);
    expect(refused.length, 'the backend chunk was asked for').toBeGreaterThan(0);
    expect(errors).toEqual([]);
  },
);

test(
  'Demo Studio opens on the sample without yaml, and on a YAML working copy once yaml has loaded (#9)',
  { annotation: ANNOTATION },
  async ({ page }) => {
    const yamlChunks: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/_next/static/chunks/')) yamlChunks.push(request.url());
    });
    const holding = async () => {
      const found: string[] = [];
      for (const url of new Set(yamlChunks)) {
        const response = await page.request.get(url);
        if ((await response.body()).includes(YAML)) found.push(url);
      }
      return found;
    };
    await page.goto('/studio');
    await demoReady(page);
    expect(await holding(), 'the sample is JSON: no yaml loads').toEqual([]);
    yamlChunks.length = 0;
    await keepYamlPair(page);
    await page.reload();
    await demoReady(page);
    expect((await holding()).length, 'yaml loads for the YAML working copy').toBeGreaterThan(0);
  },
);

test(
  "with yaml's chunk refused, a YAML working copy this tab kept makes Demo Studio say it couldn't load, with Reload, never the loader for good (#9)",
  { annotation: ANNOTATION },
  async ({ page }) => {
    const errors = pageErrors(page);
    await keepYamlPair(page);
    const refused = await refuseChunksHolding(page, YAML);
    await page.goto('/studio');
    await failed(page);
    expect(refused.length, "yaml's chunk was asked for").toBeGreaterThan(0);
    expect(errors).toEqual([]);
  },
);
