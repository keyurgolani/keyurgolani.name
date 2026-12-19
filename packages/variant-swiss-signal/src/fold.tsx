import type { ReactNode } from 'react';
import type { Section } from '@portfolio/schema';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { foldLine, headOf, present, rangeOf, splitAside } from './model';
import { derivedMark, fieldMark, itemMark, Mark, type MarkInput } from '@portfolio/kit';
import { chronologyOf, evidenceOf, worksOf } from '@portfolio/kit/sections';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { Joined, Paren, uiLang, Words } from './parts';

// The full record's disclosures (design gate item 8): a section home shows
// closed, as Swiss shows anything it holds back, a ruled head band with the
// title and its parenthetical count as the native <summary>, and the
// section's own frame inside, with its id, so a fragment link to it opens
// the disclosure natively, the Position controller opens it where the
// browser doesn't, and print opens every one. With no script it's a native
// disclosure all the same. Closed, the summary is a ruled table row on the
// column lines: the title (with the owner's own aside, if any), the first
// thing it holds, or for a chronology the latest role, and what it holds
// counted in its own noun at the end, "3 photographs", so a column of folds
// reads as a list of things (lead A's ruling, design review item 10).

/** A value's marks as the fold's first line shows it: its field (derived where squashed), its item. */
function markOf(
  input: MarkInput,
  shown: string,
  value: string | undefined,
  field: readonly AddressSegment[],
  item?: readonly AddressSegment[],
): Readonly<Record<string, string>> {
  if (value === undefined) return {};
  return {
    ...(shown === value ? fieldMark(input, ...field) : derivedMark(input, ...field)),
    ...(item ? itemMark(input, ...item) : {}),
  };
}

/**
 * The marks of the fold's first line: the field it shows and its record's item, outside the
 * section's frame. None for a caption (the media's), a joined chronology line, or a repository.
 */
function firstMarks(
  section: Section,
  input: VariantRenderInput,
  first: string,
): Readonly<Record<string, string>> {
  switch (section.kind) {
    case 'works': {
      const work = worksOf(section, input)[0];
      if (!work || splitAside(work.title).text !== first) return {};
      return markOf(input, first, work.title, ['works', work.id, 'title'], ['works', work.id]);
    }
    case 'evidence': {
      const lead = evidenceOf(section, input)[0];
      if (!lead) return {};
      const key = (['title', 'publication', 'organization', 'statement'] as const).find((one) =>
        present(lead[one]),
      );
      return key
        ? markOf(input, first, lead[key], ['evidence', lead.id, key], ['evidence', lead.id])
        : {};
    }
    case 'practice': {
      if (section.part === 'thesis') return {};
      const part = section.part;
      const groups = input.portfolio.practice?.[part] ?? [];
      const firstItem = () => {
        for (const [g, group] of groups.entries()) {
          const items = (group.items ?? []) as readonly unknown[];
          if (items.length > 0) return { g, item: items[0] };
        }
        return undefined;
      };
      if (part !== 'services' && present(groups[0]?.name)) {
        return markOf(
          input,
          first,
          groups[0]!.name,
          ['practice', part, 0, 'name'],
          ['practice', part, 0],
        );
      }
      const found = firstItem();
      if (!found) return {};
      const at: AddressSegment[] = ['practice', part, found.g, 'items', 0];
      return typeof found.item === 'string'
        ? markOf(input, first, found.item, at, ['practice', part, found.g])
        : markOf(input, first, (found.item as { name?: string }).name, [...at, 'name'], at);
    }
    case 'focus':
      return markOf(input, first, section.items[0], ['sections', section.id, 'items', 0]);
    case 'custom': {
      const item = section.items?.[0];
      return item
        ? markOf(
            input,
            first,
            item.title,
            ['sections', section.id, 'items', 0, 'title'],
            ['sections', section.id, 'items', 0],
          )
        : {};
    }
    default:
      return {};
  }
}

/**
 * A chronology's first line in a preview render: its latest role, else its first entry, its title,
 * organization and span each in its Mark, under the entry's item, as foldLine() joins them.
 */
function ChronologyFirst({
  section,
  input,
}: {
  section: Extract<Section, { kind: 'chronology' }>;
  input: VariantRenderInput;
}) {
  const entries = chronologyOf(section, input);
  const entry = entries.find((one) => one.kind === 'role') ?? entries[0];
  if (!entry) return null;
  const title = entry.title.replace(/\s+/g, ' ').trim();
  return (
    <Mark input={input} item={['chronology', entry.id]}>
      <Joined
        input={input}
        parts={[
          [title, ['chronology', entry.id, 'title']],
          [entry.organization, ['chronology', entry.id, 'organization']],
          [rangeOf(entry.period)?.text, undefined],
        ]}
      />
    </Mark>
  );
}

export function Fold({
  section,
  input,
  children,
}: {
  section: Section;
  input: VariantRenderInput;
  children: ReactNode;
}) {
  const lang = uiLang(input.portfolio.locale);
  const head = headOf(section, input);
  const aside = present(section.title) ? splitAside(section.title!).aside : undefined;
  const line = foldLine(section, input);
  return (
    <details className="ss-fold" data-ss-fold="">
      <summary className="ss-fold__summary">
        {/* The section's heading, in the summary, so a closed fold stays in heading
            navigation; the frame's own heading inside is display: none (styles.css),
            still naming the section through aria-labelledby. */}
        <h3
          className="ss-fold__title"
          data-type-role="title"
          // The summary sits outside the section's frame: the section's item goes with its title.
          {...itemMark(input, 'sections', section.id)}
          {...(head.hidden
            ? {}
            : aside
              ? derivedMark(input, 'sections', section.id, 'title')
              : fieldMark(input, 'sections', section.id, 'title'))}
        >
          {head.hidden ? <Words lang={lang}>{head.title}</Words> : head.title}
          {aside ? (
            <>
              {' '}
              <Paren>{aside}</Paren>
            </>
          ) : null}
        </h3>
        {/* The first item is the content's own first line: shown closed, never read twice. */}
        {line.first ? (
          <span
            className="ss-fold__first"
            data-type-role="body-compact"
            lang={line.firstLang}
            aria-hidden="true"
            {...firstMarks(section, input, line.first)}
          >
            {section.kind === 'chronology' && input.marks ? (
              <ChronologyFirst section={section} input={input} />
            ) : (
              line.first
            )}
          </span>
        ) : null}
        {line.count ? (
          <span className="ss-fold__count ss-num" data-type-role="body-compact">
            <span className="ss-hidden">, </span>
            <Words lang={lang}>{line.count}</Words>
          </span>
        ) : null}
      </summary>
      {children}
    </details>
  );
}
