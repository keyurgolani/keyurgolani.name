'use client';

import { useEffect, useId, useRef, useState, type RefObject } from 'react';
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

/**
 * The elements Tab stops on inside `root`, in order: shown, enabled, not taken out of the order,
 * and of a named radio group only its checked radio (else its first), as the browser walks them.
 */
function tabStops(root: HTMLElement): HTMLElement[] {
  const all = [
    ...root.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, summary, [tabindex]',
    ),
  ];
  return all.filter((element) => {
    if (element.tabIndex < 0 || element.matches(':disabled')) return false;
    if (element.getClientRects().length === 0) return false;
    if (element instanceof HTMLInputElement && element.type === 'radio' && element.name !== '') {
      const group = all.filter(
        (each): each is HTMLInputElement =>
          each instanceof HTMLInputElement && each.type === 'radio' && each.name === element.name,
      );
      const checked = group.find((each) => each.checked);
      return checked ? checked === element : group[0] === element;
    }
    return true;
  });
}

/**
 * A tray's light dismiss (Phase 4, B2): a tray is a non-modal popover, never a Tab trap.
 * - Focus landing on another element of the page, or on the preview's frame, closes it, and focus
 *   stays where it went (a click elsewhere, Shift+Tab back to the dock, the frame).
 * - Tab past its last stop closes it and puts focus back on its own setting, the control that
 *   opened it (WCAG 2.4.3, the quality gate's focus-return rule), so the next Tab goes on along
 *   the dock.
 * - Its own setting's button is left to its click, which toggles it. Focus that leaves the window,
 *   or falls to the body as the tray redraws a pick, lands nowhere, so the tray stays open.
 */
export function useLightDismiss(
  tray: RefObject<HTMLElement | null>,
  trayId: string,
  onClose: () => void,
): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const trigger = () =>
      document.querySelector<HTMLElement>(`[aria-controls="${trayId}"]`) ?? null;
    const back = () => {
      close.current();
      trigger()?.focus({ preventScroll: true });
    };
    const landed = (event: FocusEvent) => {
      const element = tray.current;
      const to = event.target;
      if (!element || !(to instanceof Element)) return;
      if (element.contains(to) || to.closest(`[aria-controls="${trayId}"]`)) return;
      close.current();
    };
    // Tab on the tray's last stop: back to its setting, in place of leaving the page's order.
    const key = (event: KeyboardEvent) => {
      const element = tray.current;
      if (event.key !== 'Tab' || event.shiftKey || event.defaultPrevented || !element) return;
      const stops = tabStops(element);
      if (event.target !== stops.at(-1) && !(stops.length === 0 && event.target === element)) {
        return;
      }
      event.preventDefault();
      back();
    };
    document.addEventListener('focusin', landed);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('focusin', landed);
      document.removeEventListener('keydown', key, true);
    };
  }, [tray, trayId]);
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
  useLightDismiss(tray, `studio-tray-${axis}`, onClose);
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
