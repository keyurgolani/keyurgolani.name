'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DEMO_LOCKS_KEY, browserStorage } from '~/lib/demo/storage';
import { SANDBOX_LINE } from '~/lib/demo/state-lines';
import type { FramePage } from '~/lib/demo/url-state';
import type { DocumentName } from '~/lib/studio/documents';
import { contentFragment, contentRoute } from '~/lib/studio/drawer';
import type { CatalogAxis } from '~/lib/studio/appearance';
import { readLocks, writeLocks } from '~/lib/studio/locks';
import { rollLook, rolledLine } from '~/lib/studio/roll';
import type { StudioSection } from '~/lib/studio/sections';
import { ContentDrawer } from '../dock/content-drawer';
import { Dock, type DockOpen } from '../dock/dock';
import { LooksTray } from '../dock/looks-tray';
import { MoreMenu, type MoreItem } from '../dock/more-menu';
import { StudioLayout } from '../dock/studio-layout';
import { TopBar } from '../dock/top-bar';
import { Tray } from '../dock/tray';
import { goToFragment, useHash } from '../dock/use-hash-route';
import { useTimeline } from '../dock/use-timeline';
import {
  DeviceWidths,
  PHONE_STUDIO,
  Segmented,
  StudioMark,
  useMatchesMedia,
} from '../split/studio-split';
import { ContentTask } from './demo-content';
import { DemoStage } from './demo-stage';
import { useDemoStudio, type DemoStudioProps, type DemoStudioState } from './use-demo-studio';

// Demo Studio in the dock shell (Studio v1.1, §5.7), its only view since Phase 2's flip: Look and
// Content, no History; the mark's tag the sandbox line; Undo, Redo and the widths; no save state,
// Publish or Sign out. More holds Share, Export setup, Reset demo, the content source, Reduced
// motion, Open full window and About this setup. Look is the owner's dock over Demo's own
// catalog: Roll and Looks over Demo's looks and scheme modes, the five trays, and locks this
// browser keeps under Demo's own key, which Reset demo clears; Compare from the Layout tray.
// Content's drawer is the fields and lists, the import and the export. It renders
// useDemoStudio's state.

/** Demo's two sections, by the task names its URLs have always had. */
const DEMO_SECTIONS = Object.freeze([
  { id: 'look' as const, label: 'Look', href: '#appearance' },
  { id: 'content' as const, label: 'Content', href: '#content' },
]);

/** A document's file name in the drawer's words: portfolio.yml, site.json. */
const fileName = (name: DocumentName, format: 'yaml' | 'json') =>
  `${name}.${format === 'yaml' ? 'yml' : 'json'}`;

/** Demo's frame outlines no section for a field: its frame has no channel for it. */
const outlineNothing = () => {};

/** The fragments Demo's sections are, which the page holds a target for. */
const DEMO_ANCHORS = Object.freeze(['appearance', 'content']);

const NO_SCRIPT = (
  <p className="studio-alert">
    Demo Studio needs JavaScript: it keeps your changes in this browser. Turn JavaScript on for this
    site, then reload the page, or <a href="/sample">see the sample without it</a>.
  </p>
);

