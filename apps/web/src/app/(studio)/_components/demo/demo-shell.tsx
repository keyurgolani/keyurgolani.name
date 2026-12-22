'use client';

import type { ContentShape } from '~/lib/studio/content-shape';
import { loadYaml, yamlLoaded } from '@portfolio/schema/yaml';
import { useEffect, useState } from 'react';
import type { DemoBackend } from '~/lib/demo/browser-backend';
import { browserStorage, demoStore } from '~/lib/demo/storage';
import {
  caseStudySlug,
  loadSelection,
  sourceFrom,
  type DemoSelection,
  type DemoSource,
  type SchemeModes,
} from '~/lib/demo/url-state';
import type { AppearanceCatalog } from '~/lib/studio/appearance';
import type { StudioPolicy } from '~/lib/studio/backend';
import type { StudioDraft } from '~/lib/studio/documents';
import { useStudioMounted } from '../load/load-boundary';
import { backendHandoff } from './backend-handoff';
import { DemoDockStudio } from './demo-dock-view';

// Demo Studio's page shell (#9): it loads the browser backend's chunk, the
// demo's alone, with an import() of its own, so nothing it loads names Owner
// Studio's adapter, taking the request Studio's entry made for it with the
// shell's when there is one (backend-handoff.ts), over the visitor's own storage,
// with the selection the URL or this browser holds, and hands it to
// Demo Studio, the dock shell (Studio v1.1, §5.7). Until the chunk arrives the demo says it's loading; if it
// never does, it says so.

export interface DemoShellProps {
  readonly policy: StudioPolicy;
  readonly setup: {
    readonly catalog: AppearanceCatalog;
    /** The content schema as Studio reads it (Studio v1.1, §5.4.5), for Demo's list editors. */
    readonly content?: ContentShape;
    readonly schemeModes: SchemeModes;
    readonly unit: { readonly revisionId: string; readonly documents: StudioDraft['documents'] };
    readonly defaults: DemoSelection;
    /** The read-only reference startup verified (#9), or null: then nothing of one is offered. */
    readonly reference: { readonly name: string; readonly defaults: DemoSelection } | null;
  };
}

export function DemoShell({ policy, setup }: DemoShellProps) {
  const { catalog, schemeModes, unit, defaults, reference } = setup;
  // The page's load boundary hears that the shell arrived (row 88c).
  useStudioMounted();
  const [backend, setBackend] = useState<DemoBackend | null>(null);
  const [source, setSource] = useState<DemoSource>('sample');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loading = backendHandoff.take(() => import('~/lib/demo/browser-backend'));
    loading.then(
      ({ browserBackend, storedSelection }) => {
        if (cancelled) return;
        const rules = { catalog, schemeModes };
        const store = demoStore(browserStorage('local'), browserStorage('session'));
        const search = new URLSearchParams(window.location.search);
        // The reference only when the page has one: any other source is the sample.
        const shown = sourceFrom(search, reference !== null);
        const base = shown === 'reference' && reference ? reference.defaults : defaults;
        const { selection } = loadSelection({
          search,
          stored: storedSelection(store, defaults, rules),
          defaults: base,
          rules,
        });
        const loaded = browserBackend({
          unit,
          catalog,
          schemeModes,
          defaults,
          store,
          initial: selection,
        });
        if (shown === 'reference' && reference) loaded.showSource(reference.defaults, selection);
        setSource(shown);
        setBackend(loaded);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [catalog, schemeModes, unit, defaults, reference]);

  // A YAML working copy this tab kept needs yaml, which Demo Studio's first
  // load doesn't carry (#9): until it arrives the demo still says it's
  // loading, and if it never does, it says so, as for the backend. The
  // sample is JSON, so the demo opens on it at once.
  const waitsForYaml = backend !== null && backend.needsYaml() && !yamlLoaded();
  const [, setYamlArrived] = useState(false);
  useEffect(() => {
    if (!waitsForYaml) return;
    let cancelled = false;
    loadYaml().then(
      () => {
        if (!cancelled) setYamlArrived(true);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [waitsForYaml]);
  const shownBackend = waitsForYaml ? null : backend;

  return (
    <DemoDockStudio
      catalog={catalog}
      schemeModes={schemeModes}
      policy={policy}
      backend={shownBackend}
      reference={reference ? { name: reference.name, defaults: reference.defaults } : null}
      initialSource={source}
      caseStudy={caseStudySlug(unit.documents.portfolio.model)}
      {...(setup.content ? { content: setup.content } : {})}
      failed={failed && shownBackend === null}
    />
  );
}
