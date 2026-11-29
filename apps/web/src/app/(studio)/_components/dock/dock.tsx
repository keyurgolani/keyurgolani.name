'use client';

import { optionNote, type AppearanceCatalog, type CatalogAxis } from '~/lib/studio/appearance';
import { DOCK_ORDER, SETTING_LABEL } from '~/lib/studio/labels';
import type { Selection } from '~/lib/studio/recipes';
import { Icon } from '../split/icons';

// The Look's dock (Studio v1.1, §5.3.1): Roll, the primary control; Looks; then the five
// settings in the owner's words, each with its current value, opening its tray, and its lock,
// which Roll and Looks keep. A floating bar at the bottom centre; on a phone, the bottom sheet's
// top row, Roll and Looks as two large buttons and the settings a scrolling row of chips.

export type DockOpen = CatalogAxis | 'looks' | null;

export interface DockProps {
  readonly catalog: AppearanceCatalog;
  readonly selection: Selection;
  readonly locks: ReadonlySet<CatalogAxis>;
  readonly onLock: (axis: CatalogAxis, locked: boolean) => void;
  readonly open: DockOpen;
  readonly onOpen: (next: DockOpen) => void;
  readonly roll: { readonly onRoll: () => void; readonly disabledReason: string | null };
  /** Whether the settings can change: a session that can't write sees them, held. */
  readonly disabled?: boolean;
  /** The phone's dock: Roll and Looks large, the settings a scrolling row. */
  readonly compact?: boolean;
}

/** What the dock calls `value` on `axis`: its option's name, a retired id's survivor's, or the fallback that renders. */
export function settingValue(catalog: AppearanceCatalog, axis: CatalogAxis, value: string): string {
  const note = optionNote(catalog, axis, value);
  if (note.option)
    return axis === 'displayMode' && note.option.id === 'high-contrast'
      ? 'Contrast'
      : note.option.name;
  // A value this build doesn't offer: what renders in its place, named as a value is.
  const entry = catalog.axes.find((each) => each.axis === axis);
  const instead = entry?.options.find((each) => each.id === entry.fallback);
  if (instead) return instead.name;
  return axis === 'variant' ? 'Fallback layout' : (entry?.fallback ?? value);
}

export function Dock({
  catalog,
  selection,
  locks,
  onLock,
  open,
  onOpen,
  roll,
  disabled = false,
  compact = false,
}: DockProps) {
  const toggle = (next: Exclude<DockOpen, null>) => onOpen(open === next ? null : next);
  return (
    <div className="studio-dock__bar" data-compact={compact ? '' : undefined}>
      <div className="studio-dock__whole">
        <button
          type="button"
          className="studio-barbutton studio-barbutton--primary studio-dock__roll"
          aria-disabled={roll.disabledReason || disabled ? true : undefined}
          aria-describedby={roll.disabledReason ? 'studio-dock-roll-why' : undefined}
          onClick={() => {
            if (!roll.disabledReason && !disabled) roll.onRoll();
          }}
        >
          <Icon name="shuffle" />
          Roll
        </button>
        {/* Why Roll is held, shown as its tip on focus or hover (§5.3.3), and its description. */}
        {roll.disabledReason ? (
          <span id="studio-dock-roll-why" className="studio-dock__why" role="tooltip">
            {roll.disabledReason}
          </span>
        ) : null}
        <button
          type="button"
          className="studio-barbutton studio-dock__looks"
          aria-expanded={open === 'looks'}
          aria-controls="studio-tray-looks"
          onClick={() => toggle('looks')}
        >
          <Icon name="recipe" />
          Looks
        </button>
      </div>
      <div
        className="studio-dock__settings"
        role="group"
        aria-label="Settings"
        {...(compact ? { tabIndex: 0 } : {})}
      >
        {DOCK_ORDER.filter((axis) => catalog.axes.some((entry) => entry.axis === axis)).map(
          (axis) => {
            const label = SETTING_LABEL[axis];
            const value = settingValue(catalog, axis, selection[axis]);
            const locked = locks.has(axis);
            return (
              <div key={axis} className="studio-dock__setting" data-axis={axis}>
                <button
                  type="button"
                  className="studio-dock__open"
                  aria-expanded={open === axis}
                  aria-controls={`studio-tray-${axis}`}
                  onClick={() => toggle(axis)}
                >
                  {/* Its name is what it shows, "Layout: Editorial Evidence" (WCAG 2.5.3). */}
                  <span className="studio-dock__label">
                    {label}
                    <span className="studio-visually-hidden">: </span>
                  </span>
                  <span className="studio-dock__value">{value}</span>
                </button>
                <button
                  type="button"
                  className="studio-iconbutton studio-dock__lock"
                  aria-label={`Lock ${label}`}
                  aria-pressed={locked}
                  title={locked ? `${label} is locked: Roll and Looks keep it` : `Lock ${label}`}
                  onClick={() => onLock(axis, !locked)}
                >
                  <Icon name={locked ? 'lock' : 'lockOpen'} />
                </button>
              </div>
            );
          },
        )}
      </div>
    </div>
  );
}
