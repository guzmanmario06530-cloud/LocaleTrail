# Changelog

## 0.2.0 · Unreleased

- Review several translations together. Group repeated findings and keep drafts independent as reviewers switch files.
- Select a folder in the CLI and the GitHub Action. Match earlier files by name and infer i18next plural rules per target.
- Export a Markdown release summary. Generate self-contained HTML and machine-readable JSON for multiple languages.
- Include a five-locale English demo and repeatable comparisons with 52 historical public files.

### Initial capabilities

- Compare current JSON catalogs or both sides of a translation change, using explicit earlier files or a local Git revision.
- Separate errors, possible stale translations, missing keys and target-only keys. Choose which new findings fail CI.
- Review translations offline in an English interface and exchange checked edits with the browser or CLI.
- Generate text, Markdown, JSON and self-contained HTML reports. Offer a GitHub Action for job summaries.
- Include a repeatable comparison across four pairs of public releases.
