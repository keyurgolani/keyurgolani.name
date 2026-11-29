'use client';

// The dock shell's status region (Studio v1.1, §5.1): what the shell says, near the top bar, in
// a polite live region and, for what went wrong, an assertive one. It shows for a moment, then
// fades: only its look fades, so the text stays in each region for assistive technology and for
// the surface contract's announcements, and the next message replaces it.

export function StatusRegion({ polite, assertive }: { polite: string; assertive: string }) {
  return (
    <div className="studio-status-region">
      <p className="studio-status-region__line" role="status">
        {polite ? (
          <span key={polite} className="studio-status-region__text">
            {polite}
          </span>
        ) : null}
      </p>
      <p className="studio-status-region__line studio-status-region__line--alert" role="alert">
        {assertive ? (
          <span key={assertive} className="studio-status-region__text">
            {assertive}
          </span>
        ) : null}
      </p>
    </div>
  );
}
