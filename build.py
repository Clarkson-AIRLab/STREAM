"""Assemble index.html from the sources in src/. Run: python3 build.py"""
from pathlib import Path
here = Path(__file__).parent
src = here / "src"
page = (src / "page.src.html").read_text()
engine = (src / "engine.js").read_text()
catalog = (src / "instruments.js").read_text()
community = (Path(__file__).parent / "data" / "community-responses.json").read_text()
catalog = "self.STREAM_COMMUNITY = " + community.strip() + ";\n" + catalog
diagram_js = (src / "diagram.js").read_text()
backend = "self.STREAM_SUPABASE = " + (here / "supabase" / "project.json").read_text().strip() + ";\n" + (src / "backend.js").read_text()
assert "</script" not in backend and "</script" not in engine and "</script" not in diagram_js and "</script" not in catalog
page = (page.replace("/*BACKEND*/", backend)
            .replace("/*CATALOG*/", catalog)
            .replace("/*ENGINE*/", engine)
            .replace("/*DIAGRAM_CSS*/", (src / "diagram.css").read_text())
            .replace("<!--DIAGRAM_HTML-->", (src / "diagram.html").read_text())
            .replace("/*DIAGRAM_JS*/", diagram_js))
(here / "index.html").write_text(page)
# pages for the Claude connector: instructions, and the OAuth consent page Supabase Auth sends people to
import json as _json
cfg = _json.loads((here / "supabase" / "project.json").read_text())
css = (src / "pages" / "shared.css").read_text()
mcp_url = cfg["url"].rstrip("/") + "/functions/v1/stream-mcp"
(here / "claude.html").write_text((src / "pages" / "claude.html").read_text().replace("/*CSS*/", css).replace("/*MCP_URL*/", mcp_url))
(here / "privacy.html").write_text((src / "pages" / "privacy.html").read_text().replace("/*CSS*/", css))
(here / "oauth").mkdir(exist_ok=True)
(here / "oauth" / "consent.html").write_text((src / "pages" / "consent.html").read_text().replace("/*CSS*/", css)
    .replace("/*CONFIG*/", _json.dumps({"url": cfg["url"], "publishable_key": cfg["publishable_key"]})))
# the Claude connector runs the same engine
(here / "supabase" / "functions" / "stream-mcp" / "engine.js").write_text(engine)
print("wrote index.html", len(page), "bytes")
