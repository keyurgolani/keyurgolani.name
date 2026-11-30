import { RichText, type SectionOf, type SectionRenderer } from '@portfolio/kit/sections';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import { Link, uiLangOf, Words } from '../parts';

// The practice, by its part (brief §5.6): `cat README.md` prints the thesis
// as prose; `ls <id>/` prints skill groups as directories of names;
// `tree <id>/` prints tool groups as a tree with versions; `man <id>`
// prints services as man-style blocks.

export const Practice: SectionRenderer<SectionOf<'practice'>> = ({ section, input }) => {
  const practice = input.portfolio.practice;
  const uiLang = uiLangOf(input);
  switch (section.part) {
    case 'thesis':
      return practice?.thesis ? (
        <RichText
          source={practice.thesis}
          input={input}
          className="sh-prose sh-readme"
          field={fieldMark(input, 'practice', 'thesis')}
        />
      ) : null;
    case 'skills':
      return (
        <div className="sh-dirs">
          {(practice?.skills ?? []).map((group, g) => (
            <div key={g} {...itemMark(input, 'practice', 'skills', g)}>
              {group.name ? (
                <p className="sh-dirs__dn sh-dir">
                  <Mark input={input} at={['practice', 'skills', g, 'name']}>
                    {group.name}
                  </Mark>
                  /
                  {group.description ? (
                    <span className="sh-faint">
                      {' # '}
                      <Mark input={input} at={['practice', 'skills', g, 'description']}>
                        {group.description}
                      </Mark>
                    </span>
                  ) : null}
                </p>
              ) : null}
              <ul>
                {group.items.map((item, i) => (
                  <li key={i} {...fieldMark(input, 'practice', 'skills', g, 'items', i)}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      );
    case 'tools':
      return (
        <div className="sh-trees">
          {(practice?.tools ?? []).map((group, g) => (
            <div className="sh-tree" key={g} {...itemMark(input, 'practice', 'tools', g)}>
              {group.name || group.description ? (
                <p className="sh-tree__dn">
                  {group.name ? (
                    <span className="sh-dir">
                      <Mark input={input} at={['practice', 'tools', g, 'name']}>
                        {group.name}
                      </Mark>
                      /
                    </span>
                  ) : null}
                  {group.description ? (
                    <span className="sh-faint">
                      {group.name ? ' # ' : '# '}
                      <Mark input={input} at={['practice', 'tools', g, 'description']}>
                        {group.description}
                      </Mark>
                    </span>
                  ) : null}
                </p>
              ) : null}
              <ul>
                {group.items.map((item, i) => (
                  <li key={i} {...itemMark(input, 'practice', 'tools', g, 'items', i)}>
                    <span>
                      <Mark input={input} at={['practice', 'tools', g, 'items', i, 'name']}>
                        {item.url ? (
                          <Link url={item.url} input={input}>
                            {item.name}
                          </Link>
                        ) : (
                          item.name
                        )}
                      </Mark>
                      {item.version ? (
                        <span
                          className="sh-fig"
                          {...fieldMark(input, 'practice', 'tools', g, 'items', i, 'version')}
                        >
                          {' '}
                          {item.version}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      );
    default:
      return (
        <div className="sh-svc">
          {(practice?.services ?? []).flatMap((group, g) => [
            group.name || group.description ? (
              <p
                key={`group-${g}`}
                className="sh-svc__grp"
                {...itemMark(input, 'practice', 'services', g)}
              >
                {group.name ? (
                  <b className="sh-dir">
                    <Mark input={input} at={['practice', 'services', g, 'name']}>
                      {group.name}
                    </Mark>
                    /
                  </b>
                ) : null}
                {group.description ? (
                  <span className="sh-faint">
                    {group.name ? ' # ' : '# '}
                    <Mark input={input} at={['practice', 'services', g, 'description']}>
                      {group.description}
                    </Mark>
                  </span>
                ) : null}
              </p>
            ) : null,
            ...group.items.map((item, i) => (
              <div key={`${g}-${i}`} {...itemMark(input, 'practice', 'services', g, 'items', i)}>
                <p className="sh-svc__nm">
                  <b {...fieldMark(input, 'practice', 'services', g, 'items', i, 'name')}>
                    {item.name}
                  </b>
                  {item.pricing ? (
                    <span
                      className="sh-fig"
                      {...fieldMark(input, 'practice', 'services', g, 'items', i, 'pricing')}
                    >
                      {item.pricing}
                    </span>
                  ) : null}
                </p>
                <div className="sh-svc__body">
                  {item.description ? (
                    <RichText
                      source={item.description}
                      input={input}
                      className="sh-prose sh-dim"
                      field={fieldMark(input, 'practice', 'services', g, 'items', i, 'description')}
                    />
                  ) : null}
                  {item.highlights?.length ? (
                    <ul className="sh-plus">
                      {item.highlights.map((text, h) => (
                        <li
                          key={h}
                          {...fieldMark(
                            input,
                            'practice',
                            'services',
                            g,
                            'items',
                            i,
                            'highlights',
                            h,
                          )}
                        >
                          {text}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {item.url ? (
                    <p>
                      <Link url={item.url} input={input}>
                        <Words lang={uiLang}>Ask about this</Words>
                      </Link>
                    </p>
                  ) : null}
                </div>
              </div>
            )),
          ])}
        </div>
      );
  }
};
