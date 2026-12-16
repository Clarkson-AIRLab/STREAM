"""One-screen workspace and inversion details. Run after `python3 build.py`."""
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
        b = await p.chromium.launch()
        for (w, h) in [(1440, 820), (1280, 720)]:
            pg = await b.new_page(viewport={"width": w, "height": h})
            errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
            await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
            done = "document.getElementById('status').textContent.startsWith('Done')"
            await pg.wait_for_function(done, timeout=60000)
            await pg.select_option("#dg-tpl", "smps-optical"); await pg.wait_for_timeout(400); await pg.wait_for_function(done, timeout=60000); await pg.wait_for_timeout(500)
            for sel in ["#dg-svg", "#dg-inspector", "#run", "#c1 svg", "#summary"]:
                box = await pg.locator(sel).first.bounding_box()
                check(f"{w}×{h}: {sel} fully on screen", box and box["y"] >= 0 and box["y"] + min(box["height"], 40) <= h, str(box))
            ws = await pg.evaluate("document.getElementById('ws').getBoundingClientRect().bottom")
            check(f"{w}×{h}: workspace ends inside the window", ws <= h, str(ws))
            c1 = await pg.locator("#c1 svg").bounding_box()
            check(f"{w}×{h}: chart at least 180 px tall", c1["height"] >= 180, str(c1))
            check(f"{w}×{h}: no page errors", not errs, "; ".join(errs[:2]))
            if w == 1440:
                await pg.click('#rtabs [data-rtab="cmp"]'); await pg.wait_for_timeout(200)
                check("Compare tab shows the comparison", await pg.is_visible("#cmpcard") and not await pg.is_visible("#sumcard"))
                dgs = (await pg.locator(".dg-canvas-card").bounding_box())["height"]
                bx = await pg.locator(".split-row").bounding_box(); y = bx["y"] + 4; x = bx["x"] + bx["width"] / 2
                await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x, y + 60); await pg.mouse.move(x, y + 100); await pg.mouse.up(); await pg.wait_for_timeout(300)
                dgb = (await pg.locator(".dg-canvas-card").bounding_box())["height"]
                check("dragging the handle resizes the diagram", dgb > dgs + 60, f"{dgs} -> {dgb}")
                await pg.dblclick(".split-row"); await pg.wait_for_timeout(300)
                await pg.click('#rtabs [data-rtab="cmp"]'); await pg.wait_for_timeout(300)
                check("diagram keeps its size on the Compare tab", abs((await pg.locator(".dg-canvas-card").bounding_box())["height"] - dgs) < 3)
                sc = await pg.locator("#cmpScatter svg").bounding_box()
                check("compare charts get the whole results row", sc and sc["height"] >= 180 and not await pg.is_visible("#c1card"), str(sc))
                await pg.click("#cmpRatio svg"); await pg.wait_for_timeout(300)
                bb = await pg.locator("#chartBig svg").bounding_box()
                check("clicking a chart opens it large", await pg.is_visible("#chartDlg") and bb and bb["width"] > 1000, str(bb))
                await pg.click("#chartClose")
                await pg.click('#rtabs [data-rtab="sum"]')
                await pg.click('#lg1 [data-inv="A"]'); await pg.wait_for_timeout(200)
                txt = await pg.inner_text("#invDlg")
                check("clicking inversion A opens its models", await pg.is_visible("#invDlg") and "differ from Truth" in txt and "Slip correction" in txt, txt[:200])
                check("differences listed first and marked", await pg.locator("#invTable td.diff").count() >= 5)
                check("SMPS inversion lists SMPS models only", "SMPS: inversion A" in txt and "DMA transfer function" in txt and "APS size conversion" not in txt and "Refractive" not in txt, txt[:300])
                await pg.click("#invClose")
                await pg.click('#summary [data-inst="ops"][data-inv="A"]'); await pg.wait_for_timeout(200)
                t2 = await pg.inner_text("#invDlg")
                check("optical inversion: names the instrument, no DMA/CPC/APS models", "inversion A" in t2 and "UHSAS" in t2 and "DMA" not in t2 and "CPC" not in t2 and "APS size" not in t2 and "Sampling line" in t2, t2[:300])
                await pg.click("#invClose")
                await pg.click('#summary [data-inv="B"]'); await pg.wait_for_timeout(200)
                check("inversion B from the summary table: same as Truth", "same as Truth" in await pg.inner_text("#inv-intro"))
                await pg.click("#invClose")
                await pg.click("#viewToggle"); await pg.wait_for_timeout(300)
                check("detailed view still scrolls as a long page", await pg.evaluate("document.documentElement.scrollHeight") > 3000 and await pg.is_visible("#cmpcard") and await pg.is_visible("#sumcard"))
            await pg.close()
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
