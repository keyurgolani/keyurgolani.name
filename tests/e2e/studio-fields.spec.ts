import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { ownerApp } from '../harness/profile-matrix';
import { contentDrawer, editAsFile, saveNow, saveState, shellReady } from '../harness/studio-dock';
import { openTask } from '../harness/studio-tasks';

// The content task's structured fields over #3's working draft (#8, Slice
// 4), against the built server with the password provider: a field edit is
// the editor's local unsaved change, it saves through the shell's save with
// the version read, the saved text is what source mode shows after a
// reload, a safe extension field included byte for byte, and a validation
// error shows beside its field and in the one complete summary.
const STUDIO = { type: 'route', description: '/studio' };

const secret = ownerSecret();
test.use({ appOptions: ownerApp(secret.hash) });
test.describe.configure({ mode: 'serial' });

/** The working draft's version, read as Studio reads it, or null with none. */
const draftVersion = (page: Page) =>
  page.evaluate(async () => {
    const response = await fetch('/api/studio/draft.getWorking');
    return (
      ((await response.json()) as { data: { draft: { version: number } | null } }).data.draft
        ?.version ?? null
    );
  });

const portfolio = (page: Page) => page.getByLabel(/^portfolio\.(?:yml|json)$/);
/** The identity's most-used fields: You's first group in the drawer (More fields holds a second). */
const identity = (page: Page) => page.getByRole('group', { name: 'Identity', exact: true }).first();
/** You's entry in the Content drawer, where the identity's fields are (Studio v1.1, §5.4.1). */
async function you(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = 'content/you';
  });
  await expect(
    contentDrawer(page).getByRole('heading', { name: 'You', exact: true }),
  ).toBeVisible();
}

let signedIn: Awaited<ReturnType<BrowserContext['storageState']>> | undefined;

/**
 * A page signed in as the owner, from the one sign-in this spec makes, on
 * the content task, with the working draft started when there is none.
 */
