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
    if (op === 'gt') return v != null && Number(v) > Number(arg);
    if (op === 'gte') return v != null && v >= arg;
    if (op === 'ilike') return v != null && new RegExp('^' + decodeURIComponent(arg).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i').test(String(v));
    if (op === 'is') return arg === 'null' ? v == null : String(v) === arg;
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
    row.events = row.events || []; row.schedule = row.schedule || []; if (row.schedule.reduce((t, p) => t + Number(p.percent || 0), 0) > 100) fail('The payment plan adds up to more than 100%.');
    const discount = Number(row.discount || 0), rate = Number(row.tax_rate || 0), paid = Number(row.amount_paid || 0), sub = INV.calc(items, 0, 0).subtotal;
    if (discount < 0 || discount > sub) fail('Discount cannot be more than the invoice subtotal.'); if (rate < 0 || rate > 100) fail('Tax rate must be between 0 and 100.');
    const c = INV.calc(items, discount, rate); Object.assign(row, { subtotal: c.subtotal, tax: c.tax, total: c.total, discount, tax_rate: rate, amount_paid: paid, items });
    if (row.status === 'void' && paid > 0) fail('Remove the recorded payments before voiding this invoice.');
    if (['issued', 'part_paid', 'paid', 'overdue'].includes(row.status)) { if (row.total < paid) fail('The total cannot be lower than the payments already received (' + paid + ').');
      row.status = row.total > 0 && paid >= row.total ? 'paid' : paid > 0 ? 'part_paid' : 'issued'; if (!row.issued_at) row.issued_at = new Date().toISOString(); }
  }
  // Every quotation, invoice and shoot belongs to a job (tested for real in db/test-workflow.sql).
  const T = n => db.tables[n] = db.tables[n] || []; T('enterprise_data_records'); T('enterprise_packages'); T('enterprise_equipment'); T('enterprise_equipment_moves'); T('enterprise_stickers'); T('enterprise_sticker_settings');
  ['enterprise_pricing', 'enterprise_projects', 'enterprise_workflow_stages'].forEach(T);
  const RANKS = ['enquiry', 'lead', 'quote', 'invoice', 'approval', 'crew', 'data', 'work', 'done'];
  if (db.tables.enterprise_workspaces) db.tables.enterprise_workspaces.forEach(w => ['Enquiry', 'Lead', 'Quotation', 'Invoice', 'Client approval', 'Shoot & team', 'Data collection', 'Deliverables', 'Done'].forEach((name, i) => T('enterprise_workflow_stages').push({ id: w.id + '-s' + i, workspace_id: w.id, name, sort_order: i + 1, key: RANKS[i], client_visible: i > 1 })));
  const project = (ws, o) => { const st = T('enterprise_workflow_stages').find(s => s.workspace_id === ws); const p = Object.assign({ id: id(), workspace_id: ws, title: 'New job', client_id: null, lead_id: null, stage_id: st && st.id, auto_rank: 1, state: 'open', share_token: hex(32), share_on: true, show_team: true, show_payment: true, approved_at: null, approved_by: null, links: [], note: null, position: null, viewed_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, o); T('enterprise_projects').push(p); return p; };
  const joinJob = (path, row) => { if (row.project_id) return; const q = row.quote_id && T('enterprise_quotes').find(x => x.id === row.quote_id), sh = row.shoot_id && T('enterprise_events').find(x => x.id === row.shoot_id), l = row.lead_id && T('enterprise_projects').find(x => x.lead_id === row.lead_id);
    const c = db.tables.enterprise_clients.find(x => x.id === row.client_id); row.project_id = (q && q.project_id) || (sh && sh.project_id) || (l && l.id) || project(row.workspace_id, { title: [c && c.name, row.title || row.invoice_number].filter(Boolean).join(' · '), client_id: row.client_id || null }).id; };
  function bookPaid(inv) {
    if (inv.shoots_made || !(inv.amount_paid > 0)) return; const evs = (inv.events || []).filter(e => /^\d{4}-\d\d-\d\d$/.test(e.date || '')); if (!evs.length) return; joinJob('', inv); const c = db.tables.enterprise_clients.find(x => x.id === inv.client_id);
    evs.forEach(e => { if (db.tables.enterprise_events.some(x => x.project_id === inv.project_id && x.event_date === e.date)) return; const n = Object.values(e.crew || {}).reduce((t, x) => t + Number(x), 0);
      const row = { id: id(), workspace_id: inv.workspace_id, project_id: inv.project_id, client_id: inv.client_id, title: [c && c.name, e.name].filter(Boolean).join(' · '), event_type: e.name, event_date: e.date, location: e.venue || null, fee: Math.round(inv.total / evs.length), crew_needed: n || 2, requirements: e.crew || {}, status: 'booked', notes: 'Booked from ' + inv.invoice_number, created_at: new Date().toISOString() }; db.tables.enterprise_events.push(row); if (!inv.shoot_id) inv.shoot_id = row.id; });
    inv.shoots_made = true;
  }
  const syncPaid = invId => { const inv = db.tables.enterprise_invoices.find(x => x.id === invId); if (!inv) return;
    inv.amount_paid = db.tables.enterprise_invoice_payments.filter(p => p.invoice_id === invId).reduce((s, p) => s + Number(p.amount), 0); invoiceRules(inv); bookPaid(inv); };
  function hex(n) { return Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join(''); }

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

  // Shoots and crew (the database enforces these for real; see db/test-crew.sql)
  const memberRole = (uid, ws) => { const m = db.tables.enterprise_workspace_members.find(x => x.user_id === uid && x.workspace_id === ws && x.status === 'active'); return m && m.role; };
  const needRole = (uid, ws, roles) => { if (!roles.includes(memberRole(uid, ws))) fail('not allowed'); };
  const overlap = (aS, aE, bS, bE) => aS <= bE && aE >= bS;
  const ALL_AUDIENCE = ['owner', 'admin', 'manager', 'finance', 'shooter', 'crew', 'editor'];
  function conflictsFor(ev, crewId) {
    const out = [];
    db.tables.enterprise_shoot_assignments.filter(a => a.crew_id === crewId && a.status !== 'declined').forEach(a => {
      const o = db.tables.enterprise_events.find(e => e.id === a.shoot_id); if (!o || o.id === ev.id || o.status === 'cancelled') return;
      if (!overlap(o.event_date, o.end_date || o.event_date, ev.event_date, ev.end_date || ev.event_date)) return;
      if (!o.end_date && !ev.end_date && o.start_time && o.end_time && ev.start_time && ev.end_time && (o.end_time <= ev.start_time || ev.end_time <= o.start_time)) return;
      out.push({ type: 'shoot', id: o.id, title: o.title, date: o.event_date, end_date: o.end_date || null }); });
    db.tables.enterprise_crew_unavailability.filter(u => u.crew_id === crewId && overlap(u.from_date, u.to_date, ev.event_date, ev.end_date || ev.event_date)).forEach(u => out.push({ type: 'away', from: u.from_date, to: u.to_date, reason: u.reason || null }));
    return out;
  }
  function eventCheck(e) { e.title = String(e.title || '').trim(); if (!e.title || e.title.length > 160) fail('new row for relation "enterprise_events" violates check constraint'); if (e.end_date && (e.end_date < e.event_date || (new Date(e.end_date) - new Date(e.event_date)) / 864e5 > 30)) fail('new row for relation "enterprise_events" violates check constraint "enterprise_events_span"'); if (Number(e.fee || 0) < 0) fail('new row for relation "enterprise_events" violates check constraint'); }
  function crewCheck(c, self) {
    c.name = String(c.name || '').trim(); if (!c.name || c.name.length > 120) fail('Please enter a name (up to 120 characters).'); if ((c.skills || []).length > 12) fail('A crew member can have at most 12 skills.');
    if (c.portfolio_url && !/^https:\/\//.test(c.portfolio_url)) fail('The portfolio link must start with https://'); if (Number(c.payout_rate || 0) < 0) fail('The payout rate cannot be negative.');
    if (c.user_id) { if (!db.tables.enterprise_workspace_members.some(m => m.workspace_id === c.workspace_id && m.user_id === c.user_id && m.status === 'active')) fail('That login is not part of your team.');
      if (db.tables.enterprise_crew.some(x => x !== self && x.id !== c.id && x.workspace_id === c.workspace_id && x.user_id === c.user_id)) { const e = new Error('duplicate key value violates unique constraint "enterprise_crew_ws_user_key"'); e.status = 409; throw e; } }
  }
  const notify = (ws, userId, title, body, link, ev) => db.tables.enterprise_notifications.push({ id: id(), workspace_id: ws, user_id: userId || null, audience: ALL_AUDIENCE, kind: 'assignment', title, body, link, read_by: [], created_at: new Date().toISOString(), entity_id: ev });
  const rpcs = {
    enterprise_make_stickers: (a, who) => { needRole(who, a.p_workspace, ['owner', 'admin', 'manager']); if (!(a.p_count >= 1 && a.p_count <= 200)) fail('You can make 1 to 200 stickers at a time.'); return Array.from({ length: a.p_count }, () => { const code = 'S' + hex(5).toUpperCase().replace(/[01]/g, 'X'); db.tables.enterprise_stickers.push({ code, workspace_id: a.p_workspace, created_at: new Date().toISOString() }); return code; }); },
    enterprise_equipment_public: a => { const e = db.tables.enterprise_equipment.find(x => x.tag === a.p_code), st = e || db.tables.enterprise_stickers.find(x => x.code === a.p_code); if (!st) return null; const w = db.tables.enterprise_workspaces.find(x => x.id === st.workspace_id), show = (db.tables.enterprise_sticker_settings[0] || {}).contact !== false; return { code: a.p_code, item: e ? { name: e.name, kind: e.kind, lost: e.status === 'lost' } : null, studio: { name: w.name, logo: w.logo_url, phone: show ? w.phone : null, instagram: show ? w.instagram : null, style: w.client_style, color: w.client_color } }; },
    enterprise_my_invites: (a, who) => db.invites ? db.invites(who) : [],
    enterprise_respond_invite: (a, who) => { const m = db.tables.enterprise_workspace_members.find(x => x.id === a.p_member_id && x.status === 'invited'); if (!m) fail('This invitation is no longer open.'); if (a.p_accept) Object.assign(m, { user_id: who, status: 'active' }); else db.tables.enterprise_workspace_members = db.tables.enterprise_workspace_members.filter(x => x !== m); return null; },
    enterprise_work_shoots: (a, who) => { needRole(who, a.p_workspace_id, ['owner', 'admin', 'manager', 'editor']); return db.tables.enterprise_events.map(({ id, title, event_type, event_date, end_date, location, status }) => ({ id, title, event_type, event_date, end_date, location, status })); },
    enterprise_mark_notifications_read: (a, who) => { (db.tables.enterprise_notifications || []).forEach(n => { if (n.workspace_id === a.p_workspace_id && !n.read_by.includes(who) && (!a.p_ids || a.p_ids.includes(n.id))) n.read_by.push(who); }); return null; },
    enterprise_create_workspace: (a, who) => { const w = { id: id(), name: a.workspace_name, slug: null, phone: null, email: null, address: null, gstin: null, logo_url: null, currency: 'INR', invoice_prefix: 'INV', invoice_terms: null, bank_details: {} };
      db.tables.enterprise_workspaces.push(w); db.tables.enterprise_workspace_members.push({ id: id(), workspace_id: w.id, user_id: who, role: 'owner', status: 'active', display_name: 'Owner', email: 'o@x.com', created_at: new Date().toISOString() }); return w.id; },
    enterprise_next_invoice_number: a => { const w = db.tables.enterprise_workspaces.find(x => x.id === a.p_workspace_id); let c;
      do { w.invoice_counter = (w.invoice_counter || 0) + 1; c = (w.invoice_prefix || 'INV') + '-' + String(w.invoice_counter).padStart(4, '0'); } while (db.tables.enterprise_invoices.some(i => i.workspace_id === w.id && i.invoice_number === c)); return c; },
    enterprise_get_public_invoice: a => { const i = db.tables.enterprise_invoices.find(x => x.share_token === a.p_token && x.status !== 'draft'); if (!i) return null;
      const w = db.tables.enterprise_workspaces.find(x => x.id === i.workspace_id), c = db.tables.enterprise_clients.find(x => x.id === i.client_id);
      return { invoice: { number: i.invoice_number, status: i.status, issued_at: i.issued_at, due_date: i.due_date, items: i.items, subtotal: i.subtotal, discount: i.discount, tax_rate: i.tax_rate, tax: i.tax, total: i.total, amount_paid: i.amount_paid, terms: i.terms, notes: i.notes, events: i.events || [], schedule: i.schedule || [], theme: i.theme || 'gold' },
        studio: { name: w.name, phone: w.phone, email: w.email, address: w.address, gstin: w.gstin, logo: w.logo_url, currency: w.currency, bank: w.bank_details, instagram: w.instagram || null, style: w.client_style, color: w.client_color }, client: c ? { name: c.name, contact: c.contact_name, address: c.address, gstin: c.gstin } : null,
        payments: db.tables.enterprise_invoice_payments.filter(p => p.invoice_id === i.id).map(p => ({ amount: p.amount, paid_at: p.paid_at, method: p.method })) }; },
    enterprise_leave_company: (a, who) => { const M = db.tables.enterprise_workspace_members, m = M.find(x => x.workspace_id === a.p_workspace_id && x.user_id === who); if (!m) fail('You are not part of this company.'); if (m.role === 'owner') fail('The owner cannot leave the company.'); M.splice(M.indexOf(m), 1); return null; },
    enterprise_get_tracking: a => { const p = T('enterprise_projects').find(x => x.share_token === a.p_token && x.share_on && x.state === 'open'); if (!p) return null; const w = db.tables.enterprise_workspaces.find(x => x.id === p.workspace_id), S = T('enterprise_workflow_stages').filter(s => s.workspace_id === w.id).sort((x, y) => x.sort_order - y.sort_order), cur = (S.find(s => s.id === p.stage_id) || S[0]).sort_order;
      const evs = db.tables.enterprise_events.filter(e => e.project_id === p.id && e.status !== 'cancelled'), inv = db.tables.enterprise_invoices.filter(i => i.project_id === p.id && !['draft', 'void'].includes(i.status)), l = db.tables.enterprise_leads.find(x => x.id === p.lead_id), c = db.tables.enterprise_clients.find(x => x.id === p.client_id);
      return { title: p.title, client: (c && c.name) || (l && l.contact_name) || null, note: p.note, approved_at: p.approved_at, approved_by: p.approved_by, can_approve: !p.approved_at && inv.length > 0, studio: { name: w.name, logo: w.logo_url, phone: w.phone, email: w.email, instagram: w.instagram || null, style: w.client_style, color: w.client_color, currency: w.currency },
        stages: S.filter(s => s.client_visible).map(s => ({ name: s.name, key: s.key, state: s.sort_order < cur || (s.sort_order === cur && s.key === 'done') ? 'done' : s.sort_order === cur ? 'now' : 'next' })),
        events: evs.map(e => ({ title: e.event_type || e.title, date: e.event_date, end_date: e.end_date || null, start_time: e.start_time || null, location: e.location, status: e.status, team: p.show_team ? db.tables.enterprise_shoot_assignments.filter(x => x.shoot_id === e.id && x.status !== 'declined').map(x => ({ name: db.tables.enterprise_crew.find(y => y.id === x.crew_id).name, role: x.assignment_role, confirmed: x.status === 'confirmed' })) : null })),
        payment: p.show_payment ? { total: inv.reduce((t, i) => t + i.total, 0), paid: inv.reduce((t, i) => t + i.amount_paid, 0), invoices: inv.map(i => ({ number: i.invoice_number, total: i.total, paid: i.amount_paid, due_date: i.due_date, status: i.status, token: i.share_token })) } : null,
        deliverables: db.tables.enterprise_production_tasks.filter(t => evs.some(e => e.id === t.shoot_id)).map(t => ({ title: t.title, status: t.status, due_date: t.due_date, link: t.delivery_link || null, stage: (db.tables.enterprise_pipeline_stages.find(s => s.id === t.stage_id) || {}).name || null })), links: p.links }; },
    enterprise_client_approve: a => { const p = T('enterprise_projects').find(x => x.share_token === a.p_token); if (!p) fail('This link is not valid.'); if (p.approved_at) return p.approved_at; if (String(a.p_name || '').trim().length < 2) fail('Please type your name to approve.'); p.approved_at = new Date().toISOString(); p.approved_by = a.p_name.trim(); return p.approved_at; },
    enterprise_crew_conflicts: (a, who) => { const ev = db.tables.enterprise_events.find(e => e.id === a.p_event_id); if (!ev) fail('not allowed'); needRole(who, ev.workspace_id, ['owner', 'admin', 'manager']); return conflictsFor(ev, a.p_crew_id); },
    enterprise_assign_crew: (a, who) => { const ev = db.tables.enterprise_events.find(e => e.id === a.p_event_id); if (!ev) fail('not allowed'); needRole(who, ev.workspace_id, ['owner', 'admin', 'manager']);
      const c = db.tables.enterprise_crew.find(x => x.id === a.p_crew_id && x.workspace_id === ev.workspace_id); if (!c) fail('Crew member not found.'); if (!c.active) fail('This person is marked as not active.'); if (ev.status === 'cancelled') fail('This shoot is cancelled.');
      const clashes = conflictsFor(ev, c.id); if (clashes.length && !a.p_force) return { ok: false, conflicts: clashes };
      const role = String(a.p_role || '').trim() || c.role; if (db.tables.enterprise_shoot_assignments.some(x => x.shoot_id === ev.id && x.crew_id === c.id && x.assignment_role === role)) fail('Already booked on this shoot in that role.');
      const row = { id: id(), workspace_id: ev.workspace_id, shoot_id: ev.id, crew_id: c.id, assignment_role: role, call_time: a.p_call_time || null, payout_amount: a.p_payout == null ? Number(c.payout_rate || 0) : Number(a.p_payout), payout_status: 'pending', status: 'invited', notes: a.p_notes || null, created_by: who, created_at: new Date().toISOString(), responded_at: null, paid_at: null };
      db.tables.enterprise_shoot_assignments.push(row); if (c.user_id) notify(ev.workspace_id, c.user_id, 'You are booked: ' + ev.title, ev.event_date, 'my-shoots.html', ev.id); return { ok: true, id: row.id, conflicts: clashes }; },
    enterprise_set_payout_status: (a, who) => { const x = db.tables.enterprise_shoot_assignments.find(r => r.id === a.p_assignment_id); if (!x) fail('not allowed'); needRole(who, x.workspace_id, ['owner', 'admin', 'manager', 'finance']); const r = memberRole(who, x.workspace_id), to = a.p_status;
      if (!['pending', 'approved', 'paid', 'cancelled'].includes(to)) fail('Unknown payout status.'); if (x.payout_status === to) return null;
      if (x.payout_status === 'paid' && to !== 'approved') fail('A paid payout can only be reopened as approved.'); if (to === 'paid' && x.payout_status !== 'approved') fail('Approve the payout before marking it paid.');
      const ok = x.payout_status === 'paid' ? ['owner', 'admin'].includes(r) : to === 'paid' ? ['owner', 'admin', 'finance'].includes(r) : to === 'cancelled' ? ['owner', 'admin', 'manager'].includes(r) : true; if (!ok) fail('You are not allowed to make that change.');
      x.payout_status = to; x.paid_at = to === 'paid' ? new Date().toISOString() : null; return null; },
    enterprise_respond_assignment: (a, who) => { const x = db.tables.enterprise_shoot_assignments.find(r => r.id === a.p_assignment_id); if (!x) fail('not allowed'); const c = db.tables.enterprise_crew.find(y => y.id === x.crew_id); if (!c || c.user_id !== who) fail('not allowed');
      if (!['confirmed', 'declined'].includes(a.p_status)) fail('Reply with confirmed or declined.'); const ev = db.tables.enterprise_events.find(e => e.id === x.shoot_id); if (ev.status === 'cancelled') fail('This shoot is cancelled.'); if (x.payout_status === 'paid') fail('This booking has already been paid, so it cannot be changed.');
      x.status = a.p_status; x.responded_at = new Date().toISOString(); x.payout_status = a.p_status === 'declined' ? 'cancelled' : (x.payout_status === 'cancelled' ? 'pending' : x.payout_status);
      notify(x.workspace_id, null, c.name + (a.p_status === 'confirmed' ? ' confirmed ' : ' declined ') + ev.title, ev.event_date, 'shoots.html?id=' + ev.id, ev.id); return null; },
    enterprise_my_shoots: (a, who) => { if (!memberRole(who, a.p_workspace_id)) fail('not allowed'); const out = [];
      db.tables.enterprise_shoot_assignments.filter(x => x.workspace_id === a.p_workspace_id).forEach(x => { const c = db.tables.enterprise_crew.find(y => y.id === x.crew_id), ev = db.tables.enterprise_events.find(e => e.id === x.shoot_id); if (!c || c.user_id !== who || !ev) return;
        out.push({ assignment_id: x.id, status: x.status, role: x.assignment_role, call_time: x.call_time, payout: x.payout_amount, payout_status: x.payout_status, paid_at: x.paid_at, notes: x.notes, event_id: ev.id, title: ev.title, event_type: ev.event_type, date: ev.event_date, end_date: ev.end_date || null, start_time: ev.start_time || null, end_time: ev.end_time || null, location: ev.location, event_status: ev.status,
          team: db.tables.enterprise_shoot_assignments.filter(z => z.shoot_id === x.shoot_id && z.id !== x.id && z.status !== 'declined').map(z => ({ name: db.tables.enterprise_crew.find(y => y.id === z.crew_id).name, role: z.assignment_role, status: z.status })) }); });
      return out.sort((p, q) => (p.date + (p.start_time || '')).localeCompare(q.date + (q.start_time || ''))); },
    enterprise_slug_available: a => { const s = String(a.p_slug || '').trim().toLowerCase(); const why = slugProblem(s); if (why) return { ok: false, reason: why };
      if (db.tables.enterprise_inquiry_forms.some(f => (f.slug || '').toLowerCase() === s && f.id !== a.p_form_id)) return { ok: false, reason: 'taken' }; return { ok: true, slug: s }; },
    enterprise_get_public_form: a => { const k = String(a.p_token || '').trim(); const f = db.tables.enterprise_inquiry_forms.find(x => x.is_active && (x.token === k || (x.slug || '').toLowerCase() === k.toLowerCase())); if (!f) return null;
      const w = db.tables.enterprise_workspaces.find(x => x.id === f.workspace_id);
      return { studio: w.name, phone: w.phone, logo: w.logo_url, style: w.client_style, color: w.client_color, slug: f.slug, title: f.title, intro: f.intro, event_types: f.event_types, ask_date: f.ask_date, ask_location: f.ask_location, ask_budget: f.ask_budget, success_message: f.success_message, config: f.config || null }; },
    enterprise_get_packages: a => { const k = String(a.p_token || '').trim(), f = db.tables.enterprise_inquiry_forms.find(x => x.token === k || (x.slug || '').toLowerCase() === k.toLowerCase()); if (!f) return null; const w = db.tables.enterprise_workspaces.find(x => x.id === f.workspace_id), g = f.packages_page || {}, prices = g.show_prices !== false;
      return { slug: f.slug || f.token, enquire: f.is_active, title: g.title || '', intro: g.intro || '', show_prices: prices, studio: { name: w.name, logo: w.logo_url, phone: w.phone, currency: w.currency, instagram: w.instagram, style: w.client_style, color: w.client_color }, packages: T('enterprise_packages').filter(p => p.workspace_id === w.id && p.visible).sort((x, y) => x.sort_order - y.sort_order).map(p => ({ ...p, price: prices ? p.price : 0 })) }; },
    enterprise_submit_inquiry: a => { const k = String(a.p_token || '').trim(); const f = db.tables.enterprise_inquiry_forms.find(x => x.is_active && (x.token === k || (x.slug || '').toLowerCase() === k.toLowerCase())); const p = Object.assign({}, a.p_payload || {});
      const bad = m => { throw new Error(m); };
      if (!f) bad('This form is not accepting enquiries right now.'); if (p.website) return { ok: true, message: f.success_message };
      const cfg = f.config, flds = cfg ? cfg.steps.flatMap(s => s.fields) : [];
      flds.forEach(x => { if (x.visible === false && ['phone', 'email', 'event_type', 'event_date', 'location', 'budget', 'message'].includes(x.id)) p[x.id] = ''; });
      if (!String(p.name || '').trim()) bad('Please enter your name.'); if (!String(p.email || '').trim() && !String(p.phone || '').replace(/\D/g, '')) bad('Please enter a phone number or an email address.');
      const answers = {}, pk = T('enterprise_packages').find(x => x.id === p.package_id && x.workspace_id === f.workspace_id && x.visible), bc = flds.find(x => x.id === 'budget'); if (bc && p.budget_choice && (bc.options || []).includes(p.budget_choice)) answers[bc.label] = p.budget_choice;
      flds.forEach(x => { if (x.visible === false) return;
        if (/^q_/.test(x.id)) { const raw = (p.answers || {})[x.id]; const val = Array.isArray(raw) ? raw.join(', ') : String(raw == null ? '' : raw).trim();
          if (x.type === 'multi' && Array.isArray(raw) && raw.some(o => !x.options.includes(o))) bad('Please pick from the listed options for: ' + x.label);
          if ((x.type === 'chips' || x.type === 'select') && val && !x.options.includes(val)) bad('Please pick from the listed options for: ' + x.label);
          if (!val && x.required) bad('Please answer: ' + x.label); if (val) answers[x.label] = val;
        } else if (x.required && ['phone', 'email', 'event_type', 'event_date', 'location', 'budget', 'message'].includes(x.id) && !String(p[x.id] || '').trim() && !(x.id === 'budget' && answers[x.label])) bad('Please fill in: ' + x.label); });
      db.tables.enterprise_leads.push({ id: id(), workspace_id: f.workspace_id, contact_name: p.name, contact_phone: p.phone || null, contact_email: (p.email || '').toLowerCase() || null, event_type: p.event_type || null, event_date: p.event_date || null, location: p.location || null, budget: Number(String(p.budget || '').replace(/[^0-9.]/g, '')) || 0, status: 'new', source: 'Enquiry form', form_id: f.id, created_at: new Date().toISOString(), message: p.message || null, answers: pk ? { Package: pk.name, ...answers } : answers, package_id: pk ? pk.id : null });
      return { ok: true, message: f.success_message }; }
  };
  db.fetch = async (url, opts) => {
    opts = opts || {}; const u = new URL(url); const hdr = opts.headers || {}; const bearer = (hdr.Authorization || '').replace('Bearer ', '');
    if (u.pathname === '/auth/v1/user') { db.passwordSet = JSON.parse(opts.body).password; return { ok: true, status: 200, text: async () => '{}', json: async () => ({}) }; }
    if (u.pathname === '/functions/v1/instagram-logo') { const b = JSON.parse(opts.body), w = db.tables.enterprise_workspaces.find(x => x.id === b.workspace_id); (db.igAsked = db.igAsked || []).push([w.instagram, b.force]); const l = db.igPicture || null; if (l) w.logo_url = l; const o = l ? { logo_url: l } : { logo_url: null, reason: 'not_found' }; return { ok: true, status: 200, text: async () => JSON.stringify(o), json: async () => o }; }
    if (u.pathname.startsWith('/storage/v1/object/')) { (db.files = db.files || []).push([opts.method, u.pathname.slice(19)]); return db.noFiles ? { ok: false, status: 400, text: async () => '{"message":"no"}', json: async () => ({ message: 'no' }) } : { ok: true, status: 200, text: async () => '{}', json: async () => ({}) }; }
    const body = opts.body ? JSON.parse(opts.body) : undefined; const method = opts.method || 'GET';
    const reply = (status, data) => { const t = data === undefined || data === null ? '' : JSON.stringify(data); return { ok: status < 400, status, text: async () => t, json: async () => data }; };
    db.calls.push({ method, path: u.pathname.replace('/rest/v1/', '') + u.search, body });
    if (u.pathname === '/auth/v1/token') { if (db.refreshFail) return reply(400, { message: 'refresh failed' }); db.tokenOk.add('fresh'); return reply(200, { access_token: 'fresh', refresh_token: 'r2' }); }
    const path = u.pathname.replace('/rest/v1/', ''); const anonKeyLike = bearer.startsWith('eyJ');
    if (!anonKeyLike && !db.tokenOk.has(bearer)) return reply(401, { message: 'JWT expired' });
    const who = (db.userOf && db.userOf[bearer]) || 'u-owner';
    if (path.startsWith('rpc/')) { const fn = path.slice(4); if (!rpcs[fn]) return reply(404, { message: 'no such function ' + fn });
      try { return reply(200, rpcs[fn](body || {}, who)); } catch (e) { return reply(400, { message: e.message }); } }
    if (db.broken && db.broken.test(path)) return reply(500, { message: 'server is having trouble' });
    const table = db.tables[path]; if (!table) return reply(404, { message: 'no such table ' + path });
    const params = [...u.searchParams.entries()];
    if (db.missingColumns && (u.searchParams.get('select') || '').includes('invoice_prefix')) return reply(400, { message: 'column enterprise_workspaces_1.invoice_prefix does not exist' });
    if (method === 'GET') {
      let rows = filterRows(table, params);
      if (path === 'enterprise_workspace_members' && (u.searchParams.get('select') || '').includes('enterprise_workspaces')) rows = rows.map(r => ({ ...r, enterprise_workspaces: db.tables.enterprise_workspaces.find(w => w.id === r.workspace_id) }));
      return reply(200, JSON.parse(JSON.stringify(rows)));
    }
    if (method === 'POST' && ['enterprise_events', 'enterprise_crew', 'enterprise_crew_unavailability'].includes(path)) { try { const row = { id: id(), created_at: new Date().toISOString(), ...(path === 'enterprise_events' ? { status: 'booked', fee: 0 } : path === 'enterprise_crew' ? { active: true, skills: [], role: 'crew', payout_rate: 0 } : {}), ...body };
      if (path === 'enterprise_events') { eventCheck(row); joinJob(path, row); } if (path === 'enterprise_crew') crewCheck(row, null); if (path === 'enterprise_crew_unavailability' && row.to_date < row.from_date) fail('new row violates check constraint');
      table.push(row); return reply(201, (opts.headers.Prefer || '').includes('representation') ? [JSON.parse(JSON.stringify(row))] : null); } catch (e) { return reply(e.status || 400, { message: e.message }); } }
    if (method === 'POST' && path === 'enterprise_invoices') { try { const dupe = table.some(i => i.workspace_id === body.workspace_id && i.invoice_number === body.invoice_number); if (dupe) return reply(409, { message: 'duplicate key value violates unique constraint "enterprise_invoices_workspace_id_invoice_number_key"' });
      const row = { id: id(), created_at: new Date().toISOString(), share_token: hex(24), amount_paid: 0, sent_at: null, ...body }; invoiceRules(row); joinJob(path, row); table.push(row); return reply(201, (opts.headers.Prefer || '').includes('representation') ? [JSON.parse(JSON.stringify(row))] : null); } catch (e) { return reply(400, { message: e.message }); } }
    if (method === 'POST' && path === 'enterprise_invoice_payments') { try { const inv = db.tables.enterprise_invoices.find(x => x.id === body.invoice_id); if (!inv || inv.workspace_id !== body.workspace_id) fail('Invoice not found.');
      if (inv.status === 'draft') fail('Issue the invoice before recording a payment.'); if (inv.status === 'void') fail('This invoice is void.');
      const row = { id: id(), paid_at: new Date().toISOString(), ...body }; table.push(row); syncPaid(inv.id);
      db.tables.enterprise_notifications.push({ id: id(), workspace_id: body.workspace_id, kind: 'invoice', title: 'Payment received for ' + inv.invoice_number, body: INV.money(body.amount).replace(/\.00$/, '') + (body.method ? ' via ' + body.method : ''), link: 'invoices.html?id=' + inv.id, read_by: [], created_at: new Date().toISOString() });
      return reply(201, null); } catch (e) { return reply(400, { message: e.message }); } }
    if (method === 'POST' && u.searchParams.get('on_conflict')) { const k = u.searchParams.get('on_conflict'), hit = table.find(r => r[k] === body[k]); if (hit) Object.assign(hit, body); else table.push({ ...body }); return reply(201, null); }
    if (method === 'POST' && path === 'enterprise_workspace_members') { const email = String(body.email).trim().toLowerCase(), known = (db.logins || {})[email]; if (table.some(m => m.workspace_id === body.workspace_id && m.email === email)) return reply(409, { message: 'duplicate key value violates unique constraint' });
      const row = { id: id(), status: 'invited', user_id: null, created_at: new Date().toISOString(), ...body, email }; if (known) Object.assign(row, { user_id: known, status: 'active' }); table.push(row); return reply(201, (opts.headers.Prefer || '').includes('representation') ? [row] : null); }
    if (method === 'POST' && Array.isArray(body)) { const add = body.map(b => ({ id: id(), created_at: new Date().toISOString(), ...b }));      // several rows at once: all or nothing
      if (path === 'enterprise_pipeline_stages') { if (db.oldTypes && add.some(r => !['photo', 'video', 'film', 'album', 'general'].includes(r.pipeline_type))) return reply(400, { message: 'new row for relation "enterprise_pipeline_stages" violates check constraint "enterprise_pipeline_stages_pipeline_type_check"' });
        if (add.some(r => table.some(x => x.pipeline_type === r.pipeline_type && x.name === r.name))) return reply(409, { message: 'duplicate key value violates unique constraint' }); }
      table.push(...add); return reply(201, (opts.headers.Prefer || '').includes('representation') ? JSON.parse(JSON.stringify(add)) : null); }
    if (path === 'enterprise_equipment' && (method === 'POST' || method === 'PATCH')) {      // the same rules as the database triggers
      const hit = method === 'POST' ? [{ id: id(), created_at: new Date().toISOString(), status: 'ok', tag: hex(6).toUpperCase().replace(/[01]/g, 'X'), holder: null, due_back: null, held_since: null }] : filterRows(table, params), M = db.tables.enterprise_equipment_moves, lc = v => String(v || '').trim().toLowerCase();
      for (const r of hit) { const old = { ...r }, next = { ...r, ...body, tag: body.tag || r.tag }; if (body.tag && body.tag !== old.tag) { if (!db.tables.enterprise_stickers.some(x => x.code === body.tag)) return reply(400, { message: 'The code ' + body.tag + ' is not one of your printed stickers.' }); if (table.some(x => x !== r && x.tag === body.tag)) return reply(400, { message: 'The sticker ' + body.tag + ' is already on other equipment.' }); } if (next.kind === 'drive' && table.some(x => x !== r && x.kind === 'drive' && lc(x.name) === lc(next.name))) return reply(409, { message: 'duplicate key value violates unique constraint "enterprise_equipment_drive_name_idx"' });
        if (!next.holder) { next.due_back = null; next.held_since = null; } else if (next.holder !== old.holder) next.held_since = new Date().toISOString(); Object.assign(r, next); if (method === 'POST') table.push(r); if ((next.holder || null) !== (old.holder || null)) M.push({ id: id(), workspace_id: r.workspace_id, equipment_id: r.id, holder: r.holder, due_back: r.due_back, moved_at: new Date().toISOString() });
        if (method === 'PATCH' && old.kind === 'drive' && next.name !== old.name) db.tables.enterprise_data_records.forEach(x => ['place', 'backup'].forEach(k => { if (lc(x[k]) === lc(old.name)) x[k] = next.name; })); }
      return reply(method === 'POST' ? 201 : 204, null); }
    if (method === 'POST' && path === 'enterprise_data_records' && body.assignment_id) { const a = db.tables.enterprise_shoot_assignments.find(x => x.id === body.assignment_id); a.data_received_at = a.data_received_at || new Date().toISOString(); }
    if (method === 'POST') { const row = { id: id(), created_at: new Date().toISOString(), ...body }; if (path === 'enterprise_leads') project(row.workspace_id, { title: [row.contact_name, row.event_type].filter(Boolean).join(' · ') || 'New job', lead_id: row.id }); if (path === 'enterprise_inquiry_forms') { Object.assign(row, { token: 'a1b2c3d4e5f6a1b2c3', is_active: true, title: 'Tell us about your event', intro: 'Share a few details.', event_types: ['Wedding', 'Birthday'], ask_date: true, ask_location: true, ask_budget: true, success_message: 'Thank you!', slug: null, config: null }, body); try { assignSlug(row); configCheck(row.config); } catch (e) { return reply(e.status || 400, { message: e.message }); } }
      if (path === 'enterprise_quotes') joinJob(path, row); if (path === 'enterprise_leads') project(row.workspace_id, { lead_id: row.id, title: [row.contact_name, row.event_type].filter(Boolean).join(' · ') });
      table.push(row); return reply(201, (opts.headers.Prefer || '').includes('representation') ? [row] : null); }
    if (method === 'PATCH') { const hit = filterRows(table, params);
      if (path === 'enterprise_pipeline_stages' && body.name && hit.some(h => table.some(x => x !== h && x.pipeline_type === h.pipeline_type && x.name === body.name))) return reply(409, { message: 'duplicate key value violates unique constraint' });
      try { hit.forEach(r => { if (path === 'enterprise_invoices') { const next = { ...r, ...body }; invoiceRules(next); Object.assign(r, next); } else if (path === 'enterprise_events') { const next = { ...r, ...body }; eventCheck(next); Object.assign(r, next); } else if (path === 'enterprise_crew') { const next = { ...r, ...body }; crewCheck(next, r); Object.assign(r, next); } else if (path === 'enterprise_inquiry_forms') { const next = { ...r, ...body }; configCheck(next.config); assignSlug(next); Object.assign(r, next); } else Object.assign(r, body); }); } catch (e) { return reply(e.status || 400, { message: e.message }); }
      return (opts.headers.Prefer || '').includes('representation') ? reply(200, JSON.parse(JSON.stringify(hit))) : reply(204, null); }
    if (method === 'DELETE') { const gone = filterRows(table, params); gone.forEach(r => table.splice(table.indexOf(r), 1)); if (path === 'enterprise_invoice_payments') gone.forEach(p => syncPaid(p.invoice_id)); if (path === 'enterprise_events') gone.forEach(e => { db.tables.enterprise_shoot_assignments = db.tables.enterprise_shoot_assignments.filter(a => a.shoot_id !== e.id); }); if (path === 'enterprise_crew') gone.forEach(c => { db.tables.enterprise_shoot_assignments = db.tables.enterprise_shoot_assignments.filter(a => a.crew_id !== c.id); }); return reply(204, null); }
    return reply(405, { message: 'method' });
  };
  db.project = project; return db;
}
module.exports = { makeDb };
