// The keyboard, focus, occlusion, overlay, and hover checks (#11, Slice 2,
// items 2, 3, 4, and 7), each on the page as it stands. A finding names the
// gate and rule of part A's EXCEPTION_GATES (tests/quality/lib/exceptions.ts)
// and the element by its CSS path, which run-cell.ts turns into a failure
// record with the element's role and name.
//
// - keyboard: Tab from the top until focus leaves the page. Every control
//   is reached once (reachable), focus never loops short of the end (trap),
//   and, on a framed surface's page, a frame Tab enters is one stop however
//   many of its own it has, until focus leaves it (or a trap, past
//   FRAME_PRESSES presses inside it), with no ring measured there,
//   and each stop is shown in the viewport while it has focus
//   (hidden-focusable), so the skip link passes and a pixel-clipped link
//   fails. On a page without script, each stop is read once the scroll,
//   the page's and its scrollers', holds still after Tab (scriptlessSettle()),
//   so a smooth scroll-into-view still gliding doesn't read as out of view,
//   and one still moving at SETTLE_LIMIT_MS is unresolved (row 48).
// - focus: at each stop, the focused clip (4 px around the control) against
//   the blurred one. Some pixel changes (visible), some by 3:1 (contrast),
//   and the 3:1 change covers the area of a 2 px ring round the control
//   (perimeter), as quality/thresholds.json sets them; an outline of 2 px or
//   more round one box, rounded or straight, upright and wholly in view, that
//   falls short there passes on 90% of its centre line (the lead's ruling,
//   31 Oct 2026, (b): the antialiased fringe round a curve, or along a
//   straight side at a sub-pixel offset, is a sampling artefact, not a
//   visibility problem; item 17 gave a straight one the rescue), a point
//   counting when a pixel within one px of it reaches 3:1 and the ring is
//   drawn across its width there (the revised ruling, option 1: every
//   scheme's focus colour sits just over 3:1 on its worst surface). A stop
//   the blur moves, such as a card its focus lifts, is shot blurred where
//   focus had it, so a lift doesn't stand in for a ring (focusFindings()).
// - occlusion: at each stop, the point at its center hits it, a descendant,
//   or its label (2.4.11). One that reads covered is read again once the
//   page holds still with focus still on it, and only that read clears it.
// - overlays: each control that opens a dialog or menu, from the keyboard.
//   Focus moves in and Tab keeps it in (containment), Escape closes it
//   (escape), focus goes back to the control (focus-return), and
//   aria-expanded follows (state). A registered dialog or disclosure must
//   be on its route under its name.
// - hover: what hovering a :hover rule's subject shows, focusing it (or
//   clicking it, without the pointer, when nothing there takes focus) shows
//   too (parity), and nothing visible says what it says only in title
//   (title-only).

import type { Page } from '@playwright/test';
import { loadThresholds } from '../../../../quality/thresholds';
import type { Interaction } from '../registration';
import type { InputMode } from '../vocabulary';
import { contrast, decodePng, pixel, type Image } from '../pixels';
import { clearOfStuckCovers } from './covers';
import { inPage, type Active, type Box, type Rounding, type Stop } from './probe';

export interface Finding {
  /** The gate, as EXCEPTION_GATES names it: keyboard, focus, occlusion, hover, and so on. */
  readonly gate: string;
  readonly rule: string;
  /** The element, by CSS path. */
  readonly path?: string;
  readonly expected?: string;
  readonly actual?: string;
  /** Where it was found, when not at the cell's own viewport, such as 844x390 or 320x568. */
  readonly viewport?: string;
  readonly inputMode?: InputMode;
}

const thresholds = loadThresholds();
/** The clip's margin at least, past the box: the refined body's 4 px, more for a ring that reaches further. */
const MIN_MARGIN = 4;
/**
 * A ring drawn at a fractional position, or round a rounded corner,
 * antialiases its edge pixels under 3:1: a solid 2px ring measures 94% to
 * 99% of its area in Chromium. A 1px ring, at half, still fails.
 */
export const EDGE_ALLOWANCE = 0.9;
/**
 * How many presses a framed walk takes inside one frame before it calls the
 * frame a trap. While Tab moves through a frame's own document, the page's
 * activeElement stays the frame, so the walk sees one stop there.
 */
export const FRAME_PRESSES = 500;

/**
 * Two frames drawn, and `ms` more. With JavaScript off the page runs no
 * frame or timer callback, so it waits out the same time from here.
 */
export async function frames(page: Page, ms = 0): Promise<void> {
  if (await page.evaluate(() => matchMedia('(scripting: none)').matches)) {
    await page.waitForTimeout(ms + 50);
    return;
  }
  await page.evaluate(
    (wait) =>
      new Promise((done) =>
        // The motion sampler's original, when it's installed, so these frames aren't counted.
        (
          (window as unknown as { __qualityRaf?: typeof requestAnimationFrame }).__qualityRaf ??
          requestAnimationFrame
        )(() =>
          (
            (window as unknown as { __qualityRaf?: typeof requestAnimationFrame }).__qualityRaf ??
            requestAnimationFrame
          )(() => setTimeout(done, wait)),
        ),
      ),
    ms,
  );
}

/** `box` and `margin` round it, in whole pixels, cut to the viewport; null when none of it is in view. */
export function clipAround(
  box: Box,
  margin: number,
  viewport: { width: number; height: number },
): Box | null {
  const x = Math.max(0, Math.floor(box.x - margin));
  const y = Math.max(0, Math.floor(box.y - margin));
  const width = Math.min(viewport.width, Math.ceil(box.x + box.width + margin)) - x;
  const height = Math.min(viewport.height, Math.ceil(box.y + box.height + margin)) - y;
  return width >= 1 && height >= 1 ? { x, y, width, height } : null;
}

/**
 * The length of a 1px ring round `box`, counting only the sides whose
 * margin is in the viewport, each by the span of it the viewport shows: an
 * indicator past the edge can't be seen or measured there, and the clip the
 * check diffs is cut to the viewport too (#11).
 */
export function ringLength(
  box: Box,
  margin: number,
  viewport: { width: number; height: number },
): number {
  const width = Math.max(0, Math.min(box.x + box.width, viewport.width) - Math.max(box.x, 0));
  const height = Math.max(0, Math.min(box.y + box.height, viewport.height) - Math.max(box.y, 0));
  return (
    (box.y - margin >= 0 ? width : 0) +
    (box.y + box.height + margin <= viewport.height ? width : 0) +
    (box.x - margin >= 0 ? height : 0) +
    (box.x + box.width + margin <= viewport.width ? height : 0)
  );
}

/**
 * The length of a 1px ring round a wrapped control's line boxes: the
 * perimeter of their union, on a 1px grid, each side counted where its
 * margin is in the viewport, as ringLength() counts a box's. Chromium draws
 * one outline round an inline's consecutive lines, across the leading
 * between them (a 2px ring round three wrapped lines changes about twice
 * that one outline's length, not twice three rings'), so a line joins the
 * next when the gap to it is under its own height. Lines further apart,
 * or side by side, are rung one by one.
 */
export function fragmentsLength(
  fragments: readonly Box[],
  margin: number,
  viewport: { width: number; height: number },
): number {
  const rects = fragments.map((rect, at) => {
    const next = fragments[at + 1];
    const gap = next ? next.y - (rect.y + rect.height) : Infinity;
    return gap >= 0 && gap < rect.height ? { ...rect, height: next!.y - rect.y } : { ...rect };
  });
  if (rects.length === 0) return 0;
  const x0 = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.x))));
  const y0 = Math.max(0, Math.floor(Math.min(...rects.map((r) => r.y))));
  const x1 = Math.min(viewport.width, Math.ceil(Math.max(...rects.map((r) => r.x + r.width))));
  const y1 = Math.min(viewport.height, Math.ceil(Math.max(...rects.map((r) => r.y + r.height))));
  const inside = (x: number, y: number) =>
    rects.some(
      (r) =>
        x + 0.5 >= r.x && x + 0.5 < r.x + r.width && y + 0.5 >= r.y && y + 0.5 < r.y + r.height,
    );
  let length = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!inside(x, y)) continue;
      if (!inside(x - 1, y) && x - margin >= 0) length++;
      if (!inside(x + 1, y) && x + 1 + margin <= viewport.width) length++;
      if (!inside(x, y - 1) && y - margin >= 0) length++;
      if (!inside(x, y + 1) && y + 1 + margin <= viewport.height) length++;
    }
  }
  return length;
}

