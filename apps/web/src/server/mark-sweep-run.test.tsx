import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as React from 'react';
import { FIRST_PARTY_PINS } from '@portfolio/variant-contract';
import { MARK_PROBLEM_KINDS, markProblems, type MarkProblem } from './mark-sweep';
import { PAIRS, pagesOf, viewOf } from './sweep-pages';
import { authored, fieldMatcher, rulingProblems, type ContentRuling } from './sweep-text';

// The mark sweep's run (Studio v1.1, §5.4.2): every first-party composition, on every pair and
// every visitor route, in preview renders (`input.marks`), marks every authored string it shows
// with its own field marker, names the text each marker holds, nests no field marker in
// another, and puts the item markers each field's address needs around it (mark-sweep.ts).
// A page the host renders in another composition, such as the fallback, stays outside the
// check: it degrades to section-level clicks (§5.4.2).
//
// What a composition shows in a way no marker can reach is ruled in its quality unit
// (quality/units/<id>.ts) as `marksRuled`: field patterns as `contentRuled` has them, each with
// the kind of problem it silences (that kind alone) and its reason, and where it holds on one
// page alone, that page (`on: '<pair> <route>'`), as for a short value that a page's own word or
// an address repeats. A ruling without a kind or a reason fails, and so does one that matches no
// problem.
//
// No composition is pending: every first-party one is held to the rule, and none can skip it
// (the second test). PORTFOLIO_MARK_SWEEP_ONLY=<id> runs one composition. The report is
// reports/mark-sweep/mark-sweep.json.

// tsx compiles the variants' JSX to React.createElement calls, so the test supplies React.
Object.assign(globalThis, { React });

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const REPORT = `${REPO}reports/mark-sweep/mark-sweep.json`;

const KINDS = MARK_PROBLEM_KINDS;
/** How many problems a failing composition prints. */
const SHOWN = 40;

interface Found extends MarkProblem {
  readonly pair: string;
  readonly route: string;
  readonly ruled?: string;
}

/** Each composition's mark rulings, from its quality unit, and what's wrong with them. */
async function markRulings(ids: readonly string[]): Promise<{
  readonly ruled: ReadonlyMap<string, readonly ContentRuling[]>;
  readonly problems: readonly string[];
}> {
  const ruled = new Map<string, readonly ContentRuling[]>();
  const problems: string[] = [];
  for (const id of ids) {
    const file = `${REPO}quality/units/${id}.ts`;
    if (!existsSync(file)) continue;
    const unit = (await import(pathToFileURL(file).href)) as { marksRuled?: unknown };
    if (!('marksRuled' in unit)) continue;
    const found = rulingProblems(unit.marksRuled, 'marksRuled');
    problems.push(...found.map((problem) => `quality/units/${id}.ts: ${problem}`));
    if (found.length === 0) ruled.set(id, unit.marksRuled as ContentRuling[]);
  }
  return { ruled, problems };
}

const describe = ({ kind, address, route, pair, detail }: Found) =>
  `  ${kind} ${address} on ${pair} ${route}: ${detail}`;

/** What would let a first-party composition skip its marks: a list of pending ids, or a flag. */
const PENDING_LIST = `${REPO}tests/harness/marks-pending.ts`;

test('the quality units read the sweep’s own kinds of problem (the Phase 3 review’s M4)', async () => {
  const { MARK_KINDS } = (await import(
    pathToFileURL(`${REPO}tests/quality/lib/registration.ts`).href
  )) as { MARK_KINDS: readonly string[] };
  assert.deepEqual([...MARK_KINDS], [...KINDS]);
});

