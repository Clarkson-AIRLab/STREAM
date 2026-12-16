"""Browser check of sign-in, library and saved setups on the GitHub Pages path.

Uses tests/fake_supabase.js in place of the real Supabase library, so it runs
offline. Run after `python3 build.py`:  python3 tests/browser_backend.py
"""
import asyncio, json, re, sys, tempfile
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
html = (ROOT / "index.html").read_text()
fake = (ROOT / "tests" / "fake_supabase.js").read_text()
# swap the CDN library (and its integrity hash) for the stand-in
html, n = re.subn(r'<script src="https://cdn\.jsdelivr\.net/npm/@supabase/[^"]+"[^>]*></script>',
                  "<script>" + fake + "</script>", html)
assert n == 1, "Supabase script tag not found"
tmp = Path(tempfile.mkdtemp()) / "index.html"
tmp.write_text(html)

ok = True
def check(name, cond):
    global ok
    ok &= bool(cond)
    print(("PASS " if cond else "FAIL ") + name)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={"width": 1300, "height": 1000})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_" not in m.text else None)
        url = "file://" + str(tmp)
        await pg.goto(url)
        await pg.evaluate("localStorage.clear()")
        await pg.goto(url)
        await pg.wait_for_function("document.getElementById('acct').textContent.trim().length > 0", timeout=20000)

        # ---- signed out
        check("config is the lab project", (await pg.evaluate("window.__fakeConfig.url")).endswith("nsqwcgivsbbscwpmakev.supabase.co"))
        check("signed out: sign-in button", "Sign in" in await pg.inner_text("#acct") and not await pg.is_visible("#acct-pop"))
        await pg.wait_for_function("document.getElementById('libstate').textContent !== 'Connecting…'", timeout=10000)
        check("signed out: library says sign in", (await pg.inner_text("#libstate")) == "Sign in to contribute")
        await pg.wait_for_function("document.getElementById('contribs').textContent.includes('CPC 3756')", timeout=10000)
        check("signed out: public library entry listed", True)
        await pg.click("#acct-in"); await pg.wait_for_timeout(150)
        check("sign-in menu offers GitHub and email", await pg.is_visible("#acct-gh") and await pg.is_visible("#acct-mail"))
        await pg.fill("#acct-mail", "not-an-address"); await pg.click("#acct-send"); await pg.wait_for_timeout(100)
        check("email: bad address rejected (browser or page)", await pg.evaluate("window.__otp") is None)
        await pg.fill("#acct-mail", "someone@example.org"); await pg.fill("#acct-nm", "A. Tester"); await pg.click("#acct-send"); await pg.wait_for_timeout(200)
        o = await pg.evaluate("window.__otp")
        check("email: link requested with name, returning here", o and o["email"] == "someone@example.org" and o["options"]["data"]["full_name"] == "A. Tester" and o["options"]["emailRedirectTo"].startswith("file://"))
        check("email: tells the user to check their inbox", "Check someone@example.org" in await pg.inner_text("#acct-msg"))
        await pg.click("#acct-gh")
        await pg.wait_for_timeout(200)
        w = await pg.evaluate("window.__signInWith")
        check("sign-in asks GitHub and returns to this page", w["provider"] == "github" and w["options"]["redirectTo"].startswith("file://"))

        # ---- signed in as an editor
        await pg.evaluate("localStorage.setItem('fake_user', 'u-sd')")
        await pg.goto(url)
        await pg.wait_for_function("document.getElementById('acct').textContent.includes('Dhaniyala')", timeout=20000)
        check("signed in: name and editor shown", "S. Dhaniyala · editor" in await pg.inner_text("#acct"))
        await pg.click("#acct-name"); await pg.fill("#acct-rni", "Suresh D."); await pg.click("#acct-rn button"); await pg.wait_for_timeout(300)
        check("name can be changed", "Suresh D." in await pg.inner_text("#acct") and json.loads(await pg.evaluate("localStorage.getItem('fake_db')"))["profiles"][0]["display_name"] == "Suresh D.")
        await pg.click("#acct-name"); await pg.fill("#acct-rni", "S. Dhaniyala"); await pg.click("#acct-rn button"); await pg.wait_for_timeout(300)
        await pg.wait_for_function("document.getElementById('libstate').textContent.startsWith('Connected')", timeout=10000)
        check("signed in: can review", "you can review" in await pg.inner_text("#libstate"))
        await pg.click("#viewToggle")
        await pg.wait_for_selector("[data-review]", timeout=10000)
        check("contributor name shown", "Other user" in await pg.inner_text("#contribs"))
        await pg.click("[data-review]")
        await pg.wait_for_function("document.getElementById('contribs').textContent.includes('Reviewed')", timeout=10000)
        db = json.loads(await pg.evaluate("localStorage.getItem('fake_db')"))
        check("review mark stored", db["library_entries"][0]["reviewed"] is True)

        # add a contribution through the existing form
        await pg.evaluate("""() => {
          document.getElementById('fd-name').value = 'My impactor curve';
          document.getElementById('fd-comp').value = 'impactor';
          document.getElementById('fd-csv').value = '100,1\\n500,0.9\\n1000,0.4\\n2000,0.05';
          document.getElementById('f-data').requestSubmit();
        }""")
        await pg.wait_for_function("document.getElementById('contribs').textContent.includes('My impactor curve')", timeout=10000)
        db = json.loads(await pg.evaluate("localStorage.getItem('fake_db')"))
        mine = [r for r in db["library_entries"] if r["name"] == "My impactor curve"]
        check("contribution stored as public library entry", mine and mine[0]["visibility"] == "public" and mine[0]["body"]["component"] == "impactor" and "by" not in mine[0]["body"])

        # save a setup, private by default
        check("share box shown when signed in", not await pg.evaluate("document.getElementById('dg-share-wrap').hidden"))
        await pg.wait_for_function("document.getElementById('status').textContent.startsWith('Done')", timeout=60000)
        await pg.evaluate("""() => { document.getElementById('dg-name').value = 'Test train'; document.getElementById('dg-saveform').requestSubmit(); }""")
        await pg.wait_for_function("document.getElementById('dg-savemsg').textContent.startsWith('Saved')", timeout=10000)
        check("setup saved privately", (await pg.inner_text("#dg-savemsg")) == "Saved. Only you can see it.")
        db = json.loads(await pg.evaluate("localStorage.getItem('fake_db')"))
        check("setup stored with its graph", db["setups"] and db["setups"][0]["visibility"] == "private" and db["setups"][0]["config"]["graph"]["nodes"])
        check("setup stored with a runnable job for the Claude connector", db["setups"][0]["config"]["job"]["params"]["qa"] > 0 and db["setups"][0]["config"]["job"]["measured"] is None)
        await pg.wait_for_function("document.getElementById('dg-saved').textContent.includes('Test train')", timeout=10000)
        check("saved setup listed", True)

        # make a stream
        await pg.click("#acct-streams")
        await pg.fill("#st-name", "AIRlab APS")
        await pg.click("#st-form button[type=submit]")
        await pg.wait_for_selector("#st-token:not([hidden])", timeout=10000)
        cfg = json.loads(await pg.input_value("#st-cfg"))
        check("stream token and bridge settings shown once", cfg["token"] == "ab" * 32 and cfg["url"].endswith(".supabase.co") and cfg["anon_key"].startswith("sb_publishable_"))
        await pg.wait_for_function("document.getElementById('st-list').textContent.includes('AIRlab APS')", timeout=10000)
        check("stream listed", True)
        await pg.click("#st-close")
        check("token cleared on close", (await pg.input_value("#st-cfg")) == "")
        await pg.screenshot(path=str(ROOT.parent / "shot_signedin.png"), clip={"x": 0, "y": 0, "width": 1300, "height": 300})

        # ---- signed in, not an editor
        await pg.evaluate("localStorage.setItem('fake_user', 'u-x')")
        await pg.goto(url)
        await pg.wait_for_function("document.getElementById('acct').textContent.includes('Other user')", timeout=20000)
        await pg.wait_for_function("document.getElementById('libstate').textContent.startsWith('Connected')", timeout=10000)
        check("non-editor: no review rights", "review" not in await pg.inner_text("#libstate"))
        await pg.click("#viewToggle")
        await pg.wait_for_timeout(500)
        check("non-editor: does not see the private setup", "Test train" not in await pg.inner_text("#dg-saved"))

        check("no page errors", not errs)
        if errs: print(errs)
        await b.close()

asyncio.run(main())
sys.exit(0 if ok else 1)
