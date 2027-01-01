# Contributing to LocaleTrail

A small reproducible translation case is especially helpful. If a valid message triggers a finding, show the smallest source and translation that reproduce it. Mention the application framework, syntax mode, target language and expected behavior. Use invented text if the real files are private.

## Run locally

Node.js 22+ and Git are sufficient for the build and core test suite. No dependency installation is needed.

```sh
node --test
node scripts/build-demo.mjs
node scripts/build-demo.mjs --check
```

The source of the editor lives in `web/` and the shared engine in `lib/`. Rebuild [the demo](docs/index.html) after changes to either. Please include the generated file with the source changes. The bundler expects single-line named imports and concatenates the declared graph in order. The CLI entry point is `bin/localetrail.mjs`. The small action adapter lives in `action/`.

### Optional browser test

In a Python environment with Playwright for Python and its Chromium binary installed, run `python scripts/browser_smoke.py`. The test opens a local file with networking off. It checks editor/CLI agreement, stale patches, uploads and narrow screens.

```sh
python -m pip install playwright
python -m playwright install chromium
python scripts/browser_smoke.py
```

The separate [replay](docs/replay.md) downloads fixed public JSON catalogs only when explicitly requested. Do not commit raw catalogs or generated private reports.

## Review checklist

- Add a minimal regression test. Describe when an apparently identical source and translation should pass.
- Keep the library, action and browser on the same comparison rules. No telemetry or remote assets are needed.
- Preserve unchanged text and stop on edit conflicts. Check the English interface at desktop and mobile widths.
- For a new message dialect, document what is recognized and what requires the framework's own validator.
- If you used generated code, review and test it yourself. Make the contribution easy for a person to understand and maintain.

## Release checklist

Run the tests and a clean demo rebuild. Exercise the consumer-facing action on both a passing and a failing example. Open the downloaded ZIP outside the development checkout and test one patch round trip. Record user-visible changes and unresolved limits. Publish only after the person responsible for releases has reviewed the diff and the license.

## Fonts

The Latin variable font is an unmodified Inter subset from [Fontsource](https://fontsource.org/fonts/inter), package `@fontsource-variable/inter` version 6.0.3. Keep the [OFL license](web/fonts/LICENSE) with distributions. The HTML builder includes that notice in the generated file.
