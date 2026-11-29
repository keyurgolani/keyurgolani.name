'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { AppearanceCatalog, CatalogAxis } from '~/lib/studio/appearance';
import { SETTING_LABEL } from '~/lib/studio/labels';
import type { Selection } from '~/lib/studio/recipes';
import { Icon } from '../split/icons';
import { AXIS_LINES, AxisPicker } from '../split/pickers';
import { settingValue } from './dock';

// A setting's tray (Studio v1.1, §5.3.2): on desktop a panel rising from the dock over the
// stage's lower part, on a phone a bottom sheet; one at a time. Its header has the setting, its
// value, About behind ⓘ, Compare where it applies, and Close; under it the picker, opening on
// All, its family a menu and its cards named, a radio group with one Tab stop. Escape closes it,
// and focus goes back to the setting in the dock.

export interface TrayProps {
  readonly axis: CatalogAxis;
  readonly catalog: AppearanceCatalog;
  readonly value: string;
  readonly selection: Selection;
  readonly onPick: (value: string) => void;
  readonly onIntent?: (value: string | null) => void;
  readonly onClose: () => void;
  readonly onCompare?: () => void;
  readonly disabled?: boolean;
}

export function Tray({
  axis,
  catalog,
  value,
  selection,
  onPick,
  onIntent,
  onClose,
  onCompare,
  disabled = false,
}: TrayProps) {
  const ids = useId();
  const [about, setAbout] = useState(false);
  const tray = useRef<HTMLDivElement>(null);
  const label = SETTING_LABEL[axis];
  // Into the tray as it opens, at its checked option, the group's one Tab stop.
  useEffect(() => {
    const element = tray.current;
    if (!element) return;
    const checked = element.querySelector<HTMLInputElement>(
      '[role="radiogroup"] input:checked, [role="radiogroup"] [aria-checked="true"]',
    );
    (checked ?? element).focus({ preventScroll: true });
  }, [axis]);
  const close = () => {
    onClose();
    document
      .querySelector<HTMLButtonElement>(`[aria-controls="studio-tray-${axis}"]`)
      ?.focus({ preventScroll: true });
  };
  return (
    <div
      ref={tray}
      id={`studio-tray-${axis}`}
      className="studio-tray"
      data-axis={axis}
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${ids}-title`}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
      }}
    >
      <div className="studio-tray__head">
        <h2 id={`${ids}-title`} className="studio-tray__title">
          {label}
        </h2>
        <span className="studio-tray__value">{settingValue(catalog, axis, value)}</span>
        <span className="studio-tray__tools">
          <button
            type="button"
            className="studio-iconbutton studio-tray__about-toggle"
            aria-label={`About ${label}`}
            aria-expanded={about}
            aria-controls={`${ids}-about`}
            onClick={() => setAbout((now) => !now)}
          >
            <Icon name="info" />
          </button>
          {onCompare ? (
            <button type="button" className="studio-barbutton" onClick={onCompare}>
              <Icon name="compare" />
              Compare
            </button>
          ) : null}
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
      <p id={`${ids}-about`} className="studio-tray__about" hidden={!about}>
        {AXIS_LINES[axis]}
      </p>
      {/* A named scroll region with a Tab stop, so the keyboard scrolls it (WCAG 2.1.1). */}
      <div className="studio-tray__body" role="region" aria-label={`${label} options`} tabIndex={0}>
        <AxisPicker
          axis={axis}
          catalog={catalog}
          label={`${label} the site shows`}
          value={value}
          selection={selection}
          disabled={disabled}
          presentation="tray"
          about={about}
          unoffered={(fallback) => (
            <>
              This build doesn&apos;t offer it, so {fallback} shows in its place, and it blocks
              publishing.
            </>
          )}
          onChange={onPick}
          {...(onIntent ? { onIntent } : {})}
        />
      </div>
    </div>
  );
}
