import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { optionalFaces, pinFaces } from '../harness/optional-faces';

// Every request tests/harness/optional-faces.ts sends itself, outside the browser, goes on a
// connection of its own, which closes (1.0.2-rc.2's shard 13). Its reads go through page.request
// and its designed sheets through route.fetch(), both Playwright's shared agent, which keeps a
// socket alive until the server closes it idle: a request that reuses one the server has just
// closed fails with a socket hang up, as the quality cell's first request did there. The harness's
// request fixture asks for a connection of its own for the same reason (#52). A plain server of
// the test's own, with one optional face, counts each request's socket. No app, and nothing leaves
// the machine.

interface Seen {
  readonly path: string;
  readonly connection: string | undefined;
  readonly socket: number;
}

const HTML =
  '<!doctype html><html><head><link rel="stylesheet" href="/faces.css"></head><body><p>Pinned</p></body></html>';
const CSS =
  '@font-face { font-family: "Pinned Face"; src: url("/pinned.woff2"); font-display: optional; }\nbody { font-family: "Pinned Face", sans-serif; }';

let server: Server;
let origin: string;
const seen: Seen[] = [];
const sockets = new Map<Socket, number>();

test.beforeAll(async () => {
  server = createServer((request: IncomingMessage, response) => {
    if (!sockets.has(request.socket)) sockets.set(request.socket, sockets.size);
    seen.push({
      path: new URL(request.url ?? '/', 'http://x').pathname,
      connection: request.headers.connection,
      socket: sockets.get(request.socket)!,
    });
    if (request.url === '/') response.writeHead(200, { 'content-type': 'text/html' }).end(HTML);
    else if (request.url === '/faces.css')
      response.writeHead(200, { 'content-type': 'text/css' }).end(CSS);
    else response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

test.beforeEach(() => {
  seen.length = 0;
});

test.use({ viewport: { width: 640, height: 480 } });

/** A page on the test's server, as the harness's are on the app: the server is its base URL. */
async function onServer(browser: Browser, run: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ baseURL: origin });
  try {
    await run(await context.newPage());
  } finally {
    await context.close();
  }
}

/** The requests on each socket, by its number. */
function bySocket(requests: readonly Seen[]): Seen[][] {
  const groups = new Map<number, Seen[]>();
  for (const request of requests)
    groups.set(request.socket, [...(groups.get(request.socket) ?? []), request]);
  return [...groups.values()];
}

test('optionalFaces reads the page and each of its stylesheets on a connection of its own, which closes', async ({
  browser,
}) => {
  await onServer(browser, async (page) => {
    const faces = await optionalFaces(page);
    expect(faces.map(({ family, url }) => ({ family, url }))).toEqual([
      { family: 'Pinned Face', url: '/pinned.woff2' },
    ]);
    expect(seen.map(({ path, connection }) => ({ path, connection }))).toEqual([
      { path: '/', connection: 'close' },
      { path: '/faces.css', connection: 'close' },
    ]);
    expect(bySocket(seen).map((each) => each.length)).toEqual([1, 1]);
  });
});

test("pinFaces's designed sheets are fetched on a connection of their own, which closes, load after load", async ({
  browser,
}) => {
  await onServer(browser, async (page) => {
    await pinFaces(page, await optionalFaces(page), 'designed');
    const read = seen.length;
    await page.goto('/');
    await page.reload();
    // The browser never asks for a pinned sheet itself: each one here came through route.fetch().
    const fetched = seen.slice(read).filter(({ path }) => path === '/faces.css');
    expect(fetched.map(({ connection }) => connection)).toEqual(['close', 'close']);
    const ours = [...seen.slice(0, read), ...fetched];
    const shared = bySocket(seen).filter(
      (each) => each.length > 1 && each.some((request) => ours.includes(request)),
    );
    expect(shared, 'a socket that carried one of our requests and another').toEqual([]);
  });
});
