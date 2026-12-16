// In-memory stand-in for the parts of supabase-js that src/backend.js uses.
// Loaded by tests/browser_backend.py in place of the CDN library, so the page's
// sign-in, library and saved-setup paths can be checked without the network.
// Signed in when localStorage "fake_user" holds a user id.
var supabase = (function () {
  var DB = JSON.parse(localStorage.getItem("fake_db") || "null") || {
    profiles: [{ id: "u-sd", display_name: "S. Dhaniyala" }, { id: "u-x", display_name: "Other user" }],
    editors: [{ user_id: "u-sd" }],
    library_entries: [{ id: "l1", owner: "u-x", kind: "contrib", name: "CPC 3756 NaCl", body: { kind: "data", component: "cpc_eff", x: [2, 3, 5, 10], y: [0.1, 0.4, 0.9, 1] }, reviewed: false, visibility: "public", created_at: "2026-12-10T10:00:00Z" }],
    setups: [], streams: [], feedback: [],
  };
  if (!DB.feedback) DB.feedback = [];
  var calls = (window.__fakeCalls = []);
  function save() { localStorage.setItem("fake_db", JSON.stringify(DB)); }
  var n = 0; function uid() { n += 1; return "id-" + Date.now() + "-" + n; }
  function me() { return localStorage.getItem("fake_user") || null; }
  function visible(table, r) {
    var u = me();
    if (table === "setups" || table === "library_entries" || table === "streams") return r.visibility === "public" || r.owner === u;
    if (table === "profiles" || table === "editors") return !!u;
    return true;
  }
  function Q(table) { this.t = table; this.f = []; this.op = "select"; this.single = false; this.rows = null; this.wantRows = false; }
  Q.prototype.select = function () { if (this.op !== "select") this.wantRows = true; return this; };
  Q.prototype.eq = function (k, v) { this.f.push(function (r) { return r[k] === v; }); return this; };
  Q.prototype.in = function (k, vs) { this.f.push(function (r) { return vs.indexOf(r[k]) >= 0; }); return this; };
  Q.prototype.order = function () { return this; };
  Q.prototype.limit = function () { return this; };
  Q.prototype.maybeSingle = function () { this.single = true; return this; };
  Q.prototype.insert = function (row) { this.op = "insert"; this.rows = [].concat(row); return this; };
  Q.prototype.delete = function () { this.op = "delete"; return this; };
  Q.prototype.update = function (v) { this.op = "update"; this.vals = v; return this; };
  Q.prototype.then = function (ok, bad) {
    var self = this, t = DB[this.t], u = me();
    calls.push(this.op + ":" + this.t);
    var res;
    if (this.op === "insert" && this.t === "feedback") {   // anyone may send feedback, signed in or not
      this.rows.forEach(function (r) { t.push(Object.assign({ id: uid(), user_id: u, created_at: new Date().toISOString(), handled: false }, r)); });
      save(); res = { data: null, error: null };
    } else if (this.op === "insert") {
      if (!u) res = { data: null, error: { code: "42501", message: "not signed in" } };
      else {
        this.rows.forEach(function (r) { t.push(Object.assign({ id: uid(), owner: u, created_at: new Date().toISOString(), reviewed: false }, r)); });
        save(); res = { data: null, error: null };
      }
    } else if (this.op === "update") {   // like the real policies: own profile, own setups and library entries
      var hit = t.filter(function (r) { return self.f.every(function (f) { return f(r); }) && u && (self.t === "profiles" ? r.id === u : r.owner === u); });
      hit.forEach(function (r) { var was = r.visibility; Object.assign(r, self.vals);   // like the publishing trigger
        if (r.visibility === "public" && was !== "public") { r.published_at = new Date().toISOString(); r.license = "CC-BY-4.0"; r.reviewed = false; }
        if (r.visibility === "private") { r.published_at = null; r.license = null; } }); save();
      res = { data: hit.map(function (r) { return { id: r.id }; }), error: null };
    } else if (this.op === "delete") {
      var gone = t.filter(function (r) { return self.f.every(function (f) { return f(r); }) && u && (r.owner === u || DB.editors.some(function (e) { return e.user_id === u; })); });
      DB[this.t] = t.filter(function (r) { return gone.indexOf(r) < 0; }); save();
      res = { data: gone.map(function (r) { return { id: r.id }; }), error: null };
    } else {
      var rows = t.filter(function (r) { return visible(self.t, r) && self.f.every(function (f) { return f(r); }); });
      res = { data: this.single ? (rows[0] || null) : rows, error: null };
    }
    return Promise.resolve(res).then(ok, bad);
  };
  function createClient(url, key) {
    window.__fakeConfig = { url: url, key: key };
    return {
      auth: {
        getSession: function () { var u = me(); return Promise.resolve({ data: { session: u ? { user: { id: u } } : null } }); },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        signInWithOAuth: function (o) { window.__signInWith = o; return Promise.resolve({}); },
        signInWithOtp: function (o) { window.__otp = o; return Promise.resolve({ data: {}, error: null }); },
        signOut: function () { localStorage.removeItem("fake_user"); return Promise.resolve({}); },
      },
      from: function (t) { return new Q(t); },
      rpc: function (fn, args) {
        calls.push("rpc:" + fn); var u = me();
        if (fn === "set_reviewed") {
          if (!DB.editors.some(function (e) { return e.user_id === u; })) return Promise.resolve({ data: null, error: { message: "only editors" } });
          DB.library_entries.forEach(function (r) { if (r.id === args.p_entry) r.reviewed = args.p_reviewed; }); save();
          return Promise.resolve({ data: null, error: null });
        }
        if (fn === "create_stream") {
          var id = uid(); DB.streams.push({ id: id, owner: u, name: args.p_name, instrument: args.p_instrument, visibility: "private", created_at: new Date().toISOString(), last_scan_at: null }); save();
          return Promise.resolve({ data: [{ stream_id: id, token: "ab".repeat(32) }], error: null });
        }
        return Promise.resolve({ data: null, error: { message: "unknown" } });
      },
    };
  }
  return { createClient: createClient };
})();
