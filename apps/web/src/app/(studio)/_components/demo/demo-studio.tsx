'use client';

import { SANDBOX_LINE } from '~/lib/demo/state-lines';
import type { FramePage } from '~/lib/demo/url-state';
import type { CatalogAxis } from '~/lib/studio/appearance';
import { StudioFrame } from '../shell/studio-frame';
import { Icon } from '../split/icons';
import {
  AXIS_LINES,
  AXIS_TABS,
  AxisMini,
  AxisPicker,
  AxisTools,
  readyCount,
  RecipeStrip,
  currentSub,
  stepOption,
} from '../split/pickers';
import {
  DeviceWidths,
  HistoryButtons,
  MenuButton,
  MenuStageTools,
  OpenFullPage,
  ScaleBadge,
  Segmented,
  StudioMark,
  StudioSplit,
  StudioSplitPending,
  type SplitSection,
} from '../split/studio-split';
import { ContentTask } from './demo-content';
import { DemoStage } from './demo-stage';
import { RAIL_AXES, useDemoStudio, type DemoStudioProps } from './use-demo-studio';

// Demo Studio (#9, design note sections 2 and 3): Studio's frame, with the
// sandbox line in its header, over the demo's two tasks. Appearance is the
// viewing booth (the Studio mockup, owner direction, 2026-10-25): recipes,
// then a picker with previous, next, Keep, and Reset for each of the five
// axes in the rail; the source, undo and redo, and Share in the top bar; the
// frame on a neutral grey stage under its device widths, scale, and motion;
// Reset demo, Export setup, the sandbox line, and the status in the bottom
// bar. Content is the same split over the same stage (DEM-1): its rail holds
// Export setup and the import of a pair of documents, under the same look bar,
// and every way to it, the bottom bar's Export setup, the phone menu's, and the
// Tasks menu, stays in the split. Each shows one frame with the
// selection: the sample at /sample; once the visitor asks for
// it and only when the server verified one, the read-only reference (#9),
// which nothing here can change; and otherwise, once the visitor has
// imported a pair, /preview/local with their documents, which only this tab
// holds and the URL never names. It reaches storage only through the browser
// backend its page hands it, and never a server. Nothing here publishes,
// saves a draft, or signs anyone in or out.
//
// Its state is useDemoStudio's (use-demo-studio.ts) and its stage DemoStage's (demo-stage.tsx):
// this is the split's render of them.

export type { DemoReferenceProps, DemoStudioProps } from './use-demo-studio';
export { frameViewportId } from './use-demo-studio';

/**
 * What a value the build doesn't offer means in the demo: what renders in its
 * place, and nothing about publishing, which the demo doesn't have.
 */
export function demoUnoffered(fallback: string) {
  return `This build doesn't offer it, so ${fallback} shows in its place.`;
}

/** The sandbox line every Demo Studio view shows in its header. */
export function SandboxLine() {
  return <p className="studio-shell__signed-in">{SANDBOX_LINE}</p>;
}

