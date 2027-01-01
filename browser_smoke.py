"""Optional end-to-end checks. Requires Playwright for Python, Chromium and Node.js."""
import json
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DEMO = (ROOT / "docs" / "index.html").as_uri()
CLI = ROOT / "bin" / "localetrail.mjs"


def click(page, selector):
    page.locator(selector).click(timeout=4000)


def download(page, kind, directory):
    click(page, "#export")
    with page.expect_download(timeout=4000) as pending:
        click(page, "#download-" + kind)
    item = pending.value
    file = directory / item.suggested_filename
    item.save_as(file)
    return file


def catalog(page, box, data):
    text = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
    page.set_input_files(
        "#" + box + "File",
        {"name": box + ".json", "mimeType": "application/json", "buffer": text.encode()},
    )


def cli(*args):
    return subprocess.run(
        ["node", str(CLI), *map(str, args)], capture_output=True, encoding="utf-8", check=False
    )


def test_review(page, directory):
    page.goto(DEMO)
    click(page, "#showEditor")
    page.wait_for_selector("#translation", timeout=4000)
    assert page.locator(".entry").count() == 7
    assert page.locator(".path").inner_text() == "shifts.reminder"
    assert page.locator("#save").is_disabled()
    assert page.locator("#demo").is_visible()
    assert page.locator("#editorView h1").inner_text() == "Translation review"
    click(page, ".var-token")
    assert page.input_value("#translation").endswith("time: {time}")
    assert page.locator("#save").is_enabled()
    page.keyboard.press("Control+Enter")
    assert page.locator("#pendingCount").inner_text() == "6"
    assert page.locator("#savedCount").inner_text() == "1"
    assert page.locator(".path").inner_text() == "common.search"
    page.fill("#translation", "Search")
    page.keyboard.press("Alt+ArrowRight")
    assert page.locator(".before").is_visible()
    page.keyboard.press("Alt+ArrowLeft")
    assert page.input_value("#translation") == "Search"
    click(page, "#export")
    assert page.locator("#download-patch").is_disabled()
    page.keyboard.press("Escape")
    click(page, "#save")
    assert page.locator("#metrics progress").evaluate("el => el.value") == 23
    click(page, ".left-actions button")
    assert page.locator("#savedCount").inner_text() == "3"
    click(page, "#saved")
    assert page.locator(".entry").count() == 3
    click(page, ".entry:last-child")
    click(page, ".left-actions button")
    assert page.locator("#savedCount").inner_text() == "2"
    click(page, "#pending")
    click(page, "#filter")
    page.check("#newOnly")
    click(page, "#apply")
    assert page.locator(".entry").count() == 4
    click(page, ".filter-tag")
    assert page.locator(".entry").count() == 5
    click(page, "#metrics .metric.gap")
    assert page.locator(".entry").count() == 2
    assert page.locator(".path").inner_text() == "shifts.notice"
    page.fill("#translation", "Meet in room {room}.")
    click(page, "#save")
    click(page, "#metrics .metric.gap")
    page.fill("#query", "PICKUP")
    assert page.locator(".entry").count() == 1
    assert "5 pm" in page.locator(".before").inner_text()
    assert "4 pm" in page.locator(".source-string").inner_text()
    page.fill("#query", "nothing-to-show")
    click(page, ".empty-panel button")
    assert page.locator(".entry").count() == 4
    page.fill("#translation", "Unsaved")
    click(page, ".draft-indicator")
    assert page.locator("#save").is_disabled()
    patch = download(page, "patch", directory)
    full = download(page, "full", directory)
    findings = download(page, "report", directory)
    assert len(json.loads(patch.read_text(encoding="utf-8"))["edits"]) == 3
    assert len(json.loads(findings.read_text(encoding="utf-8"))["reports"][0]["findings"]) == 4
    applied = directory / "from-cli.json"
    files = ROOT / "examples" / "current"
    result = cli("apply", files / "en.json", files / "en-GB.json", patch, "-o", applied)
    assert result.returncode == 0, result.stderr
    assert full.read_bytes() == applied.read_bytes()
    assert cli("check", files / "en.json", applied).returncode == 0
    assert cli("apply", files / "en.json", applied, patch).returncode == 2
    print("PASS  edit, draft, filters, keyboard, three downloads and CLI round trip")
    click(page, "#reviewPatch")
    page.set_input_files("#patchFile", patch)
    page.locator("#patchError").wait_for(state="visible")
    assert page.locator("#merge").is_disabled()
    assert "Translation changed" in page.locator("#patchError").inner_text()
    page.keyboard.press("Escape")
    page.reload()
    click(page, "#showEditor")
    click(page, "#reviewPatch")
    page.set_input_files("#patchFile", patch)
    page.locator("#preview").wait_for(state="visible")
    assert page.locator(".proposed").count() == 3
    with page.expect_download() as downloaded:
        click(page, "#merge")
    filename = directory / "merged.json"
    downloaded.value.save_as(filename)
    assert filename.read_bytes() == applied.read_bytes()
    assert page.locator("#pendingCount").inner_text() == "7"
    print("PASS  browser patch preview, conflict prevention and merge")


