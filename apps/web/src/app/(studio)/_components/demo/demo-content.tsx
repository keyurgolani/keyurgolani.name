'use client';

import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { DemoBackend, LocalSources } from '~/lib/demo/browser-backend';
import type { ExportResult } from '~/lib/demo/export';
import {
  sizeRefusal,
  type ImportInput,
  type ImportRefusal,
  type ImportResult,
} from '~/lib/demo/import';
import { Icon } from '../split/icons';

// Demo Studio's Content task (#9, design note section 3), the rail of the
// same split Appearance has, beside the same live stage (DEM-1): `Export
// setup`, the panel's main action, which writes the current source, the
// imported pair or the sample, as two YAML files; then a drop zone for
// exactly two documents, a portfolio and a site, dropped on it or picked
// with its "Choose two files" button, which #137's import reads in its
// module worker. The native picker stays in the page, out of sight, as the
// one input both paths fill. Everything the import or
// the export says shows as text, never as markup: a finding's pointer and
// message, the remote media it lists by kind and host, what it couldn't
// check, and why it refused. A pick is checked by its count and sizes
// before a byte of it is read. An import runs to its answer if the visitor
// leaves the task, and the task shows that answer when they come back,
// unless Reset demo came in between. A working copy this tab kept shows its
// findings again from the worker's check of it. Nothing here logs, and nothing
// leaves the browser: the files go to the worker, and the export to two
// Blob links in this document.

/** What a refusal says, by its code: never a value from the files. */
export const REFUSAL_TEXT: Readonly<Record<ImportRefusal, string>> = {
  too_many_files: 'Pick exactly two files: one portfolio document and one site document.',
  not_one_document: 'Pick one portfolio document and one site document.',
  too_large: "A file is over 1 MiB, so it wasn't read.",
  parse_limits:
    "A document goes past the import's limits on size, nesting, anchors, or aliases, so it wasn't read.",
  invalid: "The documents don't pass the checks, so nothing was imported.",
  timeout: 'The import took longer than 5 seconds, so it stopped and nothing was imported.',
  worker_unavailable: "The import couldn't start in this browser, so nothing was read.",
};

const OMITTED_TEXT: Readonly<Record<ExportResult['disclosure']['omitted'][number], string>> = {
  'appearance-selection':
    'the appearance you picked in the demo, which this browser keeps apart from the site document',
  'local-images': 'images picked in this browser',
  'yaml-comments': 'comments in your YAML, since the files are written from the data',
};

/** What the report says of a working copy this tab kept, checked again. */
export const KEPT_TEXT = {
  imported: 'The preview shows the documents this tab kept, and only this tab keeps them.',
  refused:
    "The documents this tab kept don't pass the checks now. Import another pair, or use Reset demo in Appearance for the sample.",
  unchecked:
    "The documents this tab kept couldn't be checked again here, so their findings don't show.",
} as const;

/** What the report's status line says. */
function statusOf(result: ImportResult, kept: boolean): string {
  if (result.kind === 'imported') {
    return kept
      ? KEPT_TEXT.imported
      : 'Imported. The preview shows your documents, and only this tab keeps them.';
  }
  if (!kept) return REFUSAL_TEXT[result.code];
  return result.code === 'timeout' || result.code === 'worker_unavailable'
    ? KEPT_TEXT.unchecked
    : KEPT_TEXT.refused;
}

/** The import's answer, as lines of text: for a pick, or for the working copy this tab `kept`. */
export function ImportReport({
  result,
  kept = false,
}: {
  readonly result: ImportResult;
  readonly kept?: boolean;
}) {
  const findings = result.diagnostics;
  return (
    <div className="studio-import__report" data-import={result.kind} data-kept={kept || undefined}>
      <p role="status">{statusOf(result, kept)}</p>
      {findings.length > 0 ? (
        <ul className="studio-import__findings" aria-label="Findings">
          {findings.map((finding, index) => (
            <li key={index} data-code={finding.code}>
              {`${finding.document} ${finding.pointer || '/'}${
                finding.line !== undefined ? `, line ${finding.line}` : ''
              }: ${finding.message} ${finding.remediation}`}
            </li>
          ))}
        </ul>
      ) : null}
      {result.kind === 'imported' && result.remoteImages.length > 0 ? (
        <>
          <p>
            {`The demo loads no remote media, so ${result.remoteImages.length} item${
              result.remoteImages.length === 1 ? '' : 's'
            } show${result.remoteImages.length === 1 ? 's' : ''} as a placeholder:`}
          </p>
          <ul className="studio-import__remote" aria-label="Remote media">
            {result.remoteImages.map((remote, index) => (
              <li key={index}>{`${remote.kind} from ${remote.host} (${remote.pointer})`}</li>
            ))}
          </ul>
        </>
      ) : null}
      {result.kind === 'imported' && result.unchecked && result.unchecked.length > 0 ? (
        // In plain words, the check names behind a disclosure for whoever asks (the review's
        // polish: internal names stay out of plain view).
        <>
          <p>{`Some of the published site's checks don't run in the demo: ${uncheckedWords(result.unchecked)}.`}</p>
          <details className="studio-import__unchecked">
            <summary>Which checks</summary>
            <p>{result.unchecked.join(', ')}</p>
          </details>
        </>
      ) : null}
    </div>
  );
}

