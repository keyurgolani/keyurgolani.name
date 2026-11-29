'use client';

import { useEffect, useRef } from 'react';
import type { CatalogAxis, VisitorControl } from '~/lib/studio/appearance';
import { DOCK_ORDER, SETTING_LABEL } from '~/lib/studio/labels';

// Visitors can change (Studio v1.1, §5.3.6): one setting under More, in place of a switch on each
// axis. The five settings with a switch each, on when visitors may pick their own: exactly the
// site's visitorControls, saved as any other change is. Owner only; Roll and Looks never touch it.

export function VisitorsPanel({
  open,
  controls,
  disabled = false,
  onChange,
  onClose,
}: {
  open: boolean;
  controls: Readonly<Record<CatalogAxis, VisitorControl>>;
  disabled?: boolean;
  onChange: (axis: CatalogAxis, control: VisitorControl) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className="studio-dialog studio-visitors"
      aria-labelledby="studio-visitors-heading"
      onClose={onClose}
    >
      <h2 id="studio-visitors-heading">Visitors can change</h2>
      <p className="studio-visitors__lede">
        Turn one on and visitors can pick their own, from the site&apos;s appearance menu. Off,
        everyone sees yours.
      </p>
      <ul className="studio-visitors__list">
        {DOCK_ORDER.map((axis) => {
          const on = controls[axis] === 'selectable';
          return (
            <li key={axis}>
              <button
                type="button"
                role="switch"
                className="studio-switch"
                data-axis={axis}
                aria-checked={on}
                aria-disabled={disabled ? true : undefined}
                onClick={() => {
                  if (!disabled) onChange(axis, on ? 'locked' : 'selectable');
                }}
              >
                <span className="studio-switch__text">
                  <span className="studio-switch__name">{SETTING_LABEL[axis]}</span>
                </span>
                <span className="studio-switch__track" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="studio-dialog__actions">
        <button type="button" className="studio-barbutton" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  );
}
