"""Legend checkboxes switch curves off and on in the size-distribution chart. Run after `python3 build.py`."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent)); import ui
ROOT = Path(__file__).resolve().parent.parent
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1600, "height": 950})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        await ui.template(pg, "smps-optical"); await pg.wait_for_timeout(300)
        await pg.click("#run"); await pg.wait_for_function(done, timeout=120000); await pg.wait_for_timeout(400)
        names = await pg.eval_on_selector_all("#lg1 input.lgchk", "a => a.map(x => x.dataset.keys)")
        check("each curve has its own checkbox (UHSAS and POPS separately)", {"Truth", "SMPS A", "SMPS B", "UHSAS A", "UHSAS B", "POPS A", "POPS B"} <= set(names), names)
        paths = lambda: pg.eval_on_selector_all("#c1 svg path[stroke]", "a => a.length")
        n0 = await paths()
        await pg.click('#lg1 input.lgchk[data-keys="UHSAS A"]'); await pg.wait_for_timeout(200)
        n1 = await paths()
        check("unticking UHSAS A removes one curve", n1 == n0 - 1, f"{n0} → {n1}")
        bx = await pg.locator("#c1 svg").bounding_box()
        await pg.mouse.move(bx["x"] + bx["width"] * 0.6, bx["y"] + bx["height"] * 0.4); await pg.wait_for_timeout(150)
        tip = await pg.inner_text("#c1 .tip")
        check("hidden curve is left out of the hover values", "UHSAS A" not in tip and "UHSAS B" in tip, tip)
        await pg.click('#lg1 input.lgchk[data-keys="Truth"]'); await pg.wait_for_timeout(200)
        check("Truth can be hidden too", await paths() == n0 - 2)
        await pg.click("#run"); await pg.wait_for_function(done, timeout=120000); await pg.wait_for_timeout(400)
        check("hidden curves stay hidden after another run", await paths() == n0 - 2 and not await pg.is_checked('#lg1 input.lgchk[data-keys="UHSAS A"]'))
        await pg.click('#lg1 input.lgchk[data-keys="UHSAS A"]'); await pg.click('#lg1 input.lgchk[data-keys="Truth"]'); await pg.wait_for_timeout(200)
        check("ticking brings them back", await paths() == n0)
        check("legend text still opens the inversion details", await pg.locator('#lg1 .lginv[data-inst="ops"]').count() >= 2)
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
