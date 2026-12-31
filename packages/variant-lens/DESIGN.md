# DESIGN.md: variant-lens

## Composition idea

Say why you came, to hire, to book a talk or to read, and one grid of the record lights the path that fits.

## Manifest summary

| Field                      | Value                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| `id` / `name`              | `lens` / Lens                                                                                  |
| `compositionFamily`        | `custom`                                                                                       |
| `motionIntent`             | `adaptive`: still until the reader chooses a reason, then the lit records rise into place once |
| `performanceTier`          | `light`: css 9,216 B, js 2,048 B, no enhancement                                               |
| `textDirection`            | `["ltr", "rtl"]`: logical properties throughout                                                |
| `visitorControl.placement` | `header`; in the Menu on a narrow screen                                                       |
| `routes`                   | home and work `bespoke`; no views                                                              |
| `scrollReserve`            | the docked question, `blockStart: 8rem`                                                        |

## Arrangement

- **The page**, at the page width: the chrome, the hero, the lens question, one grid, then the index and the closing block.
- **The hero**: the owner's name small, the tagline as the display line, the subtagline, the details and the calls to action. From 72rem a card takes its last third, so the page shows what an answer does before one is given: the owner's signature work, or the first featured one, that has a case study, lit as its record is once a path is on. It says why on the head of its rim, then its title, the owner's part, where and when, its summary where that is a line (180 letters at most), and the way to its page. That way is the owner's own call to action where one leads there, which then leaves the row under the headline, so no two links side by side say the same; else it is "Read the case study". The headline is a step smaller beside the card, and the question is still on the first screen at 1280 by 800. Under 72rem, and where the page asks no question or no such work has a case study, the hero stands without it. On paper the card stands under the headline.
- **The grid**: every works, evidence and chronology section is a run of it under its own heading, each record a card. From 60rem up it is twelve columns and the server plans the rows (`src/rows.ts`): it measures each record in lines, near enough, and picks, in order, the rows that leave the least room blank. From 78rem those are halves, thirds, quarters, or a half two rows tall beside quarters, halves or both; from 60rem to 78rem, halves, thirds, or a half two or three rows tall beside halves. On either, a record with one list of three points or figures or more that no neighbour matches in height takes the page's width, what it is in the first half and its list or its figures in the second, their first lines level. A record alone in its run takes the end half, its heading in the start half. From 48rem to 60rem a short record takes one column and a long one two: the signature work, a testimonial, a record of 360 letters or more, or one with a long word (below). From 37.5rem to 48rem what is short stands two across, and a list or a long record takes the row; narrower, every card does.
- **The bands**: every other section (lede, practice, now, quote, focus, fun facts, custom, GitHub) runs across the grid. From 60rem up its heading stands in the grid's first column and its words in the rest, their first line level with it, and skills and figures stand in the grid's own columns, as the cards do. One gap stands over every section.
- **A record** has two inks and two sizes: its title and summary lead, and its facts and its list are quieter. A title is one size on every card but the longest records' half-width ones, which take a step more. One that is a link keeps the page's ink over a quiet line, so the accent is left for the ways on and for the path a reason lights. A place is listed once: a work's own address goes where one of its links already leads there. What a work cites stands under a rule.
- **A figure** is set at step 5 with what it counts under it. One given as words is set at step 3, or, up to 11 letters ("1 trillion+"), as the numbers are, and then the figures of its run share one size: up to four stand in one row from 78rem, and narrower each is step 5 where its card holds the words on a line and step 3 where it doesn't.
- **The page's end**: a kept path's line, then the index and the closing block side by side from 48rem up. The block is a card: one heading, the contact's title; one message, opening on the call to action's title, then its description with the contact's message; the actions, with the address beside them as text where one mails it; then the other ways in, a step under the text, each place once. Where no action mails the address it leads those ways, as large as the card holds on one line. The block answers every reason, so where the page asks for one it is lit from the start and says "Whatever brings you here" on the head of its rim. Where the owner's label for a way in is a bare handle, its site's name comes before it.
- **A work's own page** takes the same grid: its title as the display line and its summary under that, then its cover and each part the owner wrote, ruled off, with its name in the first column on a wide window. The record comes along as its own card, lit, with why it lights ("The signature work", "Featured work"), and unlit where all there is to say is that it has a page: the owner's part, where and when, then the tools. From 78rem the story keeps the first three columns and that card docks in the fourth, beside it to the end; under that it stands between the summary and the story. Each decision, its number before its headline, and each record the work cites stand on cards. The next case study follows on a card, its title beside what it is, and the page ends as home does. Where home asks no question, these cards stay unlit and say nothing.

## Navigation and reveal

