from __future__ import annotations

import io
import re
import threading
import time
import zipfile
from urllib.parse import unquote

import pytest
from docx import Document

from app.core.text import (
    count_words,
    excerpt,
    headings,
    plain_text,
    slugify,
)
from app.services import export
from app.services.refine import find_section, restore
from app.services.seo import SeoMetadata, analyse, fallback_metadata, metadata_from_proposal


def download(api, blog, file_format):
    response = api.request("GET", f"/blogs/{blog['id']}/export?format={file_format}")
    assert response.status_code == 200, response.text
    assert response.headers["content-disposition"].startswith("attachment;")
    return response


def test_exports(api):
    blog = api.generate()
    images = {image["id"] for image in blog["images"]}

    text = download(api, blog, "md").text
    for image_id in images:
        assert f"](http://testserver/api/v1/images/{image_id})" in text

    page = download(api, blog, "html").text
    assert page.count("data:image/png;base64,") == 2
    assert "/api/v1/images/" not in page
    assert "<table>" in page and "<code" in page and page.count("<h1>") == 1
    assert "[ ]" not in page

    word = Document(io.BytesIO(download(api, blog, "docx").content))
    assert len(word.inline_shapes) == 2
    assert word.inline_shapes[0]._inline.docPr.get("descr")
    assert len(word.tables) == 1 and word.tables[0].cell(1, 0).text == "Start by hand"
    assert word.paragraphs[0].text == blog["title"]
    assert "hyperlink" in word.element.xml
    code = next(p.text for p in word.paragraphs if p.style.name == "Code Block")
    assert "\n    name: str\n" in code

    archive = zipfile.ZipFile(io.BytesIO(download(api, blog, "zip").content))
    names = archive.namelist()
    assert sorted(names) == ["article.html", "article.md", "images/1.png", "images/2.png"]
    article = archive.read("article.md").decode()
    assert set(re.findall(r"!\[[^\]]*\]\(([^)]+)\)", article)) == {"images/1.png", "images/2.png"}
    assert 'src="images/1.png"' in archive.read("article.html").decode()
    assert archive.testzip() is None

    assert api.request("GET", f"/blogs/{blog['id']}/export?format=pdf").status_code == 422


def test_public_base_url(make_api):
    api = make_api(public_base_url="https://api.example")
    assert "](https://api.example/api/v1/images/" in download(api, api.generate(), "md").text


def test_unicode_titles_in_file_names(api):
    blog = api.generate()
    title = 'Caf\u00e9: \u0939\u093f\u0928\u094d\u0926\u0940 "guide" / part 1'
    api.request("PATCH", f"/blogs/{blog['id']}", json={"title": title})
    header = download(api, blog, "docx").headers["content-disposition"]
    assert 'filename="cafe-guide-part-1.docx"' in header
    name = unquote(header.split("filename*=UTF-8''")[1])
    assert name == "Caf\u00e9 \u0939\u093f\u0928\u094d\u0926\u0940 guide part 1.docx"


def test_hostile_markdown_is_made_safe(api):
    blog = api.generate()
    hostile = (
        "# <script>alert(1)</script>Title\n\n<img src=x onerror=alert(1)>\n\n"
        "[a](javascript:alert(1)) [b](data:text/html,x) [c](//evil.example) [ok](https://ok.example)\n\n"
        '<iframe src="https://evil.example"></iframe><a href="JaVaScRiPt:alert(1)" onclick="x()">z</a>\n\n'
        "![p](data:image/svg+xml;base64,AAAA) <style>body{display:none}</style>\n\n"
        "![out](https://img.example/a.png)\n"
    )
    api.request("PATCH", f"/blogs/{blog['id']}", json={"markdown": hostile, "title": '"><script>x</script>'})
    page = download(api, blog, "html").text
    body = page.split("<body>")[1]
    for bad in (
        "<script",
        "onerror",
        "onclick",
        '="javascript:',
        "<iframe",
        "<style",
        'evil.example"',
        '="data:',
    ):
        assert bad.lower() not in body.lower(), bad
    assert "<script" not in page
    assert 'href="https://ok.example"' in body and 'src="https://img.example/a.png"' in body
    text = "\n".join(p.text for p in Document(io.BytesIO(download(api, blog, "docx").content)).paragraphs)
    assert "[Image: out]" in text


