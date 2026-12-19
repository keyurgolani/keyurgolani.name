import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COPY_ATTRIBUTE, FIELD_ATTRIBUTE } from '@portfolio/variant-contract/field-address';

// The review enhancement ships with every public page of the composition, so it names Studio's two
// click-to-edit attributes itself. Importing them from the contract's field-address module put that
// module, its address parser and all, beside the enhancement, and the build then held the enhancement
// in two chunks, one with the module and one without, over its declared budget (pnpm check:budgets).

const source = readFileSync(new URL('./review.tsx', import.meta.url), 'utf8');

test("the review enhancement doesn't import the contract's field-address module", () => {
  assert.doesNotMatch(source, /from '@portfolio\/variant-contract\/field-address'/);
});

test('it names the field and copy attributes as the contract does', () => {
  assert.match(source, new RegExp(`\\nconst FIELD_ATTRIBUTE = '${FIELD_ATTRIBUTE}';\\n`));
  assert.match(source, new RegExp(`\\nconst COPY_ATTRIBUTE = '${COPY_ATTRIBUTE}';\\n`));
});
