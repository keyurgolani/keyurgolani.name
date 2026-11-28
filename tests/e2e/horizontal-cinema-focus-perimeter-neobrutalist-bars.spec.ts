import { focusPerimeter } from './focus-perimeter';

// The same timeline bars under the widest ring a shipping language draws, Neobrutalist's 4px at a
// 3px offset, 7 px from the bar: each bar rings whole at 1024 and 1440, at rest, under more
// contrast and in forced colours.
const BARS =
  '#scene-5 > details:nth-child(3) > div:nth-child(2) > figure:nth-child(1) > div:nth-child(2) > ul:nth-child(3) > li:nth-child(3) > ul:nth-child(2)';

focusPerimeter('horizontal-cinema', 'neobrutalist/ocean-abyss/paste-up/dark', [
  {
    name: "timeline figure's first bar",
    selector: `${BARS} > li:nth-child(1) > a`,
    widths: [1024, 1440],
    rows: ['default', 'contrast-more', 'forced-colors'],
  },
]);
