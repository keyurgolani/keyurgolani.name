'use client';

import dynamic from 'next/dynamic';
import { isOwnerBackend } from '~/lib/studio/backend';
import { fileNameOf, namesIn } from '~/lib/studio/documents';
import { blockingCount, publishBlocker } from '~/lib/studio/publication';
import { siteName } from '~/lib/studio/site-name';
import { stateChips, stateLines } from '~/lib/studio/state-model';
import type { SiteEdit } from '~/lib/studio/appearance';
import { ContentEditor } from '../fields/content-editor';
import { FindingsSummary } from '../fields/findings-summary';
import { PublishDialog } from './publish-dialog';
import { ConflictPanel, OrphanPanel } from './conflict-panel';
import { SignOut } from './sign-out';
import { StudioFrame, TaskNav } from './studio-frame';
import { StudioMark } from '../split/studio-split';
import { AppearanceWorkspace } from './appearance-workspace';
import type { OwnerStudio } from './use-owner-studio';

// Publish history loads with its task, never with the rest of /studio.
const HistoryTask = dynamic(() => import('./history-task').then((module) => module.HistoryTask), {
  ssr: false,
  loading: () => (
    <p className="studio-source__note" aria-busy="true">
      Loading the history…
    </p>
  ),
});

// The Owner Studio shell's classic view (#8, Slice 1): the task navigation, the textual state
// model, always on screen, and the content task's expert source mode, over useOwnerStudio.

/** A document's file name as the owner knows it. */
const fileName = fileNameOf;

