import assert from 'node:assert/strict';
import test from 'node:test';
import { CORE_SECTION_KINDS } from '@portfolio/schema';
import { checkOutline, HIDDEN_CANARY } from '@portfolio/variant-contract/node';
import { pageOutline } from '@portfolio/kit/sections';
import { RENDERERS } from '../home';
import {
  count,
  element,
  inputOf,
  MANIFEST,
  PAIRS,
  pairOf,
  render,
  studyOf,
  STYLES,
  wordsOf,
} from './harness.test';

// Lens's pages over the bundled sample and every contract fixture, as the
// server sends them to a browser with no script.

test("the manifest: every core kind and both pages its own, no script, and the bar's room reserved", () => {
  assert.deepEqual([...MANIFEST.renderedKinds].sort(), [...CORE_SECTION_KINDS].sort());
  assert.deepEqual(Object.keys(RENDERERS).sort(), [...MANIFEST.renderedKinds].sort());
  assert.deepEqual(MANIFEST.routes, { home: 'bespoke', work: 'bespoke', views: [] });
  assert.equal(MANIFEST.performanceTier, 'light');
  assert.equal(MANIFEST.budgets?.enhancement, 0);
  assert.equal(MANIFEST.enhancements, undefined);
  assert.equal(MANIFEST.scrollReserve?.blockStart, '8rem');
});

for (const name of PAIRS) {
  test(`${name}: one h1, unique ids, every fragment lands, the outline clean, on home and on each work's page`, () => {
    const pair = pairOf(name);
    for (const idPrefix of ['', 'pv-']) {
      const home = inputOf(pair, { idPrefix });
      const works = home.portfolio.works.flatMap(({ slug, caseStudy }) =>
        slug && caseStudy ? [inputOf(pair, { route: { route: 'work', slug }, idPrefix })] : [],
      );
      for (const input of [home, ...works]) {
        const html = render(input);
        const at = `${name} ${'slug' in input.route ? input.route.slug : 'home'}`;
        assert.equal(count(html, /<h1[\s>]/g), 1, at);
        assert.equal(count(html, /<main[\s>]/g), 1, at);
        const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id!);
        assert.equal(new Set(ids).size, ids.length, `${at}: an id twice`);
        for (const [, fragment] of html.matchAll(/\shref="#([^"]+)"/g))
          assert.ok(ids.includes(decodeURIComponent(fragment!)), `${at}: #${fragment}`);
        assert.doesNotMatch(html, /data-renderer="shared"|data-studio-/, at);
        assert.doesNotMatch(html, new RegExp(HIDDEN_CANARY), at);
        const sections = input === home ? { sections: pageOutline(input).sections } : {};
        assert.deepEqual(checkOutline(html, input.ids, sections), [], at);
      }
    }
  });
}

test('the question is a native form: a radio a reason, and each count the cards that reason lights', () => {
  const html = render(inputOf(pairOf('sample')));
  const form = element(html, /<form class="lens-ask"/);
  // Outside a dialog this method never navigates, and the browser keeps nothing for the next visit.
  assert.match(form, /^<form [^>]*method="dialog"/);
  assert.match(form, /^<form [^>]*autocomplete="off"/i);
  const reasons = [
    ...form.matchAll(
      /type="radio" name="([^"]+)" value="(\w+)"\/?>.*?lens-reason__count"[^>]*>(\d+)</g,
    ),
  ];
  assert.deepEqual(
    reasons.map(([, , value]) => value),
    ['hire', 'talk', 'read'],
  );
  assert.equal(new Set(reasons.map(([, name]) => name)).size, 1, 'one choice');
  const cards = [...html.matchAll(/<li class="lens-rec[^"]*"[^>]*>/g)].map(([tag]) => tag);
  for (const [, , value, lit] of reasons) {
    const fit = cards.filter((tag) => new RegExp(`data-fit="[^"]*\\b${value}\\b`).test(tag));
    assert.equal(fit.length, Number(lit), value);
    assert.match(wordsOf(form), new RegExp(`\\b${lit} of ${cards.length} records lit for`));
    // Each lit card says why, once.
    assert.equal(count(html, new RegExp(`lens-rec__why" data-for="${value}"`, 'g')), fit.length);
  }
  // The question is its group's label, a control's words, which paper leaves out with the controls.
  const question = /<span id="([^"]+)" class="lens-ask__question"/.exec(form)?.[1];
  assert.ok(question && form.includes(`role="radiogroup" aria-labelledby="${question}"`));
  // Clear hides itself, so the next Tab from it lands on the reasons after it.
  assert.ok(form.indexOf('type="reset"') < form.indexOf('type="radio"'));
});