def test_another_blogs_image_is_not_exported(api):
    first, second = api.generate(), api.generate()
    text = f"# T\n\n![x]({first['images'][0]['url']})\n"
    api.request("PATCH", f"/blogs/{second['id']}", json={"markdown": text})
    assert "data:image" not in download(api, second, "html").text


def test_docx_handles_nested_lists_and_missing_title():
    source = "Intro **b** *i* ~~s~~ `c`\n\n"
    source += "- one\n    - two\n        - three\n            - four\n\n1. x\n2. y\n\n---\n"
    result = export.to_docx("Name", source, "", {})
    texts = [p.text for p in Document(io.BytesIO(result.content)).paragraphs]
    assert texts[0] == "Name"
    assert [t.strip() for t in texts if t.strip() in {"one", "two", "three", "four"}] == [
        "one", "two", "three", "four",
    ]  # fmt: skip
    assert "1. x" in texts and "2. y" in texts


ARTICLE = """# Vector databases explained

Vector databases store embeddings. They find near matches fast.

## How search works

It compares numbers. ![diagram](/api/v1/images/x)

```python
# not a heading
## nor this
```

### Detail

Read [one](https://a.example) and [two](https://b.example).

## Limits ##

Recall is not perfect.
"""


def test_headings_ignore_code():
    assert [(level, text) for _, level, text in headings(ARTICLE)] == [
        (1, "Vector databases explained"), (2, "How search works"), (3, "Detail"), (2, "Limits"),
    ]  # fmt: skip


def test_find_section_extent():
    section = find_section(ARTICLE, "## how SEARCH works")
    assert section.markdown.startswith("## How search works") and "[two]" in section.markdown
    assert "Limits" not in section.markdown
    assert find_section(ARTICLE, "Detail") is None, "only level 2 headings are sections"
    assert find_section(ARTICLE, "Vector databases explained") is None
    assert find_section(ARTICLE, "not a heading") is None


def test_restore_keeps_heading_images_and_drops_new_links():
    section = find_section(ARTICLE, "How search works")
    text = restore("## Changed\n\nNew [one](https://a.example) [x](https://new.example)", section, [])
    assert text.startswith("## How search works\n\nNew [one](https://a.example) x")
    assert text.count("![diagram](/api/v1/images/x)") == 1
    kept = restore("## H\n\n![diagram](/api/v1/images/x)\n\nText", section, [])
    assert kept == "## How search works\n\n![diagram](/api/v1/images/x)\n\nText"


DUPLICATES = """# T

## Use `pip`

One.

```md
## Setup
```

## Setup

Two.

### Setup

## Setup

Three.

## **Bold** [link](https://a.example) \\*star\\* snake_case
"""


def test_sections_are_found_by_index_and_by_visible_text():
    assert "Two." in find_section(DUPLICATES, "Setup", 1).markdown
    assert "Three." in find_section(DUPLICATES, "Setup", 2).markdown
    assert find_section(DUPLICATES, "Use `pip`", 0).title == "Use `pip`"
    assert find_section(DUPLICATES, "Use pip", 0) is None, "an index needs the raw heading"
    assert find_section(DUPLICATES, "Setup", 0) is None
    assert find_section(DUPLICATES, "Setup", 9) is None
    assert "Two." in find_section(DUPLICATES, "Setup").markdown
    assert find_section(DUPLICATES, "use pip").title == "Use `pip`"
    assert find_section(DUPLICATES, "Bold link *star* snake_case")
    raw_first = "## Use pip\n\nA\n\n## Use `pip`\n\nB"
    assert "B" in find_section(raw_first, "Use `pip`").markdown


def checks(seo) -> dict[str, str]:
    return {check.id: check.status for check in seo.checks}


