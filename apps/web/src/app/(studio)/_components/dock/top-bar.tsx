'use client';

import type { ReactNode } from 'react';
import { SECTIONS, type StudioSection } from '~/lib/studio/sections';
import { HistoryButtons } from '../split/studio-split';

// The dock shell's top bar (Studio v1.1, §5.1), 56px, left to right: Studio's mark and the site,
// the three sections as one nav whose current item is marked, Undo and Redo, the device widths,
// the save state, Publish, More, and Sign out. Each sits in a slot of its own, so the phone's bar
// (§5.1, under 48rem) can move Undo, Redo, the widths, the save state and Sign out into More.

export interface TopBarProps {
  readonly brand: ReactNode;
  readonly section: StudioSection;
  /** The sections it offers, and where each leads: the owner's three unless given (Demo's two, §5.7). */
  readonly sections?: readonly {
    readonly id: StudioSection;
    readonly label: string;
    readonly href?: string;
  }[];
  readonly history: {
    readonly undo: () => void;
    readonly redo: () => void;
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    /** Undo's shortcut as this platform writes it. */
    readonly shortcut: string;
  };
  readonly widths: ReactNode;
  readonly save: ReactNode;
  readonly publish: ReactNode;
  readonly more: ReactNode;
  readonly signOut: ReactNode;
  /** The phone's bar: the mark, the sections, Publish and More; the rest goes in More. */
  readonly compact?: boolean;
  /** On the phone's bar too: a save that failed stays in sight while it holds (the review's M13). */
  readonly keepSave?: boolean;
}

export function TopBar({
  brand,
  section,
  sections = SECTIONS,
  history,
  widths,
  save,
  publish,
  more,
  signOut,
  compact = false,
  keepSave = false,
}: TopBarProps) {
  return (
    <header className="studio-topbar" data-compact={compact ? '' : undefined}>
      <div className="studio-topbar__slot studio-topbar__mark" data-slot="mark">
        {brand}
      </div>
      <nav className="studio-topbar__sections" aria-label="Studio sections" data-slot="sections">
        <ul>
          {sections.map(({ id, label, href }) => (
            <li key={id}>
              <a
                href={href ?? `#${id}`}
                className="studio-topbar__section"
                aria-current={id === section ? 'page' : undefined}
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {compact ? null : (
        <div className="studio-topbar__slot" data-slot="history">
          <HistoryButtons
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            onUndo={history.undo}
            onRedo={history.redo}
            shortcut={history.shortcut}
          />
        </div>
      )}
      {compact ? null : (
        <div className="studio-topbar__slot" data-slot="widths">
          {widths}
        </div>
      )}
      {compact && !keepSave ? null : (
        <div className="studio-topbar__slot studio-topbar__end" data-slot="save">
          {save}
        </div>
      )}
      {/* Demo has no Publish, nor Sign out: no empty slot holds their place (§5.7). */}
      {publish === null ? null : (
        <div className="studio-topbar__slot" data-slot="publish">
          {publish}
        </div>
      )}
      <div className="studio-topbar__slot" data-slot="more">
        {more}
      </div>
      {compact || signOut === null ? null : (
        <div className="studio-topbar__slot" data-slot="sign-out">
          {signOut}
        </div>
      )}
    </header>
  );
}