test("a first-party composition can't skip its marks", async () => {
  // Every first-party composition is marked (Studio v1.1, §5.4.2), so no list holds one back,
  // and no unit sets a flag that would: `marks: 'pending'`, or any export named for marks but
  // `marksRuled`, whose rulings each silence one kind of problem for a stated reason.
  assert.equal(
    existsSync(PENDING_LIST),
    false,
    'tests/harness/marks-pending.ts is gone: no composition is pending',
  );
  const flags: string[] = [];
  for (const id of Object.keys(FIRST_PARTY_PINS).sort()) {
    const file = `${REPO}quality/units/${id}.ts`;
    if (!existsSync(file)) continue;
    const unit = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
    for (const name of Object.keys(unit)) {
      if (/^marks?(?![a-z])|^marks?[A-Z]/.test(name) && name !== 'marksRuled')
        flags.push(`quality/units/${id}.ts exports ${name}: a composition can't skip its marks`);
    }
  }
  assert.deepEqual(flags, []);
});

test('every first-party composition marks every field it shows, in preview renders, on every pair and visitor route', async (t) => {
  const only = process.env.PORTFOLIO_MARK_SWEEP_ONLY;
  const ids = Object.keys(FIRST_PARTY_PINS)
    .filter((id) => !only || id === only)
    .sort();
  assert.ok(ids.length > 0, `${only} is a first-party composition`);
  const { ruled, problems } = await markRulings(ids);
  assert.deepEqual(problems, [], 'every mark ruling names a field and gives its reason');
  const failures: string[] = [];
  const report: Record<string, unknown> = {};
  for (const id of ids) {
    const rules = (ruled.get(id) ?? []).map((rule) => ({
      ...rule,
      key: `${rule.field} ${rule.kind}${rule.on === undefined ? '' : ` on ${rule.on}`}`,
      match: fieldMatcher(rule.field),
    }));
    const found: Found[] = [];
    for (const pair of PAIRS) {
      const { portfolio } = viewOf(pair);
      const strings = authored(portfolio);
      const sectionKind = (sectionId: string) =>
        portfolio.sections.find((section) => section.id === sectionId)?.kind;
      for (const page of await pagesOf(id, pair, { marks: true })) {
        if (page.composition !== id) continue;
        const here = `${pair.name} ${page.route}`;
        for (const problem of markProblems(page, strings, { sectionKind })) {
          // A ruling silences its own kind, and where it names a page, there alone.
          const rule = rules.find(
            ({ match, kind, on }) =>
              kind === problem.kind &&
              match.test(problem.field) &&
              (on === undefined || on === here),
          );
          found.push({
            ...problem,
            pair: pair.name,
            route: page.route,
            ...(rule ? { ruled: rule.key } : {}),
          });
        }
      }
    }
    const unruled = found.filter((problem) => problem.ruled === undefined);
    const byKind = Object.fromEntries(
      KINDS.map((kind) => [kind, unruled.filter((problem) => problem.kind === kind).length]),
    );
    t.diagnostic(
      `${id}: ${unruled.length} problems (${KINDS.map((kind) => `${kind} ${byKind[kind]}`).join(', ')}), ${found.length - unruled.length} ruled`,
    );
    report[id] = {
      problems: unruled.length,
      byKind,
      ruled: found.length - unruled.length,
      found,
    };
    for (const rule of rules) {
      if (!found.some((problem) => problem.ruled === rule.key)) {
        failures.push(`${id}: the ruling ${rule.key} matches no problem: remove it from the unit`);
      }
    }
    if (unruled.length > 0) {
      const sorted = [...unruled].sort(
        (a, b) =>
          KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
          a.address.localeCompare(b.address) ||
          a.route.localeCompare(b.route),
      );
      failures.push(
        [
          `${id}: ${unruled.length} unruled problems (mark the field, or rule it in the unit's marksRuled)`,
          ...sorted.slice(0, SHOWN).map(describe),
          ...(sorted.length > SHOWN ? [`  …and ${sorted.length - SHOWN} more in the report`] : []),
        ].join('\n'),
      );
    }
  }
  mkdirSync(new URL('.', pathToFileURL(REPORT)), { recursive: true });
  writeFileSync(
    REPORT,
    `${JSON.stringify({ only: only ?? null, compositions: report }, null, 2)}\n`,
  );
  t.diagnostic(`wrote ${REPORT.slice(REPO.length)}`);
  assert.deepEqual(failures, []);
});
