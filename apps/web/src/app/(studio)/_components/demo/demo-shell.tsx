'use client';

import type { ContentShape } from '~/lib/studio/content-shape';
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
import { DemoDockStudio } from './demo-dock-view';
import { DemoStudio } from './demo-studio';

// Demo Studio's page shell (#9): it loads the browser backend's chunk, the
// demo's alone, with an import() of its own, so nothing it loads names Owner
// Studio's adapter, over the visitor's own storage,
// with the selection the URL or this browser holds, and hands it to
// DemoStudio. Until the chunk arrives the demo says it's loading; if it
// never does, it says so.

export interface DemoShellProps {
  readonly policy: StudioPolicy;
  /** Whether the page asked for the dock shell (Studio v1.1, §5.7), until Demo's flip. */
  readonly dock?: boolean;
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

export function DemoShell({ policy, setup, dock = false }: DemoShellProps) {
  const { catalog, schemeModes, unit, defaults, reference } = setup;
  // The page's load boundary hears that the shell arrived (row 88c).
  useStudioMounted();
  const [backend, setBackend] = useState<DemoBackend | null>(null);
  const [source, setSource] = useState<DemoSource>('sample');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import('~/lib/demo/browser-backend').then(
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

  const View = dock ? DemoDockStudio : DemoStudio;
  return (
    <View
      catalog={catalog}
      schemeModes={schemeModes}
      policy={policy}
      backend={backend}
      reference={reference ? { name: reference.name, defaults: reference.defaults } : null}
      initialSource={source}
      caseStudy={caseStudySlug(unit.documents.portfolio.model)}
      {...(setup.content ? { content: setup.content } : {})}
      failed={failed && backend === null}
    />
  );
}
