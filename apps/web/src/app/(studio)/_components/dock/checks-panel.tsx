'use client';

import { useMemo } from 'react';
import { namesIn, type DocumentName, type StudioDraft } from '~/lib/studio/documents';
import { readDocument } from '~/lib/studio/fields';
import {
  describeDraft,
  plainWords,
  SEVERITY_LABEL,
  SEVERITY_ORDER,
  type FileName,
  type FindingView,
} from '~/lib/studio/findings';

// Checks (Studio v1.1, §5.6): the full findings list, Validation's content reformatted. Each
// finding is one line, its place and what's wrong in the owner's words, with Fix, and its
// details (document, item, field, cause, next) behind their own disclosure, closed until asked.
// Blocking findings come first. It opens from Publish's See all checks and from More › Checks.

const rank = (view: FindingView) => {
  const at = (SEVERITY_ORDER as readonly string[]).indexOf(view.finding.severity);
  return at === -1 ? SEVERITY_ORDER.length : at;
};

/** The draft's findings, blocking ones first, each with the document data plainWords reads. */
export function checksOf(
  draft: StudioDraft,
  fileName: FileName,
): readonly { view: FindingView; data: unknown }[] {
  const data = new Map<string, unknown>();
  for (const name of namesIn(draft.documents)) {
    const document = draft.documents[name as DocumentName];
    if (!document) continue;
    const read = readDocument(document);
    data.set(name, read.ok ? read.data : undefined);
  }
  return describeDraft(draft, fileName)
    .map((view, index) => ({ view, index }))
    .sort((a, b) => rank(a.view) - rank(b.view) || a.index - b.index)
    .map(({ view }) => ({ view, data: data.get(view.finding.document) }));
}

export function ChecksPanel({
  draft,
  fileName,
  onFix,
  onClose,
}: {
  draft: StudioDraft | null;
  fileName: FileName;
  /** Goes to the finding's field, in Content. */
  onFix: (view: FindingView) => void;
  /** Closes the list, back to the section. */
  onClose?: () => void;
}) {
  const checks = useMemo(() => (draft ? checksOf(draft, fileName) : []), [draft, fileName]);
  return (
    <section className="studio-checks" aria-labelledby="studio-checks-heading">
      <div className="studio-checks__head">
        <h2 id="studio-checks-heading" className="studio-task__heading">
          Checks
        </h2>
        {onClose ? (
          <button type="button" className="studio-barbutton" onClick={onClose}>
            Close
          </button>
        ) : null}
      </div>
      {!draft ? (
        <p className="studio-task__pending">Nothing is checked until a draft is saved.</p>
      ) : checks.length === 0 ? (
        <p>Version {draft.version} of the draft has no findings.</p>
      ) : (
        <ol className="studio-checks__list">
          {checks.map(({ view, data }, index) => {
            const plain = plainWords(view, data);
            return (
              <li
                key={`${view.finding.document}${view.finding.pointer}${view.finding.code}${index}`}
                className="studio-checks__item"
                data-severity={view.finding.severity}
              >
                <p className="studio-checks__line">
                  <span className="studio-checks__severity">
                    {SEVERITY_LABEL[view.finding.severity] ?? view.finding.severity}
                  </span>{' '}
                  <span className="studio-checks__where">{plain.where}:</span> {plain.what}{' '}
                  <button
                    type="button"
                    className="studio-textbutton studio-checks__fix"
                    onClick={() => onFix(view)}
                  >
                    Fix<span className="studio-visually-hidden"> {plain.where}</span>
                  </button>
                </p>
                <details className="studio-checks__details">
                  <summary>Details</summary>
                  <dl className="studio-validation__facts">
                    <div>
                      <dt>Document</dt>
                      <dd>
                        {view.file}
                        {view.finding.line ? `, line ${view.finding.line}` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt>Item</dt>
                      <dd>{view.item}</dd>
                    </div>
                    <div>
                      <dt>Field</dt>
                      <dd>{view.field ?? 'The item itself'}</dd>
                    </div>
                    <div>
                      <dt>Cause</dt>
                      <dd>{view.cause}</dd>
                    </div>
                    <div>
                      <dt>Next</dt>
                      <dd>{plain.next}</dd>
                    </div>
                  </dl>
                </details>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
