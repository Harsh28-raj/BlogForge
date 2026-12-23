"""Exports. Images come from the database; nothing is ever fetched from the network."""

from __future__ import annotations

import base64
import html
import io
import re
import zipfile
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Protocol
from urllib.parse import quote

import nh3
from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from docx.text.paragraph import Paragraph
from lxml import html as lxml_html
from markdown_it import MarkdownIt

from app.core.text import headings, slugify

IMAGE_PATH = re.compile(r"/api/v1/images/([0-9a-fA-F-]{36})")
EXTENSIONS = {"image/png": "png", "image/jpeg": "jpg"}
TAGS = {
    "h1", "h2", "h3", "h4", "h5", "h6", "p", "br", "hr", "strong", "b", "em", "i", "del", "code", "pre",
    "blockquote", "s", "ul", "ol", "li", "a", "img", "table", "thead", "tbody", "tr", "th", "td", "sup", "sub",
}  # fmt: skip


# CommonMark plus the GitHub extras the web app shows. Raw HTML passes through and is sanitised below.
_MARKDOWN = MarkdownIt("commonmark", {"html": True}).enable(["table", "strikethrough"])


class ImageData(Protocol):
    mime: str
    data: bytes


Images = Mapping[str, ImageData]


@dataclass(frozen=True, slots=True)
class ExportFile:
    content: bytes
    media_type: str
    extension: str


def content_disposition(title: str, extension: str) -> str:
    """An attachment header with an ASCII name for old clients and the real title for the rest."""
    fallback = f"{slugify(title)}.{extension}"
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f\x7f]+', " ", title)
    name = " ".join(name.split()).strip(". ")[:120] or slugify(title)
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{quote(f'{name}.{extension}', safe='')}"


def referenced_images(text: str) -> list[str]:
    return list(dict.fromkeys(match.lower() for match in IMAGE_PATH.findall(text)))


def with_title(title: str, text: str) -> str:
    return text if any(level == 1 for _, level, _ in headings(text)) else f"# {title}\n\n{text}"


def to_markdown(title: str, text: str, base_url: str) -> ExportFile:
    body = IMAGE_PATH.sub(lambda match: f"{base_url}{match[0]}", with_title(title, text))
    return ExportFile(body.encode(), "text/markdown; charset=utf-8", "md")


def safe_fragment(text: str, image_src: Callable[[str], str | None]) -> str:
    """Render Markdown to sanitised HTML.

    `image_src` maps a stored image id to its final address. It is applied after sanitising so that
    data: URLs never have to be allowed in user content.
    """
    # Task lists are not part of the parser; show the boxes as characters.
    text = re.sub(r"^([ \t]*[-*+] )\[ \] ", "\\1\u2610 ", text, flags=re.M)
    text = re.sub(r"^([ \t]*[-*+] )\[[xX]\] ", "\\1\u2611 ", text, flags=re.M)
    rendered = _MARKDOWN.render(text)

    def allow(tag: str, attribute: str, value: str) -> str | None:
        if attribute == "href":
            return value if re.match(r"(?:https?://|#)", value, re.I) else None
        if attribute == "src":
            return value if IMAGE_PATH.fullmatch(value) or re.match(r"https?://", value, re.I) else None
        return value

    clean = nh3.clean(
        rendered,
        tags=TAGS,
        attributes={"a": {"href", "title"}, "img": {"src", "alt", "title"}, "th": {"align"}, "td": {"align"}},
        attribute_filter=allow,
        url_schemes={"http", "https"},
        link_rel="noopener noreferrer",
    )

    def replace(match: re.Match[str]) -> str:
        source = image_src(match[1].lower())
        return f'src="{html.escape(source, quote=True)}"' if source else 'src=""'

    clean = re.sub(rf'src="{IMAGE_PATH.pattern}"', replace, clean)
    return re.sub(r'<img\b(?=[^>]*\bsrc="")[^>]*>|<img(?![^>]*\bsrc=)[^>]*>', "", clean)


