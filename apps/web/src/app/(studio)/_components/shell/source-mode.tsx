'use client';

import type { DocumentName, SourceDocuments } from '~/lib/studio/documents';

// Edit as file's documents (#8, Slice 1; Studio v1.1, §5.4.1): the draft's complete portable
// documents as text, one field each, in their own formats. What saves is the text as written,
// never a model parsed and written back, so comments, key order, and safe extension fields stay
// as they are. The dock shell autosaves it; the store checks it on save with #4's validator, the
// same boundary every other way in has. Draft text goes in the save's JSON body, never a URL.

export function SourceMode({
  documents,
  names,
  fileName,
  readOnly,
  onEdit,
}: {
  documents: SourceDocuments;
  names: readonly DocumentName[];
  fileName: (name: DocumentName, format: 'yaml' | 'json') => string;
  readOnly: boolean;
  onEdit: (name: DocumentName, sourceText: string) => void;
}) {
  return (
    <div className="studio-source">
      {names.map((name) => {
        const document = documents[name];
        if (!document) return null;
        const id = `studio-source-${name}`;
        const file = fileName(name, document.format);
        return (
          <div key={name} className="studio-source__document">
            <label className="studio-label" htmlFor={id}>
              {file}
            </label>
            <textarea
              id={id}
              className="studio-source__text"
              data-document={name}
              value={document.sourceText}
              readOnly={readOnly}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              rows={18}
              onChange={(event) => onEdit(name, event.target.value)}
            />
          </div>
        );
      })}
      {readOnly ? <p className="studio-source__note">Resolve the notice above first.</p> : null}
    </div>
  );
}
