import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { COPY_ATTRIBUTE, FIELD_ATTRIBUTE } from '@portfolio/variant-contract/field-address';

// The running head is one of the client islands every public page of the composition loads, so it
// names the two click-to-edit attributes it copies itself, rather than importing the contract's
// field-address module, whose address parser a public page has no use for (pnpm check:budgets).

const source = readFileSync(new URL('../scroll-spy.tsx', import.meta.url), 'utf8');

test("the running head doesn't import the contract's field-address module", () => {
  assert.doesNotMatch(source, /from '@portfolio\/variant-contract\/field-address'/);
});

test('it names the field and copy attributes as the contract does', () => {
  assert.match(source, new RegExp(`\\nconst FIELD_ATTRIBUTE = '${FIELD_ATTRIBUTE}';\\n`));
  assert.match(source, new RegExp(`\\nconst COPY_ATTRIBUTE = '${COPY_ATTRIBUTE}';\\n`));
});
