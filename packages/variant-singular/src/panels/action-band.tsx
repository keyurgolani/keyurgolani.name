import type { VariantRenderInput } from '@portfolio/variant-contract';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import {
  actionOf,
  outbound,
  pad2,
  planOf,
  present,
  squash,
  type Panel,
  type PanelAction,
} from '../model';
import { Arrow, Hidden, hrefOf, uiLang, Words } from '../parts';
import { labelSource, type Place } from '../link-marks';

/**
 * Where an action's words are written: the owner's label for a link, the work or the name or the
 * address after it, and a section's title or the address it leads to.
 */
function actionPlaces(
  input: VariantRenderInput,
  action: PanelAction,
): { readonly label?: Place; readonly object?: Place; readonly dest?: Place } {
  const { identity, sections, works } = input.portfolio;
  const email = present(identity.email) ? identity.email.trim() : undefined;
  const textPlace = (text: string | undefined): Place | undefined => {
    if (text === undefined) return undefined;
    if (text === squash(identity.name)) return { at: ['identity', 'name'] };
    if (text === email) return { at: ['identity', 'email'] };
    const work = works.find((each) => squash(each.title) === text);
    if (work) return { at: ['works', work.id, 'title'], item: ['works', work.id] };
    const section = sections.find((each) => present(each.title) && squash(each.title) === text);
    return section
      ? { at: ['sections', section.id, 'title'], item: ['sections', section.id] }
      : undefined;
  };
  return {
    label: action.own ? labelSource(input, action.label, urlOf(action.target)) : undefined,
    object: textPlace(action.object),
    dest: action.dest?.own ? textPlace(action.dest.text) : undefined,
  };
}

/** The address an action's link was written with: a URL as written, an anchor as `#id`. */
const urlOf = (target: PanelAction['target']) =>
  target.kind === 'url' ? target.url : target.kind === 'anchor' ? `#${target.anchor}` : '';

/** A place's marks on an element that shows its text alone. */
const placeMarks = (input: VariantRenderInput, place: Place | undefined) =>
  place
    ? { ...fieldMark(input, ...place.at), ...(place.item ? itemMark(input, ...place.item) : {}) }
    : {};

export function ActionBand({ input, panel }: { input: VariantRenderInput; panel: Panel }) {
  return (
    <Band
      input={input}
      n={panel.n}
      total={planOf(input).panels.length}
      ground={panel.band}
      finale={panel.key === 'contact'}
      action={actionOf(input, panel)}
    />
  );
}

/** A band from its parts: the home's panels and the case page's stops both end on one. */
export function Band({
  input,
  n,
  total,
  ground,
  finale,
  action,
}: {
  input: VariantRenderInput;
  n: number;
  total: number;
  ground: 'canvas' | 'inverse';
  finale: boolean;
  action: PanelAction | undefined;
}) {
  const lang = uiLang(input.portfolio.locale);
  const href = action ? hrefOf(action.target, input) : undefined;
  const places = action && input.marks ? actionPlaces(input, action) : undefined;
  return (
    <footer
      className="sg-band"
      data-ground={ground}
      data-ui-surface={ground === 'inverse' ? 'inverse' : undefined}
      data-sg-band={finale ? 'finale' : undefined}
      data-sg-rise="act"
    >
      <div className="sg-grid sg-band__in">
        <p className="sg-band__count sg-num" data-type-role="numeric">
          <span aria-hidden="true">
            {pad2(n)} / {pad2(total)}
          </span>
          <Hidden lang={lang}>{`Panel ${n} of ${total}`}</Hidden>
        </p>
        {action ? (
          <a className="sg-band__go" href={href} data-dir={action.dir} data-sg-go="">
            <span
              className="sg-band__label"
              data-type-role="title"
              {...(places?.label?.section ? itemMark(input, ...places.label.section) : {})}
            >
              {action.own ? (
                places?.label ? (
                  <Mark input={input} at={places.label.at} item={places.label.item}>
                    {action.label}
                  </Mark>
                ) : (
                  action.label
                )
              ) : (
                <Words lang={lang}>{action.label}</Words>
              )}
              {action.object ? (
                <>
                  {' '}
                  {places?.object ? (
                    <Mark input={input} at={places.object.at} item={places.object.item}>
                      {action.object}
                    </Mark>
                  ) : (
                    action.object
                  )}
                </>
              ) : null}
            </span>
            <span className="sg-band__dest" data-type-role="body">
              {action.dest ? (
                <span className="sg-band__where" {...placeMarks(input, places?.dest)}>
                  {action.dest.own ? (
                    action.dest.text
                  ) : (
                    <Words lang={lang}>{action.dest.text}</Words>
                  )}
                </span>
              ) : null}
              <Arrow dir={action.dir} />
            </span>
            {href && outbound(href) ? <Hidden lang={lang}>(opens another site)</Hidden> : null}
          </a>
        ) : null}
      </div>
    </footer>
  );
}
