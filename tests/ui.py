"""Helpers for the browser tests: controls that live in menus and the block window."""
async def menu(pg):
    if await pg.locator("#dg-menu").is_hidden(): await pg.click("#dg-menu-btn")
async def template(pg, key):
    await menu(pg); await pg.select_option("#dg-tpl", key)
async def menu_click(pg, sel):
    await menu(pg); await pg.click(sel)
async def units(pg, sel, val):
    if not await pg.evaluate("document.querySelector('.dg-unitsmenu').open"): await pg.click(".dg-unitsmenu > summary")
    await pg.select_option(sel, val)
async def look(pg):
    """Open the block window for the selected block (probe, transfer function, measured data)."""
    if not await pg.evaluate("document.getElementById('blockDlg').open"): await pg.click(".dg-look")
    await pg.wait_for_timeout(200)
async def close_look(pg):
    if await pg.evaluate("document.getElementById('blockDlg').open"): await pg.click("#blockDlgClose")
async def page(pg, name):
    await pg.click(f'[data-page-link="{name}"]'); await pg.wait_for_timeout(300)