/** A quarter of an ellipse's perimeter, by Ramanujan's approximation: πr/2 exactly for a circle. */
const quarterArc = (a: number, b: number): number =>
  a === b
    ? (Math.PI * a) / 2
    : (Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))) / 4;

/**
 * The true length of a 1px ring round a rounded `box`, the lead's rule: not
 * a tolerance on the rectangle, but the outline's own path. An outline
 * follows border-radius plus its offset, so the path is the box set out by
 * `offset` on every side, each corner whose radius is above 0 rounded at
 * that radius plus the offset (horizontal and vertical apart), a square
 * corner square: its straight edges, less each corner's radius, and a
 * quarter arc at each rounded corner. Radii that overlap, such as a pill's
 * 999px, are first scaled as CSS scales them, all four by one factor, the
 * least of each side over the sum of its two radii, not clamped one by one.
 */
export function roundedRingLength(box: Box, { corners, offset }: Rounding): number {
  const width = box.width + 2 * offset;
  const height = box.height + 2 * offset;
  const radii = ringRadii(box, corners, offset);
  const [tl = [0, 0], tr = [0, 0], br = [0, 0], bl = [0, 0]] = radii;
  const edges =
    Math.max(0, width - tl[0] - tr[0]) +
    Math.max(0, width - bl[0] - br[0]) +
    Math.max(0, height - tl[1] - bl[1]) +
    Math.max(0, height - tr[1] - br[1]);
  const arcs = radii.reduce((sum, [h, v]) => sum + (h > 0 && v > 0 ? quarterArc(h, v) : 0), 0);
  return edges + arcs;
}

/** A rounded ring's corner radii, horizontal and vertical, scaled as CSS scales overlapping ones and set out by `by`. */
function ringRadii(
  box: Box,
  corners: Rounding['corners'],
  by: number,
): (readonly [number, number])[] {
  const [tl0 = [0, 0], tr0 = [0, 0], br0 = [0, 0], bl0 = [0, 0]] = corners;
  const fit = (side: number, a: number, b: number) => (a + b > 0 ? side / (a + b) : Infinity);
  const f = Math.min(
    1,
    fit(box.width, tl0[0], tr0[0]),
    fit(box.width, bl0[0], br0[0]),
    fit(box.height, tl0[1], bl0[1]),
    fit(box.height, tr0[1], br0[1]),
  );
  return [tl0, tr0, br0, bl0].map(([h, v]) =>
    h > 0 && v > 0
      ? ([Math.max(0, h * f + by), Math.max(0, v * f + by)] as const)
      : ([0, 0] as const),
  );
}

/** A point on a ring's centre line, and the unit normal out from the box there. */
export interface LinePoint {
  readonly x: number;
  readonly y: number;
  readonly nx: number;
  readonly ny: number;
}

/**
 * The centre line of a rounded ring round `box`, `distance` out from its border box (an
 * outline's offset plus half its width), as points one CSS px apart along it, each with the
 * normal out from the box: the box set out by `distance` on every side, each rounded corner a
 * quarter ellipse at its radius plus `distance`, a square corner square. Clockwise from the top
 * edge.
 */
export function ringCentreLine(
  box: Box,
  corners: Rounding['corners'],
  distance: number,
): LinePoint[] {
  const [tl, tr, br, bl] = ringRadii(box, corners, distance) as [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  const left = box.x - distance;
  const top = box.y - distance;
  const right = box.x + box.width + distance;
  const bottom = box.y + box.height + distance;
  const points: LinePoint[] = [];
  const line = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
    const length = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.round(length);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      points.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, nx, ny });
    }
  };
  // A quarter ellipse at `radii` round its centre, from `from` radians to a quarter turn on.
  const arc = (radii: readonly [number, number], cx: number, cy: number, from: number) => {
    const [h, v] = radii;
    if (h <= 0 || v <= 0) return;
    const n = Math.max(1, Math.round(quarterArc(h, v)));
    for (let k = 0; k < n; k++) {
      const angle = from + ((k + 0.5) / n) * (Math.PI / 2);
      // An ellipse's outward normal at the angle: (cos / h, sin / v), made a unit.
      const gx = Math.cos(angle) / h;
      const gy = Math.sin(angle) / v;
      const g = Math.hypot(gx, gy);
      points.push({
        x: cx + h * Math.cos(angle),
        y: cy + v * Math.sin(angle),
        nx: gx / g,
        ny: gy / g,
      });
    }
  };
  line(left + tl[0], top, right - tr[0], top, 0, -1);
  arc(tr, right - tr[0], top + tr[1], -Math.PI / 2);
  line(right, top + tr[1], right, bottom - br[1], 1, 0);
  arc(br, right - br[0], bottom - br[1], 0);
  line(right - br[0], bottom, left + bl[0], bottom, 0, 1);
  arc(bl, left + bl[0], bottom - bl[1], Math.PI / 2);
  line(left, bottom - bl[1], left, top + tl[1], -1, 0);
  arc(tl, left + tl[0], top + tl[1], Math.PI);
  return points;
}

/**
 * How much of a rounded ring's centre line changes by `ratio` when the stop takes focus: each
 * point's pixel, focused against blurred, in the clips of `clip`. Points outside the clips (past
 * the viewport's edge) aren't counted.
 *
 * With `half` (half the ring's width, in CSS px), a point also counts when a pixel within one
 * CSS px of it changes by `ratio` and the ring is drawn across its width there: the pixels half a
 * px inside the band's inner and outer edges, along the point's normal, both change at all. That
 * is the lead's ruling, 31 Oct 2026 (option 1): every scheme's focus colour is derived to just
 * over 3:1 on its worst surface, so a ring at a sub-pixel position has one row at full coverage
 * and its neighbours antialiased under 3:1, and the row that reaches 3:1 can sit a pixel off the
 * ideal line. The width test keeps a ring clipped along its line failing: past the clip nothing
 * changes, so its outer edge doesn't.
 *
 * With `half`, every point is also held to the ring being visible across its width there, which
 * is all the antialiasing can account for (the lead's ruling, 3 Nov 2026: a rescue that passes a
 * ring failing on its inner edge is a loosening). On a straight side, every device pixel across
 * the band that the band covers wholly must change by `ratio` (a whole pixel of ring is the ring,
 * never a blend), and one it covers in part must change by `ratio` or lie over the same ground as
 * the band's outside (within SAME_GROUND): an antialiased pixel is the ring blended over that one
 * ground, or one the outline, snapped to the pixel grid, left alone. Round a corner's arc, where every pixel is a blend, each sample a px apart across the band
 * must change, by `ratio` or over that one ground. So a row over a differently coloured part of the
 * element, such as the underline a 1px offset lays the ring's inner row on, fails the point, and so
 * does a row the ring isn't drawn on, such as an edge the next line paints over, however the
 * centre line's own row or its neighbour reads.
 */