/** What each check the demo can't run is about, as the owner reads it. */
function uncheckedWord(name: string): string {
  if (name === 'origin.sample') return 'sample links';
  if (name === 'origin.stale') return 'out-of-date links';
  if (name.startsWith('site.appearanceInputs.')) return 'generated color schemes';
  if (name.startsWith('site.appearance.')) return 'the appearance the site names';
  if (name.startsWith('site.routes.')) return 'page settings';
  if (name.startsWith('site.variantControls.')) return "the layout's own settings";
  if (name === 'derived.unapproved') return 'changed images and data';
  if (name === 'id.reused' || name === 'urls.vanished') return 'what the live site already has';
  if (name.startsWith('validator:')) return "an extension's checks";
  return 'a few others';
}

/** The checks the demo can't run, in words, each once, the catch-all last. */
export function uncheckedWords(names: readonly string[]): string {
  const words = [...new Set(names.map(uncheckedWord))];
  const others = words.indexOf('a few others');
  if (others >= 0) words.push(...words.splice(others, 1));
  return words.length > 1
    ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
    : (words[0] ?? '');
}

/** The export's disclosure, as text. */
export function ExportDisclosure({
  disclosure,
}: {
  readonly disclosure: ExportResult['disclosure'];
}) {
  return (
    <div className="studio-export__disclosure">
      <p>{`Schema versions: portfolio ${disclosure.schemaVersions.portfolio}, site ${disclosure.schemaVersions.site}.`}</p>
      {disclosure.omitted.length > 0 ? (
        <p>{`Left out: ${disclosure.omitted.map((each) => OMITTED_TEXT[each]).join('; ')}.`}</p>
      ) : null}
      {disclosure.overImportCap.map((document) => (
        <p key={document} role="alert">
          {`${document}.yml is over the 1 MiB import cap, so it won't import again.`}
        </p>
      ))}
    </div>
  );
}

