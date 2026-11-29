'use client';

import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import {
  drawerEntries,
  findFields,
  type ContentRoute,
  type DrawerEntry,
} from '~/lib/studio/drawer';
import type { ContentShape } from '~/lib/studio/content-shape';
import type { DocumentName, SourceDocuments, StudioDraft } from '~/lib/studio/documents';
import { fieldGroups, readDocument, rewritesJson } from '~/lib/studio/fields';
import {
  describeDraft,
  placeFindings,
  plainWords,
  SEVERITY_LABEL,
  type FindingView,
} from '~/lib/studio/findings';
import { CodeWords } from '../fields/code-words';
import { StructuredFields } from '../fields/structured-fields';
import { EntryLists } from './list-editor';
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
}

type FileName = (name: DocumentName, format: 'yaml' | 'json') => string;

/** What waits for the next render: a finding or a field to focus in the entry now open. */
type Landing = { readonly kind: 'finding' } | { readonly kind: 'field'; readonly pointer: string };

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
  dirty = false,
  saving = false,
  onSource = () => {},
}: {
  /** The content schema as Studio reads it, which the list editors draw each list from. */
  content: ContentShape;
  documents: SourceDocuments;
  /** The saved draft whose findings the drawer marks; null before there's one. */
  draft: StudioDraft | null;
  fileName: FileName;
  readOnly: boolean;
  onEdit: (name: DocumentName, sourceText: string) => void;
  route: ContentRoute;
  /** Moves the drawer: a new history entry, or with `replace` in place of this one. */
  onRoute: (route: ContentRoute, replace?: boolean) => void;
  /** The section the frame outlines for the entry open: its anchor, or null. */
  onFieldSection: (anchor: string | null) => void;
  handle?: Ref<DrawerHandle>;
  dirty?: boolean;
  saving?: boolean;
  /** Where a document that doesn't read is edited: Edit as file. */
  onSource?: () => void;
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
  // A JSON document a field edit would write out differently stays with Edit as file.
  const rewrites = useMemo(() => rewritesJson(portfolio), [portfolio]);
  const open =
    route.kind === 'entry' ? (entries.find(({ key }) => key === route.key) ?? null) : null;
  const [query, setQuery] = useState('');
  const results = useMemo(() => findFields(entries, query), [entries, query]);
  // What to focus once the entry asked for has rendered, and a count that asks again.
  const landing = useRef<Landing | null>(null);
  const [asked, setAsked] = useState(0);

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
    const field = drawer.querySelector<HTMLElement>(
      `[data-pointer="${CSS.escape(next.pointer)}"] :is(input, textarea, select)`,
    );
    if (!field) return;
    for (let at = field.closest('details'); at; at = at.parentElement?.closest('details') ?? null)
      at.open = true;
    field.scrollIntoView({ block: 'nearest' });
    field.focus({ preventScroll: true });
  }, [openKey, asked]);

  const go = (entry: DrawerEntry, next: Landing | null, replace = false) => {
    landing.current = next;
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
        go(entry, at.field ? { kind: 'field', pointer: at.field } : { kind: 'finding' });
        return true;
      },
    }),
    // go reads the open entry; the handle follows what the drawer shows now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, placed, openKey],
  );

  if (!open) {
    return (
      <div ref={root} className="studio-drawer__list">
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
                        go(entry, { kind: 'field', pointer: found.pointer });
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
            dirty={dirty}
            saving={saving}
            onEdit={onEdit}
            onSave={() => {}}
            onSource={onSource}
            saveInBar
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
      </div>
    );
  }

  const heading = `${ids}-entry`;
  return (
    <section ref={root} className="studio-drawer__entry-view" aria-labelledby={heading}>
      <a className="studio-drawer__back" href="#content">
        All sections
      </a>
      <h2 id={heading} className="studio-drawer__title">
        {open.name}
      </h2>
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
                  {` (${SEVERITY_LABEL[view.finding.severity] ?? view.finding.severity})`}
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
        dirty={dirty}
        saving={saving}
        onEdit={onEdit}
        onSave={() => {}}
        onSource={onSource}
        saveInBar
        only={open.groups.map(({ key }) => key)}
        layout="entry"
        lists={
          read.ok ? (
            <EntryLists
              content={content}
              document={portfolio}
              data={read.data}
              lists={open.lists}
              readOnly={readOnly || rewrites}
              onEdit={(sourceText) => onEdit('portfolio', sourceText)}
            />
          ) : null
        }
      />
    </section>
  );
}
