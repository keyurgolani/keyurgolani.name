'use client';

import { createElement, useEffect, useRef, useState } from 'react';
import type { AppearanceSelection } from '@portfolio/schema';
import { inPlaceAppearance, needsLoad, type AppearanceCatalog } from '~/lib/studio/appearance';
import {
  changeLine,
  defaultMode,
  type CompareMode,
  type CompareSelection,
} from '~/lib/studio/compare';
import type { EditBridge } from '../preview/preview-surface';
import type { StudioPreviewProps } from '../preview/studio-preview';
import { CompareBar, CompareFlip, CompareGrid, CompareSide, CompareWipe } from '../split/compare';
import { ignoreScale, type LookState, type PreviewSetup } from './use-look-state';

type PreviewModule = typeof import('../preview/studio-preview');

/**
 * #7's preview, which loads with the Appearance task and never with the rest
 * of /studio. While its part loads it says so; if the part doesn't arrive, an
 * alert says so, and Try again, which takes focus, asks for it again.
 */
function LazyPreview(props: StudioPreviewProps) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    readonly attempt: number;
    readonly module: PreviewModule | null;
  } | null>(null);
  const retry = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let live = true;
    import('../preview/studio-preview').then(
      (module) => {
        if (live) setLoaded({ attempt, module });
      },
      () => {
        if (live) setLoaded({ attempt, module: null });
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const failed = loaded !== null && loaded.attempt === attempt && loaded.module === null;
  useEffect(() => {
    if (failed) retry.current?.focus();
  }, [failed]);
  if (loaded?.module) return createElement(loaded.module.StudioPreview, props);
  if (failed) {
    return (
      <div className="studio-alert" role="alert">
        <p>
          The preview couldn&apos;t load: part of Studio didn&apos;t arrive. Check your connection,
          then try again.
        </p>
        <button
          ref={retry}
          type="button"
          className="studio-button"
          onClick={() => setAttempt((count) => count + 1)}
        >
          Try again
        </button>
      </div>
    );
  }
  return (
    <p className="studio-source__note" aria-busy="true">
      Loading the preview…
    </p>
  );
}

// The Look's stage (#7, #8; Studio v1.1): the frame over the saved draft, with the pending picks in
// its override and in place, or Compare's frames, A pinned and B the picks. One component, so
// every Studio view shows the same frame and the same Compare.

export interface LookStageProps {
  readonly look: LookState;
  readonly catalog: AppearanceCatalog;
  readonly csrfToken: string;
  readonly preview: PreviewSetup;
  /** Where a preview the saved draft can't render offers to show its problems, and its task's name. */
  readonly showProblems?: { readonly run: () => void; readonly in?: 'Content' } | undefined;
  /** Called each time the main frame settles after a load. */
  readonly onSettled?: () => void;
  /** Click to edit's bridge (Studio v1.1, §5.4.2), for the single frame alone, never Compare's. */
  readonly edit?: EditBridge | undefined;
}

export function LookStage({
  look,
  catalog,
  csrfToken,
  preview,
  showProblems,
  onSettled,
  edit,
}: LookStageProps) {
  const {
    choice,
    focusAnchor,
    saved,
    override,
    inPlace,
    viewportId,
    setViewportId,
    frameMotion,
    setScale,
    route,
    onRoute,
    comparing,
    state,
    setCompare,
    swapCompare,
    stopCompare,
    phone,
    pickAll,
    say,
    nameOf,
    undoHint,
  } = look;
  /**
   * A frame on the stage. With no `shown`, the rail's own: B, the pending picks, with the
   * single frame's override and in-place appearance, its scale, and its route. With one, a
   * compared frame of its own (A, or a Grid of 4 plate) under its own grant: its override only
   * when its composition needs a load, and every other axis in place over its channel, as the
   * single frame takes a pick. `still` holds its motion reduced, a plate without the heavy slot.
   */
  const stageFrame = (
    fit: 'contain' | 'fill',
    {
      shown = null,
      lead,
      still = false,
      edit: bridge,
    }: {
      shown?: CompareSelection | null;
      lead?: string;
      still?: boolean;
      edit?: EditBridge | undefined;
    } = {},
  ) => (
    <LazyPreview
      csrfToken={csrfToken}
      choices={[choice]}
      sandbox={preview.sandbox}
      previewOrigin={preview.previewOrigin}
      signIn={preview.signIn}
      appearanceOptions={preview.appearanceOptions}
      focusAnchor={shown ? null : focusAnchor}
      layout="split"
      override={
        shown
          ? needsLoad(catalog, shown, saved.selection)
            ? (shown as unknown as AppearanceSelection)
            : null
          : override
      }
      inPlace={shown ? inPlaceAppearance(catalog, shown) : inPlace}
      {...(lead ? { lead } : {})}
      {...(bridge ? { edit: bridge } : {})}
      view={{
        viewportId,
        motion: still ? 'reduce' : frameMotion,
        fit,
        onScale: shown ? ignoreScale : setScale,
        route,
        ...(shown ? {} : { onRoute }),
        ...(shown || !onSettled ? {} : { onSettled }),
        ...(shown || !showProblems
          ? {}
          : showProblems.in
            ? { onShowProblems: showProblems.run, problemsIn: showProblems.in }
            : { onShowProblems: showProblems.run }),
      }}
    />
  );
  const compareMode: CompareMode | null = comparing
    ? (comparing.mode ?? defaultMode(comparing.a, state.selection))
    : null;
  const compareStage =
    comparing && compareMode ? (
      <div className="studio-compare__room">
        <CompareBar
          catalog={catalog}
          a={comparing.a}
          b={state.selection}
          mode={compareMode}
          onMode={(mode) => setCompare({ ...comparing, mode })}
          readable={viewportId === 'tablet'}
          onReadable={() => setViewportId(viewportId === 'tablet' ? 'desktop' : 'tablet')}
          onSwap={swapCompare}
          onStop={stopCompare}
          compact={phone}
          vary={comparing.vary}
        />
        {phone ? (
          <CompareFlip
            side={comparing.side}
            onSide={(side) => setCompare({ ...comparing, side })}
            frameA={stageFrame('fill', { shown: comparing.a, lead: 'A, pinned' })}
            frameB={stageFrame('fill', { lead: 'B, editing' })}
          />
        ) : compareMode === 'grid' ? (
          <CompareGrid
            catalog={catalog}
            a={comparing.a}
            b={state.selection}
            vary={comparing.vary}
            onVary={(vary) => setCompare({ ...comparing, vary })}
            onUse={(next) => {
              pickAll(next);
              // B takes the plate's whole selection, so the notice names every axis that moves (M2).
              say(
                `B is now ${changeLine(catalog, state.selection, next) ?? nameOf(comparing.vary, next[comparing.vary])}. ${undoHint}`,
              );
            }}
            onPin={(next) => {
              setCompare({ ...comparing, a: next });
              say(`Pinned ${nameOf(comparing.vary, next[comparing.vary])} as A.`);
            }}
            live={(shown, heavy, name) => stageFrame('fill', { shown, lead: name, still: !heavy })}
          />
        ) : compareMode === 'wipe' ? (
          <CompareWipe
            frameA={stageFrame('contain', { shown: comparing.a, lead: 'A, pinned' })}
            frameB={stageFrame('contain', { lead: 'B, editing' })}
            at={comparing.wipe}
            onAt={(wipe) => setCompare({ ...comparing, wipe })}
          />
        ) : (
          <CompareSide
            frameA={stageFrame('fill', { shown: comparing.a, lead: 'A, pinned' })}
            frameB={stageFrame('fill', { lead: 'B, editing' })}
            onBackToA={() => {
              pickAll(comparing.a);
              say(`B is back to A's look. ${undoHint}`);
            }}
          />
        )}
      </div>
    ) : null;
  return compareStage ?? stageFrame(phone ? 'fill' : 'contain', { edit });
}