export function centreLineChange(
  focused: Image,
  blurred: Image,
  clip: Box,
  points: readonly LinePoint[],
  ratio: number,
  half?: number,
): { strong: number; total: number } {
  const scale = focused.width / clip.width;
  const at = (x: number, y: number) => {
    const column = Math.floor((x - clip.x) * scale);
    const row = Math.floor((y - clip.y) * scale);
    return column < 0 || row < 0 || column >= focused.width || row >= focused.height
      ? -1
      : row * focused.width + column;
  };
  const reaches = (i: number) => i >= 0 && contrast(pixel(focused, i), pixel(blurred, i)) >= ratio;
  const changes = (i: number) => {
    if (i < 0) return false;
    const [a, b] = [pixel(focused, i), pixel(blurred, i)];
    return a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2];
  };
  const reach = Math.max(1, Math.round(scale));
  /** Whether the ring shows across its whole width at `point`, `width` each side of it, as above. */
  const visibleAcross = (point: LinePoint, width: number) => {
    const out = at(point.x + point.nx * (width + 0.5), point.y + point.ny * (width + 0.5));
    const inside = at(point.x - point.nx * (width + 0.5), point.y - point.ny * (width + 0.5));
    const ground = out >= 0 ? pixel(blurred, out) : inside >= 0 ? pixel(blurred, inside) : null;
    const onGround = (j: number) =>
      j >= 0 && ground !== null && contrast(pixel(blurred, j), ground) < SAME_GROUND;
    const blended = (j: number) => changes(j) && (reaches(j) || onGround(j));
    const vertical = Math.abs(point.ny) === 1;
    if (!vertical && Math.abs(point.nx) !== 1) {
      for (let t = -(width - 0.5); t <= width - 0.5 + 1e-9; t += 1) {
        if (!blended(at(point.x + point.nx * t, point.y + point.ny * t))) return false;
      }
      return true;
    }
    // A straight side: the device pixels across the band, along its normal.
    const centre = vertical ? point.y : point.x;
    const origin = vertical ? clip.y : clip.x;
    const [from, to] = [centre - width, centre + width];
    const first = Math.floor((from - origin) * scale);
    const last = Math.ceil((to - origin) * scale) - 1;
    for (let k = first; k <= last; k++) {
      const [start, end] = [origin + k / scale, origin + (k + 1) / scale];
      const middle = (start + end) / 2;
      const j = vertical ? at(point.x, middle) : at(middle, point.y);
      const whole = start >= from - 1e-6 && end <= to + 1e-6;
      // A pixel the band covers only in part is the ring, or lies over the outside's ground: a
      // blend over it, or one the outline, snapped to the pixel grid, left alone.
      if (whole ? !reaches(j) : !reaches(j) && !onGround(j)) return false;
    }
    return true;
  };
  let strong = 0;
  let total = 0;
  for (const point of points) {
    const i = at(point.x, point.y);
    if (i < 0) continue;
    total++;
    if (half === undefined) {
      if (reaches(i)) strong++;
      continue;
    }
    if (!visibleAcross(point, half)) continue;
    if (reaches(i)) {
      strong++;
      continue;
    }
    const column = i % focused.width;
    const row = (i - column) / focused.width;
    let near = false;
    for (let dy = -reach; dy <= reach && !near; dy++) {
      for (let dx = -reach; dx <= reach && !near; dx++) {
        const c = column + dx;
        const r = row + dy;
        if (c < 0 || r < 0 || c >= focused.width || r >= focused.height) continue;
        near = reaches(r * focused.width + c);
      }
    }
    if (near) strong++;
  }
  return { strong, total };
}

/**
 * How close an antialiased row's ground must be to the band's outside, as a contrast ratio:
 * 1.1:1 lets an 8-bit rounding through, and no underline, text, or second surface.
 */
const SAME_GROUND = 1.1;

/**
 * The focus check's verdict on one stop's clips, `focused` and `blurred`,
 * taken of `clip` round `box` with `margin`: visible, contrast, and
 * perimeter, as focusFindings() reports them, without the path.
 */
export function ringFindings(
  focused: Image,
  blurred: Image,
  box: Box,
  margin: number,
  viewport: { width: number; height: number },
  clip: Box,
  sides?: { readonly width: number; readonly height: number },
  fragments?: readonly Box[],
  rounding?: Rounding,
): Omit<Finding, 'path'>[] {
  let changed = 0;
  let strong = 0;
  for (let i = 0; i < focused.width * focused.height; i++) {
    const [a, b] = [pixel(focused, i), pixel(blurred, i)];
    if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) continue;
    changed++;
    if (contrast(a, b) >= thresholds.contrast.nonText) strong++;
  }
  // A rotated or skewed control's ring runs round its own sides, shorter than its bounds'.
  const turned =
    sides && box.width + box.height > 0
      ? Math.min(1, (sides.width + sides.height) / (box.width + box.height))
      : 1;
  // A wrapped control's ring goes round its line boxes, not round their bounding box; a rounded
  // one, upright and wholly in view, is held to its own path, edges and corner arcs. A straight
  // one keeps the box's perimeter.
  const square = ringLength(box, margin, viewport);
  const whole = square === 2 * (box.width + box.height);
  const rounded = rounding?.corners.some(([h, v]) => h > 0 && v > 0) ?? false;
  const length =
    fragments && fragments.length > 1
      ? fragmentsLength(fragments, margin, viewport)
      : rounding && rounded && whole && !sides
        ? roundedRingLength(box, rounding)
        : square;
  const ring = length * turned * (focused.width / clip.width) ** 2;
  const need = Math.round(ring * thresholds.focus.perimeterPx);
  if (changed === 0) {
    return [
      {
        gate: 'focus',
        rule: 'visible',
        expected: 'focus changes how it looks',
        actual: 'no pixel changes when it takes focus',
      },
    ];
  }
  if (strong < ring) {
    return [
      {
        gate: 'focus',
        rule: 'contrast',
        expected: `the change reaches ${thresholds.contrast.nonText}:1 over a 1px ring`,
        actual: `${strong} of ${changed} changed pixels reach ${thresholds.contrast.nonText}:1, under the ${Math.round(ring)} a 1px ring needs`,
      },
    ];
  }
  // A ring whose pixels reach a 2px ring's need passes, as before.
  if (strong >= need * EDGE_ALLOWANCE) return [];
  // One that doesn't, and is an outline of perimeterPx or more round one box, rounded or
  // straight, upright and wholly in view, is measured again along its centre line, an outline's
  // offset plus half its width out from the border box, following its radii (a straight one's
  // are 0, so its line is the box set out, square-cornered): the lead's ruling, 31 Oct 2026, (b),
  // and for a straight one item 17's. Round a pill's or a rounded corner's curve the ring's edge
  // pixels antialias under 3:1 (a whole 2px ring round a pill counted 84% of its pixels' need in
  // Chromium, 059b4d7af's run, where 90% passes), and so do a straight ring's sides at a
  // sub-pixel offset, such as a translate leaves (a whole 2px ring at 0.633px counted 61%: each
  // side straddles three rows, the middle one at full colour); that fringe is a sampling
  // artefact, not a visibility problem: the ring is there, whole, at its colour. Its centre line holds the same 3:1 and the same 90%, a point counting
  // when a pixel within one px of it reaches 3:1 and the band changes at both its edges there
  // (the revised ruling, 31 Oct 2026, option 1; centreLineChange). The centre line
  // only ever passes a ring the pixels failed, so it adds no finding: an outline that draws
  // nothing beside a ring that's a box-shadow keeps the pixels' pass. A thinner outline, one
  // clipped away, or one under 3:1 still fails, as does any ring that isn't an outline (a
  // box-shadow's width is 0 here), which is held to its pixels alone.
  const width = rounding?.width ?? 0;
  if (
    rounding &&
    whole &&
    !sides &&
    !(fragments && fragments.length > 1) &&
    width >= thresholds.focus.perimeterPx
  ) {
    const line = ringCentreLine(box, rounding.corners, rounding.offset + width / 2);
    const change = centreLineChange(
      focused,
      blurred,
      clip,
      line,
      thresholds.contrast.nonText,
      width / 2,
    );
    if (change.total > 0 && change.strong >= change.total * EDGE_ALLOWANCE) return [];
    return [
      {
        gate: 'focus',
        rule: 'perimeter',
        expected: `${Math.round(EDGE_ALLOWANCE * 100)}% of its ${width}px ring's centre line at ${thresholds.contrast.nonText}:1 (its pixels: ${need} at ${thresholds.contrast.nonText}:1, a ${thresholds.focus.perimeterPx}px ring)`,
        actual: `${change.strong} of ${change.total} points (${strong} pixels)`,
      },
    ];
  }
  return [
    {
      gate: 'focus',
      rule: 'perimeter',
      expected: `${need} pixels at ${thresholds.contrast.nonText}:1, a ${thresholds.focus.perimeterPx}px ring`,
      actual: `${strong}`,
    },
  ];
}