/** A picked file as the import reads it: its bytes. */
async function inputOf(file: File): Promise<ImportInput> {
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

export interface ContentTaskProps {
  readonly backend: DemoBackend;
  /** The local source changed: the frame shows it. */
  readonly onSource: (sources: LocalSources | null) => void;
}

/** Why the files picked can't be read, by their count and sizes alone, before any is: the core's own rule. */
export function pickRefusal(files: ArrayLike<{ readonly size: number }>): ImportRefusal | null {
  return sizeRefusal(Array.from(files, ({ size }) => size));
}

export function ContentTask({ backend, onSource }: ContentTaskProps) {
  // An import picked before the task was last open is still running, or answered.
  const [busy, setBusy] = useState(() => backend.importing() !== null);
  const [report, setReport] = useState<{
    readonly result: ImportResult;
    readonly kept: boolean;
  } | null>(() => {
    const last = backend.lastImport();
    return last ? { result: last, kept: false } : null;
  });
  const [exported, setExported] = useState<{
    readonly links: readonly { readonly name: string; readonly href: string }[];
    readonly disclosure: ExportResult['disclosure'];
  } | null>(null);
  const [exportFailed, setExportFailed] = useState(false);
  // A drag of files over the drop zone, which it shows.
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let open = true;
    const running = backend.importing();
    if (running) {
      // The import this task started before it closed: its answer, once it comes.
      const done = (answer: ImportResult | null) => {
        if (!open) return;
        setBusy(false);
        if (answer) setReport({ result: answer, kept: false });
      };
      running.then(done, () => done(null));
    } else if (!backend.lastImport() && backend.localSources()) {
      // The working copy this tab kept: its findings and notices, from the worker's check again.
      void backend.report().then((result) => {
        if (open && result) setReport((shown) => shown ?? { result, kept: true });
      });
    }
    return () => {
      open = false;
    };
  }, [backend]);

  // Each export's Blob URLs go when the next comes, or the task does.
  useEffect(
    () => () => {
      for (const link of exported?.links ?? []) URL.revokeObjectURL(link.href);
    },
    [exported],
  );

  async function pick(files: FileList | null) {
    if (!files || files.length === 0) return;
    setExported(null);
    // Too many, too few, or too big: refused before a byte is read.
    const early = pickRefusal(files);
    if (early) {
      setReport({ result: { kind: 'refused', code: early, diagnostics: [] }, kept: false });
      return;
    }
    setBusy(true);
    try {
      const inputs = await Promise.all([...files].map(inputOf));
      // It runs to its answer if the task closes meanwhile: Studio's frame shows what it imported.
      const answer = await backend.importFiles(inputs);
      // Reset demo came while the worker read them: nothing to show.
      if (!answer) return;
      setReport({ result: answer, kept: false });
      if (answer.kind === 'imported') onSource(backend.localSources());
    } catch {
      setReport({
        result: { kind: 'refused', code: 'worker_unavailable', diagnostics: [] },
        kept: false,
      });
    } finally {
      setBusy(false);
    }
  }

  async function exportSetup() {
    setExportFailed(false);
    try {
      const { exportUnit } = await import('~/lib/demo/export');
      const { files, disclosure } = exportUnit({ sources: backend.sources() }, 'yaml');
      setExported({
        links: files.map(({ name, text }) => ({
          name,
          href: URL.createObjectURL(new Blob([text], { type: 'application/yaml' })),
        })),
        disclosure,
      });
    } catch {
      setExported(null);
      setExportFailed(true);
    }
  }

  function onDrag(event: DragEvent<HTMLDivElement>) {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    // Taking the drag is what lets it drop here, rather than the browser opening the file.
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
    if (!busy) setOver(true);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    setOver(false);
    if (!busy) void pick(event.dataTransfer.files);
  }

  const local = backend.localSources() !== null;
  return (
    <div className="studio-content studio-transfer">
      <div className="studio-export">
        <button
          type="button"
          className="studio-barbutton studio-barbutton--primary studio-export__action"
          aria-describedby="studio-demo-export-hint"
          onClick={() => void exportSetup()}
        >
          <Icon name="download" />
          Export setup
        </button>
        <p className="studio-export__hint" id="studio-demo-export-hint">
          {local
            ? 'Writes your imported documents as two YAML files.'
            : "Writes the sample's documents as two YAML files."}
        </p>
        {exportFailed ? (
          <p className="studio-alert" role="alert">
            The documents couldn&apos;t be exported.
          </p>
        ) : null}
        {exported ? (
          <>
            <ul className="studio-export__files" aria-label="Exported files">
              {exported.links.map((link) => (
                <li key={link.name}>
                  <a className="studio-export__file" href={link.href} download={link.name}>
                    <Icon name="doc" />
                    {`Download ${link.name}`}
                  </a>
                </li>
              ))}
            </ul>
            <ExportDisclosure disclosure={exported.disclosure} />
          </>
        ) : null}
      </div>
      <div className="studio-import">
        <div
          className="studio-drop"
          data-over={over || undefined}
          aria-busy={busy || undefined}
          onDragEnter={onDrag}
          onDragOver={onDrag}
          onDragLeave={(event) => {
            // Leaving for one of its own children is still over it.
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
          }}
          onDrop={onDrop}
        >
          <Icon name="upload" className="studio-drop__icon" />
          <label className="studio-drop__title" htmlFor="studio-demo-import">
            Import your portfolio and site documents
          </label>
          <p className="studio-drop__hint" id="studio-demo-import-hint">
            Two files, YAML or JSON, up to 1 MiB each. Drop them here: they&apos;re read in this
            browser and never leave it.
          </p>
          <button
            type="button"
            className="studio-barbutton studio-drop__choose"
            aria-describedby="studio-demo-import-hint"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            Choose two files
          </button>
          {/* The one input a drop and the button both fill: out of sight, and out of the tab
              order, since the button is the way to it by keyboard. */}
          <input
            ref={picker}
            id="studio-demo-import"
            className="studio-visually-hidden"
            type="file"
            multiple
            accept=".yml,.yaml,.json,application/json"
            aria-describedby="studio-demo-import-hint"
            tabIndex={-1}
            disabled={busy}
            onChange={(event) => {
              const input = event.currentTarget;
              void pick(input.files).finally(() => {
                input.value = '';
              });
            }}
          />
        </div>
        {busy ? (
          <p className="studio-import__busy" aria-busy="true">
            Importing…
          </p>
        ) : report ? (
          <ImportReport result={report.result} kept={report.kept} />
        ) : null}
      </div>
    </div>
  );
}
