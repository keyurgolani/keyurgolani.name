'use client';

import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { Icon } from '../split/icons';

// More (⋯) in the dock shell's top bar (Studio v1.1, §5.1): Visitors can change, Reduced motion,
// Open full window, Checks and the page menu, and on a phone what the bar moves into it, Sign
// out among them. It's a <details>, so it opens without JavaScript and Sign out's form post is
// reachable before the shell hydrates (row 88c-RC2). With script, Escape and a click elsewhere
// close it, and an item closes it as it acts.

export interface MoreItem {
  readonly id: string;
  readonly label: string;
  /** What choosing it does; the menu closes first. */
  readonly onSelect?: () => void;
  /** A link, for what is a page of its own. */
  readonly href?: string;
  /** Anything else, drawn as it is: a form, a segmented control. */
  readonly content?: ReactNode;
  /** Whether it's pressed, for an item that is a toggle. */
  readonly pressed?: boolean;
  /** Whether it can't act now, as Undo with nothing to undo. */
  readonly disabled?: boolean;
  /**
   * A line under it that says why it is as it is, its label left the same in every condition
   * (Phase 4, B4a: the inventory cell), as Reduced motion's "Your system asks for it.": the next
   * list item, which describes its button.
   */
  readonly note?: string;
}

export function MoreMenu({
  items,
  label = 'More',
}: {
  items: readonly MoreItem[];
  label?: string;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => {
    if (menu.current) menu.current.open = false;
  };
  useEffect(() => {
    const element = menu.current;
    if (!element) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !element.open) return;
      element.open = false;
      element.querySelector('summary')?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (element.open && !element.contains(event.target as Node)) element.open = false;
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, []);
  return (
    <details ref={menu} className="studio-more">
      <summary className="studio-iconbutton studio-iconbutton--bar studio-more__summary">
        <Icon name="more" />
        <span className="studio-visually-hidden">{label}</span>
      </summary>
      <div className="studio-more__panel">
        <ul className="studio-more__list">
          {items.map((item) => (
            <Fragment key={item.id}>
              <li className="studio-more__item" data-item={item.id}>
                {item.content ??
                  (item.href ? (
                    <a className="studio-menu__item" href={item.href} onClick={close}>
                      {item.label}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="studio-menu__item"
                      aria-pressed={item.pressed}
                      aria-disabled={item.disabled ? true : undefined}
                      {...(item.note ? { 'aria-describedby': `studio-more-note-${item.id}` } : {})}
                      onClick={() => {
                        if (item.disabled) return;
                        close();
                        item.onSelect?.();
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
              </li>
              {/* The note is the next list item, not words in this one: the item reads as its
                  label alone whether the note shows or not (B4a: the inventory cell). */}
              {item.note && !item.content && !item.href ? (
                <li id={`studio-more-note-${item.id}`} className="studio-more__note">
                  {item.note}
                </li>
              ) : null}
            </Fragment>
          ))}
        </ul>
      </div>
    </details>
  );
}
