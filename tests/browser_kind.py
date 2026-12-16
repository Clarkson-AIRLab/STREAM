"""Changing a block's kind (e.g. aerosol source to instrument). Run after `python3 build.py`."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent)); import ui
ROOT = Path(__file__).resolve().parent.parent
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
def node(pg, label): return pg.locator(f'#dg-svg [data-node][aria-label^="{label},"]').first
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1400, "height": 1200})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        await ui.menu_click(pg, "#dg-new"); await ui.menu_click(pg, "#dg-new"); await pg.wait_for_timeout(300)
        # two sources by mistake: add another source, connect, then turn it into an instrument
        await pg.select_option("#dg-add", "source"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(300)
        check("Kind choice shown for a source", await pg.is_visible("#dgi-kind") and await pg.input_value("#dgi-kind") == "source")
        kinds = await pg.eval_on_selector_all("#dgi-kind option", "os => os.map(o => o.value)")
        check("Kind lists the general kinds, not tubing", "inst" in kinds and "cls" in kinds and "tube" not in kinds, str(kinds))
        await pg.select_option("#dgi-kind", "inst"); await pg.wait_for_timeout(300)
        check("source became an instrument (CPC first)", await node(pg, "CPC").count() == 1 and await pg.input_value("#dgi-type") == "cpc")
        check("note says what happened", "is now a CPC" in await pg.inner_text("#dg-applymsg"), await pg.inner_text("#dg-applymsg"))
        await pg.select_option("#dgi-type", "aps"); await pg.wait_for_timeout(300)
        check("then its Type can be picked within the kind", await node(pg, "APS").count() == 1)
        await pg.click("#dg-tube"); await node(pg, "Aerosol source").click(); await node(pg, "APS").click(); await pg.wait_for_timeout(300)
        check("connected and runnable", not await pg.is_disabled("#dg-apply"), await pg.inner_text("#dg-path"))
        # instrument back to a source: its incoming tube now points the wrong way
        await node(pg, "APS").click(); await pg.wait_for_timeout(200)
        await pg.select_option("#dgi-kind", "source"); await pg.wait_for_timeout(300)
        check("instrument turned into a source flags the tube", "point the wrong way" in await pg.inner_text("#dg-applymsg"))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
