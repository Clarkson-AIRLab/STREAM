"""Forward analysis and back-calculation tabs, and the block dialog section. Run after `python3 build.py`."""
import asyncio, sys, re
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
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1600, "height": 1000}, accept_downloads=True)
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        await ui.template(pg, "smps-optical"); await pg.click("#run"); await pg.wait_for_function(done, timeout=120000); await pg.wait_for_timeout(300)
        await pg.click('#rtabs [data-rtab="fwd"]'); await pg.wait_for_timeout(800)
        rows = await pg.locator("#fwdTable tr[data-net]").count()
        check("Forward lists every block and tube", rows >= 14, rows)
        check("Forward chart drawn", await pg.locator("#fwdChart svg").count() == 1)
        # mass along the UHSAS tube with Truth models, then with settling ignored for that tube
        uid = await pg.evaluate(f"(() => {{ const N = {NET}; const u = N.tr.order.find(n => n.label === 'UHSAS'); return N.tr.ins.get(u.id)[0].id; }})()")
        m0 = await pg.evaluate(f"(() => {{ const N = {NET}; const u = N.tr.order.find(n => n.label === 'UHSAS'); return N.fwd.nodes.get(u.id).inlet.reduce((a, v, i) => a + v * Math.pow(N.xs[i], 3), 0); }})()")
        await pg.click(f'#fwdTable tr[data-net="{uid}"] td:first-child'); await pg.wait_for_timeout(400)
        check("selecting a row shows its model menus", await pg.locator(f'#fwdTable select[data-fwd="e:{uid}"]').count() == 3)
        check("other rows show a short summary", await pg.locator("#fwdTable .mdl").count() >= 5)
        await pg.select_option(f'#fwdTable select[data-fwd="e:{uid}"][data-k="line_settle"]', "none"); await pg.wait_for_timeout(600)
        m1 = await pg.evaluate(f"(() => {{ const N = {NET}; const u = N.tr.order.find(n => n.label === 'UHSAS'); return N.fwd.nodes.get(u.id).inlet.reduce((a, v, i) => a + v * Math.pow(N.xs[i], 3), 0); }})()")
        check("ignoring settling in that tube raises the volume reaching UHSAS", m1 > m0 * 1.2, f"{m0:.3g} → {m1:.3g}")
        saved = await pg.evaluate("window.StreamDiagram.getGraph().edges.find(e => e.fwd) && window.StreamDiagram.getGraph().edges.find(e => e.fwd).fwd")
        check("the choice is stored with the setup", saved == {"line_settle": "none"}, saved)
        await pg.select_option("#fwdShow", "pen"); await pg.wait_for_timeout(300)
        check("penetration view draws", await pg.locator("#fwdChart svg").count() == 1)
        await pg.select_option(f'#fwdTable select[data-fwd="e:{uid}"][data-k="line_settle"]', "thomas"); await pg.wait_for_timeout(500)
        check("back to Truth clears the stored choice", not await pg.evaluate("window.StreamDiagram.getGraph().edges.some(e => e.fwd)"))
        # back-calculation
        await pg.click('#rtabs [data-rtab="back"]'); await pg.wait_for_timeout(800)
        st = await pg.inner_text("#backStatus")
        check("one starting point per instrument and inversion", st.startswith("8 starting"), st)
        rat = await pg.evaluate(f"""(() => {{ const N = {NET}; const s = N.tr.order[0].id, f = N.fwd.nodes.get(s).outlet, mx = Math.max(...f);
          return Object.fromEntries(N.back.filter(b => b.inv === 'B').map(b => {{ const e = b.est.get(s).outlet; let a = 0, c = 0; e.forEach((v, i) => {{ if (isFinite(v) && f[i] > 1e-2 * mx) {{ a += v; c += f[i]; }} }}); return [b.label, a / c]; }})); }})()""")
        good = {k: v for k, v in rat.items() if not k.startswith("CMASS")}
        check("with Truth's models, inversion B carried back recovers the source (±10%)", all(0.9 < v < 1.1 for v in good.values()), rat)
        comb = await pg.evaluate(f"""(() => {{ const N = {NET}; const s = N.tr.order[0].id, f = N.fwd.nodes.get(s).outlet, c = N.comb.get(s).outlet; let a = 0, t = 0; c.forEach((v, i) => {{ if (isFinite(v)) {{ a += v; t += f[i]; }} }}); return a / t; }})()""")
        check("combined estimate at the source within 10% of forward", 0.9 < comb < 1.1, comb)
        check("back chart has curves and a legend", await pg.locator("#backChart svg path[stroke]").count() >= 8 and await pg.locator("#backLg input.lgchk").count() >= 9)
        await pg.select_option("#backSide", "outlet"); await pg.wait_for_timeout(300)
        check("outlet view", "outlet" in (await pg.inner_text("#backTable")).lower())
        # measured data loaded in Fit to data become a starting point
        await pg.evaluate(f"""(() => {{ const N = {NET}; const u = N.tr.order.find(n => n.label === 'POPS'); const v = N.fwd.nodes.get(u.id).inlet; const lo = [], hi = [], y = [];
          for (let i = 40; i < N.xs.length - 20; i += 4) {{ lo.push(N.xs[i] * 0.97e-9); hi.push(N.xs[i] * 1.03e-9); y.push(v[i] * Math.LN10); }}
          window.StreamUI.getFitData()['ops:POPS'] = {{ lo, hi, y }}; }})()""")
        meas = await pg.evaluate(f"(() => {{ const N = {NET}; const m = N.back.find(b => b.kind === 'meas'); if (!m) return null; const s = N.tr.order[0].id, e = m.est.get(s).outlet, f = N.fwd.nodes.get(s).outlet; let a = 0, c = 0; e.forEach((v, i) => {{ if (isFinite(v)) {{ a += v; c += f[i]; }} }}); return [m.label, a / c]; }})()")
        check("measured POPS data carried back to the source match it (forward data in, same models)", meas and meas[0] == "Measured: POPS" and 0.97 < meas[1] < 1.03, meas)
        async with pg.expect_download() as dl: await pg.click("#backCsv")
        d = await dl.value; txt = Path(await d.path()).read_text()
        check("back-calculated CSV", txt.startswith('"dry_diameter_nm"') and "combined" in txt.splitlines()[0])
        await pg.click('#rtabs [data-rtab="fwd"]'); await pg.wait_for_timeout(300)
        async with pg.expect_download() as dl: await pg.click("#fwdCsv")
        d = await dl.value; txt = Path(await d.path()).read_text()
        check("forward CSV", txt.startswith('"dry_diameter_nm"') and "out/in" in txt.splitlines()[0])
        # block dialog
        node = pg.locator('#dg-svg [data-node][aria-label^="UHSAS"]')
        await node.locator("rect.box").dblclick(); await pg.wait_for_timeout(800)
        check("Look inside shows forward and back-calculated curves", await pg.is_visible("#dg-netc svg") and await pg.locator("#dg-netlg input.lgchk").count() >= 4, await pg.inner_text("#dg-net-note"))
        await pg.click("#dg-net-open"); await pg.wait_for_timeout(500)
        check("'Open in the tabs' goes to Forward with that block selected", "UHSAS" in await pg.inner_text("#fwdSel"))
        # legend boxes are big enough to hit
        bx = await pg.locator("#fwdLg input.lgchk").first.bounding_box()
        check("legend checkboxes at least 15 px", bx["width"] >= 15, bx)
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
