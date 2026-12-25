// Text over a layer axe doesn't look at. axe judges a text's contrast from the
// elements it finds at the text's own spot, and it finds them in grids of its
// own, not by the browser's hit test. Since 4.14.1 every fixed element is in
// one grid and the page in another, and an absolute box is in the grid of
// whatever holds it, not of the scroller it's written in. A text sees its own
// grid, and of the grids outside it only what lies at the middle of the box
// between them. So text over a fixed glow passes at the ratio it has on the
// page's own background, and text only a fixed light layer makes readable is
// a violation. 4.14.0 had both down as incomplete, which the sampler measures
// (contrast.ts).
//
// unseenLayers() asks the browser instead, for each text axe passed or failed:
// is there a painted layer at the text's lines, down to the first solid one
// under it, that axe's grids keep from it? Those texts go to the incomplete
// results, where axe leaves a text it can't judge, and the sampler reads them
// off the page. Every other result stays axe's.

import type { Page } from '@playwright/test';
import { type AxeResults, nodeSelector } from '../records';
import { CONTRAST_RULE, ENHANCED_CONTRAST_RULE } from './contrast';

/** For each of `selectors`, whether a painted layer axe doesn't look at is at its text. Runs in the browser. */
export function unseenLayersScript(selectors: readonly (string | null)[]): boolean[] {
  /** axe's grid of an element: the scroller holding it, `fixed` for any fixed box, or null for the page. */
  type Grid = Element | 'fixed' | null;
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (el: Element) => {
    const known = styles.get(el);
    if (known) return known;
    const style = getComputedStyle(el);
    styles.set(el, style);
    return style;
  };
  const scrolls = (el: Element) => {
    const x = el.scrollWidth > el.clientWidth;
    const y = el.scrollHeight > el.clientHeight;
    const auto = (value: string) => value === 'auto' || value === 'scroll';
    return (x && auto(styleOf(el).overflowX)) || (y && auto(styleOf(el).overflowY));
  };
  /** Whether `el` holds an absolute box inside it, by axe's own list of what does. */
  const holds = (el: Element) => {
    const s = styleOf(el);
    const will = s.willChange.split(',').map((each) => each.trim());
    const makes = ['transform', 'translate', 'rotate', 'scale', 'perspective', 'filter'];
    return (
      s.position !== 'static' ||
      makes.some((name) => s.getPropertyValue(name) !== 'none') ||
      !['', 'none'].includes(s.getPropertyValue('backdrop-filter')) ||
      s.transformStyle === 'preserve-3d' ||
      /\b(?:layout|paint|strict|content)\b/.test(s.contain) ||
      !['', 'visible'].includes(s.getPropertyValue('content-visibility')) ||
      will.some((each) =>
        [...makes, 'position', 'backdrop-filter', 'transform-style', 'contain'].includes(each),
      )
    );
  };
  const grids = new Map<Element, Grid>();
  const gridOf = (el: Element): Grid => {
    const known = grids.get(el);
    if (known !== undefined) return known;
    let grid: Grid = null;
    if (styleOf(el).position === 'fixed') grid = 'fixed';
    else {
      let anchor = el.parentElement;
      if (styleOf(el).position === 'absolute')
        while (anchor?.parentElement && !holds(anchor)) anchor = anchor.parentElement;
      if (anchor) grid = scrolls(anchor) ? anchor : gridOf(anchor);
    }
    grids.set(el, grid);
    return grid;
  };
  /** Whether axe looks at `layer` for a text in `grid`. */
  const looksAt = (grid: Grid, layer: Element) => {
    const its = gridOf(layer);
    const r = layer.getBoundingClientRect();
    for (let at = grid; ;) {
      if (its === at) return true;
      if (at === null) return false;
      // Out of this grid, at the middle of the box it's in: the scroller, or the document for the fixed one.
      const box = at === 'fixed' ? document.documentElement : at;
      const b = box.getBoundingClientRect();
      const [x, y] = [b.left + b.width / 2, b.top + b.height / 2];
      at = gridOf(box);
      if (its === at) return r.left <= x && x <= r.right && r.top <= y && y <= r.bottom;
    }
  };
  const alpha = (color: string) =>
    color === 'transparent'
      ? 0
      : Number(
          /^rgba\(.*,\s*([\d.]+)\)$/.exec(color)?.[1] ?? /\/\s*([\d.]+)\)$/.exec(color)?.[1] ?? 1,
        );
  const paints = (el: Element) => {
    const s = styleOf(el);
    return (
      s.visibility === 'visible' &&
      Number(s.opacity) > 0 &&
      (alpha(s.backgroundColor) > 0 ||
        s.backgroundImage !== 'none' ||
        el.matches('img, svg, video, canvas, iframe'))
    );
  };
  /** A layer nothing under it shows through. */
  const solid = (el: Element) => {
    if (alpha(styleOf(el).backgroundColor) < 1) return false;
    for (let up: Element | null = el; up; up = up.parentElement)
      if (Number(styleOf(up).opacity) < 1) return false;
    return true;
  };
  /** Whether a layer spans the whole viewport, as a tint or grain does. */
  const spans = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.left <= 1 && r.top <= 1 && r.right >= innerWidth - 1 && r.bottom >= innerHeight - 1;
  };
  /** Whether `layer` is fixed or sticky, or in a box that is, which `el` isn't in: a header, a dock, or a button hanging off one. */
  const stuck = (layer: Element, el: Element) => {
    for (let up: Element | null = layer; up && !up.contains(el); up = up.parentElement)
      if (['fixed', 'sticky'].includes(styleOf(up).position)) return true;
    return false;
  };
  /** Whether a clip-path or clip leaves only a shape of `el`, which its lines don't say. */
  const shaped = (el: Element) => {
    for (let up: Element | null = el; up; up = up.parentElement) {
      const s = styleOf(up);
      if (s.clipPath !== 'none' || !['', 'auto'].includes(s.clip)) return true;
    }
    return false;
  };
  const style = document.createElement('style');
  style.textContent = '*, *::before, *::after { pointer-events: auto !important; }';
  document.head.append(style);
  try {
    let painted: { el: Element; r: DOMRect }[] | null = null;
    /** The layers at a point, from the top: the browser's, or off the viewport, which it can't be asked about, every painted box there. */
    const stackAt = (x: number, y: number): Element[] => {
      if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight)
        return document.elementsFromPoint(x, y);
      painted ??= [...document.body.querySelectorAll('*')]
        .filter(paints)
        .map((el) => ({ el, r: el.getBoundingClientRect() }));
      return painted
        .filter(({ r }) => r.left <= x && x <= r.right && r.top <= y && y <= r.bottom)
        .map(({ el }) => el);
    };
    const linesOf = (el: Element) => {
      const lines: DOMRect[] = [];
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        lines.push(...range.getClientRects());
      }
      return (lines.length > 0 ? lines : [...el.getClientRects()]).filter(
        (r) => r.width >= 1 && r.height >= 1,
      );
    };
    return selectors.map((selector) => {
      const el = selector === null ? null : document.querySelector(selector);
      // Nothing of a closed panel paints, though its boxes stay: axe passes it as hidden.
      if (!el?.checkVisibility()) return false;
      const grid = gridOf(el);
      for (const r of linesOf(el)) {
        for (const fx of [0.05, 0.3, 0.5, 0.7, 0.95]) {
          for (const fy of [0.05, 0.5, 0.95]) {
            const [x, y] = [r.left + r.width * fx, r.top + r.height * fy];
            const inView = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
            const stack = stackAt(x, y);
            if (!inView) {
              if (
                !shaped(el) &&
                stack.some((layer) => !el.contains(layer) && !looksAt(grid, layer))
              )
                return true;
              continue;
            }
            // Where the text itself isn't in the stack, it's clipped, and nothing of it paints.
            const own = stack.findIndex((layer) => el.contains(layer));
            if (own === -1) continue;
            // Over it, a stuck box that leaves some of the viewport clear is a cover, not what it's on
            // (covers.ts): axe looked at that.
            const over = stack
              .slice(0, own)
              .some(
                (layer) =>
                  paints(layer) && !looksAt(grid, layer) && (!stuck(layer, el) || spans(layer)),
              );
            if (over) return true;
            for (const layer of stack.slice(own)) {
              if (!el.contains(layer) && paints(layer) && !looksAt(grid, layer)) return true;
              if ((layer === el || !el.contains(layer)) && solid(layer)) break;
            }
          }
        }
      }
      return false;
    });
  } finally {
    style.remove();
  }
}

