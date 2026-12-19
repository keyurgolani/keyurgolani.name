import { Fragment, type ReactNode } from 'react';
import type { Section } from '@portfolio/schema';
import { Mark } from '@portfolio/kit';
import { chronologyOf, evidenceOf, worksOf } from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { foldLine, headOf, present, rangeOf, squash } from './model';
import { entryMarks, Fields, Hidden, uiLang, Words } from './parts';

// A fold of the full record (design gate item 8): one more lite of its
// band's pane, a native disclosure whose summary is a row of content, the
// section's heading, the first thing it holds in the owner's words and what
// it holds counted ("3 talks"), with a bead at its start that is hollow
// while closed and filled while open, the bead the chronology rail uses for
// study and work. Inside is the section's own frame, with its id, so a
// fragment link opens it (natively where the engine does, by the sky
// enhancement elsewhere), print opens every one, and with no script it's a
// native disclosure all the same. The frame's own heading is hidden inside
// (styles.css) and still names the section through aria-labelledby; the
// summary's heading keeps the section in heading navigation while closed.

/**
 * The fold's first line in a preview render: the field it shows in its Mark with its record's item,
 * outside the section's frame (derived where the line squashes or flattens it). In a public render,
 * the line as foldLine() gives it. A repository's name isn't the owner's field.
 */
function FirstLine({
  section,
  input,
  first,
}: {
  section: Section;
  input: VariantRenderInput;
  first: string;
}): ReactNode {
  if (!input.marks) return first;
  const mark = (
    value: string | undefined,
    at: readonly AddressSegment[],
    item?: readonly AddressSegment[],
  ) =>
    value === undefined ? (
      first
    ) : (
      <Mark input={input} at={at} item={item} derived={squash(value) !== first}>
        {first}
      </Mark>
    );
  switch (section.kind) {
    case 'works': {
      const works = worksOf(section, input);
      const work = works[0];
      if (!work) return first;
      const caption =
        works.length === 1
          ? (work.media ?? []).findIndex(
              (media) => present(media.caption) && squash(media.caption) === first,
            )
          : -1;
      if (caption >= 0 && squash(work.title) !== first) {
        return mark(
          work.media![caption]!.caption,
          ['works', work.id, 'media', caption, 'caption'],
          ['works', work.id],
        );
      }
      return squash(work.title) === first
        ? mark(work.title, ['works', work.id, 'title'], ['works', work.id])
        : first;
    }
    case 'evidence': {
      const lead = evidenceOf(section, input)[0];
      if (!lead) return first;
      const key = (['title', 'publication', 'organization', 'statement'] as const).find((one) =>
        present(lead[one]),
      );
      return key ? mark(lead[key], ['evidence', lead.id, key], ['evidence', lead.id]) : first;
    }
    case 'chronology': {
      const entries = chronologyOf(section, input);
      const entry = entries.find((one) => one.kind === 'role') ?? entries[0];
      if (!entry) return first;
      return (
        <Mark input={input} item={['chronology', entry.id]}>
          <Fields
            input={input}
            parts={[
              [squash(entry.title), ['chronology', entry.id, 'title']],
              [entry.organization, ['chronology', entry.id, 'organization']],
              [rangeOf(entry.period)?.text, undefined],
            ]}
          />
        </Mark>
      );
    }
    case 'practice': {
      if (section.part === 'thesis') return first;
      const part = section.part;
      if (part === 'services') {
        const groups = input.portfolio.practice?.services ?? [];
        const g = groups.findIndex((group) => group.items.length > 0);
        const service = groups[g]?.items[0];
        return service
          ? mark(
              service.name,
              ['practice', part, g, 'items', 0, 'name'],
              ['practice', part, g, 'items', 0],
            )
          : first;
      }
      const groups = input.portfolio.practice?.[part] ?? [];
      const named = groups
        .map((group, index) => ({ name: group.name, index }))
        .filter((group): group is { name: string; index: number } => present(group.name));
      return named.map(({ name, index }, at) => (
        <Fragment key={index}>
          {at > 0 ? ', ' : null}
          <Mark
            input={input}
            at={['practice', part, index, 'name']}
            item={['practice', part, index]}
          >
            {name}
          </Mark>
        </Fragment>
      ));
    }
    case 'fun-facts': {
      const index = section.items.findIndex((item) => present(item));
      return index >= 0
        ? mark(section.items[index], ['sections', section.id, 'items', index])
        : first;
    }
    default:
      return first;
  }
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
  const head = headOf(section);
  const line = foldLine(section, input);
  // Its summary shows outside the section's frame: the section's item, and its title's field.
  const marks = entryMarks(input, section, head.own);
  return (
    <details className="ag-lite ag-fold" data-ag-fold="" {...marks.item}>
      <summary className="ag-fold__summary">
        <span className="ag-fold__bead" aria-hidden="true" />
        <h3 className="ag-fold__title" data-type-role="title" {...marks.text}>
          {head.own ? <Words lang={lang}>{head.title}</Words> : head.title}
        </h3>
        {line.count ? (
          <span className="ag-fold__count ag-num" data-type-role="label">
            <Hidden>, </Hidden>
            <Words lang={lang}>{line.count}</Words>
          </span>
        ) : null}
        {line.first ? (
          <span
            className="ag-fold__first"
            data-type-role="body-compact"
            lang={line.firstLang}
            aria-hidden="true"
          >
            <FirstLine section={section} input={input} first={line.first} />
          </span>
        ) : null}
      </summary>
      {children}
    </details>
  );
}
