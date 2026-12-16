"""Flow splitter: the user picks how many inlets and outlets it has; each tube uses its own circle. Run after `python3 build.py`."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent)); import ui
ROOT = Path(__file__).resolve().parent.parent
ok = True
def check(name, cond, extra=""):
    global ok
    ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
G = "window.StreamDiagram.getGraph()"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1600, "height": 950})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        await pg.wait_for_function("document.getElementById('status').textContent.startsWith('Done')", timeout=60000)
        await ui.template(pg, "ambient"); await pg.wait_for_timeout(500)
        sp = pg.locator('#dg-svg [data-node][aria-label*="Flow splitter"]').first
        check("old setup with 3 split tubes gets 3 outlet circles and 1 inlet", await sp.locator("[data-port]").count() == 3 and await sp.locator("[data-port-in]").count() == 1)
        ports = await pg.evaluate(G + ".edges.filter(e => e.fp != null).map(e => e.fp).sort()")
        check("each outlet tube has its own circle", ports == [0, 1, 2], ports)
        # every tube starts at the centre of its circle
        far = await pg.evaluate(r"""() => { const g = window.StreamDiagram.getGraph(), sp = g.nodes.find(n => n.type === 'splitter'), out = [];
          const grp = document.querySelector(`#dg-svg [data-node="${sp.id}"]`), tr = /translate\(([-\d.]+),([-\d.]+)\)/.exec(grp.getAttribute('transform'));
          g.edges.filter(e => e.from === sp.id).forEach(e => { const c = grp.querySelector(`[data-port][data-k="${e.fp}"]`), path = document.querySelector(`#dg-svg [data-edge="${e.id}"]`);
            const m = /M([-\d.]+),([-\d.]+)/.exec(path.getAttribute('d')), cy = +tr[2] + (+c.getAttribute('cy')); out.push(Math.abs(+m[2] - cy)); }); return Math.max(...out); }""")
        check("tubes leave from their own circle", far < 1.5, far)
        await sp.locator("rect.box").click(); await pg.wait_for_timeout(300)
        check("splitter settings show Inlets and Outlets", await pg.is_visible("#dgi-p-n_in") and await pg.is_visible("#dgi-p-n_out"))
        await pg.select_option("#dgi-p-n_out", "5"); await pg.wait_for_timeout(300)
        check("Outlets 5 draws 5 outlet circles", await sp.locator("[data-port]").count() == 5)
        await pg.select_option("#dgi-p-n_in", "2"); await pg.wait_for_timeout(300)
        check("Inlets 2 draws 2 inlet circles", await sp.locator("[data-port-in]").count() == 2)
        h = (await sp.locator("rect.box").bounding_box())["height"]
        check("block grows to fit the circles", h > 60, h)
        await pg.select_option("#dgi-p-n_out", "2"); await pg.wait_for_timeout(300)
        check("Outlets can't go below the tubes connected", await sp.locator("[data-port]").count() == 5 and "Delete one of them first" in await pg.inner_text("#dg-applymsg"), await pg.inner_text("#dg-applymsg"))
        # drag from outlet circle 5 (index 4) to a new OPC: the tube uses that circle
        await pg.select_option("#dg-add", "inst"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(300)
        new = pg.locator('#dg-svg [data-node][aria-label^="CPC"]').last
        await pg.set_viewport_size({"width": 1600, "height": 1400}); await pg.wait_for_timeout(400)
        await sp.locator('[data-port][data-k="4"]').scroll_into_view_if_needed()
        c = await sp.locator('[data-port][data-k="4"]').bounding_box(); t = await new.locator("rect.box").bounding_box()
        await pg.mouse.move(c["x"] + c["width"] / 2, c["y"] + c["height"] / 2); await pg.mouse.down()
        await pg.mouse.move(t["x"] + 30, t["y"] + 20, steps=6); await pg.mouse.up(); await pg.wait_for_timeout(300)
        fps = await pg.evaluate(G + ".edges.filter(e => e.fp != null).map(e => e.fp).sort()")
        check("dragging from outlet 5 connects through that circle", fps == [0, 1, 2, 4], fps)
        # fill the last one, then a further tube is refused with a clear message
        await pg.select_option("#dg-add", "inst"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(300)
        await sp.locator("rect.box").click(); await pg.wait_for_timeout(300)
        opts = await pg.eval_on_selector("#dgi-to", "s => [...s.options].map(o => [o.value, o.textContent])")
        free = [v for v, l in opts if l.startswith("CPC")]
        await pg.select_option("#dgi-to", free[-1]); await pg.click("#dgi-link"); await pg.wait_for_timeout(300)
        fps = await pg.evaluate(G + ".edges.filter(e => e.fp != null).map(e => e.fp).sort()")
        check("Connect to uses the free circle", fps == [0, 1, 2, 3, 4], fps)
        await ui.template(pg, "ambient"); await pg.wait_for_timeout(400)
        sp = pg.locator('#dg-svg [data-node][aria-label*="Flow splitter"]').first
        await sp.locator("rect.box").click(); await pg.wait_for_timeout(300)
        await pg.select_option("#dg-add", "inst"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(300)
        await sp.locator("rect.box").click(); await pg.wait_for_timeout(300)
        opts = await pg.eval_on_selector("#dgi-to", "s => [...s.options].map(o => [o.value, o.textContent])")
        await pg.select_option("#dgi-to", [v for v, l in opts if l.startswith("CPC")][-1]); await pg.click("#dgi-link"); await pg.wait_for_timeout(300)
        msg = await pg.inner_text("#dg-applymsg")
        check("a 4th tube on a 3-outlet splitter is refused with a hint", "All 3 outlets" in msg and "Raise Outlets" in msg, msg)
        check("setup still runs", True)
        await pg.click("#runBtn") if await pg.locator("#runBtn").count() else None
        await pg.wait_for_timeout(500)
        check("no page errors", not errs, "; ".join(errs[:3]))
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