def test_seo_is_deterministic_and_responds_to_the_text():
    metadata = metadata_from_proposal(
        "Vector databases explained", "Vector databases explained: a practical guide", "d" * 130,
        ["embeddings", "vector databases", "Vector Databases"],
    )  # fmt: skip
    assert metadata.keywords == ["vector databases", "embeddings"]
    seo = analyse("Vector databases explained", ARTICLE, metadata)
    assert seo == analyse("Vector databases explained", ARTICLE, metadata)
    result = checks(seo)
    assert result["headings"] == result["keyword_title"] == result["keyword_intro"] == "pass"
    assert result["links"] == result["image_alt"] == "pass"
    assert result["length"] == "fail"
    no_alt = analyse("x", ARTICLE.replace("![diagram]", "![]"), metadata)
    assert checks(no_alt)["image_alt"] == "fail" and no_alt.score < seo.score


def test_seo_fallback_and_other_languages():
    metadata = fallback_metadata("Vector databases explained", "vector databases", ARTICLE)
    assert metadata.keywords[0] == "vector databases" and metadata.meta_description
    seo = analyse("T", "# T\n\nHola mundo.", SeoMetadata("T", "", "t", ["t"]), language="Spanish")
    assert "readability" not in checks(seo) and "English only" in seo.readability.label
    empty = analyse("", "", SeoMetadata("", "", "", []))
    assert empty.score >= 0


def test_text_helpers():
    assert slugify("\u0939\u093f\u0928\u094d\u0926\u0940") == "article"
    assert count_words("\u0939\u093f\u0928\u094d\u0926\u0940 \u092d\u093e\u0937\u093e") == 2
    assert count_words("\u4f60\u597d\u4e16\u754c") == 2
    assert count_words("one\n\n```\ntwo three\n```\n\n[four](https://x.example)") == 2
    assert excerpt("# T\n\n> notice\n\n## H\n\nThe **first** line.") == "The first line."
    assert plain_text("snake_case and _em_ <!-- gone --> <!-- open") == "snake_case and em  <!-- open"


@pytest.mark.parametrize(
    "unit", ["![", "[", "[a](", "[a](x ", "<!--", "# a ", "`", "*", "_", "\n ", "|", '![a](x "', "  "]
)
def test_text_functions_stay_fast_on_hostile_input(unit):
    text = "# x" + unit * (150_000 // len(unit)) + "x"
    started = time.perf_counter()
    analyse("T", text, SeoMetadata("T", "d", "t", ["t"]))
    excerpt(text)
    assert time.perf_counter() - started < 5


@pytest.mark.parametrize("unit", ["![", "[a](", "<a", "\n", "**a", "- a\n", "  "])
def test_rendering_stays_fast_on_hostile_input(unit):
    started = time.perf_counter()
    export.safe_fragment("x " + unit * (30_000 // len(unit)), lambda _: None)
    assert time.perf_counter() - started < 10


def test_docx_keeps_text_inside_raw_html_blocks():
    result = export.to_docx("T", "# T\n\n<div>Hello <b>big</b> world</div>\n\nend\n", "", {})
    text = " ".join(p.text for p in Document(io.BytesIO(result.content)).paragraphs)
    assert text.split() == ["T", "Hello", "big", "world", "end"]


def test_export_renders_without_a_database_connection(api, monkeypatch):
    blog = api.generate()
    held = []
    original = export.to_html

    def spy(*args):
        held.append(api.app.state.db.engine.pool.checkedout())
        return original(*args)

    monkeypatch.setattr(export, "to_html", spy)
    assert "data:image/png" in download(api, blog, "html").text
    assert held == [0]


def test_waiting_exports_are_bounded(api, monkeypatch):
    blog = api.generate()
    monkeypatch.setattr("app.api.routes.blogs._export_queue", threading.BoundedSemaphore(1))
    from app.api.routes import blogs

    with blogs._export_queue:
        response = api.request("GET", f"/blogs/{blog['id']}/export?format=md")
    assert response.status_code == 429 and response.headers["retry-after"]
    download(api, blog, "md")
