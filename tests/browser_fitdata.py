"""Fit to your data: paste a table, read points off a plot image, preview, fit. Run after `python3 build.py`."""
import asyncio, sys, struct, zlib
from pathlib import Path
from playwright.async_api import async_playwright
ROOT = Path(__file__).resolve().parent.parent
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
def png(w, h):  # plain white image, enough for the digitizer
    raw = b"".join(b"\x00" + b"\xff" * (3 * w) for _ in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")
TABLE = "Diameter (nm)\tdN/dlogDp (cm-3)\tnotes\n" + "\n".join(f"{d}\t{v}\tx" for d, v in [(15, 800), (20, 1500), (30, 3200), (45, 5200), (70, 5600), (100, 4200), (150, 2600), (220, 1300), (330, 500), (500, 150)])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1440, "height": 820})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000); await pg.wait_for_timeout(300)
        await pg.click('#rtabs [data-rtab="fit"]'); await pg.wait_for_timeout(300)
        check("Fit tab shows the panel in compact view", await pg.is_visible("#fit-card") and not await pg.is_visible("#c1card"))
        check("one row per instrument, with Add data", await pg.locator("[data-paste]").count() >= 1)
        await pg.locator("[data-paste]").first.click(); await pg.wait_for_timeout(200)
        await pg.fill("#dataText", TABLE); await pg.wait_for_timeout(500)
        check("pasted table: columns guessed", await pg.eval_on_selector("#dcD", "e=>e.value") == "0" and await pg.eval_on_selector("#dcY", "e=>e.value") == "1" and await pg.eval_on_selector("#dcU", "e=>e.value") == "nm")
        m = await pg.inner_text("#dataMsg")
        check("preview reads 10 bins", "10 bins" in m and await pg.locator("#dataPrev svg").count() == 1, m)
        await pg.select_option("#dcQ", "bin"); await pg.wait_for_timeout(100)
        check("switching to number per bin rescales", "10 bins" in await pg.inner_text("#dataMsg"))
        await pg.select_option("#dcQ", "dlog")
        await pg.click("#dataUse"); await pg.wait_for_timeout(400)
        check("data attached to the instrument", "10 bins" in await pg.inner_text("#fitRows"))
        check("data preview chart shown", await pg.is_visible("#fitChart svg"))
        # digitizer
        await pg.locator("[data-paste]").first.click(); await pg.wait_for_timeout(200)
        await pg.click("#dataDigi"); await pg.wait_for_timeout(200)
        img = ROOT / "tests" / "data" / "_plot.png"; img.write_bytes(png(600, 450))
        await pg.set_input_files("#digiFile", str(img)); await pg.wait_for_timeout(400)
        for (v, val) in [("#dgX1", "100"), ("#dgX2", "1000"), ("#dgY1", "10"), ("#dgY2", "1000")]: await pg.fill(v, val)
        c = await pg.locator("#digiCanvas").bounding_box(); sx = c["width"] / 600; sy = c["height"] / 450
        clk = lambda x, y: pg.mouse.click(c["x"] + x * sx, c["y"] + y * sy)
        for x, y in [(100, 400), (500, 400), (50, 350), (50, 50), (300, 200), (200, 250), (400, 300)]: await clk(x, y); await pg.wait_for_timeout(60)
        check("digitizer: 3 data points after calibration", "3 so far" in await pg.inner_text("#digiStep"))
        await pg.click("#digiDone"); await pg.wait_for_timeout(400)
        txt = await pg.input_value("#dataText")
        check("digitized point maps to (316 nm, 100)", "316.2\t100" in txt, txt[:120])
        check("digitized: 3 points ready to check", "3 points read" in await pg.inner_text("#dataMsg") and not await pg.eval_on_selector("#dataUse", "e=>e.disabled"))
        await pg.click("#dataClose")
        # fit with the pasted SMPS data
        await pg.click("#fitRun")
        await pg.wait_for_function("!document.getElementById('fitRun').disabled", timeout=120000)
        check("fit runs and shows the ratio chart", await pg.is_visible("#fitTable") and await pg.is_visible("#fitRatio svg"), await pg.inner_text("#fitStatus"))
        check("no page errors", not errs, "; ".join(errs[:2]))
        img.unlink()
        await b.close()
if __name__ == "__main__": asyncio.run(main()); sys.exit(0 if ok else 1)