export function DemoDockView({ demo }: { demo: DemoStudioState }) {
  const {
    catalog,
    schemeModes,
    active,
    backend,
    failed,
    reference,
    selection,
    history,
    resets,
    textResets,
    refusedDraft,
    pending,
    notice,
    shortcut,
    showing,
    local,
    viewportId,
    motion,
    systemReduces,
    page,
    pageOffered,
    fullPage,
    ready,
    undoHint,
    say,
    pickViewport,
    pickPage,
    pickMotion,
    moveTo,
    choose,
    undoStep,
    redoStep,
    show,
    resetAll,
    share,
    startCompare,
    imported,
    content,
    text,
    editText,
    flushText,
    lines,
  } = demo;
  const phone = useMatchesMedia(PHONE_STUDIO);
  const section: StudioSection = active?.id === 'content' ? 'content' : 'look';
  // Content's route lives in the fragment, as the owner's does: the list, or an entry open.
  const route = contentRoute(useHash()) ?? { kind: 'list' as const };

  // One Undo across Look and Content (§5.4.3): Demo's picks and its text steps, in order.
  const timeline = useTimeline({
    enabled: ready,
    history: history ?? null,
    moveLook: (direction) => (direction === 'undo' ? undoStep() : redoStep()),
    local: text,
    draftKey: null,
    ownVersion: () => true,
    putText: editText,
    resetKey: textResets,
    // The reference is read-only: a text step waits until the visitor's own text is back.
    textLocked: showing === 'reference',
  });
  const onEdit = (name: DocumentName, sourceText: string, step = false) => {
    timeline.edited(name, sourceText, step);
    editText(name, sourceText);
  };
  const [tray, setTray] = useState<DockOpen>(null);

  // Demo's locks are this browser's, under Demo's own key (§5.7), read once the page runs; a
  // store that throws keeps them for the tab. Reset demo clears them with the rest.
  const [locks, setLocks] = useState<ReadonlySet<CatalogAxis>>(() => new Set());
  useEffect(() => {
    const kept = () => setLocks(readLocks(browserStorage('local'), DEMO_LOCKS_KEY));
    kept();
  }, []);
  const [resetsSeen, setResetsSeen] = useState(resets);
  if (resetsSeen !== resets) {
    setResetsSeen(resets);
    setLocks(new Set());
  }
  const lockSetting = (axis: CatalogAxis, locked: boolean) => {
    const next = new Set(locks);
    if (locked) next.add(axis);
    else next.delete(axis);
    setLocks(next);
    writeLocks(browserStorage('local'), next, DEMO_LOCKS_KEY);
  };

  // Ctrl/Cmd+Z and Shift (or Ctrl+Y) step Demo's history, outside a field the browser undoes.
  const stepping = useRef({ undoStep: timeline.undo, redoStep: timeline.redo });
  useLayoutEffect(() => {
    stepping.current = { undoStep: timeline.undo, redoStep: timeline.redo };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          'input:not([type="radio"]):not([type="checkbox"]), textarea, select, [contenteditable="true"]',
        )
      )
        return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) stepping.current.redoStep();
        else stepping.current.undoStep();
      } else if (key === 'y' && event.ctrlKey) {
        event.preventDefault();
        stepping.current.redoStep();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const rollHeld = locks.size >= 5 ? 'Everything is locked.' : null;
  const rollNow = () => {
    if (!selection) return;
    const next = rollLook(catalog, selection, locks, Math.random, schemeModes);
    if (!next) {
      say('No other look fits your locks.');
      return;
    }
    void moveTo(next, { said: `Rolled: ${rolledLine(catalog, next)}.` });
  };
  const openExport = () => {
    window.location.hash = 'content';
  };
  const toggleMotion = () => {
    if (!systemReduces) pickMotion(motion === 'reduce' ? 'system' : 'reduce');
  };

  const pageSwitch = (
    <Segmented
      label="Page"
      caption="Page"
      className="studio-dock-shell__page"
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
  const widths = <DeviceWidths value={viewportId} onChange={pickViewport} />;
  const { canUndo, canRedo } = timeline;

  // The content source: the sample (or the visitor's import, which takes its place), and the
  // read-only reference when the server verified one, in the words the source menu had.
  const sources = (
    <div className="studio-menu__group" role="group" aria-label="Content source">
      <button
        type="button"
        className="studio-menu__item"
        aria-pressed={showing !== 'reference'}
        onClick={() => {
          if (showing === 'reference') show('sample');
        }}
      >
        {showing === 'reference'
          ? local
            ? 'Back to your documents'
            : 'Back to the neutral sample'
          : local
            ? 'Your import'
            : 'Sample portfolio'}
      </button>
      {reference ? (
        <button
          type="button"
          className="studio-menu__item"
          aria-pressed={showing === 'reference'}
          onClick={() => {
            if (showing !== 'reference') show('reference');
          }}
        >
          {showing === 'reference'
            ? `${reference.name}'s published portfolio (read-only)`
            : `Show ${reference.name}'s published portfolio (read-only)`}
        </button>
      ) : null}
    </div>
  );
  // What this setup is and where it came from, and whether a reload keeps it, behind one disclosure.
  const about = (
    <details className="studio-menu__about">
      <summary className="studio-menu__item">About this setup</summary>
      <dl className="studio-state__lines studio-menu__state">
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
    </details>
  );
  const phoneItems: MoreItem[] = phone
    ? [
        // The mark's tag is for screen readers alone on a phone: the line shows first here (M8).
        {
          id: 'sandbox',
          label: SANDBOX_LINE,
          content: <p className="studio-menu__note">{SANDBOX_LINE}</p>,
        },
        { id: 'undo', label: 'Undo', disabled: !canUndo, onSelect: timeline.undo },
        { id: 'redo', label: 'Redo', disabled: !canRedo, onSelect: timeline.redo },
        { id: 'widths', label: 'Device width', content: widths },
        { id: 'page', label: 'Page', content: pageSwitch },
      ]
    : [];
  const moreItems: MoreItem[] = [
    { id: 'share', label: 'Share', onSelect: () => void share() },
    { id: 'export', label: 'Export setup', onSelect: openExport },
    { id: 'reset', label: 'Reset demo', onSelect: resetAll },
    { id: 'source', label: 'Content source', content: sources },
    { id: 'about', label: 'About this setup', content: about },
    {
      id: 'motion',
      label: 'Reduced motion',
      ...(systemReduces ? { note: 'Your system asks for it.' } : {}),
      pressed: systemReduces || motion === 'reduce',
      onSelect: toggleMotion,
    },
    {
      id: 'full-window',
      label: 'Open full window',
      content: (
        <a className="studio-menu__item" href={fullPage} target="_blank" rel="noopener">
          Open full window
        </a>
      ),
    },
  ];

  const onLook = ready && selection !== null && section === 'look';
  const dock = onLook ? (
    <Dock
      catalog={catalog}
      selection={selection}
      locks={locks}
      onLock={lockSetting}
      open={tray}
      onOpen={setTray}
      roll={{ onRoll: rollNow, disabledReason: rollHeld }}
      compact={phone}
    />
  ) : null;
  const trayAxis = onLook && tray !== null && tray !== 'looks' ? tray : null;
  const trayElement =
    onLook && selection && trayAxis ? (
      <Tray
        axis={trayAxis}
        catalog={catalog}
        value={selection[trayAxis]}
        selection={selection}
        onPick={(value) => choose(trayAxis, value)}
        onClose={() => setTray(null)}
        {...(trayAxis === 'variant'
          ? {
              onCompare: () => {
                setTray(null);
                startCompare('grid', 'variant');
              },
            }
          : {})}
      />
    ) : onLook && selection && tray === 'looks' ? (
      <LooksTray
        catalog={catalog}
        selection={selection}
        locks={locks}
        onApply={(next, name) => void moveTo(next, { said: `${name} applied. ${undoHint}` })}
        onRoll={rollNow}
        rollDisabledReason={rollHeld}
        onClose={() => setTray(null)}
      />
    ) : null;

  // What the demo says until its backend arrives, or that it couldn't load.
  const waiting = failed ? (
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
  const stage = ready ? (
    // The frame's region, named as the owner's is, so a reader can find or skip it.
    <section className="studio-dock-shell__frame" aria-label="Preview">
      {phone ? null : <div className="studio-dock-shell__frame-top">{pageSwitch}</div>}
      {/* The frame scales to this room, width and height, as the owner's does. */}
      <div className="studio-dock-shell__room" data-fit-room>
        <DemoStage demo={demo} />
      </div>
    </section>
  ) : (
    waiting
  );
  // Content (§5.4.5 call 10): the owner's drawer and list editors over this tab's copy, then
  // Import and Export setup. A field left saves at once, and is one Undo step.
  const drawer =
    ready && backend && section === 'content' ? (
      <div
        className="studio-drawer__fields"
        onFocus={() => timeline.focused('portfolio')}
        onBlur={() => {
          timeline.left();
          flushText();
        }}
      >
        {showing === 'reference' && reference ? (
          // The reference is the owner's published portfolio, read-only: the drawer says so in
          // place of the sample's entries beside it (the review's M7).
          <div className="studio-drawer__reference" role="status">
            <p>Showing {reference.name}&apos;s published portfolio, read-only.</p>
            <button type="button" className="studio-barbutton" onClick={() => show('sample')}>
              {local ? 'Back to your documents' : 'Back to the neutral sample'}
            </button>
          </div>
        ) : text && content ? (
          <ContentDrawer
            content={content}
            documents={text}
            // What the worker refused, marked as the owner's draft's findings are (I6).
            draft={refusedDraft}
            pending={pending}
            publishes={false}
            fileName={fileName}
            // The reference is read-only: nothing here changes its site.
            readOnly={showing === 'reference'}
            onEdit={onEdit}
            route={route}
            onRoute={(next, replace) => goToFragment(contentFragment(next), replace)}
            onFieldSection={outlineNothing}
          />
        ) : null}
        {route.kind === 'entry' ? null : (
          // Reset demo starts the panel again, with no report of what it cleared.
          <ContentTask key={resets} backend={backend} onSource={imported} />
        )}
      </div>
    ) : null;

  return (
    <StudioLayout
      topBar={
        <TopBar
          brand={
            <StudioMark
              tag={SANDBOX_LINE}
              home={{ href: '#appearance', current: section === 'look' }}
            />
          }
          section={section}
          sections={DEMO_SECTIONS}
          history={{ undo: timeline.undo, redo: timeline.redo, canUndo, canRedo, shortcut }}
          widths={widths}
          save={null}
          publish={null}
          more={<MoreMenu items={[...phoneItems, ...moreItems]} />}
          signOut={null}
          compact={phone}
        />
      }
      status={{ polite: notice, assertive: '' }}
      anchors={DEMO_ANCHORS}
      noScript={NO_SCRIPT}
      stage={stage}
      drawer={drawer}
      dock={dock}
      tray={trayElement}
    />
  );
}

/** Demo Studio in the dock shell: useDemoStudio's state, rendered by DemoDockView. */
export function DemoDockStudio(props: DemoStudioProps) {
  const demo = useDemoStudio(props);
  return <DemoDockView demo={demo} />;
}
