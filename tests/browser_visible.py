"""Hidden things are really not shown; flow mismatches block running. Run after `python3 build.py`."""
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
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()")
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        check("Setup values not visible", not await pg.is_visible("#values"))
        check("Setup values heading not visible", not await pg.is_visible("#h-setup"))
        await pg.click('#rtabs [data-rtab="raw"]'); await pg.wait_for_timeout(100)
        check("CPC counts chart visible with the SMPS template", await pg.is_visible("#c2card"))
        # source -> APS: no SMPS, so the raw CPC chart disappears
        await ui.menu_click(pg, "#dg-new"); await ui.menu_click(pg, "#dg-new"); await pg.wait_for_timeout(300)
        await pg.select_option("#dg-add", "inst"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(200)
        await pg.select_option("#dgi-type", "aps"); await pg.wait_for_timeout(200)
        await pg.click("#dg-tube"); await node(pg, "Aerosol source").click(); await node(pg, "APS").click(); await pg.wait_for_timeout(300)
        await pg.click("#run"); await pg.wait_for_function(done, timeout=60000); await pg.wait_for_timeout(400)
        check("raw CPC chart not visible without a DMA–CPC", not await pg.is_visible("#c2card") and not await pg.is_visible('#rtabs [data-rtab="raw"]'))
        await pg.click('#rtabs [data-rtab="sum"]')
        lg = await pg.inner_text("#lg1")
        check("legend explains A and B", "APS, inversion A (" in lg and "same models as Truth" in lg, lg)
        # atomizer 3 L/min into APS 5 L/min: blocked
        await node(pg, "Aerosol source").click(); await pg.select_option("#dgi-p-model", "tsi-3076-nacl"); await pg.wait_for_timeout(300)
        check("Apply disabled while flows don't match", await pg.is_disabled("#dg-apply"))
        before = await pg.input_value("#m2N")
        await pg.click("#run"); await pg.wait_for_timeout(500)
        st = await pg.inner_text("#status")
        check("Run refuses and says why", st.startswith("Not run: the flows") and "APS draws 5" in st, st)
        check("nothing applied", await pg.input_value("#m2N") == before)
        await pg.click("#dg-flowignore"); await pg.wait_for_timeout(300)
        check("run anyway enables Apply", not await pg.is_disabled("#dg-apply"))
        await pg.click("#run"); await pg.wait_for_function(done, timeout=60000)
        check("run anyway runs, with the atomizer's single mode", await pg.input_value("#m2N") == "0")
        # a change resets the override
        await node(pg, "APS").click(); await pg.fill("#dgi-p-sample_s", "30"); await pg.wait_for_timeout(300)
        check("editing clears run anyway", await pg.is_disabled("#dg-apply"))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