/** How many times the focus check shoots a stop's two clips before a page that moves under them leaves it unresolved. */
const TAKES = 3;
/** The longest the focus check waits for the page's scroll to come to rest before it shoots again. */
const STILL_LIMIT_MS = 5_000;

/** A stop's findings from its clips, or why there are none to go by: how the page moved it. */
type Take = { readonly findings: Finding[] } | { readonly moved: string };
/** The page moved between a stop's clips, or never came to rest. */
const SCROLLS =
  "the page still scrolls under it, so its clips, with focus and without, aren't of the same place";
/** The stop moved between its box's read and its clip, with no scroll: an arrival, or a sway. */
const SWAYS = "it still moves, with the page's scroll at rest, so its ring isn't where its box was";
/** The page moved a stop the walk read in view out of it. */
const CARRIED_OFF = 'the page scrolled it out of the viewport before its clips were shot';
/**
 * The blur moved a stop, the page's scroll at rest; holding what places it didn't put it back, and
 * where it went, a clip cut round it as round it with focus leaves the viewport.
 */
const MOVES =
  "the blur moves it, holding its own and its ancestors' transform, translate, scale, rotate, margins and insets where focus had them doesn't put it back, and where it goes its clip leaves the viewport, so its clips aren't of it in one place";

/**
 * What places a box and draws nothing: a focus rule that lifts, turns, grows or spaces out a
 * control or its card sets these on it or an ancestor, and the blur sets them back.
 */
const PLACING = [
  'transform',
  'translate',
  'scale',
  'rotate',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'top',
  'right',
  'bottom',
  'left',
] as const;
/** How far, in CSS px, a stop held where focus had it may be from there: a turn's matrix, read and set again, rounds. */
const HELD_PX = 0.05;

/**
 * The focus check on the stop that has focus. It leaves focus where it
 * found it. The ring is measured where Tab left it, as a visitor sees it.
 * Only one that fails there, with a stuck header or dock over it
 * (covers.ts), is scrolled clear and measured again, since the clip
 * diffed the cover; whether the cover hides it from a visitor is the
 * occlusion check's, which reads the stop before this runs. One the page
 * can't scroll it clear of, such as a sticky head under a control at the
 * very top, or a full-height rail beside it, is part of what a visitor sees
 * round the ring, so what it measured where it was stands; one the scroll
 * took out of view is unresolved, and fails as such. The page goes back
 * where Tab left it afterwards, and the check waits for it to rest there:
 * a page can answer a scroll that isn't a visitor's with one of its own, as
 * a snap does, and would glide on under the walk's next stop (1.0.2-rc.3
 * shard 639).
 *
 * Two clips are compared only when the page's scroll, the stop's own, and
 * that of every ancestor of it, held still while each was shot, and the page
 * was in the same place for both, or the blur alone moved it: focus puts it
 * back just where it was. One that moved is waited for and shot again, TAKES
 * times at most: a stop on a page that never rests, or that carries it out
 * of the viewport, is unresolved, and fails, whatever its clips show.
 *
 * A stop can move with no scroll, too. One a scroll-driven animation brings
 * into place is worked out again only at the frame after the scroll, so its
 * box, read before that, is where it's never painted, the scroll already at
 * rest (1.0.2-rc.4 shard 511). So its box is read once the page has painted,
 * and read again with its clip shot: one that moved in between is waited for
 * and shot again, and one that never holds still is unresolved.
 *
 * A stop the blur hides while what holds it stays shown, one that shows
 * only while it has focus, is its own indicator: it isn't refocused, which
 * would scroll to it and start whatever its focus starts again, and the
 * walk's next Tab goes on from it (the browser keeps its place). One the
 * blur hides with what holds it is unresolved, as is a stop that
 * refocusing doesn't give focus back to.
 *
 * A stop the blur moves with the scroll at rest, such as a card its focus
 * lifts, turns or grows, or a link its focus spaces out, is shot blurred
 * again with its own and its ancestors' PLACING held where focus had them:
 * two clips of it in two places differ by the move alone, often by 3:1 round
 * its edge, so a lift passed a control with no ring (item (a) after 1.0.2).
 * One the hold doesn't put back, its size the same, was moved by something
 * else, such as a list above it that folds once focus leaves it: its blurred
 * clip is cut where it went, by as far as it went, so both clips are of it.
 * One its clip there would leave the viewport for is unresolved. One whose
 * size the blur changes, such as a panel whose content it skips, or that the
 * fold clips away where it went, is judged on its clips as before.
 */