def test_upload(page, directory):
    page.goto(DEMO)
    click(page, "#openProject")
    click(page, "#compare")
    assert page.locator("#openError").inner_text()
    catalog(page, "source", '{"z":"a","z":"b"}')
    catalog(page, "target", {})
    click(page, "#compare")
    page.get_by_text("Duplicate key", exact=False).wait_for(timeout=4000)
    page.check("#usePrevious")
    catalog(page, "source", {"x": "Changed", "y": "Ready"})
    catalog(page, "target", {"x": "Earlier", "y": "Ready"})
    catalog(page, "previousSource", {"x": "Former"})
    catalog(page, "previousTarget", {"x": "Earlier"})
    click(page, "#compare")
    page.locator("#openDialog").wait_for(state="hidden")
    assert page.locator(".entry").count() == 1
    assert "Former" in page.locator(".before").inner_text()
    assert page.locator("#demo").is_hidden()
    assert page.locator(".hint.review").is_visible()
    click(page, "#open")
    catalog(page, "source", {"n_one": "1", "n_other": "{{count}}"})
    catalog(page, "target", {"n_one": "1", "n_other": "{{count}}"})
    page.fill("#locale", "pl")
    click(page, "#compare")
    page.locator("#openDialog").wait_for(state="hidden")
    assert page.locator(".entry").count() == 2
    click(page, "#open")
    catalog(page, "source", {"notice": "{n, plural, other {#}}"})
    catalog(page, "target", {"notice": "{n, plural, other {#} other {#}}"})
    page.select_option("#syntax", "icu")
    click(page, "#compare")
    page.locator("#openDialog").wait_for(state="hidden")
    assert "Duplicate case" in page.locator("#diagnosis").inner_text()
    page.fill("#translation", "{n, plural, one {#} other {#}}")
    click(page, "#save")
    assert page.locator(".empty-panel").is_visible()
    download(page, "full", directory)
    print("PASS  two and four files, bad input recovery, plural forms and ICU")


def test_exported_html(page, directory):
    source, target = directory / "source.json", directory / "target.json"
    sample = "</script><strong>Sample</strong> {user}"
    source.write_text(json.dumps({"a": sample, "nested": {str(i): "T" for i in range(430)}}), encoding="utf-8")
    target.write_text('{"a":"text"}', encoding="utf-8")
    result = directory / "test.review.html"
    assert cli("check", source, target, "--format", "html", "-o", result).returncode == 1
    page.goto(result.as_uri())
    assert page.locator(".source-string").text_content() == sample
    assert page.locator(".source-string strong").count() == 0
    assert page.locator(".entry").count() == 100
    assert page.locator("#detail").bounding_box()["height"] < 1000
    click(page, ".more")
    assert page.locator(".entry").count() == 200
    page.fill("#query", "nested.390")
    assert page.locator(".entry").count() == 1
    click(page, "#help")
    assert page.locator("#helpDialog").is_visible()
    page.keyboard.press("Escape")
    print("PASS  local HTML report, text rendering and large queues")


def test_layout(page):
    page.goto(DEMO)
    page.evaluate("document.fonts.ready")
    for width in [320, 390, 600, 768, 900, 1024, 1120, 1366, 1600]:
        page.set_viewport_size({"width": width, "height": 800})
        click(page, "#showProject")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        assert page.locator("#matrix").evaluate("d => d.scrollWidth <= d.clientWidth + 1"), width
        click(page, "#showEditor")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        assert page.locator("#save").bounding_box()["x"] > 0
        click(page, "#open")
        assert page.locator("#openDialog").evaluate("d => d.scrollWidth <= d.clientWidth + 1")
        page.keyboard.press("Escape")
    print("PASS  overview and editor layouts at nine viewport sizes")


