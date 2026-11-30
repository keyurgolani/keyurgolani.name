'use client';

import type { ReactNode } from 'react';
import { StatusRegion } from './status-region';

// The dock shell's frame (Studio v1.1, §5.1–5.2): the top bar, the status region near it, the
// stage (the preview, the largest thing on every screen, a region the preview names itself), the Look's dock at the bottom centre
// with a tray over the stage's lower part, Content's drawer on the right, a section's own panel
// (History's timeline) and the notices a session raises (the two-tab conflict, another tab's
// text). Studio needs JavaScript by design and says so without it; Sign out still posts.

export interface StudioLayoutProps {
  readonly topBar: ReactNode;
  readonly stage: ReactNode;
  readonly dock?: ReactNode;
  readonly tray?: ReactNode;
  readonly drawer?: ReactNode;
  readonly panel?: ReactNode;
  /** The stage stays mounted but out of sight, as History has it. */
  readonly stageHidden?: boolean;
  readonly notices?: ReactNode;
  readonly status: {
    readonly polite: string;
    readonly assertive: string;
    readonly quiet?: boolean;
  };
  /** What the shell says without JavaScript, which Studio needs by design. */
  readonly noScript: ReactNode;
  /**
   * The shell's dialogs (Visitors can change, Publish's confirmation): inside the shell, so they
   * wear its tokens, light and dark, as everything else in it does.
   */
  readonly dialogs?: ReactNode;
  /** The sections' fragments the page holds a target for: the owner's three unless given (Demo's, §5.7). */
  readonly anchors?: readonly string[];
}

export function StudioLayout({
  topBar,
  stage,
  dock,
  tray,
  drawer,
  panel,
  stageHidden = false,
  notices,
  status,
  noScript,
  dialogs,
  anchors = ['look', 'content', 'history'],
}: StudioLayoutProps) {
  return (
    <div
      className="studio-shell studio-shell--workspace studio-dock-shell"
      data-drawer={drawer ? '' : undefined}
      data-panel={panel ? '' : undefined}
    >
      {topBar}
      <StatusRegion
        polite={status.polite}
        assertive={status.assertive}
        quiet={status.quiet ?? false}
      />
      <main className="studio-dock-shell__main" id="studio-main" tabIndex={-1}>
        {/* Each section link's fragment names an element, with or without the shell's script. */}
        <span className="studio-dock-shell__anchors">
          {anchors.map((id) => (
            <span key={id} id={id} tabIndex={-1} />
          ))}
        </span>
        <noscript>
          <style>{'.studio-state__waiting { display: none; }'}</style>
          {noScript}
        </noscript>
        {notices ? <div className="studio-dock-shell__notices">{notices}</div> : null}
        {panel ? <div className="studio-dock-shell__panel">{panel}</div> : null}
        <div className="studio-dock-shell__stage" hidden={stageHidden}>
          {stage}
        </div>
        {drawer ? (
          <aside className="studio-drawer" aria-label="Content">
            {drawer}
          </aside>
        ) : null}
      </main>
      {dock ? (
        <div className="studio-dock-area">
          {/* The dock first and the tray after it, which CSS raises above it: the dock's buttons
              keep their place in the page as a tray opens, and the tray follows its button in
              the keyboard's order (Phase 4, B2). */}
          <nav className="studio-dock" aria-label="Look">
            {dock}
          </nav>
          {tray ? <div className="studio-dock-area__tray">{tray}</div> : null}
        </div>
      ) : null}
      {dialogs}
    </div>
  );
}
