"""Compare two instruments: ratio against diameter, scatter, summary, CSV. Run after `python3 build.py`."""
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
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={"width": 1400, "height": 1300}, accept_downloads=True); pg = await ctx.new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        if await pg.is_visible('#rtabs [data-rtab="cmp"]'): await pg.click('#rtabs [data-rtab="cmp"]')
        check("card shown with one SMPS (inversions A and B)", await pg.is_visible("#cmpcard"))
        await ui.template(pg, "neutapps"); await pg.wait_for_timeout(500); await pg.wait_for_function(done, timeout=60000); await pg.wait_for_timeout(500)
        opts = await pg.eval_on_selector_all("#cmp1 option", "os => os.map(o => o.textContent)")
        check("choices include SMPS and APS inversions and Truth", any("SMPS, inversion B" in o for o in opts) and any("APS, inversion B" in o for o in opts) and any("Truth" in o for o in opts), str(opts))
        sel = await pg.eval_on_selector("#cmp1", "s => s.options[s.selectedIndex].text") + " | " + await pg.eval_on_selector("#cmp2", "s => s.options[s.selectedIndex].text")
        check("default pair: SMPS B vs APS B", sel == "SMPS, inversion B | APS, inversion B", sel)
        msg = await pg.inner_text("#cmpMsg")
        check("overlap described", "shared sizes" in msg, msg)
        st = await pg.inner_text("#cmpStats")
        check("summary has ratio, slope, number ratio", "Geometric mean ratio" in st and "Log–log slope" in st and "Number ratio" in st, st[:200])
        check("ratio and scatter charts drawn", await pg.locator("#cmpRatio svg").count() == 1 and await pg.locator("#cmpScatter svg circle").count() >= 3)
        # same instrument A vs B: ratio near 1 for B vs Truth
        await pg.select_option("#cmp1", "truth"); await pg.select_option("#cmp2", "smpsB"); await pg.wait_for_timeout(300)
        gm = float((await pg.inner_text("#cmpStats")).split("Geometric mean ratio, 2 ÷ 1")[1].split()[0])
        check("SMPS B against Truth: ratio close to 1", 0.9 < gm < 1.1, str(gm))
        await pg.click("#cmpSwap"); await pg.wait_for_timeout(300)
        check("swap", await pg.input_value("#cmp1") == "smpsB" and await pg.input_value("#cmp2") == "truth")
        async with pg.expect_download() as dl:
            await pg.click("#cmpCsv")
        path = await (await dl.value).path(); text = Path(path).read_text()
        check("CSV has diameters, both instruments and ratio", text.splitlines()[1].startswith("diameter_nm") and len(text.splitlines()) > 10, text[:200])
        # no overlap: SMPS (up to ~600 nm) vs APS inversion only above 500 nm still overlaps slightly; check message when truly none
        # measured APS distribution becomes a choice
        await pg.locator('#dg-svg [data-node][aria-label^="APS,"]').first.click(); await pg.wait_for_timeout(300)
        await ui.look(pg)
        await pg.select_option("#dg-mkind", "dist"); await pg.set_input_files("#dg-mfile", str(DATA / "aps_dist.csv")); await pg.wait_for_timeout(800)
        await ui.close_look(pg)
        opts = await pg.eval_on_selector_all("#cmp1 option", "os => os.map(o => o.textContent)")
        check("measured APS distribution offered", any(o.startswith("Measured: APS") for o in opts), str(opts))
        await pg.select_option("#cmp1", "apsB"); await pg.select_option("#cmp2", "meas:aps"); await pg.wait_for_timeout(300)
        check("measured vs simulated compared", "shared sizes" in await pg.inner_text("#cmpMsg"), await pg.inner_text("#cmpMsg"))
        await pg.locator("#cmpcard").screenshot(path=str(ROOT.parent / "shot_compare.png"))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
