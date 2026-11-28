import { focusPerimeter } from './focus-perimeter';

// Horizontal Cinema's timeline figure in scene 5, on v1.0.1-rc.2's tuple (shard 612/640): its bars
// stacked 4.9 px apart at 1024, under the 5 px a Letterpress ring reaches (2px at a 3px offset),
// so a focused bar's ring ran its outer edge into the next bar and read 341 of 564 points at 3:1,
// at rest, under more contrast and in forced colours. Each bar rings whole, as the focus check
// reads it, at 1024 and at 1440 (where its 5 px gap held the ring, just).
const BARS =
  '#scene-5 > details:nth-child(3) > div:nth-child(2) > figure:nth-child(1) > div:nth-child(2) > ul:nth-child(3) > li:nth-child(3) > ul:nth-child(2)';

focusPerimeter('horizontal-cinema', 'letterpress/ocean-abyss/paste-up/dark', [
  {
    name: "timeline figure's first bar",
    selector: `${BARS} > li:nth-child(1) > a`,
    widths: [1024, 1440],
    rows: ['default', 'contrast-more', 'forced-colors'],
  },
  {
    name: "timeline figure's second bar",
    selector: `${BARS} > li:nth-child(2) > a`,
    widths: [1024],
    rows: ['default', 'contrast-more', 'forced-colors'],
  },
]);
