'use client';

import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { viewportLabel, VIEWPORTS, type Viewport } from '~/lib/preview-frame';
import { SETTLE_MS } from '~/lib/studio/preview-scheduler';
import { Icon } from './icons';

// Studio's shared bar pieces (owner direction, 2026-10-25; Studio v1.1): the phone media query,
// the platform's Undo shortcut, a media query hook, the room an element has inside it, Undo and
// Redo, Studio's mark, the device widths, and the segmented controls and radio groups every
// picker and bar draws with. The split workspace these first served is gone (v1.1 Phase 2):
// the dock shell and Demo use these.

//   separator, the preview's toolbar, then its frame.

/** Studio at a phone's width, or under 30rem of height as a phone on its side (P1-3): the rail a bottom sheet, a preview on the mobile preset. */
// Short of 48rem by 30rem and of 1024 by 600 CSS px both, so a desktop window at 200% text keeps
// the rail (studio.css says the same).
export const PHONE_STUDIO =
  '(max-width: 47.99rem) and (max-width: 1023.98px), (max-height: 29.99rem) and (max-height: 599.98px)';

/** A phone's sheet too short for its head and its strip both, as a phone on its side. */
const subscribeToNothing = () => () => {};

/** This browser's platform, for the shortcut Undo shows: empty on the server. */
export function usePlatform(): string {
  return useSyncExternalStore(
    subscribeToNothing,
    () => navigator.platform,
    () => '',
  );
}

