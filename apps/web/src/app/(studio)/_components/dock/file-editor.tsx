'use client';

import { useId } from 'react';
import type { DocumentName, SourceDocuments } from '~/lib/studio/documents';
import { SourceMode } from '../shell/source-mode';

// Edit as file (Studio v1.1, §5.4.1): the draft's complete documents as text, full width, for
// whatever the drawer's fields and lists don't reach, under More. The text is saved as written,
// never a model written back, so comments, key order and extension fields stay; it autosaves as
// a field's text does. How the fields edit the documents comes with it.

type FileName = (name: DocumentName, format: 'yaml' | 'json') => string;

export function FileEditor({
  documents,
  names,
  fileName,
  readOnly,
  onEdit,
  onBlur,
}: {
  documents: SourceDocuments;
  names: readonly DocumentName[];
  fileName: FileName;
  readOnly: boolean;
  onEdit: (name: DocumentName, sourceText: string) => void;
  /** A textarea left: its text saves at once, as a field's blur does. */
  onBlur: () => void;
}) {
  const heading = useId();
  const file = fileName('portfolio', documents.portfolio.format);
  return (
    <section className="studio-file" aria-labelledby={heading}>
      <a className="studio-drawer__back" href="#content">
        Back to Content
      </a>
      <h2 id={heading} className="studio-drawer__title">
        Edit as file
      </h2>
      <details className="studio-fields__about">
        <summary>How the fields edit {file}</summary>
        <p className="studio-fields__lede">
          Fields edit the portfolio&apos;s common content in {file}. Each change is made in the
          document&apos;s text, as editing it here would make it, so anything else there stays as
          written. Studio saves the draft as you go and checks it; nothing changes the live site
          until you publish.
        </p>
      </details>
      <div className="studio-file__documents" onBlur={onBlur}>
        <SourceMode
          documents={documents}
          names={names}
          fileName={fileName}
          readOnly={readOnly}
          dirty={false}
          saving={false}
          onEdit={onEdit}
          onSave={() => {}}
          saveInBar
        />
      </div>
    </section>
  );
}
