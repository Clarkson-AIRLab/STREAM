"""Tubes drawn backwards are turned round or flagged with a one-click fix. Run after `python3 build.py`."""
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
        await pg.select_option("#dg-add", "inst"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(200)
        await pg.select_option("#dgi-type", "aps"); await pg.wait_for_timeout(200)
        # draw from the APS to the source, as in the screenshot
        await pg.click("#dg-tube"); await node(pg, "APS").click(); await node(pg, "Aerosol source").click(); await pg.wait_for_timeout(300)
        check("drawn backwards: turned round", "goes from Aerosol source to APS" in await pg.inner_text("#dg-applymsg"), await pg.inner_text("#dg-applymsg"))
        check("Apply enabled", not await pg.is_disabled("#dg-apply"))
        # an old diagram with the tube stored backwards: flagged with a fix button
        await pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('stream.lastSetup.v1')); const e = s.graph.edges[0]; [e.from, e.to] = [e.to, e.from]; localStorage.setItem('stream.lastSetup.v1', JSON.stringify(s)); }""")
        await pg.wait_for_timeout(600)
        await pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('stream.lastSetup.v1')); const e = s.graph.edges[0]; if (s.graph.nodes.find(n => n.id === e.to).type !== 'source') { [e.from, e.to] = [e.to, e.from]; } localStorage.setItem('stream.lastSetup.v1', JSON.stringify(s)); }""")
        await pg.reload(); await pg.wait_for_timeout(1500)
        path = await pg.inner_text("#dg-path")
        check("backward tube explained", "from APS to Aerosol source points the wrong way" in path, path)
        check("Apply disabled while backwards", await pg.is_disabled("#dg-apply"))
        await pg.click("[data-flip]"); await pg.wait_for_timeout(300)
        check("Reverse this tube fixes it", not await pg.is_disabled("#dg-apply") and "APS path" in await pg.inner_text("#dg-path"), await pg.inner_text("#dg-path"))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