async function content(browser: Browser, origin: string): Promise<Page> {
  if (!signedIn) {
    const context = await browser.newContext({ baseURL: origin });
    const page = await context.newPage();
    await page.goto('/studio/sign-in');
    await page.getByLabel('Password').fill(secret.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(`${origin}/studio`);
    signedIn = await context.storageState();
    await context.close();
  }
  const context = await browser.newContext({ baseURL: origin, storageState: signedIn });
  const page = await context.newPage();
  await page.goto('/studio#content');
  await shellReady(page);
  if ((await draftVersion(page)) === null) {
    await page.getByRole('button', { name: 'Start a draft' }).click();
  }
  await expect.poll(() => draftVersion(page)).not.toBeNull();
  return page;
}

/** A safe extension field on the identity, written as source mode would hold it. */
const EXTENSION = `  extensions:\n    "@acme/portfolio-photography":\n      camera: Leica M6 # the one with the dent\n`;

test(
  'a field edit is a local unsaved change, saves the draft with the version read, and source mode shows the same text after a reload, extension fields included',
  { annotation: [STUDIO] },
  async ({ browser, app }) => {
    const page = await content(browser, app.origin);
    // The fields: You's entry in the drawer.
    await you(page);
    await expect(identity(page)).toBeVisible();

    // Edit as file: a safe extension field under the identity, saved.
    await editAsFile(page);
    const text = await portfolio(page).inputValue();
    const before = (await draftVersion(page))!;
    expect(text).toContain('  name: Rowan Fixture\n');
    await portfolio(page).fill(
      text.replace('  name: Rowan Fixture\n', `  name: Rowan Fixture\n${EXTENSION}`),
    );
    await saveNow(page);
    await expect.poll(() => draftVersion(page)).toBe(before + 1);
    await expect(saveState(page)).toContainText(`Draft saved, version ${before + 1}`);
    const version = before + 1;

    // Back in the fields: the extension is named and left alone, under More fields, and an edit
    // is unsaved here.
    await you(page);
    await expect(contentDrawer(page).locator('details.studio-drawer__more')).toContainText(
      'Extension fields, kept as written: @acme/portfolio-photography.',
    );
    const tagline = identity(page).getByLabel('Tagline', { exact: true });
    await expect(tagline).toHaveValue('Builds calm software for testing harnesses.');
    await tagline.fill('Builds calmer software for testing harnesses.');

    const save = page.waitForRequest((request) => request.url().endsWith('/api/studio/draft.save'));
    await saveNow(page);
    const sent = (await save).postDataJSON() as {
      expectedVersion: number;
      documents: { portfolio: { sourceText: string } };
    };
    expect(sent.expectedVersion).toBe(version);
    const saved = sent.documents.portfolio.sourceText;
    // Only the tagline's line changed: the extension field is as written, comment and all.
    expect(saved).toBe(
      text
        .replace('  name: Rowan Fixture\n', `  name: Rowan Fixture\n${EXTENSION}`)
        .replace(
          '  tagline: Builds calm software for testing harnesses.\n',
          '  tagline: Builds calmer software for testing harnesses.\n',
        ),
    );
    await expect(saveState(page)).toContainText(`Draft saved, version ${version + 1}`);
    await expect(saveState(page)).toContainText('Draft saved');

    // A reload keeps the entry, its place in the URL; Edit as file then shows exactly the saved text.
    await page.reload();
    await expect(
      contentDrawer(page).getByRole('heading', { name: 'You', exact: true }),
    ).toBeVisible();
    await expect(identity(page).getByLabel('Tagline', { exact: true })).toHaveValue(
      'Builds calmer software for testing harnesses.',
    );
    await editAsFile(page);
    await expect(portfolio(page)).toHaveValue(saved);
    await page.context().close();
  },
);

test(
  'a validation error shows beside its field and in the one complete summary, with its document, item, field, cause, and next action',
  { annotation: [STUDIO] },
  async ({ browser, app }) => {
    const page = await content(browser, app.origin);
    await you(page);
    const name = identity(page).getByLabel('Name (required)', { exact: true });
    await name.fill('');
    await saveNow(page);
    await expect(page.locator('[data-slot="publish"] button')).toHaveAccessibleName(
      /^Publish, \d+ checks? found$/,
    );
    // Beside the field, in words: what's wrong and what to do.
    const field = identity(page).locator('.studio-fields__field[data-pointer="/identity/name"]');
    await expect(field.locator('.studio-fields__finding')).toContainText('is blank');
    await expect(field.locator('.studio-fields__finding')).toContainText(
      'Change it in the Name field of Identity',
    );

    // The one summary, Checks (Studio v1.1): the finding a line, its details on request.
    await openTask(page, 'Validation');
    const entry = page
      .locator('.studio-checks__item')
      .filter({ has: page.locator('dd', { hasText: /^name$/ }) });
    await expect(entry).toHaveCount(1);
    await entry.getByText('Details', { exact: true }).click();
    await expect(entry.locator('dt')).toHaveText(['Document', 'Item', 'Field', 'Cause', 'Next']);
    await expect(entry.locator('dd')).toHaveText([
      /^portfolio\.yml(?:, line \d+)?$/,
      'Identity',
      'name',
      /is blank/,
      /Change it in the Name field of Identity/,
    ]);

    // Fixed in the field, the error goes on the next save.
    await page.getByRole('link', { name: 'Content', exact: true }).click();
    await you(page);
    await identity(page).getByLabel('Name (required)', { exact: true }).fill('Rowan Fixture');
    await saveNow(page);
    await expect(saveState(page)).toContainText('Draft saved');
    await expect(
      identity(page).locator(
        '.studio-fields__field[data-pointer="/identity/name"] .studio-fields__finding',
      ),
    ).toHaveCount(0);
    await page.context().close();
  },
);
