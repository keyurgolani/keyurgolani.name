import test from 'node:test';
import assert from 'node:assert/strict';
import type { Shape, ShapeField } from '~/lib/studio/content-shape';
import { contentShape } from './content-shape';

// The content schema as Studio reads it (Studio v1.1, §5.4.5): the server walks the
// PortfolioSchema the store validates with into a plain shape, so Studio's chunks never load zod.

type ObjectShape = Extract<Shape, { kind: 'object' }>;

const fieldOf = (given: Shape, key: string): ShapeField => {
  // A list's fields are its items'.
  const shape = given.kind === 'list' ? given.of : given;
  assert.equal(shape.kind, 'object', `an object holds ${key}`);
  const field = (shape as ObjectShape).fields.find((each) => each.key === key);
  assert.ok(field, `${key} is a field`);
  return field;
};
const at = (shape: Shape, ...keys: string[]): Shape =>
  keys.reduce<Shape>((now, key) => {
    const next = now.kind === 'list' ? now.of : now;
    return fieldOf(next, key).shape;
  }, shape);

test("the shape has every list the owner's portfolio holds, each of the right kind", () => {
  const shape = contentShape();
  const portfolio = shape.portfolio;
  const links = at(portfolio, 'links');
  assert.equal(links.kind, 'list');
  assert.equal(links.kind === 'list' && links.of.kind, 'object');
  const works = at(portfolio, 'works');
  assert.ok(works.kind === 'list' && works.of.kind === 'object');
  assert.deepEqual(at(portfolio, 'works', 'highlights'), {
    kind: 'list',
    of: { kind: 'text', long: false },
  });
  assert.deepEqual(at(portfolio, 'works', 'tools'), {
    kind: 'list',
    of: { kind: 'text', long: false },
  });
  assert.deepEqual(at(portfolio, 'works', 'summary'), { kind: 'text', long: true });
  assert.deepEqual(at(portfolio, 'featured'), { kind: 'list', of: { kind: 'ref', to: 'work' } });
  assert.deepEqual(at(portfolio, 'archive'), { kind: 'list', of: { kind: 'ref', to: 'work' } });
  assert.deepEqual(at(portfolio, 'proof'), {
    kind: 'list',
    of: { kind: 'ref', to: 'evidence' },
  });
  assert.deepEqual(at(portfolio, 'signature'), { kind: 'ref', to: 'work' });
  assert.deepEqual(at(portfolio, 'chronology', 'works'), {
    kind: 'list',
    of: { kind: 'ref', to: 'work' },
  });
  assert.deepEqual(at(portfolio, 'works', 'evidence'), {
    kind: 'list',
    of: { kind: 'ref', to: 'evidence' },
  });
  const skills = at(portfolio, 'practice', 'skills');
  assert.ok(skills.kind === 'list' && skills.of.kind === 'object');
  assert.deepEqual(at(skills, 'items'), { kind: 'list', of: { kind: 'text', long: false } });
  const hero = shape.sections.hero!;
  const ctas = at(hero, 'ctas');
  assert.ok(ctas.kind === 'list' && ctas.of.kind === 'object');
  assert.deepEqual(at(shape.sections.works!, 'items'), {
    kind: 'list',
    of: { kind: 'ref', to: 'work' },
  });
  assert.deepEqual(at(shape.sections.evidence!, 'items'), {
    kind: 'list',
    of: { kind: 'ref', to: 'evidence' },
  });
  assert.deepEqual(at(shape.sections['fun-facts']!, 'items'), {
    kind: 'list',
    of: { kind: 'text', long: false },
  });
  // Labels in the owner's words: a field's name, with a few better words.
  assert.equal(fieldOf(at(portfolio, 'works'), 'url').label, 'Link');
  assert.equal(fieldOf(at(portfolio, 'works'), 'highlights').label, 'Highlights');
  assert.equal(fieldOf(at(portfolio, 'chronology'), 'organizationUrl').label, 'Organization link');
  // Required follows the schema: a work's title is, its summary isn't.
  assert.equal(fieldOf(at(portfolio, 'works'), 'title').required, true);
  assert.equal(fieldOf(at(portfolio, 'works'), 'summary').required, false);
  // A choice lists its options: a chronology entry's kind.
  assert.deepEqual(at(portfolio, 'chronology', 'kind'), {
    kind: 'choice',
    options: ['role', 'study', 'project', 'event', 'milestone'],
  });
});

test("an item's id is id, an image or placement is file, and an extension's section kind is absent", () => {
  const shape = contentShape();
  const portfolio = shape.portfolio;
  assert.deepEqual(at(portfolio, 'works', 'id'), { kind: 'id' });
  assert.deepEqual(at(portfolio, 'works', 'cover'), { kind: 'file' });
  assert.deepEqual(at(portfolio, 'works', 'media'), { kind: 'file' });
  assert.deepEqual(at(portfolio, 'media'), { kind: 'file' });
  assert.deepEqual(at(portfolio, 'identity', 'avatar'), { kind: 'file' });
  // Never a field: what a document says of itself, and what extensions hold.
  assert.ok(
    !(portfolio.kind === 'object' && portfolio.fields.some(({ key }) => key === 'schemaVersion')),
  );
  const works = at(portfolio, 'works');
  assert.ok(works.kind === 'list' && works.of.kind === 'object');
  assert.ok(!works.of.fields.some(({ key }) => key === 'extensions'));
  assert.ok('hero' in shape.sections && 'contact' in shape.sections);
  assert.ok(!Object.keys(shape.sections).some((kind) => kind.includes('/')));
  // The shape is plain data: it survives JSON, as a page's props do.
  assert.deepEqual(JSON.parse(JSON.stringify(shape)), shape);
});