export function ClassicOwnerView({ studio }: { studio: OwnerStudio }) {
  const {
    csrfToken,
    policy,
    appearance,
    preview,
    tasks,
    active,
    session,
    dispatch,
    backend,
    unavailable,
    verified,
    notice,
    setNotice,
    canSignOut,
    signOutState,
    publishing,
    setPublishing,
    host,
    findings,
    showProblemsInContent,
    canWrite,
    live,
    loadFailed,
    stuck,
    ready,
    failedToLoad,
    dirty,
    contentInSplit,
    workspace,
    reload,
    retry,
    load,
    save,
    saveTogether,
    startAndApply,
    start,
    keepMine,
    go,
    requestSignOut,
    cancelSignOut,
    adoptOrphan,
    dropOrphan,
    edit,
    retryLoad,
  } = studio;
  const lines = stateLines(session);
  const stateList = (
    <dl className="studio-state__lines">
      {lines.map((line) => (
        <div
          key={line.id}
          className="studio-state__line"
          data-state={line.id}
          data-tone={line.tone}
        >
          <dt>{line.label}</dt>
          <dd>{line.text}</dd>
        </div>
      ))}
    </dl>
  );
  const signOutControl = (
    <SignOut
      canSignOut={canSignOut}
      state={signOutState}
      onSignOut={requestSignOut}
      onChoose={(keep) => void go(keep)}
      onCancel={cancelSignOut}
    />
  );

  return (
    <StudioFrame
      status={<p className="studio-shell__signed-in">Signed in</p>}
      actions={signOutControl}
      tasks={tasks}
      current={active?.id}
      workspace={workspace}
      noScript={
        <p className="studio-alert">
          Portfolio Studio needs JavaScript: it reads and saves the draft from the browser. Turn
          JavaScript on for this site, then reload the page.
        </p>
      }
      state={
        <>
          {ready ? (
            stateList
          ) : failedToLoad ? (
            <div className="studio-alert" role="alert">
              <p>
                Studio couldn&apos;t load: the part that reaches the draft and the live site
                didn&apos;t arrive. Check your connection, then reload Studio.
              </p>
              <button
                ref={reload}
                type="button"
                className="studio-button"
                onClick={() => window.location.reload()}
              >
                Reload Studio
              </button>
            </div>
          ) : loadFailed ? (
            <div className="studio-alert" role="alert">
              <p>Studio couldn&apos;t read the draft. {session.error}</p>
              <button ref={retry} type="button" className="studio-button" onClick={retryLoad}>
                Try again
              </button>
            </div>
          ) : (
            <p
              className="studio-state__waiting"
              // Still loading or checking: assistive technology, and #11's cells, wait for it.
              aria-busy={!unavailable && session.phase !== 'expired' ? true : undefined}
            >
              {unavailable
                ? "Studio's storage isn't available in this deployment."
                : session.phase === 'expired'
                  ? 'Signed out.'
                  : verified
                    ? 'Loading the draft…'
                    : 'Checking your session…'}
            </p>
          )}
          <p className="studio-state__notice" role="status">
            {notice}
          </p>
          {session.error && ready ? (
            <p className="studio-alert" role="alert">
              {session.error}
            </p>
          ) : null}
        </>
      }
    >
      {stuck && active ? (
        // Which task couldn't load, so the owner knows where they were.
        <section className="studio-task" aria-labelledby="studio-task-heading">
          <h2 id="studio-task-heading" className="studio-task__heading">
            {active.label}
          </h2>
          <p className="studio-task__pending">
            {failedToLoad
              ? "This task needs the part of Studio that couldn't load."
              : "This task needs the draft, which Studio couldn't read."}
          </p>
        </section>
      ) : null}
      {ready && active ? (
        <section className="studio-task" aria-labelledby="studio-task-heading">
          <h2 id="studio-task-heading" className="studio-task__heading">
            {active.label}
          </h2>
          {session.orphan ? (
            <OrphanPanel
              orphan={session.orphan}
              canAdopt={session.local !== null}
              onAdopt={adoptOrphan}
              onDrop={dropOrphan}
            />
          ) : null}
          {session.conflict && session.local ? (
            <ConflictPanel
              theirs={session.conflict}
              fileName={fileName}
              saving={session.saving}
              onKeepMine={keepMine}
              onTakeTheirs={() => dispatch({ type: 'take-theirs' })}
            />
          ) : null}
          {active.pending ? (
            <p className="studio-task__pending">{active.pending}</p>
          ) : active.id === 'history' ? (
            // Publish history needs the owner's backend: a demo's has no publish or rollback.
            backend && isOwnerBackend(backend) ? (
              <HistoryTask
                backend={backend}
                session={session}
                canPublish={policy.allowed.includes('publish')}
                canRollback={policy.allowed.includes('rollback')}
                onMoved={() => load(backend)}
                catalog={appearance}
              />
            ) : backend ? (
              <p className="studio-task__pending">
                Publish history needs the owner&apos;s store, which this Studio doesn&apos;t have.
              </p>
            ) : null
          ) : active.id === 'validation' ? (
            <FindingsSummary draft={session.draft} dirty={dirty} fileName={fileName} />
          ) : active.id === 'appearance' || (workspace && contentInSplit) ? (
            // One element for both tasks, so the stage, its frame, page, and device stay put.
            <AppearanceWorkspace
              draft={session.draft}
              dirty={dirty}
              saving={session.saving}
              canWrite={canWrite && session.conflict === null && session.orphan === null}
              catalog={appearance}
              csrfToken={csrfToken}
              preview={preview}
              live={session.draft ? null : live}
              chrome={{
                brand: <StudioMark tag={siteName(host, session.draft ?? live) || undefined} site />,
                // Validation is the state line's Checks, which links to it.
                nav: (
                  <TaskNav
                    tasks={tasks.filter((each) => each.id !== 'validation')}
                    current={active.id}
                  />
                ),
                session: signOutControl,
                states: stateChips(session),
                notice,
                announce: setNotice,
                liveNumber: session.live?.seq ?? null,
                publish: {
                  allowed: policy.allowed.includes('publish'),
                  blocker: publishBlocker(session),
                  blocking: session.draft ? blockingCount(session.draft) : 0,
                  ...(backend && isOwnerBackend(backend)
                    ? { open: () => setPublishing(true) }
                    : {}),
                },
              }}
              content={
                active.id === 'content' && session.draft && session.local
                  ? {
                      rail: (
                        <ContentEditor
                          documents={session.local}
                          draft={session.draft}
                          names={namesIn(session.local)}
                          fileName={fileName}
                          readOnly={!canWrite}
                          dirty={dirty}
                          saving={session.saving}
                          onEdit={edit}
                          onSave={() => void save()}
                          saveInBar
                          findings={findings}
                        />
                      ),
                      onSave: (edits: SiteEdit[]) => void saveTogether(edits),
                      showProblems: () => findings.current?.show(),
                    }
                  : null
              }
              onApply={(edits) => void (session.draft ? saveTogether(edits) : startAndApply(edits))}
              {...(active.id === 'appearance' && session.draft
                ? {
                    showProblemsInContent,
                  }
                : {})}
            />
          ) : session.draft && session.local ? (
            <ContentEditor
              documents={session.local}
              draft={session.draft}
              names={namesIn(session.local)}
              fileName={fileName}
              readOnly={!canWrite || session.conflict !== null || session.orphan !== null}
              dirty={dirty}
              saving={session.saving}
              onEdit={edit}
              onSave={() => void save()}
            />
          ) : (
            <div className="studio-task__empty">
              <p>
                There is no working draft yet. Start one from the live revision to edit the
                portfolio and site documents.
              </p>
              {canWrite ? (
                <button
                  type="button"
                  className="studio-button"
                  aria-disabled={session.saving ? true : undefined}
                  onClick={() => void start()}
                >
                  Start a draft
                </button>
              ) : null}
            </div>
          )}
          {workspace && backend && isOwnerBackend(backend) && policy.allowed.includes('publish') ? (
            <PublishDialog
              open={publishing}
              backend={backend}
              session={session}
              catalog={appearance}
              onClose={() => setPublishing(false)}
              onMoved={async (report) => {
                setNotice(report);
                await load(backend);
              }}
            />
          ) : null}
        </section>
      ) : null}
    </StudioFrame>
  );
}
