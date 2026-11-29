'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AppearanceCatalog } from '~/lib/studio/appearance';
import type { OwnerBackend } from '~/lib/studio/backend';
import type { DraftSession } from '~/lib/studio/draft-session';
import {
  describeMove,
  liveSentence,
  moveWithRecovery,
  newIdempotencyKey,
  publishBlocker,
  publishRequest,
  draftFindings,
} from '~/lib/studio/publication';
import { fileNameOf } from '~/lib/studio/documents';
import { plainWords } from '~/lib/studio/findings';
import { checksOf } from '../dock/checks-panel';
import { publishSummary } from '~/lib/studio/publish-summary';
import { Icon } from '../split/icons';

// The workspace's publish confirmation (the round 4 design review's P1-9, the
// Studio mockup's studio-owner-publish, brief §3.2 and dossier 3.7): Publish
// in the top bar asks here first, over the split, rather than leaving for the
// Publish history task. It names the draft version, the live revision, and
// what replaces it, what visitors will see change, and the checks on that
// version, and its Publish stays off, with the reason, until they pass. The
// move is the history task's: one idempotency key for this confirmation, the
// same recovery when no answer comes, and a report of what live.get says
// afterwards, never what the move answered.

export function PublishDialog({
  open,
  backend,
  session,
  catalog,
  onClose,
  onMoved,
  blockingFirst = false,
  onSeeAllChecks,
  held: heldBy = null,
}: {
  open: boolean;
  backend: OwnerBackend;
  session: DraftSession;
  catalog: AppearanceCatalog;
  onClose: () => void;
  /** After the move: what to say, then the shell reads the draft and live state again. */
  onMoved: (report: string) => Promise<void>;
  /**
   * Studio v1.1 (§5.6): the findings that block publishing, one line each, first under the
   * checks, since Publish stays available while one holds it.
   */
  blockingFirst?: boolean;
  /** Studio v1.1's See all checks: the full findings list, after the dialog closes. */
  onSeeAllChecks?: () => void;
  /**
   * Why the draft can't go yet beyond the session's own reasons (Studio v1.1's autosave): a Look
   * change still saving, or one that didn't save. Publish holds, with it as the reason.
   */
  held?: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const ids = useId();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  // The live revision's site, read once the dialog opens, for what visitors will see change.
  const liveId = session.live?.liveRevisionId ?? null;
  const [liveSite, setLiveSite] = useState<{ id: string; model: unknown } | null>(null);
  // A live revision whose read failed, so the dialog says it can't list the changes (C-L1).
  const [unread, setUnread] = useState<string | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      // Keep editing is the safe default, as the mockup has it.
      keep.current?.focus();
    }
    if (!open && element.open) element.close();
  }, [open]);

  useEffect(() => {
    if (!open || liveId === null || liveSite?.id === liveId || unread === liveId) return;
    let current = true;
    void backend.revision(liveId).then(
      (read) => {
        if (!current) return;
        if (read.kind === 'read' && read.value) {
          setLiveSite({ id: liveId, model: read.value.documents.site.model });
        } else {
          setUnread(liveId);
        }
      },
      () => {
        if (current) setUnread(liveId);
      },
    );
    return () => {
      current = false;
    };
  }, [open, liveId, liveSite, unread, backend]);
  // What the dialog knows of the live revision yet: read, still reading, or not to be read.
  const liveNote =
    liveId === null || liveSite?.id === liveId
      ? null
      : unread === liveId
        ? "Couldn't read the live revision, so changes aren't listed."
        : "Reading what's live…";

  const draft = session.draft;
  const request = heldBy === null ? publishRequest(session) : null;
  const summary = draft
    ? publishSummary({
        draft,
        live: session.live,
        liveSite: liveSite?.id === liveId ? liveSite.model : null,
        catalog,
        blocker: heldBy ?? publishBlocker(session),
      })
    : null;
  const held = !request || !summary || !summary.passes || busy;
  // The findings, blocking ones first (Studio v1.1, §5.6), for the list under the checks: read
  // once a draft and an open dialog ask for them, never on every render of a closed one.
  const checks = useMemo(
    () => (open && blockingFirst && draft ? checksOf(draft, fileNameOf) : []),
    [open, blockingFirst, draft],
  );
  const blocking = checks.filter(({ view }) => view.finding.severity !== 'warning');
  const checkCount = draft ? draftFindings(draft).length : 0;

  async function publish() {
    if (held || !request) return;
    setBusy(true);
    setProgress('Publishing…');
    const before = liveId;
    const result = await moveWithRecovery({
      send: (idempotencyKey) => backend.publish({ ...request, idempotencyKey }),
      readLive: () => backend.live(),
      key: newIdempotencyKey(),
      onRetry: (seen) => setProgress(`No answer yet, so Studio asked again. ${liveSentence(seen)}`),
    });
    const report = describeMove('publish', result, draft?.documents ?? null, before);
    setBusy(false);
    setProgress('');
    onClose();
    if (result.outcome.kind === 'signed-out') return;
    await onMoved(report);
  }

  return (
    <dialog
      ref={dialog}
      className="studio-dialog studio-publish"
      aria-labelledby={`${ids}-heading`}
      aria-describedby={`${ids}-lede`}
      onCancel={(event) => {
        // Escape mid-move would close the dialog while the publish it confirmed still runs.
        if (busy) event.preventDefault();
      }}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {summary ? (
        <>
          <h2 id={`${ids}-heading`}>{summary.heading}</h2>
          <p id={`${ids}-lede`} className="studio-publish__lede">
            {summary.lede}
          </p>
          {liveNote ? <p className="studio-publish__live">{liveNote}</p> : null}
          {summary.rows.length > 0 ? (
            <dl className="studio-publish__rows">
              {summary.rows.map((row) => (
                <div key={row.label} className="studio-publish__row">
                  <dt>{row.label}</dt>
                  <dd>
                    {row.value}
                    {row.note ? <span className="studio-publish__note">{row.note}</span> : null}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          <p className="studio-publish__checks" data-tone={summary.passes ? 'ok' : 'attention'}>
            <Icon name={summary.passes ? 'check' : 'alert'} />
            {summary.checks}
          </p>
          {summary.reason ? (
            <p id={`${ids}-why`} className="studio-publish__why">
              {summary.reason}
            </p>
          ) : null}
          {blockingFirst && draft && blocking.length > 0 ? (
            <ul className="studio-publish__blocking" aria-label="What blocks publishing">
              {blocking.map(({ view, data }, index) => {
                const plain = plainWords(view, data);
                return (
                  <li key={`${view.finding.document}${view.finding.pointer}${index}`}>
                    <strong>{plain.where}:</strong> {plain.what}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {onSeeAllChecks && draft && checkCount > 0 ? (
            <p className="studio-publish__all">
              <button
                type="button"
                className="studio-textbutton"
                onClick={() => {
                  if (busy) return;
                  onClose();
                  onSeeAllChecks();
                }}
              >
                See all checks
              </button>
            </p>
          ) : null}
          <p className="studio-publish__progress" role="status">
            {progress}
          </p>
          <div className="studio-dialog__actions studio-publish__actions">
            <button
              ref={keep}
              type="button"
              className="studio-barbutton"
              onClick={() => {
                if (!busy) onClose();
              }}
            >
              Keep editing
            </button>
            <button
              type="button"
              className="studio-barbutton studio-barbutton--primary"
              aria-disabled={held ? true : undefined}
              aria-describedby={summary.reason ? `${ids}-why` : undefined}
              onClick={() => void publish()}
            >
              {busy ? 'Publishing…' : summary.action}
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 id={`${ids}-heading`}>Nothing to publish</h2>
          <p id={`${ids}-lede`}>There&apos;s no saved draft to publish.</p>
          <div className="studio-dialog__actions">
            <button ref={keep} type="button" className="studio-barbutton" onClick={onClose}>
              Keep editing
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
