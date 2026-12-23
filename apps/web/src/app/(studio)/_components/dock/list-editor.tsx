'use client';

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import {
  shapeAt,
  type ContentShape,
  type RefTarget,
  type Shape,
  type ShapeField,
} from '~/lib/studio/content-shape';
import type { SourceDocument } from '~/lib/studio/documents';
import type { DrawerList } from '~/lib/studio/drawer';
import {
  addItem,
  addRecord,
  insertItem,
  moveItem,
  offPage,
  stepItem,
  namesItsId,
  referrerLine,
  referrers,
  refChoices,
  removeItem,
  renameId,
  rowSummary,
  setTitle,
  setValue,
  type ListEdit,
} from '~/lib/studio/list-edits';
import { recordAt, rowFields, valueAt } from '~/lib/studio/list-rows';
import { Icon } from '../split/icons';

// One editor for every list in the portfolio (Studio v1.1, §5.4.5), built from the content
// schema's description, at every depth. A text list is one line per item: Enter adds the next
// line, Backspace on an empty one removes it. A reference list shows the items it names by title,
// never by id, and adds from a chooser of the items not listed, so it can't name one that doesn't
// exist; a section's reference list opens the record each row names, in place, and its chooser
// can make a new one. An item list's rows are one-line summaries; opening one shows its fields,
// the most-used first and the rest under More fields, a list inside it this editor again. Every
// row has Move up, Move down and Remove, buttons named for the item, and a drag handle for a
// pointer alone, since the buttons are the keyboard's way. Remove asks nothing, unless other lists
// point at the item: then the row says so, with Remove anyway. Each add, remove, move or field is
// one edit of the document's text, its comments kept. It imports nothing of the owner's adapter
// or transport, so Demo renders it too.

/** What a reference names, as a chooser says one. */
const TARGET_WORDS: Readonly<Record<RefTarget, string>> = {
  work: 'work',
  evidence: 'piece of evidence',
  chronology: 'chronology entry',
};

/** What a reference names, as a chooser says there are none. */
const TARGET_NONE: Readonly<Record<RefTarget, string>> = {
  work: 'There are no works yet',
  evidence: "There's no evidence yet",
  chronology: 'There are no chronology entries yet',
};

/** Where each kind of record lives, and how a line about who points at one names it. */
const RECORD_LISTS: Readonly<
  Record<string, { to: RefTarget; what: 'work' | 'evidence' | 'chronology entry' }>
> = {
  '/works': { to: 'work', what: 'work' },
  '/evidence': { to: 'evidence', what: 'evidence' },
  '/chronology': { to: 'chronology', what: 'chronology entry' },
};
const RECORD_HOME: Readonly<Record<RefTarget, string>> = {
  work: '/works',
  evidence: '/evidence',
  chronology: '/chronology',
};

/** The chooser's value for a new record: never an id, which is lower-case letters and digits. */
const NEW_RECORD = '+new';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The id a field's pointer becomes, as a control's id. */
const idFor = (pointer: string) =>
  `studio-field-${pointer.slice(1).replace(/[^A-Za-z0-9_-]/g, '-')}`;

/** What the drawer shares with every editor in an entry: open rows, their findings' counts, the shapes. */
export interface ListRows {
  readonly content: ContentShape | null;
  /** The rows open, by pointer. */
  readonly open: ReadonlySet<string>;
  readonly setOpen: (row: string, open: boolean) => void;
  /** Open rows follow their items: each index in `list` mapped, or null when it's gone. */
  readonly remap: (list: string, map: (index: number) => number | null) => void;
  /** Findings in each row, a row counting those nested inside it. */
  readonly findingCounts: ReadonlyMap<string, number>;
  /** A list edit the text couldn't take, said where the owner sees it (the review's M3). */
  readonly refused: (message: string) => void;
}

export const ListRowsContext = createContext<ListRows>({
  content: null,
  open: new Set(),
  setOpen: () => {},
  remap: () => {},
  findingCounts: new Map(),
  refused: () => {},
});

