'use client';

// Publish in the dock shell's top bar (Studio v1.1, §5.6): it carries a small count when the
// checks find something, and stays available while a finding blocks, since its dialog shows the
// blocking items first and holds the publish there. It's held only when this session can't
// publish at all, with that reason as its description.

export function PublishButton({
  count,
  blocking,
  onOpen,
  disabledReason,
}: {
  /** Every finding on the saved draft. */
  count: number;
  /** The findings that block publishing. */
  blocking: number;
  onOpen: () => void;
  /** Why this session can't publish, or null when it can. */
  disabledReason: string | null;
}) {
  const label =
    count > 0 ? `Publish, ${count === 1 ? '1 check' : `${count} checks`} found` : 'Publish';
  return (
    <span className="studio-publish-button">
      <button
        type="button"
        className="studio-barbutton studio-barbutton--primary"
        aria-haspopup="dialog"
        aria-label={label}
        aria-disabled={disabledReason ? true : undefined}
        aria-describedby={disabledReason ? 'studio-publish-held' : undefined}
        data-blocking={blocking > 0 ? '' : undefined}
        onClick={() => {
          if (!disabledReason) onOpen();
        }}
      >
        Publish
        {count > 0 ? (
          <span className="studio-publish-button__count" aria-hidden="true">
            {count}
          </span>
        ) : null}
      </button>
      {disabledReason ? (
        <span id="studio-publish-held" className="studio-visually-hidden">
          {disabledReason}
        </span>
      ) : null}
    </span>
  );
}
