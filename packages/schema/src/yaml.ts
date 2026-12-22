// yaml as Studio's code reaches it (#9): there at once on the server and in
// Node, loaded on demand in a browser (yaml-runtime.browser.ts), and which
// documents need it.
export { loadYaml, yaml, yamlLoaded, type Yaml } from '#yaml';
export { needsYaml } from './yaml-needs';
