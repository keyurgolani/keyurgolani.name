# Portfolio Platform

Describe yourself in one YAML file, choose a layout in another, and get a complete portfolio site you host yourself. You can switch between 15 layouts without changing your content.

**Status:** released (v1.1). It runs my own site, [keyurgolani.name](https://keyurgolani.name). [Try the demo](https://demo.keyurgolani.name) · [See every layout](SHOWCASE.md)

<p align="center">
  <img src="docs/screenshots/01-editorial-evidence-home-1440-light.png" alt="Editorial Evidence layout" width="49%" />
  <img src="docs/screenshots/05-kinetic-cosmos-home-1440-light.png" alt="Kinetic Cosmos layout" width="49%" />
</p>

I designed and built this project, directing AI agents to deliver my design.

## Quick start

You need Node.js 22 or later and pnpm 10.33 or later.

```sh
git clone https://github.com/keyurgolani/keyurgolani.name.git
cd keyurgolani.name
pnpm install
pnpm dev
```

Open http://127.0.0.1:3000 to see the example site. To make it yours, copy `portfolio.example.yml` to `config/portfolio.yml` and `site.example.yml` to `config/site.yml`, then edit them.

To run the published Docker image instead, follow [Self-hosting](docs/self-hosting.md).

## What's in the box

- **14 section kinds**, including works, evidence, chronology, practice and contact. See [docs/features.md](docs/features.md).
- **Content extensions**: namespaced fields and section kinds from a profession package, checked when the build registers it and kept out of visitors' view when it doesn't.
- **Variants as compositions**: each is a package, installed as a dependency and registered at build time. A variant arranges the content through the kit's shared section renderers or its own; when the site's variant isn't installed, the fallback composition renders in its place and the owner gets a warning. Building one: [docs/variants.md](docs/variants.md).
- **Appearance in the site document**: the variant, and the design language, color scheme, typography, and display mode. Every page renders in them from the server, and visitors change the `selectable` ones in the Appearance control.
- **Validation that says where**: every problem in either document comes with its code, file, line and column, and fix, from `pnpm config:validate` or the server at startup. A missing, doubled, or unreadable document is about the file, so its record has no line or column.
- **GitHub sections** link the profile. Public pages never send a token.
- **Feed, structured data, canonical links, and a generated share image**, each rendered per request from the live revision on the deployment's one origin.
- **Drift gates** keep the schema, kit catalog, and skill references in sync (`pnpm check:skills`).
- **AI-assisted authoring and variant development** via two skills under [skills/](skills/).

## Workspace layout

```
apps/
  web/                          Next.js host (routes, data loading, SEO)

packages/
  schema/                       The portfolio and site schemas, validation,
                                extensions, and the one-time migration
  variant-contract/             The variant contract: manifest, render input,
                                controls, routes, registry, audit
  kit/                          Shared utilities (section renderers, enhancements,
                                motion, format helpers, SEO, spatial primitives)
  core/                         Server-only owner code
  fallback-composition/         The stand-in composition, and the scaffold for new ones
  variant-editorial-evidence/   Editorial Evidence, the platform default composition
  variant-<id>/                 The other compositions a site can select, one package
                                each (docs/variants.md, "The first-party compositions")

docs/
  architecture.md               How the pieces fit
  getting-started.md            Install, run, edit
  configuration.md              Both documents, field by field
  authoring.md                  Writing a good portfolio
  variants.md                   Building a variant
  appearance.md                 The appearance contract and pack format
  deployment.md                 Production deployment
  features.md                   Feature catalog

skills/                         AI agent skills
                                (portfolio-author, variant-developer)

config/                         Your portfolio.yml and site.yml (gitignored)
portfolio.example.yml           Fully populated example portfolio
site.example.yml                Example site document
```

## Documentation

| For                                | Read                                                   |
| ---------------------------------- | ------------------------------------------------------ |
| First-time visitors                | [docs/getting-started.md](docs/getting-started.md)     |
| Authors writing the documents      | [docs/authoring.md](docs/authoring.md)                 |
| Every field and diagnostic code    | [docs/configuration.md](docs/configuration.md)         |
| Developers building variants       | [docs/variants.md](docs/variants.md)                   |
| Developers building packs          | [docs/appearance.md](docs/appearance.md)               |
| Architects understanding internals | [docs/architecture.md](docs/architecture.md)           |
| Operators deploying to production  | [docs/deployment.md](docs/deployment.md)               |
| Self-hosting the published image   | [docs/self-hosting.md](docs/self-hosting.md)           |
| Reviewers checking security        | [docs/threat-model.md](docs/threat-model.md)           |
| Looking for a feature              | [docs/features.md](docs/features.md)                   |
| AI agents authoring portfolios     | [skills/portfolio-author/](skills/portfolio-author/)   |
| AI agents building variants        | [skills/variant-developer/](skills/variant-developer/) |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, coding conventions, and the [checks](CONTRIBUTING.md#checks) that must stay green.

## License

[MIT](LICENSE).