- **The chrome** is the name and the five destinations, and on a narrow screen the name and the Menu. The index lists every titled section, the first of each group too, under the destination that holds it, and so does the Menu's "All sections", on a work's page as at home. A work's page has a short index of its own: the destinations, then the other works with a page.
- **Links on the site** (`src/route.ts`): an action written as a case study's path goes to the page the host gives it, and off home, where the closing block shows them too, a link to a section goes to home's.
- **The question** is the page's own device: "What brings you here?" with up to three reasons, To hire, To book a talk, To read, as native radios drawn as a row of buttons, each with how many records it lights. A reason is offered only when three cards or more fit it, and with fewer than two such reasons the question goes and the grid stays unlit.
- **It docks** to the top of the window across the whole main, before a choice and after it, the same size in both. On a phone set to very large text, where it would take a third of the window, it scrolls away. Once a reason is chosen the stage line stands in the question's place: how many of all records the path lit, which is also the link to the first of them, Keep this path, and Clear. Its hidden parts hold their width from the start, so the reasons never move under the pointer that chose one. Under 52rem, and in windows under 30rem high, it is one row, "15 of 34 lit" and "Keep" where the window is also under 36rem wide or that short.
- **The bar ends inside the scroll reserve** in every state, width and typography profile, so focus that Tab moves and links that jump land clear of it. Its own controls stand inside the reserve while it is docked, where a browser takes them for hidden and scrolls the page at every key press, so their scroll margin moves by the reserve.
- **Choosing a reason stages a path.** The records that fit light where they stand (the lit surface, a thin accent rim) and say why in a few fixed words, 18 letters at most, that name only what the record's type is. The rest step back to a transparent card with every word in the secondary ink and their images in greyscale, still readable. Under the bar one line says where the path starts; its room is held from the start. Nothing a choice shows takes room: the reason stands across the head of the card's rim, half in its padding and half in the grid's gap, and a lit band is a rule over its heading. So the record being read stays where it is, and the reading and tab order stay the order shown.
- **Keep** doubles the cards' rims and the rule over each lit band, fills each reason with the accent and opens it with For you, and shows that path's line at the page's end. The line names the first thing to read on the path: a work, a chronology entry, or a talk, press piece, publication, recording, patent or award with a title. Where the path lights none, it names the first band it lights, such as the services that book a talk, and a path of figures, clients and testimonials alone has no line. The count is of the cards shown, so a record that two sections list counts twice. Each lens remembers its own Keep while the page is open; **Clear** is the form's own reset. Nothing is stored (`autocomplete="off"`, and `method="dialog"`, so the form never navigates).
- **On paper** the question doesn't print, since nothing on a sheet answers it, but everything else a wide window shows does: the hero's card, and what a lit card says on its rim, as its first line. Every record prints unlit whatever was chosen, in one column of plain blocks: a sheet can end inside a grid's row, and the next row would then print over the card above it. A card stays whole on its sheet, but one with a list may run on to the next between its points; a heading stays with what follows it.

## Motion plan

Lit records and a kept path's line rise once (`lens-rise`: opacity and a small translate, `--motion-scene` on `--motion-curve`). Card surfaces and the reasons cross-fade on the UI tokens. No loop, no script. The rise is written only under `prefers-reduced-motion: no-preference` and outside `[data-motion='reduced']` and `[data-motion='static']`, so under any of them the records simply light.

## Long words

