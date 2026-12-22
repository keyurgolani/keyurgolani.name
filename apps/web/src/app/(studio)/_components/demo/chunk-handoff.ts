// A chunk asked for in one place and used in another (#9). Studio's entry asks
// for Demo Studio's browser backend as it loads the demo shell, so the page's
// HTML lists the backend's chunk among its preloads and it arrives with the
// shell's; the shell's effect takes that request rather than a round trip
// after it. A request is held while it holds, so a later take() gets the same
// module and nothing is fetched twice; once it fails, the next take() asks
// afresh, so a retry is never handed the failed one. A request that fails
// before anyone takes it is the taker's to hear; it never goes unhandled
// meanwhile.

export interface ChunkHandoff<T> {
  /** Hands over a request made elsewhere. */
  give(request: Promise<T>): void;
  /** The request handed over, while it holds, or else a fresh `load()`. */
  take(load: () => Promise<T>): Promise<T>;
}

export function chunkHandoff<T>(): ChunkHandoff<T> {
  let held: Promise<T> | null = null;
  const hold = (request: Promise<T>): Promise<T> => {
    held = request;
    request.catch(() => {
      if (held === request) held = null;
    });
    return request;
  };
  return {
    give(request) {
      hold(request);
    },
    take(load) {
      return held ?? hold(load());
    },
  };
}
