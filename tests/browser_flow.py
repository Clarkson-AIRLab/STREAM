"""Browser check of setups without a DMA, flow checks between blocks, drawing tubing,
units and tubing material. Run after `python3 build.py`:  python3 tests/browser_flow.py
"""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent)); import ui

ROOT = Path(__file__).resolve().parent.parent
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond)
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))

def node(pg, label):
    return pg.locator(f'#dg-svg [data-node][aria-label^="{label},"]').first

async def add(pg, cat, typ=None):
    await pg.select_option("#dg-add", cat); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(250)
    if typ: await pg.select_option("#dgi-type", typ); await pg.wait_for_timeout(250)

async def tube(pg, a, b):
    await pg.click("#dg-tube"); await node(pg, a).click(); await node(pg, b).click(); await pg.wait_for_timeout(300)

async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch()
        pg = await br.new_page(viewport={"width": 1400, "height": 1200})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_" not in m.text else None)
        await pg.goto("file://" + str(ROOT / "index.html"))
        await pg.evaluate("localStorage.clear()")
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)

        # built-in templates: no false flow warnings
        for key in ["smps", "nano", "neutapps", "smps-optical", "wps"]:
            if not await pg.locator(f'#dg-tpl option[value="{key}"]').count(): continue
            await ui.template(pg, key); await pg.wait_for_timeout(400)
            w = await pg.locator("#dg-path .warn.flow").count()
            check(f"template {key}: no flow warnings", w == 0, await pg.inner_text("#dg-path"))

        # new setup: source -> APS, drawn with Draw tubing
        await ui.menu_click(pg, "#dg-new"); await ui.menu_click(pg, "#dg-new"); await pg.wait_for_timeout(300)
        await add(pg, "inst", "aps")
        await tube(pg, "Aerosol source", "APS")
        check("draw tubing connects two blocks", await pg.locator("#dg-svg .edge").count() == 1)
        check("no DMA needed", "Connect the aerosol source to an instrument" not in await pg.inner_text("#dg-path") and not await pg.is_disabled("#dg-apply"), await pg.inner_text("#dg-path"))
        await pg.click("#run"); await pg.wait_for_timeout(300); await pg.wait_for_function(done, timeout=60000)
        check("Results hide the SMPS counts chart", await pg.evaluate("document.getElementById('c2card').hidden"))
        lg = await pg.inner_text("#lg1")
        check("Results show the APS without SMPS inversions", "APS" in lg and "SMPS, inversion" not in lg, lg)

        # atomizer gives 3 L/min, APS draws 5: starved
        await node(pg, "Aerosol source").click()
        await pg.select_option("#dgi-p-model", "tsi-3076-nacl"); await pg.wait_for_timeout(300)
        path = await pg.inner_text("#dg-path")
        check("APS starved: 3 L/min arrives, 5 drawn", "APS draws 5 L/min but only 3 L/min arrives" in path, path)
        check("starved tube drawn as a warning", await pg.locator("#dg-svg .edge.flowwarn").count() == 1)

        # swap the APS for a CPC with 1 L/min inlet: excess
        await node(pg, "APS").click(); await pg.select_option("#dgi-type", "cpc"); await pg.wait_for_timeout(200)
        await pg.select_option("#dgi-p-model", "tsi-3750"); await pg.wait_for_timeout(300)
        path = await pg.inner_text("#dg-path")
        check("excess flow at the CPC asks for a splitter with exhaust", "3 L/min arrives at" in path and "splitter with an exhaust" in path, path)
        # user-set inlet flow overrides the default
        await pg.fill("#dgi-flow-in", "3"); await pg.wait_for_timeout(300)
        check("inlet flow override clears the warning", await pg.locator("#dg-path .warn.flow").count() == 0)
        await pg.fill("#dgi-flow-in", ""); await pg.wait_for_timeout(300)

        # insert a splitter with exhaust between them
        await pg.evaluate("document.querySelector('#dg-svg .edgehit').dispatchEvent(new MouseEvent('click', {bubbles: true}))"); await pg.wait_for_timeout(200)
        await pg.click("#dge-del"); await pg.wait_for_timeout(200)
        await add(pg, "acc")     # splitter
        await tube(pg, "3076 Constant Output Atomizer", "Flow splitter")
        await tube(pg, "Flow splitter", "CPC 3750")
        path = await pg.inner_text("#dg-path")
        check("splitter exhausts the extra 2 L/min, no warning", "2 L/min leaves through the exhaust line" in path and await pg.locator("#dg-path .warn.flow").count() == 0, path)
        await node(pg, "Flow splitter").click()
        await pg.select_option("#dgi-p-exhaust", "no"); await pg.wait_for_timeout(300)
        check("without an exhaust the excess comes back", await pg.locator("#dg-path .warn.flow", has_text="Flow:").count() == 1)
        await pg.select_option("#dgi-p-exhaust", "yes"); await pg.wait_for_timeout(200)

        # units and material on a tube
        await pg.evaluate("document.querySelector('#dg-svg .edgehit').dispatchEvent(new MouseEvent('click', {bubbles: true}))"); await pg.wait_for_timeout(200)
        await pg.fill("#dge-length_m", "1.5"); await pg.wait_for_timeout(200)
        await ui.units(pg, "#dg-u-len", "cm"); await pg.wait_for_timeout(300)
        check("length shown in cm after switching units", await pg.input_value("#dge-length_m") == "150")
        check("tube label uses cm", "150 cm" in await pg.evaluate("document.getElementById('dg-svg').textContent"))
        await pg.fill("#dge-length_m", "200"); await pg.wait_for_timeout(200)
        await ui.units(pg, "#dg-u-len", "m"); await pg.wait_for_timeout(300)
        check("typed cm stored as metres", await pg.input_value("#dge-length_m") == "2")
        await ui.units(pg, "#dg-u-flow", "cm³/s"); await pg.wait_for_timeout(300)
        check("flow shown in cm³/s", "33.333 cm³/s leaves through the exhaust" in await pg.inner_text("#dg-path"), await pg.inner_text("#dg-path"))
        await ui.units(pg, "#dg-u-flow", "L/min")
        await pg.select_option("#dge-material", "tygon"); await pg.wait_for_timeout(300)
        check("non-conductive tubing note", "static charge" in await pg.inner_text("#dge-matnote"))
        check("non-conductive tube drawn dashed", await pg.locator("#dg-svg .edge.nonconductive").count() == 1)

        check("no page errors", not errs, "; ".join(errs[:3]))
        await br.close()

asyncio.run(main())
sys.exit(0 if ok else 1)
