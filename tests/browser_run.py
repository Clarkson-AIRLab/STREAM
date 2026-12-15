"""Run simulation picks up diagram edits without pressing Apply. Run after `python3 build.py`."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
ROOT = Path(__file__).resolve().parent.parent
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1400, "height": 1200})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html"))
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        check("Setup values section hidden", await pg.evaluate("document.getElementById('values').hidden"))
        check("Run bar shown under the diagram", await pg.is_visible("#run") and await pg.is_visible("#temp"))
        before = await pg.inner_text("#summary")
        info0 = await pg.inner_text("#info")
        # edit the source block's first mode, then Run without Apply
        await pg.locator('#dg-svg [data-node][aria-label^="Aerosol source,"]').first.click(); await pg.wait_for_timeout(300)
        ph = await pg.get_attribute("#dgi-p-m1N", "placeholder")
        check("blank source field shows the value in use", ph not in (None, "", "Setup value"), str(ph))
        await pg.fill("#dgi-p-m1N", "9000"); await pg.wait_for_timeout(200)
        await pg.evaluate("document.getElementById('status').textContent = 'waiting'")
        await pg.click("#run"); await pg.wait_for_function(done, timeout=60000); await pg.wait_for_timeout(500)
        after = await pg.inner_text("#summary")
        check("Run applied the edit: mode 1 number in use", await pg.input_value("#m1N") == "9000")
        check("Results changed after Run", after != before)
        # DMA edit: scan range shown in info changes
        await pg.locator('#dg-svg [data-node][aria-label^="DMA"]').first.click(); await pg.wait_for_timeout(300)
        await pg.fill("#dgi-p-v_end", "3000"); await pg.wait_for_timeout(200)
        await pg.click("#run"); await pg.wait_for_function(done, timeout=60000); await pg.wait_for_timeout(500)
        check("DMA voltage edit changes the size range", await pg.inner_text("#info") != info0, await pg.inner_text("#info"))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
