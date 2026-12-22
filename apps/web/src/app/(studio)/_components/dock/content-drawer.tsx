'use client';

import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
  type ReactNode,
} from 'react';
import {
  drawerEntries,
  findFields,
  rowFor,
  type ContentRoute,
  type DrawerEntry,
} from '~/lib/studio/drawer';
import type { ContentShape } from '~/lib/studio/content-shape';
import type { DocumentName, SourceDocuments, StudioDraft } from '~/lib/studio/documents';
import { fieldGroups, readDocument, rewritesJson } from '~/lib/studio/fields';
import { itemFields } from '~/lib/studio/list-rows';
import {
  describeDraft,
  placeFindings,
  plainWords,
  SEVERITY_LABEL,
  type FindingView,
} from '~/lib/studio/findings';
import { CodeWords } from '../fields/code-words';
import { PublishesContext, StructuredFields } from '../fields/structured-fields';
import { EntryLists, ListRowsContext, type ListRows } from './list-editor';
import '../fields/fields.css';

// Content in the dock shell (Studio v1.1, §5.4.1): a drawer of the site's sections. Its list is
// You, Works, then each section with one line of what a visitor reads there, a mark where its
// findings are, and Find a field; an entry shows only its fields, the most-used first and the
// rest under More fields, after its findings, with its lists between them (§5.4.5). Its route is
// the page's fragment, so Back, a reload and a link reach each. It imports nothing of the owner's adapter or transport, so
// Demo renders it too.

/** What the shell asks of the drawer: the next step a blocked preview or a check offers. */
export interface DrawerHandle {
  /** Opens the first entry that holds a finding, a blocking one first, and focuses it; false when none does. */
  showProblems(): boolean;
  /** Opens the entry that holds `view` and focuses its field, else its findings; false when none does. */
  reveal(view: FindingView): boolean;
  /**
   * Click to edit's way in (Studio v1.1, §5.4.2): opens `route`'s entry, opens each of `rows`,
   * and focuses the field at `focus`, else the innermost row; false when no entry is there.
   */
  openAt(route: ContentRoute, focus: string | null, rows: readonly string[]): boolean;
}

type FileName = (name: DocumentName, format: 'yaml' | 'json') => string;

/**
 * What waits for the next render: a finding or a field to focus in the entry now open; a field
 * inside a list's row names the row, which takes focus when the field isn't drawn.
 */
type Landing =
  | { readonly kind: 'finding' }
  | { readonly kind: 'field'; readonly pointer: string; readonly row?: string };

/**
 * Focuses `element` for this move alone (the findings line's rule): once focus leaves it, it's
 * text again, so a click on it never takes focus; a window switch leaves it focused.
 */
function focusForMove(element: HTMLElement): void {
  element.tabIndex = -1;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: 'nearest' });
  if (document.activeElement !== element) {
    element.removeAttribute('tabindex');
    return;
  }
  const left = () => {
    if (document.activeElement === element) return;
    element.removeEventListener('blur', left);
    element.removeAttribute('tabindex');
  };
  element.addEventListener('blur', left);
}

/** The finding's severity rank: what blocks first. */
const blocks = (entry: DrawerEntry) =>
  entry.findings.some(({ view }) => view.finding.severity !== 'warning');

