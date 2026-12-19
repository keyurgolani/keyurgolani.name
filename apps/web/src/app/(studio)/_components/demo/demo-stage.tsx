'use client';

import { useMemo, useState } from 'react';
import type { LocalSources } from '~/lib/demo/browser-backend';
import { changeLine } from '~/lib/studio/compare';
import {
  frameDocument,
  frameKind,
  frameSource,
  HOME_PAGE,
  holdsMotion,
  type DemoSelection,
  type DemoSource,
  type FramePage,
  type SelectionRules,
} from '~/lib/demo/url-state';
import { VIEWPORTS, viewportLabel, type Viewport } from '~/lib/preview-frame';
import { inPlaceAppearance, optionNote, type AppearanceCatalog } from '~/lib/studio/appearance';
import { CompareBar, CompareFlip, CompareGrid, CompareSide, CompareWipe } from '../split/compare';
import { DemoFrame, plateMotion } from './demo-frame';
import { LocalFrameHost } from './demo-local-frame';
import type { DemoStudioState, FrameLoad } from './use-demo-studio';

// Demo Studio's stage (#9; Studio v1.1 Phase 2): the frame with the selection (the sample, the
// read-only reference, or the visitor's own documents in /preview/local), behind its gate, or
// Compare's frames, A pinned and B the visitor's. The split shows it today, the dock next.

/** The stage: Compare's frames while comparing, else the one frame. */
export function DemoStage({ demo }: { demo: DemoStudioState }) {
  const {
    catalog,
    selection,
    rules,
    local,
    viewportId,
    reduced,
    load,
    showing,
    page,
    reference,
    ready,
    compare,
    compareMode,
    narrow,
    nameOf,
    setScale,
  } = demo;
  const frameOf = (
    shown: DemoSelection | null,
    fit: 'width' | 'contain' | 'fill',
    side?: 'A' | 'B',
  ) =>
    ready && shown ? (
      <ContentFrame
        catalog={catalog}
        selection={shown}
        rules={rules}
        local={local}
        viewportId={viewportId}
        reduced={reduced}
        load={load}
        source={showing}
        fit={fit}
        page={page}
        {...(side ? { side } : {})}
        {...(side === 'A' ? {} : { onScale: setScale })}
        {...(reference ? { referenceName: reference.name } : {})}
      />
    ) : null;
  // A Grid of 4 plate's live frame (round 5, P0-2b): its selection on the same load path as a
  // pick, filling the plate's width from the top as Side by side does (S1), static unless it
  // holds the grid's one heavy slot.
  const plateFrame = (shown: DemoSelection, heavy: boolean, plate: string) =>
    ready ? (
      <ContentFrame
        catalog={catalog}
        selection={shown}
        plate={plate}
        rules={rules}
        local={local}
        viewportId={viewportId}
        reduced={reduced}
        liveMotion={heavy}
        load={load}
        source={showing}
        // The whole viewport, 1440 by 900 at the desktop width, scaled into a plate its shape (DEM-3).
        fit="contain"
        page={page}
        {...(reference ? { referenceName: reference.name } : {})}
      />
    ) : null;
  const compareStage =
    compare && selection && compareMode ? (
      <div className="studio-compare__room">
        <CompareBar
          catalog={catalog}
          a={compare.a}
          b={selection}
          mode={compareMode}
          onMode={demo.setCompareMode}
          readable={viewportId === 'tablet'}
          onReadable={demo.toggleReadable}
          onSwap={demo.swapCompare}
          onStop={demo.stopCompare}
          compact={narrow}
          vary={compare.vary}
        />
        {narrow ? (
          <CompareFlip
            side={compare.side}
            onSide={demo.setCompareSide}
            frameA={frameOf(compare.a, 'fill', 'A')}
            frameB={frameOf(selection, 'fill', 'B')}
          />
        ) : compareMode === 'grid' ? (
          <CompareGrid
            catalog={catalog}
            a={compare.a}
            b={selection}
            vary={compare.vary}
            onVary={demo.setCompareVary}
            onUse={(next) =>
              demo.useForB(
                next,
                changeLine(catalog, selection, next) ?? nameOf(compare.vary, next[compare.vary]),
              )
            }
            onPin={(next) => demo.pinAsA(next, nameOf(compare.vary, next[compare.vary]))}
            live={plateFrame}
          />
        ) : compareMode === 'wipe' ? (
          <CompareWipe
            frameA={frameOf(compare.a, 'contain', 'A')}
            frameB={frameOf(selection, 'contain', 'B')}
            at={compare.wipe}
            onAt={demo.setCompareWipe}
          />
        ) : (
          // Each pane's device is as tall as the pane at its scale, so both frames fill the stage.
          <CompareSide
            frameA={frameOf(compare.a, 'fill', 'A')}
            frameB={frameOf(selection, 'fill', 'B')}
            onBackToA={demo.backToA}
          />
        )}
      </div>
    ) : null;
  return compareStage ?? frameOf(selection, narrow ? 'fill' : 'contain');
}

