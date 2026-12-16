"""Input and output circles, click vs drag, and changing an instrument's type. Run after `python3 build.py`."""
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
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 2000, "height": 1100})   # a big screen
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("file://" + str(ROOT / "index.html")); await pg.evaluate("localStorage.clear()"); await pg.reload()
        done = "document.getElementById('status').textContent.startsWith('Done')"
        await pg.wait_for_function(done, timeout=60000)
        await ui.menu_click(pg, "#dg-new"); await ui.menu_click(pg, "#dg-new"); await pg.wait_for_timeout(300)
        await pg.select_option("#dg-add", "inst"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(300)
        src = pg.locator('#dg-svg [data-node][aria-label^="Aerosol source"]'); inst = pg.locator('#dg-svg [data-node][aria-label^="CPC"]')
        check("source: output circle only", await src.locator("[data-port]").count() == 1 and await src.locator("[data-port-in]").count() == 0)
        check("instrument: input circle, no output circle", await inst.locator("[data-port-in]").count() == 1 and await inst.locator("[data-port]").count() == 0)
        await pg.select_option("#dg-add", "imp"); await pg.click("#dg-addbtn"); await pg.wait_for_timeout(300)
        imp = pg.locator('#dg-svg [data-node][aria-label^="Impactor"]')
        check("impactor (air passes through): input and output circles", await imp.locator("[data-port-in]").count() == 1 and await imp.locator("[data-port]").count() == 1)
        await imp.locator("rect.box").click(); await pg.click("#dgi-del"); await pg.wait_for_timeout(300)
        # a click with 2 px of jitter still selects the block (big screen: that is well under one diagram unit... or more)
        await pg.click("#dg-svg", position={"x": 5, "y": 5}); await pg.wait_for_timeout(200)
        bx = await inst.locator("rect.box").bounding_box(); x, y = bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2
        await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + 2, y + 1); await pg.mouse.up(); await pg.wait_for_timeout(300)
        check("jittery click selects the block and doesn't move it", await pg.is_visible("#dgi-type") and abs((await inst.locator("rect.box").bounding_box())["x"] - bx["x"]) < 2)
        # Safari: the click that ends a block press goes to the <svg> (pointer capture); it must not deselect
        await pg.click("#dg-svg", position={"x": 5, "y": 5}); await pg.wait_for_timeout(500)
        bx = await inst.locator("rect.box").bounding_box(); cx, cy = bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2
        await inst.dispatch_event("pointerdown", {"pointerId": 7, "clientX": cx, "clientY": cy, "bubbles": True})
        await pg.evaluate(f"""() => {{ const s = document.getElementById('dg-svg');
          s.dispatchEvent(new PointerEvent('pointerup', {{ pointerId: 7, clientX: {cx}, clientY: {cy}, bubbles: true }}));
          s.dispatchEvent(new MouseEvent('click', {{ clientX: {cx}, clientY: {cy}, bubbles: true }})); }}""")
        await pg.wait_for_timeout(300)
        check("Safari-style click (sent to the canvas) keeps the block selected", await pg.is_visible("#dgi-type"))
        await pg.select_option("#dgi-type", "aps"); await pg.wait_for_timeout(300)
        aps = pg.locator('#dg-svg [data-node][aria-label^="APS"]')
        check("Type CPC → APS: block becomes an APS", await aps.count() == 1 and "is now an APS" in await pg.inner_text("#dg-applymsg"), await pg.inner_text("#dg-applymsg"))
        mv = await pg.eval_on_selector("#dgi-p-model", "e => [e.value, [...e.options].map(o => o.textContent).join('|')]") if await pg.locator("#dgi-p-model").count() else ["", ""]
        check("APS settings are the APS's own (no CPC model)", "tsi-37" not in mv[0] and "3750" not in mv[1], str(mv)[:200])
        # drag from the APS's input circle onto the source: a tube from source to APS
        pin = await aps.locator("[data-port-in]").bounding_box(); sb = await src.locator("rect.box").bounding_box()
        await pg.mouse.move(pin["x"] + 6, pin["y"] + 6); await pg.mouse.down(); await pg.mouse.move(sb["x"] + 40, sb["y"] + 20, steps=5); await pg.mouse.up(); await pg.wait_for_timeout(400)
        check("drag from the input circle to the source: tube source → APS", "APS path: Aerosol source → APS" in await pg.inner_text("#dg-path"), await pg.inner_text("#dg-path"))
        # a real drag still moves a block
        bx = await aps.locator("rect.box").bounding_box(); x, y = bx["x"] + 40, bx["y"] + 20
        await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + 60, y + 40, steps=6); await pg.mouse.up(); await pg.wait_for_timeout(300)
        check("dragging moves the block", (await aps.locator("rect.box").bounding_box())["x"] > bx["x"] + 20)
        await pg.click("#run"); await pg.wait_for_function(done, timeout=60000)
        check("runs with the APS", "APS" in await pg.inner_text("#lg1"))
        check("no page errors", not errs, "; ".join(errs[:2]))
        await pg.screenshot(path=str(ROOT.parent / "ports.png"), clip={"x": 0, "y": 60, "width": 1500, "height": 420})
        await b.close()
asyncio.run(main()); sys.exit(0 if ok else 1)