export function ContentDrawer({
  content,
  documents,
  draft,
  fileName,
  readOnly,
  onEdit,
  route,
  onRoute,
  onFieldSection,
  handle,
  onSource = () => {},
  pending = null,
  publishes = true,
}: {
  /** The content schema as Studio reads it, which the list editors draw each list from. */
  content: ContentShape;
  documents: SourceDocuments;
  /** The saved draft whose findings the drawer marks; null before there's one. */
  draft: StudioDraft | null;
  fileName: FileName;
  readOnly: boolean;
  /** A text edit; `step` when it's a whole Undo step at once (a list's add, remove or move). */
  onEdit: (name: DocumentName, sourceText: string, step?: boolean) => void;
  route: ContentRoute;
  /** Moves the drawer: a new history entry, or with `replace` in place of this one. */
  onRoute: (route: ContentRoute, replace?: boolean) => void;
  /** The section the frame outlines for the entry open: its anchor, or null. */
  onFieldSection: (anchor: string | null) => void;
  handle?: Ref<DrawerHandle>;
  /** Where a document that doesn't read is edited: Edit as file. */
  onSource?: () => void;
  /** A line that stays at the drawer's top until it's null: Demo's text its copy hasn't taken. */
  pending?: string | null;
  /** Whether this Studio publishes: Demo's doesn't, so a finding never says what it blocks. */
  publishes?: boolean;
}) {
  const ids = useId();
  const root = useRef<HTMLDivElement | null>(null);
  const portfolio = documents.portfolio;
  const read = useMemo(() => readDocument(portfolio), [portfolio]);
  const groups = useMemo(() => (read.ok ? fieldGroups(read.data) : []), [read]);
  const views = useMemo(() => (draft ? describeDraft(draft, fileName) : []), [draft, fileName]);
  const saved = useMemo(() => (draft ? readDocument(draft.documents.portfolio) : null), [draft]);
  const savedData = saved?.ok ? saved.data : undefined;
  const placed = useMemo(
    () => (read.ok ? placeFindings(views, savedData, read.data) : []),
    [views, savedData, read],
  );
  const entries = useMemo(
    () => drawerEntries(groups, placed, read.ok ? read.data : undefined),
    [groups, placed, read],
  );
  const open =
    route.kind === 'entry' ? (entries.find(({ key }) => key === route.key) ?? null) : null;
  // A JSON document a field edit would write out differently stays with Edit as file. It's
  // asked while an entry is open, the one view whose lists read it: asking writes the whole
  // document out, which the list of sections never needs.
  const entryOpen = open !== null;
  const rewrites = useMemo(() => entryOpen && rewritesJson(portfolio), [entryOpen, portfolio]);
  const [query, setQuery] = useState('');
  const items = useMemo(
    () => (read.ok ? itemFields(entries, content, read.data) : []),
    [entries, content, read],
  );
  const results = useMemo(() => findFields(entries, query, items), [entries, query, items]);
  // The list rows open (§5.4.5), by pointer: a row opens by its button, an Add, a Fix or a find.
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(() => new Set());
  const setOpen = useCallback((row: string, open: boolean) => {
    setOpenRows((current) => {
      if (current.has(row) === open) return current;
      const next = new Set(current);
      if (open) next.add(row);
      else next.delete(row);
      return next;
    });
  }, []);
  const remap = useCallback((list: string, map: (index: number) => number | null) => {
    setOpenRows((current) => {
      const next = new Set<string>();
      for (const row of current) {
        if (!row.startsWith(`${list}/`)) {
          next.add(row);
          continue;
        }
        const [index, ...rest] = row.slice(list.length + 1).split('/');
        const to = map(Number(index));
        if (to !== null) next.add([list, String(to), ...rest].join('/'));
      }
      return next;
    });
  }, []);
  const openAll = (rows: readonly string[]) => {
    if (rows.length === 0) return;
    setOpenRows((current) => new Set([...current, ...rows]));
  };
  // What to focus once the entry asked for has rendered, and a count that asks again.
  const landing = useRef<Landing | null>(null);
  const [asked, setAsked] = useState(0);

  // Each row of the open entry that holds findings, a row counting those nested inside it.
  const findingCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!open || !read.ok) return counts;
    for (const { view } of open.findings) {
      if (view.finding.document !== 'portfolio') continue;
      const place = rowFor(entries, view.finding.pointer, read.data);
      if (place?.entry !== open.key) continue;
      for (const row of place.rows) counts.set(row, (counts.get(row) ?? 0) + 1);
    }
    return counts;
  }, [open, entries, read]);
  // What a finding blocks is the owner's to read; Demo publishes nothing.
  const provide = (node: ReactNode) => (
    <PublishesContext.Provider value={publishes}>{node}</PublishesContext.Provider>
  );
  const pendingLine = pending ? (
    <p className="studio-alert studio-drawer__pending" role="status">
      {pending}
    </p>
  ) : null;

  // A list edit the text couldn't take (the review's M3): said in the entry, with Edit as file,
  // until the next edit or the next entry.
  const stamp = `${route.kind === 'entry' ? route.key : route.kind}\u0000${portfolio.sourceText}`;
  const [refused, setRefused] = useState<{ readonly message: string; readonly at: string } | null>(
    null,
  );
  const refusal = refused?.at === stamp ? refused.message : null;
  const rows = useMemo<ListRows>(
    () => ({
      content,
      open: openRows,
      setOpen,
      remap,
      findingCounts,
      refused: (message: string) => setRefused({ message, at: stamp }),
    }),
    [content, openRows, setOpen, remap, findingCounts, stamp],
  );

  // The frame outlines the open entry's section, and nothing on the list.
  const anchor = open?.anchor ?? null;
  const openKey = open?.key ?? null;
  useEffect(() => {
    onFieldSection(anchor);
  }, [anchor, openKey, onFieldSection]);

  useEffect(() => {
    const next = landing.current;
    const drawer = root.current;
    if (!next || !drawer || !openKey) return;
    landing.current = null;
    if (next.kind === 'finding') {
      const first = drawer.querySelector<HTMLElement>('.studio-drawer__findings > li');
      if (first) focusForMove(first);
      return;
    }
    const field =
      drawer.querySelector<HTMLElement>(
        `[data-pointer="${CSS.escape(next.pointer)}"]:is(input, textarea, select), [data-pointer="${CSS.escape(next.pointer)}"] :is(input, textarea, select)`,
      ) ??
      // A field the row doesn't draw: the row itself, by its open button or its first control.
      (next.row
        ? (drawer
            .querySelector<HTMLElement>(`li[data-pointer="${CSS.escape(next.row)}"]`)
            ?.querySelector<HTMLElement>(
              ':scope > [data-control="open"], :scope > [data-control="line"], :scope > .studio-list__controls > button',
            ) ?? null)
        : null);
    if (!field) return;
    for (let at = field.closest('details'); at; at = at.parentElement?.closest('details') ?? null)
      at.open = true;
    field.scrollIntoView({ block: 'nearest' });
    field.focus({ preventScroll: true });
  }, [openKey, asked]);

  const go = (
    entry: DrawerEntry,
    next: Landing | null,
    replace = false,
    rows: readonly string[] = [],
  ) => {
    landing.current = next;
    openAll(rows);
    setAsked((count) => count + 1);
    if (openKey !== entry.key) onRoute({ kind: 'entry', key: entry.key }, replace);
  };

  useImperativeHandle(
    handle,
    () => ({
      showProblems() {
        const entry = entries.find(blocks) ?? entries.find(({ findings }) => findings.length > 0);
        if (!entry) return false;
        go(entry, { kind: 'finding' }, true);
        return true;
      },
      reveal(view) {
        const same = (each: FindingView) =>
          each === view ||
          (each.finding.document === view.finding.document &&
            each.finding.pointer === view.finding.pointer &&
            each.finding.code === view.finding.code);
        const at = placed.find((each) => same(each.view));
        const entry = at ? entries.find(({ findings }) => findings.includes(at)) : undefined;
        if (!at || !entry) return false;
        // A finding in a list's row opens that row, nested rows and all, on its field.
        const place =
          read.ok && view.finding.document === 'portfolio'
            ? rowFor(entries, view.finding.pointer, read.data)
            : null;
        if (place && place.entry === entry.key) {
          go(
            entry,
            { kind: 'field', pointer: at.field ?? view.finding.pointer, row: place.row },
            false,
            place.rows,
          );
          return true;
        }
        go(entry, at.field ? { kind: 'field', pointer: at.field } : { kind: 'finding' });
        return true;
      },
      openAt(route, focus, rows) {
        if (route.kind !== 'entry') return false;
        const entry = entries.find(({ key }) => key === route.key);
        if (!entry) return false;
        const row = rows.at(-1);
        go(
          entry,
          focus !== null
            ? { kind: 'field', pointer: focus, ...(row ? { row } : {}) }
            : row
              ? { kind: 'field', pointer: row, row }
              : null,
          false,
          rows,
        );
        return true;
      },
    }),
    // go reads the open entry; the handle follows what the drawer shows now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, placed, openKey, read],
  );

  if (!open) {
    return provide(
      <div ref={root} className="studio-drawer__list">
        {pendingLine}
        <div className="studio-search studio-drawer__find">
          <label className="studio-visually-hidden" htmlFor={`${ids}-find`}>
            Find a field
          </label>
          <input
            id={`${ids}-find`}
            className="studio-search__input"
            type="search"
            placeholder="Find a field"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        {query.trim() !== '' ? (
          results.length > 0 ? (
            <ul className="studio-drawer__results" aria-label="Fields found">
              {results.map((found) => {
                const entry = entries.find(({ key }) => key === found.entry)!;
                return (
                  <li key={`${found.entry}${found.pointer}`}>
                    <button
                      type="button"
                      className="studio-drawer__result"
                      onClick={() => {
                        setQuery('');
                        go(
                          entry,
                          { kind: 'field', pointer: found.pointer, row: found.rows.at(-1) },
                          false,
                          found.rows,
                        );
                      }}
                    >
                      {found.place} · {found.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="studio-drawer__none" role="status">
              No field matches &ldquo;{query.trim()}&rdquo;.
            </p>
          )
        ) : null}
        {!read.ok ? (
          <StructuredFields
            documents={documents}
            draft={draft}
            fileName={fileName}
            readOnly={readOnly}
            onEdit={onEdit}
            onSource={onSource}
          />
        ) : (
          <ul className="studio-drawer__entries" aria-label="Sections">
            {entries.map((entry) => (
              <li key={entry.key}>
                <button
                  type="button"
                  className="studio-drawer__entry"
                  onClick={() => go(entry, null)}
                >
                  <span className="studio-drawer__entry-name">{entry.name}</span>
                  {entry.findings.length > 0 ? (
                    <>
                      <span className="studio-drawer__mark" aria-hidden="true">
                        {entry.findings.length}
                      </span>
                      <span className="studio-visually-hidden">
                        , {entry.findings.length}{' '}
                        {entry.findings.length === 1 ? 'finding' : 'findings'}
                      </span>
                    </>
                  ) : null}
                  <span className="studio-drawer__entry-summary">{entry.summary}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>,
    );
  }

  const heading = `${ids}-entry`;
  return provide(
    <section ref={root} className="studio-drawer__entry-view" aria-labelledby={heading}>
      {pendingLine}
      <a className="studio-drawer__back" href="#content">
        All sections
      </a>
      <h2 id={heading} className="studio-drawer__title">
        {open.name}
      </h2>
      {refusal ? (
        <div className="studio-alert studio-drawer__refusal" role="status">
          <p>{refusal}</p>
          <button type="button" className="studio-barbutton" onClick={onSource}>
            Edit as file
          </button>
        </div>
      ) : null}
      {open.findings.length > 0 ? (
        <ul className="studio-drawer__findings" aria-label={`Findings in ${open.name}`}>
          {open.findings.map(({ view }, index) => {
            const plain = plainWords(view, savedData);
            return (
              <li
                key={`${view.finding.pointer}${view.finding.code}${index}`}
                className="studio-fields__finding"
                data-severity={view.finding.severity}
              >
                <p>
                  <strong>{plain.where}</strong>
                  {publishes
                    ? ` (${SEVERITY_LABEL[view.finding.severity] ?? view.finding.severity})`
                    : ''}
                </p>
                <p>
                  <CodeWords text={plain.what} />
                </p>
                <p className="studio-fields__next">{plain.next}</p>
              </li>
            );
          })}
        </ul>
      ) : null}
      <StructuredFields
        documents={documents}
        draft={draft}
        fileName={fileName}
        readOnly={readOnly}
        onEdit={onEdit}
        onSource={onSource}
        only={open.groups.map(({ key }) => key)}
        lists={
          read.ok ? (
            <ListRowsContext.Provider value={rows}>
              <EntryLists
                content={content}
                document={portfolio}
                data={read.data}
                lists={open.lists}
                heading={open.name}
                readOnly={readOnly || rewrites}
                onEdit={(sourceText, step) => onEdit('portfolio', sourceText, step)}
              />
            </ListRowsContext.Provider>
          ) : null
        }
      />
    </section>,
  );
}