/** Which control of which row takes focus once the edit it follows has rendered. */
interface Landing {
  readonly index: number;
  readonly control: 'line' | 'up' | 'down' | 'remove' | 'add' | 'field' | 'open' | 'keep';
  /** For a line: its caret at the end, as Backspace leaves it. */
  readonly end?: boolean;
}

/** A landing as it waits: for a commit of this list after it was set, and its edit's text. */
interface Waiting extends Landing {
  /** This list's commits when the landing was set. */
  readonly after: number;
  /** For an edit of the document, the text it sent: a commit holding other text didn't take it. */
  readonly sent?: string;
}

/** Each index after a move from `from` to `to`. */
const moved = (from: number, to: number) => (index: number) => {
  if (index === from) return to;
  if (from < to && index > from && index <= to) return index - 1;
  if (to < from && index >= to && index < from) return index + 1;
  return index;
};

/** Each index after the item at `gone` goes. */
const removed = (gone: number) => (index: number) =>
  index === gone ? null : index > gone ? index - 1 : index;

type Edit = {
  /** The portfolio document as text, which every edit changes. */
  document: SourceDocument;
  /** The same document, read. */
  data: unknown;
  readOnly: boolean;
  /** A text edit; `step` when it's a whole Undo step at once: a list's add, remove or move. */
  onEdit: (sourceText: string, step?: boolean) => void;
};

type Props = Edit & {
  /** The list's place in the document, whether or not the document holds it yet. */
  pointer: string;
  label: string;
  /** The list's shape: what its items are. */
  shape: Extract<Shape, { kind: 'list' }>;
  /** Its legend repeats the heading above it (Works under Works): for a reader alone (M9). */
  quiet?: boolean;
};

