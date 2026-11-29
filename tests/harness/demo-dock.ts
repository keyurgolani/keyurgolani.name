import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

// Demo Studio in the dock shell (Studio v1.1, §5.7).

/** The sample hosts a Demo page links to: blocked, so a test never leaves the machine. */
export const SAMPLE_HOSTS = [
  'anamika.example.com',
  'anamika.photography',
  'edwardtufte.github.io',
  'en.wikipedia.org',
  'example.bandcamp.com',
  'example.com',
  'github.com',
  'hachyderm.io',
  'incidenthistory.fm',
  'linkedin.com',
  'linkerd.io',
  'nats.io',
  'opentelemetry.io',
  'patents.example.com',
  'postmortems.example.com',
  'www.iitb.ac.in',
];

/** Opens Demo Studio, the dock shell, at `rest` (a query or a fragment), once its backend loaded. */
export async function openDemoDock(page: Page, rest = ''): Promise<void> {
  const response = await page.goto(`/studio${rest}`);
  expect(response?.status()).toBe(200);
  await expect(page.locator('.studio-dock-shell')).toBeVisible();
  await expect(page.locator('.studio-state__waiting')).toHaveCount(0);
}

/** The top bar's sections. */
export const demoSections = (page: Page): Locator =>
  page.getByRole('navigation', { name: 'Studio sections' });

/** Opens More, and returns its menu. */
export async function openMore(page: Page): Promise<Locator> {
  const more = page.locator('details.studio-more');
  if ((await more.getAttribute('open')) === null) await more.locator(':scope > summary').click();
  return more;
}

/** The URL's query, as a record. */
export const query = (page: Page): Record<string, string> =>
  Object.fromEntries(new URL(page.url()).searchParams);