PAGE = """<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https: http: file: 'self'; style-src 'unsafe-inline'">
<title>{title}</title>
<meta name="description" content="{description}">
<style>
:root {{ color-scheme: light dark; --ink: #13191d; --sheet: #fafbfb; --lead: #4b585f; --rule: #c9d0d4; --link: #1f6b5c; }}
@media (prefers-color-scheme: dark) {{
  :root {{ --ink: #e9edef; --sheet: #101417; --lead: #9fadb5; --rule: #2d363c; --link: #6cc3af; }}
}}
body {{ margin: 0; background: var(--sheet); color: var(--ink); font: 1.0625rem/1.65 system-ui, sans-serif; }}
main {{ max-width: 68ch; margin: 0 auto; padding: 3rem 1.25rem 5rem; }}
h1, h2, h3 {{ font-family: Georgia, serif; line-height: 1.2; text-wrap: balance; }}
h1 {{ font-size: 2.25rem; }} h2 {{ margin-top: 2.5em; }}
a {{ color: var(--link); }}
img {{ max-width: 100%; height: auto; border: 1px solid var(--rule); }}
pre {{ overflow-x: auto; padding: 1rem; border: 1px solid var(--rule); border-radius: 4px; }}
code {{ font: .9em ui-monospace, Consolas, monospace; }}
blockquote {{ margin: 1.5rem 0; padding-left: 1rem; border-left: 3px solid var(--rule); color: var(--lead); }}
table {{ display: block; overflow-x: auto; border-collapse: collapse; }}
th, td {{ padding: .5rem .75rem; border: 1px solid var(--rule); text-align: left; vertical-align: top; }}
</style>
</head>
<body>
<main>
{body}
</main>
</body>
</html>
"""


def html_page(
    title: str, text: str, description: str, language: str, image_src: Callable[[str], str | None]
) -> str:
    return PAGE.format(
        lang="en" if language.lower() == "english" else "und",
        title=html.escape(title),
        description=html.escape(description, quote=True),
        body=safe_fragment(with_title(title, text), image_src),
    )


def to_html(title: str, text: str, description: str, language: str, images: Images) -> ExportFile:
    def embed(image_id: str) -> str | None:
        image = images.get(image_id)
        return f"data:{image.mime};base64,{base64.b64encode(image.data).decode()}" if image else None

    page = html_page(title, text, description, language, embed)
    return ExportFile(page.encode(), "text/html; charset=utf-8", "html")


def to_zip(title: str, text: str, description: str, language: str, images: Images) -> ExportFile:
    paths = {
        image_id: f"images/{number}.{EXTENSIONS.get(image.mime, 'bin')}"
        for number, (image_id, image) in enumerate(images.items(), start=1)
    }
    body = IMAGE_PATH.sub(lambda match: paths.get(match[1].lower(), match[0]), with_title(title, text))
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("article.md", body)
        archive.writestr("article.html", html_page(title, text, description, language, paths.get))
        for image_id, path in paths.items():
            archive.writestr(path, images[image_id].data, zipfile.ZIP_STORED)
    return ExportFile(buffer.getvalue(), "application/zip", "zip")


def to_docx(title: str, text: str, description: str, images: Images) -> ExportFile:
    # A stored image keeps its path as src, which the writer resolves to bytes.
    fragment = safe_fragment(
        with_title(title, text), lambda image_id: f"/api/v1/images/{image_id}" if image_id in images else None
    )
    writer = _DocxWriter(images)
    writer.blocks(lxml_html.fromstring(f"<div>{fragment}</div>"))
    properties = writer.document.core_properties
    properties.title, properties.comments, properties.author = title[:255], description[:255], "BlogForge"
    buffer = io.BytesIO()
    writer.document.save(buffer)
    media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return ExportFile(buffer.getvalue(), media_type, "docx")