export function ListEditor({
  document,
  data,
  pointer,
  label,
  shape,
  readOnly,
  onEdit,
  quiet = false,
}: Props) {
  const ids = useId();
  const rows = useContext(ListRowsContext);
  const root = useRef<HTMLFieldSetElement | null>(null);
  const landing = useRef<Waiting | null>(null);
  // This list's commits, counted as each commits, before any effect runs after it.
  const commits = useRef(0);
  const dragged = useRef<number | null>(null);
  // A row whose item other lists point at, asking before it goes.
  const [asking, setAsking] = useState<{ index: number; line: string } | null>(null);
  const value = valueAt(data, pointer);
  const items: readonly unknown[] = Array.isArray(value) ? value : [];
  const of = shape.of;
  const to = of.kind === 'ref' ? of.to : null;
  // A section's records: each row opens the record it names, and the chooser makes new ones.
  const sectionRecords = to !== null && /^\/sections\/\d+\/items$/.test(pointer);
  const recordShape =
    sectionRecords && rows.content ? shapeAt(rows.content, data, `${RECORD_HOME[to!]}/0`) : null;
  const records = RECORD_LISTS[pointer];
  const choices = to ? refChoices(data, to) : [];
  const titleOf = (id: unknown) =>
    choices.find((choice) => choice.id === id)?.title ??
    `No ${to ? TARGET_WORDS[to] : 'item'} named ${String(id)}`;

  /** Where focus goes once this list commits again: once its edit, `sent`, is in the page. */
  const land = (next: Landing | null, sent?: string) => {
    landing.current = next && { ...next, after: commits.current, sent };
  };
  useLayoutEffect(() => {
    commits.current += 1;
  });
  // Focus follows the edit: the moved item's button, the next line, the row after a removal, a
  // new row's first field. Each looks in this list's own rows, never a list inside one.
  useEffect(() => {
    const next = landing.current;
    const fieldset = root.current;
    if (!next || !fieldset) return;
    // The effects of a commit from before the landing: React runs them as the edit's own render
    // starts, when input comes in before they've run, as on a busy machine. That commit's rows
    // are the old ones, so the landing waits for the next.
    if (commits.current === next.after) return;
    landing.current = null;
    // An edit the page didn't take, or one another edit overtook: focus stays where it is, never
    // moved later, when the reader has gone on.
    if (next.sent !== undefined && document.sourceText !== next.sent) return;
    const own = (selector: string) => fieldset.querySelector<HTMLElement>(selector);
    const add = () => own(':scope > [data-control="add"]');
    const row = own(`:scope > .studio-list__rows > [data-item="${next.index}"]`);
    const target =
      next.control === 'add'
        ? add()
        : !row
          ? add()
          : next.control === 'field'
            ? row.querySelector<HTMLElement>(
                ':scope > .studio-list__item :is(input, textarea, select)',
              )
            : next.control === 'keep'
              ? row.querySelector<HTMLElement>(
                  ':scope > .studio-list__notice [data-control="keep"]',
                )
              : next.control === 'line' || next.control === 'open'
                ? row.querySelector<HTMLElement>(`:scope > [data-control="${next.control}"]`)
                : row.querySelector<HTMLElement>(
                    `:scope > .studio-list__controls > [data-control="${next.control}"]`,
                  );
    if (!target) return;
    target.focus();
    if (next.end && target instanceof HTMLInputElement)
      target.setSelectionRange(target.value.length, target.value.length);
  });

  /**
   * An edit of the list: a whole Undo step, unless it's a line typed (`step` false). One the text
   * can't take is said, with Edit as file, never dropped without a word (the review's M3).
   */
  const apply = (edit: ListEdit, next: Landing | null, step = true) => {
    if (!edit.ok) {
      rows.refused(edit.message);
      return false;
    }
    if (edit.sourceText === document.sourceText) return false;
    land(next, edit.sourceText);
    onEdit(edit.sourceText, step);
    return true;
  };
  const at = (index: number) => `${pointer}/${index}`;
  /** A drag: moves an item to `index`, focus staying put. */
  const move = (from: number, index: number) => {
    if (readOnly || index < 0 || index >= items.length || from === index) return;
    if (apply(moveItem(document, pointer, from, index), null)) {
      rows.remap(pointer, moved(from, index));
      setAsking(null);
    }
  };
  /**
   * Move up or Move down: one step, focus following the item to `control`. Next to a divider the
   * item crosses it alone and keeps its index (§5.4.5 call 13, amended).
   */
  const step = (from: number, by: -1 | 1, control: Landing['control']) => {
    if (readOnly || from + by < 0 || from + by >= items.length) return;
    const edit = stepItem(document, pointer, from, by);
    const index = edit.ok ? Number(edit.pointer.slice(edit.pointer.lastIndexOf('/') + 1)) : from;
    if (apply(edit, { index, control })) {
      rows.remap(pointer, moved(from, index));
      setAsking(null);
    }
  };
  const removeNow = (index: number) => {
    const left = items.length - 1;
    const done = apply(
      removeItem(document, at(index)),
      left === 0
        ? { index: 0, control: 'add' }
        : { index: Math.min(index, left - 1), control: 'remove' },
    );
    if (done) {
      rows.remap(pointer, removed(index));
      setAsking(null);
    }
  };
  const remove = (index: number) => {
    if (readOnly) return;
    // A record other lists point at says so first (§5.4.5): the findings flag what's left after.
    const item = items[index];
    const id = isRecord(item) && typeof item.id === 'string' ? item.id : null;
    const found = records && id ? referrers(data, id) : [];
    if (records && found.length > 0) {
      land({ index, control: 'keep' });
      setAsking({ index, line: referrerLine(found, records.what) });
      return;
    }
    removeNow(index);
  };
  const add = () => {
    if (readOnly) return;
    const index = items.length;
    if (of.kind === 'text') {
      apply(addItem(document, pointer, of, data), { index, control: 'line' });
      return;
    }
    if (apply(addItem(document, pointer, of, data), { index, control: 'field' }))
      rows.setOpen(at(index), true);
  };
  const choose = (id: string) => {
    if (readOnly || id === '' || !to) return;
    const index = items.length;
    if (id === NEW_RECORD) {
      if (!recordShape) return;
      if (
        apply(addRecord(document, pointer, RECORD_HOME[to], recordShape, data), {
          index,
          control: 'field',
        })
      )
        rows.setOpen(at(index), true);
      return;
    }
    apply(addItem(document, pointer, of, data, id), { index, control: 'add' });
  };

  const nameOf = (item: unknown, index: number): string => {
    if (to) return titleOf(item);
    const summary = rowSummary(item);
    if (summary !== '') return summary;
    return of.kind === 'text' ? `line ${index + 1}` : `${label} ${index + 1}`;
  };

  const lineKeys = (index: number, line: string) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (readOnly || event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      apply(insertItem(document, pointer, index + 1, of, data), {
        index: index + 1,
        control: 'line',
      });
    } else if (event.key === 'Backspace' && line === '') {
      event.preventDefault();
      apply(
        removeItem(document, at(index)),
        index > 0
          ? { index: index - 1, control: 'line', end: true }
          : items.length > 1
            ? { index: 0, control: 'line' }
            : { index: 0, control: 'add' },
      );
    }
  };

  const drop = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    const from = dragged.current;
    dragged.current = null;
    if (from === null) return;
    event.preventDefault();
    event.stopPropagation();
    move(from, index);
  };

  const listed = new Set(items.filter((item): item is string => typeof item === 'string'));
  const offered = choices.filter((choice) => !listed.has(choice.id));
  const legend = `${ids}-legend`;

  return (
    <fieldset
      ref={root}
      className="studio-list"
      data-pointer={pointer}
      data-list={of.kind === 'text' ? 'text' : to ? 'reference' : 'item'}
      aria-labelledby={legend}
    >
      <legend
        id={legend}
        className={quiet ? 'studio-visually-hidden' : 'studio-label studio-list__label'}
      >
        {label}
      </legend>
      {items.length > 0 ? (
        <ol className="studio-list__rows">
          {items.map((item, index) => {
            const name = nameOf(item, index);
            const line = typeof item === 'string' ? item : '';
            const row = at(index);
            const record = sectionRecords ? recordAt(data, pointer, item) : null;
            const opens = of.kind === 'object' || record !== null;
            const open = opens && rows.open.has(row);
            const found = rows.findingCounts.get(row) ?? 0;
            const body = `${ids}-row-${index}`;
            return (
              <li
                // Rows are places in the list: an item moved is another row's now.
                key={index}
                className="studio-list__row"
                data-item={index}
                data-pointer={row}
                data-open={open ? '' : undefined}
                onDragOver={(event) => {
                  if (dragged.current !== null) event.preventDefault();
                }}
                onDrop={drop(index)}
              >
                <span
                  className="studio-list__handle"
                  aria-hidden="true"
                  draggable={!readOnly}
                  onDragStart={(event) => {
                    event.stopPropagation();
                    dragged.current = index;
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', name);
                    const li = event.currentTarget.closest('li');
                    if (li) event.dataTransfer.setDragImage(li, 16, 16);
                  }}
                  onDragEnd={() => {
                    dragged.current = null;
                  }}
                >
                  <Icon name="grip" />
                </span>
                {of.kind === 'text' ? (
                  <input
                    className="studio-input studio-list__line"
                    type="text"
                    autoComplete="off"
                    aria-label={`Line ${index + 1}`}
                    data-control="line"
                    value={line}
                    readOnly={readOnly}
                    onChange={(event) =>
                      apply(setValue(document, row, event.currentTarget.value), null, false)
                    }
                    onKeyDown={lineKeys(index, line)}
                  />
                ) : opens ? (
                  <button
                    type="button"
                    className="studio-list__open"
                    data-control="open"
                    aria-expanded={open}
                    aria-controls={open ? body : undefined}
                    onClick={() => rows.setOpen(row, !open)}
                  >
                    <Icon name={open ? 'chevD' : 'chevR'} className="studio-list__chevron" />
                    <span className="studio-list__title">{name}</span>
                    {offPage(data, pointer, item) ? (
                      <>
                        <span className="studio-visually-hidden">, </span>
                        <span className="studio-list__off">Not on the page</span>
                      </>
                    ) : null}
                    {found > 0 ? (
                      <>
                        <span className="studio-drawer__mark" aria-hidden="true">
                          {found}
                        </span>
                        <span className="studio-visually-hidden">
                          , {found} {found === 1 ? 'finding' : 'findings'}
                        </span>
                      </>
                    ) : null}
                  </button>
                ) : (
                  <span className="studio-list__title">
                    {name}
                    {found > 0 ? (
                      <>
                        {' '}
                        <span className="studio-drawer__mark" aria-hidden="true">
                          {found}
                        </span>
                        <span className="studio-visually-hidden">
                          , {found} {found === 1 ? 'finding' : 'findings'}
                        </span>
                      </>
                    ) : null}
                  </span>
                )}
                <span className="studio-list__controls">
                  <button
                    type="button"
                    className="studio-iconbutton studio-list__button"
                    aria-label={`Move ${name} up`}
                    title={`Move ${name} up`}
                    data-control="up"
                    aria-disabled={readOnly || index === 0 ? true : undefined}
                    onClick={() => step(index, -1, 'up')}
                  >
                    <Icon name="chevU" />
                  </button>
                  <button
                    type="button"
                    className="studio-iconbutton studio-list__button"
                    aria-label={`Move ${name} down`}
                    title={`Move ${name} down`}
                    data-control="down"
                    aria-disabled={readOnly || index === items.length - 1 ? true : undefined}
                    onClick={() => step(index, 1, 'down')}
                  >
                    <Icon name="chevD" />
                  </button>
                  <button
                    type="button"
                    className="studio-iconbutton studio-list__button"
                    aria-label={`Remove ${name}`}
                    title={`Remove ${name}`}
                    data-control="remove"
                    aria-disabled={readOnly ? true : undefined}
                    onClick={() => remove(index)}
                  >
                    <Icon name="close" />
                  </button>
                </span>
                {asking?.index === index ? (
                  <div className="studio-list__notice" role="group" aria-label={`Remove ${name}?`}>
                    <p>{asking.line}.</p>
                    <button
                      type="button"
                      className="studio-button studio-button--quiet"
                      onClick={() => removeNow(index)}
                    >
                      Remove anyway
                    </button>
                    <button
                      type="button"
                      className="studio-button studio-button--quiet"
                      data-control="keep"
                      onClick={() => {
                        land({ index, control: 'remove' });
                        setAsking(null);
                      }}
                    >
                      Keep it
                    </button>
                  </div>
                ) : null}
                {open ? (
                  <div id={body} className="studio-list__item">
                    {record && recordShape?.kind === 'object' ? (
                      <ItemFields
                        document={document}
                        data={data}
                        pointer={record}
                        shape={recordShape}
                        readOnly={readOnly}
                        onEdit={onEdit}
                      />
                    ) : of.kind === 'object' ? (
                      <ItemFields
                        document={document}
                        data={data}
                        pointer={row}
                        shape={of}
                        readOnly={readOnly}
                        onEdit={onEdit}
                      />
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="studio-list__empty">None yet.</p>
      )}
      {to ? (
        <select
          className="studio-input studio-list__add"
          aria-label={`Add to ${label}`}
          data-control="add"
          value=""
          disabled={readOnly || (offered.length === 0 && !recordShape)}
          onChange={(event) => choose(event.currentTarget.value)}
        >
          <option value="">
            {choices.length === 0 && !recordShape
              ? TARGET_NONE[to]
              : offered.length === 0 && !recordShape
                ? `Every ${TARGET_WORDS[to]} is listed`
                : `Add a ${TARGET_WORDS[to]}…`}
          </option>
          {offered.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.title}
            </option>
          ))}
          {recordShape ? <option value={NEW_RECORD}>{`New ${TARGET_WORDS[to]}`}</option> : null}
        </select>
      ) : (
        <button
          type="button"
          className="studio-button studio-button--quiet studio-list__add"
          aria-label={of.kind === 'text' ? `Add a line to ${label}` : `Add to ${label}`}
          data-control="add"
          aria-disabled={readOnly ? true : undefined}
          onClick={add}
        >
          <Icon name="plus" />
          {of.kind === 'text' ? 'Add a line' : `Add to ${label}`}
        </button>
      )}
    </fieldset>
  );
}

/**
 * An open row's fields (§5.4.1, §5.4.5; the Phase 2 review's I9): what names and says it first,
 * then everything else it holds, then Add a field, a chooser of the empty fields that apply to
 * its medium or type, and its id under More fields. A field added from the chooser shows, empty
 * and focused, until the owner fills it or leaves the row.
 */
function ItemFields({
  document,
  data,
  pointer,
  shape,
  readOnly,
  onEdit,
}: Edit & { pointer: string; shape: Extract<Shape, { kind: 'object' }> }) {
  const ids = useId();
  const item = valueAt(data, pointer);
  const { first, filled, addable, more } = rowFields(
    shape,
    item,
    pointer.slice(0, pointer.lastIndexOf('/')),
  );
  const [added, setAdded] = useState<readonly string[]>([]);
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const key = focusNext.current;
    if (key === null) return;
    focusNext.current = null;
    // The field's own control, or a list's or an object's first one.
    globalThis.document
      ?.querySelector(`[data-pointer="${pointer}/${key}"]`)
      ?.querySelector<HTMLElement>('input, textarea, select, button:not([aria-disabled="true"])')
      ?.focus();
  });
  // What it holds and what was just added, in one list in the schema's order: a field added from
  // the chooser keeps its place, and its state, once it holds something.
  const order = new Map(shape.fields.map(({ key }, index) => [key, index] as const));
  const shown = [...filled, ...addable.filter(({ key }) => added.includes(key))].sort(
    (a, b) => order.get(a.key)! - order.get(b.key)!,
  );
  const offered = addable.filter(({ key }) => !added.includes(key));
  const field = (each: ShapeField) => (
    <ShapeValue
      key={each.key}
      document={document}
      data={data}
      pointer={`${pointer}/${each.key}`}
      field={each}
      readOnly={readOnly}
      onEdit={onEdit}
    />
  );
  return (
    <div className="studio-list__fields">
      {first.map(field)}
      {shown.map(field)}
      {offered.length > 0 && !readOnly ? (
        <div className="studio-fields__field studio-list__add-field">
          <label className="studio-label" htmlFor={`${ids}-add`}>
            Add a field
          </label>
          <select
            id={`${ids}-add`}
            className="studio-input"
            value=""
            onChange={(event) => {
              const key = event.currentTarget.value;
              if (key === '') return;
              focusNext.current = key;
              setAdded((now) => [...now, key]);
            }}
          >
            <option value="">Choose a field…</option>
            {offered.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {more.length > 0 ? (
        <details className="studio-drawer__more">
          <summary>More fields</summary>
          <div className="studio-list__fields">{more.map(field)}</div>
        </details>
      ) : null}
    </div>
  );
}

/**
 * One field drawn from its shape: a line or a box of text, a choice, a number, a switch, a
 * reference by title, an id (a referenced one asking before it's renamed), an object's fields,
 * or a list, with this editor again.
 */
function ShapeValue({
  document,
  data,
  pointer,
  field,
  readOnly,
  onEdit,
}: Edit & { pointer: string; field: ShapeField }) {
  const { shape } = field;
  const label = `${field.label}${field.required ? ' (required)' : ''}`;
  const id = idFor(pointer);
  const value = valueAt(data, pointer);
  const text = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
  const item = pointer.slice(0, pointer.lastIndexOf('/'));
  // Whether this title is a new item's first, which names its id once it's committed.
  const naming = useRef(false);
  const set = (next: string | number | boolean | null) => {
    const edit = setValue(document, pointer, next);
    if (edit.ok && edit.sourceText !== document.sourceText) onEdit(edit.sourceText);
  };

  switch (shape.kind) {
    case 'list':
      return (
        <ListEditor
          document={document}
          data={data}
          pointer={pointer}
          label={field.label}
          shape={shape}
          readOnly={readOnly}
          onEdit={onEdit}
        />
      );
    case 'object':
      return (
        <fieldset className="studio-list__object" data-pointer={pointer}>
          <legend className="studio-label">{label}</legend>
          {shape.fields
            .filter((each) => each.shape.kind !== 'file')
            .map((each) => (
              <ShapeValue
                key={each.key}
                document={document}
                data={data}
                pointer={`${pointer}/${each.key}`}
                field={each}
                readOnly={readOnly}
                onEdit={onEdit}
              />
            ))}
        </fieldset>
      );
    case 'id':
      return (
        <IdValue
          document={document}
          data={data}
          pointer={pointer}
          label={label}
          readOnly={readOnly}
          onEdit={onEdit}
        />
      );
    case 'file':
      return null;
    default:
      break;
  }
  return (
    <div className="studio-fields__field" data-pointer={pointer}>
      {shape.kind === 'switch' ? (
        <label className="studio-list__switch" htmlFor={id}>
          <input
            id={id}
            type="checkbox"
            checked={value === true}
            disabled={readOnly}
            onChange={(event) => set(event.currentTarget.checked)}
          />
          {label}
        </label>
      ) : (
        <label className="studio-label" htmlFor={id}>
          {label}
        </label>
      )}
      {shape.kind === 'text' && shape.long ? (
        <textarea
          id={id}
          className="studio-fields__long"
          rows={4}
          value={text}
          readOnly={readOnly}
          onChange={(event) =>
            set(
              event.currentTarget.value === '' && !field.required
                ? null
                : event.currentTarget.value,
            )
          }
        />
      ) : shape.kind === 'text' ? (
        <input
          id={id}
          className="studio-input"
          type="text"
          autoComplete="off"
          value={text}
          readOnly={readOnly}
          onFocus={() => {
            naming.current =
              (field.key === 'title' || field.key === 'name') &&
              namesItsId(valueAt(data, item), field.key);
          }}
          onChange={(event) =>
            set(
              event.currentTarget.value === '' && !field.required
                ? null
                : event.currentTarget.value,
            )
          }
          onBlur={(event) => {
            if (!naming.current || readOnly) return;
            naming.current = false;
            const title = event.currentTarget.value;
            if (title.trim() === '') return;
            const edit = setTitle(document, item, field.key, title, data);
            if (edit.ok && edit.sourceText !== document.sourceText) onEdit(edit.sourceText);
          }}
        />
      ) : shape.kind === 'choice' ? (
        <select
          id={id}
          className="studio-input"
          value={text}
          disabled={readOnly}
          onChange={(event) =>
            set(event.currentTarget.value === '' ? null : event.currentTarget.value)
          }
        >
          {field.required && text !== '' ? null : (
            <option value="">{field.key === 'visibility' ? 'Default (public)' : 'Left out'}</option>
          )}
          {shape.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
          {text !== '' && !shape.options.includes(text) ? (
            <option value={text}>{text}</option>
          ) : null}
        </select>
      ) : shape.kind === 'number' ? (
        <input
          id={id}
          className="studio-input"
          type="number"
          inputMode="decimal"
          value={text}
          readOnly={readOnly}
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (next === '') set(null);
            else if (Number.isFinite(Number(next))) set(Number(next));
          }}
        />
      ) : shape.kind === 'ref' ? (
        <RefSelect id={id} data={data} to={shape.to} value={text} readOnly={readOnly} onSet={set} />
      ) : null}
    </div>
  );
}

/** A reference to one item, chosen by title: None, or an item the document holds. */
function RefSelect({
  id,
  data,
  to,
  value,
  readOnly,
  onSet,
}: {
  id: string;
  data: unknown;
  to: RefTarget;
  value: string;
  readOnly: boolean;
  onSet: (value: string | null) => void;
}) {
  const choices = refChoices(data, to);
  return (
    <select
      id={id}
      className="studio-input"
      value={value}
      disabled={readOnly}
      onChange={(event) =>
        onSet(event.currentTarget.value === '' ? null : event.currentTarget.value)
      }
    >
      <option value="">None</option>
      {choices.map((choice) => (
        <option key={choice.id} value={choice.id}>
          {choice.title}
        </option>
      ))}
      {value !== '' && !choices.some((choice) => choice.id === value) ? (
        <option value={value}>
          No {TARGET_WORDS[to]} named {value}
        </option>
      ) : null}
    </select>
  );
}

/**
 * An item's id, under More fields: kept as typed until it's committed (a blur, or Enter), and
 * when other lists point at the id, the row says so before it's renamed, with Rename anyway.
 */
function IdValue({
  document,
  data,
  pointer,
  label,
  readOnly,
  onEdit,
}: Edit & { pointer: string; label: string }) {
  const id = idFor(pointer);
  const held = valueAt(data, pointer);
  const saved = typeof held === 'string' ? held : '';
  const [typed, setTyped] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ line: string; count: number } | null>(null);
  const shown = typed ?? saved;
  const what = RECORD_LISTS[pointer.replace(/\/\d+\/id$/, '')]?.what;
  // The id and every reference to it, in one edit (Task 7's ruling, turned by the review).
  const rename = () => {
    const edit = renameId(document, pointer, shown, data);
    setTyped(null);
    setAsking(null);
    if (edit.ok && edit.sourceText !== document.sourceText) onEdit(edit.sourceText);
  };
  const commit = () => {
    if (typed === null || typed === saved || readOnly) {
      setTyped(null);
      return;
    }
    const found = saved !== '' ? referrers(data, saved) : [];
    if (what && found.length > 0) {
      setAsking({ line: referrerLine(found, what), count: found.length });
      return;
    }
    rename();
  };
  return (
    <div className="studio-fields__field" data-pointer={pointer}>
      <label className="studio-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="studio-input"
        type="text"
        autoComplete="off"
        spellCheck={false}
        value={shown}
        readOnly={readOnly}
        onChange={(event) => setTyped(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          }
        }}
      />
      {asking ? (
        // Kept until it's answered: the id stays as it is until then, and says so (M6).
        <div className="studio-list__notice" role="group" aria-label={`Rename ${saved}?`}>
          <p>
            {asking.line}. The id stays {saved} until you choose.
          </p>
          <button type="button" className="studio-button" onClick={rename}>
            Rename and update {asking.count} {asking.count === 1 ? 'reference' : 'references'}
          </button>
          <button
            type="button"
            className="studio-button studio-button--quiet"
            onClick={() => {
              setTyped(null);
              setAsking(null);
            }}
          >
            Keep it
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * An entry's lists and the record fields with them, each drawn from its shape: a list by the
 * list editor; a reference, a line of text or an object's fields as fields.
 */
export function EntryLists({
  content,
  document,
  data,
  lists,
  readOnly,
  onEdit,
  heading = null,
}: Edit & {
  content: ContentShape;
  lists: readonly DrawerList[];
  /** The entry's heading: a list it names again keeps its legend for a reader alone. */
  heading?: string | null;
}) {
  const drawn = lists.flatMap((list) => {
    const shape = shapeAt(content, data, list.pointer);
    return shape ? [{ list, shape }] : [];
  });
  if (drawn.length === 0) return null;
  return (
    <div className="studio-lists">
      {drawn.map(({ list, shape }) =>
        shape.kind === 'list' && list.label === heading ? (
          <ListEditor
            key={list.pointer}
            document={document}
            data={data}
            pointer={list.pointer}
            label={list.label}
            shape={shape}
            readOnly={readOnly}
            onEdit={onEdit}
            quiet
          />
        ) : (
          <ShapeValue
            key={list.pointer}
            document={document}
            data={data}
            pointer={list.pointer}
            field={{
              key: list.pointer.slice(list.pointer.lastIndexOf('/') + 1),
              label: list.label,
              required: false,
              shape,
            }}
            readOnly={readOnly}
            onEdit={onEdit}
          />
        ),
      )}
    </div>
  );
}