export async function focusFindings(page: Page, active: Active): Promise<Finding[]> {
  const viewport = page.viewportSize()!;
  // As far as the indicator reaches, from its outline or box-shadow, and a pixel more;
  // round a rotated control, the ring's corners reach up to √2 of that past its bounds.
  const margin = Math.max(
    MIN_MARGIN,
    Math.ceil(active.reach * (active.sides ? Math.SQRT2 : 1)) + 1,
  );
  const unresolved = (actual: string): Finding[] => [
    {
      gate: 'focus',
      rule: 'visible',
      path: active.path,
      expected: 'its ring measured where a visitor sees it',
      actual: `unresolved: ${actual}`,
    },
  ];
  const refocus = () =>
    page.evaluate(
      (path) => (document.querySelector(path) as HTMLElement | null)?.focus(),
      active.path,
    );
  /**
   * The stop's `scroll` and its box's sides (Stop, probe.ts) now, read before the blur it sets
   * off, if any, and then what places it and each ancestor (PLACING), innermost first.
   */
  const placeOf = (blur = false) =>
    page.evaluate(
      ([path, off, props]) => {
        const el = document.querySelector(path);
        const scroll = [scrollX, scrollY];
        const placing: string[][] = [];
        for (let up = el; up; up = up.parentElement) {
          scroll.push(up.scrollLeft, up.scrollTop);
          if (off) {
            const style = getComputedStyle(up);
            placing.push(props.map((prop) => style.getPropertyValue(prop)));
          }
        }
        const r = el?.getBoundingClientRect();
        if (off) (document.activeElement as HTMLElement | null)?.blur();
        return { scroll, box: r ? [r.x, r.y, r.width, r.height] : [], placing };
      },
      [active.path, blur, PLACING] as const,
    );
  /**
   * Sets each of PLACING that differs now from `placing` back to it, inline and important, with
   * no transition, on the stop and each ancestor, and keeps what each had inline for release().
   */
  const hold = (placing: readonly (readonly string[])[]) =>
    page.evaluate(
      ([path, was, props]) => {
        const kept: [HTMLElement, string, string, string][] = [];
        let at = 0;
        for (
          let up = document.querySelector<HTMLElement>(path);
          up && at < was.length;
          up = up.parentElement, at++
        ) {
          const style = getComputedStyle(up);
          const set = (prop: string, value: string) => {
            kept.push([
              up!,
              prop,
              up!.style.getPropertyValue(prop),
              up!.style.getPropertyPriority(prop),
            ]);
            up!.style.setProperty(prop, value, 'important');
          };
          const moved = props.filter((prop, k) => style.getPropertyValue(prop) !== was[at]![k]);
          if (moved.length > 0) set('transition', 'none');
          for (const prop of moved) set(prop, was[at]![props.indexOf(prop)]!);
        }
        (window as unknown as { __qualityHeld?: typeof kept }).__qualityHeld = kept;
      },
      [active.path, placing, PLACING] as const,
    );
  /** Gives back what hold() set, as each element had it inline. */
  const release = () =>
    page.evaluate(() => {
      const held = window as unknown as {
        __qualityHeld?: [HTMLElement, string, string, string][];
      };
      for (const [el, prop, value, priority] of (held.__qualityHeld ?? []).reverse()) {
        if (value) el.style.setProperty(prop, value, priority);
        else el.style.removeProperty(prop);
      }
      delete held.__qualityHeld;
    });
  const same = (one: readonly number[], other: readonly number[]) => String(one) === String(other);
  const near = (one: Box, other: readonly number[]) =>
    [one.x, one.y, one.width, one.height].every(
      (value, at) => Math.abs(value - other[at]!) <= HELD_PX,
    );
  /** One pair of clips, shot where the page is, and what they show. */
  const shoot = async (cover: string | null): Promise<Take> => {
    const found = (findings: Finding[]): Take => ({ findings });
    // What the scroll that brought it here moves with it is in place only once the page has painted.
    await frames(page);
    const stop = await inPage<Stop | null>(page, { kind: 'stop', path: active.path });
    const box = stop?.box ?? active.box;
    const clip = clipAround(box, margin, viewport);
    if (!clip) {
      return cover
        ? found(
            unresolved(
              `scrolling it clear of ${cover}, fixed or sticky, took it out of the viewport`,
            ),
          )
        : { moved: CARRIED_OFF };
    }
    const shot = () => page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
    const focused = decodePng(await shot());
    // Where the page and the stop are once each clip is about to change or be shot.
    const on = await placeOf(true);
    await frames(page);
    const off = await placeOf();
    let blurred = decodePng(await shot());
    const after = await inPage<Stop | null>(page, { kind: 'stop', path: active.path });
    if ((stop && !same(stop.scroll, on.scroll)) || (after && !same(after.scroll, off.scroll)))
      return { moved: SCROLLS };
    if (stop && !same([box.x, box.y, box.width, box.height], on.box)) return { moved: SWAYS };
    const scrolled = Boolean(after && !same(on.scroll, off.scroll));
    if (scrolled) {
      // Still under each clip, in two places. That's the blur's doing, as where a list folds
      // once focus leaves it, only if focus puts the page back just where it was.
      await refocus();
      await frames(page);
      if (!same((await placeOf()).scroll, on.scroll)) return { moved: SCROLLS };
    }
    // Shown only while it has focus, such as a skip link that leaves the viewport on blur: its
    // showing is the change, and focus stays off it. That's so only when the stop itself moved
    // or was clipped away, its own visibility and opacity intact, while what holds it stays
    // shown in the viewport, or is an sr-only box that grew while it had focus. One the blur
    // hid with what holds it, such as an item of a menu open only on :focus-within or moved
    // off-screen until then, or that hid by its own visibility or opacity, isn't its own
    // indicator: the clips show the menu or the item appearing, which says nothing of its ring,
    // so it's unresolved.
    const visible =
      after?.shown &&
      after.box.x + after.box.width > 0 &&
      after.box.y + after.box.height > 0 &&
      after.box.x < viewport.width &&
      after.box.y < viewport.height;
    if (!visible) {
      // An sr-only holder now that was a box in the viewport while the stop had focus.
      const held = stop?.holderBox;
      const grew = Boolean(
        after?.holderHidden &&
        held &&
        !stop?.holderHidden &&
        held.width > 1 &&
        held.height > 1 &&
        held.x + held.width > 0 &&
        held.y + held.height > 0 &&
        held.x < viewport.width &&
        held.y < viewport.height,
      );
      if (after && !after.ownVisible) {
        return found(
          unresolved(
            'the blur hid it by its own visibility, opacity, or a skipped content-visibility, so the clips show it appearing, not its ring',
          ),
        );
      }
      return found(
        after && !after.holderShown && !grew
          ? unresolved(
              'the blur hid it with what holds it, so the clips show that opening, not its ring',
            )
          : [],
      );
    }
    // Moved by the blur alone, the scroll at rest: a card its focus lifts, turns or grows and the
    // blur puts back, or a link its focus spaces out. Its clips are of it in two places, and the
    // move alone changes what's round its box by 3:1 and more, so a lift could stand in for a
    // missing ring (item (a) after 1.0.2). So the blurred clip is shot again with what places it
    // and its ancestors held where focus had it: what's left between the clips is what focus
    // draws. One the hold doesn't put back, moved by something else, such as a sibling that grows
    // while focus is near, is shot where it went (focusFindings()). Focus comes back before the
    // hold is let go, so nothing it held glides back on under the walk.
    const moved = Boolean(after && !scrolled && !near(after.box, on.box));
    if (moved) {
      await hold(on.placing);
      await frames(page);
      const held = await inPage<Stop | null>(page, { kind: 'stop', path: active.path });
      if (held && near(held.box, on.box)) blurred = decodePng(await shot());
      else {
        // Moved by what the hold doesn't reach, such as a list above it that folds: let go, and
        // cut its blurred clip where it went, if its size held. One the blur resized is left to
        // the clips already shot, as before.
        await release();
        await frames(page);
        const went = await inPage<Stop | null>(page, { kind: 'stop', path: active.path });
        const sized = (one: Box) =>
          Math.abs(one.width - on.box[2]!) <= HELD_PX &&
          Math.abs(one.height - on.box[3]!) <= HELD_PX;
        // Painted where it went: the point at its center hits it. One a folding list clips
        // away there, as a row of an index that folds once focus leaves it, isn't anywhere to
        // shoot unfocused, and is judged on the clips already shot, as before.
        const painted = async (one: Box) =>
          page
            .locator(active.path)
            .first()
            .evaluate(
              (el, [x, y]) => {
                const hit = el.ownerDocument.elementFromPoint(x!, y!);
                return Boolean(hit && (hit === el || el.contains(hit)));
              },
              [one.x + one.width / 2, one.y + one.height / 2],
            )
            .catch(() => false);
        if (went && sized(went.box) && (await painted(went.box))) {
          const there = {
            ...clip,
            x: clip.x + Math.round(went.box.x - on.box[0]!),
            y: clip.y + Math.round(went.box.y - on.box[1]!),
          };
          if (
            there.x < 0 ||
            there.y < 0 ||
            there.x + there.width > viewport.width ||
            there.y + there.height > viewport.height
          ) {
            await refocus();
            return found(unresolved(MOVES));
          }
          const cut = decodePng(
            await page.screenshot({ clip: there, animations: 'disabled', caret: 'hide' }),
          );
          const still = await inPage<Stop | null>(page, { kind: 'stop', path: active.path });
          if (!still || !same([still.box.x, still.box.y], [went.box.x, went.box.y])) {
            await refocus();
            return { moved: SWAYS };
          }
          blurred = cut;
        }
      }
    }
    await refocus();
    if (moved) await release();
    const back = await inPage<Stop | null>(page, { kind: 'stop', path: active.path });
    const findings: Finding[] = ringFindings(
      focused,
      blurred,
      box,
      margin,
      viewport,
      clip,
      active.sides,
      stop?.fragments,
      active.rounding,
    ).map((finding) => ({ ...finding, path: active.path }));
    if (!back?.focused) {
      findings.push(
        ...unresolved("focus didn't come back to it after the blur, so the walk lost its place"),
      );
    }
    return found(findings);
  };
  const rests = (box = false) => restingFocus(page, { box, limit: STILL_LIMIT_MS });
  /** The same once the page rests, shot again while it moves, or how it still does. */
  const measure = async (cover: string | null = null): Promise<Take> => {
    let taken = await shoot(cover);
    for (let take = 1; take < TAKES && 'moved' in taken; take++) {
      await refocus();
      const sways = taken.moved === SWAYS;
      if (!(await rests(sways))) return { moved: sways ? SWAYS : SCROLLS };
      taken = await shoot(cover);
    }
    return taken;
  };
  const there = await measure();
  if ('moved' in there) return unresolved(there.moved);
  if (there.findings.length === 0) return [];
  // Where Tab left the page, at rest, which it goes back to however the check scrolls it now.
  const at = await page.evaluate(() => [scrollX, scrollY] as const);
  const clearance = await clearOfStuckCovers(page, page.locator(active.path).first(), margin);
  if (!clearance.scrolled) return there.findings;
  const clear = await measure(clearance.found);
  await page.evaluate(([x, y]) => scrollTo({ left: x, top: y, behavior: 'instant' }), at);
  if (!(await rests())) return unresolved(SCROLLS);
  return 'moved' in clear ? unresolved(clear.moved) : clear.findings;
}

