'use client';

import { useEffect, useRef } from 'react';
import { modeFits } from '~/lib/demo/url-state';
import { optionNote, type AppearanceCatalog, type CatalogAxis } from '~/lib/studio/appearance';
import { offeredRecipes, withRecipe, type Selection } from '~/lib/studio/recipes';
import { schemeModesOf } from '~/lib/studio/roll';
import { Icon } from '../split/icons';
import { CompositionThumbnail, paletteOf, TypeSpecimen } from '../split/pickers';
import { settingValue } from './dock';
import { useLightDismiss } from './tray';

// Looks (Studio v1.1, §5.3.5): a gallery of whole looks. Your look first, marked current; the
// curated looks this build can show, whose scheme has the mode they name; and Roll a new look.
// Each card is drawn, never a live frame: the look's colours over its layout's tile, and its type
// still, with no font and no extra frame. A card shows its name; its line is behind focus or hover. Picking one
// sets every setting the owner hasn't locked.

export interface LooksTrayProps {
  readonly catalog: AppearanceCatalog;
  readonly selection: Selection;
  readonly locks: ReadonlySet<CatalogAxis>;
  readonly onApply: (next: Selection, name: string) => void;
  readonly onRoll: () => void;
  readonly rollDisabledReason?: string | null;
  readonly onClose: () => void;
  readonly disabled?: boolean;
}

/** A look's card: its palette over its layout's tile, and its type still, which loads no font. */
function LookCard({ catalog, selection }: { catalog: AppearanceCatalog; selection: Selection }) {
  const palette = paletteOf(catalog, selection);
  const type = optionNote(catalog, 'typography', selection.typography).option?.specimen ?? null;
  return (
    <span className="studio-look__art" aria-hidden="true">
      <CompositionThumbnail id={selection.variant} palette={palette} />
      <span className="studio-look__still">
        <TypeSpecimen specimen={type} lazy />
      </span>
    </span>
  );
}

export function LooksTray({
  catalog,
  selection,
  locks,
  onApply,
  onRoll,
  rollDisabledReason = null,
  onClose,
  disabled = false,
}: LooksTrayProps) {
  const tray = useRef<HTMLDivElement>(null);
  useLightDismiss(tray, 'studio-tray-looks', onClose);
  const modes = schemeModesOf(catalog);
  const looks = offeredRecipes(catalog, (each) =>
    modeFits(modes, each.colorScheme, each.displayMode),
  );
  useEffect(() => {
    tray.current
      ?.querySelector<HTMLElement>('[aria-current="true"]')
      ?.focus({ preventScroll: true });
  }, []);
  const close = () => {
    onClose();
    document
      .querySelector<HTMLButtonElement>('[aria-controls="studio-tray-looks"]')
      ?.focus({ preventScroll: true });
  };
  const line = (look: Selection) =>
    (['variant', 'colorScheme', 'typography'] as const)
      .map((axis) => settingValue(catalog, axis, look[axis]))
      .join(', ');
  return (
    <div
      ref={tray}
      id="studio-tray-looks"
      className="studio-tray studio-tray--looks"
      role="dialog"
      aria-modal="false"
      aria-labelledby="studio-tray-looks-title"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
      }}
    >
      <div className="studio-tray__head">
        <h2 id="studio-tray-looks-title" className="studio-tray__title">
          Looks
        </h2>
        <span className="studio-tray__tools">
          <button
            type="button"
            className="studio-iconbutton studio-tray__close"
            aria-label="Close"
            onClick={close}
          >
            <Icon name="chevD" />
          </button>
        </span>
      </div>
      <div className="studio-tray__body" role="region" aria-label="Looks to apply" tabIndex={0}>
        <ul className="studio-looks" aria-label="Looks">
          <li>
            <button
              type="button"
              className="studio-look"
              aria-current="true"
              title={line(selection)}
              onClick={close}
            >
              <LookCard catalog={catalog} selection={selection} />
              <span className="studio-look__name">Your look</span>
            </button>
          </li>
          {looks.map((look) => {
            const next = withRecipe(selection, look, locks);
            return (
              <li key={look.id}>
                <button
                  type="button"
                  className="studio-look"
                  title={look.description}
                  aria-disabled={disabled ? true : undefined}
                  onClick={() => {
                    if (!disabled) onApply(next, look.name);
                  }}
                >
                  <LookCard catalog={catalog} selection={next} />
                  <span className="studio-look__name">{look.name}</span>
                </button>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              className="studio-look studio-look--roll"
              aria-disabled={rollDisabledReason || disabled ? true : undefined}
              title={rollDisabledReason ?? 'A new whole look, keeping what you locked'}
              onClick={() => {
                if (!rollDisabledReason && !disabled) onRoll();
              }}
            >
              <span className="studio-look__art studio-look__art--roll" aria-hidden="true">
                <Icon name="shuffle" />
              </span>
              <span className="studio-look__name">Roll a new look</span>
            </button>
          </li>
        </ul>
      </div>
    </div>
  );
}