def test_overview(page, directory):
    page.goto(DEMO)
    assert page.locator("html").get_attribute("lang") == "en"
    assert page.locator(".locale-row").count() == 5
    assert page.inner_text("#totalShared") == "6"
    assert page.inner_text("#projectMetrics .metric.error strong") == "4"
    assert page.inner_text("#projectMetrics .coverage strong") == "96%"
    page.keyboard.press("/")
    assert page.evaluate("document.activeElement.id") == "fileSearch"
    page.fill("#fileSearch", "bRiTiSh")
    assert page.locator(".locale-row").count() == 1
    page.fill("#fileSearch", "xyz")
    assert "No locales" in page.inner_text("#matrix")
    page.fill("#fileSearch", "")
    page.select_option("#sortFiles", "coverage")
    assert "en-GB.json" in page.locator(".locale-row").first.inner_text()
    page.check("#freshOnly")
    assert "2 existing" in page.inner_text("#tableNote")
    page.uncheck("#freshOnly")
    page.locator(".group").filter(has_text="shifts.reminder").get_by_text("en-GB").click()
    assert page.locator(".path").inner_text() == "shifts.reminder"
    click(page, ".var-token")
    click(page, "#showProject")
    assert page.locator(".draft-flag").count() == 1
    page.locator(".group").filter(has_text="shifts.reminder").get_by_text("en-CA").click()
    assert page.inner_text("#targetName") == "en-CA.json"
    assert page.locator(".draft-indicator").is_hidden()
    click(page, "#showProject")
    page.locator(".locale-row").filter(has_text="en-GB.json").click()
    assert page.input_value("#translation").endswith("{time}")
    click(page, "#save")
    click(page, "#showProject")
    assert page.inner_text("#projectMetrics .metric.error strong") == "3"
    assert page.inner_text("#totalShared") == "5"
    assert page.locator(".edit-flag").inner_text() == "Edited"
    with page.expect_download() as downloaded:
        click(page, "#exportSummary")
    summary = directory / "summary.md"
    downloaded.value.save_as(summary)
    markdown = summary.read_text(encoding="utf-8")
    assert "3 errors" in markdown and "en-CA.json" in markdown and "Drafts are excluded" in markdown
    assert "Your shift," not in markdown
    click(page, "#showEditor")
    assert download(page, "patch", directory).name == "en-GB.ltpatch.json"
    click(page, "#showProject")
    assert page.locator(".edit-flag").inner_text() == "Exported"
    print("PASS  release overview, search, shared findings, independent drafts and Markdown export")


def test_batch(page, directory):
    def upload(field, entries):
        page.set_input_files("#" + field + "File", [
            {"name": file + ".json", "mimeType": "application/json", "buffer": json.dumps(text).encode()}
            for file, text in entries
        ])

    page.goto(DEMO)
    click(page, "#openProject")
    page.check("#usePrevious")
    catalog(page, "source", {"time": "4pm", "place": "Room {number}"})
    catalog(page, "previousSource", {"time": "5pm", "place": "Room {number}"})
    upload("target", [("en-CA", {"time": "5 pm"}), ("en-US", {"time": "4 pm", "place": "Room"})])
    upload("previousTarget", [("en-US", {"time": "5 pm", "place": "Room {number}"})])
    click(page, "#compare")
    assert "same set" in page.inner_text("#openError")
    upload("previousTarget", [("en-US", {"time": "5 pm", "place": "Room {number}"}), ("en-CA", {"time": "5 pm"})])
    page.fill("#locale", "auto")
    click(page, "#compare")
    page.locator("#openDialog").wait_for(state="hidden")
    assert page.locator(".locale-row").count() == 2
    assert page.inner_text("#projectMetrics .metric.review strong") == "1"
    assert page.inner_text("#projectMetrics .metric.error strong") == "1"
    assert page.inner_text("#projectMetrics .metric.gap strong") == "1"
    page.check("#freshOnly")
    assert page.inner_text("#projectMetrics .metric.gap strong") == "0"
    page.locator(".locale-row").filter(has_text="en-CA").click()
    assert page.inner_text("#pendingCount") == "2"
    assert page.locator(".entry").count() == 1
    assert "5pm" in page.inner_text(".before")
    files = ROOT / "examples"
    out = directory / "release.html"
    result = cli("check", files / "current/en.json", files / "current", "--before-source",
                 files / "before/en.json", "--before-target", files / "before", "--new-only",
                 "--format", "html", "-o", out)
    assert result.returncode == 1, result.stderr
    page.goto(out.as_uri())
    assert page.is_checked("#freshOnly") and page.is_hidden("#projectDemo")
    assert "2 existing" in page.inner_text("#tableNote")
    assert page.locator(".locale-row").count() == 5
    print("PASS  multiple current and previous files, name-based pairing, CLI batch HTML and new-only filter")


def main():
    errors, requests = [], []
    with tempfile.TemporaryDirectory(prefix="localetrail-browser-") as temp, sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(locale="fr-FR", offline=True, accept_downloads=True)
        page.set_default_timeout(5000)
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("request", lambda r: requests.append(r.url) if r.url.startswith(("http:", "https:")) else None)
        test_overview(page, Path(temp))
        test_batch(page, Path(temp))
        test_review(page, Path(temp))
        test_upload(page, Path(temp))
        test_exported_html(page, Path(temp))
        test_layout(page)
        browser.close()
    assert not errors, errors
    assert not requests, requests
    print("PASS  no page errors or HTTP requests")


if __name__ == "__main__":
    main()