export interface KeyboardOptions {
  /** Diff each stop's focused and blurred clip. */
  readonly focus?: boolean;
  /** Hit-test each stop's center. */
  readonly occlusion?: boolean;
  /**
   * The page is a framed surface's (its registration's `framed`): a frame
   * Tab enters is one stop, and its document, focus rings included, is its
   * composition cells' to check.
   */
  readonly framed?: boolean;
  /**
   * The most presses the walk makes, all told, for the meta cases: past it
   * the walk stops with a finding of its own, so one that lost a bound
   * fails at once rather than running on.
   */
  readonly pressCeiling?: number;
  /**
   * Where the walk logs, on a page without script, each Tab's settle: every poll of the scroll
   * and the focused element's box, until the scroll held (scriptlessSettle()). The cell keeps it
   * as walk-settle.json.
   */
  readonly settleLog?: SettleRecord[];
}

/** How often the walk reads a page without script after a Tab, from here, while it may still scroll. */
export const SETTLE_POLL_MS = 50;
/** The reads in a row, that far apart, that must find the scroll unmoved. */
export const SETTLE_HELD_POLLS = 3;
/** How long the walk waits for them; a page still moving then leaves the stop unresolved. */
export const SETTLE_LIMIT_MS = 2_000;

/** One read of a page without script after a Tab: when, the scroll, and the focused element's box. */
export interface SettlePoll {
  /** Milliseconds since the Tab. */
  readonly at: number;
  /** The page's scroll, then each scrolling ancestor's of the focused element, innermost first: [left, top] each. */
  readonly scroll: readonly (readonly [number, number])[];
  /** The focused element's box, for the log: where the scroll has it. */
  readonly x: number;
  readonly y: number;
}

/** One Tab's settle on a page without script, as the walk logs it. */
export interface SettleRecord {
  readonly press: number;
  readonly settled: boolean;
  readonly polls: readonly SettlePoll[];
}

/**
 * Waits, on a page without script, up to `limit` ms after a Tab, until the scroll has read the
 * same `held` times running, `poll` ms apart: the page's, and that of every ancestor of the
 * focused element that scrolls, since a smooth scroll-into-view glides a scroller of the page's
 * own as well as the page, in the compositor, for a few hundred ms after focus, with no script to
 * wait on. So the walk reads the stop where the scroll comes to rest, never mid-glide (row 48).
 * Only the scroll counts: a control the page animates in place is read as before. The page runs
 * no frame or timer callback, so every read is a synchronous evaluate from here, as the walk's
 * other reads of such a page are, and the waiting is here too, as frames() does. Settled once it
 * holds; not, with every poll, if it still moves at the limit.
 */
export async function scriptlessSettle(
  page: Page,
  { poll = SETTLE_POLL_MS, held = SETTLE_HELD_POLLS, limit = SETTLE_LIMIT_MS } = {},
): Promise<{ readonly settled: boolean; readonly polls: readonly SettlePoll[] }> {
  const start = Date.now();
  const polls: SettlePoll[] = [];
  let same = 0;
  for (;;) {
    const read = await page.evaluate(() => {
      const focused = document.activeElement;
      const scroll: [number, number][] = [];
      for (let at = focused?.parentElement ?? null; at; at = at.parentElement) {
        if (at.scrollWidth > at.clientWidth || at.scrollHeight > at.clientHeight)
          scroll.push([at.scrollLeft, at.scrollTop]);
      }
      const box =
        focused && focused !== document.body ? focused.getBoundingClientRect() : { x: 0, y: 0 };
      return { scroll: [[scrollX, scrollY] as [number, number], ...scroll], x: box.x, y: box.y };
    });
    const last = polls.at(-1);
    polls.push({ at: Date.now() - start, ...read });
    same = last && JSON.stringify(last.scroll) === JSON.stringify(read.scroll) ? same + 1 : 0;
    if (same >= held - 1) return { settled: true, polls };
    if (Date.now() - start >= limit) return { settled: false, polls };
    await page.waitForTimeout(poll);
  }
}

/** How long the focused box and the scroll chain must hold still before a stop that reads out of view is judged. */
export const REST_HOLD_MS = 600;
/** The longest that wait takes: a stop still moving then is judged on its latest read. */
export const REST_LIMIT_MS = 2_000;

/**
 * Waits, after a Tab whose stop reads hidden or out of view, until the focused element's box and
 * the scroll of the page, of it and of every ancestor of it that scrolls have read the same for `hold`
 * ms, polled every `poll` ms from here, up to `limit`. A smooth scroll-into-view, or a glide a
 * page drives itself, can stall on a loaded runner for longer than the walk's settle window and
 * go on to show the control. Polled from here, as scriptlessSettle() is, so it holds on a page
 * without script too, and a glide done by a transform counts, as the box moves. Says whether it
 * held within the limit.
 */
export async function restingFocus(
  page: Page,
  { poll = SETTLE_POLL_MS, hold = REST_HOLD_MS, limit = REST_LIMIT_MS, box = true } = {},
): Promise<boolean> {
  const start = Date.now();
  let last: string | null = null;
  let since = start;
  for (;;) {
    const read = await page.evaluate((withBox) => {
      const focused = document.activeElement;
      const scroll: number[] = [scrollX, scrollY];
      for (let at = focused; at; at = at.parentElement) {
        if (at.scrollWidth > at.clientWidth || at.scrollHeight > at.clientHeight)
          scroll.push(at.scrollLeft, at.scrollTop);
      }
      const box =
        withBox && focused && focused !== document.body ? focused.getBoundingClientRect() : null;
      return JSON.stringify([scroll, box ? [box.x, box.y, box.width, box.height] : null]);
    }, box);
    const now = Date.now();
    if (read !== last) {
      last = read;
      since = now;
    } else if (now - since >= hold) return true;
    if (now - start >= limit) return false;
    await page.waitForTimeout(poll);
  }
}

/** A pixel channel that moves more than this when the layers go is the layers' doing. */
const COVER_CHANNEL = 32;
/** The share of the control's pixels that must move for its layers to cover it. */
const COVER_SHARE = 0.05;

/**
 * Whether the layers over the focused control really hide it: one is
 * near-opaque, or taking them all away moves a real share of the control's
 * pixels. A faint full-page grain or tint is over every control and hides
 * none.
 */
async function layersCover(page: Page, active: Active): Promise<boolean> {
  if (active.opaque) return true;
  const viewport = page.viewportSize()!;
  const x = Math.max(0, Math.floor(active.box.x));
  const y = Math.max(0, Math.floor(active.box.y));
  const width = Math.min(viewport.width, Math.ceil(active.box.x + active.box.width)) - x;
  const height = Math.min(viewport.height, Math.ceil(active.box.y + active.box.height)) - y;
  if (width < 1 || height < 1) return true;
  const shot = async () =>
    decodePng(
      await page.screenshot({
        clip: { x, y, width, height },
        animations: 'disabled',
        caret: 'hide',
      }),
    );
  const covered = await shot();
  await page.evaluate((paths) => {
    const style = document.createElement('style');
    style.dataset.qualityLift = '';
    style.textContent = '[data-quality-lift] { opacity: 0 !important; }';
    document.head.append(style);
    for (const path of paths) document.querySelector(path)?.setAttribute('data-quality-lift', '');
  }, active.layers);
  const bare = await shot();
  await page.evaluate(() => {
    document.querySelector('style[data-quality-lift]')?.remove();
    for (const el of document.querySelectorAll('[data-quality-lift]'))
      el.removeAttribute('data-quality-lift');
  });
  let moved = 0;
  const pixels = covered.width * covered.height;
  for (let i = 0; i < pixels; i++) {
    const a = pixel(covered, i);
    const b = pixel(bare, i);
    if (a.some((value, channel) => Math.abs(value - b[channel]!) > COVER_CHANNEL)) moved += 1;
  }
  return moved >= pixels * COVER_SHARE;
}

