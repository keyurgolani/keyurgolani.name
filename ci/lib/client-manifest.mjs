// Next's client reference manifests (each page's or route's
// page_client-reference-manifest.js), read as the server reads them: by
// running the file, which assigns globalThis.__RSC_MANIFEST["<entry>"]. Next
// 16.4 writes that as one JSON assignment; 16.5 writes a script that builds
// the same object from a table of chunk paths. The file runs in a context of
// its own, which holds nothing but its own globals, under a time limit, and
// the object comes back as plain data.
import { runInNewContext } from 'node:vm';

/** How long a manifest may run, in milliseconds. */
const RUN_MS = 1000;

/**
 * The manifest `text` assigns, or null when it doesn't run or doesn't assign
 * exactly one object under globalThis.__RSC_MANIFEST.
 *
 * @param {string} text the manifest file's text
 * @returns {Record<string, any> | null}
 */
export function readClientManifest(text) {
  /** @type {{ __RSC_MANIFEST?: unknown }} */
  const scope = {};
  try {
    runInNewContext(text, scope, { timeout: RUN_MS });
  } catch {
    return null;
  }
  const assigned = scope.__RSC_MANIFEST;
  if (assigned === null || typeof assigned !== 'object') return null;
  const values = Object.values(assigned);
  if (values.length !== 1 || values[0] === null || typeof values[0] !== 'object') return null;
  try {
    return JSON.parse(JSON.stringify(values[0]));
  } catch {
    return null;
  }
}