- **The tagline** keeps its size (step 5, step 4 from 48rem to 60rem, step 3 under that, a step less beside the hero's card) wherever its longest word fits the line in the face the browser draws. Where it doesn't, it steps down once or twice. The fit is measured in CSS (`src/long-words.tsx`), and only around a tagline with a word over 11 letters.
- **A short hyphenated word** in it, as in any record's title, keeps to one line.
- **A card** is 17rem wide at the least, or 23 of the face's own digits. A title word one column can't hold in every profile gets two: one of 18 letters or more, or a shorter one with many wide letters, such as "acknowledgements".
- **A figure's unit** may move to the line under its figure.
- Under 48rem a word of 20 letters or more may still break, in the tagline or in a card.

## Section coverage map

| Kind         | Treatment | Notes                                                                                                  |
| ------------ | --------- | ------------------------------------------------------------------------------------------------------ |
| `works`      | bespoke   | A run of the grid, each work a card with the evidence it cites                                         |
| `evidence`   | bespoke   | A run of the grid, each entry a card; a testimonial is a quotation                                     |
| `chronology` | bespoke   | A run of the grid, each entry a card with the works that came of it                                    |
| `practice`   | bespoke   | A band; services light for To book a talk, skills and tools for To hire                                |
| `contact`    | bespoke   | The closing block, on a lit card; a second contact section is a band                                   |
| `custom`     | bespoke   | A band, its items each with its pictures, evidence and links                                           |
| `hero`       | bespoke   | The name small, the tagline as display, a lit work beside it, the question below                       |
| `lede`       | bespoke   | A band                                                                                                 |
| `now`        | bespoke   | A band, with its As of                                                                                 |
| `quote`      | bespoke   | A band                                                                                                 |
| `focus`      | bespoke   | A band                                                                                                 |
| `fun-facts`  | bespoke   | A band                                                                                                 |
| `cta`        | bespoke   | Merged into the closing block, its primary action leading; one that isn't beside the contact is a band |
| `github`     | bespoke   | A band: the snapshot's figures, pinned repositories and date, then the profile                         |

Which lens a record fits (`src/lens.ts`), from its type and the owner's curation, never its words:

- **To hire**: the signature and featured works, works with a case study, metrics, testimonials, awards, patents, clients, milestones, and the two latest roles, the ones that still run before any that ended, or the two latest studies where there is no role, so it lights a path and not the whole record.
- **To book a talk**: talks, testimonials, press, audio and video works, events and services.
- **To read**: writing (with its reading time), audio and video, research, any other work with a case study, publications, press, talks, recordings and projects.

## Controls and content slots

None.

## Kit usage map

**Will use:** `composePages`, `renderSection`, `sectionRenders`, `navigationModel`, `pageOutline`, `footerOutline`, `sameTarget`, `NavigationMenuSlot`, `VisitorControlSlot`, `worksOf`, `evidenceOf`, `chronologyOf`, `worksByIds`, `evidenceByIds`, `recordAnchor`, `anchorSection`, `isSignature`, `isArchived`, `isRoutedWork`, `Heading`, `RichText`, `LinkText`, `MaybeLink`, `placedMedia`, `MediaFigure`, `PeriodText`, `DateText`, `LabeledDate`, `distinctHostLabels`, `githubSnapshot`, and the marks. The composition writes every section's markup itself, and its records, lists and bands take the kit's layout classes (`pf-`), which the kit's stylesheet spaces and `styles.css` designs. **Expect to hoist:** nothing yet; the row planner and the tagline's fit stay local until a second composition needs them.

## Performance tier

Light: server markup and one stylesheet. The lens is form state read by `:has()`.

## Accessibility

- One h1: the hero's name where a hero opens the page, else the identity's; on a work's page, its title.
- The reasons are a radio group labelled by the question, which keeps naming it when the stage line covers it. Each radio covers its button and draws its rim, so the platform's focus ring stands off the rim. Keep is a checkbox, Clear a reset button. The count is a polite live region that is there from the start.
- The stage line comes before the reasons in the markup, as it does on screen, so when Clear is pressed and hides itself, the next Tab lands on the reasons.
- Every run keeps its records in order in its own rows, with no dense packing, so what is shown and the reading and tab order agree, lit or not.
- On a touch screen every control, and every link of the page's own (the chrome, the hero's actions, the paths' lines, the ways on, the index and the closing block), takes a 44 px touch. Where that height would push its neighbours apart it keeps its own, and the touch reaches over the space round it.
- In forced colours the chosen reason, a pressed Keep and a kept card's reason are the text's colour under the page's, and a lit rim or rule is 3 px, 5 px once kept. The selection colour stays the focus ring's.
- In a portfolio, a section or a record in another language the composition's English is marked so and set left to right, each line as one inline run, so a right-to-left page keeps its words and numbers in order while the bar keeps the page's layout. A record's title shown away from its card, in a path's line or as the next case study, keeps its own language and direction.

## Appearance boundary

- **Text roles:** tagline `display`; name, reasons and why a record fits `label`; question `title`; counts `numeric`; a kept path's line `headline`; details `caption`.
- **Surfaces and colors:** the question on the canvas between two rules, its reasons on `surface-prominent`; records on `surface-default`; lit ones, the hero's card, a work's own card on its page and the closing block on `surface-lit`, or `surface-prominent` in the dark look, with an `accent` rim; quiet text `text-secondary`; why a record fits `accent-text`, on `accent` once kept.
- **Primitives:** Clear is the Action's slots, `quiet`; the navigation, the Menu and the disclosure are the platform's.
- **Layout properties:** `--layout-cell-size` (the narrowest record before the grid drops a column), `--layout-fit-next` and `--layout-fit-last` (the tagline's two smaller sizes), `--layout-figure` (the size a run's figures share), `--layout-rim-size` and `--layout-rim-kept-size` (how thick a lit rim or rule is), `--layout-chosen-ground` and `--layout-chosen-ink` (what a chosen reason is set on, and in).
- **Moved to packs:** the design concept's colours and type; its default look is `ocean-abyss`, `neutral-ui` and `spectrum-2-inspired`.
