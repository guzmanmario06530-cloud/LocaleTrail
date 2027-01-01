# Maintainer guide

LocaleTrail works on local files. The Git reader uses your checkout, the offline editor works from a single HTML file, and the optional [public-data replay](replay.md) is a separate command.

## Compare the right versions

| Inputs | What you can tell |
| --- | --- |
| Current source and target | Structure, missing or extra keys, empty translations, variable mismatches |
| Both current files and both earlier files | The above, plus unchanged translations after source edits and a comparison with previous findings |

Use a commit from before the change. `--base HEAD` is useful with uncommitted changes. In a pull request, use the base commit and check out the required history. Run from inside the project being compared. Invoke the script by its actual path or use a local installation. For moved catalogs supply the earlier source and earlier translation path explicitly.

```sh
node bin/localetrail.mjs check source.json fr.json de.json --format markdown
node bin/localetrail.mjs check en.json en-GB.json --base HEAD~1 --new-only --plural-locale en-GB
node bin/localetrail.mjs check en.json ja.json --syntax icu --before-source old/en.json --before-target old/ja.json
```

### Work across languages

Pass a folder of JSON translations or a list of files. A folder scan includes immediate regular JSON files only. It skips the source itself, hidden names, subdirectories, symbolic links and editor downloads ending in `.ltpatch.json`, `.reviewed.json`, `.merged.json` or `.findings.json`. Use a dedicated locale directory. Explicitly list targets if it contains other JSON documents.

```sh
node bin/localetrail.mjs check examples/current/en.json examples/current --before-source examples/before/en.json --before-target examples/before --new-only --format summary --fail-on never
node bin/localetrail.mjs check examples/current/en.json examples/current --format html --fail-on never -o all.review.html
```

For a previous directory, matching is by filename. Every current target must exist there. Review brand new languages separately without a baseline. Batch HTML and explicit baseline directories require unique target filenames. A single pair of files can have different names across versions.

In the browser, choose **Open files**. Select multiple translations in the translation box with Ctrl or Command, or drag them in together. For history, select the same filenames in the previous translation box in any order. With multiple files, **Overview** lists each target, total coverage and findings that repeat at the same path with the same kind. The summary counts every target's expected entries, so a larger target contributes proportionally more. Selecting a file or a shared item opens **Editor** for that file.

Use **New findings only** to focus the overview on regressions. Selecting a language opens its editor with that filter. Editor counters include all unresolved items in the active file. **Export summary** downloads a Markdown snapshot of the overview with up to 100 repeated findings. Review marks and saved edits affect that snapshot. Drafts are excluded. Export each language's changes separately before closing.

### CLI reference

| Option | Meaning |
| --- | --- |
| `--base REV` | Read both prior paths from a local commit. Missing files or history cause exit 2. |
| `--before-source FILE --before-target PATH` | Supply earlier files directly. For several targets, use a previous directory with matching names. |
| `--new-only` | Limit the reported list and exit policy to new findings. Requires a baseline. Interactive HTML starts with this filter selected. |
| `--syntax braces` | Default. Named `{x}`, `{{x}}`, `{{- x}}`, `${x}` and `%{x}` variables. |
| `--syntax icu` | Use the ICU subset below. |
| `--plural-locale TAG` | Check i18next suffix groups against a target language tag. Use a tag for one file or `auto` to infer language tags from filenames such as `pl.json` or `pt_BR.json`. Braces mode only. |
| `--format FORMAT` | Choose `text` (default), `markdown`, `summary`, `json` or `html`. Summary is compact Markdown. JSON includes values and a batch summary for multiple targets. HTML embeds all inputs. |
| `--limit N` | Display up to N rows per target in text or Markdown and up to N shared items in summaries. Default 100. All rows still count toward the exit status. |
| `--fail-on LEVEL` | Default `error`. The `review` policy adds unchanged translations after source changes. Choose `any` to include missing and extra keys, or `never` to disable the gate. |
| `-o FILE` or `--output FILE` | Create a new file without overwriting an existing path. Output otherwise goes to stdout. |

**Exit codes** are 0 for pass, 1 for a policy failure with a valid report and 2 for invalid input or an operational error. Even `--fail-on never` returns 2 for invalid input. Use `-o` when creating a file, especially on shells that change output encoding. Never redirect output onto an input.

### What counts as new

A finding is compared with the same JSON Pointer in the previous pair. The identity includes its kind and any missing variables, unexpected variables or diagnostic messages. An unchanged old error is hidden by `--new-only`. A different missing variable on the same key is new. Without a baseline every finding is considered new.

Each key gets at most one main finding. Structure and syntax problems, empty values and variable mismatches take priority over a stale hint. The JSON report also records source changes and the previous strings. A stale hint means that the **value** of the source changed while the matching translation stayed exactly the same. Even a whitespace change can trigger one. The tool cannot infer intent.

