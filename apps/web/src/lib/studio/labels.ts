// The dock's words (Studio v1.1, §5.3.1): what the owner sees each appearance axis called. Only
// the UI says these; code, ids, docs and stored data keep the axes' own names.
import type { CatalogAxis } from './appearance';

export const SETTING_LABEL: Readonly<Record<CatalogAxis, string>> = Object.freeze({
  variant: 'Layout',
  colorScheme: 'Colors',
  typography: 'Fonts',
  designLanguage: 'Style',
  displayMode: 'Light & dark',
});

/** The settings in the order the dock shows them, Layout first. */
export const DOCK_ORDER: readonly CatalogAxis[] = Object.freeze([
  'variant',
  'colorScheme',
  'typography',
  'designLanguage',
  'displayMode',
]);
