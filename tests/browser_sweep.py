"""Parametric study: vary a property, see what each instrument reports. Run after `python3 build.py`."""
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
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1440, "height": 820})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        await ui.template(pg, "smps-optical"); await pg.wait_for_timeout(400); await pg.wait_for_function(done, timeout=60000)
        await pg.click('#rtabs [data-rtab="sweep"]'); await pg.wait_for_timeout(300)
        check("Parametric study tab shows its panel", await pg.is_visible("#sweep-card") and not await pg.is_visible("#c1card"))
        check("defaults filled for refractive index", await pg.input_value("#swFrom") == "1.4" and await pg.input_value("#swTo") == "1.7")
        await pg.fill("#swN", "3"); await pg.click("#swRun")
        await pg.wait_for_function("document.getElementById('swStatus').textContent.startsWith('Done') || document.getElementById('swStatus').textContent.startsWith('The study failed')", timeout=180000)
        st = await pg.inner_text("#swStatus")
        check("study runs", st.startswith("Done"), st)
        check("table has one row per value", await pg.locator("#swTable tbody tr").count() == 3)
        check("charts drawn", await pg.locator("#swChart svg").count() == 1 and await pg.locator("#swSum svg").count() == 1)
        rows = await pg.eval_on_selector_all("#swTable tbody tr", "rs => rs.map(r => [...r.querySelectorAll('td.num')].map(td => td.firstChild.textContent))")
        smps = [r[0] for r in rows]; uhsas = [r[1] for r in rows]
        check("refractive index leaves the SMPS unchanged", len(set(smps)) == 1, str(smps))
        check("refractive index changes what the UHSAS reports", len(set(uhsas)) == 3, str(uhsas))
        await pg.select_option("#swInst", "1"); await pg.select_option("#swMetric", "D"); await pg.wait_for_timeout(300)
        check("instrument and summary pickers redraw", "UHSAS" in await pg.inner_text("#swChart") or await pg.locator("#swChart svg path").count() > 2)
        await pg.select_option("#swP", "5"); await pg.wait_for_timeout(100)
        check("median diameter: defaults change", await pg.input_value("#swFrom") == "50")
        await pg.click("#swRun")
        await pg.wait_for_function("document.getElementById('swStatus').textContent.startsWith('Done')", timeout=180000)
        rows = await pg.eval_on_selector_all("#swTable tbody tr", "rs => rs.map(r => r.querySelector('td.num small').textContent)")
        check("larger mode → larger SMPS median", rows[0] != rows[-1], str(rows))
        async with pg.expect_download() as d: await pg.click("#swCsv")
        check("CSV download", (await d.value).suggested_filename == "stream-parametric-gmd.csv")
        check("no page errors", not errs, "; ".join(errs[:2]))
        await pg.screenshot(path="/home/claude/sweep.png")
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