/**
 * `results` with each text axe passed or failed on contrast over a layer it
 * doesn't look at among the incomplete ones instead, for the sampler to
 * measure. A text inside a frame stays as it is: its own document's cells
 * read it.
 */
export async function unseenLayers(page: Page, results: AxeResults): Promise<AxeResults> {
  const isContrast = (rule: { readonly id: string }) =>
    rule.id === CONTRAST_RULE || rule.id === ENHANCED_CONTRAST_RULE;
  const judged = [...results.violations, ...results.passes].filter(isContrast);
  const nodes = [...new Set(judged.flatMap((rule) => rule.nodes))];
  if (nodes.length === 0) return results;
  // tsx names a script's inner functions with a helper the page doesn't have.
  await page.evaluate('globalThis.__name ??= (f) => f');
  const unseen = await page.evaluate(unseenLayersScript, nodes.map(nodeSelector));
  const moved = new Set(nodes.filter((_, index) => unseen[index]));
  if (moved.size === 0) return results;
  const kept = (rules: AxeResults['violations']) =>
    rules
      .map((rule) =>
        isContrast(rule) ? { ...rule, nodes: rule.nodes.filter((node) => !moved.has(node)) } : rule,
      )
      .filter((rule) => !isContrast(rule) || rule.nodes.length > 0);
  const incomplete = [...results.incomplete];
  for (const rule of judged) {
    const mine = rule.nodes.filter((node) => moved.has(node));
    if (mine.length === 0) continue;
    const at = incomplete.findIndex((each) => each.id === rule.id);
    if (at === -1) incomplete.push({ ...rule, nodes: mine });
    else incomplete[at] = { ...incomplete[at]!, nodes: [...incomplete[at]!.nodes, ...mine] };
  }
  return {
    ...results,
    violations: kept(results.violations),
    passes: kept(results.passes),
    incomplete,
  };
}
