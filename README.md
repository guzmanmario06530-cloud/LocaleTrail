# LocaleTrail

**Review JSON translations across releases. Send a volunteer one offline editor and get a small patch back.**

A food pantry moves pickup from 5 pm to 4 pm. Every language still has a value for `pickup.hours`. The coverage counter stays green. A translation might still send people to a closed door.

LocaleTrail compares the current and previous versions of each language file. It shows where the source changed while the translation stayed the same, which variables went missing, and where several languages need the same check. A reviewer can work in a browser without a GitHub account. The maintainer can inspect each edit and detect conflicts before merging.

[Try the demo](#try-it-in-a-minute) · [CLI and CI guide](docs/guide.md) · [Public data replay](docs/replay.md) · [Contributing](CONTRIBUTING.md)

![Release overview with coverage per locale, four errors across two translations and a list of shared findings](docs/overview.png)

## Try it in a minute

1. Download the project as a ZIP and extract it. Open [docs/index.html](docs/index.html) in a browser. GitHub's file viewer shows the source. Use the extracted file or a GitHub Pages deployment to run the app.
2. Select **British English**. In the first item, click **{time} +**, then **Save & next**. Return to **Overview** to see the error count drop from four to three.
3. Choose **Editor → Export → Edits only** to download `en-GB.ltpatch.json`. Open a fresh copy of the demo, select **British English → Review patch** and choose the patch. Inspect the proposal before downloading a merged copy.
4. Choose **Open files** for your own data. Select the original and one or more translations. Add the previous versions to see what changed. For a batch, the earlier translation filenames should match the current ones.

**Export each edited file before closing.** Drafts and saved changes live only in the open tab. A shared HTML review includes every imported string. Give it only to people who can read all the selected files.

![Review queue and editor with the missing time variable highlighted](docs/editor-en.png)

## Review a release

The offline editor needs no installation, server, API key or network connection. Its controls are in English. Input strings may be in any language. The optional CLI uses Node.js 22+ with no runtime dependencies.

From the repository root, try the five bundled demo translations against the earlier release.

```sh
node bin/localetrail.mjs check examples/current/en.json examples/current --before-source examples/before/en.json --before-target examples/before --format summary --fail-on never
```

The demo has **120 of 125 expected entries present**, four errors, five source changes to review, four missing keys and two extra keys. Add `--new-only` to hide two earlier gaps. Presence counts filled entries, so a present translation can still be broken.

```sh
# With an existing Git baseline, compare the working files with HEAD.
node bin/localetrail.mjs check locales/en.json locales --base HEAD --new-only

# Prepare a self-contained HTML review of all locales, even if some have errors.
node bin/localetrail.mjs check locales/en.json locales --base HEAD --format html --fail-on never -o release.review.html

# Apply a checked patch to a new file. An existing output path is refused.
node bin/localetrail.mjs apply locales/en.json locales/fr.json fr.ltpatch.json -o fr.reviewed.json
```

## Where it fits

| Question | How LocaleTrail helps |
| --- | --- |
| Which files need attention first? | Sort by errors or coverage, filter by language and open a repeated finding in any affected locale. |
| Did the source change while the translation stayed the same? | Compare the earlier and current strings side by side. A human decides whether the translation still works. |
| Did a variable disappear or change? | Check named inputs such as `{name}` and `{{name}}`. Use `--syntax icu` for supported ICU messages. |
| Does a target need more plural forms? | `--plural-locale auto` derives i18next categories with `Intl.PluralRules` using names like `pl.json`. |
| Is the backlog blocking releases? | `--new-only` filters against the previous version. Missing keys are informational under the default policy. |
| Did two reviewers edit the same line? | Both clients compare edited keys against the expected values and stop on conflicts. Unrelated edits remain intact. |

A [GitHub Action](action.yml) can write a file review or release table to the job summary. See [integration examples and limits](docs/guide.md).

## Evidence and limits

A [reproducible comparison](docs/replay.md) checks **52 historical public JSON files** from four projects. It covers 31,192 expected entries across 22 project and locale pairs. Of 1,959 findings, 878 already existed at the earlier revisions. The remaining 1,081 include 53 items classified as errors. These measurements describe the tool's behavior on selected data. They establish neither adoption nor endorsement by those projects.

Inputs must be UTF-8 JSON objects with string leaves. Arrays and non-string leaves are rejected. LocaleTrail does not assess translation quality, automatically translate strings, validate every ICU feature or delete unused keys.

## Development

```sh
node --test
node scripts/build-demo.mjs
node scripts/build-demo.mjs --check
```

The [optional browser checks](scripts/browser_smoke.py) exercise batch imports, offline review, patch conflicts and browser/CLI agreement. See [CONTRIBUTING.md](CONTRIBUTING.md).

Code is available under the [MIT license](LICENSE). The bundled Inter subset is distributed under the [SIL Open Font License 1.1](web/fonts/LICENSE).
