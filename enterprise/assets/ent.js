/* Sakkhi Enterprise shared runtime: session, data access, workspace, helpers. */
(function () {
  'use strict';
  const SUPABASE_URL = 'https://smyupcjfusgduaoxqfvu.supabase.co';
  const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNteXVwY2pmdXNnZHVhb3hxZnZ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk4NjA3MzIsImV4cCI6MjA5NTQzNjczMn0.pGg9ZIYWpZ70R_HNtRl7FHrzeUNA5vlZT6hNkjDzhqo';

  // ---- session (written by the Sakkhi sign-in; shared with the Solo app) ----
  function store() { return localStorage.getItem('currentUser') ? localStorage : (sessionStorage.getItem('currentUser') ? sessionStorage : null); }
  function user() { const s = store(); if (!s) return null; try { return JSON.parse(s.getItem('currentUser')); } catch (e) { return null; } }
  function saveUser(u) { const s = store() || localStorage; s.setItem('currentUser', JSON.stringify(u)); }

  /* Renewing the login. Supabase lets each refresh token be used once: using an old one again ends the whole session.
     The shell, the page inside it and other tabs all share one stored login, so only one of them may renew it at a time,
     and everyone else picks up the renewed login from storage. */
  const ENDED = 'Your session has ended. Please sign in again.';
  let refreshing = null, deadToken = null;
  const expSoon = t => { try { const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return !!p.exp && p.exp * 1000 < Date.now() + 30000; } catch (e) { return false; } };
  async function renew(used) {
    const u = user(); if (!u) return false;
    if (u.token && u.token !== used) return true;                       // someone else renewed it while we waited
    if (!u.refreshToken) { ended(used); return false; }
    const r = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: u.refreshToken }) });
    const cur = user(); if (!cur) return false;                          // signed out while we waited
    if (!r.ok) { if (cur.token && cur.token !== used) return true; if (r.status === 400 || r.status === 401 || r.status === 403) ended(used); return false; }
    const d = await r.json(); cur.token = d.access_token; cur.refreshToken = d.refresh_token || cur.refreshToken; saveUser(cur); return true;
  }
  function refreshSession(used) {
    if (refreshing) return refreshing;
    if (used === undefined) used = (user() || {}).token;
    const run = () => renew(used), locks = navigator.locks;
    refreshing = Promise.resolve(locks && locks.request ? locks.request('sakkhi-session', run) : run()).catch(() => false).finally(() => { refreshing = null; });
    return refreshing;
  }
  function ended(token) {
    deadToken = token;
    try { if (window.parent !== window && window.parent.ENT_SHELL) return window.parent.ENT_SHELL.expired(); } catch (e) { /* not in the shell */ }
    expiredBox();
  }
  function expiredBox() {
    if (document.getElementById('e-expired') || !document.body) return;
    const w = document.createElement('div'); w.id = 'e-expired';
    w.innerHTML = '<div class="e-overlay open" style="z-index:98"></div><div class="e-modal open" role="alertdialog" aria-labelledby="e-exp-t" style="z-index:99"><div style="padding:24px"><p id="e-exp-t" style="font-size:16px;font-weight:800;color:#fff">Please sign in again</p><p class="e-sub" style="line-height:1.6;margin:6px 0 18px">Your session has ended. Nothing you saved is lost. Sign in on the tab that opens, with “Remember me” on, and this page carries on by itself.</p><div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button class="e-btn" data-x="reload">I have signed in</button><button class="e-btn primary" data-x="go">Sign in</button></div></div></div>';
    w.addEventListener('click', e => { const b = e.target.closest('[data-x]'); if (!b) return; if (b.dataset.x === 'reload') return location.reload();
      if ((user() || {}).token === deadToken) { localStorage.removeItem('currentUser'); sessionStorage.removeItem('currentUser'); }
      if (!window.open('/app/', '_blank')) location.href = '/app/'; });
    document.body.append(w);
    window.addEventListener('storage', e => { if (e.key === 'currentUser' && e.newValue) location.reload(); });
  }

  class EntError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

  // ---- data access (PostgREST + RPC) ----
  async function sb(path, o) {
    o = o || {};
    const send = () => {
      const u = user();
      const h = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + (o.anon ? SUPABASE_KEY : ((u && u.token) || SUPABASE_KEY)), 'Content-Type': 'application/json' };
      if (o.prefer) h.Prefer = o.prefer;
      return fetch(SUPABASE_URL + '/rest/v1/' + path, { method: o.method || 'GET', headers: h, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
    };
    const had = user(), own = !o.anon && had && had.token;
    if (own && deadToken === had.token) throw new EntError(ENDED, 401);  // do not keep asking with a login that is over
    if (own && had.refreshToken && expSoon(had.token)) await refreshSession(had.token);
    let used = (user() || {}).token, r = await send();
    if (r.status === 401 && !o.anon) { if (await refreshSession(used)) r = await send(); else if (deadToken) throw new EntError(ENDED, 401); }
    const text = await r.text(); let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!r.ok) throw new EntError((data && (data.message || data.error || data.hint)) || ('Request failed (' + r.status + ')'), r.status);
    return data;
  }
  // Company logos: small pictures kept in our own storage, as <company>/<random name>.
  const LOGOS = SUPABASE_URL + '/storage/v1/object/public/company-logos/';
  async function file(method, path, blob) {
    const had = user(); if (had && had.refreshToken && expSoon(had.token)) await refreshSession(had.token);
    const send = () => { const h = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + (user() || {}).token }; if (blob) { h['Content-Type'] = blob.type; h['Cache-Control'] = 'max-age=31536000'; } return fetch(SUPABASE_URL + '/storage/v1/object/company-logos/' + path, { method, headers: h, body: blob }); };
    const used = (user() || {}).token; let r = await send(); if (r.status === 401 && await refreshSession(used)) r = await send();
    if (!r.ok) { const d = await r.json().catch(() => ({})); throw new EntError(d.message || 'Request failed (' + r.status + ')', r.status); }
  }
  async function putLogo(ws, blob, kind) { const n = ws + '/' + (kind || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 10) + (blob.type === 'image/jpeg' ? '.jpg' : '.png'); await file('POST', n, blob); return LOGOS + n; }
  const dropLogo = url => String(url || '').startsWith(LOGOS) ? file('DELETE', url.slice(LOGOS.length)).catch(() => {}) : Promise.resolve();   // a leftover file does no harm
  async function instagramLogo(ws, force) {
    const had = user(); if (had && had.refreshToken && expSoon(had.token)) await refreshSession(had.token);
    const send = () => fetch(SUPABASE_URL + '/functions/v1/instagram-logo', { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + (user() || {}).token, 'Content-Type': 'application/json' }, body: JSON.stringify({ workspace_id: ws, force: !!force }) });
    const used = (user() || {}).token; let r = await send(); if (r.status === 401 && await refreshSession(used)) r = await send();
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new EntError(d.message || 'Request failed (' + r.status + ')', r.status); return d;
  }
  const rpc = (name, args, o) => sb('rpc/' + name, Object.assign({ method: 'POST', body: args || {} }, o || {}));
  const q = v => encodeURIComponent(v);
  async function setPassword(password) {
    const send = () => fetch(SUPABASE_URL + '/auth/v1/user', { method: 'PUT', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + (user() || {}).token, 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    const used = (user() || {}).token; let r = await send(); if (r.status === 401 && await refreshSession(used)) r = await send();
    if (!r.ok) { const d = await r.json().catch(() => ({})); throw new EntError(d.msg || d.message || d.error_description || 'Request failed (' + r.status + ')', r.status); }
  }

  // ---- roles ----
  const LEAD = ['owner', 'admin', 'manager'], MONEY = ['owner', 'admin', 'manager', 'finance'];
  const ROLE_NAMES = { owner: 'Owner', admin: 'Admin', manager: 'Manager', finance: 'Accounts', editor: 'Editor', shooter: 'Shooter', crew: 'Crew' };
  const PERMS = { leads: MONEY, forms: LEAD, invoices: MONEY, packages: MONEY, packagesEdit: LEAD, clients: MONEY, team: LEAD, settings: LEAD, dashboard: MONEY, shoots: MONEY, shootsEdit: LEAD, crew: MONEY, crewEdit: LEAD, payouts: MONEY, calendar: MONEY, workflow: MONEY, data: MONEY, equipment: MONEY, equipmentEdit: LEAD, pipelines: LEAD.concat('editor'), myshoots: ['shooter', 'crew', 'editor'] };
  const can = (role, what) => (PERMS[what] || []).indexOf(role) !== -1;

  // ---- workspace bootstrap (the shell computes it once; pages in the frame reuse it) ----
  async function loadContext() {
    const u = user();
    if (!u || !u.id) return null;
    const base = 'enterprise_workspace_members?user_id=eq.' + q(u.id) + '&status=eq.active&select=workspace_id,role,display_name,';
    let rows, needsMigration = false; const cols = 'id,name,slug,phone,email,address,gstin,logo_url,currency,invoice_prefix,invoice_terms,bank_details', old = e => e.status === 400 && /column|schema cache|does not exist/i.test(e.message);
    try {
      for (const more of [',instagram,client_style,client_color', ',instagram', '']) { try { rows = await sb(base + 'enterprise_workspaces(' + cols + more + ')&order=created_at.asc'); break; } catch (e) { if (!old(e) || !more) throw e; } }
    } catch (e) {
      // The pages were uploaded before the one-time database update was run: the new company columns do not exist yet.
      if (old(e)) {
        needsMigration = true;
        rows = await sb(base + 'enterprise_workspaces(id,name)&order=created_at.asc');
        rows.forEach(r => { if (r.enterprise_workspaces) Object.assign(r.enterprise_workspaces, { currency: 'INR', phone: null, address: null }); });
      } else throw e;
    }
    if (!rows || !rows.length) return { user: u, ws: null, role: null, memberships: [] };
    const want = sessionStorage.getItem('ent_ws');
    const m = rows.find(r => r.workspace_id === want) || rows[0];
    return { user: u, ws: m.enterprise_workspaces, role: m.role, memberships: rows, needsMigration };
  }
  async function init() {
    try { if (window.parent && window.parent !== window && window.parent.ENT_CTX) return window.parent.ENT_CTX; } catch (e) { /* cross-origin parent */ }
    const ctx = await loadContext();
    if (!ctx) { try { window.top.location.href = '/'; } catch (e) { location.href = '/'; } return new Promise(() => {}); }
    if (!ctx.ws) { location.href = 'index.html'; return new Promise(() => {}); }      // no company yet: the shell sets one up
    window.ENT_CTX = ctx; return ctx;
  }
  async function createWorkspace(name) { await rpc('enterprise_create_workspace', { workspace_name: name }); sessionStorage.removeItem('ent_ws'); return loadContext(); }

  // ---- formatting ----
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n, cur) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur || 'INR', maximumFractionDigits: 0 }).format(Number(n) || 0);
  const day = d => { if (!d) return ''; const t = new Date(String(d).length <= 10 ? d + 'T00:00:00' : d); return isNaN(t) ? '' : t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const dayShort = d => { if (!d) return ''; const t = new Date(String(d).length <= 10 ? d + 'T00:00:00' : d); return isNaN(t) ? '' : t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
  const todayStr = () => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); };
  const addDays = (d, n) => { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + n); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
  function ago(ts) {
    const ahead = new Date(ts).getTime() - Date.now();
    if (ahead > 60000) return ahead < 3600000 ? 'in ' + Math.round(ahead / 60000) + 'm' : ahead < 86400000 ? 'in ' + Math.round(ahead / 3600000) + 'h' : ahead < 604800000 ? 'in ' + Math.round(ahead / 86400000) + 'd' : day(ts);
    const s = Math.max(1, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    if (s < 604800) return Math.floor(s / 86400) + 'd ago'; return day(ts);
  }
  // "https://instagram.com/acme/?hl=en", "@acme" and "acme" are the same account.
  const igHandle = v => { const m = String(v || '').trim().replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0]; return /^[\w.]{1,30}$/.test(m) ? m : m ? null : ''; };
  // Budgets nobody means (999999999 and the like) count as "not given".
  const budget = n => { n = Number(n) || 0; return n > 0 && n < 1e8 && !/^9{6,}$/.test(String(Math.round(n))) ? n : 0; };
  // One month as a row of dates. mark(day) gives a list with one entry per booking; 'short' means people are still missing.
  const strip = (month, sel, mark) => { const t = todayStr(), n = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate(); let h = ''; for (let i = 1; i <= n; i++) { const d = month.slice(0, 7) + '-' + String(i).padStart(2, '0'), m = mark(d) || []; h += '<button type="button" data-day="' + d + '" class="' + [m.length && 'has', d === t && 'today', d === sel && 'sel'].filter(Boolean).join(' ') + '" aria-pressed="' + (d === sel) + '" aria-label="' + day(d) + ', ' + (m.length ? m.length + (m.length === 1 ? ' shoot' : ' shoots') : 'nothing booked') + '"><span>' + (d === t ? 'Today' : new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short' })) + '</span><b>' + i + '</b><em>' + m.slice(0, 3).map(x => '<i class="' + (x === 'short' ? 'short' : '') + '"></i>').join('') + '</em></button>'; } return '<div class="e-strip" role="group" aria-label="Days">' + h + '</div>'; };
  const stripTo = root => { const s = root.querySelector('.e-strip'), b = s && (s.querySelector('.sel') || s.querySelector('.today')); if (b) s.scrollLeft = b.offsetLeft - s.offsetLeft - s.clientWidth / 2 + b.offsetWidth / 2; };
  const digits = p => String(p || '').replace(/[^0-9]/g, '');
  const waLink = (phone, text) => { let d = digits(phone); if (d.length === 10) d = '91' + d; return d ? 'https://wa.me/' + d + (text ? '?text=' + q(text) : '') : ''; };
  const initials = n => String(n || '?').split(/[\s@.]+/).filter(Boolean).map(x => x[0]).slice(0, 2).join('').toUpperCase() || '?';
  const span = (a, b) => (a ? dayShort(a) : '') + (b && b !== a ? ' – ' + dayShort(b) : '');
  const mapLink = loc => /^https:\/\//i.test(loc || '') ? loc : 'https://www.google.com/maps/search/?api=1&query=' + q(loc || '');
  const go = p => { try { window.parent.ENT_SHELL.go(p); } catch (e) { location.href = p; } };
  // What a crew member needs to know about a shoot, as a message.
  const callSheet = (s, a, p, studio) => ['Hi ' + String(p.name || '').split(' ')[0] + ', here are your shoot details from ' + studio + '.', '', '*' + s.title + '*', 'Date: ' + span(s.event_date, s.end_date) + (s.start_time ? ', ' + s.start_time.slice(0, 5) : ''),
    a && a.call_time ? 'Call time: ' + new Date(a.call_time).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '', s.location ? 'Location: ' + s.location + '\n' + mapLink(s.location) : '', a && a.assignment_role ? 'Your role: ' + a.assignment_role : '', '', 'Please reply to confirm.'].filter((x, i, l) => x || (l[i - 1] !== '' && i)).join('\n');
  // On phones a table with class "stack" becomes a list of cards; each cell needs its column name.
  function stack(root) { root.querySelectorAll('table.stack').forEach(t => { const h = [...t.querySelectorAll('thead th')].map(x => x.textContent.trim()); t.querySelectorAll('tbody tr').forEach(r => [...r.children].forEach((c, i) => { if (h[i]) c.dataset.l = h[i]; })); }); }
  const debounce = (fn, ms) => { let t; return function () { const a = arguments, c = this; clearTimeout(t); t = setTimeout(() => fn.apply(c, a), ms || 250); }; };

  // ---- toast + confirm ----
  function toast(msg, type) {
    let w = document.getElementById('e-toasts');
    if (!w) { w = document.createElement('div'); w.id = 'e-toasts'; w.className = 'e-toast-wrap'; document.body.appendChild(w); }
    const t = document.createElement('div'); t.className = 'e-toast ' + (type || ''); t.textContent = msg; w.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 300); }, 3200);
  }
  function confirmBox(msg, opts) {
    opts = opts || {};
    return new Promise(res => {
      const ov = document.createElement('div'); ov.className = 'e-overlay open'; ov.style.zIndex = 70;
      const m = document.createElement('div'); m.className = 'e-modal open'; m.style.zIndex = 71;
      m.innerHTML = '<div style="padding:22px"><p style="font-size:14px;font-weight:700;color:#fff;margin-bottom:6px">' + esc(opts.title || 'Are you sure?') + '</p><p class="e-sub" style="line-height:1.5">' + esc(msg) + '</p>' +
        '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px"><button class="e-btn" data-r="0">Cancel</button><button class="e-btn ' + (opts.danger ? 'danger' : 'primary') + '" data-r="1">' + esc(opts.ok || 'Confirm') + '</button></div></div>';
      const done = v => { ov.remove(); m.remove(); res(v); };
      m.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === '1'); });
      ov.addEventListener('click', () => done(false));
      document.body.append(ov, m);
    });
  }

  // ---- CSV export ----
  function csv(rows, columns, filename) {
    const cell = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const lines = [columns.map(c => cell(c.label)).join(',')].concat(rows.map(r => columns.map(c => cell(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(',')));
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  window.ENT = { instagramLogo, putLogo, dropLogo, SUPABASE_URL, SUPABASE_KEY, user, sb, rpc, q, can, init, loadContext, createWorkspace, esc, money, day, dayShort, initials, span, todayStr, ago, digits, waLink, debounce, toast, confirm: confirmBox, csv, EntError, PERMS, setPassword, refreshSession, expiredBox, addDays, mapLink, go, callSheet, stack, igHandle, budget, ROLE_NAMES, strip, stripTo };
})();
