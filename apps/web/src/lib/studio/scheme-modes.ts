// Each colour scheme's display modes (#9; Studio v1.1, §5.3.3): which modes a scheme can show,
// as both Studios check a selection and Roll draws one. Here, in Studio's own library, so
// Owner Studio's code reaches it without reaching the demo's (the owner-code-reaches-no-demo
// rule); lib/demo/url-state.ts re-exports it for the demo.

/** The display modes a color scheme has, by its id, for the ones the page knows. */
export type SchemeModes = Readonly<Record<string, readonly string[]>>;

/**
 * Whether the scheme `scheme` can show the display mode `mode`. System and
 * high contrast fit every scheme, and light or dark one that has it. A
 * scheme the page names no modes for holds nothing against a mode.
 */
export function modeFits(schemeModes: SchemeModes | undefined, scheme: string, mode: string) {
  if (mode === 'system' || mode === 'high-contrast') return true;
  const modes = schemeModes?.[scheme];
  return modes === undefined || modes.includes(mode);
}
