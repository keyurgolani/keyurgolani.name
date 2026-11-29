import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { App } from './fixtures';
import { signIn } from './preview-grants';

// The dock shell's helpers (Studio v1.1): sign in and open it, reach a section, and read the
// save state and the status region, as the owner sees them.

/** Signs in and opens the dock shell, at `hash` if given (as "#history"). */
export async function openDockStudio(
  page: Page,
  app: App,
  password: string,
  hash = '',
): Promise<void> {
  await signIn(page, app, password);
  await page.goto(`/studio?shell=dock${hash}`);
  await expect(page.locator('.studio-dock-shell')).toBeVisible();
}

/** The top bar's Studio sections. */
export const sections = (page: Page): Locator =>
  page.getByRole('navigation', { name: 'Studio sections' });

/** Opens a section from the top bar, and waits for it to be the current one. */
export async function openSection(page: Page, name: 'Look' | 'Content' | 'History'): Promise<void> {
  const link = sections(page).getByRole('link', { name, exact: true });
  await link.click();
  await expect(link).toHaveAttribute('aria-current', 'page');
}

/** The section the top bar marks as current. */
export const currentSection = (page: Page): Locator =>
  sections(page).locator('a[aria-current="page"]');

/** The top bar's save state. */
export const saveState = (page: Page): Locator => page.locator('[data-slot="save"]');

/** The status region's polite line. */
export const status = (page: Page): Locator =>
  page.locator('.studio-status-region').getByRole('status');
