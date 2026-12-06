"""Convertit un fichier Markdown en PDF : Markdown -> HTML (markdown-it-py) -> PDF (Chromium).

usage : python3 md2pdf.py ENTREE.md SORTIE.pdf "Titre du PDF" [chemin-de-chromium]
Les chemins d'images sont relatifs au dossier du fichier Markdown.
"""
import html
import re
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

from markdown_it import MarkdownIt

src, dst, title = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3]
chrome = sys.argv[4] if len(sys.argv) > 4 else "chromium"

md = MarkdownIt("commonmark", {"html": True}).enable("table")
body = md.render(src.read_text(encoding="utf-8"))


def slug(text):
    # identifiants à la manière de GitHub : minuscules, ponctuation retirée, espaces -> tirets
    t = html.unescape(re.sub(r"<[^>]+>", "", text)).strip().lower()
    t = "".join(c for c in t if c.isalnum() or c in " -_" or unicodedata.category(c).startswith("L"))
    return t.replace(" ", "-")


def add_id(m):
    level, inner = m.group(1), m.group(2)
    return f'<h{level} id="{slug(inner)}">{inner}</h{level}>'


body = re.sub(r"<h([1-4])>(.*?)</h\1>", add_id, body)
# saut de page avant chaque grande section (h2) : la page de titre reste seule
body = body.replace("<h2 id=", '<div class="pb"></div><h2 id=')

css = """
@page { size: A4; margin: 18mm 17mm 20mm 17mm;
        @bottom-center { content: counter(page) " / " counter(pages); font: 9pt Helvetica, Arial, sans-serif; color: #666; } }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: 10.5pt/1.5 "DejaVu Sans", Helvetica, Arial, sans-serif; color: #1d2330; }
h1 { font-size: 22pt; color: #233a63; margin: 0 0 14pt; border-bottom: 2px solid #3b5b8c; padding-bottom: 6pt; }
h2 { font-size: 15pt; color: #233a63; margin: 0 0 8pt; border-bottom: 1px solid #c9d3e3; padding-bottom: 3pt; }
h3 { font-size: 12pt; color: #2d4a7a; margin: 14pt 0 5pt; break-after: avoid; }
h4 { font-size: 11pt; margin: 10pt 0 4pt; }
p, li { text-align: justify; }
a { color: #1f5aa6; text-decoration: none; }
code { font: 9pt "DejaVu Sans Mono", Consolas, monospace; background: #f1f3f7; padding: 0 2px; border-radius: 3px; }
pre { background: #f5f6fa; border: 1px solid #dde1e8; border-left: 3px solid #5b5cf6; padding: 7pt 9pt;
      overflow: hidden; white-space: pre-wrap; word-break: break-word; break-inside: avoid; }
pre code { background: none; padding: 0; font-size: 8.3pt; line-height: 1.35; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9.2pt; break-inside: auto; }
th, td { border: 1px solid #ccd3df; padding: 3pt 5pt; vertical-align: top; text-align: left; }
th { background: #e8edf6; }
tr { break-inside: avoid; }
blockquote { margin: 8pt 0; padding: 6pt 10pt; background: #fff6e5; border-left: 3px solid #f0a020; }
img { max-width: 100%; display: block; margin: 6pt auto; break-inside: avoid; }
hr { display: none; }
.pb { break-before: page; }
"""
doc = f"""<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>{html.escape(title)}</title>
<base href="{src.parent.as_uri()}/"><style>{css}</style></head><body>{body}</body></html>"""
with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as f:
    f.write(doc)
    tmp = f.name
subprocess.run([chrome, "--headless", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer",
                "--allow-file-access-from-files", f"--print-to-pdf={dst}", Path(tmp).as_uri()],
               check=True, capture_output=True)
Path(tmp).unlink()
print("écrit :", dst)
