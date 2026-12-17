"""External mixtures: particle types on the source block, through the run, probe, Forward and Back-calc. Run after `python3 build.py`."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent)); import ui
ROOT = Path(__file__).resolve().parent.parent
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
LR = "window.StreamUI.getLastRun()"
NIN = """(d, y, lo, hi) => { let s = 0; for (let i = 1; i < d.length; i++) if (d[i] > lo && d[i] < hi) s += y[i] * Math.log(d[i] / d[i - 1]); return s; }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1600, "height": 1000})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        await ui.template(pg, "smps-optical"); await pg.click("#run"); await pg.wait_for_function(done, timeout=120000)
        n0 = await pg.evaluate(f"{LR}.r.nTrue.reduce((a, v) => a + v, 0)")
        src = pg.locator('#dg-svg [data-node][aria-label^="Aerosol source"]')
        await src.locator("rect.box").click(); await pg.wait_for_timeout(300)
        if not await pg.evaluate("document.querySelector('.dg-mix').open"): await pg.click(".dg-mix > summary")
        await pg.click("#dgi-mixadd"); await pg.wait_for_timeout(300)
        check("adding a type makes two: the current aerosol and a new one", await pg.locator(".mixcard").count() == 2)
        t1 = await pg.evaluate("window.StreamDiagram.getGraph().nodes.find(n => n.type === 'source').params.mix[0]")
        check("type 1 starts as the aerosol in use", t1["m1N"] and t1["m1G"] and t1["rho"], t1)
        await pg.select_option('[data-mxpre="1"]', "jing-minicast"); await pg.wait_for_timeout(300)
        await pg.fill('[data-mx="1:m1N"]', "2000"); await pg.fill('[data-mx="1:m1G"]', "150")
        t2 = await pg.evaluate("window.StreamDiagram.getGraph().nodes.find(n => n.type === 'source').params.mix[1]")
        check("a preset fills type 2 (soot: χ 2, k 0.6)", t2["chi"] == 2 and t2["n_im"] == 0.6 and t2["m1N"] == 2000 and t2["name"].startswith("miniCAST"), t2)
        await pg.click("#run"); await pg.wait_for_function(done, timeout=120000); await pg.wait_for_timeout(400)
        mix = await pg.evaluate(f"{LR}.r.mix && {LR}.r.mix.map(t => t.name)")
        check("the run knows both types", mix and len(mix) == 2, mix)
        n1 = await pg.evaluate(f"{LR}.r.nTrue.reduce((a, v) => a + v, 0)")
        check("the truth is the sum of the types", n1 > n0 * 1.1, f"{n0:.4g} → {n1:.4g}")
        check("each type has its own truth curve on the chart", await pg.locator('#lg1 input.lgchk[data-keys^="type:"]').count() == 2)
        leg = await pg.inner_text("#lg1")
        check("legend says what A and B assume", "one effective type" in leg and "knows the mixture" in leg, leg[:200])
        err = await pg.evaluate(f"""(() => {{ const lr = {LR}, r = lr.r, f = {NIN}; const t = f(r.d, r.nTrue, 120e-9, 400e-9);
          const A = f(r.invA.dj, r.invA.x, 120e-9, 400e-9), B = f(r.invB.dj, r.invB.x, 120e-9, 400e-9); return [A / t, B / t]; }})()""")
        check("SMPS: inversion B (knows the mixture) within 8% of truth, 120–400 nm", abs(err[1] - 1) < 0.08, err)
        opt = await pg.evaluate(f"""(() => {{ const r = {LR}.r, f = {NIN}; const o = r.ops.find(o => o.name === 'UHSAS'); const t = f(r.d, r.nTrue, 150e-9, 800e-9);
          return [f(o.A.d, o.A.y, 150e-9, 800e-9) / t, f(o.B.d, o.B.y, 150e-9, 800e-9) / t]; }})()""")
        check("UHSAS: B recovers the mixture (±15%), A doesn't do better", abs(opt[1] - 1) < 0.15 and abs(opt[1] - 1) <= abs(opt[0] - 1) + 0.02, opt)
        # probe in Look inside: the mixture, on dry sizes, with each type
        u = pg.locator('#dg-svg [data-node][aria-label^="UHSAS"]')
        await u.locator("rect.box").dblclick(); await pg.wait_for_timeout(900)
        pl = await pg.inner_text("#dg-plg")
        check("probe shows each type at this point", "here" in pl and "miniCAST" in pl, pl[:200])
        await pg.click("#blockDlgClose")
        # Forward and Back-calc
        await pg.click('#rtabs [data-rtab="fwd"]'); await pg.wait_for_timeout(1200)
        check("Forward runs with the mixture", await pg.locator("#fwdTable tr[data-net]").count() >= 14 and "miniCAST" in await pg.inner_text("#fwdLg"))
        rec = await pg.evaluate("""(() => { const N = window.StreamDiagram.network(); const s = N.tr.order[0].id, f = N.fwd.nodes.get(s).outlet, mx = Math.max(...f);
          return Object.fromEntries(N.back.filter(b => b.inv === 'B' && !b.label.startsWith('CMASS')).map(b => { const e = b.est.get(s).outlet; let a = 0, c = 0; e.forEach((v, i) => { if (isFinite(v) && f[i] > 1e-2 * mx) { a += v; c += f[i]; } }); return [b.label, a / c]; })); })()""")
        check("Back-calc: inversion B carried back recovers the mixed source (±12%)", rec and all(abs(v - 1) < 0.12 for v in rec.values()), rec)
        # back to one type
        await src.locator("rect.box").click(); await pg.wait_for_timeout(300)
        if not await pg.evaluate("document.querySelector('.dg-mix').open"): await pg.click(".dg-mix > summary")
        await pg.click("#dgi-mixclear"); await pg.click("#run"); await pg.wait_for_function(done, timeout=120000); await pg.wait_for_timeout(300)
        check("Back to one type removes the mixture", await pg.evaluate(f"!{LR}.r.mix && !window.StreamDiagram.getGraph().nodes.find(n => n.type === 'source').params.mix"))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
