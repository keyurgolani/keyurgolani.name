import * as library from 'yaml';
import { provideYaml } from '#yaml';

// yaml in the bundle from the start (#9), for code that reads YAML as it
// runs: Owner Studio's shell, the /preview/local page, and the demo's import
// worker and export each import this. Only Demo Studio's first load goes
// without; it loads yaml when a YAML document comes (loadYaml()).

provideYaml(library);