/** The frame of what shows: the sample, or the read-only reference, by its name. */
interface FrameSource {
  readonly source: DemoSource;
  readonly referenceName?: string;
}

/**
 * The frame: the read-only reference while the visitor asked for it, else the
 * visitor's own documents in /preview/local while this tab holds them, else
 * the sample.
 */
function ContentFrame({
  catalog,
  selection,
  rules,
  local,
  viewportId,
  reduced,
  load,
  source,
  referenceName,
  fit = 'width',
  onScale,
  page = HOME_PAGE,
  side,
  plate,
  liveMotion,
}: {
  catalog: AppearanceCatalog;
  selection: DemoSelection;
  rules: SelectionRules;
  local: LocalSources | null;
  viewportId: Viewport['id'];
  reduced: boolean;
  load: FrameLoad;
  /** How the frame fits its room: its width alone, contained in the workspace's stage, or across it at a phone's width. */
  fit?: 'width' | 'contain' | 'fill';
  onScale?: (scale: number) => void;
  /** The page it shows: Home, its Work section, or a case study. */
  page?: FramePage;
  /** Compare's side, which its name starts with, so two frames never share one. */
  side?: 'A' | 'B';
  /** A Grid of 4 plate's name, its pick on the varied axis, which its name starts with likewise. */
  plate?: string;
  /**
   * A Grid of 4 plate's motion, which moves with the heavy slot: whether it holds the slot. Its
   * document loads held, as a plate at rest is, and takes full motion in place over its channel
   * while it holds the slot, unless `reduced` or the reader's own setting reduces it; so taking
   * and giving up the slot loads no document (kgn-e/compare-perf). Absent, `reduced` alone.
   */
  liveMotion?: boolean;
} & FrameSource) {
  const viewport = VIEWPORTS.find(({ id }) => id === viewportId) ?? VIEWPORTS[0]!;
  const name = optionNote(catalog, 'variant', selection.variant).option?.name ?? selection.variant;
  // The sample and the reference take a scheme, type, language, or display mode over their
  // channel, in the same document, at once (DEM-2), and load again for any other change, once a
  // run of picks settles. The local frame takes every change over its channel.
  // A frame that does load again for a scheme, type, or language, having no channel open, loads
  // held still, so it never replays its opening (DEM-2's stopgap); a composition's change plays
  // it again. Derived as it renders, so a pick loads one source, not one and then another.
  const [shownAs, setShownAs] = useState<{ selection: DemoSelection; held: boolean }>({
    selection,
    held: false,
  });
  let held = shownAs.held;
  if (shownAs.selection !== selection) {
    held = holdsMotion(shownAs.selection, selection, shownAs.held);
    setShownAs({ selection, held });
  }
  // A plate's document is the held one whether or not it holds the heavy slot: the slot's motion
  // goes over the channel.
  const plateHeld = liveMotion !== undefined;
  const src = frameSource(selection, rules, {
    reduceMotion: reduced || plateHeld,
    holdMotion: held,
    source,
    page,
  });
  const documentKey = frameDocument(selection, {
    reduceMotion: reduced || plateHeld,
    source,
    page,
  });
  const motion = liveMotion === undefined ? null : plateMotion(liveMotion, reduced);
  const appearance = useMemo(() => inPlaceAppearance(catalog, selection), [catalog, selection]);
  const lead = side ? `${side}, ` : plate ? `${plate}, ` : '';
  const what = `${side ? `${side}, ${side === 'A' ? 'pinned' : 'editing'}: ` : plate ? `${plate}: ` : ''}${
    source === 'reference' && referenceName
      ? `${referenceName}'s published portfolio, read-only`
      : 'Demo sample'
  }`;
  if (local && frameKind(source, local !== null) === 'local') {
    return (
      <LocalFrameHost
        // A new frame for a change of motion, as /sample's query reloads its own: a plate's local
        // frame still loads again as it takes and gives up the heavy slot.
        key={reduced || (plateHeld && !liveMotion) ? 'reduced' : 'full'}
        sources={local}
        selection={selection}
        title={`${lead}Your documents, ${name}, ${viewportLabel(viewport)}`}
        viewport={viewport}
        reduced={reduced || (plateHeld && !liveMotion)}
        fit={fit}
        {...(onScale ? { onScale } : {})}
      />
    );
  }
  return (
    <DemoFrame
      src={src}
      document={documentKey}
      appearance={appearance}
      motion={motion}
      title={`${what}, ${name}, ${viewportLabel(viewport)}`}
      viewport={viewport}
      gate={load.gate}
      requested={load.requested}
      onRequest={load.onRequest}
      onAnnounce={load.onAnnounce}
      fit={fit}
      {...(onScale ? { onScale } : {})}
      // The stage's own frame keeps its document on screen until the next has painted, in two
      // frames at most (MAX_LIVE). Compare's two and the Grid's four each load in their one.
      twin={side === undefined && plate === undefined}
    />
  );
}
