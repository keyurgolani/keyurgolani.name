// A finding's words, as Studio shows them (#8, OWN-3): each name the validator sets off in
// backticks is drawn as code, the rest as text, so markup in a finding never renders.

/** A finding's words, each name it sets off in backticks drawn as code: "The key `x`…". */
export function CodeWords({ text }: { text: string }) {
  return (
    <>
      {text.split('`').map((part, at) =>
        at % 2 === 1 ? (
          <code key={at} className="studio-fields__key">
            {part}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}
