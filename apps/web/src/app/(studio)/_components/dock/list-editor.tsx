'use client';

import { useEffect, useId, useRef, type DragEvent, type KeyboardEvent } from 'react';
import { shapeAt, type ContentShape, type RefTarget, type Shape } from '~/lib/studio/content-shape';
import type { SourceDocument } from '~/lib/studio/documents';
import type { DrawerList } from '~/lib/studio/drawer';
import {
  addItem,
  insertItem,
  moveItem,
  refChoices,
  removeItem,
  rowSummary,
  setValue,
  type ListEdit,
} from '~/lib/studio/list-edits';
import { Icon } from '../split/icons';

// One editor for every list in the portfolio (Studio v1.1, §5.4.5), built from the content
// schema's description. A text list is one line per item: Enter adds the next line, Backspace on
// an empty one removes it. A reference list shows the items it names by title, never by id, and
// adds from a chooser of the items not listed, so it can't name one that doesn't exist. Every row
// has Move up, Move down and Remove, buttons named for the item, and a drag handle for a pointer
// alone, since the buttons are the keyboard's way. Remove asks nothing: Undo brings it back. Each
// add, remove, move or line is one edit of the document's text, its comments kept. It imports
// nothing of the owner's adapter or transport, so Demo renders it too.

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The value at a JSON pointer in `data`, or undefined. */
function valueAt(data: unknown, pointer: string): unknown {
  if (pointer === '') return data;
  let at = data;
  for (const raw of pointer.slice(1).split('/')) {
    const segment = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(at)) at = at[Number(segment)];
    else if (isRecord(at)) at = at[segment];
    else return undefined;
  }
  return at;
}

/** Which control of which row takes focus once the edit it follows has rendered. */
interface Landing {
  readonly index: number;
  readonly control: 'line' | 'up' | 'down' | 'remove' | 'add';
  /** For a line: its caret at the end, as Backspace leaves it. */
  readonly end?: boolean;
}

type Props = {
  /** The portfolio document as text, which every edit changes. */
  document: SourceDocument;
  /** The same document, read. */
  data: unknown;
  /** The list's place in the document, whether or not the document holds it yet. */
  pointer: string;
  label: string;
  /** The list's shape: what its items are. */
  shape: Extract<Shape, { kind: 'list' }>;
  readOnly: boolean;
  onEdit: (sourceText: string) => void;
};

export function ListEditor({ document, data, pointer, label, shape, readOnly, onEdit }: Props) {
  const ids = useId();
  const root = useRef<HTMLFieldSetElement | null>(null);
  const landing = useRef<Landing | null>(null);
  const dragged = useRef<number | null>(null);
  const value = valueAt(data, pointer);
  const items: readonly unknown[] = Array.isArray(value) ? value : [];
  const of = shape.of;
  const to = of.kind === 'ref' ? of.to : null;
  const choices = to ? refChoices(data, to) : [];
  const titleOf = (id: unknown) =>
    choices.find((choice) => choice.id === id)?.title ??
    `No ${to ? TARGET_WORDS[to] : 'item'} named ${String(id)}`;

  // Focus follows the edit: the moved item's button, the next line, the row after a removal.
  useEffect(() => {
    const next = landing.current;
    const fieldset = root.current;
    if (!next || !fieldset) return;
    landing.current = null;
    const target =
      next.control === 'add'
        ? fieldset.querySelector<HTMLElement>('[data-control="add"]')
        : (fieldset.querySelector<HTMLElement>(
            `[data-item="${next.index}"] [data-control="${next.control}"]`,
          ) ?? fieldset.querySelector<HTMLElement>('[data-control="add"]'));
    if (!target) return;
    target.focus();
    if (next.end && target instanceof HTMLInputElement)
      target.setSelectionRange(target.value.length, target.value.length);
  });

  const apply = (edit: ListEdit, next: Landing | null) => {
    if (!edit.ok || edit.sourceText === document.sourceText) return;
    landing.current = next;
    onEdit(edit.sourceText);
  };
  const at = (index: number) => `${pointer}/${index}`;
  /** Moves an item; focus follows it to `control`, or stays put for a pointer's drag. */
  const move = (from: number, index: number, control: Landing['control'] | null) => {
    if (readOnly || index < 0 || index >= items.length || from === index) return;
    apply(moveItem(document, pointer, from, index), control ? { index, control } : null);
  };
  const remove = (index: number) => {
    if (readOnly) return;
    const left = items.length - 1;
    apply(
      removeItem(document, at(index)),
      left === 0
        ? { index: 0, control: 'add' }
        : { index: Math.min(index, left - 1), control: 'remove' },
    );
  };

  const nameOf = (item: unknown, index: number): string => {
    if (to) return titleOf(item);
    const summary = rowSummary(item, of);
    if (summary !== '') return summary;
    return of.kind === 'text' ? `line ${index + 1}` : `item ${index + 1}`;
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
    move(from, index, null);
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
      <legend id={legend} className="studio-label studio-list__label">
        {label}
      </legend>
      {items.length > 0 ? (
        <ol className="studio-list__rows">
          {items.map((item, index) => {
            const name = nameOf(item, index);
            const line = typeof item === 'string' ? item : '';
            return (
              <li
                // Rows are places in the list: an item moved is another row's now.
                key={index}
                className="studio-list__row"
                data-item={index}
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
                    dragged.current = index;
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', name);
                    const row = event.currentTarget.closest('li');
                    if (row) event.dataTransfer.setDragImage(row, 16, 16);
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
                      apply(setValue(document, at(index), event.currentTarget.value), null)
                    }
                    onKeyDown={lineKeys(index, line)}
                  />
                ) : (
                  <span className="studio-list__title">{name}</span>
                )}
                <span className="studio-list__controls">
                  <button
                    type="button"
                    className="studio-iconbutton studio-list__button"
                    aria-label={`Move ${name} up`}
                    title="Move up"
                    data-control="up"
                    aria-disabled={readOnly || index === 0 ? true : undefined}
                    onClick={() => move(index, index - 1, 'up')}
                  >
                    <Icon name="chevU" />
                  </button>
                  <button
                    type="button"
                    className="studio-iconbutton studio-list__button"
                    aria-label={`Move ${name} down`}
                    title="Move down"
                    data-control="down"
                    aria-disabled={readOnly || index === items.length - 1 ? true : undefined}
                    onClick={() => move(index, index + 1, 'down')}
                  >
                    <Icon name="chevD" />
                  </button>
                  <button
                    type="button"
                    className="studio-iconbutton studio-list__button"
                    aria-label={`Remove ${name}`}
                    title="Remove"
                    data-control="remove"
                    aria-disabled={readOnly ? true : undefined}
                    onClick={() => remove(index)}
                  >
                    <Icon name="close" />
                  </button>
                </span>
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
          disabled={readOnly || offered.length === 0}
          onChange={(event) => {
            const id = event.currentTarget.value;
            if (id === '' || readOnly) return;
            apply(addItem(document, pointer, of, data, id), {
              index: items.length,
              control: 'add',
            });
          }}
        >
          <option value="">
            {choices.length === 0
              ? TARGET_NONE[to]
              : offered.length === 0
                ? `Every ${TARGET_WORDS[to]} is listed`
                : `Add a ${TARGET_WORDS[to]}…`}
          </option>
          {offered.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.title}
            </option>
          ))}
        </select>
      ) : of.kind === 'text' ? (
        <button
          type="button"
          className="studio-button studio-button--quiet studio-list__add"
          aria-label={`Add a line to ${label}`}
          data-control="add"
          aria-disabled={readOnly ? true : undefined}
          onClick={() => {
            if (readOnly) return;
            apply(addItem(document, pointer, of, data), { index: items.length, control: 'line' });
          }}
        >
          <Icon name="plus" />
          Add a line
        </button>
      ) : null}
    </fieldset>
  );
}

