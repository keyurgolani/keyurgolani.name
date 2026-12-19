import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DocumentName, DraftFinding } from '~/lib/studio/documents';
import { draft } from '~/lib/studio/test-support';
import { ChecksPanel } from './checks-panel';
import { PublishButton } from './publish-button';

// Checks and Publish in the dock shell (Studio v1.1, §5.6): a finding a line, blocking first,
// its details closed until asked; Publish carrying the count and held only for a session that
// can't publish.

const fileName = (name: DocumentName, format: 'yaml' | 'json') =>
  `${name}.${format === 'yaml' ? 'yml' : 'json'}`;

const PORTFOLIO = `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: Rowan
chronology:
${Array.from({ length: 32 }, (_, at) => `  - id: role-${at}\n    title: Role ${at}\n    organizationUrl: https://example.com/${at}`).join('\n')}
`;

const warning = (at: number): DraftFinding => ({
  code: 'origin.sample',
  severity: 'warning',
  document: 'portfolio',
  pointer: `/chronology/${at}/organizationUrl`,
  line: 8 + at * 3,
  message: `/chronology/${at}/organizationUrl links to a sample address.`,
  remediation: 'Replace the sample address with your own, or remove the link.',
});

const BLOCK: DraftFinding = {
  code: 'schema.invalid',
  severity: 'blocks-publish',
  document: 'portfolio',
  pointer: '/identity/name',
  line: 5,
  message: '/identity/name is too short.',
  remediation: 'Give the portfolio its full name.',
};

const draftWith32WarningsAnd1Block = draft(4, PORTFOLIO, {
  diagnostics: [...Array.from({ length: 32 }, (_, at) => warning(at)), BLOCK],
});

test('the checks list is one line a finding, blocking first, its details closed until asked', () => {
  const html = renderToStaticMarkup(
    <ChecksPanel draft={draftWith32WarningsAnd1Block} fileName={fileName} onFix={() => {}} />,
  );
  const items = [...html.matchAll(/<li[^>]*>/g)];
  assert.equal(items.length, 33);
  assert.match(html, /<li[^>]*><p[^>]*><span[^>]*>Blocks publishing<\/span>/);
  assert.equal((html.match(/<details(?! open)[^>]*>/g) ?? []).length, 33);
  assert.equal((html.match(/<details[^>]*open/g) ?? []).length, 0);
  // Plain words, never a pointer, and a Fix on each line.
  assert.ok(html.includes('The organization link still points at a sample address.'));
  const lines = [...html.matchAll(/<p class="studio-checks__line">(.*?)<\/p>/g)].map(
    ([, line]) => line!,
  );
  assert.equal(lines.length, 33);
  assert.ok(
    lines.every((line) => !line.includes('/chronology/')),
    'no pointer in a line',
  );
  assert.equal((html.match(/>Fix<span/g) ?? []).length, 33);
});

test('with no draft or no findings, Checks says so', () => {
  assert.match(
    renderToStaticMarkup(<ChecksPanel draft={null} fileName={fileName} onFix={() => {}} />),
    /Nothing is checked until a draft is saved\./,
  );
  assert.match(
    renderToStaticMarkup(
      <ChecksPanel draft={draft(2, PORTFOLIO)} fileName={fileName} onFix={() => {}} />,
    ),
    /Version 2 of the draft has no findings\./,
  );
});

test('Publish carries the findings count in its name, and is held only when this session cannot publish', () => {
  const counted = renderToStaticMarkup(
    <PublishButton count={33} blocking={1} onOpen={() => {}} disabledReason={null} />,
  );
  assert.match(counted, /aria-label="Publish, 33 checks found"/);
  assert.doesNotMatch(counted, /aria-disabled/);
  assert.match(counted, />Publish<span[^>]*aria-hidden="true">33<\/span>/);
  const clean = renderToStaticMarkup(
    <PublishButton count={0} blocking={0} onOpen={() => {}} disabledReason={null} />,
  );
  assert.match(clean, /aria-label="Publish"/);
  const held = renderToStaticMarkup(
    <PublishButton
      count={0}
      blocking={0}
      onOpen={() => {}}
      disabledReason="This session can't publish."
    />,
  );
  assert.match(held, /aria-disabled="true"/);
  assert.match(held, /This session can&#x27;t publish\./);
});