/** The keyboard walk, with the focus and occlusion checks at each stop as asked. */
export async function keyboardFindings(
  page: Page,
  options: KeyboardOptions = {},
): Promise<Finding[]> {
  const findings: Finding[] = [];
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
    // The sequential focus navigation starting point outlasts a blur and a scroll: Chromium keeps
    // it where focus last was, so a check that focused a control deep in the page would start the
    // walk past it. Focusing an element at the body's top sets it there; it stays where the
    // element was once the element is gone, so the first Tab is the page's first stop.
    const start = document.createElement('span');
    start.tabIndex = -1;
    document.body.prepend(start);
    start.focus({ preventScroll: true });
    start.blur();
    start.remove();
  });
  // The controls Tab owes, as the page shows them where the walk starts, once it has painted there:
  // a bar that shows only the current section's link marks it a frame after a scroll, and listed
  // before that, the link it showed where the page was is owed and gone by the first Tab.
  await frames(page, 50);
  const tabbables = await inPage<string[]>(page, { kind: 'tabbables' });
  // Occluders count even with pointer-events: none: the probe walks the
  // paint stack, which forced pointer events put them in.
  if (options.occlusion) {
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.dataset.qualityPointer = '';
      style.textContent = '*, *::before, *::after { pointer-events: auto !important; }';
      document.head.append(style);
    });
  }
  // A page without script scrolls focus into view with no script to wait on (scriptlessSettle()).
  const scriptless = await page.evaluate(() => matchMedia('(scripting: none)').matches);
  const stops: Active[] = [];
  let ended = false;
  // Presses inside a frame on a framed page, which don't count against the page's own.
  let inFrame = 0;
  for (let press = 0; press < tabbables.length * 2 + 10 + inFrame; press++) {
    if (options.pressCeiling !== undefined && press >= options.pressCeiling) {
      findings.push({
        gate: 'keyboard',
        rule: 'ceiling',
        path: stops.at(-1)?.path,
        expected: `the walk ends within ${options.pressCeiling} presses`,
        actual: `the walk was still going after ${options.pressCeiling} presses`,
      });
      ended = true;
      break;
    }
    await page.keyboard.press('Tab');
    // On a page without script, where focus comes to rest: a smooth scroll-into-view glides on.
    const settle = scriptless ? await scriptlessSettle(page) : null;
    if (settle) options.settleLog?.push({ press, ...settle });
    // Frames for what focus scrolls to, and for what that scroll shows, such as a footer.
    if (options.occlusion) await frames(page, 50);
    let active = await inPage<Active>(page, { kind: 'active' });
    // Past the last control, focus leaves for the document before it wraps.
    if (active.none) {
      ended = true;
      break;
    }
    // Still inside the frame Tab entered just before: its own stops, which this page
    // can't see, are one. Only the stop straight after counts, so a page that loops
    // back to the frame from a control past it is still a trap below.
    if (options.framed && active.tag === 'iframe' && stops.at(-1)?.path === active.path) {
      inFrame += 1;
      if (inFrame > FRAME_PRESSES) {
        findings.push({
          gate: 'keyboard',
          rule: 'trap',
          path: active.path,
          expected: 'Tab moves on through the frame and out of it',
          actual: `focus never left the frame after ${FRAME_PRESSES} presses inside it`,
        });
        ended = true;
        break;
      }
      continue;
    }
    if (stops.some((stop) => stop.path === active.path)) {
      findings.push({
        gate: 'keyboard',
        rule: 'trap',
        path: active.path,
        expected: 'Tab moves on until focus leaves the page',
        actual: `focus came back to it after ${stops.length} stops, short of the end`,
      });
      ended = true;
      break;
    }
    stops.push(active);
    if (settle && !settle.settled) {
      findings.push({
        gate: 'keyboard',
        rule: 'hidden-focusable',
        path: active.path,
        expected: 'shown in the viewport while it has focus, once the page comes to rest',
        actual: `unresolved: the page still scrolls ${SETTLE_LIMIT_MS} ms after Tab, so where it rests is unknown`,
      });
      continue;
    }
    // One that reads hidden or out of view is judged once the page holds still (restingFocus()),
    // on that read, if focus is still on it: a glide a loaded runner stalls goes on to show it.
    if (!active.shown || !active.inView) {
      await restingFocus(page);
      const again = await inPage<Active>(page, { kind: 'active' });
      if (!again.none && again.path === active.path) active = again;
    }
    if (!active.shown || !active.inView) {
      findings.push({
        gate: 'keyboard',
        rule: 'hidden-focusable',
        path: active.path,
        expected: 'shown in the viewport while it has focus',
        actual: active.shown
          ? 'it has focus outside the viewport'
          : 'it has focus while hidden, transparent, or a pixel or less',
      });
      continue;
    }
    if (options.occlusion && !active.hitsItself && (await layersCover(page, active))) {
      // Judged again once the page holds still, as one out of view is: what covers it may be on its
      // way off it, and the two shots layersCover() compares differ by what moves between them too.
      // Only that second read can clear it, and only when the page did hold still and focus is
      // still on it: a read of a page still moving, or of the box of a stop focus has left, says
      // nothing of what covered this one, so the first read stands, as it did before the second
      // read was added (item (b) after 1.0.2).
      const rested = await restingFocus(page);
      const again = await inPage<Active>(page, { kind: 'active' });
      const same = !again.none && again.path === active.path;
      if (rested && same) active = again;
      if (!(rested && same) || (!active.hitsItself && (await layersCover(page, active)))) {
        findings.push({
          gate: 'occlusion',
          rule: 'obscured',
          path: active.path,
          expected: 'the point at its center hits it',
          actual: `${active.hit || 'nothing'} is there${
            rested && same
              ? ''
              : same
                ? ` as it takes focus, and the page didn't hold still within ${REST_LIMIT_MS} ms for it to be read again`
                : ', as it takes focus, and focus left it before it could be read again'
          }`,
        });
      }
    }
    // On a framed page, a frame's ring is its own document's, inside it, which a clip of
    // the frame here can't tell from the frame's content: its composition cells check
    // it. The frame's own box was checked above, as every stop's is, for being shown
    // in the viewport while focus is in it.
    if (options.focus && !(options.framed && active.tag === 'iframe')) {
      findings.push(...(await focusFindings(page, active)));
    }
  }
  await page.evaluate(() => document.querySelector('style[data-quality-pointer]')?.remove());
  if (!ended) {
    findings.push({
      gate: 'keyboard',
      rule: 'trap',
      path: stops.at(-1)?.path,
      expected: 'Tab moves on until focus leaves the page',
      actual: `focus never left after ${stops.length} stops`,
    });
  }
  const reached = new Set(stops.map((stop) => stop.path));
  for (const path of ended ? tabbables.filter((each) => !reached.has(each)) : []) {
    findings.push({
      gate: 'keyboard',
      rule: 'reachable',
      path,
      expected: 'Tab reaches it',
      actual: 'Tab never reached it',
    });
  }
  return findings;
}

interface Containment {
  readonly open: boolean;
  readonly inside: boolean;
  readonly none: boolean;
  readonly count: number;
}

/** Controls that open something, checked in a page; more fail closed as unchecked. */
const TRIGGER_LIMIT = 20;
/** How long an overlay may take to open. */
const OPEN_WAIT_MS = 1_000;

/** The overlay check on each control that opens one, and on the route's registered dialogs and disclosures. */
export async function overlayFindings(
  page: Page,
  interactions: readonly Interaction[],
): Promise<Finding[]> {
  const findings: Finding[] = [];
  const triggers = await inPage<{ path: string; name: string }[]>(page, { kind: 'triggers' });
  for (const interaction of interactions.filter(
    (each) => each.kind === 'dialog' || each.kind === 'disclosure',
  )) {
    const found = await inPage<{
      path: string;
      tag: string;
      expanded: string | null;
      pressed: string | null;
    } | null>(page, { kind: 'named', name: interaction.name });
    if (!found) {
      findings.push({
        gate: 'keyboard',
        rule: 'reachable',
        expected: `the registered ${interaction.kind} ${interaction.name}`,
        actual: 'no control on the page has that name',
      });
    } else if (
      interaction.kind === 'disclosure' &&
      found.tag !== 'summary' &&
      found.expanded === null &&
      found.pressed === null
    ) {
      findings.push({
        gate: 'keyboard',
        rule: 'state',
        path: found.path,
        expected: 'aria-expanded or aria-pressed says whether it shows',
        actual: 'neither is set',
      });
    } else if (!triggers.some((each) => each.path === found.path)) {
      triggers.push({ path: found.path, name: interaction.name });
    }
  }
  if (triggers.length > TRIGGER_LIMIT) {
    findings.push({
      gate: 'runner',
      rule: 'coverage',
      expected: `at most ${TRIGGER_LIMIT} controls that open something, each checked`,
      actual: `${triggers.length} on the page, so ${triggers.length - TRIGGER_LIMIT} went unchecked`,
    });
  }
  for (const trigger of triggers.slice(0, TRIGGER_LIMIT)) {
    const before = new Set(
      (await inPage<{ path: string }[]>(page, { kind: 'overlays' })).map((each) => each.path),
    );
    // A key first, so the focus that follows counts as the keyboard's.
    await page.keyboard.press('Shift+Tab');
    await page.evaluate(
      (path) => (document.querySelector(path) as HTMLElement | null)?.focus(),
      trigger.path,
    );
    const expanded = await inPage<string | null>(page, { kind: 'expanded', path: trigger.path });
    await page.keyboard.press('Enter');
    // Up to a second for an overlay to open, or the control to say it changed.
    for (let waited = 0; waited < OPEN_WAIT_MS; waited += 100) {
      await frames(page, 100);
      const shownNow = await inPage<{ path: string }[]>(page, { kind: 'overlays' });
      if (shownNow.some((each) => !before.has(each.path))) break;
      if (
        (await inPage<string | null>(page, { kind: 'expanded', path: trigger.path })) !== expanded
      )
        break;
    }
    // Two frames more, for what follows it: focus going in, or a dialog its control spoke ahead of.
    await frames(page);
    const opened = (
      await inPage<{ path: string; modal: boolean }[]>(page, { kind: 'overlays' })
    ).filter((each) => !before.has(each.path));
    const at = { gate: 'keyboard', path: trigger.path };
    if (opened.length === 0) {
      // A disclosure or a toggle: put it back.
      if (
        (await inPage<string | null>(page, { kind: 'expanded', path: trigger.path })) !== expanded
      )
        await page.keyboard.press('Enter');
      continue;
    }
    const overlay = opened[0]!;
    if (
      expanded !== null &&
      (await inPage(page, { kind: 'expanded', path: trigger.path })) !== 'true'
    ) {
      findings.push({
        ...at,
        rule: 'state',
        expected: 'aria-expanded is true while it shows',
        actual: `it stays ${expanded}`,
      });
    }
    let state = await inPage<Containment>(page, { kind: 'contains', container: overlay.path });
    if (!state.inside) {
      findings.push({
        ...at,
        rule: 'containment',
        expected: `focus moves into ${overlay.path} when it opens`,
        actual: 'focus stayed outside it',
      });
    } else {
      for (let press = 0; press < state.count + 2; press++) {
        await page.keyboard.press('Tab');
        state = await inPage<Containment>(page, { kind: 'contains', container: overlay.path });
        if (!state.open) break;
        // Out to the browser is no trap; onto the page behind an open overlay is a leak.
        if (!state.inside && !state.none) {
          findings.push({
            ...at,
            rule: 'containment',
            expected: `Tab keeps focus in ${overlay.path} while it's open`,
            actual: 'Tab took focus to the page behind it',
          });
          break;
        }
      }
    }
    if (state.open) {
      if (!state.inside)
        await page.evaluate(
          (path) => (document.querySelector(path) as HTMLElement | null)?.focus(),
          overlay.path,
        );
      await page.keyboard.press('Escape');
      await frames(page, 100);
      if ((await inPage<Containment>(page, { kind: 'contains', container: overlay.path })).open) {
        findings.push({
          ...at,
          rule: 'escape',
          expected: 'Escape closes it',
          actual: `${overlay.path} stays open`,
        });
        return findings;
      }
    }
    const active = await inPage<Active>(page, { kind: 'active' });
    if (active.path !== trigger.path) {
      findings.push({
        ...at,
        rule: 'focus-return',
        expected: 'focus goes back to the control that opened it',
        actual: active.none ? 'focus went to the page itself' : `focus went to ${active.path}`,
      });
    }
    if (
      expanded !== null &&
      (await inPage(page, { kind: 'expanded', path: trigger.path })) !== expanded
    ) {
      findings.push({
        ...at,
        rule: 'state',
        expected: `aria-expanded goes back to ${expanded} once it closes`,
        actual: 'it stays true',
      });
    }
  }
  return findings;
}

