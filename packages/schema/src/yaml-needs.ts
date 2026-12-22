// Which documents need yaml (#9). A JSON document is read, located and
// edited in its own tree (json-tree.ts), without yaml, unless yaml reads its
// text differently from JSON; that text, and YAML, go through yaml. Kept
// apart from source.ts so a module can ask this without loading the reader.

const BYTE_ORDER_MARK = 0xfeff;
const LONE_CARRIAGE_RETURN = /\r(?!\n)/;

/**
 * Whether yaml reads this JSON text as JSON does, so json-tree.ts's tree is
 * the one yaml composes from it. yaml takes only `\n` and `\r\n` for line
 * breaks: a carriage return on its own, which JSON reads as space, yaml reads
 * as part of the token beside it, and then neither the data nor the offsets
 * match. Such text goes through yaml, as all JSON did before #9.
 */
export function yamlReadsAsJson(text: string): boolean {
  return !LONE_CARRIAGE_RETURN.test(text);
}

/**
 * Whether reading, locating in, or editing this document needs yaml: YAML
 * does, and so does JSON that yaml reads differently from JSON
 * (yamlReadsAsJson()). Other JSON never does. In a browser, a page loads yaml
 * (loadYaml() from @portfolio/schema/yaml) before it reads such a document.
 */
export function needsYaml(format: 'yaml' | 'json', source: string): boolean {
  if (format === 'yaml') return true;
  return !yamlReadsAsJson(source.charCodeAt(0) === BYTE_ORDER_MARK ? source.slice(1) : source);
}
