import * as library from 'yaml';

// yaml as the schema's code reaches it (#9), through '#yaml'. Here, on the
// server, in Node, and in tests, it's there at once. In a browser bundle
// '#yaml' is yaml-runtime.browser.ts, which loads it when it's asked to, so a
// page that reads only JSON, like Demo Studio's first load, never carries it.

export type Yaml = typeof library;

/** yaml itself. */
export function yaml(): Yaml {
  return library;
}

/** Whether yaml() can answer now: here, always. */
export function yamlLoaded(): boolean {
  return true;
}

/** yaml, once it's loaded: here, at once. */
export function loadYaml(): Promise<Yaml> {
  return Promise.resolve(library);
}

/** Hands over yaml a bundle already holds (yaml-provided.ts): here it's held already, so this keeps nothing. */
export function provideYaml(given: Yaml): void {
  void given;
}