Coverage counts expected keys with a present, non-blank translation, plus intentionally empty pairs. A filled-in string can still have a variable error. Coverage always covers the entire target. In the editor, issue counters cover pending rows. Search and filters narrow the queue. **Mark reviewed** records a decision in this tab only. The downloadable findings report rechecks the saved file, so review-only marks do not suppress future checks.

## Hand off a review

1. Produce an HTML file with `--format html --fail-on never -o en-GB.review.html` or open the bundled editor and load a pair. Send a generated review only to someone allowed to read **all embedded catalogs**. Alternatively send just the source files and let the reviewer use a trusted local copy of the editor.
2. The reviewer saves changes, verifies wording and returns **Export → Edits only**. A `.ltpatch.json` file contains both the original and the proposed text for each edit. A patch is data. Review it before merging.
3. For a graphical review, open the matching catalogs in the same mode, then **Review patch**. Check the target language, signs and values. The merged download includes any locally saved changes. The current view remains unchanged. To continue, reopen the new file.
4. For a command-line review, use `node bin/localetrail.mjs apply en.json en-GB.json en-GB.ltpatch.json -o en-GB.reviewed.json`. Inspect the result with your normal diff tool, then run your application's tests.

Each patch uses the project-specific `localetrail/1` format. An edit contains a [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) path, its source path, the source text, the expected previous translation (null for a missing key) and the proposed text. Only additions and replacements of string leaves are allowed. The CLI uses the settings from the patch. A conflict at any edited key prevents applying the entire patch. Unrelated edits remain. Check the language and author separately. Two languages can both be missing a key.

Unchanged text is preserved, including escapes, BOM and line endings. New keys are appended in the nearest existing object, using detected indentation. Mixed formatting may need manual tidying. `.ltpatch.json` is not an RFC 6902 document.

## Use as a GitHub Action

The action runs under Node 24, uses no third-party JS packages, leaves the checkout unchanged and writes a Markdown job summary. It does not post comments or push changes. Keys and variable names are visible in the summary. Do not expose private keys or confidential data in public jobs.

When using another checkout, replace the example action reference with the actual public repository and a reviewed commit SHA. To run in LocaleTrail's own checkout, use `uses: ./`. This repository's [test workflow](../.github/workflows/test.yml) includes that variant.

```yaml
name: Review translations
on: pull_request
permissions:
  contents: read
jobs:
  translations:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: OWNER/LocaleTrail@COMMIT_SHA
        with:
          source: locales/en.json
          target: locales
          base: ${{ github.event.pull_request.base.sha }}
          new_only: "true"
          fail_on: error
```

Specify `syntax: icu` or `plural_locale: auto` when applicable. Omit `base` and `new_only` for an initial check or new locale. The action returns `result` as `pass`, `fail` or `invalid`. A single file produces a detailed table of up to 50 findings. A directory produces a release table with up to 50 shared findings. The action omits tables if they would make the job summary too large.

## Supported inputs and boundaries

- UTF-8 JSON with an object root, nested objects and string leaves. Duplicate keys, comments, trailing commas, arrays and scalar metadata are rejected. Limits per catalog are 8 MiB, 60,000 entries, 64 levels of nesting and a bound on total path length. The browser file picker accepts up to 64 MiB in total per batch. Patches are limited to 32 MiB on import.
- Paths distinguish nested keys from literal dots and escape slashes and tildes. The copy button returns a JSON Pointer.
- Braces mode compares distinct variable names and their delimiter style. Word order and repetitions may change. It recognizes common [i18next interpolation](https://www.i18next.com/translation-function/interpolation), including the unescaped marker. Format options after a comma in a double-brace expression are ignored. It is not a general template parser. Literal braces, escaped interpolation and custom delimiters may require manual checks. No printf or HTML validation.
- Optional [i18next plural rules](https://www.i18next.com/translation-function/plurals) expand groups where the source has `_other` and a sibling category. Ordinals use `_ordinal_`. The runtime's `Intl.PluralRules` supplies categories. Existing translations using additional categories are checked. When a matching source form is absent, the reference is `_other`. Review language-specific omissions of `count` manually. Keys with just one source form stay literal.
- ICU mode recognizes simple arguments, number, date, time, plural, select and selectordinal, with up to 32 argument levels. It checks case structure, duplicate labels, required `other` cases and argument names across the message. It allows a language to use different categories. It does not validate every formatting style, nested branch equivalence, apostrophe convention, pound sign, selector semantics or locale-specific grammar. Run your framework's compiler as well.
- Use only files and reports you trust. No local edit is uploaded, retained between sessions or silently applied to disk by the editor. The interface is in English. The files themselves may use any language.
