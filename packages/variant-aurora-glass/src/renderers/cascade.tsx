import type { Evidence, Section } from '@portfolio/schema';
import { recordAnchor } from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { fieldMark, itemMark } from '@portfolio/kit';
import { present } from '../model';
import { Fields, firstKey, Phrase } from '../parts';
import { Sheet } from '../surfaces/sheet';

// The cascade (brief §5.2, testimonials): each quote a sheet, shingled down
// the lite, every other one stepped across, so the words read as notes laid
// one over the next. A figure with its quote and its source.

type EvidenceSection = Extract<Section, { kind: 'evidence' }>;

export function Cascade({
  entries,
  section,
  input,
}: {
  entries: readonly Evidence[];
  section: EvidenceSection;
  input: VariantRenderInput;
}) {
  return (
    <ul className="ag-cascade" role="list">
      {entries.map((entry) => {
        const words = entry.statement ?? entry.excerpt ?? entry.description;
        const source = entry.source;
        const wordsKey = firstKey(entry, 'statement', 'excerpt', 'description');
        const at = ['evidence', entry.id] as const;
        return (
          <Sheet
            as="li"
            key={entry.id}
            className="ag-say"
            id={recordAnchor(section, entry, input)}
            lang={entry.lang}
            {...itemMark(input, ...at)}
          >
            <figure className="ag-say__figure">
              {present(words) ? (
                <blockquote className="ag-say__quote" data-type-role="quote">
                  <Phrase
                    source={words}
                    input={input}
                    field={wordsKey ? fieldMark(input, ...at, wordsKey) : undefined}
                  />
                </blockquote>
              ) : null}
              {source ? (
                <figcaption className="ag-say__who" data-type-role="caption">
                  <span className="ag-say__name" {...fieldMark(input, ...at, 'source', 'name')}>
                    {source.name}
                  </span>
                  {present(source.role) || present(source.organization) ? (
                    <span className="ag-say__role">
                      <Fields
                        input={input}
                        parts={[
                          [source.role, [...at, 'source', 'role']],
                          [source.organization, [...at, 'source', 'organization']],
                        ]}
                      />
                    </span>
                  ) : null}
                </figcaption>
              ) : null}
            </figure>
          </Sheet>
        );
      })}
    </ul>
  );
}