/** A record's field beside an entry's lists: a reference by title, or a line of text. */
function RecordField({
  document,
  data,
  pointer,
  label,
  shape,
  readOnly,
  onEdit,
}: Omit<Props, 'shape'> & { shape: Shape }) {
  const id = `studio-field-${pointer.slice(1).replace(/[^A-Za-z0-9_-]/g, '-')}`;
  const value = valueAt(data, pointer);
  const text = typeof value === 'string' ? value : '';
  const set = (next: string) => {
    const edit = setValue(document, pointer, next === '' ? null : next);
    if (edit.ok && edit.sourceText !== document.sourceText) onEdit(edit.sourceText);
  };
  if (shape.kind === 'ref') {
    const choices = refChoices(data, shape.to);
    return (
      <div className="studio-fields__field studio-list__record" data-pointer={pointer}>
        <label className="studio-label" htmlFor={id}>
          {label}
        </label>
        <select
          id={id}
          className="studio-input"
          value={text}
          disabled={readOnly}
          onChange={(event) => set(event.currentTarget.value)}
        >
          <option value="">None</option>
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.title}
            </option>
          ))}
          {text !== '' && !choices.some((choice) => choice.id === text) ? (
            <option value={text}>
              No {TARGET_WORDS[shape.to]} named {text}
            </option>
          ) : null}
        </select>
      </div>
    );
  }
  if (shape.kind !== 'text') return null;
  return (
    <div className="studio-fields__field studio-list__record" data-pointer={pointer}>
      <label className="studio-label" htmlFor={id}>
        {label}
      </label>
      {shape.long ? (
        <textarea
          id={id}
          className="studio-fields__long"
          rows={4}
          value={text}
          readOnly={readOnly}
          onChange={(event) => set(event.currentTarget.value)}
        />
      ) : (
        <input
          id={id}
          className="studio-input"
          type="text"
          autoComplete="off"
          value={text}
          readOnly={readOnly}
          onChange={(event) => set(event.currentTarget.value)}
        />
      )}
    </div>
  );
}

/**
 * An entry's lists and the record fields with them, each drawn from its shape: a list by the
 * list editor, a reference or a line of text as a field. An item list's rows and an object's
 * fields open in the next step (Task 7's).
 */
export function EntryLists({
  content,
  document,
  data,
  lists,
  readOnly,
  onEdit,
}: {
  content: ContentShape;
  document: SourceDocument;
  data: unknown;
  lists: readonly DrawerList[];
  readOnly: boolean;
  onEdit: (sourceText: string) => void;
}) {
  const drawn = lists.flatMap((list) => {
    const shape = shapeAt(content, data, list.pointer);
    return shape ? [{ list, shape }] : [];
  });
  if (drawn.length === 0) return null;
  return (
    <div className="studio-lists">
      {drawn.map(({ list, shape }) =>
        shape.kind === 'list' ? (
          <ListEditor
            key={list.pointer}
            document={document}
            data={data}
            pointer={list.pointer}
            label={list.label}
            shape={shape}
            readOnly={readOnly}
            onEdit={onEdit}
          />
        ) : (
          <RecordField
            key={list.pointer}
            document={document}
            data={data}
            pointer={list.pointer}
            label={list.label}
            shape={shape}
            readOnly={readOnly}
            onEdit={onEdit}
          />
        ),
      )}
    </div>
  );
}