class _DocxWriter:
    """Walks sanitised HTML and builds a Word document."""

    def __init__(self, images: Images) -> None:
        self.document = Document()
        self.images = images
        code = self.document.styles.add_style("Code Block", WD_STYLE_TYPE.PARAGRAPH)
        code.font.name, code.font.size = "Consolas", Pt(9)
        code.paragraph_format.left_indent = Inches(0.25)

    def blocks(self, parent) -> None:
        """Write every child, and text left between them where sanitising removed a wrapper tag."""
        self.loose_text(parent.text)
        for node in parent:
            self.block(node)
            self.loose_text(node.tail)

    def loose_text(self, value: str | None) -> None:
        if value and value.strip():
            self.text(self.document.add_paragraph(), value.strip(), {})

    def block(self, node, depth: int = 0) -> None:
        tag = node.tag
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.inline(self.document.add_heading(level=int(tag[1])), node)
        elif tag == "p":
            self.inline(self.document.add_paragraph(), node)
        elif tag == "pre":
            paragraph = self.document.add_paragraph(style="Code Block")
            paragraph.add_run(node.text_content().rstrip("\n"))
        elif tag in ("ul", "ol"):
            self.list(node, depth)
        elif tag == "blockquote":
            for child in node:
                if child.tag == "p":
                    self.inline(self.document.add_paragraph(style="Intense Quote"), child)
                else:
                    self.block(child, depth)
        elif tag == "table":
            self.table(node)
        elif tag == "hr":
            self.document.add_paragraph("\u2042").alignment = 1
        elif (node.text_content() or "").strip() or node.find(".//img") is not None:
            wrapper = self.document.add_paragraph()
            self.inline(wrapper, node)

    def list(self, node, depth: int) -> None:
        style = "List Bullet" if node.tag == "ul" else "List Number"
        level = min(depth, 2)
        name = style if level == 0 else f"{style} {level + 1}"
        for number, item in enumerate(node.findall("li"), start=1):
            if node.tag == "ol":
                # Word continues one counter across every list using a style, so number explicitly.
                paragraph = self.document.add_paragraph()
                paragraph.paragraph_format.left_indent = Inches(0.25 * (level + 1) + 0.1)
                paragraph.paragraph_format.first_line_indent = Inches(-0.25)
                paragraph.add_run(f"{number}. ")
            else:
                paragraph = self.document.add_paragraph(style=name)
            self.inline(paragraph, item, skip=("ul", "ol", "pre", "table", "blockquote"))
            for child in item:
                if child.tag in ("ul", "ol", "pre", "table", "blockquote"):
                    self.block(child, depth + 1)

    def table(self, node) -> None:
        rows = node.findall(".//tr")
        columns = max((len(row) for row in rows), default=0)
        if not columns:
            return
        table = self.document.add_table(rows=len(rows), cols=columns)
        table.style = "Table Grid"
        for row, target in zip(rows, table.rows, strict=True):
            for cell, target_cell in zip(row, target.cells, strict=False):
                self.inline(target_cell.paragraphs[0], cell, bold=cell.tag == "th")
        self.document.add_paragraph()

    def inline(self, paragraph: Paragraph, node, skip: tuple[str, ...] = (), **style: bool) -> None:
        self.text(paragraph, node.text, style)
        for child in node:
            tag = child.tag
            if tag in skip:
                pass
            elif tag == "br":
                paragraph.add_run().add_break()
            elif tag == "img":
                self.image(paragraph, child)
            elif tag == "a" and child.get("href", "").startswith(("http://", "https://")):
                self.link(paragraph, child)
            else:
                key = {"strong": "bold", "b": "bold", "em": "italic", "i": "italic", "del": "strike", "s": "strike",
                       "code": "code"}.get(tag)  # fmt: skip
                self.inline(paragraph, child, skip, **({**style, key: True} if key else style))
            self.text(paragraph, child.tail, style)

    @staticmethod
    def text(paragraph: Paragraph, value: str | None, style: dict[str, bool]) -> None:
        if not value:
            return
        run = paragraph.add_run(re.sub(r"\s+", " ", value))
        run.bold, run.italic = style.get("bold"), style.get("italic")
        run.font.strike = style.get("strike")
        if style.get("code"):
            run.font.name = "Consolas"

    def image(self, paragraph: Paragraph, node) -> None:
        match = IMAGE_PATH.fullmatch(node.get("src", ""))
        image = self.images.get(match[1].lower()) if match else None
        if image is None:  # an outside image: keep its description rather than fetch it
            self.text(paragraph, f"[Image: {node.get('alt') or 'no description'}]", {"italic": True})
            return
        run = paragraph.add_run()
        shape = run.add_picture(io.BytesIO(image.data), width=Inches(6))
        shape._inline.docPr.set("descr", node.get("alt", ""))
        run.add_break()

    @staticmethod
    def link(paragraph: Paragraph, node) -> None:
        relationship = paragraph.part.relate_to(
            node.get("href"),
            "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
            is_external=True,
        )
        run = paragraph.add_run(re.sub(r"\s+", " ", node.text_content()))
        run.font.underline = True
        run.font.color.rgb = RGBColor(0x1F, 0x6B, 0x5C)
        hyperlink = OxmlElement("w:hyperlink")
        hyperlink.set(qn("r:id"), relationship)
        run._r.addprevious(hyperlink)
        hyperlink.append(run._r)
