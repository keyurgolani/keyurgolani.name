import type { ReactNode } from 'react';
import type { Evidence, Section } from '@portfolio/schema';
import { derivedMark, fieldMark, itemMark } from '@portfolio/kit';
import { hrefFor, recordAnchor } from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { present } from '../model';
import { firstKey, LinkLine, Listed, type Marks, Out, Phrase, uiLang, When } from '../parts';

// Record rows (brief §5.2; AG-M3): publications, talks, awards, patents,
// press and every other dated record as ruled rows inside the section's
// lite, never free-standing cards: the title (its link, when it has one),
// one line of where and who, the date on the row's end, and the owner's
// statement under it.

type EvidenceSection = Extract<Section, { kind: 'evidence' }>;

/** The date a record is known by: when it was published, presented, received, granted or filed. */
const dateOf = (entry: Evidence) =>
  entry.publishedAt ??
  entry.presentedAt ??
  entry.receivedAt ??
  entry.grantedAt ??
  entry.filedAt ??
  entry.asOf;

/** The fields the where line shows, in its order. */
const WHERE_KEYS = [
  'venue',
  'publication',
  'location',
  'organization',
  'assignee',
  'number',
  'author',
] as const;

/** A part of the where line: its text, the field it shows, or the list it joins. */
interface WherePart {
  readonly text: string;
  readonly key?: (typeof WHERE_KEYS)[number];
  readonly list?: 'authors' | 'inventors';
  /** Whether another field holds the same words, which this part then stands for (I3). */
  readonly repeated?: boolean;
}

/**
 * Where and who, one line: the venue or publication, the location, the organization, the authors,
 * each part with the field its text comes from; a repeated text shows once, as its first.
 */
function whereParts(entry: Evidence): WherePart[] {
  const parts: WherePart[] = WHERE_KEYS.filter((key) => present(entry[key])).map((key) => ({
    text: entry[key]!,
    key,
  }));
  if (entry.authors?.length) {
    parts.push({ text: entry.authors.filter(present).join(', '), list: 'authors' });
  }
  if (entry.inventors?.length) {
    parts.push({ text: entry.inventors.filter(present).join(', '), list: 'inventors' });
  }
  return parts
    .map((part) => ({
      ...part,
      repeated: parts.filter((one) => one.text === part.text).length > 1,
    }))
    .filter((part, index) => parts.findIndex((one) => one.text === part.text) === index);
}

/** A where part's words: the field's text, or its list's names each in its Mark, in a preview render. */
function WhereWords({
  part,
  entry,
  input,
}: {
  part: WherePart;
  entry: Evidence;
  input: VariantRenderInput;
}): ReactNode {
  return part.list ? (
    <Listed input={input} items={entry[part.list]} at={['evidence', entry.id, part.list]} />
  ) : (
    part.text
  );
}

/** A where part's marks: its field's, where it shows one; derived where it stands for a repeat (I3). */
const whereMarks = (input: VariantRenderInput, entry: Evidence, part: WherePart): Marks =>
  part.key ? (part.repeated ? derivedMark : fieldMark)(input, 'evidence', entry.id, part.key) : {};

/** The link a record's title takes: its URL, else its PDF or slides, else its first link. */
const linkOf = (entry: Evidence) =>
  entry.url ??
  entry.pdfUrl ??
  entry.slidesUrl ??
  entry.videoUrl ??
  entry.links?.find((link) => present(link.url))?.url;

export function RecordRows({
  entries,
  section,
  input,
}: {
  entries: readonly Evidence[];
  section: EvidenceSection;
  input: VariantRenderInput;
}) {
  const lang = uiLang(input.portfolio.locale);
  return (
    <ul className="ag-rows ag-records" role="list">
      {entries.map((entry) => {
        const link = linkOf(entry);
        const href = link ? hrefFor(link, input) : undefined;
        const title = present(entry.title)
          ? entry.title
          : present(entry.citation)
            ? entry.citation
            : undefined;
        const words = entry.statement ?? entry.abstract ?? entry.excerpt ?? entry.description;
        const wordsKey = firstKey(entry, 'statement', 'abstract', 'excerpt', 'description');
        const wordsField = wordsKey ? fieldMark(input, 'evidence', entry.id, wordsKey) : undefined;
        const titleMarks = present(entry.title)
          ? fieldMark(input, 'evidence', entry.id, 'title')
          : title
            ? fieldMark(input, 'evidence', entry.id, 'citation')
            : {};
        const where = whereParts(entry);
        return (
          <li
            key={entry.id}
            className="ag-row ag-record"
            id={recordAnchor(section, entry, input)}
            lang={entry.lang}
            {...itemMark(input, 'evidence', entry.id)}
          >
            <p className="ag-row__title" data-type-role="title" {...(href ? {} : titleMarks)}>
              {title ? (
                href ? (
                  <a href={href} {...titleMarks}>
                    {title}
                    <Out href={href} />
                  </a>
                ) : (
                  title
                )
              ) : present(words) ? (
                <Phrase source={words} input={input} field={wordsField} />
              ) : null}
            </p>
            {where.length > 0 ? (
              <p className="ag-row__where" data-type-role="caption">
                {where.map((part) => (
                  <span key={part.text} {...whereMarks(input, entry, part)}>
                    <WhereWords part={part} entry={entry} input={input} />
                  </span>
                ))}
              </p>
            ) : null}
            {dateOf(entry) ? (
              <p className="ag-row__date" data-type-role="caption">
                <When raw={dateOf(entry)} lang={lang} />
              </p>
            ) : null}
            {title && present(words) ? (
              <p className="ag-row__sum" data-type-role="body-compact">
                <Phrase source={words} input={input} field={wordsField} />
              </p>
            ) : null}
            {/* A talk's or a record's description, when the row's words were its statement. */}
            {present(entry.description) && entry.description !== words ? (
              <p className="ag-row__sum" data-type-role="body-compact">
                <Phrase
                  source={entry.description}
                  input={input}
                  field={fieldMark(input, 'evidence', entry.id, 'description')}
                />
              </p>
            ) : null}
            {present(entry.doi) ? (
              <p className="ag-row__where" data-type-role="caption">
                <a href={hrefFor(`https://doi.org/${entry.doi.trim()}`, input)}>
                  <span lang="en">DOI</span>{' '}
                  <span className="ag-num" {...fieldMark(input, 'evidence', entry.id, 'doi')}>
                    {entry.doi.trim()}
                  </span>
                  <Out href="https://doi.org/" />
                </a>
              </p>
            ) : null}
            <LinkLine links={entry.links} input={input} at={['evidence', entry.id, 'links']} />
            {entry.awards?.length ? (
              <p className="ag-row__chips" data-type-role="caption">
                {entry.awards
                  .map((award, index) => ({ award, index }))
                  .filter(({ award }) => present(award))
                  .map(({ award, index }) => (
                    <span
                      key={award}
                      className="ag-chip"
                      {...fieldMark(input, 'evidence', entry.id, 'awards', index)}
                    >
                      {award}
                    </span>
                  ))}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
