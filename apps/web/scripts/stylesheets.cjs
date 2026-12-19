// Studio's components outside Next, in a test (Studio v1.1): a component imports its stylesheet,
// which Next bundles; a Node process that renders one with renderToStaticMarkup resolves every
// `.css` import here to an empty module, as server-only.cjs resolves `server-only`. Load this
// before the components, with `node --import`.
'use strict';

const { createRequire, registerHooks } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

if (typeof registerHooks !== 'function') {
  throw new Error('Rendering Studio components outside Next needs Node 22.15 or later.');
}

const fromHost = createRequire(path.join(__dirname, '..', 'package.json'));
const EMPTY = pathToFileURL(
  path.join(path.dirname(fromHost.resolve('server-only')), 'empty.js'),
).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier.endsWith('.css')
      ? { url: EMPTY, shortCircuit: true }
      : nextResolve(specifier, context);
  },
});
