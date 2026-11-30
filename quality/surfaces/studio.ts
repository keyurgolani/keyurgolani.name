// #8's Owner Studio, as a quality surface (#11, Slice 1, item 4; #8, Slice
// 8; Studio v1.1, Phase 4's B2): its states, signed in, under the owner
// profile. The shell opens each from the `task` query as it does from the
// URL's fragment (use-hash-route's currentFragment), so every cell is the one
// Studio page in the place the owner would be working: Look, where it lands;
// Content's list; a Content entry open; Edit as file; Look with Checks open;
// and History. At every viewport, 320px included, in every preference row
// that applies. With the quality server's data directory as its first start
// leaves it, the live revision imported and no working draft, each shows what
// it shows before a draft starts. The in-place editor and the Publish dialog
// open from a click, which no state's query gives: their browser specs run
// axe on them (studio-dock-click-edit.spec.ts, studio-dock-publish.spec.ts).
import type {
  AuthMode,
  Interaction,
  NotApplicable,
  PerformanceTier,
  Profile,
  SurfaceState,
} from '../../tests/quality/lib/registration';

export const id = 'studio';

export const owner = '#8';

export const profile: Profile = 'owner';

export const routes: readonly string[] = ['/studio'];

export const sources: readonly string[] = [
  'apps/web/src/app/(studio)/studio/page.tsx',
  'apps/web/src/app/(studio)/_components/studio-entry.tsx',
  'apps/web/src/app/(studio)/_components/shell/**',
  'apps/web/src/app/(studio)/_components/dock/**',
  'apps/web/src/app/(studio)/_components/preview/**',
  'apps/web/src/app/(studio)/_components/split/**',
  'apps/web/src/app/(studio)/layout.tsx',
  'apps/web/src/app/(studio)/studio.css',
  'apps/web/src/lib/studio/**',
];

/** Studio v1.1's states: an id, and the `task` query that opens it. */
const STATES = [
  // Look, where the shell lands with no task named (OWN-3): the PR plan's cell and the perf cell's.
  ['look', null],
  ['content', 'content'],
  ['content-entry', 'content/you'],
  ['content-file', 'content/file'],
  // Validation's from before: Look with Checks open.
  ['checks', 'validation'],
  ['history', 'history'],
] as const;

export const stateFixtures: readonly SurfaceState[] = STATES.map(([id, task]): SurfaceState => ({
  id,
  query: task === null ? {} : { task },
  status: 200,
}));

// The Appearance task's frame shows the owner's draft under a preview grant (#7), rendered
// by a registered composition, whose own composition cells check that document, its
// contrast and its focus rings included; this page's checks can't reach into a frame. So
// the contrast sampler leaves out what axe names inside it, and the keyboard walk takes
// the frame as one stop without a ring measured there. Studio's chrome stays under both,
// axe still checks all of it, and the frame's own box is still checked for being shown
// while it has focus.
export const framed = {
  reason:
    "The frame's document is the owner's draft under a preview grant, in a registered composition, whose own composition cells check its contrast and its focus.",
} as const;

export const performanceTier: PerformanceTier = 'medium';

export const auth: AuthMode = 'session';

export const interactions: readonly Interaction[] = [
  {
    kind: 'status',
    name: 'Roll',
    route: '/studio',
    announces: 'The status line says the look it rolled: its layout, colors and fonts.',
  },
  {
    kind: 'status',
    name: 'Publish',
    route: '/studio',
    announces:
      'Its dialog names the live revision and the draft version that replaces it; once confirmed, the status says what the store did and which revision live.get says is live.',
  },
  {
    kind: 'status',
    name: 'Roll back',
    route: '/studio',
    announces:
      'Its dialog names the live revision and the one that replaces it, and that the draft stays; once confirmed, the status says which revision is live.',
  },
];

export const primaryActions: readonly string[] = ['Publish', 'Roll', 'Looks', 'Sign out'];

export const notApplicable: readonly NotApplicable[] = [
  {
    match: { row: 'high-contrast' },
    reason:
      'Studio renders outside any presentation boundary, so a display mode has nothing to apply to.',
  },
];

// Studio needs its script by design: its no-JavaScript cells, the row and the
// default row's condition, check that it says so, and under failed
// enhancement that it says it couldn't load, each with axe, in place of
// comparing its content (#11's registration contract).
export const requiresScript = {
  reason:
    'Studio is a signed-in workspace its script draws from the store: without JavaScript it says it needs it, and nothing in it can be used.',
} as const;
