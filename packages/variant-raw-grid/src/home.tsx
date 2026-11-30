import { derivedMark, fieldMark, itemMark } from '@portfolio/kit';
import type { HomePageProps } from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { Foot } from './chrome/foot';
import { HeaderRow } from './chrome/header-row';
import { Ticker } from './chrome/ticker';
import { RawGridClient } from './enhancements/raw-grid';
import { bandFrame } from './frame';
import { homeModel } from './model';
import { Opening } from './opening/opening';
import { Lines } from './parts';
import { renderersFor } from './renderers';
import { Sheet } from './sheet';

// Raw Grid's home page: the proof ticker, the header row of cells, then the
// board: the opening (the poster with the page's one h1, the thesis, the
// pinned work), and one sheet per destination in the fixed order, every
// section a band of cells that share their rules. The foot holds the one
// index, the ink block, and the colophon. The same order in the source, on
// screen, in print, and with no JavaScript.

/**
 * A ticker fact's marks: its record's item, and its field where the line holds it (an award's title
 * with its year, derived; any other record's title); a metric's line is cut from its statement.
 */
export const tickerMarks = (input: VariantRenderInput) => (id: string) => {
  const record = input.portfolio.evidence.find((one) => one.id === id);
  if (!record) return {};
  // A metric's line is its figure and its statement's first clause: derived where that's the whole.
  const whole = record.statement?.split(/[,.;:—–]/)[0]?.trim() === record.statement?.trim();
  const field =
    record.type === 'metric'
      ? record.statement !== undefined && whole
        ? derivedMark(input, 'evidence', id, 'statement')
        : {}
      : record.type === 'award' && record.receivedAt !== undefined
        ? derivedMark(input, 'evidence', id, 'title')
        : fieldMark(input, 'evidence', id, 'title');
  return { ...field, ...itemMark(input, 'evidence', id) };
};

export function HomePage({ input }: HomePageProps) {
  const model = homeModel(input);
  const band = { renderers: renderersFor({ model }), Frame: bandFrame(input, model.uiLang) };
  return (
    <>
      <RawGridClient />
      <Ticker
        facts={model.ticker}
        uiLang={model.uiLang}
        policy={input.presentation.motionPolicy}
        marks={tickerMarks(input)}
      />
      <HeaderRow input={input} model={model} />
      {/* Focusable, so the host's skip link moves focus here, not only the view. */}
      <main id={input.ids.main} className="rg-main" tabIndex={-1}>
        <Lines />
        <Opening input={input} model={model} />
        {model.sheets.map((sheet) => (
          <Sheet key={sheet.id} sheet={sheet} input={input} model={model} band={band} />
        ))}
      </main>
      <Foot input={input} model={model} />
    </>
  );
}