test("a path's own line names the first thing to read on it, under the question and at the page's end", () => {
  const html = render(inputOf(pairOf('sample')));
  for (const place of ['open', 'close']) {
    const lines = element(html, new RegExp(`<div class="lens-${place}"`));
    for (const [, lens, href] of lines.matchAll(
      new RegExp(`lens-${place}__line" data-for="(\\w+)".*?<a href="#([^"]+)"`, 'g'),
    )) {
      // The record it names stands on a card the reason lights.
      const card = html.slice(0, html.indexOf(` id="${href}"`)).lastIndexOf('<li class="lens-rec');
      assert.match(html.slice(card, card + 200), new RegExp(`data-fit="[^"]*\\b${lens}\\b`), href);
    }
    assert.equal(count(lines, /__line"/g), 3);
  }
  assert.ok(html.indexOf('lens-ask') < html.indexOf('lens-open'));
  assert.ok(html.indexOf('lens-close"') > html.indexOf('</main>'));
});

test("a record that can't answer two reasons asks none: no question, no line, and nothing lit", () => {
  for (const name of ['consulting', 'engineering', 'music', 'sparse', 'identity-only']) {
    const pair = pairOf(name);
    const html = render(inputOf(pair));
    assert.doesNotMatch(
      html,
      /lens-ask|lens-open|lens-close"|lens-lead|lens-lit|type="radio"/,
      name,
    );
    if (!['consulting', 'engineering'].includes(name)) continue;
    assert.doesNotMatch(render(studyOf(pair)), /lens-lit/, `${name}, a work's page`);
  }
});

test('the opening leads with a lit work where the page asks, and its way on is never there twice', () => {
  const lead = (html: string) => element(html, /<div class="lens-lead lens-lit"/);
  const own = pairOf('sample', (portfolio) => {
    const hero = portfolio.sections?.find((section) => section.kind === 'hero');
    const slug = portfolio.works?.find(({ id }) => id === portfolio.signature)?.slug;
    assert.ok(hero?.kind === 'hero' && slug);
    hero.ctas = [
      { url: `/work/${slug}`, label: 'See how it went' },
      { url: 'https://rowan.test/cv.pdf', label: 'CV' },
    ];
  });
  const html = render(inputOf(own));
  // The owner's own action goes to the page the host gives the work, and stands on the card.
  assert.match(lead(html), /<a class="pf-action" href="\/work\/[a-z0-9-]+">See how it went<\/a>/);
  assert.doesNotMatch(lead(html), /Read the case study/);
  assert.match(html, /<li class="lens-hero__told"><a [^>]*>See how it went</);
  assert.match(html, /<li><a [^>]*>CV</);
  const none = pairOf('sample', (portfolio) => {
    const hero = portfolio.sections?.find((section) => section.kind === 'hero');
    if (hero?.kind === 'hero') delete hero.ctas;
  });
  assert.match(lead(render(inputOf(none))), /Read the case study/);
});

test('the closing block: one heading, every title the owner wrote, and each place once', () => {
  const pair = pairOf('complete', (portfolio) => {
    portfolio.identity.email = 'rowan@rowan.test';
    portfolio.contact = {
      message: 'Any time.',
      links: [
        { platform: 'github', url: 'https://github.com/rowan', label: 'rowan-v' },
        { platform: 'email', url: 'mailto:rowan@rowan.test', label: 'Mail' },
        { url: 'https://rowan.test/cv.pdf', label: 'Resume' },
      ],
    };
    for (const section of portfolio.sections ?? []) {
      if (section.kind === 'contact') section.title = 'Get in touch';
      if (section.kind !== 'cta') continue;
      section.title = 'Working on something?';
      section.subtitle = 'It can be small';
      section.description = 'Tell me about it.';
      section.primaryAction = {
        url: 'mailto:rowan@rowan.test?subject=Hello',
        label: 'Write to me',
      };
      section.secondaryAction = { url: 'https://rowan.test/cv.pdf', label: 'Download the CV' };
    }
  });
  for (const input of [inputOf(pair), studyOf(pair)]) {
    const html = render(input);
    const block = element(html, /<section id="contact"[^>]*class="lens-closing/);
    assert.deepEqual(
      [...block.matchAll(/<h\d[^>]*>([^<]*)</g)].map(([, words]) => words),
      ['Get in touch'],
    );
    assert.match(
      block,
      /<p class="pf-message">Working on something\?\nIt can be small\nTell me about it\. Any time\.</,
    );
    assert.deepEqual(
      [...block.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)</g)].map(([, , words]) => words),
      ['Write to me', 'Download the CV', 'GitHub rowan-v'],
    );
    // An action mails the address, so it's text beside them.
    assert.match(block, /<p class="lens-closing__address">rowan@rowan\.test</);
    // The block is the page's last part, and neither of its sections is anywhere else.
    assert.ok(html.trimEnd().endsWith(`${block}</footer>`));
    assert.equal(count(html, /data-kind="(?:cta|contact)"/g), 2);
  }
});

test('a call to action in another language keeps its own heading and message, a level down', () => {
  const pair = pairOf('complete', (portfolio) => {
    for (const section of portfolio.sections ?? []) if (section.kind === 'cta') section.lang = 'pt';
  });
  const block = element(render(inputOf(pair)), /<section id="contact"[^>]*class="lens-closing/);
  const ask = element(block, /<section id="cta"[^>]*class="lens-closing__ask"/);
  assert.match(ask, /^<section [^>]*lang="pt"/);
  assert.match(ask, /<h3 /);
  assert.ok(block.indexOf('<h2') < block.indexOf('<h3'));
});

test("off home the closing block's links to a section go to home's", () => {
  const pair = pairOf('complete', (portfolio) => {
    for (const section of portfolio.sections ?? [])
      if (section.kind === 'cta') section.primaryAction = { url: '#services', label: 'Services' };
  });
  assert.match(render(inputOf(pair)), /<a class="pf-action" href="#services">Services</);
  assert.match(render(studyOf(pair)), /<a class="pf-action" href="\/#services">Services</);
});

test("a work's page: its own card lit where home asks, each part the owner wrote under its name, and the way on", () => {
  const pair = pairOf('sample');
  const input = studyOf(pair);
  const html = render(input);
  const work = input.portfolio.works.find(
    ({ slug }) => 'slug' in input.route && slug === input.route.slug,
  )!;
  assert.equal(wordsOf(element(html, /<h1/)), work.title);
  const card = element(html, /<div class="lens-study__facts lens-lit"/);
  assert.match(card, /<p class="lens-rec__why" data-type-role="label">[^<]+<\/p><\/div>$/);
  const parts = [...html.matchAll(/<h2 class="pf-case-study__heading">([^<]+)</g)].map(
    ([, words]) => words!.toLowerCase(),
  );
  const written = Object.keys(work.caseStudy!);
  assert.ok(written.length > 0 && written.every((key) => parts.includes(key)), parts.join(', '));
  // The index leaves out this work, and lists no question or grid of home's.
  const index = element(html, /<nav id="lens--index"/);
  assert.doesNotMatch(index, new RegExp(`/work/${work.slug}"`));
  assert.doesNotMatch(html, /lens-ask|lens-field/);
});

test("in another language the lens's own words are marked English and read left to right", () => {
  const html = render(inputOf(pairOf('mixed')));
  const form = element(html, /<form class="lens-ask"/);
  assert.match(form, /^<form [^>]*lang="en"/);
  assert.match(form, /<span dir="ltr">What brings you here\?<\/span>/);
  for (const [tag] of html.matchAll(/<p class="lens-rec__why"[^>]*>/g))
    assert.match(tag, /lang="en"/);
  // The title a line names is the owner's, in its own direction.
  assert.match(element(html, /<div class="lens-open"/), /<a href="#[^"]+" dir="auto">/);
  assert.doesNotMatch(render(inputOf(pairOf('sample'))), /dir="ltr"/);
});

test("a section or a work in another language marks the lens's own words English inside it", () => {
  const pair = pairOf('sample', (portfolio) => {
    for (const section of portfolio.sections ?? [])
      if (['works', 'contact', 'chronology', 'evidence'].includes(section.kind))
        section.lang = 'fr';
    const signature = portfolio.works?.find(({ id }) => id === portfolio.signature);
    assert.ok(signature);
    signature.lang = 'fr';
  });
  const home = render(inputOf(pair));
  for (const kind of ['works', 'evidence', 'chronology', 'contact']) {
    const section = element(home, new RegExp(`<section [^>]*data-kind="${kind}"[^>]*>`));
    assert.match(section, /^<section [^>]*lang="fr"/, kind);
    const whys = section.match(/<p class="lens-rec__why"[^>]*>/g) ?? [];
    assert.ok(whys.length > 0, kind);
    for (const tag of whys) assert.match(tag, /lang="en"/, kind);
  }
  // The hero is in the page's English, and the work on its card in French.
  const lead = element(home, /<div class="lens-lead lens-lit"/);
  assert.match(lead, /<p class="lens-rec__why" data-type-role="label">/);
  assert.match(lead, /<div lang="fr">/);
  assert.match(lead, /<a class="pf-action" href="[^"]+">Read the case study</);
  // The line that names it says whose language its title is in.
  assert.match(element(home, /<div class="lens-open"/), /<a href="#[^"]+" lang="fr">/);
  // In a French hero the card's words are marked, and so is the English of a work with no language of its own.
  const hero = pairOf('sample', (portfolio) => {
    for (const section of portfolio.sections ?? [])
      if (section.kind === 'hero') section.lang = 'fr';
  });
  const guest = element(render(inputOf(hero)), /<div class="lens-lead lens-lit"/);
  assert.match(guest, /<p class="lens-rec__why" data-type-role="label" lang="en" dir="ltr">/);
  assert.match(guest, /<div lang="en">/);
  assert.match(guest, /<a class="pf-action" href="[^"]+" lang="en">/);
  const card = element(render(studyOf(pair)), /<div class="lens-study__facts lens-lit"/);
  assert.match(card, /<p class="lens-rec__why" data-type-role="label" lang="en" dir="ltr">/);
});

test("a record in another language keeps the page's words English in it, and in the section around it", () => {
  const pair = pairOf('sample', (portfolio) => {
    const [first] = portfolio.works ?? [];
    assert.ok(first);
    Object.assign(first, { lang: 'fr', durationMinutes: 48, tools: ['Un', 'Deux'] });
    portfolio.archive = [first.id];
  });
  const work = element(
    render(inputOf(pair)),
    new RegExp(`<li id="${pair.portfolio.works![0]!.id}" class="pf-item`),
  );
  assert.match(work, /^<li [^>]*lang="fr"/);
  assert.match(work, /data-label="archive"><span lang="en">Archive<\/span>/);
  assert.match(work, /<span lang="en">48 min<\/span>/);
});

test("the next case study is a whole in its own language, but for the page's label", () => {
  const pair = pairOf('sample', (portfolio) => {
    const [next] = (portfolio.works ?? []).filter(({ id }) => id !== portfolio.signature);
    assert.ok(next);
    Object.assign(next, {
      slug: 'la-suite',
      caseStudy: { challenge: 'Difficile.' },
      lang: 'fr',
      summary: 'Un résumé.',
    });
  });
  const signature = inputOf(pair).portfolio.works.find(
    ({ id }) => id === pair.portfolio.signature,
  )!;
  const html = render(inputOf(pair, { route: { route: 'work', slug: signature.slug! } }));
  const next = element(html, /<div class="lens-next"/);
  assert.match(next, /^<div class="lens-next" lang="fr">/);
  assert.match(next, /<span class="lens-next__label" lang="en" dir="ltr">Next case study</);
  assert.match(next, /Un résumé\./);
  assert.equal(count(next, / lang=/g), 2);
});

test("a talk's figures fill the second half of a card the page's width, but where its awards are a list too", () => {
  const figures = Array.from({ length: 8 }, (_, at) => ({
    label: `${at + 1}0`,
    sub: 'things that were counted there',
  }));
  const spans = (awards?: string[]) => {
    const pair = pairOf('sample', (portfolio) => {
      for (const entry of portfolio.evidence ?? [])
        if (entry.type === 'talk') {
          delete entry.description;
          entry.highlights = figures;
          if (awards) entry.awards = awards;
        }
    });
    const html = render(inputOf(pair));
    return [
      ...html.matchAll(
        /data-middle="(\d+)"[^>]*><ul class="lens-rec__entry" role="list"><li id="[^"]*" class="pf-item" data-evidence-type="talk"/g,
      ),
    ].map(([, span]) => span);
  };
  assert.ok(spans().includes('12'), spans().join(' '));
  assert.ok(!spans(['Best talk', 'Best in show', 'Best paper']).includes('12'));
  assert.match(
    STYLES.replace(/\s+/g, ' '),
    /> \.pf-item > :is\(\.pf-highlights, \.pf-facts\) \{ grid-column: 2; grid-row: 1 \/ -1; \}/,
  );
});