export function DemoStudio(props: DemoStudioProps) {
  const demo = useDemoStudio(props);
  const {
    catalog,
    tasks,
    recipes,
    active,
    backend,
    failed,
    reference,
    selection,
    history,
    kept,
    resets,
    notice,
    shortcut,
    showing,
    local,
    viewportId,
    viewport,
    motion,
    systemReduces,
    scale,
    status,
    compare,
    page,
    pageOffered,
    fullPage,
    fullPageName,
    ready,
    lines,
    labelOf,
    nameOf,
    pickViewport,
    pickPage,
    pickMotion,
    choose,
    applyRecipe,
    surpriseMe,
    undoStep,
    redoStep,
    resetAxis,
    show,
    resetAll,
    share,
    startCompare,
    toggleCompare,
    toggleKept,
    openAppearance,
    imported,
  } = demo;

  // Both tasks are the workspace: Content's rail is its own, over the same stage. It is from
  // the first paint, the backend still loading, so the page has the box the split takes once
  // it mounts and nothing moves as it does (CLS 0.201 at 390 when the shell's header and
  // navigation gave way to it).
  const workspace = active?.id === 'appearance' || active?.id === 'content';
  const content = active?.id === 'content';
  const stateList = (
    <dl className="studio-state__lines">
      {lines.map((line) => (
        <div
          key={line.id}
          className="studio-state__line"
          data-state={line.id}
          data-tone={line.tone}
        >
          <dt>{line.label}</dt>
          <dd>{line.text}</dd>
        </div>
      ))}
    </dl>
  );
  // The rail: recipes first, then the five axes, heaviest first.
  const axisSection = (axis: CatalogAxis): SplitSection => {
    const label = labelOf(axis);
    const noun = label.toLowerCase();
    const options = catalog.axes.find((entry) => entry.axis === axis)?.options ?? [];
    const value = selection![axis];
    const step = (direction: -1 | 1) => {
      const next = stepOption(options, value, direction);
      if (next) choose(axis, next);
    };
    return {
      id: axis,
      label,
      tab: AXIS_TABS[axis],
      count: axis === 'displayMode' ? undefined : readyCount(options),
      // Display mode is pinned open at the rail's foot on wide screens (the round 5b mockups).
      pinned: axis === 'displayMode',
      description: AXIS_LINES[axis],
      look: {
        specimen: <AxisMini axis={axis} catalog={catalog} selection={selection!} />,
        name: nameOf(axis, value),
        ...(axis === 'displayMode' ? {} : { step }),
      },
      current: {
        name: nameOf(axis, value),
        ...(currentSub(catalog, axis, value) ? { sub: currentSub(catalog, axis, value)! } : {}),
      },
      tools: (
        <AxisTools
          noun={noun}
          {...(axis === 'displayMode' ? {} : { onStep: step })}
          kept={kept.has(axis)}
          onKeep={() => toggleKept(axis)}
          onReset={() => resetAxis(axis)}
          canReset={backend !== null && value !== backend.defaults()[axis]}
        />
      ),
      content: (
        <div className="studio-appearance__axis" data-axis={axis}>
          <AxisPicker
            axis={axis}
            catalog={catalog}
            label={label}
            value={value}
            selection={selection!}
            unoffered={demoUnoffered}
            onChange={(next) => choose(axis, next)}
            {...(axis === 'variant' ? { onCompare: () => startCompare('grid', 'variant') } : {})}
          />
          {axis === 'variant' ? (
            <button
              type="button"
              className="studio-textbutton studio-compare-phone"
              onClick={() => startCompare('grid', 'variant')}
            >
              Compare compositions
            </button>
          ) : null}
        </div>
      ),
    };
  };
  const stripId = 'studio-recipes';
  // The recipes first, as the round 5b index and the phone's tabs have them, then the axes.
  const sections: SplitSection[] = ready
    ? [
        ...(recipes.length > 0
          ? [
              {
                id: 'recipes',
                label: 'Start from a recipe',
                tab: 'Recipes',
                count: recipes.length,
                // An action, not a value (P2-1): a recipe applies at once and stays no state,
                // so the row says what it does and has no previous and next, here or on a phone.
                description: 'A recipe sets all five at once. Kept axes stay as they are.',
                action: { icon: 'recipe', line: 'Sets all five at once' },
                content: (
                  <RecipeStrip
                    id={stripId}
                    recipes={recipes}
                    catalog={catalog}
                    onApply={(recipe) => applyRecipe(recipe)}
                    onSurprise={surpriseMe}
                  />
                ),
              } satisfies SplitSection,
            ]
          : []),
        ...RAIL_AXES.filter((axis) => catalog.axes.some((entry) => entry.axis === axis)).map(
          axisSection,
        ),
      ]
    : [];
  const pageSwitch = (
    <Segmented
      label="Page"
      caption="Page"
      className="studio-split__page"
      value={page.kind}
      options={[
        { id: 'home', label: 'Home' },
        { id: 'work', label: 'Work', disabled: !pageOffered('work') },
        {
          id: 'case',
          label: 'Case study',
          disabled: !pageOffered('case'),
          reason: 'No case study in this portfolio',
        },
      ]}
      onChange={(next) => pickPage(next as FramePage['kind'])}
    />
  );
  const historyButtons = history ? (
    <HistoryButtons
      canUndo={history.past.length > 0}
      canRedo={history.future.length > 0}
      onUndo={undoStep}
      onRedo={redoStep}
      shortcut={shortcut}
    />
  ) : null;
  const sourceName =
    showing === 'reference' && reference
      ? { name: reference.name, kind: 'Published, read-only' }
      : local
        ? { name: 'Your documents', kind: 'Imported' }
        : { name: 'Sample portfolio', kind: 'Neutral sample' };
  const sourceMenu = (
    <MenuButton
      className="studio-source-menu"
      label={
        // Its name is what it shows, then what it is.
        <>
          <Icon name="doc" />
          <span className="studio-source-menu__name">{sourceName.name}</span>{' '}
          <span className="studio-source-menu__kind">{sourceName.kind}</span>
          <span className="studio-visually-hidden">, the content source</span>
        </>
      }
    >
      {(close) => (
        <>
          {reference ? (
            <div className="studio-menu__group" role="group" aria-labelledby="studio-source-show">
              <span id="studio-source-show" className="studio-menu__heading">
                Show
              </span>
              <button
                type="button"
                className="studio-menu__item"
                aria-pressed={showing !== 'reference'}
                onClick={() => {
                  close();
                  if (showing === 'reference') show('sample');
                }}
              >
                {showing === 'reference'
                  ? local
                    ? 'Back to your documents'
                    : 'Back to the neutral sample'
                  : local
                    ? 'Your documents'
                    : 'The neutral sample'}
              </button>
              <button
                type="button"
                className="studio-menu__item"
                aria-pressed={showing === 'reference'}
                onClick={() => {
                  close();
                  if (showing !== 'reference') show('reference');
                }}
              >
                {showing === 'reference'
                  ? `${reference.name}'s published portfolio (read-only)`
                  : `Show ${reference.name}'s published portfolio (read-only)`}
              </button>
            </div>
          ) : null}
          <nav className="studio-menu__group" aria-label="Studio tasks">
            <span className="studio-menu__heading" aria-hidden="true">
              Tasks
            </span>
            {tasks.map((each) => (
              <a
                key={each.id}
                href={`#${each.id}`}
                className="studio-menu__item studio-shell__task"
                aria-current={each.id === active?.id ? 'page' : undefined}
                aria-describedby={each.id === 'content' ? 'studio-source-content-hint' : undefined}
                onClick={close}
              >
                {each.label}
              </a>
            ))}
            <span id="studio-source-content-hint" className="studio-menu__hint">
              Import your own pair, or export this setup
            </span>
          </nav>
          {/* What this setup is and where it came from, once, behind one disclosure (P2-8). */}
          <details className="studio-menu__about">
            <summary className="studio-menu__item">About this setup</summary>
            <div className="studio-menu__state">{stateList}</div>
          </details>
        </>
      )}
    </MenuButton>
  );
  const shareButton = (
    <>
      <button
        type="button"
        className="studio-barbutton"
        aria-pressed={compare !== null}
        onClick={toggleCompare}
      >
        <Icon name="compare" />
        Compare
      </button>
      <button type="button" className="studio-barbutton" onClick={() => void share()}>
        <Icon name="share" />
        Share
      </button>
    </>
  );

  // What the demo says until its backend arrives, or that it couldn't load: in the state
  // section, or where the workspace's stage goes while the workspace waits for it.
  const loading = failed ? (
    <div className="studio-alert" role="alert">
      <p>
        Demo Studio couldn&apos;t load: part of it didn&apos;t arrive. Check your connection, then
        reload the page.
      </p>
      <button type="button" className="studio-button" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  ) : (
    <p className="studio-state__waiting" aria-busy="true">
      Loading the demo…
    </p>
  );
  // The name leads home, to Appearance: in the page first, so a skip link's first stop is one a
  // visitor can see and reach (WCAG 2.4.1).
  const brand = <StudioMark tag="Demo" home={{ href: '#appearance', current: !content }} />;

  return (
    <StudioFrame
      status={<SandboxLine />}
      tasks={tasks}
      current={active?.id}
      workspace={workspace}
      noScript={
        <p className="studio-alert">
          Demo Studio needs JavaScript: it keeps your changes in this browser. Turn JavaScript on
          for this site, then reload the page, or <a href="/sample">see the sample without it</a>.
        </p>
      }
      state={
        <>
          {ready && !workspace ? stateList : null}
          {ready || workspace ? null : loading}
          <p className="studio-state__notice" role="status">
            {notice}
          </p>
        </>
      }
    >
      {ready && backend && active ? (
        <section className="studio-task" aria-labelledby="studio-task-heading">
          <h2 id="studio-task-heading" className="studio-task__heading">
            {active.label}
          </h2>
          <StudioSplit
            brand={brand}
            bar={
              <>
                {sourceMenu}
                <span className="studio-split__divider" aria-hidden="true" />
                {historyButtons}
              </>
            }
            barEnd={shareButton}
            phoneBar={
              <>
                {historyButtons}
                <MenuButton
                  className="studio-more"
                  icon="more"
                  name="More: content, share, export, reset"
                  label={null}
                >
                  {(close) => (
                    <>
                      <nav className="studio-menu__group" aria-label="Studio tasks">
                        {tasks.map((each) => (
                          <a
                            key={each.id}
                            href={`#${each.id}`}
                            className="studio-menu__item studio-shell__task"
                            aria-current={each.id === active.id ? 'page' : undefined}
                            onClick={close}
                          >
                            {each.label}
                          </a>
                        ))}
                      </nav>
                      <div className="studio-menu__group">
                        <button
                          type="button"
                          className="studio-menu__item"
                          aria-pressed={compare !== null}
                          onClick={() => {
                            close();
                            toggleCompare();
                          }}
                        >
                          Compare A and B
                        </button>
                        <button
                          type="button"
                          className="studio-menu__item"
                          onClick={() => {
                            close();
                            void share();
                          }}
                        >
                          Share
                        </button>
                        {/* Open full page and the scale leave the phone's single stage row for this menu. */}
                        {history ? (
                          <MenuStageTools
                            canRedo={history.future.length > 0}
                            onRedo={redoStep}
                            close={close}
                          >
                            <DeviceWidths value={viewportId} onChange={pickViewport} />
                            {pageSwitch}
                          </MenuStageTools>
                        ) : null}
                        <p className="studio-menu__note">Shown at {Math.round(scale * 100)}%</p>
                        <a
                          className="studio-menu__item"
                          href={fullPage}
                          target="_blank"
                          rel="noopener"
                          onClick={close}
                        >
                          {fullPageName}
                        </a>
                        <a
                          className="studio-menu__item"
                          href="#content"
                          aria-current={content ? 'page' : undefined}
                          onClick={close}
                        >
                          Export setup
                        </a>
                        <button
                          type="button"
                          className="studio-menu__item"
                          onClick={() => {
                            close();
                            resetAll();
                          }}
                        >
                          Reset demo
                        </button>
                      </div>
                      <div className="studio-menu__state">{stateList}</div>
                    </>
                  )}
                </MenuButton>
              </>
            }
            previewHeading="Preview"
            {...(compare
              ? {
                  railTop: (
                    <p className="studio-compare__banner">
                      You&apos;re editing B. A stays pinned as it was.
                    </p>
                  ),
                }
              : {})}
            sections={sections}
            {...(content
              ? {
                  railLabel: 'Export and import',
                  railContent: (
                    <ContentTask
                      // Reset demo starts the panel again, with no report of what it cleared.
                      key={resets}
                      backend={backend}
                      onSource={imported}
                    />
                  ),
                  // A look row opens its axis back in Appearance.
                  onLookOpen: openAppearance,
                }
              : {})}
            // The sheet opens on the composition, the recipes a tab before it.
            firstTab="variant"
            history={{ undo: undoStep, redo: redoStep }}
            // The demo's bottom bar (#9): Reset demo, and Export setup, which the Content task
            // holds, or from there the way back to Appearance.
            railBar={
              <>
                <button
                  type="button"
                  className="studio-barbutton studio-barbutton--quiet"
                  onClick={resetAll}
                >
                  Reset demo
                </button>
                {content ? (
                  <a className="studio-barbutton" href="#appearance">
                    <Icon name="chevL" />
                    Back to Appearance
                  </a>
                ) : (
                  <a className="studio-barbutton" href="#content">
                    <Icon name="download" />
                    Export setup
                  </a>
                )}
              </>
            }
            status={
              <>
                <p className="studio-split__sandbox">{SANDBOX_LINE}</p>
                {/* The live region is the shell's; this line shows what it said, once settled. */}
                <p className="studio-split__status" aria-hidden="true">
                  {status}
                </p>
              </>
            }
            sheetFoot={<p className="studio-split__sandbox">{SANDBOX_LINE}</p>}
            {...(compare ? {} : { frameWidth: viewport.width * scale })}
            toolbar={{
              start: (
                <>
                  <DeviceWidths value={viewportId} onChange={pickViewport} />
                  <ScaleBadge scale={scale} />
                </>
              ),
              center: pageSwitch,
              end: (
                <>
                  <Segmented
                    label={systemReduces ? 'Motion, reduced by system' : 'Motion'}
                    caption="Motion"
                    className="studio-split__motion"
                    value={systemReduces ? 'reduce' : motion}
                    disabled={systemReduces}
                    reason="Your system asks for reduced motion"
                    options={[
                      { id: 'system', label: 'Follow system' },
                      { id: 'reduce', label: 'Reduced' },
                    ]}
                    onChange={(value) => pickMotion(value as 'system' | 'reduce')}
                  />
                  <OpenFullPage href={fullPage} label={fullPageName} />
                </>
              ),
            }}
            stage={<DemoStage demo={demo} />}
          />
        </section>
      ) : workspace && active ? (
        // The same section and box as the split's, its name and its waiting line in them.
        <section className="studio-task" aria-labelledby="studio-task-heading">
          <h2 id="studio-task-heading" className="studio-task__heading">
            {active.label}
          </h2>
          <StudioSplitPending brand={brand}>{loading}</StudioSplitPending>
        </section>
      ) : null}
    </StudioFrame>
  );
}
