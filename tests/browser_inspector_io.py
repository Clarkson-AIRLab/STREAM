"""Side panel 'In and out': forward and back-calculated curves for the selected block or tube, with forward
models and backward options. Run after `python3 build.py`."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent)); import ui
ROOT = Path(__file__).resolve().parent.parent
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
NET = "window.StreamDiagram.network()"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1600, "height": 1000})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        await ui.template(pg, "smps-optical"); await pg.wait_for_timeout(300)
        # before a run: forward only
        u = pg.locator('#dg-svg [data-node][aria-label^="UHSAS"]')
        await u.locator("rect.box").click(); await pg.wait_for_selector("#dgi-ioc svg", timeout=20000)
        t = await pg.inner_text("#dgi-iobody")
        check("one click shows the block's in and out (forward)", "In, forward" in t and "Counted, forward" in t, t[:120])
        check("before a run it says how to get the back-calculation (no stale run)", "Run the simulation" in t and "back-calculated" not in t, t[-200:])
        await pg.click("#run"); await pg.wait_for_function(done, timeout=120000); await pg.wait_for_timeout(1500)
        t = await pg.inner_text("#dgi-iobody")
        check("after a run the back-calculated inlet is drawn", "In, back-calculated" in t, t[:200])
        # the tube to UHSAS: forward menus and backward menus
        eid = await pg.evaluate(f"(() => {{ const N = {NET}; const u = N.tr.order.find(n => n.label === 'UHSAS'); return N.tr.ins.get(u.id)[0].id; }})()")
        await pg.evaluate(f"document.querySelector('#dg-svg [data-edge=\"{eid}\"]').dispatchEvent(new MouseEvent('click', {{ bubbles: true }}))")
        await pg.wait_for_timeout(1500)
        if not await pg.locator("#dgi-iobody").count():
            await pg.locator(f'#dg-svg [data-edge="{eid}"]').first.click(force=True); await pg.wait_for_timeout(1500)
        check("a tube shows forward model menus", await pg.locator(f'#dgi-iobody select[data-fwd="e:{eid}"]').count() == 3)
        check("and backward menus, set to 'Same as forward'", await pg.locator(f'#dgi-iobody select[data-back="e:{eid}"]').count() == 3 and await pg.eval_on_selector(f'#dgi-iobody select[data-back="e:{eid}"][data-k="line_settle"]', "s => s.value") == "")
        get = f"""(() => {{ const N = {NET}; const u = N.tr.order.find(n => n.label === 'UHSAS'), s = N.tr.order[0].id; const sumf = (a) => a ? a.reduce((x, v) => x + (isFinite(v) ? v : 0), 0) : null;
          const b = N.back.find(x => x.label === 'UHSAS, inversion B'); return [sumf(N.fwd.nodes.get(u.id).inlet), sumf(b.est.get(s).outlet)]; }})()"""
        f0, b0 = await pg.evaluate(get)
        await pg.select_option(f'#dgi-iobody select[data-back="e:{eid}"][data-k="line_settle"]', "none"); await pg.wait_for_timeout(1200)
        f1, b1 = await pg.evaluate(get)
        check("a backward choice changes the back-calculation only", abs(f1 - f0) < 1e-9 * f0 and abs(b1 - b0) > 1e-4 * b0, f"fwd {f0:.5g}→{f1:.5g}, back {b0:.5g}→{b1:.5g}")
        check("it is stored with the setup, apart from the forward choice", await pg.evaluate(f"(() => {{ const e = window.StreamDiagram.getGraph().edges.find(e => e.id === '{eid}'); return e.back && e.back.line_settle === 'none' && !e.fwd; }})()"))
        await pg.select_option(f'#dgi-iobody select[data-fwd="e:{eid}"][data-k="line_settle"]', "none"); await pg.wait_for_timeout(1200)
        f2, _ = await pg.evaluate(get)
        check("a forward choice changes the forward result", f2 > f0 * 1.0001, f"{f0:.5g} → {f2:.5g}")
        # start from one instrument
        opts = await pg.eval_on_selector("#dgi-iobody select[data-backfrom]", "s => [...s.options].map(o => o.textContent)")
        check("start-from lists the combined estimate and every instrument inversion", opts[0] == "Combined estimate" and "POPS, inversion B" in opts and len(opts) == 9, opts)
        await pg.select_option("#dgi-iobody select[data-backfrom]", label="POPS, inversion B"); await pg.wait_for_timeout(500)
        check("choosing a starting point keeps the panel and its choice", await pg.eval_on_selector("#dgi-iobody select[data-backfrom] option:checked", "o => o.textContent") == "POPS, inversion B" and await pg.locator("#dgi-ioc svg").count() == 1)
        # the source block: no forward model, back-calculated source
        s = pg.locator('#dg-svg [data-node][aria-label^="Aerosol source"]'); await s.locator("rect.box").click(); await pg.wait_for_timeout(1500)
        t = await pg.inner_text("#dgi-iobody")
        check("the source shows the setup aerosol and the back-calculated one", "Source, forward" in t and "Source, back-calculated" in t, t[:200])
        # collapsing is remembered
        await pg.click("#dgi-io > summary"); await s.locator("rect.box").click(); await pg.wait_for_timeout(300)
        check("collapsing the section is remembered", not await pg.evaluate("document.getElementById('dgi-io').open"))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
