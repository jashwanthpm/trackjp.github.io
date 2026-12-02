// A small in-memory stand-in for Supabase (PostgREST + the few RPCs the Enterprise pages use).
// It understands exactly the filters the pages send: eq, neq, lt, lte, gte, in, not.in, ilike, or=(...), order, limit.
const INV = require('../../enterprise/assets/invoice.js');
function makeDb(seed) {
  const db = { tables: JSON.parse(JSON.stringify(seed)), calls: [], tokenOk: new Set(['good']), refreshTo: null, uid: 0 };
  const id = () => 'id-' + (++db.uid);
  const cmp = (a, b) => (a == null ? 1 : b == null ? -1 : a < b ? -1 : a > b ? 1 : 0);
  function match(row, key, spec) {
    const v = row[key]; const [op, ...rest] = spec.split('.'); const arg = rest.join('.');
    if (op === 'eq') return String(v) === arg;
    if (op === 'neq') return String(v) !== arg;
    if (op === 'lt') return v != null && v < arg;
    if (op === 'lte') return v != null && v <= arg;
    if (op === 'gte') return v != null && v >= arg;
    if (op === 'ilike') return v != null && new RegExp('^' + decodeURIComponent(arg).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i').test(String(v));
    if (op === 'in') return arg.replace(/^\(|\)$/g, '').split(',').includes(String(v));
    if (op === 'not') return !match(row, key, arg);
    throw new Error('fake-rest: unsupported filter ' + key + '=' + spec);
  }
  function filterRows(rows, params) {
    let out = rows;
    for (const [k, spec] of params) {
      if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
      if (k === 'or') {
        const parts = spec.replace(/^\(|\)$/g, '').split(/,(?=[a-z_]+\.)/);
        out = out.filter(r => parts.some(p => { const i = p.indexOf('.'); return match(r, p.slice(0, i), p.slice(i + 1)); }));
      } else out = out.filter(r => match(r, k, spec));
    }
    const ord = params.find(([k]) => k === 'order'); if (ord) { const [col, dir] = ord[1].split('.'); out = [...out].sort((a, b) => cmp(a[col], b[col]) * (dir === 'desc' ? -1 : 1)); }
    const lim = params.find(([k]) => k === 'limit'); if (lim) out = out.slice(0, +lim[1]);
    return out;
  }

  // Mirrors the database triggers (tested for real in db/test-invoicing.sql): totals from items, status from payments.
  const fail = m => { throw new Error(m); };
  function invoiceRules(row) {
    const items = Array.isArray(row.items) ? row.items : []; if (items.length > 100) fail('An invoice can have at most 100 line items.');
    items.forEach(i => { const q = Number(i.qty || 0), r = Number(i.rate || 0); if (isNaN(q) || isNaN(r) || q < 0 || r < 0) fail('Invoice line items are not valid.'); });
    const discount = Number(row.discount || 0), rate = Number(row.tax_rate || 0), paid = Number(row.amount_paid || 0), sub = INV.calc(items, 0, 0).subtotal;
    if (discount < 0 || discount > sub) fail('Discount cannot be more than the invoice subtotal.'); if (rate < 0 || rate > 100) fail('Tax rate must be between 0 and 100.');
    const c = INV.calc(items, discount, rate); Object.assign(row, { subtotal: c.subtotal, tax: c.tax, total: c.total, discount, tax_rate: rate, amount_paid: paid, items });
    if (row.status === 'void' && paid > 0) fail('Remove the recorded payments before voiding this invoice.');
    if (['issued', 'part_paid', 'paid', 'overdue'].includes(row.status)) { if (row.total < paid) fail('The total cannot be lower than the payments already received (' + paid + ').');
      row.status = row.total > 0 && paid >= row.total ? 'paid' : paid > 0 ? 'part_paid' : 'issued'; if (!row.issued_at) row.issued_at = new Date().toISOString(); }
  }
  const syncPaid = invId => { const inv = db.tables.enterprise_invoices.find(x => x.id === invId); if (!inv) return;
    inv.amount_paid = db.tables.enterprise_invoice_payments.filter(p => p.invoice_id === invId).reduce((s, p) => s + Number(p.amount), 0); invoiceRules(inv); };
  const hex = n => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');

  // Link names (the database enforces these for real; see db/test-formstudio.sql)
  const RESERVED = ['admin', 'api', 'app', 'enterprise', 'booking', 'ledger', 'invoice', 'invoices', 'enquiry', 'enquiries', 'login', 'logout', 'signup', 'sakkhi', 'support', 'help', 'www', 'static', 'assets', 'settings', 'dashboard', 'shooters', 'solo', 'mcp', 'connect', 'docs', 'meeting', 'quotation', 'notifications', 'privacy', 'terms', 'about', 'contact', 'pricing', 'blog', 'test', 'demo', 'null', 'undefined'];
  const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  const slugProblem = s => !/^[a-z0-9](?:[a-z0-9]|-(?!-)){1,38}[a-z0-9]$/.test(s || '') ? 'format' : /^[a-f0-9]{18}$/.test(s) || RESERVED.includes(s) ? 'reserved' : null;
  function assignSlug(row) {
    row.slug = String(row.slug || '').trim().toLowerCase() || null;
    if (!row.slug) { const w = db.tables.enterprise_workspaces.find(x => x.id === row.workspace_id); let base = slugify(w && w.name).slice(0, 40).replace(/-$/, ''); if (slugProblem(base)) base = 'studio'; let cand = base, n = 1;
      while (db.tables.enterprise_inquiry_forms.some(x => x.id !== row.id && (x.slug || '') === cand) || slugProblem(cand)) { n++; cand = base.slice(0, 39 - String(n).length) + '-' + n; } row.slug = cand; return; }
    const why = slugProblem(row.slug); if (why === 'reserved') fail('That link name is reserved. Please choose another.'); if (why) fail('Use 3 to 40 letters, numbers or single hyphens for the link.');
    if (db.tables.enterprise_inquiry_forms.some(x => x.id !== row.id && (x.slug || '').toLowerCase() === row.slug)) { const e = new Error('duplicate key value violates unique constraint "enterprise_inquiry_forms_slug_key"'); e.status = 409; throw e; }
  }
  function configCheck(cfg) {
    if (cfg == null) return; if (!cfg || !Array.isArray(cfg.steps) || cfg.steps.length < 1 || cfg.steps.length > 6) fail('A form can have 1 to 6 steps.');
    const all = cfg.steps.flatMap(s => s.fields || []); const nm = all.find(x => x.id === 'name'); if (!nm) fail('The form must ask for a name.'); if (nm.visible === false || nm.required === false) fail('The name question is always shown and required.');
    if (!all.some(x => (x.id === 'phone' || x.id === 'email') && x.visible !== false)) fail('Ask for a phone number or an email so you can reply.'); if (all.length > 25) fail('A form can have at most 25 questions.');
  }
  const rpcs = {
    enterprise_mark_notifications_read: (a, who) => { (db.tables.enterprise_notifications || []).forEach(n => { if (n.workspace_id === a.p_workspace_id && !n.read_by.includes(who) && (!a.p_ids || a.p_ids.includes(n.id))) n.read_by.push(who); }); return null; },
    enterprise_create_workspace: (a, who) => { const w = { id: id(), name: a.workspace_name, slug: null, phone: null, email: null, address: null, gstin: null, logo_url: null, currency: 'INR', invoice_prefix: 'INV', invoice_terms: null, bank_details: {} };
      db.tables.enterprise_workspaces.push(w); db.tables.enterprise_workspace_members.push({ id: id(), workspace_id: w.id, user_id: who, role: 'owner', status: 'active', display_name: 'Owner', email: 'o@x.com', created_at: new Date().toISOString() }); return w.id; },
    enterprise_next_invoice_number: a => { const w = db.tables.enterprise_workspaces.find(x => x.id === a.p_workspace_id); let c;
      do { w.invoice_counter = (w.invoice_counter || 0) + 1; c = (w.invoice_prefix || 'INV') + '-' + String(w.invoice_counter).padStart(4, '0'); } while (db.tables.enterprise_invoices.some(i => i.workspace_id === w.id && i.invoice_number === c)); return c; },
    enterprise_get_public_invoice: a => { const i = db.tables.enterprise_invoices.find(x => x.share_token === a.p_token && x.status !== 'draft'); if (!i) return null;
      const w = db.tables.enterprise_workspaces.find(x => x.id === i.workspace_id), c = db.tables.enterprise_clients.find(x => x.id === i.client_id);
      return { invoice: { number: i.invoice_number, status: i.status, issued_at: i.issued_at, due_date: i.due_date, items: i.items, subtotal: i.subtotal, discount: i.discount, tax_rate: i.tax_rate, tax: i.tax, total: i.total, amount_paid: i.amount_paid, terms: i.terms, notes: i.notes },
        studio: { name: w.name, phone: w.phone, email: w.email, address: w.address, gstin: w.gstin, logo: w.logo_url, currency: w.currency, bank: w.bank_details }, client: c ? { name: c.name, contact: c.contact_name, address: c.address, gstin: c.gstin } : null,
        payments: db.tables.enterprise_invoice_payments.filter(p => p.invoice_id === i.id).map(p => ({ amount: p.amount, paid_at: p.paid_at, method: p.method })) }; },
    enterprise_slug_available: a => { const s = String(a.p_slug || '').trim().toLowerCase(); const why = slugProblem(s); if (why) return { ok: false, reason: why };
      if (db.tables.enterprise_inquiry_forms.some(f => (f.slug || '').toLowerCase() === s && f.id !== a.p_form_id)) return { ok: false, reason: 'taken' }; return { ok: true, slug: s }; },
    enterprise_get_public_form: a => { const k = String(a.p_token || '').trim(); const f = db.tables.enterprise_inquiry_forms.find(x => x.is_active && (x.token === k || (x.slug || '').toLowerCase() === k.toLowerCase())); if (!f) return null;
      const w = db.tables.enterprise_workspaces.find(x => x.id === f.workspace_id);
      return { studio: w.name, phone: w.phone, logo: w.logo_url, slug: f.slug, title: f.title, intro: f.intro, event_types: f.event_types, ask_date: f.ask_date, ask_location: f.ask_location, ask_budget: f.ask_budget, success_message: f.success_message, config: f.config || null }; },
    enterprise_submit_inquiry: a => { const k = String(a.p_token || '').trim(); const f = db.tables.enterprise_inquiry_forms.find(x => x.is_active && (x.token === k || (x.slug || '').toLowerCase() === k.toLowerCase())); const p = Object.assign({}, a.p_payload || {});
      const bad = m => { throw new Error(m); };
      if (!f) bad('This form is not accepting enquiries right now.'); if (p.website) return { ok: true, message: f.success_message };
      const cfg = f.config, flds = cfg ? cfg.steps.flatMap(s => s.fields) : [];
      flds.forEach(x => { if (x.visible === false && ['phone', 'email', 'event_type', 'event_date', 'location', 'budget', 'message'].includes(x.id)) p[x.id] = ''; });
      if (!String(p.name || '').trim()) bad('Please enter your name.'); if (!String(p.email || '').trim() && !String(p.phone || '').replace(/\D/g, '')) bad('Please enter a phone number or an email address.');
      const answers = {};
      flds.forEach(x => { if (x.visible === false) return;
        if (/^q_/.test(x.id)) { const raw = (p.answers || {})[x.id]; const val = Array.isArray(raw) ? raw.join(', ') : String(raw == null ? '' : raw).trim();
          if (x.type === 'multi' && Array.isArray(raw) && raw.some(o => !x.options.includes(o))) bad('Please pick from the listed options for: ' + x.label);
          if ((x.type === 'chips' || x.type === 'select') && val && !x.options.includes(val)) bad('Please pick from the listed options for: ' + x.label);
          if (!val && x.required) bad('Please answer: ' + x.label); if (val) answers[x.label] = val;
        } else if (x.required && ['phone', 'email', 'event_type', 'event_date', 'location', 'budget', 'message'].includes(x.id) && !String(p[x.id] || '').trim()) bad('Please fill in: ' + x.label); });
      db.tables.enterprise_leads.push({ id: id(), workspace_id: f.workspace_id, contact_name: p.name, contact_phone: p.phone || null, contact_email: (p.email || '').toLowerCase() || null, event_type: p.event_type || null, event_date: p.event_date || null, location: p.location || null, budget: Number(String(p.budget || '').replace(/[^0-9.]/g, '')) || 0, status: 'new', source: 'Enquiry form', form_id: f.id, created_at: new Date().toISOString(), message: p.message || null, answers });
      return { ok: true, message: f.success_message }; }
  };
  db.fetch = async (url, opts) => {
    opts = opts || {}; const u = new URL(url); const hdr = opts.headers || {}; const bearer = (hdr.Authorization || '').replace('Bearer ', '');
    const body = opts.body ? JSON.parse(opts.body) : undefined; const method = opts.method || 'GET';
    const reply = (status, data) => { const t = data === undefined || data === null ? '' : JSON.stringify(data); return { ok: status < 400, status, text: async () => t, json: async () => data }; };
    db.calls.push({ method, path: u.pathname.replace('/rest/v1/', '') + u.search, body });
    if (u.pathname === '/auth/v1/token') { if (db.refreshFail) return reply(400, { message: 'refresh failed' }); db.tokenOk.add('fresh'); return reply(200, { access_token: 'fresh', refresh_token: 'r2' }); }
    const path = u.pathname.replace('/rest/v1/', ''); const anonKeyLike = bearer.startsWith('eyJ');
    if (!anonKeyLike && !db.tokenOk.has(bearer)) return reply(401, { message: 'JWT expired' });
    const who = (db.userOf && db.userOf[bearer]) || 'u-owner';
    if (path.startsWith('rpc/')) { const fn = path.slice(4); if (!rpcs[fn]) return reply(404, { message: 'no such function ' + fn });
      try { return reply(200, rpcs[fn](body || {}, who)); } catch (e) { return reply(400, { message: e.message }); } }
    const table = db.tables[path]; if (!table) return reply(404, { message: 'no such table ' + path });
    const params = [...u.searchParams.entries()];
    if (db.missingColumns && (u.searchParams.get('select') || '').includes('invoice_prefix')) return reply(400, { message: 'column enterprise_workspaces_1.invoice_prefix does not exist' });
    if (method === 'GET') {
      let rows = filterRows(table, params);
      if (path === 'enterprise_workspace_members' && (u.searchParams.get('select') || '').includes('enterprise_workspaces')) rows = rows.map(r => ({ ...r, enterprise_workspaces: db.tables.enterprise_workspaces.find(w => w.id === r.workspace_id) }));
      return reply(200, JSON.parse(JSON.stringify(rows)));
    }
    if (method === 'POST' && path === 'enterprise_invoices') { try { const dupe = table.some(i => i.workspace_id === body.workspace_id && i.invoice_number === body.invoice_number); if (dupe) return reply(409, { message: 'duplicate key value violates unique constraint "enterprise_invoices_workspace_id_invoice_number_key"' });
      const row = { id: id(), created_at: new Date().toISOString(), share_token: hex(24), amount_paid: 0, sent_at: null, ...body }; invoiceRules(row); table.push(row); return reply(201, (opts.headers.Prefer || '').includes('representation') ? [JSON.parse(JSON.stringify(row))] : null); } catch (e) { return reply(400, { message: e.message }); } }
    if (method === 'POST' && path === 'enterprise_invoice_payments') { try { const inv = db.tables.enterprise_invoices.find(x => x.id === body.invoice_id); if (!inv || inv.workspace_id !== body.workspace_id) fail('Invoice not found.');
      if (inv.status === 'draft') fail('Issue the invoice before recording a payment.'); if (inv.status === 'void') fail('This invoice is void.');
      const row = { id: id(), paid_at: new Date().toISOString(), ...body }; table.push(row); syncPaid(inv.id);
      db.tables.enterprise_notifications.push({ id: id(), workspace_id: body.workspace_id, kind: 'invoice', title: 'Payment received for ' + inv.invoice_number, body: INV.money(body.amount).replace(/\.00$/, '') + (body.method ? ' via ' + body.method : ''), link: 'invoices.html?id=' + inv.id, read_by: [], created_at: new Date().toISOString() });
      return reply(201, null); } catch (e) { return reply(400, { message: e.message }); } }
    if (method === 'POST') { const row = { id: id(), created_at: new Date().toISOString(), ...body }; if (path === 'enterprise_inquiry_forms') { Object.assign(row, { token: 'a1b2c3d4e5f6a1b2c3', is_active: true, title: 'Tell us about your event', intro: 'Share a few details.', event_types: ['Wedding', 'Birthday'], ask_date: true, ask_location: true, ask_budget: true, success_message: 'Thank you!', slug: null, config: null }, body); try { assignSlug(row); configCheck(row.config); } catch (e) { return reply(e.status || 400, { message: e.message }); } }
      table.push(row); return reply(201, (opts.headers.Prefer || '').includes('representation') ? [row] : null); }
    if (method === 'PATCH') { const hit = filterRows(table, params);
      try { hit.forEach(r => { if (path === 'enterprise_invoices') { const next = { ...r, ...body }; invoiceRules(next); Object.assign(r, next); } else if (path === 'enterprise_inquiry_forms') { const next = { ...r, ...body }; configCheck(next.config); assignSlug(next); Object.assign(r, next); } else Object.assign(r, body); }); } catch (e) { return reply(e.status || 400, { message: e.message }); }
      return (opts.headers.Prefer || '').includes('representation') ? reply(200, JSON.parse(JSON.stringify(hit))) : reply(204, null); }
    if (method === 'DELETE') { const gone = filterRows(table, params); gone.forEach(r => table.splice(table.indexOf(r), 1)); if (path === 'enterprise_invoice_payments') gone.forEach(p => syncPaid(p.invoice_id)); return reply(204, null); }
    return reply(405, { message: 'method' });
  };
  return db;
}
module.exports = { makeDb };
