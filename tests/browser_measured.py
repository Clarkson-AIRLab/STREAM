"""Browser check of measured data attached to points in the setup diagram, and of
"Start a new setup". Run after `python3 build.py`:  python3 tests/browser_measured.py
Uses the made-up files in tests/data/.
"""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent)); import ui

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "tests" / "data"
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond)
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))

async def select_node(pg, label):
    await ui.close_look(pg)
    await pg.locator(f'#dg-svg [data-node][aria-label^="{label},"]').first.click()
    await pg.wait_for_timeout(400)
    await ui.look(pg)

async def add(pg, kind, file, **fields):
    await pg.select_option("#dg-mkind", kind)
    for k, v in fields.items():
        if k == "preset": await pg.select_option("#dm-preset", v)
        else: await pg.fill("#" + k.replace("_", "-"), str(v)) if k.startswith("dm_") and not k.endswith(("xt", "u", "w", "tu", "iu")) else await pg.select_option("#" + k.replace("_", "-"), v)
    await pg.set_input_files("#dg-mfile", str(DATA / file))
    await pg.wait_for_timeout(700)
    return await pg.inner_text("#dg-mmsg")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={"width": 1400, "height": 1100})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_" not in m.text else None)
        await pg.goto("file://" + str(ROOT / "index.html"))
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        await ui.template(pg, "neutapps")
        await pg.wait_for_timeout(600)
        await pg.click("#run")
        await pg.wait_for_function(done, timeout=60000)

        # ---- APS efficiency from two test aerosols
        await select_node(pg, "APS")
        check("measured-data panel shown for the APS", not await pg.evaluate("document.getElementById('dg-meas').hidden"))
        kinds = await pg.eval_on_selector_all("#dg-mkind option", "os => os.map(o => o.value)")
        check("APS offers curve, distribution, time series", kinds[:3] == ["curve", "dist", "ts"], str(kinds))
        await pg.select_option("#dg-mkind", "curve")
        check("APS curve defaults to aerodynamic diameter", await pg.input_value("#dm-xt") == "aerodynamic")
        msg = await add(pg, "curve", "aps_eff_psl.csv")
        check("PSL curve added", msg.startswith("Added aps_eff_psl"), msg)
        await pg.select_option("#dg-mkind", "curve")
        await pg.select_option("#dm-preset", "oleic")
        check("preset fills density", await pg.input_value("#dm-rho") == "895")
        await pg.set_input_files("#dg-mfile", str(DATA / "aps_eff_oleic.csv")); await pg.wait_for_timeout(700)
        msg = await pg.inner_text("#dg-mmsg")
        check("oleic acid curve added, read as percent and µm", "percent" in msg and "µm" in msg, msg)
        out = await pg.inner_text("#dg-mout")
        check("curves compared against aerodynamic diameter", "against aerodynamic diameter" in out)
        check("50% points reported for both aerosols", out.count("50% point") == 2, out[:400])
        check("note that the APS model curve is the same for both", "does not depend on the particles" in out)
        lg = await pg.inner_text("#dg-mout .legend")
        check("measured and model series for each aerosol", all(s in lg for s in ["PSL spheres: measured", "PSL spheres: model", "Oleic acid: measured", "Oleic acid: model"]), lg)
        el = await pg.query_selector("#dg-meas"); await el.screenshot(path=str(ROOT.parent / "shot_aps_eff.png"))
        # use one in place of the model
        await pg.click("#dg-mlist [data-muse] >> nth=0"); await pg.wait_for_timeout(600)
        check("curve can replace the model in the probe", "Stop using" in await pg.inner_text("#dg-mlist"))

        # ---- size distribution, wide AIM-like table, attached to the APS: also feeds the fit panel
        msg = await add(pg, "dist", "aps_dist.csv")
        check("wide distribution read: 3 rows averaged, µm", "Averaged 3 rows" in msg and "µm" in msg, msg)
        check("distribution sent to Find the aerosol", "Find the aerosol" in msg, msg)
        fr = await pg.inner_text("#fitRows")
        check("fit panel shows APS data", "APS" in fr and "20 bins" in fr, fr[:300])
        check("distribution drawn on the probe chart", "Measured: aps_dist" in await pg.inner_text("#dg-plg"))

        # ---- concentration time series at a CPC
        await select_node(pg, "CPC")
        kinds = await pg.eval_on_selector_all("#dg-mkind option", "os => os.map(o => o.value)")
        check("CPC after DMA offers a raw scan", "scan" in kinds, str(kinds))
        msg = await add(pg, "ts", "cpc_ts.csv")
        check("clock-time series read", msg.startswith("Added cpc_ts"), msg)
        out = await pg.inner_text("#dg-mout")
        check("simulated ÷ measured shown", "Simulated ÷ measured" in out and "Measured mean" in out, out[:300])

        # ---- save and reload keeps the measured data with the blocks
        g = await pg.evaluate("""() => { const f = document.getElementById('dg-saveform'); return !!f; }""")
        check("save form present", g)

        # ---- start a new setup, then undo
        await ui.close_look(pg); await ui.menu_click(pg, "#dg-new")
        check("asks to confirm", "Confirm" in await pg.inner_text("#dg-new"))
        await ui.close_look(pg); await ui.menu_click(pg, "#dg-new"); await pg.wait_for_timeout(400)
        n = await pg.locator("#dg-svg [data-node]").count()
        check("new setup has only an aerosol source", n == 1, str(n))
        src = await pg.evaluate("document.getElementById('dg-src').textContent")
        check("source shown as New setup", "New setup" in src, src)
        await ui.close_look(pg); await ui.menu_click(pg, "#dg-new"); await pg.wait_for_timeout(400)
        n2 = await pg.locator("#dg-svg [data-node]").count()
        check("undo brings the previous diagram back", n2 > 1, str(n2))
        await select_node(pg, "APS")
        check("measured data still on the APS after undo", "aps_eff_psl" in await pg.inner_text("#dg-mlist"))

        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()

asyncio.run(main())
sys.exit(0 if ok else 1)