/** What hover reveals here stays out of view without it, and only transitions are stilled. */
const STILL = '*, *::before, *::after { transition: none !important; }';
/** :hover subjects checked in a page; more fail closed as unchecked. */
const HOVER_LIMIT = 40;
/** A popover such as #19's tooltip opens after 300 ms on hover. */
const HOVER_WAIT_MS = 350;

/** The hover check: parity for each :hover rule's subject, then title-only. */
export async function hoverFindings(page: Page, limit = HOVER_LIMIT): Promise<Finding[]> {
  const findings: Finding[] = [];
  const { paths: targets, total } = await inPage<{ paths: string[]; total: number }>(page, {
    kind: 'hover-targets',
    limit,
  });
  if (total > limit) {
    findings.push({
      gate: 'runner',
      rule: 'coverage',
      expected: `at most ${limit} elements to hover, each checked: every match of a :hover rule that reveals something, then one per rule that styles only its subject`,
      actual: `${total} on the page, so ${total - limit} went unchecked`,
    });
  }
  await page.evaluate((css) => {
    const style = document.createElement('style');
    style.dataset.qualityStill = '';
    style.textContent = css;
    document.head.append(style);
  }, STILL);
  const shownNow = async () => new Set(await inPage<string[]>(page, { kind: 'shown' }));
  // What shows with the pointer at rest. A hover that revealed nothing
  // leaves it as it was, so it's read again only after one that did.
  let resting: Set<string> | null = null;
  for (const target of targets) {
    if (!resting) {
      await page.mouse.move(0, 0);
      await frames(page, HOVER_WAIT_MS);
      resting = await shownNow();
    }
    const at: Set<string> = resting;
    const box = await inPage<Box | null>(page, { kind: 'box', path: target });
    if (!box || box.width < 1 || box.height < 1) continue;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await frames(page, HOVER_WAIT_MS);
    const revealed = [...(await shownNow())].filter((path) => !at.has(path));
    await page.mouse.move(0, 0);
    if (revealed.length === 0) continue;
    resting = null;
    await frames(page, HOVER_WAIT_MS);
    await page.keyboard.press('Shift+Tab');
    const how = await page.evaluate(
      ({ path, x, y }) => {
        const el = document.querySelector(path) as HTMLElement | null;
        const focusable =
          'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
        // The stop the pointer was on, when it's the subject or inside it: a nav of links that each
        // reveal their own, hovered at its centre, is held to that link's focus, not its first's.
        const under = document.elementFromPoint(x, y)?.closest<HTMLElement>(focusable);
        const to =
          under && el && (el === under || el.contains(under))
            ? under
            : el?.matches(focusable)
              ? el
              : (el?.querySelector<HTMLElement>(focusable) ?? el?.closest<HTMLElement>(focusable));
        if (to) {
          to.focus();
          return 'focus';
        }
        el?.click();
        return 'a tap';
      },
      { path: target, x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    await frames(page, HOVER_WAIT_MS);
    const after = await shownNow();
    const missing = revealed.filter((path) => !after.has(path));
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    if (missing.length > 0) {
      findings.push({
        gate: 'hover',
        rule: 'parity',
        path: target,
        expected: `${how} shows what hover shows`,
        actual: `hover shows ${missing.length} element(s) ${how} doesn't, the first ${missing[0]}`,
      });
    }
  }
  await page.evaluate(() => document.querySelector('style[data-quality-still]')?.remove());
  for (const { path, title } of await inPage<{ path: string; title: string }[]>(page, {
    kind: 'title-only',
  })) {
    findings.push({
      gate: 'hover',
      rule: 'title-only',
      path,
      expected: 'what its title says is in its name or text too',
      actual: `only its title says ${JSON.stringify(title)}`,
    });
  }
  return findings;
}
