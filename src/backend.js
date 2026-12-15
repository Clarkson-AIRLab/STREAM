// STREAM backend adapter (GitHub Pages).
//
// On claude.ai the page uses claude.ai's own storage through window.claude.
// Everywhere else it uses the lab's Supabase project. To keep one code path,
// this file gives the page the same small interface window.claude offers:
//   window.claude.use("user") -> { id, canEdit, can, profiles }
//   window.claude.use("db")   -> { collection(name), doc(path) }
// backed by Supabase tables:
//   collection "contrib"        -> library_entries (kind 'contrib', public)
//   collection "setups"         -> setups (private unless shared)
//   doc "moderation/reviews"    -> library_entries.reviewed, via set_reviewed()
// It also draws the sign-in button and the "Instrument streams" panel.
(function () {
  "use strict";
  const CFG = self.STREAM_SUPABASE;
  if (window.claude && window.claude.use) return;            // hosted on claude.ai
  if (!CFG || !CFG.url || !CFG.publishable_key) return;

  const POLL_MS = 60000;
  const B = { client: null, session: null, profile: null, editor: false };
  window.STREAM_BACKEND = B;

  function err(code, message) { const e = new Error(message || code); e.code = code; return e; }

  B.makeClient = function (lib) {
    return lib.createClient(CFG.url, CFG.publishable_key, {
      auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    });
  };

  B.ready = (async () => {
    const lib = window.supabase;
    if (!lib || !lib.createClient) return null;               // library blocked or offline
    B.client = B.makeClient(lib);
    try { const { data } = await B.client.auth.getSession(); B.session = data && data.session || null; } catch (e) { B.session = null; }
    if (B.session) {
      try {
        const { data } = await B.client.from("profiles").select("id, display_name").eq("id", B.session.user.id).maybeSingle();
        B.profile = data || null;
      } catch (e) { B.profile = null; }
      try {
        const { data } = await B.client.from("editors").select("user_id").eq("user_id", B.session.user.id);
        B.editor = !!(data && data.length);
      } catch (e) { B.editor = false; }
    }
    // A sign-in or sign-out in another tab: reload so every part of the page agrees.
    B.client.auth.onAuthStateChange((ev, s) => {
      const was = B.session && B.session.user.id, now = s && s.user && s.user.id;
      if ((ev === "SIGNED_IN" || ev === "SIGNED_OUT") && was !== now) location.reload();
    });
    return B.client;
  })();

  B.signIn = async function () {
    await B.ready; if (!B.client) return;
    const back = location.href.split("#")[0];
    await B.client.auth.signInWithOAuth({ provider: "github", options: { redirectTo: back } });
  };
  B.signOut = async function () {
    await B.ready; if (!B.client) return;
    try { await B.client.auth.signOut(); } finally { location.reload(); }
  };
  const me = () => (B.session && B.session.user && B.session.user.id) || null;
  function need(sign) { if (sign && !me()) throw err("not_signed_in", "Sign in with GitHub first."); }
  function check(res) { if (res && res.error) throw err(res.error.code === "42501" ? "invalid_argument" : "backend_error", res.error.message); return res; }

  // ---------------------------------------------------------------- collections
  const listeners = { contrib: new Set(), setups: new Set(), reviews: new Set() };
  const cache = { contrib: [], setups: [] };

  async function fetchContrib() {
    const res = check(await B.client.from("library_entries")
      .select("id, owner, name, body, reviewed, created_at").eq("kind", "contrib").order("created_at", { ascending: false }).limit(1000));
    cache.contrib = res.data || [];
    return cache.contrib;
  }
  async function fetchSetups() {
    const res = check(await B.client.from("setups")
      .select("id, owner, name, config, visibility, created_at").order("created_at", { ascending: false }).limit(500));
    cache.setups = res.data || [];
    return cache.setups;
  }
  const snap = (docs) => ({ docs, exists: true });
  const asDoc = (id, obj) => ({ id, data: () => obj });

  function emitContrib(onErr) {
    return fetchContrib().then((rows) => {
      const docs = rows.map((r) => asDoc(r.id, Object.assign({}, r.body, { name: r.name, by: r.owner, at: r.created_at })));
      listeners.contrib.forEach((cb) => cb(snap(docs)));
      const reviews = {}; rows.forEach((r) => { if (r.reviewed) reviews[r.id] = true; });
      listeners.reviews.forEach((cb) => cb({ exists: true, data: () => reviews }));
    }).catch((e) => { if (onErr) onErr(e); });
  }
  function emitSetups(onErr) {
    return fetchSetups().then((rows) => {
      const docs = rows.map((r) => asDoc(r.id, Object.assign({}, r.config, { name: r.name, by: r.owner, at: r.created_at, visibility: r.visibility })));
      listeners.setups.forEach((cb) => cb(snap(docs)));
    }).catch((e) => { if (onErr) onErr(e); });
  }
  B.refresh = () => Promise.all([emitContrib(), emitSetups()]);
  let poll = null;
  function startPolling() {
    if (poll) return;
    poll = setInterval(() => { if (!document.hidden) B.refresh(); }, POLL_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) B.refresh(); });
  }

  function stripMeta(doc) { const o = Object.assign({}, doc); delete o.by; delete o.at; delete o.share; return o; }

  const db = {
    collection(name) {
      if (name === "contrib") return {
        async add(doc) {
          need(true);
          const body = stripMeta(doc); delete body.name;
          check(await B.client.from("library_entries").insert({ kind: "contrib", name: String(doc.name || "Untitled").slice(0, 200), body, visibility: "public" }));
          emitContrib();
        },
        onSnapshot(cb, onErr) { listeners.contrib.add(cb); startPolling(); emitContrib(onErr); return () => listeners.contrib.delete(cb); },
      };
      if (name === "setups") return {
        async add(doc) {
          need(true);
          const config = stripMeta(doc); delete config.name;
          check(await B.client.from("setups").insert({ name: String(doc.name || "Untitled").slice(0, 80), config, visibility: doc.share ? "public" : "private" }));
          emitSetups();
        },
        onSnapshot(cb, onErr) { listeners.setups.add(cb); startPolling(); emitSetups(onErr); return () => listeners.setups.delete(cb); },
      };
      throw err("unknown_collection", name);
    },
    doc(path) {
      const [col, id] = String(path).split("/");
      if (col === "moderation" && id === "reviews") return {
        onSnapshot(cb) { listeners.reviews.add(cb); startPolling(); emitContrib(); return () => listeners.reviews.delete(cb); },
        async set(next) {
          need(true);
          const want = next || {};
          const changes = cache.contrib.filter((r) => !!want[r.id] !== !!r.reviewed);
          for (const r of changes) check(await B.client.rpc("set_reviewed", { p_entry: r.id, p_reviewed: !!want[r.id] }));
          emitContrib();
        },
      };
      const table = col === "contrib" ? "library_entries" : col === "setups" ? "setups" : null;
      if (!table) throw err("unknown_doc", path);
      return {
        async delete() {
          need(true);
          const res = check(await B.client.from(table).delete().eq("id", id).select("id"));
          if (!res.data || !res.data.length) throw err("invalid_argument", "Not allowed to remove this entry.");
          if (col === "contrib") emitContrib(); else emitSetups();
        },
      };
    },
  };

  const user = {
    async id() { return me(); },
    async canEdit() { return !!B.editor; },
    async can() { return !!me(); },
    async profiles(ids) {
      const out = {};
      if (!me() || !ids || !ids.length) return out;
      const res = await B.client.from("profiles").select("id, display_name").in("id", ids.slice(0, 200));
      (res.data || []).forEach((p) => { out[p.id] = { name: p.display_name || "STREAM user" }; });
      return out;
    },
  };

  window.claude = {
    stream_backend: true,
    async use(name) {
      await B.ready;
      if (!B.client) throw err("unavailable");
      if (name === "db") return db;
      if (name === "user") return user;
      throw err("not_available", name);                      // e.g. "sample": schematic reading is not on GitHub Pages yet
    },
  };

  // ---------------------------------------------------------------- account bar and streams panel
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const $ = (id) => document.getElementById(id);

  async function drawAccount() {
    const box = $("acct"); if (!box) return;
    await B.ready;
    if (!B.client) { box.innerHTML = `<span class="pill" title="The sign-in service could not be reached">Sign-in unavailable</span>`; return; }
    if (!B.session) {
      box.innerHTML = `<button type="button" class="btn" id="acct-in">Sign in with GitHub</button>`;
      $("acct-in").addEventListener("click", () => { $("acct-in").disabled = true; B.signIn().catch(() => { $("acct-in").disabled = false; }); });
      return;
    }
    const name = (B.profile && B.profile.display_name) || "signed in";
    box.innerHTML = `<span class="acct-name" title="Signed in with GitHub">${esc(name)}${B.editor ? " · editor" : ""}</span>
      <button type="button" class="btn ghost" id="acct-streams">Instrument streams</button>
      <button type="button" class="btn ghost" id="acct-out">Sign out</button>`;
    $("acct-out").addEventListener("click", () => B.signOut());
    $("acct-streams").addEventListener("click", openStreams);
  }

  async function openStreams() {
    const dlg = $("streams-dlg"); if (!dlg) return;
    $("st-token").hidden = true; $("st-msg").textContent = "";
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
    await listStreams();
  }
  async function listStreams() {
    const box = $("st-list");
    const res = await B.client.from("streams").select("id, name, instrument, visibility, created_at, last_scan_at").eq("owner", me()).order("created_at", { ascending: false });
    if (res.error) { box.innerHTML = `<div class="empty">Couldn't load your streams.</div>`; return; }
    const rows = res.data || [];
    box.innerHTML = rows.length ? rows.map((s) => `<div class="row"><div class="nm"><b>${esc(s.name)}</b><small>${esc(s.instrument)} · ${s.last_scan_at ? "last scan " + esc(new Date(s.last_scan_at).toLocaleString()) : "no scans yet"} · ${esc(s.visibility)}</small></div>
      <span class="acts" style="display:flex;gap:6px"><button type="button" class="small" data-rotate="${esc(s.id)}">New token</button></span></div>`).join("")
      : `<div class="empty">No streams yet. Make one for each instrument that will send data.</div>`;
  }
  function showToken(streamId, token) {
    const cfg = { url: CFG.url, anon_key: CFG.publishable_key, token };
    $("st-cfg").value = JSON.stringify(cfg, null, 2);
    $("st-sid").textContent = streamId;
    $("st-token").hidden = false;
  }
  function wireStreams() {
    const dlg = $("streams-dlg"); if (!dlg) return;
    $("st-close").addEventListener("click", () => { $("st-cfg").value = ""; dlg.close ? dlg.close() : dlg.removeAttribute("open"); });
    $("st-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = $("st-name").value.trim(), inst = $("st-inst").value;
      if (!name) { $("st-msg").textContent = "Give the stream a name."; return; }
      $("st-msg").textContent = "Making the stream…";
      const res = await B.client.rpc("create_stream", { p_name: name.slice(0, 80), p_instrument: inst });
      const row = res.data && res.data[0];
      if (res.error || !row) { $("st-msg").textContent = "Couldn't make the stream."; return; }
      $("st-msg").textContent = ""; $("st-name").value = "";
      showToken(row.stream_id, row.token); listStreams();
    });
    $("st-list").addEventListener("click", async (e) => {
      const b = e.target.closest("[data-rotate]"); if (!b) return;
      if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Confirm: old token stops working"; return; }
      const res = await B.client.rpc("rotate_stream_token", { p_stream: b.dataset.rotate });
      if (res.error || !res.data) { $("st-msg").textContent = "Couldn't make a new token."; return; }
      showToken(b.dataset.rotate, res.data); listStreams();
    });
    $("st-copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText($("st-cfg").value); $("st-copy").textContent = "Copied"; }
      catch (e) { $("st-cfg").select(); $("st-copy").textContent = "Press Ctrl/Cmd+C"; }
      setTimeout(() => { $("st-copy").textContent = "Copy"; }, 2500);
    });
  }

  function start() { drawAccount(); wireStreams(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
