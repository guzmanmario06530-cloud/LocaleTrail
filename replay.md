# How much review work did a change introduce?

LocaleTrail compared two historical releases for each of four public projects, using English originals and five or six translation files per project. The question was how much existing work would reappear in a review if the comparison ignored the previous release.

## Reproduce

From the repository root, run the following command with Node.js 22+ and internet access.

```sh
node scripts/replay.mjs --fetch
```

The command downloads **52 JSON files** from fixed GitHub commits, reads them as data and compares both the SHA-256 digests and the results with [replay.json](replay.json). It does not execute downloaded code, write to the repositories or upload results. Add `--print` to print freshly computed JSON instead of asserting equality. To work offline, place copies under the exact `name` fields in that manifest, then run `node scripts/replay.mjs --local DIRECTORY`.

## Recorded results

**Present** counts filled translations against expected keys. **Hidden** counts findings already present in the earlier release. The other issue columns show only new findings. **Shared** counts distinct key and finding-kind pairs that repeat across at least two targets. It overlaps the other columns.

| Project | Releases | Locales | Present | Hidden | Errors | Review | Missing | Extra | Shared |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Uptime Kuma](https://github.com/louislam/uptime-kuma/tree/5cd15a390ba4d13e40f6d12a24ac7cc04fbaced0/src/lang) | 2.4.0 → 2.5.14 | 5 | 7,570 / 8,125 | 804 | 1 | 0 | 222 | 47 | 100 |
| [Immich](https://github.com/immich-app/immich/tree/276e3c4d6ad2090ae82fbd530a3cef6912ecae1a/i18n) | 3.4.0 → 4.0.1 | 5 | 12,144 / 12,295 | 21 | 0 | 0 | 130 | 0 | 31 |
| [Memos](https://github.com/usememos/memos/tree/09a874553a767d0b627c430b896809cf4cf8c3e6/web/src/locales) | 26.10.0 → 26.11.3 | 6 | 7,690 / 7,694 | 4 | 0 | 0 | 0 | 0 | 0 |
| [Excalidraw](https://github.com/excalidraw/excalidraw/tree/a2ec2889babf7d2295469c6d90ebe77fae57df84/packages/excalidraw/locales) | 0.17.3 → 0.18.1 | 6 | 2,431 / 3,078 | 49 | 52 | 41 | 546 | 42 | 126 |
| **Total** | | **22** | **29,835 / 31,192** | **878** | **53** | **41** | **898** | **89** | **257** |

## What a maintainer would see

- **Uptime Kuma** — Across the five translations, only one new finding met the default error threshold. In `pm2Description` the later [English string](https://github.com/louislam/uptime-kuma/blob/5cd15a390ba4d13e40f6d12a24ac7cc04fbaced0/src/lang/en.json) contains `{service_name}`. The [Brazilian Portuguese string](https://github.com/louislam/uptime-kuma/blob/5cd15a390ba4d13e40f6d12a24ac7cc04fbaced0/src/lang/pt-BR.json) lacks that variable. First verify whether the application uses it and whether the current translation still needs help.
- **Immich** — ICU mode found 130 newly missing keys across five targets. There were no new errors under the default policy. A maintainer can review the gaps separately.
- **Memos** — The 1,281 source keys produce 1,283 expected keys each for Spanish, French, Italian and Brazilian Portuguese with `--plural-locale auto`. The comparison hides four existing gaps. The expected count depends on the runtime's plural rules.
- **Excalidraw** — The catalogs moved between revisions. Passing separate earlier files handles the move. The 41 source-change suggestions include `labels.link.create` in German and Spanish. A reviewer should decide whether the existing translations still work.

## Interpretation

The manifest records the selected locales, analysis options, per-locale results, file URLs and digests. Source, release and language selection affect the results. Each project uses the same source versions for all targets. A stale hint can follow a punctuation change, and a missing key can be an intentional fallback.

These counts measure findings under the tool's rules. They do not measure verified defects, time saved, active users, adoption or endorsement. Check the current translation platform and project guidelines before proposing any change.
