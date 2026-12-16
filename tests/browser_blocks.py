"""Browser check of block kinds, aerosol sources and their catalog. Run after `python3 build.py`."""
import asyncio, json, sys, tempfile
from pathlib import Path
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent)); import ui

ROOT = Path(__file__).resolve().parent.parent
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond)
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={"width": 1400, "height": 1100})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_" not in m.text else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept("My atomizer, KCl")))
        await pg.goto("file://" + str(ROOT / "index.html"))
        await pg.evaluate("localStorage.clear()")
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)

        adds = await pg.eval_on_selector_all("#dg-add option", "os => os.map(o => o.textContent)")
        check("Add lists general kinds of block", adds[0] == "Aerosol source" and any(a.startswith("Aerosol classifier") for a in adds) and "Tubing" in adds and any(a.startswith("Accessory") for a in adds), str(adds))

        # aerosol source: Type is the generator list
        await pg.locator('#dg-svg [data-node][aria-label^="Aerosol source,"]').first.click(); await pg.wait_for_timeout(300)
        check("source has no block-kind Type list", await pg.locator("#dgi-type").count() == 0)
        gens = await pg.eval_on_selector_all("#dgi-p-model optgroup", "gs => gs.map(g => g.label)")
        check("source Type lists generator groups", gens[:2] == ["Atomizers and nebulizers", "Powders and dust"], str(gens))
        await pg.select_option("#dgi-p-model", "tsi-3433-atd"); await pg.wait_for_timeout(300)
        check("dust feeder fills density", await pg.input_value("#dgi-p-rho") == "2650")
        check("dust feeder fills two modes", await pg.input_value("#dgi-p-m2G") == "6000")
        info = await pg.inner_text("#dgi-modelinfo")
        check("source info marks typical values", "Estimated, not from the maker" in info and "output size distribution" in info, info[:200])
        await pg.click("#run"); await pg.wait_for_timeout(400); await pg.wait_for_function(done, timeout=60000)
        check("Apply carries density to Setup values", await pg.input_value("#rho") == "2650")
        check("Apply carries coarse mode to Setup values", await pg.input_value("#m2G") == "6000")
        # edit a property: becomes a custom source; save it as my source
        await pg.fill("#dgi-p-rho", "1990"); await pg.wait_for_timeout(200)
        check("editing a value switches to a custom source", await pg.input_value("#dgi-p-model") == "")
        await pg.click("#dgi-savemodel"); await pg.wait_for_timeout(400)
        mine = await pg.eval_on_selector_all("#dgi-p-model optgroup", "gs => gs.map(g => g.label)")
        check("saved under My sources", "My sources" in mine, str(mine))
        # upload a source file
        entry = {"type": "source", "maker": "Lab", "model": "Home-built atomizer, KCl", "flow_lpm": 2, "rh_pct": 85, "modes": [[5e5, 45, 1.8]], "rho": 1980, "n_re": 1.49, "n_im": 0, "chi": 1.08, "kappa": 1.0, "notes": "Measured with our SMPS"}
        f = Path(tempfile.mkdtemp()) / "kcl.txt"; f.write_text("// STREAM source entry\n" + json.dumps(entry) + ",\n")
        await pg.set_input_files("#dgi-upmodel", str(f)); await pg.wait_for_timeout(400)
        check("uploaded source selected", "Home-built atomizer" in await pg.eval_on_selector("#dgi-p-model", "s => s.options[s.selectedIndex].text"))
        check("uploaded source values filled", await pg.input_value("#dgi-p-m1G") == "45" and await pg.input_value("#dgi-p-m2N") == "0")

        # Type lists only the block's own kind
        await pg.locator('#dg-svg [data-node][aria-label^="DMA"]').first.click(); await pg.wait_for_timeout(300)
        t = await pg.eval_on_selector_all("#dgi-type option", "os => os.map(o => o.value)")
        check("DMA's Type lists classifiers only", t == ["dma", "aac", "cpma", "apm"], str(t))
        await pg.locator('#dg-svg [data-node][aria-label^="Neutralizer"]').first.click(); await pg.wait_for_timeout(300)
        t = await pg.eval_on_selector_all("#dgi-type option", "os => os.map(o => o.value)")
        check("neutralizer's Type lists conditioners only", t[0] == "neutralizer" and "dryer" in t and "cpc" not in t, str(t))
        # add a classifier and tubing
        await pg.select_option("#dg-add", "cls"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(300)
        check("adding a classifier makes a DMA block", "DMA" in await pg.inner_text("#dg-inspector"))
        await pg.select_option("#dg-add", "tube"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(200)
        check("Tubing starts drawing a tube", await pg.get_attribute("#dg-tube", "aria-pressed") == "true" and "click the block the tube starts from" in await pg.inner_text("#dg-applymsg"))
        await pg.click("#dg-tube")   # stop drawing
        # Delete key removes the selected block; Undo brings it back with its tubes
        nb = await pg.locator("#dg-svg [data-node]").count(); ne = await pg.locator("#dg-svg .edgehit").count()
        await pg.locator("#dg-svg [data-node]").nth(1).click(); await pg.wait_for_timeout(200)
        await pg.keyboard.press("Delete"); await pg.wait_for_timeout(300)
        check("Delete key removes the selected block", await pg.locator("#dg-svg [data-node]").count() == nb - 1 and "Deleted" in await pg.inner_text("#dg-applymsg"))
        await pg.click("#dg-undo"); await pg.wait_for_timeout(300)
        check("Undo brings back the block and its tubes", await pg.locator("#dg-svg [data-node]").count() == nb and await pg.locator("#dg-svg .edgehit").count() == ne)
        await pg.locator("#dg-svg [data-node]").nth(1).click(); await pg.wait_for_timeout(200)
        await pg.keyboard.press("Backspace"); await pg.wait_for_timeout(200)
        await pg.keyboard.press("Meta+z" if sys.platform == "darwin" else "Control+z"); await pg.wait_for_timeout(300)
        check("Backspace deletes too, and Ctrl/Cmd+Z undoes", await pg.locator("#dg-svg [data-node]").count() == nb)
        await pg.locator("#dg-svg [data-node]").nth(1).click(); await pg.wait_for_timeout(200)
        await pg.focus("#dgi-label"); await pg.keyboard.press("Backspace"); await pg.wait_for_timeout(200)
        check("Backspace while typing in a field doesn't delete the block", await pg.locator("#dg-svg [data-node]").count() == nb)
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()

asyncio.run(main())
sys.exit(0 if ok else 1)
