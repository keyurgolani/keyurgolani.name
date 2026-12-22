import type * as library from 'yaml';

// yaml as the schema's code reaches it in a browser bundle (#9), through
// '#yaml'; yaml-runtime.ts everywhere else. Here yaml is a chunk of its own
// that loads when a page asks for it with loadYaml(), or that a bundle hands
// over with yaml-provided.ts when its code reads YAML as it runs. Until one of
// those, yaml() throws, so code that reads only JSON runs without it: Demo
// Studio's first load carries no yaml, and loads it before a YAML document is
// shown or an import of YAML files is kept.

export type Yaml = typeof library;

export interface YamlRuntime {
  yaml(): Yaml;
  yamlLoaded(): boolean;
  loadYaml(): Promise<Yaml>;
  provideYaml(library: Yaml): void;
}

/**
 * A runtime over `load`. A load that fails is let go, so the next
 * loadYaml() starts a fresh one; one that's under way is shared.
 */
export function yamlRuntime(load: () => Promise<Yaml>): YamlRuntime {
  let held: Yaml | undefined;
  let loading: Promise<Yaml> | undefined;
  return {
    yaml() {
      if (!held) {
        throw new Error(
          "yaml isn't loaded in this page yet: await loadYaml(), or import @portfolio/schema/yaml-provided where the bundle reads YAML as it runs.",
        );
      }
      return held;
    },
    yamlLoaded: () => held !== undefined,
    loadYaml() {
      if (held) return Promise.resolve(held);
      loading ??= load().then(
        (module) => {
          held ??= module;
          loading = undefined;
          return held;
        },
        (error: unknown) => {
          loading = undefined;
          throw error;
        },
      );
      return loading;
    },
    provideYaml(module) {
      held ??= module;
    },
  };
}

const runtime = yamlRuntime(() => import('yaml'));

/** yaml itself; throws until it's loaded or handed over. */
export const yaml = (): Yaml => runtime.yaml();
/** Whether yaml() can answer now. */
export const yamlLoaded = (): boolean => runtime.yamlLoaded();
/** yaml, once its chunk has loaded. */
export const loadYaml = (): Promise<Yaml> => runtime.loadYaml();
/** Hands over yaml a bundle already holds (yaml-provided.ts). */
export const provideYaml = (library: Yaml): void => runtime.provideYaml(library);
