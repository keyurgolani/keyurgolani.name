'use client';

// Demo Studio (#9; Studio v1.1, §5.7): the dock shell over useDemoStudio's state (use-demo-studio.ts),
// its frame DemoStage's (demo-stage.tsx) and its view DemoDockView's (demo-dock-view.tsx). The
// split it had until v1.1 is gone. Studio's frame shows the selection: the sample at /sample;
// once the visitor asks for it and only when the server verified one, the read-only reference,
// which nothing here can change; otherwise, once the visitor has imported a pair or edited the
// sample, /preview/local with their documents, which only this tab holds and the URL never
// names. It reaches storage only through the browser backend its page hands it, and never a
// server. Nothing here publishes, saves a draft, or signs anyone in or out.

export type { DemoReferenceProps, DemoStudioProps } from './use-demo-studio';
export { frameViewportId } from './use-demo-studio';
export { DemoDockStudio as DemoStudio } from './demo-dock-view';

/**
 * What a value the build doesn't offer means in the demo: what renders in its
 * place, and nothing about publishing, which the demo doesn't have.
 */
export function demoUnoffered(fallback: string) {
  return `This build doesn't offer it, so ${fallback} shows in its place.`;
}