/** Whether the window matches `query`: false on the server. */
export function useMatchesMedia(query: string): boolean {
  return useSyncExternalStore(
    (change) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', change);
      return () => list.removeEventListener('change', change);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * A CSS length in pixels: px as it is, rem by the root's font size, em by the
 * element's own. A custom property comes back from getComputedStyle as it was
 * written, so "2.75rem" has to be resolved here, not read as 2.75 pixels.
 */
export function cssLength(value: string, rootPx: number, ownPx: number): number {
  const text = value.trim();
  const amount = Number.parseFloat(text);
  if (!Number.isFinite(amount)) return 0;
  if (text.endsWith('rem')) return amount * rootPx;
  if (text.endsWith('em')) return amount * ownPx;
  return amount;
}

/** The room inside `element`'s padding, which a contained frame fits. */
export function innerSize(element: HTMLElement): { width: number; height: number } {
  const style = getComputedStyle(element);
  const px = (value: string) => Number.parseFloat(value) || 0;
  const rootPx = px(getComputedStyle(document.documentElement).fontSize) || 16;
  // A room may hold back height for what sits with the frame, such as the bar over it,
  // or, when that bar is the split's and has wrapped, the bar as it measures and its gap.
  const declared = cssLength(
    style.getPropertyValue('--studio-fit-reserve'),
    rootPx,
    px(style.fontSize),
  );
  const bar = element.querySelector<HTMLElement>(
    ':scope > .studio-dock-shell__group > .studio-dock-shell__tools',
  );
  const group = bar?.parentElement;
  const measured =
    bar && group ? bar.getBoundingClientRect().height + px(getComputedStyle(group).rowGap) : 0;
  const reserve = Math.max(declared, measured);
  return {
    width: element.clientWidth - px(style.paddingLeft) - px(style.paddingRight),
    height: element.clientHeight - px(style.paddingTop) - px(style.paddingBottom) - reserve,
  };
}

/** Undo and redo, with their real disabled states. */
export function HistoryButtons({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  shortcut,
}: {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  /** Undo's shortcut as this platform writes it: "⌘Z" or "Ctrl+Z". */
  readonly shortcut: string;
}) {
  return (
    <span className="studio-dock-shell__undo">
      <button
        type="button"
        className="studio-iconbutton studio-iconbutton--bar"
        aria-label="Undo"
        aria-keyshortcuts={shortcut === '⌘Z' ? 'Meta+Z' : 'Control+Z'}
        title="Undo"
        disabled={!canUndo}
        onClick={onUndo}
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        className="studio-iconbutton studio-iconbutton--bar"
        aria-label="Redo"
        aria-keyshortcuts={shortcut === '⌘Z' ? 'Meta+Shift+Z' : 'Control+Y'}
        title="Redo"
        disabled={!canRedo}
        onClick={onRedo}
      >
        <Icon name="redo" />
      </button>
    </span>
  );
}

/** Studio's name in the top bar, the view's one h1, with a tag: Demo, or the site it edits. */
/**
 * The name, whole: "Portfolio Studio", or where the bar has no room for both words (a phone at
 * large text), "Studio", its first word kept for assistive technology, so the heading's name is
 * always the whole one and what shows is always a whole word (P0-1).
 */
const STUDIO_NAME = (
  <>
    <span className="studio-mark__first">Portfolio </span>Studio
  </>
);

export function StudioMark({
  tag,
  site = false,
  home,
}: {
  readonly tag?: string;
  /** Whether the tag names the site, which reads as quiet text. */
  readonly site?: boolean;
  /**
   * Where the name leads, as a home link: Demo Studio's Appearance, its first task, and from
   * Content the way back there. Marked as the page while it is the page.
   */
  readonly home?: { readonly href: string; readonly current: boolean };
}) {
  return (
    <span className="studio-mark">
      <Icon name="mark" className="studio-mark__glyph" />
      <h1 className="studio-mark__name">
        {home ? (
          <a
            className="studio-mark__home"
            href={home.href}
            aria-current={home.current ? 'page' : undefined}
          >
            {STUDIO_NAME}
          </a>
        ) : (
          STUDIO_NAME
        )}
      </h1>
      {tag ? (
        <span className={site ? 'studio-mark__tag studio-mark__tag--site' : 'studio-mark__tag'}>
          {tag}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The bar's device widths: #7's viewport presets, each its true width,
 * the one in use pressed, as one APG radio group. Each shows its device and
 * its width, the width dropping below 80rem.
 */
export function DeviceWidths({
  value,
  onChange,
}: {
  readonly value: Viewport['id'];
  readonly onChange: (id: Viewport['id']) => void;
}) {
  const glyph = { desktop: 'desktop', tablet: 'tablet', mobile: 'phone' } as const;
  return (
    <Segmented
      label="Device width"
      className="studio-dock-shell__widths"
      value={value}
      options={VIEWPORTS.map((each) => ({
        id: each.id,
        label: (
          <>
            <Icon name={glyph[each.id as keyof typeof glyph] ?? 'desktop'} />
            <span className="studio-dock-shell__width-label">{each.width}</span>
          </>
        ),
        name: viewportLabel(each),
      }))}
      onChange={(id) => onChange(id as Viewport['id'])}
    />
  );
}

/** One option of a segmented control or a picker: its id, its visible label, and its full name. */
export interface ChoiceOption {
  readonly id: string;
  readonly label: ReactNode;
  /** Its accessible name, when its label alone doesn't say it. */
  readonly name?: string;
  readonly disabled?: boolean;
  /** Why it's off, when it is: its tooltip, and part of its name. */
  readonly reason?: string;
  /** What it is beyond its name, which its radio reads as its description (aria-describedby). */
  readonly description?: string;
  /**
   * A head the group shows before it, such as the typography picker's "Web fonts 8": plain
   * text, no role, so the radio group owns only its radios.
   */
  readonly head?: ReactNode;
}

/**
 * The next enabled option from `index` by `step`, wrapping at the ends, as
 * an APG radio group's arrows move: Home and End go to the first and last.
 */
export function nextChoice(
  options: readonly { readonly disabled?: boolean }[],
  index: number,
  key: string,
): number | null {
  const count = options.length;
  if (count === 0) return null;
  const enabled = (at: number) => !options[at]?.disabled;
  const scan = (from: number, step: number) => {
    for (let moved = 1; moved <= count; moved += 1) {
      const at = (((from + step * moved) % count) + count) % count;
      if (enabled(at)) return at;
    }
    return null;
  };
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return scan(index, 1);
    case 'ArrowLeft':
    case 'ArrowUp':
      return scan(index, -1);
    case 'Home':
      return scan(-1, 1);
    case 'End':
      return scan(count, -1);
    default:
      return null;
  }
}

/**
 * A native radio group (the Studio mockup's pickers): a hidden radio input
 * inside each option's label, its specimen, under a radiogroup named for its
 * axis. The browser gives it one Tab stop, the checked option's, and arrows
 * that move and select, wrapping. Each instance's inputs share a name from
 * useId, so two pickers of one axis, the rail's and the sheet's, never join
 * one group (round 1's bug). Selected and focused look different
 * (studio.css), and a check glyph backs the selection up, so it's never
 * colour alone. `render` draws an option's specimen; without it, its label.
 */
export function RadioChoices({
  label,
  labelledBy,
  className,
  value,
  options,
  onChange,
  render,
  disabled,
  caption,
  reason,
  onIntent,
  layout,
  after,
}: {
  /** A short caption before the options, which the group's own name already says. */
  readonly caption?: string;
  /** Why the whole group is off, when it is: its tooltip and its description. */
  readonly reason?: string;
  /**
   * Hears what a mouse points at, to preview it before a click (the dossier's
   * ST4), and null as it leaves, on Escape, or once a choice is made. Touch
   * never previews: a tap commits.
   */
  readonly onIntent?: (id: string | null) => void;
  readonly label?: string;
  readonly labelledBy?: string;
  readonly className?: string;
  readonly value: string;
  readonly options: readonly ChoiceOption[];
  readonly onChange: (id: string) => void;
  readonly render?: (option: ChoiceOption, checked: boolean) => ReactNode;
  readonly disabled?: boolean;
  /**
   * Arranges the options' labels, by id, inside the group, as the composition picker's grid
   * and the schemes' runs do; without it they run in order. Nothing but its options goes in
   * the group, so its one Tab stop is the checked radio and Tab leaves it in one press (the
   * APG radio group): a control, as Compare compositions, goes in `after`.
   */
  readonly layout?: (labels: ReadonlyMap<string, ReactNode>) => ReactNode;
  /**
   * What follows the group, outside it, with the same labels by id: a picker's own controls,
   * and options it holds off behind a disclosure of their own, as the compositions in
   * progress, so the disclosure is a Tab stop after the group's, never one inside it.
   */
  readonly after?: (labels: ReadonlyMap<string, ReactNode>) => ReactNode;
}) {
  const name = useId();
  const why = disabled && reason ? reason : null;
  const labels = new Map<string, ReactNode>();
  // A preview by pointing never outlives the group's being in sight: it ends as the group
  // unmounts, and as the panel holding it closes, by keyboard too, where no pointer leaves.
  const groupRef = useRef<HTMLDivElement>(null);
  const intentRef = useRef(onIntent);
  useEffect(() => {
    intentRef.current = onIntent;
  });
  useEffect(() => {
    const fold = groupRef.current?.closest('details');
    const closed = () => {
      if (fold && !fold.open) intentRef.current?.(null);
    };
    fold?.addEventListener('toggle', closed);
    return () => {
      fold?.removeEventListener('toggle', closed);
      intentRef.current?.(null);
    };
  }, []);
  const group = (
    <div
      ref={groupRef}
      role="radiogroup"
      className={['studio-choices', className].filter(Boolean).join(' ')}
      {...(labelledBy ? { 'aria-labelledby': labelledBy } : { 'aria-label': label })}
      aria-disabled={disabled ? true : undefined}
      {...(why ? { title: why, 'aria-describedby': `${name}-why` } : {})}
      {...(onIntent && !disabled
        ? {
            onPointerLeave: () => onIntent(null),
            onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => {
              if (event.key === 'Escape') onIntent(null);
            },
          }
        : {})}
    >
      {why ? (
        <span id={`${name}-why`} className="studio-visually-hidden">
          {why}
        </span>
      ) : null}
      {caption ? (
        <span className="studio-segmented__caption" aria-hidden="true">
          {caption}
        </span>
      ) : null}
      {(() => {
        const list = options.map((option, at) => {
          const checked = option.id === value;
          const off = option.disabled && option.reason ? option.reason : null;
          const described = option.description ? `${name}-${at}-about` : null;
          const choice = (
            <label
              key={option.id}
              className="studio-choice"
              data-option={option.id}
              {...(off ? { title: off } : {})}
              {...(onIntent && !disabled && !option.disabled
                ? {
                    // Pointing at the one already chosen previews nothing: the frame shows it,
                    // so no "Previewing" line says otherwise, and focus, which only reaches
                    // the checked one by Tab, shows what hover does (hover parity).
                    onPointerEnter: (event: ReactPointerEvent<HTMLLabelElement>) => {
                      if (event.pointerType === 'mouse') onIntent(checked ? null : option.id);
                    },
                  }
                : {})}
            >
              <input
                type="radio"
                className="studio-choice__input"
                name={name}
                value={option.id}
                checked={checked}
                disabled={disabled || option.disabled}
                aria-label={
                  off
                    ? `${option.name ?? (typeof option.label === 'string' ? option.label : option.id)}, ${off.toLowerCase()}`
                    : option.name
                }
                {...(described ? { 'aria-describedby': described } : {})}
                onChange={() => {
                  onIntent?.(null);
                  onChange(option.id);
                }}
              />
              {described ? (
                <span id={described} className="studio-visually-hidden">
                  {option.description}
                </span>
              ) : null}
              {render ? render(option, checked) : option.label}
            </label>
          );
          return option.head ? (
            <Fragment key={option.id}>
              <div className="studio-choices__head">{option.head}</div>
              {choice}
            </Fragment>
          ) : (
            choice
          );
        });
        options.forEach((option, at) => labels.set(option.id, list[at]));
        return layout ? layout(labels) : list;
      })()}
    </div>
  );
  return after ? (
    <>
      {group}
      {after(labels)}
    </>
  ) : (
    group
  );
}

/** A segmented control: a radio group of two to five short text options, one click per change. */
export function Segmented(props: {
  readonly label: string;
  readonly className?: string;
  readonly value: string;
  readonly options: readonly ChoiceOption[];
  readonly onChange: (id: string) => void;
  readonly disabled?: boolean;
  /** A short caption inside the control, before its options, such as "Motion". */
  readonly caption?: string;
  /** Why the whole control is off, when it is. */
  readonly reason?: string;
  /** Hears what a mouse points at, as RadioChoices' onIntent. */
  readonly onIntent?: (id: string | null) => void;
}) {
  return (
    <RadioChoices
      {...props}
      className={['studio-segmented', props.className].filter(Boolean).join(' ')}
    />
  );
}

// How long a run of changes pauses before a frame that has to load again takes the last of
// them, which the preview scheduler's module holds so the perf sweep reads the same value.
export { SETTLE_MS };

/**
 * `value`, once it has held for `delay` milliseconds: the first value at
 * once, then each that holds. For the frames a change has to reload, so a
 * run of picks reloads once; a frame that takes a change over its channel
 * takes it at once instead.
 */
export function useSettled<T>(value: T, delay: number = SETTLE_MS): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(value, settled)) return;
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay, settled]);
  return settled;
}
