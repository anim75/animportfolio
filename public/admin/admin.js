/* Tanjim Imtial — Admin panel (CV sorting & analysis, Innovator Board).
   Plain JS, renders into #adm. Data comes from /api/admin/* (cookie session). */
(() => {
  "use strict";
  const root = document.getElementById("adm");
  if (!root) return;

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const fmtDate = (ts) => new Date(ts).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Dhaka" });
  const fmtDT = (ts) => new Date(ts).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });
  const initials = (n) => String(n || "?").split(/\s+/).filter((w) => /[A-Za-z]/.test(w[0] || "")).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const titleCase = (s) => String(s || "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

  async function api(path, opts = {}) {
    const r = await fetch(path, { credentials: "same-origin", headers: opts.body ? { "content-type": "application/json" } : {}, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && path !== "/api/admin/auth") { S.user = null; render(); throw new Error(j.error || "Please sign in."); }
    if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
    return j;
  }

  let toastT;
  function toast(msg, kind = "") {
    let t = $("#admToast");
    if (!t) { t = document.createElement("div"); t.id = "admToast"; document.body.appendChild(t); }
    t.className = `adm-toast show ${kind}`;
    t.textContent = msg;
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove("show"), 3200);
  }

  // ---------- constants ----------
  const STATUSES = [
    ["new", "New", "🆕"], ["shortlist", "Shortlisted", "✓"], ["maybe", "Waiting", "⏳"],
    ["interview", "Interview", "📞"], ["hired", "Hired", "🎉"], ["rejected", "Not a fit", "✕"],
  ];
  const STATUS_LABEL = Object.fromEntries(STATUSES.map(([k, l, i]) => [k, `${i} ${l}`]));
  const POSITIONS = ["Product Manager", "Associate Product Manager", "Product Owner", "Product Designer / UI-UX", "Business Analyst", "Data Analyst", "Software Engineer", "QA / Testing", "Project Manager", "Growth / Digital Marketing", "Business Operations", "Sales / Key Account", "Other"];
  const EXP_BANDS = ["Under 1 yr", "1–2 yrs", "3–5 yrs", "6–9 yrs", "10+ yrs"];
  const AGE_BANDS = ["Under 22", "22–25", "26–30", "31–35", "36+", "Unknown"];
  const expBand = (y) => (y == null ? null : y < 1 ? EXP_BANDS[0] : y < 3 ? EXP_BANDS[1] : y < 6 ? EXP_BANDS[2] : y < 10 ? EXP_BANDS[3] : EXP_BANDS[4]);
  const ageBand = (a) => (a == null ? "Unknown" : a < 22 ? AGE_BANDS[0] : a <= 25 ? AGE_BANDS[1] : a <= 30 ? AGE_BANDS[2] : a <= 35 ? AGE_BANDS[3] : AGE_BANDS[4]);
  const eduLabel = (r) => (!r.analysed ? null : r.bsc ? "BSc / Engineering" : r.bachelor ? "Other bachelor (BBA, BA…)" : "No bachelor yet");
  const cleanLoc = (l) => { const s = String(l || "").split(/[,(]/)[0].trim(); if (!s || /^unknown$/i.test(s)) return "Unknown"; const t = titleCase(s); return t === "Chittagong" ? "Chattogram" : t; };

  // ---------- state ----------
  const S = {
    user: null, loading: true, data: null, view: "review", authTab: "login", rRole: "all", rBucket: "new", rIdx: 0, rMode: "slides", zoom: window.innerWidth > 900 ? 1.75 : 1, full: false, anim: true, slideDir: "",
    f: { q: "", role: [], pos: [], exp: [], dp: "", edu: [], loc: [], gender: [], age: [], status: [], minUx: 0, minTech: 0, minBiz: 0 },
    sort: "new", layout: "table", open: null, analysing: null, ideaQ: "", showFilters: false,
  };
  try { const v = JSON.parse(localStorage.getItem("ti_adm_ui2") || "{}"); if (v.layout) S.layout = v.layout; if (v.sort) S.sort = v.sort; } catch {}
  const saveUi = () => { try { localStorage.setItem("ti_adm_ui2", JSON.stringify({ layout: S.layout, sort: S.sort })); } catch {} };

  // ---------- data shaping ----------
  function rec(cv) {
    const a = cv.ai || {};
    const rv = cv.review || {};
    const ov = rv.ov || {};
    const pick = (k, d) => (ov[k] !== undefined && ov[k] !== "" && ov[k] !== null ? ov[k] : a[k] !== undefined ? a[k] : d);
    const analysed = !!cv.ai;
    const r = {
      id: cv.id, ts: cv.ts, name: (cv.imported && a.name) || cv.name || a.name || "—", phone: cv.phone || a.phone || "", imported: !!cv.imported, role: (cv.review && cv.review.ov && cv.review.ov.role) || cv.role || "Product", file: cv.file, size: cv.size,
      email: a.email || "", analysed,
      pos: pick("targetPosition", analysed ? "Other" : "Not analysed"),
      title: a.currentTitle || "", company: a.currentCompany || "",
      exp: analysed || ov.experienceYears !== undefined ? Number(pick("experienceYears", 0)) : null,
      dp: analysed || ov.digitalProduct !== undefined ? !!pick("digitalProduct", false) : null,
      dpy: Number(a.digitalProductYears || 0),
      bachelor: !!pick("bachelor", false), bsc: !!pick("bsc", false),
      degree: a.degree || "", uni: a.university || "",
      loc: cleanLoc(pick("location", "Unknown")),
      gender: pick("gender", "Unknown") || "Unknown",
      age: pick("age", null) == null ? null : Number(pick("age", null)),
      ageEst: ov.age !== undefined ? false : !!a.ageEstimated,
      ux: Number(pick("ux", 0)), tech: Number(pick("technical", 0)), biz: Number(pick("business", 0)),
      fit: Number(pick("productFit", 0)),
      skills: a.skills || [], inds: a.industries || [],
      summary: a.summary || "", strengths: a.strengths || "", gaps: a.gaps || "",
      status: rv.status || "new", star: rv.star || 0, note: rv.note || "", reviewedBy: rv.by || "", reviewedAt: rv.ts || 0,
      ov, raw: cv,
    };
    r.expBand = expBand(r.exp);
    r.ageBand = ageBand(r.age);
    r.edu = eduLabel(r);
    r._hay = [cv.name, cv.file, cv.phone, JSON.stringify(a)].join(" ").toLowerCase();
    return r;
  }
  const allRecs = () => (S.data ? S.data.cvs.map(rec) : []);

  function applyFilters(rs, skip) {
    const f = S.f;
    const q = f.q.trim().toLowerCase();
    return rs.filter((r) => {
      if (q && ![r.name, r.phone, r.email, r.pos, r.title, r.company, r.loc, r.degree, r.uni, r.skills.join(" "), r.inds.join(" "), r.note].join(" ").toLowerCase().includes(q)) return false;
      if (skip !== "role" && f.role.length && !f.role.includes(r.role)) return false;
      if (skip !== "pos" && f.pos.length && !f.pos.includes(r.pos)) return false;
      if (skip !== "exp" && f.exp.length && !f.exp.includes(r.expBand)) return false;
      if (skip !== "dp" && f.dp && (f.dp === "yes" ? r.dp !== true : r.dp !== false)) return false;
      if (skip !== "edu" && f.edu.length && !f.edu.includes(r.edu)) return false;
      if (skip !== "loc" && f.loc.length && !f.loc.includes(r.loc)) return false;
      if (skip !== "gender" && f.gender.length && !f.gender.includes(r.gender)) return false;
      if (skip !== "age" && f.age.length && !f.age.includes(r.ageBand)) return false;
      if (skip !== "status" && f.status.length && !f.status.includes(r.status)) return false;
      if (r.ux < f.minUx || r.tech < f.minTech || r.biz < f.minBiz) return false;
      return true;
    });
  }
  const SORTS = {
    fit: ["Best product fit", (a, b) => b.fit - a.fit || b.ts - a.ts],
    new: ["Newest first", (a, b) => b.ts - a.ts],
    exp: ["Most experience", (a, b) => (b.exp ?? -1) - (a.exp ?? -1)],
    ux: ["User Journey & UX", (a, b) => b.ux - a.ux || b.fit - a.fit],
    tech: ["Technical knowledge", (a, b) => b.tech - a.tech || b.fit - a.fit],
    biz: ["Business & Analytics", (a, b) => b.biz - a.biz || b.fit - a.fit],
    star: ["My rating", (a, b) => b.star - a.star || b.fit - a.fit],
    name: ["Name A–Z", (a, b) => a.name.localeCompare(b.name)],
  };
  const countBy = (rs, key, order) => {
    const m = new Map();
    rs.forEach((r) => { const k = typeof key === "function" ? key(r) : r[key]; if (k == null) return; m.set(k, (m.get(k) || 0) + 1); });
    let out = [...m.entries()];
    if (order) out = order.map((k) => [k, m.get(k) || 0]).filter((x) => x[1] > 0 || order.length < 8);
    else out.sort((a, b) => b[1] - a[1]);
    return out;
  };
  const activeCount = () => { const f = S.f; return f.role.length + f.pos.length + f.exp.length + (f.dp ? 1 : 0) + f.edu.length + f.loc.length + f.gender.length + f.age.length + f.status.length + (f.minUx ? 1 : 0) + (f.minTech ? 1 : 0) + (f.minBiz ? 1 : 0) + (f.q ? 1 : 0); };

  // ---------- render: auth ----------
  function authView() {
    const t = S.authTab;
    const tab = (k, l) => `<button class="adm-tab ${t === k ? "on" : ""}" data-act="authtab" data-v="${k}">${l}</button>`;
    let form = "";
    if (t === "login") form = `
      ${field("email", "Email", "email", "username")}
      ${field("password", "Password", "password", "current-password")}
      <label class="adm-check"><input type="checkbox" name="remember" checked> Keep me signed in for 14 days</label>
      <button class="adm-btn pri wide" type="submit">Sign in →</button>
      <p class="adm-sub">Forgot your password? <a href="#" data-act="authtab" data-v="reset">Reset it</a></p>`;
    else if (t === "signup") form = `
      ${field("name", "Full name", "text", "name")}
      ${field("email", "Email", "email", "username")}
      ${field("password", "Password (8+ characters)", "password", "new-password")}
      ${field("code", "Access code", "password", "off")}
      <p class="adm-hint">🔑 Only people with Tanjim's access code can create an admin account.</p>
      <button class="adm-btn pri wide" type="submit">Create account →</button>`;
    else form = `
      ${field("email", "Account email", "email", "username")}
      ${field("code", "Access code", "password", "off")}
      ${field("password", "New password (8+ characters)", "password", "new-password")}
      <p class="adm-hint">🔐 Enter the admin access code to set a new password.</p>
      <button class="adm-btn pri wide" type="submit">Reset password →</button>`;
    return `
    <div class="adm-auth">
      <div class="adm-authside">
        <a class="adm-brand" href="/"><span class="adm-av"><img src="/assets/avatar.jpg" alt=""></span>Tanjim Imtial</a>
        <h1>Hiring <span class="adm-g">command centre</span>.</h1>
      </div>
      <form class="adm-card adm-authcard" id="authForm" autocomplete="on">
        <div class="adm-tabs">${tab("login", "Sign in")}${tab("signup", "Create account")}${tab("reset", "Forgot password")}</div>
        <h2>${t === "login" ? "Welcome back 👋" : t === "signup" ? "Create your admin account" : "Reset your password"}</h2>
        ${form}
        <p class="adm-err" id="authErr"></p>
      </form>
    </div>`;
  }
  const field = (name, label, type, ac) => `<label class="adm-field"><span>${label}</span><input name="${name}" type="${type}" autocomplete="${ac}" required ${type === "password" && name === "password" ? 'minlength="8"' : ""}></label>`;

  // ---------- render: shell ----------
  const VIEW_TITLES = { review: "Review CVs", cvs: "All CVs", traffic: "Traffic", ideas: "Innovator Board", users: "Admin users" };
  function shell(inner) {
    const n = S.data ? S.data.cvs.length : 0;
    const ni = S.data ? S.data.ideas.length : 0;
    const todo = S.data ? allRecs().filter((r) => bucketOf(r) === "new").length : null;
    const nav = (k, ic, l, c) => `<button class="adm-nav ${S.view === k ? "on" : ""}" data-act="view" data-v="${k}"><span>${ic}</span><b>${l}</b>${c != null ? `<em>${c}</em>` : ""}</button>`;
    const enter = S.anim ? " enter" : "";
    S.anim = false;
    return `
    <div class="adm-mbar"><button class="adm-burger" data-act="menu" aria-label="Open menu"><i></i><i></i><i></i></button><b>${VIEW_TITLES[S.view] || "Admin"}</b>${S.view === "review" ? rvSearchBtn("mob") : ""}<button class="adm-icon" data-act="theme" title="Switch theme">◐</button></div>
    <div class="adm-sbg" data-act="menu"></div>
    <aside class="adm-side">
      <div class="adm-sidehead"><a class="adm-brand" href="/"><span class="adm-av"><img src="/assets/avatar.jpg" alt=""></span><span>Admin</span></a><button class="adm-icon adm-sclose" data-act="menu" aria-label="Close menu">✕</button></div>
      <div class="adm-navs">${nav("review", "🗂️", "Review CVs", todo)}${nav("traffic", "📈", "Traffic")}${nav("ideas", "💡", "Innovator Board", ni)}${nav("users", "👥", "Admin users", S.users ? S.users.length : null)}</div>
      <div class="adm-me"><span class="adm-mav" style="--h:${hue(S.user.email)}">${esc(initials(S.user.name))}</span><div><b>${esc(S.user.name)}</b><small>${esc(S.user.email)}</small></div></div>
      <button class="adm-btn ghost sm" data-act="logout">Sign out</button>
    </aside>
    <main class="adm-main${enter}">${inner}</main>
    ${S.open ? drawer() : ""}`;
  }

  function topbar(title, sub, right = "") {
    return `<header class="adm-top"><div><h1>${title}</h1><p>${sub}</p></div><div class="adm-topr">${right}<button class="adm-btn ghost sm" data-act="refresh" title="Reload data">↻ Refresh</button><button class="adm-icon" data-act="theme" title="Switch theme">◐</button></div></header>`;
  }

  function analyseBanner(rs) {
    const pending = rs.filter((r) => !r.analysed).length;
    if (S.analysing) {
      const a = S.analysing;
      return `<div class="adm-banner run"><div><b>🤖 Reading CVs with AI…</b><small>${a.done} done${a.failed ? ` · ${a.failed} failed` : ""} · ${a.left} left — you can keep working.</small></div><div class="adm-pbar"><i style="width:${pct(a.done + a.failed, a.total)}%"></i></div></div>`;
    }
    if (!pending) return "";
    return `<div class="adm-banner"><div><b>🤖 ${pending} CV${pending > 1 ? "s" : ""} not analysed yet</b><small>AI reads each PDF and fills in position, experience, education, location, gender, age and skill scores.</small></div><button class="adm-btn pri" data-act="analyse">Analyse now</button></div>`;
  }

  // ---------- filters UI ----------
  function filterBar(rs) {
    const f = S.f;
    const chips = [];
    const add = (key, v, label) => chips.push(`<button class="adm-chip on" data-act="unf" data-k="${key}" data-v="${esc(v)}">${esc(label)} ✕</button>`);
    f.role.forEach((v) => add("role", v, `Role: ${v}`));
    f.pos.forEach((v) => add("pos", v, v));
    f.exp.forEach((v) => add("exp", v, `Exp: ${v}`));
    if (f.dp) add("dp", f.dp, f.dp === "yes" ? "Digital product ✓" : "No digital product");
    f.edu.forEach((v) => add("edu", v, v));
    f.loc.forEach((v) => add("loc", v, `📍 ${v}`));
    f.gender.forEach((v) => add("gender", v, v));
    f.age.forEach((v) => add("age", v, `Age ${v}`));
    f.status.forEach((v) => add("status", v, STATUS_LABEL[v]));
    if (f.minUx) add("minUx", 0, `UX ≥ ${f.minUx}`);
    if (f.minTech) add("minTech", 0, `Tech ≥ ${f.minTech}`);
    if (f.minBiz) add("minBiz", 0, `Business ≥ ${f.minBiz}`);
    if (f.q) add("q", "", `“${f.q}”`);
    const total = S.data.cvs.length;
    return `
    <div class="adm-fbar">
      <div class="adm-search"><span>🔎</span><input id="fq" placeholder="Search name, skill, company, university…" value="${esc(f.q)}"></div>
      <button class="adm-btn ${S.showFilters ? "pri" : "ghost"}" data-act="togglef">🏷️ Key tag filters${activeCount() ? ` <em class="adm-badge">${activeCount()}</em>` : ""}</button>
      <span class="adm-count"><b>${rs.length}</b> of ${total} CVs</span>
    </div>
    ${chips.length ? `<div class="adm-active">${chips.join("")}<button class="adm-link" data-act="clearf">Clear all</button></div>` : ""}
    ${S.showFilters ? filterPanel() : ""}`;
  }

  function filterPanel() {
    const base = allRecs();
    const f = S.f;
    const group = (key, title, opts, icon = "") => {
      const counts = new Map(countBy(applyFilters(base, key), key === "role" ? "role" : key === "pos" ? "pos" : key === "exp" ? "expBand" : key === "edu" ? "edu" : key === "loc" ? "loc" : key === "gender" ? "gender" : key === "age" ? "ageBand" : "status"));
      return `<div class="adm-fg"><h4>${icon} ${title}</h4><div class="adm-chips">${opts.map(([v, l]) => `<button class="adm-chip ${f[key].includes(v) ? "on" : ""}" data-act="tf" data-k="${key}" data-v="${esc(v)}">${esc(l)} <small>${counts.get(v) || 0}</small></button>`).join("")}</div></div>`;
    };
    const locs = countBy(base, "loc").map(([k]) => [k, k]).slice(0, 14);
    const dpc = { yes: applyFilters(base, "dp").filter((r) => r.dp === true).length, no: applyFilters(base, "dp").filter((r) => r.dp === false).length };
    const slider = (k, l) => `<label class="adm-range"><span>${l} <b>${f[k] ? `≥ ${f[k]}` : "any"}</b></span><input type="range" min="0" max="10" step="1" value="${f[k]}" data-act="range" data-k="${k}"></label>`;
    return `
    <div class="adm-card adm-fpanel">
      ${group("role", "Applied for (role)", [["Product", "Product"], ["DCB & VAS Business", "DCB & VAS Business"]], "📌")}
      ${group("pos", "Target position (AI)", POSITIONS.map((p) => [p, p]), "🎯")}
      <div class="adm-fg"><h4>💻 Digital product experience</h4><div class="adm-chips">
        <button class="adm-chip ${f.dp === "yes" ? "on" : ""}" data-act="dp" data-v="yes">Yes, has worked on digital products <small>${dpc.yes}</small></button>
        <button class="adm-chip ${f.dp === "no" ? "on" : ""}" data-act="dp" data-v="no">No <small>${dpc.no}</small></button></div></div>
      ${group("exp", "Years of experience", EXP_BANDS.map((b) => [b, b]), "⏳")}
      ${group("edu", "Education", [["BSc / Engineering", "🎓 BSc / Engineering"], ["Other bachelor (BBA, BA…)", "Other bachelor (BBA, BA…)"], ["No bachelor yet", "No bachelor yet"]], "🎓")}
      ${group("loc", "Location", locs, "📍")}
      ${group("gender", "Gender", [["Male", "Male"], ["Female", "Female"], ["Unknown", "Not stated"]], "🧑")}
      ${group("age", "Age", AGE_BANDS.map((b) => [b, b]), "🎂")}
      <div class="adm-fg"><h4>🧠 Minimum skill score (0–10)</h4><div class="adm-ranges">${slider("minUx", "User Journey & UX")}${slider("minTech", "Technical knowledge")}${slider("minBiz", "Business & Analytics")}</div></div>
      ${group("status", "My decision", STATUSES.map(([k, l, i]) => [k, `${i} ${l}`]), "✅")}
    </div>`;
  }

  // ---------- charts ----------
  function hbars(title, rows, key, opts = {}) {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    const tot = rows.reduce((a, r) => a + r[1], 0);
    const body = rows.length
      ? rows.map(([k, v], i) => `<button class="adm-hbar ${S.f[key] && S.f[key].includes && S.f[key].includes(k) ? "on" : ""}" data-act="tf" data-k="${key}" data-v="${esc(k)}" data-go="1"><span class="l">${esc(opts.label ? opts.label(k) : k)}</span><span class="t"><i style="width:${(v / max) * 100}%;--c:${opts.color ? opts.color(k, i) : `var(--c${i % 6})`}"></i></span><span class="v">${v}<small> · ${pct(v, tot)}%</small></span></button>`).join("")
      : `<p class="adm-empty">No data yet</p>`;
    return `<section class="adm-card adm-chart ${opts.cls || ""}"><h3>${title}</h3>${opts.sub ? `<p class="adm-cs">${opts.sub}</p>` : ""}<div class="adm-hbars">${body}</div></section>`;
  }
  function donut(title, rows, key, colors, opts = {}) {
    const tot = rows.reduce((a, r) => a + r[1], 0) || 1;
    let acc = 0;
    const segs = rows.map(([k, v], i) => { const s = acc; acc += (v / tot) * 100; return `${colors[i % colors.length]} ${s}% ${acc}%`; }).join(",");
    const top = rows[0] ? pct(rows[0][1], tot) : 0;
    return `<section class="adm-card adm-chart"><h3>${title}</h3>${opts.sub ? `<p class="adm-cs">${opts.sub}</p>` : ""}
      <div class="adm-donutw"><div class="adm-donut" style="background:conic-gradient(${segs || "var(--line) 0 100%"})"><span><b>${top}%</b><small>${esc(rows[0] ? (opts.label ? opts.label(rows[0][0]) : rows[0][0]) : "")}</small></span></div>
      <div class="adm-legend">${rows.map(([k, v], i) => `<button data-act="${key === "dp" ? "dp" : "tf"}" data-k="${key}" data-v="${esc(k)}" data-go="1"><i style="background:${colors[i % colors.length]}"></i>${esc(opts.label ? opts.label(k) : k)} <b>${v}</b></button>`).join("")}</div></div></section>`;
  }
  function cols(title, rows, key, opts = {}) {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    return `<section class="adm-card adm-chart ${opts.cls || ""}"><h3>${title}</h3>${opts.sub ? `<p class="adm-cs">${opts.sub}</p>` : ""}<div class="adm-cols">${rows.map(([k, v]) => `<button class="adm-col" ${key ? `data-act="tf" data-k="${key}" data-v="${esc(k)}" data-go="1"` : ""}><span class="n">${v}</span><span class="b"><i style="height:${v ? Math.max(4, (v / max) * 100) : 0}%"></i></span><span class="l">${esc(k)}</span></button>`).join("")}</div></section>`;
  }

  // ---------- dashboard ----------
  const ring = (v, size = 46) => `<span class="adm-ring" style="--v:${v};--s:${size}px;--c:${v >= 75 ? "var(--good)" : v >= 50 ? "var(--c0)" : v >= 30 ? "var(--warn)" : "var(--bad)"}"><b>${v}</b></span>`;
  const sbar = (l, v, c) => `<div class="adm-sbar"><span>${l}</span><span class="t"><i style="width:${v * 10}%;--c:${c}"></i></span><b>${v}</b></div>`;

  // ---------- CV list ----------
  function cvsView() {
    const all = allRecs();
    const rs = applyFilters(all).sort(SORTS[S.sort][1]);
    const right = `
      <div class="adm-dl"><button class="adm-btn pri sm" data-act="dlmenu">⬇ Download</button>
        <div class="adm-dlm" id="dlm"><button data-act="dl" data-v="xlsx">📊 Excel sheet (.xlsx)</button><button data-act="dl" data-v="md">📝 Markdown (.md)</button><button data-act="dl" data-v="csv">🧾 CSV (.csv)</button><button data-act="dl" data-v="zip">🗂️ All CV PDFs (.zip)</button><small>Downloads the ${rs.length} CVs in the current filter</small></div></div>`;
    const sortSel = `<label class="adm-sort">Sort <select data-act="sort">${Object.entries(SORTS).map(([k, [l]]) => `<option value="${k}" ${S.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>`;
    const lay = `<div class="adm-seg"><button class="${S.layout === "cards" ? "on" : ""}" data-act="layout" data-v="cards">▦ Cards</button><button class="${S.layout === "table" ? "on" : ""}" data-act="layout" data-v="table">☰ Table</button></div>`;
    return `
    ${topbar("All CVs", `${all.length} CVs received from your portfolio’s Drop CV page.`, right)}
    ${analyseBanner(all)}
    ${filterBar(rs)}
    <div class="adm-listbar">${sortSel}${lay}</div>
    ${rs.length ? (S.layout === "cards" ? `<div class="adm-cards">${rs.map(card).join("")}</div>` : table(rs)) : `<div class="adm-card adm-none">No CVs match these filters. <button class="adm-link" data-act="clearf">Clear filters</button></div>`}`;
  }

  function card(r) {
    const tag = (ok, l) => `<span class="adm-tag ${ok ? "yes" : "no"}">${ok ? "✓" : "✕"} ${l}</span>`;
    return `
    <article class="adm-cv st-${r.status}" data-act="open" data-id="${r.id}">
      <header><span class="adm-mav lg" style="--h:${hue(r.name)}">${esc(initials(r.name))}</span>
        <div class="nm"><b>${esc(r.name)}</b><small>${esc(r.title || r.degree || "—")}${r.company ? ` · ${esc(r.company)}` : ""}</small></div>
        ${r.analysed ? ring(r.fit) : '<span class="adm-pending">Not analysed</span>'}</header>
      <div class="adm-pos">📌 ${esc(r.role)}<small> · 🎯 ${esc(r.pos)}</small></div>
      <div class="adm-meta">
        <span>⏳ ${r.exp == null ? "?" : r.exp} yrs</span><span>📍 ${esc(r.loc)}</span>
        <span>🧑 ${esc(r.gender === "Unknown" ? "—" : r.gender)}${r.age ? ` · ${r.age}${r.ageEst ? "*" : ""}` : ""}</span>
      </div>
      ${r.analysed ? `<div class="adm-tags">${tag(r.dp, "Digital product")}${tag(r.bsc, "BSc")}${r.bachelor && !r.bsc ? tag(true, "Bachelor") : ""}${r.inds.slice(0, 2).map((i) => `<span class="adm-tag">${esc(i)}</span>`).join("")}</div>
      <div class="adm-sbars">${sbar("UX", r.ux, "var(--c0)")}${sbar("Tech", r.tech, "var(--c1)")}${sbar("Biz", r.biz, "var(--c2)")}</div>` : ""}
      <footer>
        <span class="adm-status s-${r.status}">${STATUS_LABEL[r.status]}</span>${r.star ? `<span class="adm-stars">${"★".repeat(r.star)}</span>` : ""}
        <span class="sp"></span>
        <a class="adm-btn ghost tiny" href="/api/admin/cv?id=${r.id}" target="_blank" rel="noopener" data-stop="1">📄 CV</a>
        <a class="adm-btn ghost tiny" href="tel:${esc(r.phone)}" data-stop="1">📞</a>
      </footer>
    </article>`;
  }

  function table(rs) {
    const dash = '<span class="adm-dim">—</span>';
    return `<div class="adm-card adm-tablew"><table class="adm-table"><thead><tr><th>#</th><th>Name</th><th>Role</th><th>Phone</th><th>Received</th><th>Target position</th><th>Experience</th><th>Location</th><th>Fit</th><th>Status</th><th>CV</th></tr></thead><tbody>
    ${rs.map((r, i) => `<tr data-act="open" data-id="${r.id}"><td class="sc">${i + 1}</td>
      <td><div class="adm-tc"><span class="adm-mav" style="--h:${hue(r.name)}">${esc(initials(r.name))}</span><b>${esc(r.name)}</b></div></td>
      <td><span class="adm-role ${r.role === "Product" ? "" : "biz"}">${esc(r.role)}</span></td>
      <td><a href="tel:${esc(r.phone)}" data-stop="1">${esc(r.phone)}</a></td>
      <td>${fmtDT(r.ts)}</td>
      <td>${r.analysed ? esc(r.pos) : dash}</td>
      <td>${r.exp == null ? dash : `${r.exp} yrs`}</td>
      <td>${r.analysed && r.loc !== "Unknown" ? esc(r.loc) : dash}</td>
      <td>${r.analysed ? ring(r.fit, 34) : dash}</td>
      <td><span class="adm-status s-${r.status}">${STATUS_LABEL[r.status]}</span></td>
      <td><div class="adm-cvbtns"><a class="adm-btn pri tiny" href="/api/admin/cv?id=${r.id}" target="_blank" rel="noopener" data-stop="1">Open</a><a class="adm-btn ghost tiny" href="/api/admin/cv?id=${r.id}&download=1" data-stop="1">⬇</a></div></td></tr>`).join("")}
    </tbody></table></div>`;
  }

  // ---------- drawer (one candidate) ----------
  function drawer() {
    const raw = S.data.cvs.find((c) => c.id === S.open);
    if (!raw) return "";
    const r = rec(raw);
    const ov = r.ov;
    const row = (l, v) => `<div class="adm-kv"><span>${l}</span><b>${v}</b></div>`;
    const sel = (k, opts, cur) => `<select name="${k}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(cur) === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    return `
    <div class="adm-dbg" data-act="close"></div>
    <aside class="adm-drawer">
      <header><span class="adm-mav lg" style="--h:${hue(r.name)}">${esc(initials(r.name))}</span>
        <div class="nm"><h2>${esc(r.name)}</h2><small>${esc(r.title || "—")}${r.company ? ` · ${esc(r.company)}` : ""}</small></div>
        ${r.analysed ? ring(r.fit, 56) : ""}<button class="adm-icon" data-act="close" aria-label="Close">✕</button></header>
      <div class="adm-dact">
        <a class="adm-btn pri sm" href="/api/admin/cv?id=${r.id}" target="_blank" rel="noopener">📄 Open CV</a>
        <a class="adm-btn ghost sm" href="/api/admin/cv?id=${r.id}&download=1">⬇ PDF</a>
        <a class="adm-btn ghost sm" href="tel:${esc(r.phone)}">📞 ${esc(r.phone)}</a>
        ${r.email ? `<a class="adm-btn ghost sm" href="mailto:${esc(r.email)}">✉️ Email</a>` : ""}
        <button class="adm-btn ghost sm" data-act="reanalyse" data-id="${r.id}">🤖 ${r.analysed ? "Re-analyse" : "Analyse"}</button>
      </div>
      ${r.analysed ? `
      <section class="adm-dsec"><h3>AI summary</h3><p>${esc(r.summary)}</p>
        ${r.strengths ? `<p class="adm-pg">💪 ${esc(r.strengths)}</p>` : ""}${r.gaps ? `<p class="adm-pb">⚠️ ${esc(r.gaps)}</p>` : ""}</section>
      <section class="adm-dsec"><h3>Skill scores</h3><div class="adm-sbars big">${sbar("User Journey & UX", r.ux, "var(--c0)")}${sbar("Technical knowledge", r.tech, "var(--c1)")}${sbar("Business & Analytics", r.biz, "var(--c2)")}</div></section>
      <section class="adm-dsec"><h3>Profile</h3><div class="adm-kvs">
        ${row("📌 Applied for", esc(r.role))}${row("🎯 Target position (AI)", esc(r.pos))}${row("⏳ Experience", `${r.exp ?? "?"} years`)}
        ${row("💻 Digital product", r.dp ? `Yes${r.dpy ? ` · ${r.dpy} yrs` : ""}` : "No")}${row("🎓 Education", esc(r.degree || "—"))}
        ${row("🏫 University", esc(r.uni || "—"))}${row("📍 Location", esc(r.loc))}
        ${row("🧑 Gender", esc(r.gender === "Unknown" ? "Not stated" : r.gender))}${row("🎂 Age", r.age ? `${r.age}${r.ageEst ? " (estimated)" : ""}` : "Unknown")}
      </div>
      ${r.skills.length ? `<div class="adm-tags">${r.skills.map((s) => `<span class="adm-tag">${esc(s)}</span>`).join("")}</div>` : ""}
      ${r.inds.length ? `<p class="adm-cs">Industries: ${esc(r.inds.join(", "))}</p>` : ""}</section>` : `<section class="adm-dsec"><p class="adm-empty">This CV hasn’t been analysed yet. Tap “Analyse”.</p></section>`}
      <form class="adm-dsec adm-review" id="revForm" data-id="${r.id}">
        <h3>My decision</h3>
        <div class="adm-chips">${STATUSES.map(([k, l, i]) => `<label class="adm-chip ${r.status === k ? "on" : ""}"><input type="radio" name="status" value="${k}" ${r.status === k ? "checked" : ""}>${i} ${l}</label>`).join("")}</div>
        <div class="adm-starsel">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="star" value="${n}" ${r.star === n ? "checked" : ""}><span>★</span></label>`).join("")}<button type="button" class="adm-link" data-act="nostar">clear</button></div>
        <label class="adm-field"><span>Private note</span><textarea name="note" rows="3" placeholder="e.g. Strong in analytics, call Sunday">${esc(r.note)}</textarea></label>
        <details ${Object.keys(ov).length ? "open" : ""}><summary>✏️ Correct AI details</summary>
          <div class="adm-ovg">
            <label>Target position${sel("targetPosition", [["", "— use AI —"], ...POSITIONS.map((p) => [p, p])], ov.targetPosition ?? "")}</label>
            <label>Years of experience<input name="experienceYears" type="number" step="0.5" min="0" max="50" value="${ov.experienceYears ?? ""}" placeholder="${r.raw.ai ? r.raw.ai.experienceYears : ""}"></label>
            <label>Digital product${sel("digitalProduct", [["", "— use AI —"], ["true", "Yes"], ["false", "No"]], ov.digitalProduct ?? "")}</label>
            <label>BSc / Engineering${sel("bsc", [["", "— use AI —"], ["true", "Yes"], ["false", "No"]], ov.bsc ?? "")}</label>
            <label>Location<input name="location" value="${esc(ov.location ?? "")}" placeholder="${esc(r.raw.ai ? r.raw.ai.location : "")}"></label>
            <label>Gender${sel("gender", [["", "— use AI —"], ["Male", "Male"], ["Female", "Female"], ["Unknown", "Not stated"]], ov.gender ?? "")}</label>
            <label>Age<input name="age" type="number" min="15" max="75" value="${ov.age ?? ""}" placeholder="${r.raw.ai && r.raw.ai.age ? r.raw.ai.age : ""}"></label>
            <label>Product fit (0–100)<input name="productFit" type="number" min="0" max="100" value="${ov.productFit ?? ""}" placeholder="${r.raw.ai ? r.raw.ai.productFit : ""}"></label>
            <label>UX (0–10)<input name="ux" type="number" min="0" max="10" value="${ov.ux ?? ""}" placeholder="${r.raw.ai ? r.raw.ai.ux : ""}"></label>
            <label>Technical (0–10)<input name="technical" type="number" min="0" max="10" value="${ov.technical ?? ""}" placeholder="${r.raw.ai ? r.raw.ai.technical : ""}"></label>
            <label>Business (0–10)<input name="business" type="number" min="0" max="10" value="${ov.business ?? ""}" placeholder="${r.raw.ai ? r.raw.ai.business : ""}"></label>
          </div></details>
        <button class="adm-btn pri wide" type="submit">Save decision</button>
        ${r.reviewedBy ? `<p class="adm-cs">Last saved by ${esc(r.reviewedBy)} · ${fmtDT(r.reviewedAt)}</p>` : ""}
      </form>
      <section class="adm-dsec"><h3>Submission</h3><div class="adm-kvs">${row("Received", fmtDT(r.ts))}${row("File", esc(r.file))}${row("Size", `${Math.round((r.size || 0) / 1024)} KB`)}${r.raw.ai ? row("Analysed by", esc(r.raw.ai.model)) : ""}</div></section>
      <section class="adm-dsec adm-pdf"><iframe src="/api/admin/cv?id=${r.id}#view=FitH" title="CV preview" loading="lazy"></iframe></section>
    </aside>`;
  }

  // ---------- ideas ----------
  function ideasView() {
    const q = S.ideaQ.trim().toLowerCase();
    const all = (S.data.ideas || []).slice().sort((a, b) => b.ts - a.ts);
    const list = all.filter((i) => !q || [i.nm, i.pd, i.ind, i.pt].join(" ").toLowerCase().includes(q));
    const byInd = countBy(all, "ind");
    const people = new Set(all.map((i) => String(i.nm).toLowerCase())).size;
    const right = `<div class="adm-dl"><button class="adm-btn pri sm" data-act="dlmenu">⬇ Download</button><div class="adm-dlm" id="dlm"><button data-act="dli" data-v="xlsx">📊 Excel sheet (.xlsx)</button><button data-act="dli" data-v="md">📝 Markdown (.md)</button><button data-act="dli" data-v="csv">🧾 CSV (.csv)</button></div></div>`;
    return `
    ${topbar("Innovator Board", "Every idea submitted in the Idea Lab — only you can see the full details.", right)}
    <div class="adm-kpis k3">
      <div class="adm-kpi"><span class="ic">💡</span><b>${all.length}</b><span class="l">Ideas submitted</span></div>
      <div class="adm-kpi"><span class="ic">🙋</span><b>${people}</b><span class="l">Innovators</span></div>
      <div class="adm-kpi"><span class="ic">🏭</span><b>${esc(byInd[0] ? byInd[0][0] : "—")}</b><span class="l">Top industry</span><small>${byInd[0] ? `${byInd[0][1]} ideas` : ""}</small></div>
    </div>
    <div class="adm-grid g2">
      ${hbars("🏭 Ideas by industry", byInd, "ind", {})}
      <section class="adm-card adm-chart"><h3>📅 Latest</h3><div class="adm-top5">${all.slice(0, 5).map((i) => `<div class="adm-irow"><span class="adm-mav" style="--h:${hue(i.nm)}">${esc(initials(i.nm))}</span><span class="nm"><b>${esc(i.pd)}</b><small>${esc(i.nm)} · ${fmtDate(i.ts)}</small></span><span class="adm-tag">${esc(i.ind)}</span></div>`).join("") || '<p class="adm-empty">No ideas yet</p>'}</div></section>
    </div>
    <div class="adm-fbar"><div class="adm-search"><span>🔎</span><input id="iq" placeholder="Search ideas…" value="${esc(S.ideaQ)}"></div><span class="adm-count"><b>${list.length}</b> of ${all.length}</span></div>
    <div class="adm-ideas">${list.map((i) => `<article class="adm-card adm-idea"><header><span class="adm-tag">${esc(i.ind)}</span><small>${fmtDT(i.ts)}</small></header><h3>${esc(i.pd)}</h3><p>${esc(i.pt)}</p><footer><span class="adm-mav" style="--h:${hue(i.nm)}">${esc(initials(i.nm))}</span>${esc(i.nm)}</footer></article>`).join("") || '<div class="adm-card adm-none">No ideas match.</div>'}</div>`;
  }

  // ---------- admin users ----------
  function usersView() {
    const us = S.users;
    return `
    ${topbar("Admin users", "Everyone who can sign in to this panel. New accounts need your access code.")}
    ${!us ? `<div class="adm-boot"><span class="adm-spin"></span> Loading users…</div>` : `
    <div class="adm-card adm-tablew"><table class="adm-table adm-utable"><thead><tr><th>User</th><th>Email</th><th>Account created</th><th>Password last set</th></tr></thead><tbody>
    ${us.map((u) => `<tr><td><div class="adm-tc"><span class="adm-mav" style="--h:${hue(u.email)}">${esc(initials(u.name))}</span><div><b>${esc(u.name)}${u.email === S.user.email ? ' <span class="adm-tag">You</span>' : ""}</b></div></div></td><td data-l="Email">${esc(u.email)}</td><td data-l="Created">${fmtDT(u.created)}</td><td data-l="Password set">${fmtDT(u.updated)}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="adm-cs" style="margin-top:12px">🔑 To add someone, share the access code — they create their own account on the sign-in page. To stop new sign-ups, change the access code (ADMIN_KEY) in Vercel.</p>`}`;
  }
  async function loadUsers() {
    try { S.users = (await api("/api/admin/users")).users.sort((a, b) => a.created - b.created); } catch (e) { toast(e.message, "bad"); S.users = []; }
    render();
  }


  // ---------- review (slide by slide) ----------
  const BUCKETS = [["new", "To review", "📥"], ["shortlist", "Shortlisted", "✓"], ["waiting", "Waiting", "⏳"], ["reject", "Rejected", "✕"]];
  const ICON = {"✓": "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5 12.5l4.5 4.5L19 7.5\"/></svg>", "⏳": "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9\"/></svg>", "✕": "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\"><path d=\"M6.5 6.5l11 11M17.5 6.5l-11 11\"/></svg>"};
  const bucketOf = (r) => (r.status === "rejected" ? "reject" : r.status === "maybe" ? "waiting" : ["shortlist", "interview", "hired"].includes(r.status) ? "shortlist" : "new");
  const BUCKET_STATUS = { new: "new", shortlist: "shortlist", waiting: "maybe", reject: "rejected" };
  const roleMatch = (r) => S.rRole === "all" || r.role === S.rRole;
  const SEARCH_IC = `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>`;
  const qMatch = (r) => {
    const q = (S.rq || "").trim().toLowerCase();
    if (!q) return true;
    const hay = [r.name, r.phone, r.email, r.pos, r.title, r.company, r.loc, r.uni, r.degree, r.file, r.role, r._hay || ""].join(" ").toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w) || hay.replace(/[\s+-]/g, "").includes(w.replace(/[\s+-]/g, "")));
  };
  const rvSearchBtn = (cls = "") => `<button class="rv-sbtn ${cls} ${S.rqOpen || S.rq ? "on" : ""}" data-act="rvsearch" title="Search CVs" aria-label="Search CVs">${SEARCH_IC}</button>`;
  function reviewList() {
    // While searching, look through every bucket and role so older / already-sorted CVs are found too
    const searching = !!(S.rq || "").trim();
    return allRecs().filter(qMatch).filter((r) => searching || (roleMatch(r) && bucketOf(r) === S.rBucket)).sort((a, b) => b.ts - a.ts);
  }
  const bucketTag = (r) => { const b = BUCKETS.find((x) => x[0] === bucketOf(r)); return (S.rq || "").trim() && b ? `<span class="rv-btag bt-${b[0]}">${b[1]}</span>` : ""; };
  function reviewView() {
    const all = allRecs().filter(qMatch);
    const inRole = all.filter(roleMatch);
    const list = reviewList();
    if (S.rIdx >= list.length) S.rIdx = Math.max(0, list.length - 1);
    const r = list[S.rIdx];
    const bcount = (k) => inRole.filter((x) => bucketOf(x) === k).length;
    const rcount = (k) => (k === "all" ? all.length : all.filter((x) => x.role === k).length);
    const tot = inRole.length || 1;
    const buckets = `<div class="rv-buckets">${BUCKETS.map(([k, l, i]) => { const n = bcount(k); return `<button class="rv-bk bk-${k} ${S.rBucket === k ? "on" : ""}" data-act="rvbucket" data-v="${k}"><span class="bk-ic">${i}</span><span class="bk-tx"><b>${n}</b><small>${l}</small></span><i class="bk-bar" style="--p:${Math.round((n / tot) * 100)}%"></i></button>`; }).join("")}</div>`;
    const roles = `<div class="rv-roles">${[["all", "All roles"], ["Product", "Product"], ["DCB & VAS Business", "DCB & VAS Business"]].map(([k, l]) => `<button class="${S.rRole === k ? "on" : ""}" data-act="rvrole" data-v="${esc(k)}">${l}<em>${rcount(k)}</em></button>`).join("")}</div>`;
    const tools = `<div class="rv-tools"><div class="adm-seg"><button class="${S.rMode === "slides" ? "on" : ""}" data-act="rvmode" data-v="slides">🖼 Slides</button><button class="${S.rMode === "list" ? "on" : ""}" data-act="rvmode" data-v="list">☰ List</button></div>
      <button class="adm-btn pri sm rv-imp" data-act="import">⬆ Import CVs</button><button class="adm-btn ghost sm" data-act="rvzip" ${list.length ? "" : "disabled"}>⬇ Download ${(BUCKETS.find((b) => b[0] === S.rBucket) || [0, "all"])[1]} (${list.length})</button></div>`;
    const bname = BUCKETS.find((b) => b[0] === S.rBucket)[1];
    const head = `<header class="adm-top rv-top"><div class="rv-title"><h1>Review CVs ${rvSearchBtn("web")}</h1><p>Sort every CV into a pipeline.</p></div>${buckets}</header><div class="rv-topctl ${S.rMode === "slides" && list.length ? "web-hide" : ""}">${roles}${tools}</div>${S.rqOpen || S.rq ? `<div class="rv-search ${S.rMode === "slides" && list.length ? "web-hide" : ""}">${SEARCH_IC}<input id="rvQ" type="search" placeholder="Search name, phone, position, location…" value="${esc(S.rq || "")}" autocomplete="off"><span class="rv-scount">${S.rq ? `${all.length} found` : ""}</span><button class="rv-sx" data-act="rvsearchclose" aria-label="Close search">✕</button></div>` : ""}`;
    if (!list.length) {
      return `${head}<div class="adm-card rv-empty"><div class="rv-emo">${S.rBucket === "new" ? "🎉" : "📭"}</div><h3>${S.rBucket === "new" ? "All caught up!" : `No CVs in ${bname}`}</h3><p>${S.rBucket === "new" ? "Every CV in this tab has been sorted." : "CVs you move here will show up in this list."}</p><button class="adm-btn pri sm" data-act="import" style="margin-top:14px">⬆ Import CVs</button></div>`;
    }
    if (S.rMode === "list") {
      const rm = S.rBucket !== "new";
      return `${head}<div class="rv-list">${list.map((x, i) => `<div class="rv-row" role="button" tabindex="0" data-act="rvgo" data-v="${i}" style="--d:${Math.min(i, 12) * 30}ms"><span class="adm-mav" style="--h:${hue(x.name)}">${esc(initials(x.name))}</span><span class="nm"><b>${esc(x.name)}</b><small>${bucketTag(x)}${esc(x.role)} · ${fmtDT(x.ts)}</small></span>${x.analysed ? ring(x.fit, 34) : ""}
        ${rm ? "" : `<span class="rv-quick"><button class="rv-q q-s" data-act="rvset" data-v="shortlist" data-id="${x.id}" title="Shortlist" aria-label="Shortlist"><span class="ic">${ICON["✓"]}</span><i class="spark"></i></button><button class="rv-q q-w" data-act="rvset" data-v="waiting" data-id="${x.id}" title="Waiting" aria-label="Waiting"><span class="ic">${ICON["⏳"]}</span><i class="spark"></i></button><button class="rv-q q-r" data-act="rvset" data-v="reject" data-id="${x.id}" title="Reject" aria-label="Reject"><span class="ic">${ICON["✕"]}</span><i class="spark"></i></button></span>`}
        ${rm ? `<button class="rv-x" data-act="rvset" data-v="new" data-id="${x.id}" title="Remove from ${bname}" aria-label="Remove from ${bname}">✕</button>` : ""}</div>`).join("")}</div>`;
    }
    const st = bucketOf(r);
    const act = (k, i, l) => `<button class="rv-act a-${k} ${st === k ? "on" : ""}" data-act="rvset" data-v="${k}" data-id="${r.id}" title="${l}" aria-label="${l}"><span class="ic">${i}</span><i class="spark"></i></button>`;
    const actions = `${act("shortlist", ICON["✓"], "Shortlist")}${act("waiting", ICON["⏳"], "Waiting")}${act("reject", ICON["✕"], "Reject")}${st !== "new" ? act("new", "↩", "To review") : ""}`;
    const info = r.analysed ? `<div class="rv-ai"><div class="rv-chips"><span>🎯 ${esc(r.pos)}</span><span>⏳ ${r.exp ?? "?"} yrs</span>${r.loc !== "Unknown" ? `<span>📍 ${esc(r.loc)}</span>` : ""}${r.dp ? "<span>💻 Digital product</span>" : ""}${r.bsc ? "<span>🎓 BSc</span>" : ""}</div>${r.summary ? `<p>${esc(r.summary)}</p>` : ""}</div>` : "";
    return `${head}
    <div class="rv-wrap">
      <div class="rv-stage">
        <div class="rv-nav"><button class="rv-arrow" data-act="rvprev" ${S.rIdx ? "" : "disabled"} aria-label="Previous CV">‹</button><span class="rv-count"><b>${S.rIdx + 1}</b> / ${list.length}</span><button class="rv-arrow" data-act="rvnext" ${S.rIdx < list.length - 1 ? "" : "disabled"} aria-label="Next CV">›</button></div>
        <div class="rv-docwrap ${S.full ? "full" : ""}"><div class="rv-doc ${S.slideDir}" id="rvDoc" data-id="${r.id}"><div class="rv-loading"><span class="adm-spin"></span> Opening CV…</div></div>
          <div class="rv-zoom"><button data-act="zoom" data-v="-1" aria-label="Zoom out" title="Zoom out (−)">−</button><span id="rvZoomPct">${Math.round(S.zoom * 100)}%</span><button data-act="zoom" data-v="1" aria-label="Zoom in" title="Zoom in (+)">+</button><button class="fit" data-act="zoom" data-v="0" title="Fit page">Fit</button><button class="fs" data-act="full" title="${S.full ? "Exit full screen" : "Full screen"}" aria-label="${S.full ? "Exit full screen" : "Full screen"}">${S.full ? '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>' : '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>'}</button></div>
          ${S.full ? "" : `<button class="rv-side-arrow l" data-act="rvprev" ${S.rIdx ? "" : "disabled"} aria-label="Previous CV">‹</button><button class="rv-side-arrow r" data-act="rvnext" ${S.rIdx < list.length - 1 ? "" : "disabled"} aria-label="Next CV">›</button><div class="rv-countpill"><b>${S.rIdx + 1}</b> / ${list.length}</div>`}
          ${S.full ? `<div class="rv-fsnav"><button data-act="rvprev" ${S.rIdx ? "" : "disabled"} aria-label="Previous CV">‹</button><span>${esc(r.name)} · ${S.rIdx + 1}/${list.length}</span><button data-act="rvnext" ${S.rIdx < list.length - 1 ? "" : "disabled"} aria-label="Next CV">›</button></div>` : ""}</div>
      </div>
      <aside class="rv-side">
        <div class="rv-who"><span class="adm-mav lg" style="--h:${hue(r.name)}">${esc(initials(r.name))}</span><div class="nm"><b>${esc(r.name)}</b><small>${fmtDT(r.ts)}</small></div>${r.analysed ? ring(r.fit, 48) : ""}</div>
        <div class="rv-meta">${bucketTag(r)}${r.phone ? `<a href="tel:${esc(r.phone)}">📞 ${esc(r.phone)}</a>` : `<span class="adm-dim">No phone yet</span>`}</div>
        <div class="rv-move"><span>Role</span>${["Product", "DCB & VAS Business"].map((x) => `<button class="${r.role === x ? "on" : ""} ${x === "Product" ? "" : "biz"}" data-act="rvrolemove" data-v="${esc(x)}" data-id="${r.id}">${r.role === x ? "✓ " : ""}${esc(x)}</button>`).join("")}</div>
        ${info}
        <div class="rv-ctrl">

          <div class="rv-acts">${actions}</div>
          <div class="rv-sopts"><div class="rv-search sm">${SEARCH_IC}<input id="rvQs" type="search" placeholder="Search CVs…" value="${esc(S.rq || "")}" autocomplete="off">${S.rq ? `<span class="rv-scount">${all.length}</span><button class="rv-sx" data-act="rvsearchclose" aria-label="Clear search">✕</button>` : ""}</div><span class="rv-lbl">View</span>${tools}</div>
        </div>

        <p class="rv-keys">Keyboard: ← → to move · S shortlist · W waiting · R reject · + − zoom</p>
      </aside>
    </div>
    <div class="rv-bar"><button class="rv-arrow" data-act="rvprev" ${S.rIdx ? "" : "disabled"} aria-label="Previous CV">‹</button>${act("shortlist", ICON["✓"], "Shortlist")}${act("waiting", ICON["⏳"], "Waiting")}${act("reject", ICON["✕"], "Reject")}<button class="rv-arrow" data-act="rvnext" ${S.rIdx < list.length - 1 ? "" : "disabled"} aria-label="Next CV">›</button></div>`;
  }

  // PDF pages rendered with pdf.js (works on phones, where PDFs in frames often fail)
  let pdfjsP;
  const pdfjs = () => (pdfjsP ||= import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs").then((m) => { m.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs"; return m; }));
  const pdfBytes = new Map();
  const pdfNodes = new Map();
  const getBytes = (id) => { if (!pdfBytes.has(id)) { const p = fetch(`/api/admin/cv?id=${id}`, { credentials: "same-origin" }).then((r) => { if (!r.ok) throw new Error("PDF not found"); return r.arrayBuffer(); }); p.catch(() => pdfBytes.delete(id)); pdfBytes.set(id, p); if (pdfBytes.size > 8) pdfBytes.delete(pdfBytes.keys().next().value); } return pdfBytes.get(id); };
  function placeArrows() {
    const wrap = $(".rv-docwrap"), cv = $("#rvDoc canvas");
    if (!wrap || !cv) return;
    const wr = wrap.getBoundingClientRect(), cr = cv.getBoundingClientRect();
    const gapL = cr.left - wr.left, gapR = wr.right - cr.right;
    void gapL; void gapR; // arrows now sit outside the viewer (fixed)
  }
  // Selectable text + clickable links over a rendered PDF page
  const URL_RE = /(https?:\/\/[^\s]+|www\.[^\s]+|(?:linkedin|github|behance|dribbble|medium)\.com\/[^\s]*|[\w.+-]+@[\w-]+\.[\w.]+|\+?880[\d\s-]{10,14}|\b01[3-9]\d{8}\b)/i;
  const hrefOf = (t) => { t = t.replace(/[),.;]+$/, ""); if (/^[\w.+-]+@[\w-]+\.[\w.]+$/.test(t)) return "mailto:" + t; if (/^[+\d][\d\s-]+$/.test(t)) return "tel:" + t.replace(/[\s-]/g, ""); return /^https?:/i.test(t) ? t : "https://" + t; };
  const safeHref = (u) => /^(https?:|mailto:|tel:)/i.test(u || "") ? u : "";
  async function addPdfLayers(lib, page, pg, scale) {
    const vp = page.getViewport({ scale });
    const tl = document.createElement("div");
    tl.className = "rv-tl";
    const ctx = document.createElement("canvas").getContext("2d");
    const tc = await page.getTextContent();
    const frag = document.createDocumentFragment();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) { if (it.hasEOL) frag.appendChild(document.createElement("br")); continue; }
      const tx = lib.Util.transform(vp.transform, it.transform);
      const fh = Math.hypot(tx[2], tx[3]);
      if (fh < 1) continue;
      const ang = Math.atan2(tx[1], tx[0]);
      const m = it.str.match(URL_RE);
      const sp = document.createElement(m ? "a" : "span");
      if (m) { sp.href = hrefOf(m[0]); sp.target = "_blank"; sp.rel = "noopener noreferrer"; sp.title = sp.href.replace(/^(mailto|tel):/, ""); }
      sp.textContent = it.str;
      ctx.font = `${fh}px sans-serif`;
      const mw = ctx.measureText(it.str).width;
      const sx = mw > 0 && it.width ? (it.width * scale) / mw : 1;
      sp.style.cssText = `left:${tx[4]}px;top:${tx[5] - fh * 0.82}px;font-size:${fh}px;transform:${ang ? `rotate(${ang}rad) ` : ""}scaleX(${sx})`;
      frag.appendChild(sp);
      if (it.hasEOL) frag.appendChild(document.createElement("br"));
    }
    tl.appendChild(frag);
    pg.appendChild(tl);
    // real link annotations (LinkedIn, portfolio, email buttons…)
    const ann = await page.getAnnotations();
    for (const a of ann) {
      const href = safeHref(a.url || a.unsafeUrl);
      if (a.subtype !== "Link" || !href) continue;
      const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect);
      const el = document.createElement("a");
      el.className = "rv-lnk";
      el.href = href; el.target = "_blank"; el.rel = "noopener noreferrer"; el.title = href.replace(/^mailto:/, "");
      el.style.cssText = `left:${Math.min(x1, x2)}px;top:${Math.min(y1, y2)}px;width:${Math.abs(x2 - x1)}px;height:${Math.abs(y2 - y1)}px`;
      pg.appendChild(el);
    }
  }
  async function mountPdf() {
    const box = $("#rvDoc");
    if (!box) return;
    const id = box.dataset.id;
    const web = window.innerWidth > 900;
    if (S.full) box.style.height = "";
    else if (web) { const top = box.getBoundingClientRect().top + window.scrollY; box.style.height = Math.max(460, Math.round(window.innerHeight - top - 18)) + "px"; } else box.style.height = "";
    const w = Math.round(box.clientWidth);
    const h = Math.round(box.clientHeight);
    const z = S.zoom;
    const key = `${id}@${w}x${web || S.full ? h : 0}z${z}`;
    const prevRatio = box.scrollHeight > box.clientHeight ? box.scrollTop / (box.scrollHeight - box.clientHeight) : 0;
    const restore = () => { const live = $("#rvDoc"); if (live && live.scrollHeight > live.clientHeight) live.scrollTop = prevRatio * (live.scrollHeight - live.clientHeight); };
    const cached = pdfNodes.get(key);
    if (cached) { box.innerHTML = ""; box.appendChild(cached); restore(); placeArrows(); return; }
    try {
      const [lib, buf] = await Promise.all([pdfjs(), getBytes(id)]);
      const doc = await lib.getDocument({ data: buf.slice(0) }).promise;
      const node = document.createElement("div");
      node.className = "rv-pages";
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      for (let n = 1; n <= Math.min(doc.numPages, 8); n++) {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const cssW = (web || S.full ? Math.min(w - 36, ((h - 36) * base.width) / base.height) : w - 2) * z;
        const vp = page.getViewport({ scale: (cssW / base.width) * dpr });
        const c = document.createElement("canvas");
        c.width = vp.width; c.height = vp.height;
        await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
        const pg = document.createElement("div");
        pg.className = "rv-pg";
        pg.style.width = Math.round(cssW) + "px";
        pg.appendChild(c);
        node.appendChild(pg);
        addPdfLayers(lib, page, pg, cssW / base.width).catch(() => {});
        if (n === 1) { const live = $("#rvDoc"); if (live && live.dataset.id === id) { live.innerHTML = ""; live.appendChild(node); restore(); placeArrows(); } }
      }
      if (doc.numPages > 8) { const more = document.createElement("a"); more.className = "rv-more"; more.href = `/api/admin/cv?id=${id}`; more.target = "_blank"; more.textContent = `+ ${doc.numPages - 8} more pages — open full PDF`; node.appendChild(more); }
      pdfNodes.set(key, node);
      if (pdfNodes.size > 6) pdfNodes.delete(pdfNodes.keys().next().value);
    } catch (e) {
      const live = $("#rvDoc");
      if (live && live.dataset.id === id) live.innerHTML = `<iframe src="/api/admin/cv?id=${id}#view=FitH" title="CV"></iframe>`;
    }
    // warm up the next CV
    const list = reviewList();
    const nx = list[S.rIdx + 1];
    if (nx) getBytes(nx.id).catch(() => {});
  }

  // ---------- move CV to another role ----------
  async function rvMoveRole(id, role) {
    const c = S.data.cvs.find((x) => x.id === id);
    if (!c) return;
    const rv = c.review || {};
    const cur = (rv.ov && rv.ov.role) || c.role || "Product";
    if (cur === role) return;
    const prev = c.review;
    const ov = { ...(rv.ov || {}), role };
    c.review = { ...rv, ov, status: rv.status || "new", ts: Date.now() };
    render();
    toast(`↪ ${c.name} moved to ${role}`);
    try {
      c.review = await saveReview(id, { status: rv.status || "new", star: rv.star || 0, note: rv.note || "", ov });
    } catch (e) { toast(`Couldn't save to the server (${e.message}). Kept in this browser — it will retry on next load.`, "bad"); }
  }

  // ---------- import CVs ----------
  let impEl = null;
  const IMP = { role: "Product", items: [], busy: false, known: null, dropped: 0, groups: null, confirm: false, cleaning: false };
  const dropDup = (item) => { const i = IMP.items.indexOf(item); if (i >= 0) IMP.items.splice(i, 1); IMP.dropped++; };
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  function openImport() {
    if (!impEl) {
      impEl = document.createElement("div");
      impEl.className = "imp adm";
      document.body.appendChild(impEl);
      impEl.addEventListener("click", (e) => {
        const a = e.target.closest("[data-imp]");
        if (!a || a.disabled) return;
        const k = a.dataset.imp;
        if (k === "close" && !IMP.busy) { impEl.classList.remove("open"); if (IMP.items.length && IMP.items.every((i) => !["check", "ready", "up"].includes(i.st))) { IMP.items = []; IMP.dropped = 0; } IMP.confirm = false; }
        if (k === "role" && !IMP.busy) { IMP.role = a.dataset.v; drawImport(); }
        if (k === "pick") impEl.querySelector("#impFile").click();
        if (k === "clear" && !IMP.busy) { IMP.items = []; IMP.dropped = 0; drawImport(); }
        if (k === "dedupe" && !IMP.cleaning) { if (!IMP.confirm) { IMP.confirm = true; drawImport(); } else cleanDups(); }
        if (k === "dedupe-no") { IMP.confirm = false; drawImport(); }
      });
      impEl.addEventListener("change", (e) => { if (e.target.id === "impFile") { addFiles(e.target.files); e.target.value = ""; } });
      impEl.addEventListener("dragover", (e) => { e.preventDefault(); const d = impEl.querySelector(".imp-drop"); if (d) d.classList.add("on"); });
      impEl.addEventListener("dragleave", (e) => { if (!e.relatedTarget || !impEl.contains(e.relatedTarget)) { const d = impEl.querySelector(".imp-drop"); if (d) d.classList.remove("on"); } });
      impEl.addEventListener("drop", (e) => { e.preventDefault(); const d = impEl.querySelector(".imp-drop"); if (d) d.classList.remove("on"); addFiles(e.dataTransfer.files); });
    }
    drawImport();
    requestAnimationFrame(() => impEl.classList.add("open"));
    if (!IMP.known) {
      api("/api/admin/import").then((r) => {
        IMP.known = new Set(r.hashes);
        IMP.items.slice().forEach((i) => { if (i.st === "check") { if (IMP.known.has(i.hash)) dropDup(i); else i.st = "ready"; } });
        drawImport();
        uploadQueue();
        loadDups();
      }).catch(() => { IMP.known = new Set(); uploadQueue(); });
    } else loadDups();
  }
  const ST = { check: ["⏳", "Checking…"], ready: ["•", "Waiting to upload"], up: ["⬆", "Uploading…"], added: ["✓", "Added"], dup: ["⧉", "Already in your CVs — skipped"], same: ["⧉", "Same file twice — skipped"], bad: ["✕", ""] };
  function drawImport() {
    if (!impEl) return;
    const it = IMP.items;
    const n = (k) => it.filter((i) => i.st === k).length;
    const pending = it.some((i) => ["check", "ready", "up"].includes(i.st));
    const dups = IMP.dropped;
    const g = IMP.groups || [];
    const extra = g.reduce((t, x) => t + x.remove.length, 0);
    const nameOf = (id) => { const c = S.data && S.data.cvs.find((x) => x.id === id); return c ? rec(c).name : "Unnamed CV"; };
    const dupBox = extra ? `<div class="imp-dups"><div class="imp-dups-h"><b>⧉ ${extra} duplicate CV${extra > 1 ? "s" : ""} already in your list</b><small>Same PDF uploaded more than once. One copy of each is kept — the one you already sorted, otherwise the first one received.</small></div>
      <div class="imp-dups-l">${g.slice(0, 6).map((x) => `<span>${esc(nameOf(x.keep))} <i>×${x.remove.length + 1}</i></span>`).join("")}${g.length > 6 ? `<span>+${g.length - 6} more</span>` : ""}</div>
      <div class="imp-dups-a">${IMP.cleaning ? `<span class="adm-spin"></span> Removing…` : IMP.confirm ? `<button class="adm-btn sm imp-del" data-imp="dedupe">Yes, remove ${extra} — can't be undone</button><button class="adm-btn ghost sm" data-imp="dedupe-no">Cancel</button>` : `<button class="adm-btn sm imp-del" data-imp="dedupe">Remove duplicates, keep one</button>`}</div></div>` : "";
    impEl.innerHTML = `<div class="imp-bg" data-imp="close"></div><div class="imp-box">
      <header><div><h3>Import CVs</h3><p>Add PDF CVs you received elsewhere. Duplicate files are skipped automatically.</p></div><button class="adm-icon" data-imp="close" aria-label="Close" ${IMP.busy ? "disabled" : ""}>✕</button></header>
      <div class="imp-role"><span>Add them to</span>${["Product", "DCB & VAS Business"].map((r) => `<button class="${IMP.role === r ? "on" : ""}" data-imp="role" data-v="${esc(r)}" ${IMP.busy ? "disabled" : ""}>${esc(r)}</button>`).join("")}</div>
      <div class="imp-drop" data-imp="pick"><input id="impFile" type="file" accept="application/pdf,.pdf" multiple hidden><span class="imp-ic">⬆</span><b>Drop PDF files here or click to choose</b><small>Select many files at once · PDF only · up to 4 MB each</small></div>
      ${dupBox}${it.length || dups ? `<div class="imp-sum"><span>${it.length + dups} file${it.length + dups > 1 ? "s" : ""}</span>${n("added") ? `<span class="ok">✓ ${n("added")} added</span>` : ""}${dups ? `<span class="dup">⧉ ${dups} duplicate${dups > 1 ? "s" : ""} removed — one copy kept</span>` : ""}${n("bad") ? `<span class="bad">✕ ${n("bad")} failed</span>` : ""}</div>
      <div class="imp-list">${it.map((i) => `<div class="imp-row st-${i.st}"><span class="ic">${ST[i.st][0]}</span><span class="nm">${esc(i.file.name)}</span><span class="st">${esc(i.st === "bad" ? i.err : ST[i.st][1])}</span></div>`).join("")}</div>` : ""}
      <footer>${(it.length || dups) && !IMP.busy ? `<button class="adm-btn ghost sm" data-imp="clear">Clear list</button>` : "<span></span>"}<button class="adm-btn pri sm" data-imp="close" ${IMP.busy ? "disabled" : ""}>${IMP.busy || pending ? "Uploading…" : it.length ? "Done" : "Close"}</button></footer>
    </div>`;
  }
  async function addFiles(fileList) {
    const seen = new Set(IMP.items.map((i) => i.hash).filter(Boolean));
    for (const f of [...fileList]) {
      const item = { file: f, st: "check", hash: "", err: "" };
      IMP.items.push(item);
      if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { item.st = "bad"; item.err = "Not a PDF"; continue; }
      if (f.size > 4 * 1024 * 1024) { item.st = "bad"; item.err = "Bigger than 4 MB"; continue; }
      try { item.hash = hex(await crypto.subtle.digest("SHA-256", await f.arrayBuffer())); } catch { item.hash = ""; }
      if (item.hash && seen.has(item.hash)) { dropDup(item); continue; }
      if (item.hash) seen.add(item.hash);
      if (IMP.known) { if (IMP.known.has(item.hash)) dropDup(item); else item.st = "ready"; }
    }
    drawImport();
    uploadQueue();
  }
  async function loadDups() {
    try { IMP.groups = (await api("/api/admin/import?dups=1")).groups || []; } catch { IMP.groups = []; }
    drawImport();
  }
  async function cleanDups() {
    IMP.cleaning = true; drawImport();
    try {
      const r = await api("/api/admin/import", { method: "POST", body: { action: "dedupe" } });
      const gone = new Set(r.removed || []);
      if (S.data) S.data.cvs = S.data.cvs.filter((c) => !gone.has(c.id));
      IMP.groups = [];
      toast(`✓ Removed ${gone.size} duplicate CV${gone.size === 1 ? "" : "s"} — one copy of each kept`);
      render();
    } catch (e) { toast(e.message, "bad"); }
    IMP.cleaning = false; IMP.confirm = false; drawImport();
  }
  async function uploadQueue() {
    if (IMP.busy || !IMP.known) return;
    IMP.busy = true;
    let added = 0;
    for (;;) {
      const item = IMP.items.find((i) => i.st === "ready");
      if (!item) break;
      item.st = "up";
      drawImport();
      try {
        const fd = new FormData();
        fd.set("cv", item.file);
        fd.set("role", IMP.role);
        const r = await fetch("/api/admin/import", { method: "POST", body: fd, credentials: "same-origin" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `Upload failed (${r.status})`);
        if (j.status === "duplicate") dropDup(item);
        else {
          item.st = "added";
          added++;
          if (item.hash) IMP.known.add(item.hash);
          if (S.data && j.item) S.data.cvs.push(j.item);
        }
      } catch (e) { item.st = "bad"; item.err = e.message; }
      drawImport();
    }
    IMP.busy = false;
    drawImport();
    if (added) { toast(`✓ ${added} CV${added > 1 ? "s" : ""} imported — AI is reading them now`); render(); setTimeout(() => loadData(), 30000); }
  }

  function setFull(on) {
    S.full = on;
    document.body.classList.toggle("adm-lock", on || !!S.open);
    try {
      if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
      if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    } catch {}
    render();
  }
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && S.full) setFull(false); else if (S.full) setTimeout(mountPdf, 120); });
  function rvGo(i, dir) {
    const list = reviewList();
    if (i < 0 || i >= list.length) return;
    S.rIdx = i;
    S.slideDir = dir || "";
    render();
    S.slideDir = "";
  }
  // Safety net: every decision is kept in this browser until the server is seen to have it.
  const JKEY = "ti_adm_pending";
  const jRead = () => { try { return JSON.parse(localStorage.getItem(JKEY) || "{}") || {}; } catch { return {}; } };
  const jWrite = (j) => { try { localStorage.setItem(JKEY, JSON.stringify(j)); } catch {} };
  const jPut = (id, body) => { const j = jRead(); j[id] = { ...body, at: Date.now() }; jWrite(j); };
  async function saveReview(id, body) {
    jPut(id, body);
    let lastErr;
    for (let i = 0; i < 3; i++) {
      try { return (await api("/api/admin/review", { method: "POST", body: { id, ...body } })).review; }
      catch (e) { lastErr = e; if (!S.user) break; await new Promise((r) => setTimeout(r, 700 * (i + 1))); }
    }
    throw lastErr;
  }
  // After loading: re-apply decisions the server doesn't show yet, and send them again.
  function reconcile() {
    if (!S.data) return;
    const j = jRead(), failed = new Set(S.data.failed || []);
    let resend = [];
    for (const [id, p] of Object.entries(j)) {
      const c = S.data.cvs.find((x) => x.id === id);
      if (!c) { if (Date.now() - p.at > 864e5) delete j[id]; continue; }
      const sv = c.review;
      const same = sv && sv.status === p.status && JSON.stringify(sv.ov || {}) === JSON.stringify(p.ov || {});
      if (same || (sv && sv.ts > p.at)) { delete j[id]; continue; }
      c.review = { ...(sv || {}), status: p.status, star: p.star, note: p.note, ov: p.ov, ts: p.at };
      if (!failed.has(id)) resend.push([id, p]);
    }
    jWrite(j);
    resend.forEach(([id, p]) => { const { at, ...body } = p; api("/api/admin/review", { method: "POST", body: { id, ...body } }).then(() => {}).catch(() => {}); });
  }
  async function rvSet(id, bucket) {
    const c = S.data.cvs.find((x) => x.id === id);
    if (!c) return;
    const prev = c.review;
    const rv = c.review || {};
    const status = BUCKET_STATUS[bucket];
    c.review = { ...rv, status, ts: Date.now(), by: S.user.name };
    const lbl = BUCKETS.find((b) => b[0] === bucket);
    S.slideDir = "out";
    render();
    S.slideDir = "";
    const fromB = BUCKETS.find((b) => b[0] === bucketOf(rec({ ...c, review: prev })));
    toast(bucket === "new" ? `↩ ${c.name} removed from ${fromB ? fromB[1] : "list"}` : `${lbl[2]} ${c.name} → ${lbl[1]}`);
    try {
      c.review = await saveReview(id, { status, star: rv.star || 0, note: rv.note || "", ov: rv.ov || {} });
    } catch (e) { toast(`Couldn't save to the server (${e.message}). Kept in this browser — it will retry on next load.`, "bad"); }
  }

  // ---------- traffic ----------
  const dhakaDay = (ts) => new Date(ts).toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  const pageName = (p) => ({ "/": "Home (portfolio)", "/drop-cv": "Drop CV" })[p] || p;
  async function loadTraffic() {
    try { S.traffic = await api(`/api/admin/traffic?days=${S.tDays || 7}`); } catch (e) { toast(e.message, "bad"); S.traffic = { views: [] }; }
    render();
  }
  function trafficView() {
    const d = S.traffic;
    const days = S.tDays || 7;
    const seg = `<div class="adm-seg">${[1, 7, 30, 400].map((n) => `<button class="${days === n ? "on" : ""}" data-act="tdays" data-v="${n}">${n === 1 ? "Today" : n === 400 ? "All" : `${n} days`}</button>`).join("")}</div><div class="adm-dl"><button class="adm-btn pri sm" data-act="dlmenu">⬇ Download</button><div class="adm-dlm" id="dlm"><button data-act="dlt" data-v="xlsx">📊 Excel sheet (.xlsx)</button><button data-act="dlt" data-v="csv">🧾 CSV (.csv)</button><small>Every stored visit in the selected period</small></div></div>`;
    const head = topbar("Traffic", "Visits to every page of your website. New visits appear within about 10 minutes.", seg);
    if (!d) return head + `<div class="adm-boot"><span class="adm-spin"></span> Loading traffic…</div>`;
    let vs = d.views || [];
    const today = dhakaDay(Date.now());
    if (days === 1) vs = vs.filter((v) => dhakaDay(v[0]) === today);
    const uniq = (arr) => new Set(arr.map((v) => v[5])).size;
    const tally = (i, f = (x) => x) => { const m = new Map(); vs.forEach((v) => { const k = f(v[i]); m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
    const todayVs = d.views.filter((v) => dhakaDay(v[0]) === today);
    let series;
    if (days === 1) {
      series = Array.from({ length: 24 }, (_, h) => [`${String(h).padStart(2, "0")}`, vs.filter((v) => Number(new Date(v[0]).toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Dhaka" })) % 24 === h).length]);
    } else {
      series = [];
      const span = days === 400 ? Math.max(7, Math.min(60, Math.ceil((Date.now() - (d.storedSince || Date.now())) / 864e5) + 1)) : days;
      for (let i = span - 1; i >= 0; i--) { const t = Date.now() - i * 864e5; const k = dhakaDay(t); series.push([new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "Asia/Dhaka" }), vs.filter((v) => dhakaDay(v[0]) === k).length]); }
    }
    const kpi = (ic, v, l, sub = "") => `<div class="adm-kpi"><span class="ic">${ic}</span><b>${v}</b><span class="l">${l}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;
    const flag = (c) => (c && c.length === 2 && c !== "??" ? c.toUpperCase().replace(/./g, (x) => String.fromCodePoint(127397 + x.charCodeAt(0))) + " " + c : "Unknown");
    const list = (title, rows, label = (k) => k) => `<section class="adm-card adm-chart"><h3>${title}</h3><div class="adm-hbars">${rows.length ? rows.slice(0, 8).map(([k, v], i) => { const max = rows[0][1]; return `<div class="adm-hbar"><span class="l">${esc(label(k))}</span><span class="t"><i style="width:${(v / max) * 100}%;--c:var(--c${i % 6})"></i></span><span class="v">${v}<small> · ${pct(v, vs.length)}%</small></span></div>`; }).join("") : '<p class="adm-empty">No visits yet</p>'}</div></section>`;
    return `${head}
    <div class="adm-kpis k4">
      ${kpi("👀", vs.length, "Page views", days === 1 ? "today" : days === 400 ? "all time" : `last ${days} days`)}
      ${kpi("🙋", uniq(vs), "Visitors", "unique per day")}
      ${kpi("📅", todayVs.length, "Views today", `${uniq(todayVs)} visitors`)}
      ${kpi("📄", tally(1)[0] ? esc(pageName(tally(1)[0][0])) : "—", "Most visited page", tally(1)[0] ? `${tally(1)[0][1]} views` : "")}
    </div>
    <div class="adm-grid">
      ${cols(days === 1 ? "🕐 Views by hour (Dhaka time)" : "📅 Views per day", series, null, { cls: "span2" })}
      ${list("📄 Pages", tally(1), pageName)}
      ${list("🔗 Where visitors came from", tally(2))}
      ${list("🌍 Countries", tally(3), flag)}
      ${list("📱 Devices", tally(4))}
    </div>
    <p class="adm-cs" style="margin-top:14px">💾 Every visit is saved permanently in your private storage${d.storedSince ? ` (since ${fmtDate(d.storedSince)})` : ""}. Admin pages and bots are not counted.</p>`;
  }

  // ---------- render ----------
  function render() {
    const y = window.scrollY;
    if (S.loading) { root.innerHTML = `<div class="adm-boot"><span class="adm-spin"></span> Loading…</div>`; return; }
    if (!S.user) { root.className = "adm"; root.innerHTML = authView(); return; }
    root.className = root.className.includes("menu-open") ? "adm in menu-open" : "adm in";
    if (!S.data) { root.innerHTML = shell(`<div class="adm-boot"><span class="adm-spin"></span> Loading CVs and ideas…</div>`); return; }
    const v = S.view === "review" ? reviewView() : S.view === "cvs" ? cvsView() : S.view === "ideas" ? ideasView() : S.view === "users" ? usersView() : S.view === "traffic" ? trafficView() : reviewView();
    const fq = document.activeElement && document.activeElement.id;
    const selStart = document.activeElement && document.activeElement.selectionStart;
    root.innerHTML = shell(v);
    if (S.view === "review" && S.rMode === "slides") mountPdf();
    document.body.classList.toggle("adm-lock", !!S.open || S.full);
    if (fq === "fq" || fq === "iq") { const el = $("#" + fq); if (el) { el.focus(); try { el.setSelectionRange(selStart, selStart); } catch {} } }
    window.scrollTo(0, y);
  }

  async function loadData() {
    try {
      S.data = await api("/api/admin/data"); reconcile();
      if (S.data.unreadable) toast(`${S.data.unreadable} of ${S.data.cvs.length} CVs couldn't be fully loaded (storage: ${S.data.readError || "read failed"}). Reload in a minute.`, "bad");
    } catch (e) { if (S.user) toast(`Couldn't load CVs: ${e.message}`, "bad"); }
    render();
  }

  // ---------- AI analysis loop ----------
  async function runAnalysis(ids) {
    if (S.analysing) return;
    const pendingIds = ids || S.data.cvs.filter((c) => !c.ai).map((c) => c.id);
    if (!pendingIds.length) return;
    S.analysing = { total: pendingIds.length, done: 0, failed: 0, left: pendingIds.length };
    render();
    let queue = pendingIds.slice();
    let lastErr = "";
    while (queue.length) {
      const batch = queue.splice(0, 4);
      try {
        const res = await api("/api/admin/analyze", { method: "POST", body: { ids: batch, limit: 4 } });
        res.done.forEach((d) => { const c = S.data.cvs.find((x) => x.id === d.id); if (c) c.ai = d.ai; });
        S.analysing.done += res.done.length;
        S.analysing.failed += res.failed.length;
        if (res.failed.length) lastErr = res.failed[0].error;
      } catch (e) {
        S.analysing.failed += batch.length;
        lastErr = e.message;
      }
      S.analysing.left = queue.length;
      render();
      if (S.analysing.done === 0 && S.analysing.failed >= 8) break; // stop early if everything fails
    }
    const a = S.analysing;
    S.analysing = null;
    render();
    if (a.failed) toast(`Analysed ${a.done}, ${a.failed} failed: ${lastErr}`, "bad");
    else toast(`✅ ${a.done} CV${a.done > 1 ? "s" : ""} analysed`);
  }

  // ---------- exports ----------
  const exportRows = (rs) => rs.map((r, i) => ({
    "#": i + 1, "Received": fmtDT(r.ts), "Name": r.name, "Role applied": r.role, "Phone": r.phone, "Email": r.email,
    "Target position": r.pos, "Current title": r.title, "Company": r.company,
    "Experience (yrs)": r.exp ?? "", "Digital product": r.dp == null ? "" : r.dp ? "Yes" : "No", "Digital product (yrs)": r.dpy || "",
    "BSc / Engineering": r.analysed ? (r.bsc ? "Yes" : "No") : "", "Bachelor": r.analysed ? (r.bachelor ? "Yes" : "No") : "", "Degree": r.degree, "University": r.uni,
    "Location": r.loc, "Gender": r.gender, "Age": r.age ?? "", "Age estimated": r.age ? (r.ageEst ? "Yes" : "No") : "",
    "UX (0-10)": r.analysed ? r.ux : "", "Technical (0-10)": r.analysed ? r.tech : "", "Business (0-10)": r.analysed ? r.biz : "", "Product fit (0-100)": r.analysed ? r.fit : "",
    "Status": STATUS_LABEL[r.status].replace(/^\S+\s/, ""), "My rating": r.star || "", "Note": r.note,
    "Skills": r.skills.join(", "), "Industries": r.inds.join(", "), "Summary": r.summary, "Strengths": r.strengths, "Gaps": r.gaps,
    "CV link": `${location.origin}/api/admin/cv?id=${r.id}`,
  }));
  const ideaRows = (ideas) => ideas.slice().sort((a, b) => a.ts - b.ts).map((i, n) => ({ "#": n + 1, "Date": fmtDT(i.ts), "Name": i.nm, "Product / service": i.pd, "Industry": i.ind, "Problem it solves": i.pt }));

  function saveFile(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  const day = () => new Date().toISOString().slice(0, 10);
  function toCsv(rows) {
    if (!rows.length) return "";
    const head = Object.keys(rows[0]);
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    return "﻿" + [head.map(cell).join(","), ...rows.map((r) => head.map((h) => cell(r[h])).join(","))].join("\r\n");
  }
  function toMd(title, rows, cols, detail) {
    const c = (v) => String(v ?? "").replace(/\|/g, "\\|").replace(/\n+/g, " ");
    let md = `# ${title}\n\n_Exported ${new Date().toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })} · ${rows.length} rows_\n\n`;
    md += `| ${cols.join(" | ")} |\n| ${cols.map(() => "---").join(" | ")} |\n`;
    md += rows.map((r) => `| ${cols.map((k) => c(r[k])).join(" | ")} |`).join("\n") + "\n";
    if (detail) md += "\n---\n\n" + rows.map(detail).join("\n\n");
    return md;
  }

  // xlsx: minimal Office Open XML workbook, zipped (stored) in the browser
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder();
    const chunks = [], central = [];
    let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === "string" ? enc.encode(f.data) : f.data, crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      chunks.push(new Uint8Array(h.buffer), name, data);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return new Blob([...chunks, ...central, new Uint8Array(e.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  function xlsx(sheets) {
    const x = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
    const colName = (i) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
    const files = [];
    sheets.forEach((sh, si) => {
      const head = sh.rows.length ? Object.keys(sh.rows[0]) : ["(empty)"];
      const widths = head.map((h) => Math.min(60, Math.max(h.length + 2, ...sh.rows.map((r) => String(r[h] ?? "").length + 2).slice(0, 200), 8)));
      const cell = (v, ref, s) => (typeof v === "number" && Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${x(v)}</t></is></c>`);
      const rowsXml = [`<row r="1">${head.map((h, i) => cell(h, `${colName(i)}1`, ' s="1"')).join("")}</row>`]
        .concat(sh.rows.map((r, ri) => `<row r="${ri + 2}">${head.map((h, i) => cell(r[h], `${colName(i)}${ri + 2}`, "")).join("")}</row>`)).join("");
      files.push({ name: `xl/worksheets/sheet${si + 1}.xml`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rowsXml}</sheetData><autoFilter ref="A1:${colName(head.length - 1)}${sh.rows.length + 1}"/></worksheet>` });
    });
    files.unshift(
      { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
      { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name).slice(0, 31)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><definedNames>${sheets.map((s, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${x(s.name).slice(0, 31)}'!$A$1:$${colName((s.rows.length ? Object.keys(s.rows[0]).length : 1) - 1)}$${s.rows.length + 1}</definedName>`).join("")}</definedNames></workbook>` },
      { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: "xl/styles.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5B3FD6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>` },
    );
    return zip(files);
  }

  function summaryRows(rs) {
    const an = rs.filter((r) => r.analysed);
    const out = [];
    const push = (section, label, v) => out.push({ Section: section, Item: label, Count: v, Share: `${pct(v, an.length)}%` });
    countBy(an, "pos").forEach(([k, v]) => push("Target position", k, v));
    EXP_BANDS.forEach((b) => push("Experience", b, an.filter((r) => r.expBand === b).length));
    push("Digital product", "Yes", an.filter((r) => r.dp).length); push("Digital product", "No", an.filter((r) => r.dp === false).length);
    countBy(an, "edu").forEach(([k, v]) => push("Education", k, v));
    countBy(an, "loc").forEach(([k, v]) => push("Location", k, v));
    countBy(an, "gender").forEach(([k, v]) => push("Gender", k, v));
    AGE_BANDS.forEach((b) => push("Age", b, an.filter((r) => r.ageBand === b).length));
    out.push({ Section: "Skill average", Item: "User Journey & UX", Count: +avg(an.map((r) => r.ux)).toFixed(1), Share: "" });
    out.push({ Section: "Skill average", Item: "Technical knowledge", Count: +avg(an.map((r) => r.tech)).toFixed(1), Share: "" });
    out.push({ Section: "Skill average", Item: "Business & Analytics", Count: +avg(an.map((r) => r.biz)).toFixed(1), Share: "" });
    return out;
  }

  function download(kind) {
    const rs = applyFilters(allRecs()).sort(SORTS[S.sort][1]);
    if (!rs.length) return toast("Nothing to download in this filter", "bad");
    if (kind === "zip") {
      toast(`Preparing ${rs.length} CVs… the download starts in a moment`);
      location.href = `/api/admin/cv?zip=1&ids=${rs.map((r) => r.id).join(",")}`;
      return;
    }
    const rows = exportRows(rs);
    if (kind === "xlsx") saveFile(`CVs-${day()}.xlsx`, xlsx([{ name: "CVs", rows }, { name: "Summary", rows: summaryRows(rs) }]));
    if (kind === "csv") saveFile(`CVs-${day()}.csv`, new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
    if (kind === "md") saveFile(`CVs-${day()}.md`, new Blob([toMd("CV sorting report", rows, ["#", "Name", "Role applied", "Phone", "Target position", "Experience (yrs)", "Digital product", "Degree", "Location", "Gender", "Age", "UX (0-10)", "Technical (0-10)", "Business (0-10)", "Product fit (0-100)", "Status"],
      (r) => `## ${r["#"]}. ${r.Name}\n\n- **Target position:** ${r["Target position"]}\n- **Now:** ${r["Current title"] || "—"}${r.Company ? ` at ${r.Company}` : ""}\n- **Experience:** ${r["Experience (yrs)"]} yrs · Digital product: ${r["Digital product"] || "—"}\n- **Education:** ${r.Degree || "—"}${r.University ? `, ${r.University}` : ""}\n- **Location:** ${r.Location} · **Gender:** ${r.Gender} · **Age:** ${r.Age || "—"}\n- **Scores:** UX ${r["UX (0-10)"]} · Technical ${r["Technical (0-10)"]} · Business ${r["Business (0-10)"]} · Fit ${r["Product fit (0-100)"]}\n- **Phone:** ${r.Phone}${r.Email ? ` · ${r.Email}` : ""}\n- **Status:** ${r.Status}${r.Note ? ` — ${r.Note}` : ""}\n\n${r.Summary}\n\n[Open CV](${r["CV link"]})`)], { type: "text/markdown;charset=utf-8" }));
  }
  function downloadIdeas(kind) {
    const rows = ideaRows(S.data.ideas || []);
    if (!rows.length) return toast("No ideas yet", "bad");
    if (kind === "xlsx") saveFile(`Innovator-Board-${day()}.xlsx`, xlsx([{ name: "Ideas", rows }]));
    if (kind === "csv") saveFile(`Innovator-Board-${day()}.csv`, new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
    if (kind === "md") saveFile(`Innovator-Board-${day()}.md`, new Blob([toMd("Innovator Board", rows, ["#", "Date", "Name", "Product / service", "Industry", "Problem it solves"])], { type: "text/markdown;charset=utf-8" }));
  }

  // ---------- events ----------
  function toggleIn(arr, v) { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); }

  root.addEventListener("click", async (e) => {
    const cvc = e.target.closest("[data-cv]");
    if (cvc && S.data && S.data.cvs.some((x) => x.id === cvc.dataset.cv)) { S.open = cvc.dataset.cv; render(); return; }
    const stop = e.target.closest("[data-stop]");
    if (stop) return;
    const el = e.target.closest("[data-act]");
    if (!el) { const m = $("#dlm"); if (m && !e.target.closest(".adm-dl")) m.classList.remove("open"); return; }
    const act = el.dataset.act, v = el.dataset.v, k = el.dataset.k;
    if (el.tagName === "A" && el.getAttribute("href") === "#") e.preventDefault();
    if (["range", "sort"].includes(act)) return;
    switch (act) {
      case "authtab": S.authTab = v; render(); break;
      case "view": S.view = v; S.open = null; S.anim = true; root.classList.remove("menu-open"); render(); window.scrollTo(0, 0); if (v === "users") loadUsers(); if (v === "traffic") loadTraffic(); break;
      case "logout": await api("/api/admin/auth", { method: "POST", body: { action: "logout" } }).catch(() => {}); S.user = null; S.data = null; render(); break;
      case "refresh": if (S.view === "traffic") { S.traffic = null; render(); loadTraffic(); break; } S.data = null; render(); loadData(); break;
      case "theme": { const h = document.documentElement; const t = h.dataset.theme === "light" ? "dark" : "light"; h.dataset.theme = t; try { localStorage.setItem("ti_theme3", t); } catch {} break; }
      case "tdays": S.tDays = Number(v); S.traffic = null; render(); loadTraffic(); break;
      case "menu": root.classList.toggle("menu-open"); break;
      case "rvbucket": S.rBucket = v; S.rIdx = 0; S.anim = true; render(); break;
      case "rvrole": S.rRole = v; S.rIdx = 0; S.anim = true; render(); break;
      case "rvmode": S.rMode = v; S.anim = true; render(); break;
      case "rvgo": S.rMode = "slides"; rvGo(Number(v), "in-r"); break;
      case "zoom": { const d = Number(v); S.zoom = d === 0 ? 1 : Math.max(0.5, Math.min(3, Math.round((S.zoom + d * 0.15) * 100) / 100)); const pctEl = $("#rvZoomPct"); if (pctEl) pctEl.textContent = Math.round(S.zoom * 100) + "%"; mountPdf(); break; }
      case "full": setFull(!S.full); break;
      case "import": openImport(); break;
      case "rvsearch": S.rqOpen = !(S.rqOpen || S.rq); if (!S.rqOpen) S.rq = ""; S.rIdx = 0; render(); if (S.rqOpen) setTimeout(() => { const i = $("#rvQ"); if (i) i.focus(); }, 30); break;
      case "rvsearchclose": S.rqOpen = false; S.rq = ""; S.rIdx = 0; render(); break;
      case "rvrolemove": rvMoveRole(el.dataset.id, v); break;
      case "rvprev": rvGo(S.rIdx - 1, "in-l"); break;
      case "rvnext": rvGo(S.rIdx + 1, "in-r"); break;
      case "rvset": rvSet(el.dataset.id, v); break;
      case "rvzip": { const ids = reviewList().map((r) => r.id); if (ids.length) { toast(`Preparing ${ids.length} PDFs…`); const bk = (BUCKETS.find((b) => b[0] === S.rBucket) || [0, ""])[1]; const nm = [bk, S.rRole !== "all" ? S.rRole : ""].filter(Boolean).join(" "); location.href = `/api/admin/cv?zip=1&ids=${ids.join(",")}&name=${encodeURIComponent(nm)}`; } break; }
      case "dlt": { $("#dlm").classList.remove("open"); const vs = (S.traffic && S.traffic.views) || []; if (!vs.length) { toast("No visits stored yet", "bad"); break; }
        const rows = vs.map((v, i) => ({ "#": i + 1, "Date": new Date(v[0]).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka" }), "Time (Dhaka)": new Date(v[0]).toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka" }), "Page": pageName(v[1]), "Path": v[1], "Came from": v[2], "Country": v[3], "Device": v[4], "Visitor ID": v[5] }));
        const byDay = new Map(); vs.forEach((v) => { const k = dhakaDay(v[0]); const o = byDay.get(k) || { views: 0, vis: new Set() }; o.views++; o.vis.add(v[5]); byDay.set(k, o); });
        const daily = [...byDay.entries()].map(([k, o]) => ({ "Date": k, "Page views": o.views, "Visitors": o.vis.size }));
        if (v === "xlsx") saveFile(`Traffic-${day()}.xlsx`, xlsx([{ name: "Visits", rows }, { name: "Per day", rows: daily }]));
        else saveFile(`Traffic-${day()}.csv`, new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
        break; }
      case "togglef": S.showFilters = !S.showFilters; render(); break;
      case "tf": if (k === "ind") { S.ideaQ = v; render(); break; } toggleIn(S.f[k], v); if (el.dataset.go && S.view === "dash") toast(`Filter: ${v}`); render(); break;
      case "dp": S.f.dp = S.f.dp === v ? "" : v; render(); break;
      case "strong": S.f[{ ux: "minUx", tech: "minTech", biz: "minBiz" }[k]] = 7; S.view = "cvs"; render(); window.scrollTo(0, 0); break;
      case "unf": if (k === "q") S.f.q = ""; else if (k === "dp") S.f.dp = ""; else if (k.startsWith("min")) S.f[k] = 0; else toggleIn(S.f[k], v); render(); break;
      case "clearf": S.f = { q: "", role: [], pos: [], exp: [], dp: "", edu: [], loc: [], gender: [], age: [], status: [], minUx: 0, minTech: 0, minBiz: 0 }; render(); break;
      case "layout": S.layout = v; saveUi(); render(); break;
      case "open": S.open = el.dataset.id; render(); break;
      case "close": S.open = null; render(); break;
      case "analyse": runAnalysis(); break;
      case "reanalyse": runAnalysis([el.dataset.id]); break;
      case "dlmenu": $("#dlm").classList.toggle("open"); break;
      case "dl": $("#dlm").classList.remove("open"); download(v); break;
      case "dli": $("#dlm").classList.remove("open"); downloadIdeas(v); break;
      case "nostar": $$('input[name="star"]', el.closest("form")).forEach((i) => (i.checked = false)); break;
    }
  });

  root.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "fq") { S.f.q = t.value; clearTimeout(t._d); t._d = setTimeout(render, 180); }
    if (t.id === "rvQ" || t.id === "rvQs") { const fid = t.id; S.rq = t.value; clearTimeout(t._d); t._d = setTimeout(() => { S.rIdx = 0; render(); const i = $("#" + fid); if (i) { i.focus(); const n = i.value.length; i.setSelectionRange(n, n); } }, 200); }
    if (t.id === "iq") { S.ideaQ = t.value; clearTimeout(t._d); t._d = setTimeout(render, 180); }
    if (t.dataset.act === "range") { S.f[t.dataset.k] = Number(t.value); const b = t.parentElement.querySelector("b"); if (b) b.textContent = t.value === "0" ? "any" : `≥ ${t.value}`; clearTimeout(t._d); t._d = setTimeout(render, 250); }
  });
  root.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.act === "sort") { S.sort = t.value; saveUi(); render(); }
    if (t.name === "status" && t.closest("#revForm")) $$(".adm-chip", t.closest(".adm-chips")).forEach((c) => c.classList.toggle("on", c.contains(t)));
  });

  root.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const fd = Object.fromEntries(new FormData(form).entries());
    const btn = form.querySelector('button[type="submit"]');
    if (form.id === "authForm") {
      const err = $("#authErr");
      err.textContent = "";
      btn.disabled = true;
      try {
        const res = await api("/api/admin/auth", { method: "POST", body: { ...fd, action: S.authTab, remember: !!fd.remember || S.authTab !== "login" } });
        S.user = res.user;
        if (S.authTab === "reset") toast("✅ Password updated — you’re signed in");
        S.data = null;
        render();
        loadData();
        loadUsers();
      } catch (x) { err.textContent = x.message; btn.disabled = false; }
    }
    if (form.id === "revForm") {
      const id = form.dataset.id;
      const ov = {};
      const num = (k) => { if (fd[k] !== "" && fd[k] !== undefined) ov[k] = Number(fd[k]); };
      const bool = (k) => { if (fd[k] === "true" || fd[k] === "false") ov[k] = fd[k] === "true"; };
      ["experienceYears", "age", "productFit", "ux", "technical", "business"].forEach(num);
      ["digitalProduct", "bsc"].forEach(bool);
      if (fd.bsc === "true") ov.bachelor = true;
      ["targetPosition", "gender", "location"].forEach((k) => { if (fd[k]) ov[k] = fd[k]; });
      btn.disabled = true;
      try {
        const review = await saveReview(id, { status: fd.status || "new", star: Number(fd.star || 0), note: fd.note || "", ov });
        const c = S.data.cvs.find((x) => x.id === id);
        if (c) c.review = review;
        toast("✅ Saved");
        render();
      } catch (x) { toast(x.message, "bad"); btn.disabled = false; }
    }
  });

  root.addEventListener("keydown", (e) => { const row = e.target.closest && e.target.closest('.rv-row'); if (row && e.key === 'Enter') row.click(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { if (e.target && (e.target.id === "rvQ" || e.target.id === "rvQs")) { S.rqOpen = false; S.rq = ""; S.rIdx = 0; render(); return; } if (S.full) { setFull(false); return; } if (S.open) { S.open = null; render(); } root.classList.remove("menu-open"); return; }
    if (S.view !== "review" || S.rMode !== "slides" || S.open || !S.user || /input|textarea|select/i.test((e.target.tagName || ""))) return;
    const list = reviewList(); const r = list[S.rIdx];
    if (e.key === "+" || e.key === "=") { S.zoom = Math.min(3, Math.round((S.zoom + 0.15) * 100) / 100); render(); return; }
    if (e.key === "-" || e.key === "_") { S.zoom = Math.max(0.5, Math.round((S.zoom - 0.15) * 100) / 100); render(); return; }
    if (e.key === "ArrowRight") rvGo(S.rIdx + 1, "in-r");
    else if (e.key === "ArrowLeft") rvGo(S.rIdx - 1, "in-l");
    else if (r && /^[swr]$/i.test(e.key)) rvSet(r.id, { s: "shortlist", w: "waiting", r: "reject" }[e.key.toLowerCase()]);
  });
  let tx = 0, ty = 0;
  root.addEventListener("touchstart", (e) => { if (!e.target.closest(".rv-doc")) return; tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
  root.addEventListener("touchend", (e) => {
    if (!e.target.closest(".rv-doc") || !tx) return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    tx = 0;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 50) dx < 0 ? rvGo(S.rIdx + 1, "in-r") : rvGo(S.rIdx - 1, "in-l");
  }, { passive: true });
  window.addEventListener("scroll", () => { const t = document.querySelector(".adm-top"); if (t) t.classList.toggle("stuck", window.scrollY > 8); }, { passive: true });
  let rz; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (S.view === "review") mountPdf(); }, 300); });

  // ---------- boot ----------
  (async () => {
    try { const r = await api("/api/admin/auth"); S.user = r.user; } catch {}
    S.loading = false;
    render();
    if (S.user) { loadData(); loadUsers(); }
  })();
})();
