#!/usr/bin/env python3
"""Inlines kb.json, engine.js and app.js into a single docs/index.html."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
src = ROOT / "src"
engine = re.sub(r"^export ", "", (src / "engine.js").read_text(), flags=re.M)
kb = (src / "kb.json").read_text().replace("</", "<\\/")
html = (src / "template.html").read_text()
html = html.replace("/*KB*/", kb).replace("/*ENGINE*/", engine).replace("/*APP*/", (src / "app.js").read_text())
out = ROOT / "docs" / "index.html"
out.parent.mkdir(exist_ok=True)
out.write_text(html)
print(out, len(html), "bytes")
