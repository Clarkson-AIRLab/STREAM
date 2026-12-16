"""The last setup comes back after a reload. Run after `python3 build.py`."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent)); import ui
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "tests" / "data"
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
def node(pg, label): return pg.locator(f'#dg-svg [data-node][aria-label^="{label},"]').first
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={"width": 1400, "height": 1200}); pg = await ctx.new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        url = "file://" + str(ROOT / "index.html")
        await pg.goto(url); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        check("first visit: default SMPS template", "SMPS, long DMA" in await pg.evaluate("document.getElementById('dg-src').textContent"))
        # build source -> APS, edit, attach a curve, set seed, run
        await ui.menu_click(pg, "#dg-new"); await ui.menu_click(pg, "#dg-new"); await pg.wait_for_timeout(300)
        await pg.select_option("#dg-add", "inst"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(200)
        await pg.select_option("#dgi-type", "aps"); await pg.wait_for_timeout(200)
        await pg.click("#dg-tube"); await node(pg, "Aerosol source").click(); await node(pg, "APS").click(); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('#dg-svg .edgehit').dispatchEvent(new MouseEvent('click', {bubbles: true}))"); await pg.wait_for_timeout(200)
        await pg.fill("#dge-length_m", "2.5"); await pg.select_option("#dge-material", "ss"); await pg.wait_for_timeout(200)
        await node(pg, "APS").click(); await pg.wait_for_timeout(200)
        await ui.look(pg)
        await pg.select_option("#dg-mkind", "curve"); await pg.set_input_files("#dg-mfile", str(DATA / "aps_eff_psl.csv")); await pg.wait_for_timeout(500)
        await ui.close_look(pg)
        await pg.fill("#seed", "7"); await pg.dispatch_event("#seed", "change")
        await pg.click("#run"); await pg.wait_for_function(done, timeout=60000); await pg.wait_for_timeout(800)
        # reload
        await pg.reload(); await pg.wait_for_function(done, timeout=60000); await pg.wait_for_timeout(500)
        n = await pg.locator("#dg-svg [data-node]").count()
        check("diagram restored: source and APS", n == 2 and await node(pg, "APS").count() == 1, str(n))
        check("restored message shown", "Restored your last setup" in await pg.inner_text("#dg-applymsg"))
        check("seed restored", await pg.input_value("#seed") == "7")
        check("results use the restored setup (APS, no SMPS)", "APS, inversion" in await pg.inner_text("#lg1") and not await pg.is_visible("#c2card"))
        await pg.evaluate("document.querySelector('#dg-svg .edgehit').dispatchEvent(new MouseEvent('click', {bubbles: true}))"); await pg.wait_for_timeout(200)
        check("tube length and material restored", await pg.input_value("#dge-length_m") == "2.5" and await pg.input_value("#dge-material") == "ss")
        await node(pg, "APS").click(); await pg.wait_for_timeout(300)
        check("measured curve restored", "aps_eff_psl" in await pg.inner_text("#dg-mlist"))
        # a template choice is restored too
        await ui.template(pg, "neutapps"); await pg.wait_for_timeout(500); await pg.wait_for_function(done, timeout=60000)
        await pg.reload(); await pg.wait_for_function(done, timeout=60000)
        check("template restored after reload", await pg.input_value("#dg-tpl") == "neutapps")
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
