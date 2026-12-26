// Runs the real Enterprise pages in a simulated browser against an in-memory fake Supabase.
//   cd tests/enterprise && npm ci && npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeDb } = require('./fake-rest.js');

const ROOT = path.resolve(__dirname, '../..');
const ENT_JS = fs.readFileSync(path.join(ROOT, 'enterprise/assets/ent.js'), 'utf8');
const opened = [];   // every simulated page, closed at the end so their timers cannot keep the process alive
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); for (;;) { try { const v = fn(); if (v) return v; } catch (e) {} if (Date.now() - t > ms) throw new Error('timed out waiting: ' + fn); await wait(15); } };
const iso = d => new Date(Date.now() + d * 864e5).toISOString();
const day = d => iso(d).slice(0, 10);

function seed() {
  return {
    enterprise_workspaces: [{ id: 'w1', name: 'Acme Weddings', slug: null, phone: '+91 98765 43210', email: 'hello@acme.com', address: '12 MG Road, Kochi', gstin: null, logo_url: null, currency: 'INR', invoice_prefix: 'INV', invoice_counter: 0, invoice_terms: 'Payment due within 15 days.', bank_details: { account_name: 'Acme Weddings', account_number: '1234567890', ifsc: 'HDFC0001234', bank: 'HDFC Bank, Kochi', upi: 'acme@upi' } }],
    enterprise_workspace_members: [
      { id: 'm1', workspace_id: 'w1', user_id: 'u-owner', role: 'owner', status: 'active', display_name: 'Olivia Owner', email: 'o@acme.com', created_at: iso(-90) },
      { id: 'm2', workspace_id: 'w1', user_id: 'u-shooter', role: 'shooter', status: 'active', display_name: 'Sam Shooter', email: 's@acme.com', created_at: iso(-80) },
      { id: 'm3', workspace_id: 'w1', user_id: 'u-fin', role: 'finance', status: 'active', display_name: 'Fin Ance', email: 'f@acme.com', created_at: iso(-70) }],
    enterprise_leads: [
      { id: 'l1', workspace_id: 'w1', contact_name: 'Priya Nair', contact_phone: '9876543210', contact_email: 'priya@x.com', event_type: 'Wedding', event_date: day(30), location: 'Kochi', budget: 150000, status: 'new', source: 'Enquiry form', created_at: iso(-1 / 24), follow_up_at: null, priority: 'normal', message: 'Need 2 photographers' },
      { id: 'l2', workspace_id: 'w1', contact_name: 'Rahul Verma', contact_phone: '9000000002', contact_email: null, event_type: 'Corporate event', event_date: null, location: null, budget: 80000, status: 'contacted', source: 'Phone call', created_at: iso(-2), follow_up_at: iso(-2 / 24), priority: 'high' },
      { id: 'l3', workspace_id: 'w1', contact_name: 'Meera Iyer', contact_phone: null, contact_email: 'meera@x.com', event_type: 'Birthday', event_date: null, location: null, budget: 40000, status: 'quoted', source: 'Instagram', created_at: iso(-5), follow_up_at: null, priority: 'normal' },
      { id: 'l4', workspace_id: 'w1', contact_name: 'Arjun Das', contact_phone: '9000000004', contact_email: 'arjun@x.com', event_type: 'Wedding', event_date: day(20), location: 'Goa', budget: 200000, status: 'won', source: 'Referral', created_at: new Date().toISOString(), follow_up_at: null, client_id: null, priority: 'normal' },
      { id: 'l5', workspace_id: 'w1', contact_name: 'Old Lead', contact_phone: null, contact_email: null, event_type: null, event_date: null, location: null, budget: 10000, status: 'lost', source: 'Website', created_at: iso(-40), follow_up_at: null, lost_reason: 'No response', priority: 'normal' }],
    enterprise_clients: [
      { id: 'c1', workspace_id: 'w1', name: 'Priya Nair Studio', contact_name: 'Priya Nair', email: 'priya@studio.com', phone: '9876543210', address: 'Kochi', gstin: null, client_type: 'direct', notes: null },
      { id: 'c2', workspace_id: 'w1', name: 'Acme Corp', contact_name: 'Ravi', email: 'ravi@acme.com', phone: '+91 90000 12345', address: 'Bengaluru', gstin: '29ABCDE1234F1Z5', client_type: 'corporate', notes: null }],
    enterprise_invoices: [
      { id: 'i1', workspace_id: 'w1', client_id: 'c1', invoice_number: 'INV-001', status: 'issued', items: [{ description: 'Wedding shoot', qty: 1, rate: 50000 }], subtotal: 50000, discount: 0, tax_rate: 0, tax: 0, total: 50000, amount_paid: 20000, due_date: day(-10), issued_at: iso(-20), share_token: 'a1a1a1a1a1a1a1a1a1a1a1a1', terms: 'Pay within 15 days', notes: null, sent_at: null, created_at: iso(-20) },
      { id: 'i2', workspace_id: 'w1', client_id: 'c1', invoice_number: 'INV-002', status: 'paid', items: [{ description: 'Pre-wedding', qty: 1, rate: 30000 }], subtotal: 30000, discount: 0, tax_rate: 0, tax: 0, total: 30000, amount_paid: 30000, due_date: day(-30), issued_at: iso(-45), share_token: 'b2b2b2b2b2b2b2b2b2b2b2b2', terms: null, notes: null, sent_at: iso(-44), created_at: iso(-45) },
      { id: 'i3', workspace_id: 'w1', client_id: 'c2', invoice_number: 'INV-003', status: 'part_paid', items: [{ description: 'Product shoot', qty: 1, rate: 20000 }], subtotal: 20000, discount: 0, tax_rate: 0, tax: 0, total: 20000, amount_paid: 5000, due_date: day(5), issued_at: iso(-3), share_token: 'c3c3c3c3c3c3c3c3c3c3c3c3', terms: null, notes: null, sent_at: null, created_at: iso(-3) },
      { id: 'i4', workspace_id: 'w1', client_id: 'c2', invoice_number: 'INV-004', status: 'draft', items: [{ description: 'Album', qty: 1, rate: 15000 }], subtotal: 15000, discount: 0, tax_rate: 0, tax: 0, total: 15000, amount_paid: 0, due_date: null, issued_at: null, share_token: 'd4d4d4d4d4d4d4d4d4d4d4d4', terms: null, notes: null, sent_at: null, created_at: iso(-1) }],
    enterprise_invoice_payments: [
      { id: 'p1', workspace_id: 'w1', invoice_id: 'i1', amount: 20000, method: 'UPI', paid_at: iso(-40) },
      { id: 'p2', workspace_id: 'w1', invoice_id: 'i2', amount: 30000, method: 'Bank transfer', paid_at: new Date().toISOString() },
      { id: 'p3', workspace_id: 'w1', invoice_id: 'i3', amount: 5000, method: 'Cash', paid_at: new Date().toISOString() }],
    enterprise_reminders: [],
    enterprise_events: [], enterprise_crew: [], enterprise_shoot_assignments: [], enterprise_crew_unavailability: [],
    enterprise_notifications: [
      { id: 'n1', workspace_id: 'w1', kind: 'lead', title: 'New enquiry from Priya Nair', body: 'Wedding', link: 'leads.html?id=l1', read_by: [], created_at: iso(-1 / 24) },
      { id: 'n2', workspace_id: 'w1', kind: 'lead', title: 'New enquiry from Kiran', body: 'Birthday', link: 'leads.html?id=l3', read_by: [], created_at: iso(-3 / 24) },
      { id: 'n3', workspace_id: 'w1', kind: 'lead', title: 'Old news', body: '', link: null, read_by: ['u-owner'], created_at: iso(-9) }],
    enterprise_inquiry_forms: [], enterprise_quotes: [], enterprise_pipeline_stages: [], enterprise_production_tasks: [], enterprise_shoot_expenses: []
  };
}

// The simulated browser has no server: put the page's own scripts straight into it.
const inline = html => html.replace(/<script\s+src=["'](?:\/enterprise\/|\.\.\/enterprise\/)?assets\/([\w-]+\.js)(?:\?v=\d+)?["']\s*><\/script>/gi, (m, f) => '<script>' + fs.readFileSync(path.join(ROOT, 'enterprise/assets', f), 'utf8') + '</script>');

async function open(file, { db, url, user = 'u-owner', token = 'good', extra, search = '' } = {}) {
  db = db || makeDb(seed());
  db.tokenOk.add(token); db.userOf = Object.assign(db.userOf || {}, { [token]: user });
  const html = inline(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) errors.push(e.message.slice(0, 160)); });
  const blobs = [];
  const dom = new JSDOM(html, { url: url || ('https://sakkhi.co.in/' + file + search), runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.tailwind = {}; w.scrollTo = () => {}; w.fetch = db.fetch;
      w.localStorage.setItem('currentUser', JSON.stringify({ id: user, name: user === 'u-owner' ? 'Olivia Owner' : 'Someone', email: 'x@acme.com', token, refreshToken: 'r1' }));
      w.URL.createObjectURL = b => { blobs.push(b); return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
      w.HTMLAnchorElement.prototype.click = function () {};
      Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async t => { w.__copied = t; } } });
      if (extra) extra(w);
    } });
  opened.push(dom);
  const w = dom.window, d = w.document;
  const $ = id => d.getElementById(id);
  const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  const type = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); };
  return { dom, w, d, $, click, type, db, errors, blobs };
}
test.after(() => opened.forEach(d => { try { d.window.close(); } catch (e) {} }));
const toasts = p => [...p.d.querySelectorAll('.e-toast')].map(t => t.textContent);

/* ======================= ent.js ======================= */
test('session: an expired token is refreshed once and the request retried', async () => {
  const p = await open('enterprise/dashboard.html', { token: 'stale' });
  p.db.tokenOk.delete('stale');                                   // the token the page starts with has expired
  const rows = await p.w.ENT.sb('enterprise_clients?workspace_id=eq.w1&select=id');
  assert.equal(rows.length, 2);
  assert.equal(JSON.parse(p.w.localStorage.getItem('currentUser')).token, 'fresh', 'new token saved for the Solo app too');
  assert.ok(p.db.calls.some(c => c.path.startsWith('../auth') || c.path.includes('auth/v1/token')), 'called the refresh endpoint');
});

/* ======================= Shell ======================= */
test('shell: shows who you are, role-aware menu, and loads the overview', async () => {
  const p = await open('enterprise/index.html');
  await until(() => p.$('me-role').textContent === 'Owner');
  assert.equal(p.$('me-name').textContent, 'Olivia Owner');
  assert.equal(p.$('me-ws').textContent, 'Acme Weddings');
  assert.match(p.$('view').getAttribute('src'), /dashboard\.html\?v=\w+$/);
  const hid = [...p.d.querySelectorAll('[data-perm]')].filter(e => e.style.display === 'none').map(e => e.getAttribute('href'));
  assert.deepEqual(hid, ['my-shoots.html'], 'owner sees every menu item except My Shoots, which is for crew');
  for (const h of ['shoots.html', 'shooters.html']) assert.ok(p.d.querySelector('[data-perm][href="' + h + '"]'), h + ' is in the menu');
  assert.equal(p.$('me-solo').getAttribute('href'), '/app/', 'Switch to Solo goes to the Solo app');
  assert.equal(p.$('side-solo').getAttribute('href'), '/app/');
  assert.deepEqual(p.errors, []);
});
test('shell: a shooter only sees what their role allows', async () => {
  const p = await open('enterprise/index.html', { user: 'u-shooter', token: 'tok-s' });
  await until(() => p.$('me-role').textContent === 'Shooter');
  const hidden = [...p.d.querySelectorAll('[data-perm]')].filter(e => e.style.display === 'none').map(e => e.getAttribute('href'));
  for (const h of ['leads.html', 'forms.html', 'invoices.html', 'team.html', 'dashboard.html', 'shoots.html', 'shooters.html']) assert.ok(hidden.includes(h), h + ' hidden');
  assert.ok(!hidden.includes('my-shoots.html'), 'crew see My Shoots');
  assert.match(p.$('view').getAttribute('src'), /my-shoots\.html\?v=\w+$/, 'lands on their own shoots, not the money dashboard');
  p.w.ENT_SHELL.go('leads.html');
  assert.match(p.$('view').getAttribute('src'), /my-shoots\.html\?v=\w+$/, 'typing a forbidden page in the URL does not open it');
});
test('shell: deep links only open pages from the allow-list', async () => {
  const p = await open('enterprise/index.html', { url: 'https://sakkhi.co.in/enterprise/#leads.html%3Fid%3Dl2' });
  await until(() => p.$('me-role').textContent === 'Owner');
  assert.match(p.$('view').getAttribute('src'), /leads\.html\?id=l2&v=\w+$/);
  p.w.ENT_SHELL.go('https://evil.example/x.html'); assert.match(p.$('view').getAttribute('src'), /dashboard\.html\?v=\w+$/);
  p.w.ENT_SHELL.go('javascript:alert(1)'); assert.match(p.$('view').getAttribute('src'), /dashboard\.html\?v=\w+$/);
});
test('shell: notifications combine saved alerts with live overdue invoices and follow-ups', async () => {
  const p = await open('enterprise/index.html');
  await until(() => p.$('bell-dot').textContent === '4');
  assert.equal(p.$('nav-leads-pill').textContent, '2', 'Leads menu badge = unread new enquiries');
  p.click(p.$('bell'));
  const text = p.$('bell-list').textContent;
  assert.match(text, /New enquiry from Priya Nair/); assert.match(text, /Invoice INV-001 is overdue/); assert.match(text, /Follow up with Rahul Verma/);
  assert.doesNotMatch(text, /INV-003/, 'a not-yet-due invoice is not an alert');
  // opening one marks only it read and goes to the lead
  const first = [...p.$('bell-list').querySelectorAll('button')].find(b => /Priya Nair/.test(b.textContent));
  p.click(first);
  await until(() => p.$('bell-dot').textContent === '3');
  assert.match(p.$('view').getAttribute('src'), /leads\.html\?id=l1&v=\w+$/);
  assert.ok(p.db.calls.some(c => c.path === 'rpc/enterprise_mark_notifications_read' && c.body.p_ids[0] === 'n1'));
  p.click(p.$('mark-all'));
  await until(() => p.$('bell-dot').textContent === '2', 2000);     // only the two live alerts remain
  assert.deepEqual(p.db.tables.enterprise_notifications.map(n => n.read_by.includes('u-owner')), [true, true, true]);
});
test('shell: global search finds leads, clients and invoices, and opens them', async () => {
  const p = await open('enterprise/index.html');
  await until(() => p.$('me-role').textContent === 'Owner');
  p.type(p.$('gs'), 'priya');
  await until(() => p.$('gs-pop').classList.contains('open') && /Priya Nair/.test(p.$('gs-pop').textContent), 2500);
  assert.match(p.$('gs-pop').textContent, /Leads/); assert.match(p.$('gs-pop').textContent, /Clients/); assert.match(p.$('gs-pop').textContent, /Priya Nair Studio/);
  p.click(p.$('gs-pop').querySelector('[data-go^="leads.html?id=l1"]'));
  assert.match(p.$('view').getAttribute('src'), /leads\.html\?id=l1&v=\w+$/);
  assert.equal(p.$('gs').value, '');
  p.type(p.$('gs'), 'INV-00'); await until(() => /INV-001/.test(p.$('gs-pop').textContent), 2500);
  p.type(p.$('gs'), 'zzzz'); await until(() => /No matches/.test(p.$('gs-pop').textContent), 2500);
  p.type(p.$('gs'), '),(x'); await wait(400);   // characters that could break the filter are neutralised, no crash
  assert.deepEqual(p.errors, []);
});
test('shell: sign out wipes the session but keeps the device id', async () => {
  const p = await open('enterprise/index.html', { extra: w => w.localStorage.setItem('current_device_id', 'dev-9') });
  await until(() => p.$('me-role').textContent === 'Owner');
  p.click(p.$('signout'));
  assert.equal(p.w.localStorage.getItem('currentUser'), null); assert.equal(p.w.localStorage.getItem('current_device_id'), 'dev-9');
});
test('shell: if the database update was not run yet, say so instead of showing a blank page', async () => {
  const db = makeDb(seed()); db.missingColumns = true;
  const p = await open('enterprise/index.html', { db });
  await until(() => p.$('me-ws').textContent === 'Acme Weddings');
  assert.ok(!p.$('mig').classList.contains('hidden'), 'banner shown'); assert.match(p.$('mig').textContent, /Apply Enterprise database update/);
  const ok = await open('enterprise/index.html'); await until(() => ok.$('me-role').textContent === 'Owner'); assert.ok(ok.$('mig').classList.contains('hidden'), 'no banner when everything is up to date');
});
test('shell: a new company is asked to set up its workspace first', async () => {
  const p = await open('enterprise/index.html', { user: 'u-new', token: 'tok-new' });
  await until(() => p.$('onb').classList.contains('open'));
  p.click(p.$('onb-go')); assert.match(p.$('onb-err').textContent, /company name/);
  p.type(p.$('onb-name'), 'Fresh Frames'); p.click(p.$('onb-go'));
  await until(() => !p.$('onb').classList.contains('open') && p.$('me-ws').textContent === 'Fresh Frames', 2500);
  assert.equal(p.$('me-role').textContent, 'Owner');
});

/* ======================= Overview ======================= */
test('overview: figures are correct and lists are filled', async () => {
  const p = await open('enterprise/dashboard.html');
  await until(() => /Outstanding/.test(p.$('kpis').textContent));
  const t = p.$('kpis').textContent.replace(/\s+/g, ' ');
  assert.match(t, /New enquiries\s*4/); assert.match(t, /₹2,70,000/); assert.match(t, /Won this month\s*1/); assert.match(t, /₹2,00,000 in bookings/); assert.match(t, /₹45,000/); assert.match(t, /2 unpaid invoices/);
  assert.match(p.$('recent').textContent, /Priya Nair/); assert.match(p.$('followups').textContent, /Rahul Verma/);
  assert.match(p.$('events').textContent, /Arjun Das/); assert.match(p.$('overdue').textContent, /INV-001/); assert.doesNotMatch(p.$('overdue').textContent, /INV-003/);
  assert.match(p.$('overdue').textContent, /₹30,000/, 'overdue amount is what is still owed, not the invoice total');
  assert.match(p.$('setup').textContent, /Share your enquiry form/, 'checklist shows the steps still to do');
  assert.deepEqual(p.errors, []);
});
test('overview: an empty company gets guidance, not blanks', async () => {
  const db = makeDb(seed()); db.tables.enterprise_leads = []; db.tables.enterprise_invoices = [];
  const p = await open('enterprise/dashboard.html', { db });
  await until(() => /Outstanding/.test(p.$('kpis').textContent));
  assert.match(p.$('recent').textContent, /No enquiries yet/); assert.match(p.$('kpis').textContent, /₹0/);
});

/* ======================= Leads ======================= */
const cardsIn = (p, col) => [...p.d.querySelectorAll('.col[data-col="' + col + '"] .lcard')].map(c => c.textContent);
test('leads: board groups leads by stage', async () => {
  const p = await open('enterprise/leads.html', { search: '?view=board' });
  await until(() => p.d.querySelector('.board'));
  assert.equal(p.d.querySelectorAll('.col').length, 6);
  assert.match(cardsIn(p, 'new')[0], /Priya Nair/); assert.match(cardsIn(p, 'contacted')[0], /Follow up now/, 'overdue follow-up is flagged'); assert.match(cardsIn(p, 'won')[0], /Arjun Das/); assert.match(cardsIn(p, 'lost')[0], /Old Lead/);
  assert.match(p.$('sub').textContent, /3 open leads, 1 waiting for a first reply, 1 to follow up today/);
  assert.deepEqual(p.errors, []);
});
test('leads: search, source filter, list view and stage chips', async () => {
  const p = await open('enterprise/leads.html', { search: '?view=board' }); await until(() => p.d.querySelector('.board'));
  p.type(p.$('q'), 'rahul'); await until(() => p.d.querySelectorAll('.lcard').length === 1);
  p.type(p.$('q'), ''); await until(() => p.d.querySelectorAll('.lcard').length === 5);
  p.type(p.$('src'), 'Instagram'); await until(() => p.d.querySelectorAll('.lcard').length === 1); p.type(p.$('src'), '');
  p.click(p.$('v-list')); await until(() => p.d.querySelector('.lrs'));
  assert.equal(p.d.querySelectorAll('[data-row]').length, 5);
  p.click(p.d.querySelector('#chips [data-st="won"]')); await until(() => p.d.querySelectorAll('[data-row]').length === 1);
  assert.match(p.d.querySelector('[data-row]').textContent, /Arjun Das/);
});
test('leads: moving a lead changes its stage and saves it; a failure rolls it back', async () => {
  const p = await open('enterprise/leads.html', { search: '?view=board' }); await until(() => p.d.querySelector('.board'));
  p.type(p.d.querySelector('[data-mv="l3"]'), 'won');
  await until(() => cardsIn(p, 'won').some(c => /Meera/.test(c)));
  const patch = p.db.calls.find(c => c.method === 'PATCH' && c.path.includes('id=eq.l3'));
  assert.equal(patch.body.status, 'won'); assert.equal(p.db.tables.enterprise_leads.find(l => l.id === 'l3').status, 'won');
  p.db.refreshFail = true; p.db.tokenOk.clear();                     // the session has expired and cannot be renewed
  p.type(p.d.querySelector('[data-mv="l1"]'), 'contacted');
  await until(() => toasts(p).some(t => /Could not move/.test(t)), 3000);
  assert.ok(cardsIn(p, 'new').some(c => /Priya/.test(c)), 'card went back where it was');
});
test('leads: marking lost asks for a reason and stores it', async () => {
  const p = await open('enterprise/leads.html', { search: '?view=board' }); await until(() => p.d.querySelector('.board'));
  p.type(p.d.querySelector('[data-mv="l2"]'), 'lost');
  await until(() => p.$('lostm').classList.contains('open'));
  p.type(p.$('lost-r'), 'Budget too high'); p.click(p.$('lost-ok'));
  await until(() => p.db.tables.enterprise_leads.find(l => l.id === 'l2').status === 'lost');
  assert.equal(p.db.tables.enterprise_leads.find(l => l.id === 'l2').lost_reason, 'Budget too high');
});
test('leads: adding a lead validates, saves and appears on the board', async () => {
  const p = await open('enterprise/leads.html', { search: '?view=board' }); await until(() => p.d.querySelector('.board'));
  p.click(p.$('add')); await until(() => p.$('dr').classList.contains('open'));
  const before = p.db.calls.length;
  p.click(p.$('d-save')); assert.ok(toasts(p).some(t => /enter a name/.test(t))); assert.equal(p.db.calls.length, before, 'nothing sent without a name');
  p.type(p.$('f-name'), 'Test Client'); p.type(p.$('f-email'), 'nope'); p.click(p.$('d-save')); assert.ok(toasts(p).some(t => /email address/.test(t)));
  p.type(p.$('f-email'), 'Test@Client.com'); p.type(p.$('f-phone'), '99999 11111'); p.type(p.$('f-type'), 'Wedding'); p.type(p.$('f-budget'), '25000'); p.type(p.$('f-source'), 'Referral');
  p.click(p.$('d-save'));
  await until(() => p.db.tables.enterprise_leads.some(l => l.contact_name === 'Test Client'));
  const row = p.db.tables.enterprise_leads.find(l => l.contact_name === 'Test Client');
  assert.equal(row.workspace_id, 'w1'); assert.equal(row.created_by, 'u-owner'); assert.equal(row.status, 'new'); assert.equal(row.budget, 25000); assert.equal(row.contact_email, 'test@client.com');
  await until(() => cardsIn(p, 'new').some(c => /Test Client/.test(c)));
  assert.ok(!p.$('dr').classList.contains('open'), 'drawer closes after saving');
});
test('leads: editing saves only to that lead', async () => {
  const p = await open('enterprise/leads.html', { search: '?view=board' }); await until(() => p.d.querySelector('.board'));
  p.click(p.d.querySelector('.lcard[data-id="l1"]')); await until(() => p.$('dr').classList.contains('open'));
  assert.equal(p.$('f-name').value, 'Priya Nair'); assert.match(p.$('dr-body').innerHTML, /wa\.me\/919876543210/, 'WhatsApp link adds the country code'); assert.match(p.$('dr-body').innerHTML, /tel:9876543210/);
  p.type(p.$('f-phone'), '90000 99999'); p.type(p.$('f-fu'), '2030-01-02T10:30'); p.click(p.$('d-save'));
  await until(() => p.db.tables.enterprise_leads.find(l => l.id === 'l1').contact_phone === '90000 99999');
  assert.ok(p.db.calls.find(c => c.method === 'PATCH' && c.path.includes('id=eq.l1')));
  assert.equal(p.db.tables.enterprise_leads.find(l => l.id === 'l2').contact_phone, '9000000002', 'other leads untouched');
  assert.match(p.db.tables.enterprise_leads.find(l => l.id === 'l1').follow_up_at, /^2030-01-02T/);
});
test('leads: delete asks first, and only managers can do it', async () => {
  const p = await open('enterprise/leads.html', { search: '?view=board' }); await until(() => p.d.querySelector('.board'));
  p.click(p.d.querySelector('.lcard[data-id="l5"]')); await until(() => p.$('d-del'));
  p.click(p.$('d-del')); await until(() => p.d.querySelector('.e-modal.open [data-r="0"]'));
  p.click(p.d.querySelector('.e-modal.open [data-r="0"]')); await wait(60); assert.ok(p.db.tables.enterprise_leads.some(l => l.id === 'l5'), 'cancel keeps it');
  p.click(p.$('d-del')); await until(() => p.d.querySelector('.e-modal.open [data-r="1"]')); p.click(p.d.querySelector('.e-modal.open [data-r="1"]'));
  await until(() => !p.db.tables.enterprise_leads.some(l => l.id === 'l5'));
  const f = await open('enterprise/leads.html', { search: '?view=board', user: 'u-fin', token: 'tok-f' }); await until(() => f.d.querySelector('.board'));
  f.click(f.d.querySelector('.lcard[data-id="l1"]')); await until(() => f.$('d-save')); assert.equal(f.$('d-del'), null, 'finance sees no delete button');
});
test('leads: deep links open the right lead or a blank form', async () => {
  const a = await open('enterprise/leads.html', { search: '?id=l2' }); await until(() => a.$('dr').classList.contains('open')); assert.equal(a.$('f-name').value, 'Rahul Verma');
  const b = await open('enterprise/leads.html', { search: '?new=1' }); await until(() => b.$('dr').classList.contains('open')); assert.equal(b.$('f-name').value, ''); assert.equal(b.$('dr-title').textContent, 'New lead');
  const c = await open('enterprise/leads.html', { search: '?id=nope' }); await until(() => toasts(c).some(t => /no longer exists/.test(t)));
});
test('leads: export downloads the visible leads as CSV', async () => {
  const p = await open('enterprise/leads.html', { search: '?view=board' }); await until(() => p.d.querySelector('.board'));
  p.type(p.$('q'), 'priya'); await until(() => p.d.querySelectorAll('.lcard').length === 1);
  p.click(p.$('export')); await until(() => p.blobs.length);
  const read = (m) => new Promise(r => { const fr = new p.w.FileReader(); fr.onload = () => r(fr.result); fr[m](p.blobs[0]); });
  const csv = await read('readAsText'), bytes = new Uint8Array(await read('readAsArrayBuffer'));
  assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF], 'starts with a byte-order mark so Excel reads rupee signs and accents correctly');
  assert.match(csv, /^Name,Phone,Email/); assert.match(csv, /Priya Nair/); assert.doesNotMatch(csv, /Rahul/);
});
test('leads: roles without access are told so', async () => {
  const p = await open('enterprise/leads.html', { user: 'u-shooter', token: 'tok-s' });
  await until(() => /does not have access/.test(p.d.body.textContent));
});
test('leads: an HTML-looking name is shown as text, never run', async () => {
  const db = makeDb(seed()); db.tables.enterprise_leads[0].contact_name = '<img src=x onerror=alert(1)>';
  const p = await open('enterprise/leads.html', { search: '?view=board', db }); await until(() => p.d.querySelector('.board'));
  assert.equal(p.d.querySelectorAll('img[src="x"]').length, 0); assert.match(p.d.querySelector('.lcard[data-id="l1"]').textContent, /<img src=x/);
});

test('leads: the to-do list says who comes first and what to do next', async () => {
  const p = await open('enterprise/leads.html'); await until(() => p.d.querySelector('[data-row]')); const S = () => [...p.$('main').querySelectorAll('section')].map(s => s.textContent), lead = id => p.db.tables.enterprise_leads.find(l => l.id === id), R = id => p.d.querySelector('[data-row="' + id + '"]');
  assert.match(S()[0], /Reply first \(1\).*Priya Nair/); assert.match(S()[1], /Follow up today \(1\).*Rahul Verma/); assert.match(S()[2], /Nothing planned \(1\).*Meera Iyer/); assert.equal(R('l4'), null, 'won leads are not a to-do');
  assert.match(R('l1').querySelector('[data-said]').href, /wa\.me\/919876543210/); assert.ok(R('l2').querySelector('[data-quote="l2"]')); assert.match(R('l1').textContent, /You are free/);
  p.click(R('l1').querySelector('[data-said]')); assert.equal(lead('l1').status, 'new', 'only you can say that it was sent'); p.click(p.$('snack').querySelector('button')); await until(() => lead('l1').status === 'contacted');
  p.click(R('l2')); await until(() => p.$('dr').classList.contains('open')); p.click(p.d.querySelector('#stp [data-set="quoted"]')); await until(() => lead('l2').status === 'quoted'); assert.equal(p.$('f-status').value, 'quoted'); assert.ok(p.d.querySelector('#stp [data-set="quoted"]').classList.contains('on')); assert.deepEqual(p.errors, []);
});

/* ======================= Form engine (the step-by-step form) ======================= */
const EF = require(path.join(ROOT, 'enterprise/assets/form-engine.js'));
const EF_JS = fs.readFileSync(path.join(ROOT, 'enterprise/assets/form-engine.js'), 'utf8'), CT_JS = fs.readFileSync(path.join(ROOT, 'enterprise/assets/client-theme.js'), 'utf8');
const theme = html => html.replace(/<script src="\/enterprise\/assets\/client-theme\.js[^"]*"><\/script>/, () => '<script>' + CT_JS + '</script>');
test('form engine: the standard form follows the older settings', () => {
  const d = EF.defaultConfig({ event_types: ['A', 'B'], ask_budget: false, ask_date: false });
  assert.deepEqual(d.steps.map(s => s.fields.map(f => f.id)), [['name', 'phone', 'email'], ['event_type', 'event_date', 'location'], ['budget', 'message']]);
  const f = id => EF.allFields(d).find(x => x.id === id);
  assert.deepEqual(f('event_type').options, ['A', 'B']); assert.equal(f('budget').visible, false); assert.equal(f('event_date').visible, false); assert.equal(f('location').visible, true); assert.equal(f('name').required, true);
  assert.equal(EF.visibleSteps(d).length, 3); assert.deepEqual(EF.legacyFromConfig(d), { event_types: ['A', 'B'], ask_date: false, ask_location: true, ask_budget: false });
});
test('form engine: any layout is made safe and complete', () => {
  const n = EF.normalize({ accent: 'neon', steps: [{ id: 'bad id!', title: ' x'.repeat(50), fields: [{ id: 'email', type: 'text', label: '  Email  ' }, { id: 'q_x', type: 'chips', label: 'Q', options: [] }, { id: 'evil', type: 'text' }, { id: 'q_x', type: 'text' }, { id: 'q_UP', type: 'text' }, { id: 'event_type', type: 'date', label: 'E', options: ['x'] }] }, { fields: [] }] });
  const all = EF.allFields(n);
  assert.equal(n.accent, 'gold', 'unknown colour falls back'); assert.equal(all[0].id, 'name', 'the name question is added'); assert.ok(all[0].required && all[0].visible);
  assert.equal(all.find(f => f.id === 'email').type, 'email', 'built-in questions keep their type'); assert.equal(all.find(f => f.id === 'email').label, 'Email');
  assert.deepEqual(all.find(f => f.id === 'q_x').options, ['Option 1']); assert.deepEqual(all.map(f => f.id).filter(x => x === 'q_x').length, 1, 'duplicates dropped');
  assert.ok(!all.some(f => f.id === 'evil' || f.id === 'q_UP'), 'unknown or invalid ids dropped'); assert.equal(all.find(f => f.id === 'event_type').type, 'chips'); assert.equal(n.steps.length, 1, 'empty steps dropped');
  assert.match(n.steps[0].id, /^s[a-z0-9]{0,8}$/); assert.ok(n.steps[0].title.length <= 60);
  const hidden = EF.normalize({ steps: [{ fields: [{ id: 'name', type: 'text', label: 'N', visible: false, required: false }, { id: 'phone', type: 'phone', label: 'P', visible: false }, { id: 'email', type: 'email', label: 'E', visible: false }] }] });
  const h = EF.allFields(hidden); assert.ok(h.find(f => f.id === 'name').visible && h.find(f => f.id === 'name').required); assert.ok(h.find(f => f.id === 'phone').visible, 'a way to reach the visitor is always kept');
  const big = { steps: Array.from({ length: 9 }, (_, i) => ({ fields: Array.from({ length: 5 }, (_, k) => ({ id: 'q_' + i + 'x' + k, type: 'text', label: 'Q' })) })) };
  const b = EF.normalize(big); assert.ok(b.steps.length <= 6 && EF.allFields(b).filter(f => f.id !== 'name' && f.id !== 'phone').length <= 25, 'at most 6 steps and 25 questions');
  assert.deepEqual(EF.normalize(null, { event_types: ['Z'] }).steps[1].fields[0].options, ['Z']); assert.equal(EF.normalize({ steps: [] }).steps.length, 3);
  assert.ok(/^q_[a-z0-9]{5,20}$/.test(EF.uid()) && EF.uid() !== EF.uid());
});
test('form engine: answers are checked before a client can continue', () => {
  const d = EF.defaultConfig(), [s1, s2, s3] = d.steps, today = '2026-11-27';
  assert.deepEqual(EF.validateStep(s1, {}, today), { phone: 'Please enter your mobile number.', name: 'Please enter your name.' }, 'name and mobile number');
  const loose = Object.assign({}, s1, { fields: s1.fields.map(f => f.id === 'phone' ? Object.assign({}, f, { required: false }) : f) }); assert.equal(EF.validateStep(loose, { name: 'A' }, today).phone, 'Add a phone number or an email so the studio can reply.', 'optional mobile: still a way to reply');
  assert.equal(EF.validateStep(s1, { name: 'A', phone: '123' }, today).phone, 'That phone number looks too short.'); assert.equal(EF.validateStep(s1, { name: 'A', phone: '1'.repeat(16) }, today).phone, 'That phone number looks too long.');
  assert.deepEqual(EF.validateStep(loose, { name: 'A', email: 'a@b.co' }, today), {}, 'an email alone is enough when the company made the mobile number optional'); assert.deepEqual(EF.validateStep(s1, { name: 'A', phone: '+91 98765 43210' }, today), {});
  assert.equal(EF.validateStep(s1, { name: 'A', email: 'nope' }, today).email, 'That email address does not look right.');
  assert.equal(EF.validateStep(s2, { event_date: '2026-11-01' }, today).event_date, 'Please choose a date from today onwards.'); assert.equal(EF.validateStep(s2, { event_date: 'soon' }, today).event_date, 'Please choose a valid date.'); assert.deepEqual(EF.validateStep(s2, { event_date: '2026-11-27', event_type: 'Wedding' }, today), {});
  assert.equal(EF.validateStep(s2, { event_type: 'Hacking' }, today).event_type, 'Please pick one of the options.'); assert.equal(EF.validateStep(s3, { budget: 'lots' }, today).budget, 'Enter the budget as a number.'); assert.deepEqual(EF.validateStep(s3, { budget: '₹1,50,000' }, today), {});
  const multi = { id: 'q_m', type: 'multi', label: 'M', required: true, visible: true, options: ['A', 'B'] };
  assert.equal(EF.validateField(multi, [], today), 'Please choose an option.'); assert.equal(EF.validateField(multi, ['A', 'C'], today), 'Please pick from the options.'); assert.equal(EF.validateField(multi, ['A', 'B'], today), '');
  assert.equal(EF.validateField({ id: 'q_t', type: 'text', label: 'T', required: true }, '  ', today), 'Please fill this in.'); assert.equal(EF.validateField({ id: 'q_t', type: 'long', label: 'T' }, 'x'.repeat(2001), today), 'That is a little too long.');
});
test('form engine: the payload keeps built-in answers apart from custom ones', () => {
  const cfg = EF.normalize({ steps: [{ fields: [{ id: 'name', type: 'text', label: 'N' }, { id: 'phone', type: 'phone', label: 'P' }, { id: 'event_date', type: 'date', label: 'D', visible: false }, { id: 'q_g', type: 'chips', label: 'Guests', options: ['a', 'b'] }, { id: 'q_s', type: 'multi', label: 'S', options: ['x', 'y'] }, { id: 'q_h', type: 'text', label: 'H', visible: false }] }] });
  const p = EF.buildPayload(cfg, { name: ' Anu ', phone: '98765', event_date: '2027-01-01', q_g: 'a', q_s: ['x', 'y'], q_h: 'secret', junk: 'x' });
  assert.equal(p.name, 'Anu'); assert.equal(p.phone, '98765'); assert.equal(p.event_date, '', 'a switched-off question is never sent'); assert.deepEqual(p.answers, { q_g: 'a', q_s: ['x', 'y'] }); assert.equal(p.website, ''); assert.ok(!('junk' in p));
});

/* ======================= The form clients fill in (public page) ======================= */
const formRow = (over) => Object.assign({ id: 'f1', workspace_id: 'w1', token: 'a1b2c3d4e5f6a1b2c3', slug: 'acme-weddings', is_active: true, title: 'Tell us about your event', intro: 'Share a few details.', event_types: ['Wedding', 'Birthday'], ask_date: true, ask_location: true, ask_budget: true, success_message: 'Thanks, we will call you!', config: null }, over || {});
const CUSTOM = { accent: 'emerald', steps: [
  { id: 's1', title: 'About you', subtitle: 'So we can reply', fields: [{ id: 'name', type: 'text', label: 'Your name', required: true, visible: true }, { id: 'phone', type: 'phone', label: 'Phone / WhatsApp', required: true, visible: true }, { id: 'email', type: 'email', label: 'Email', required: false, visible: true }] },
  { id: 's2', title: 'The day', fields: [{ id: 'event_type', type: 'chips', label: 'Event', options: ['Wedding', 'Birthday'], required: true, visible: true }, { id: 'event_date', type: 'date', label: 'Date', visible: false }, { id: 'q_guests', type: 'chips', label: 'How many guests?', required: true, visible: true, options: ['Under 50', '50-150', '150+'] },
    { id: 'q_svc', type: 'multi', label: 'Which services?', visible: true, options: ['Photo', 'Video', 'Drone'] }, { id: 'q_note', type: 'long', label: 'Special <b>request</b>', visible: true }] }] };
async function client(over, urlPath, o = {}) {
  const db = o.db || makeDb(seed()); db.tables.enterprise_inquiry_forms = [formRow(over)];
  const html = theme(fs.readFileSync(path.join(ROOT, 'enquiry/index.html'), 'utf8')).replace('<script src="/enterprise/assets/form-engine.js?v=5"></script>', () => '<script>' + EF_JS + '</script>');
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) errors.push(e.message.slice(0, 140)); });
  const dom = new JSDOM(html, { url: 'https://sakkhi.co.in' + (urlPath === undefined ? '/enquiry/acme-weddings' : urlPath), runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { w.fetch = db.fetch; w.Element.prototype.scrollIntoView = function () {}; w.HTMLElement.prototype.scrollIntoView = function () {}; } });
  opened.push(dom); const w = dom.window, d = w.document;
  const api = { w, d, db, errors, $: id => d.getElementById(id), q: s => d.querySelector(s), qa: s => [...d.querySelectorAll(s)],
    click: el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })), type: (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); },
    next: () => api.click(api.q('[data-next]')), back: () => api.click(api.q('[data-back]')), chip: (id, v) => api.click(api.q('[data-c="' + id + '"][data-v="' + v + '"]')), title: () => (api.q('.ef-h2') || {}).textContent, count: () => (api.q('.ef-count') || {}).textContent };
  return api;
}
const ready = c => until(() => !c.$('form').hidden && c.q('.ef-card'));
test('client form: found by the company link, in any capitals, or by the older code link', async () => {
  for (const url of ['/enquiry/acme-weddings', '/enquiry/ACME-Weddings', '/enquiry/acme-weddings/', '/enquiry/?c=acme-weddings', '/enquiry/?f=a1b2c3d4e5f6a1b2c3', '/enquiry/index.html?f=a1b2c3d4e5f6a1b2c3']) {
    const c = await client({}, url); await ready(c);
    assert.equal(c.q('.ef-studio').textContent, 'Acme Weddings', url); assert.equal(c.q('.ef-title').textContent, 'Tell us about your event'); assert.match(c.count(), /Step 1 of 4/); assert.equal(c.d.title, 'Enquiry · Acme Weddings');
  }
});
test('client form: unknown, paused or malformed links show a clear page', async () => {
  for (const [over, url] of [[{ is_active: false }], [{}, '/enquiry/someone-else'], [{}, '/enquiry/a'], [{}, '/enquiry/'], [{}, '/enquiry/%E0%A4%A'], [{}, '/enquiry/?c=../../x']]) { const c = await client(over, url); await until(() => !c.$('gone').hidden); assert.ok(c.$('form').hidden, 'no form for ' + url); }
});
test('client form: step by step, with checks at every step, a review, and a thank-you', async () => {
  const c = await client({}, undefined); await ready(c);
  assert.equal(c.qa('.ef-seg').length, 4); assert.equal(c.qa('.ef-seg.on').length, 1); assert.equal(c.title(), 'About you');
  c.next(); assert.match(c.q('.ef-top').textContent, /highlighted/); assert.match(c.q('.ef-err').textContent, /enter your name/); assert.equal(c.title(), 'About you', 'cannot move on');
  c.type(c.$('ef-name'), 'Anita Rao'); c.next(); assert.match(c.q('.ef-err').textContent, /enter your mobile number/);
  c.type(c.$('ef-phone'), '123'); c.next(); assert.match(c.q('.ef-err').textContent, /too short/); c.type(c.$('ef-phone'), '98765 43210'); c.type(c.$('ef-email'), 'bad'); c.next(); assert.match(c.q('.ef-err').textContent, /email address/); c.type(c.$('ef-email'), '');
  c.next(); assert.equal(c.title(), 'Your event'); assert.match(c.count(), /Step 2 of 4/); assert.equal(c.qa('.ef-seg.on').length, 2);
  c.chip('event_type', 'Birthday'); assert.equal(c.q('[data-c="event_type"][data-v="Birthday"]').getAttribute('aria-pressed'), 'true'); c.chip('event_type', 'Wedding'); assert.equal(c.qa('.ef-chip.on').length, 1, 'single choice');
  const yr = new Date().getFullYear() + 1; c.click(c.$('ef-event_date')); assert.ok(c.q('.ef-cal')); assert.ok(c.q('[data-mv="-1"]').disabled, 'no going into the past'); c.click(c.q('.mid')); c.click(c.q('[data-mv="1"]')); c.click(c.q('[data-mon="1"]')); assert.match(c.q('.mid').textContent, new RegExp('February ' + yr)); c.click(c.q('[data-day="' + yr + '-02-14"]')); assert.equal(c.q('.ef-cal'), null, 'choosing a day closes the calendar'); assert.match(c.$('ef-event_date').textContent, new RegExp('14 February ' + yr));
  c.click(c.$('ef-event_date')); assert.ok(c.q('[data-day="' + yr + '-02-14"]').classList.contains('sel')); c.click(c.q('[data-clear]')); assert.match(c.$('ef-event_date').textContent, /Tap to choose/); c.click(c.$('ef-event_date')); const past = c.qa('[data-day]').filter(x => x.dataset.day < EF.todayStr()); assert.ok(past.every(x => x.disabled)); c.click(c.q('[data-close]')); c.click(c.$('ef-event_date')); c.click(c.q('.mid')); c.click(c.q('[data-mv="1"]')); c.click(c.q('[data-mon="1"]')); c.click(c.q('[data-day="' + yr + '-02-14"]')); c.type(c.$('ef-location'), 'Kochi');
  c.back(); assert.equal(c.$('ef-name').value, 'Anita Rao', 'going back keeps what was typed'); c.next(); assert.equal(c.$('ef-location').value, 'Kochi'); c.next();
  assert.equal(c.title(), 'Final details'); c.click(c.q('[data-own="budget"]')); c.type(c.$('ef-budget'), '250000'); c.click(c.q('[data-own="budget"]')); assert.equal(c.$('ef-budget'), null); c.chip('budget', '₹1 to 2 lakh'); assert.equal(c.q('[data-c="budget"].on').dataset.v, '₹1 to 2 lakh'); c.type(c.$('ef-message'), 'Two days, outdoors'); c.next();
  assert.equal(c.title(), 'Everything look right?'); assert.match(c.count(), /Review and send/); const rev = c.q('.ef-rev').textContent;
  for (const s of ['Anita Rao', '98765 43210', 'Wedding', '14 February ' + yr, 'Kochi', '₹1 to 2 lakh', 'Two days, outdoors']) assert.ok(rev.includes(s), 'review shows ' + s);
  c.click(c.q('[data-go="1"]')); assert.equal(c.title(), 'Your event', 'Edit jumps to that step'); c.next(); c.next(); assert.equal(c.title(), 'Everything look right?');
  c.next(); await until(() => c.q('.ef-done'));
  const lead = c.db.tables.enterprise_leads.find(l => l.contact_name === 'Anita Rao');
  assert.equal(lead.event_type, 'Wedding'); assert.equal(lead.budget, 100000); assert.equal(lead.location, 'Kochi'); assert.equal(lead.event_date, yr + '-02-14'); assert.equal(lead.source, 'Enquiry form');
  assert.equal(c.q('.ef-intro').textContent, 'Thanks, we will call you!'); assert.match(c.q('.ef-wa').href, /^https:\/\/wa\.me\/919876543210\?text=/); assert.deepEqual(c.errors, []);
  c.click(c.q('[data-again]')); await until(() => c.$('ef-name') && c.$('ef-name').value === ''); assert.equal(c.title(), 'About you');
});
test('client form: a company\'s own questions, colour and rules', async () => {
  const c = await client({ config: CUSTOM, slug: 'acme-weddings' }); await ready(c);
  assert.equal(c.$('form').style.getPropertyValue('--ef-a'), '#34d399', 'the company colour is used'); assert.match(c.count(), /Step 1 of 3/); assert.equal(c.qa('.ef-field').length, 3);
  c.type(c.$('ef-name'), 'Anu'); c.type(c.$('ef-email'), 'anu@x.com'); c.next(); assert.match(c.q('.ef-err').textContent, /enter your mobile number/, 'the company made the phone number required');
  c.type(c.$('ef-phone'), '98765 43210'); c.next(); assert.equal(c.title(), 'The day'); assert.equal(c.q('#ef-event_date'), null, 'a switched-off question is not shown');
  assert.ok(c.d.body.innerHTML.includes('Special &lt;b&gt;request&lt;/b&gt;') && !c.d.body.innerHTML.includes('Special <b>request'), 'question text is escaped');
  c.next(); assert.equal(c.qa('.ef-err').length, 2, 'both required questions flagged'); c.chip('event_type', 'Wedding'); c.chip('q_guests', '50-150');
  c.chip('q_svc', 'Photo'); c.chip('q_svc', 'Drone'); c.chip('q_svc', 'Photo'); assert.deepEqual(c.qa('[data-c="q_svc"].on').map(x => x.dataset.v), ['Drone'], 'multiple choice toggles'); c.chip('q_svc', 'Video');
  c.type(c.$('ef-q_note'), 'Outdoor please'); c.next(); const rev = c.q('.ef-rev').textContent; assert.ok(rev.includes('50-150') && rev.includes('Drone, Video') && rev.includes('Outdoor please'));
  c.next(); await until(() => c.q('.ef-done'));
  const lead = c.db.tables.enterprise_leads.find(l => l.contact_name === 'Anu'); assert.deepEqual(lead.answers, { 'How many guests?': '50-150', 'Which services?': 'Drone, Video', 'Special <b>request</b>': 'Outdoor please' });
});
test('client form: bots get nothing, server messages are shown, and a half-filled form is remembered', async () => {
  const c = await client({}, undefined); await ready(c);
  c.type(c.$('ef-name'), 'Bot'); c.type(c.$('ef-email'), 'bot@spam.com'); c.type(c.$('ef-phone'), '9876543210'); c.next(); c.next(); c.next(); c.type(c.q('[data-hp]'), 'http://spam'); c.next(); await until(() => c.q('.ef-done'));
  assert.equal(c.db.tables.enterprise_leads.filter(l => l.contact_name === 'Bot').length, 0, 'the hidden field catches bots');
  const p = await client({}, undefined); await ready(p); p.type(p.$('ef-name'), 'Late Visitor'); p.type(p.$('ef-email'), 'late@x.com'); p.type(p.$('ef-phone'), '9876543210'); p.next(); p.next(); p.next(); p.db.tables.enterprise_inquiry_forms[0].is_active = false; p.next();
  await until(() => /not accepting enquiries/.test(p.q('.ef-top').textContent)); assert.ok(!p.q('[data-next]').disabled, 'can try again'); assert.equal(p.title(), 'Everything look right?', 'stays on the review');
  const dom = new JSDOM('<div id="a"></div><div id="b"></div>', { url: 'https://sakkhi.co.in/enquiry/x', runScripts: 'outside-only' }); dom.window.eval(EF_JS); const W = dom.window, opts = { config: null, studio: { name: 'S' }, storageKey: 'acme' };
  W.EF.mount(W.document.getElementById('a'), opts); const inp = W.document.querySelector('#a #ef-name'); inp.value = 'Remember Me'; inp.dispatchEvent(new W.Event('input', { bubbles: true }));
  W.EF.mount(W.document.getElementById('b'), opts); assert.equal(W.document.querySelector('#b #ef-name').value, 'Remember Me', 'a refresh does not lose answers');
  const pv = { config: null, studio: { name: 'S' }, storageKey: 'acme', preview: true }; W.EF.mount(W.document.getElementById('a'), pv); assert.equal(W.document.querySelector('#a #ef-name').value, '', 'previews never use or save drafts');
});
test('client form: company text is always escaped', async () => {
  const c = await client({ title: '<img src=x onerror=alert(1)>', intro: '<script>x</script>', event_types: ['<svg onload=alert(1)>'] }); await ready(c);
  assert.equal(c.d.querySelectorAll('img[src="x"], svg, script[src=""]').length, 0); assert.ok(c.q('.ef-title').textContent.includes('<img src=x'));
});

/* ======================= Company links on GitHub Pages (404.html) and Cloudflare ======================= */
async function route(pathname) {
  const calls = []; const html404 = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
  const dom = new JSDOM(html404, { url: 'https://sakkhi.co.in' + pathname, runScripts: 'dangerously', virtualConsole: new VirtualConsole(), beforeParse(w) {
    w.fetch = async u => { calls.push(String(u)); return { ok: true, text: async () => '<html><body>ENQUIRY PAGE</body></html>' }; };
    w.document.open = function () { calls.push('open'); return this; }; w.document.write = h => calls.push('write:' + h.slice(0, 40)); w.document.close = () => calls.push('close'); } });
  opened.push(dom); await wait(50); return calls;
}
test('404 page: a company link shows the enquiry form without changing the address', async () => {
  assert.deepEqual(await route('/enquiry/jashwan-jp'), ['/enquiry/', 'open', 'write:<html><body>ENQUIRY PAGE</body></html>', 'close']);
  assert.equal((await route('/enquiry/Jashwan-JP/'))[0], '/enquiry/'); assert.equal((await route('/enquiry/a1b'))[0], '/enquiry/'); assert.deepEqual(await route('/enquiry/a1'), [], 'two characters is too short for a link name');
});
test('404 page: a packages link shows the packages page', async () => { assert.equal((await route('/packages/jashwan-jp'))[0], '/packages/'); for (const p of ['/packages/', '/packages/a', '/packages/a/b']) assert.deepEqual(await route(p), [], p); });
test('404 page: every other missing page is left alone', async () => {
  for (const p of ['/nothing-here', '/enquiry/', '/enquiry', '/enquiry/a', '/enquiry/-bad-', '/enquiry/two/parts', '/enquiry/' + 'a'.repeat(41), '/booking/x']) assert.deepEqual(await route(p), [], p);
});
async function loadWorker() {
  const src = fs.readFileSync(path.join(ROOT, 'cloudflare/company-link-preview-worker.js'), 'utf8'); const file = path.join(require('os').tmpdir(), 'worker-' + process.pid + '.mjs'); fs.writeFileSync(file, src);
  return (await import('file://' + file)).default;
}
test('cloudflare: the company link gets a proper page and link preview', async () => {
  const worker = await loadWorker(); const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => { const u = String(input.url || input); seen.push(u);
    if (u.includes('/rest/v1/rpc/enterprise_get_public_form')) { const k = JSON.parse(init.body).p_token; return new Response(k === 'jashwan-jp' ? JSON.stringify({ studio: 'Jashwan <JP> Studio', title: 'Hi', logo: 'https://cdn.example/logo.png' }) : k === 'insecure' ? JSON.stringify({ studio: 'Plain Co', logo: 'http://x/l.png' }) : k === 'boom' ? 'x' : 'null', { status: k === 'boom' ? 500 : 200 }); }
    return new Response('<html><head><title>Send an enquiry</title><meta name="description" content="old"><meta property="og:title" content="old"></head><body>FORM</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }); };
  try {
    const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'key' };
    const r = await worker.fetch(new Request('https://sakkhi.co.in/enquiry/jashwan-jp'), env), html = await r.text();
    assert.equal(r.status, 200); assert.ok(seen.includes('https://sakkhi.co.in/enquiry/'), 'serves the static form page'); assert.ok(html.includes('<title>Enquire with Jashwan &lt;JP&gt; Studio</title>') && html.includes('og:image" content="https://cdn.example/logo.png'));
    assert.ok(!html.includes('content="old"') && !html.includes('Jashwan <JP>'), 'old tags replaced; company name escaped'); assert.equal(r.headers.get('x-robots-tag'), 'noindex'); assert.ok(html.includes('FORM'));
    const ins = await (await worker.fetch(new Request('https://sakkhi.co.in/enquiry/insecure'), env)).text(); assert.ok(ins.includes('Enquire with Plain Co') && !ins.includes('og:image'), 'an insecure logo link is never used');
    for (const slug of ['unknown', 'boom']) { const x = await worker.fetch(new Request('https://sakkhi.co.in/enquiry/' + slug), env); assert.equal(x.status, 200, slug); assert.ok((await x.text()).includes('<title>Send an enquiry</title>'), 'plain page when the company is not found or the lookup fails'); }
    const was = globalThis.fetch; globalThis.fetch = async (i, o) => String(i.url || i).includes('rpc/enterprise_get_packages') ? new Response(JSON.stringify({ studio: { name: 'Jashwan', logo: 'https://cdn.example/l.png' } })) : was(i, o);
    const pk = await (await worker.fetch(new Request('https://sakkhi.co.in/packages/jashwan-jp'), env)).text(); assert.ok(seen.includes('https://sakkhi.co.in/packages/') && pk.includes('<title>Packages by Jashwan</title>') && pk.includes('https://cdn.example/l.png')); globalThis.fetch = was;
    seen.length = 0; const odd = await worker.fetch(new Request('https://sakkhi.co.in/enquiry/a'), env); assert.ok(!seen.some(u => u.includes('rpc')), 'invalid link names never reach the database'); assert.ok(odd);
    const post = await worker.fetch(new Request('https://sakkhi.co.in/enquiry/jashwan-jp', { method: 'POST', body: '{}' }), env); assert.ok(post, 'other methods pass straight through');
  } finally { globalThis.fetch = original; }
});

/* ======================= Form Studio (the editor) ======================= */
const FS_JS = fs.readFileSync(path.join(ROOT, 'enterprise/assets/form-engine.js'), 'utf8');
async function studio(o = {}) {
  const db = o.db || makeDb(seed()); db.tokenOk.add(o.token || 'good'); db.userOf = Object.assign(db.userOf || {}, { [o.token || 'good']: o.user || 'u-owner' });
  let html = theme(fs.readFileSync(path.join(ROOT, 'enterprise/forms.html'), 'utf8')).replace(/<script src="\/enterprise\/assets\/ent\.js[^"]*"><\/script>/, () => '<script>' + ENT_JS + '</script>').replace('<script src="/enterprise/assets/form-engine.js?v=5"></script>', () => '<script>' + FS_JS + '</script>');
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) errors.push(e.message.slice(0, 160)); });
  const dom = new JSDOM(html, { url: 'https://sakkhi.co.in/enterprise/forms.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.tailwind = {}; w.fetch = db.fetch; w.localStorage.setItem('currentUser', JSON.stringify({ id: o.user || 'u-owner', name: 'Olivia Owner', email: 'o@acme.com', token: o.token || 'good', refreshToken: 'r1' }));
    Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async v => { w.__copied = v; } } }); if (o.extra) o.extra(w); } });
  opened.push(dom); const w = dom.window, d = w.document;
  const api = { w, d, db, errors, $: id => d.getElementById(id), q: s => d.querySelector(s), qa: s => [...d.querySelectorAll(s)], click: el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })),
    type: (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); }, check: (el, on) => { el.checked = on; el.dispatchEvent(new w.Event('change', { bubbles: true })); },
    toasts: () => [...d.querySelectorAll('.e-toast')].map(x => x.textContent), row: (si, id) => d.querySelector('[data-si="' + si + '"] [data-fi]:has([data-ff="label"][value="' + id + '"])'),
    step: si => d.querySelector('[data-si="' + si + '"]'), rows: si => [...d.querySelectorAll('[data-si="' + si + '"] [data-fi]')], labels: si => [...d.querySelectorAll('[data-si="' + si + '"] [data-ff="label"]')].map(x => x.value),
    preview: () => d.querySelector('#pv .ef-title') ? d.querySelector('#pv .ef-title').textContent : '', form: () => db.tables.enterprise_inquiry_forms[0] };
  return api;
}
const sReady = s => until(() => s.$('slug') && s.q('#pv .ef-card'));
test('studio: first visit makes the form and a link from the company name, with a live preview', async () => {
  const s = await studio(); await sReady(s);
  assert.equal(s.db.tables.enterprise_inquiry_forms.length, 1); assert.equal(s.$('slug').value, 'acme-weddings'); assert.match(s.q('.slugbox span').textContent, /sakkhi\.co\.in\/enquiry\/$/); assert.equal(s.$('slugmsg').textContent, 'This is your live link');
  assert.equal(s.q('#pv .ef-studio').textContent, 'Acme Weddings'); assert.deepEqual(s.qa('#pvchips .e-chip').map(x => x.textContent), ['Step 1', 'Step 2', 'Step 3', 'Review']); assert.ok(s.$('save').disabled, 'nothing to save yet'); assert.equal(s.qa('[data-si]').length, 3);
  assert.match(s.$('card-link').textContent, /0\s*enquiries from this form/); assert.deepEqual(s.errors, []);
});
test('studio: the link can be edited, with a live check that it is free', async () => {
  const s = await studio(); await sReady(s);
  s.db.tables.enterprise_inquiry_forms.push({ id: 'other', workspace_id: 'w-other', token: 'ffffffffffffffffff', slug: 'taken-name', is_active: true, title: 't', intro: '', event_types: ['x'], ask_date: true, ask_location: true, ask_budget: true, success_message: 'x', config: null });
  const say = async (v, re) => { s.type(s.$('slug'), v); await until(() => re.test(s.$('slugmsg').textContent), 2500); };
  await say('My New Link!', /Available/); assert.equal(s.$('slug').value, 'my-new-link', 'spaces become hyphens; symbols are removed'); assert.ok(!s.$('save').disabled); assert.match(s.$('card-link').textContent, /old name stops working/); assert.match(s.$('open').href, /\/enquiry\/my-new-link$/);
  await say('taken-name', /taken by another company/); assert.ok(s.$('save').disabled, 'cannot save a taken name'); await say('admin', /reserved/); assert.ok(s.$('save').disabled);
  s.type(s.$('slug'), 'a'); assert.match(s.$('slugmsg').textContent, /3 to 40 letters/); assert.ok(s.$('save').disabled); s.type(s.$('slug'), 'Bad--Name'); assert.equal(s.$('slug').value, 'bad-name', 'double hyphens collapse');
  await say('acme-weddings', /live link/); assert.ok(s.$('save').disabled, 'back to the original: nothing to save'); assert.doesNotMatch(s.$('card-link').textContent, /old name stops working/);
});
test('studio: heading, colour and messages update the preview; changes can be discarded', async () => {
  const s = await studio(); await sReady(s);
  s.type(s.$('f-title'), 'Book your date'); s.type(s.$('f-intro'), 'We reply within a day.'); await until(() => s.preview() === 'Book your date'); assert.match(s.q('#pv .ef-intro').textContent, /within a day/); assert.ok(!s.$('save').disabled); assert.ok(!s.$('dirty').classList.contains('hidden'));
  assert.equal(s.q('[data-accent]'), null, 'the colour is set once, in Company Settings'); assert.ok(s.$('look'));
  s.click(s.$('discard')); await until(() => s.q('.e-modal.open [data-r="1"]')); s.click(s.q('.e-modal.open [data-r="1"]')); await until(() => s.$('f-title') && s.$('f-title').value === 'Tell us about your event'); assert.ok(s.$('save').disabled); assert.equal(s.$('pv').style.getPropertyValue('--ef-a'), '#c9a96e');
  s.type(s.$('f-title'), 'x'); const ev = new s.w.Event('beforeunload', { cancelable: true }); s.w.dispatchEvent(ev); assert.ok(ev.defaultPrevented, 'leaving with unsaved changes asks first');
});
test('studio: questions can be hidden, required, renamed, reordered and moved', async () => {
  const s = await studio(); await sReady(s);
  const rowOf = label => s.qa('[data-fi]').find(r => r.querySelector('[data-ff="label"]').value === label);
  assert.deepEqual(s.labels(0), ['Your name', 'Mobile number', 'Email']); assert.equal(rowOf('Your name').querySelector('[data-ff="visible"]'), null, 'the name question cannot be hidden'); assert.match(rowOf('Your name').textContent, /Always shown and required/);
  s.check(rowOf('Mobile number').querySelector('[data-ff="required"]'), true); assert.equal(s.form().config, null, 'nothing is saved until you publish'); assert.ok(rowOf('Mobile number').querySelector('[data-ff="required"]').checked);
  s.check(rowOf('Mobile number').querySelector('[data-ff="visible"]'), false); assert.ok(rowOf('Mobile number').classList.contains('off'), 'hidden questions look dimmed'); assert.ok(rowOf('Mobile number').querySelector('[data-ff="required"]').disabled && !rowOf('Mobile number').querySelector('[data-ff="required"]').checked, 'a hidden question is never required');
  s.check(rowOf('Email').querySelector('[data-ff="visible"]'), false); assert.ok(s.toasts().some(t => /Keep a phone number or an email/.test(t)), 'one way to reach clients must stay'); assert.ok(rowOf('Email').querySelector('[data-ff="visible"]').checked, 'the last contact question stays visible');
  s.check(rowOf('Mobile number').querySelector('[data-ff="visible"]'), true); s.type(rowOf('Mobile number').querySelector('[data-ff="label"]'), 'WhatsApp number');
  s.click(rowOf('Email').querySelector('[data-act="f-up"]')); assert.deepEqual(s.labels(0), ['Your name', 'Email', 'WhatsApp number'], 'moved up'); s.click(rowOf('Email').querySelector('[data-act="f-down"]')); assert.deepEqual(s.labels(0), ['Your name', 'WhatsApp number', 'Email'], 'moved down');
  s.type(rowOf('Location').querySelector('[data-ff="moveto"]'), '2'); assert.ok(s.labels(2).includes('Location') && !s.labels(1).includes('Location'), 'moved to step 3');
  assert.ok(s.q('[data-si="0"] [data-act="step-del"]').disabled, 'a step holding built-in questions cannot be deleted'); assert.ok(s.q('[data-si="0"] [data-act="step-up"]').disabled && s.q('[data-si="2"] [data-act="step-down"]').disabled);
  s.click(s.q('[data-si="1"] [data-act="step-down"]')); assert.equal(s.q('[data-si="2"] [data-sf="title"]').value, 'Your event', 'steps can be reordered');
  await until(() => s.preview() !== '' && /WhatsApp number/.test(s.$('pv').textContent), 2000);
});
test('studio: add and edit your own questions and steps', async () => {
  const s = await studio(); await sReady(s); const last = si => s.rows(si)[s.rows(si).length - 1];
  s.type(s.q('[data-add="1"]'), 'chips'); await until(() => s.labels(1).includes('New question')); assert.equal(last(1).querySelector('[data-ff="options"]').value, 'Option 1\nOption 2');
  const req = last(1).querySelector('[data-ff="required"]'); s.type(last(1).querySelector('[data-ff="label"]'), 'How many guests?'); s.type(last(1).querySelector('[data-ff="options"]'), 'Under 50\n\n  50 to 150  \nOver 150');
  assert.ok(req.isConnected, 'finishing the options box does not redraw the list, so the next click (Required) still lands'); s.check(req, true); assert.ok(last(1).querySelector('[data-ff="required"]').checked); assert.equal(last(1).querySelector('[data-ff="options"]').value, 'Under 50\n50 to 150\nOver 150', 'options are tidied once saved into the layout');
  await wait(320); s.click(s.q('#pvchips [data-pv="1"]'));
  await until(() => s.qa('#pv [data-c]').some(b => b.dataset.v === '50 to 150')); assert.deepEqual(s.qa('#pv [data-c]').filter(b => b.dataset.c !== 'event_type').map(b => b.dataset.v), ['Under 50', '50 to 150', 'Over 150']); assert.match(s.$('pv').textContent, /How many guests\?\s*\*/, 'required is shown with a star');
  for (const type of ['long', 'multi', 'date', 'select', 'text']) s.type(s.q('[data-add="0"]'), type); assert.equal(s.rows(0).length, 8);
  s.click(last(0).querySelector('[data-act="f-del"]')); assert.equal(s.rows(0).length, 7, 'delete a custom question'); assert.equal(s.rows(0)[0].querySelector('[data-act="f-del"]'), null, 'built-in questions cannot be deleted');
  s.click(s.$('addstep')); assert.equal(s.qa('[data-si]').length, 4); assert.equal(s.rows(3).length, 1); s.type(s.q('[data-si="3"] [data-sf="title"]'), 'Extras'); s.click(s.q('[data-si="3"] [data-act="step-del"]')); await until(() => s.q('.e-modal.open [data-r="1"]')); s.click(s.q('.e-modal.open [data-r="1"]')); await until(() => s.qa('[data-si]').length === 3);
  for (let i = 0; i < 3; i++) s.click(s.$('addstep')); assert.ok(s.$('addstep').disabled, 'at most 6 steps'); assert.equal(s.qa('[data-si]').length, 6);
});
test('studio: publishing saves the link, layout and messages together', async () => {
  const s = await studio(); await sReady(s);
  s.type(s.$('slug'), 'jashwan-jp'); await until(() => /Available/.test(s.$('slugmsg').textContent), 2500); s.type(s.$('f-title'), 'Book Jashwan'); s.type(s.$('f-ok'), 'We will call you soon!');
  s.type(s.q('[data-add="1"]'), 'multi'); const r = s.rows(1)[s.rows(1).length - 1]; s.type(r.querySelector('[data-ff="label"]'), 'Services'); s.type(r.querySelector('[data-ff="options"]'), 'Photo\nVideo'); s.check(s.qa('[data-fi]').find(x => x.querySelector('[data-ff="label"]').value === 'Your budget').querySelector('[data-ff="visible"]'), false);
  assert.ok(!s.$('save').disabled); s.click(s.$('save')); await until(() => s.form().slug === 'jashwan-jp' && s.form().config); await until(() => s.toasts().some(t => /Form published/.test(t)));
  const f = s.form(); assert.equal(f.title, 'Book Jashwan'); assert.equal(f.success_message, 'We will call you soon!'); assert.equal(f.is_active, true);
  const fields = f.config.steps.flatMap(x => x.fields); assert.ok(fields.some(x => x.label === 'Services' && x.type === 'multi' && x.options.join() === 'Photo,Video' && /^q_[a-z0-9]+$/.test(x.id))); assert.equal(fields.find(x => x.id === 'budget').visible, false);
  assert.equal(f.ask_budget, false, 'the older settings stay in step'); assert.equal(f.ask_date, true); assert.deepEqual(f.event_types, ['Wedding', 'Birthday']);
  assert.ok(s.$('save').disabled && s.$('dirty').classList.contains('hidden'), 'saved: nothing pending'); assert.equal(s.$('slug').value, 'jashwan-jp'); assert.match(s.$('open').href, /\/enquiry\/jashwan-jp$/); assert.equal(s.$('slugmsg').textContent, 'This is your live link');
  const pub = s.db.fetch; const res = await pub('https://x.supabase.co/rest/v1/rpc/enterprise_get_public_form', { method: 'POST', headers: { Authorization: 'Bearer eyJxx' }, body: JSON.stringify({ p_token: 'Jashwan-JP' }) }); assert.equal((await res.json()).title, 'Book Jashwan', 'clients now find it at the new link');
});
test('studio: a link taken at the last moment is caught; pausing and resetting work', async () => {
  const s = await studio(); await sReady(s);
  s.type(s.$('slug'), 'fast-link'); await until(() => /Available/.test(s.$('slugmsg').textContent), 2500);
  s.db.tables.enterprise_inquiry_forms.push({ id: 'o2', workspace_id: 'w-other', token: 'eeeeeeeeeeeeeeeeee', slug: 'fast-link', is_active: true, title: 't', intro: '', event_types: ['x'], ask_date: true, ask_location: true, ask_budget: true, success_message: 'x', config: null });
  s.click(s.$('save')); await until(() => s.toasts().some(t => /already taken/.test(t))); assert.equal(s.form().slug, 'acme-weddings', 'nothing was changed'); assert.ok(!s.$('dirty').classList.contains('hidden'));
  s.type(s.$('slug'), 'acme-weddings'); await until(() => /live link/.test(s.$('slugmsg').textContent)); s.check(s.$('f-active'), false); assert.match(s.$('card-link').textContent, /Paused/); s.click(s.$('save')); await until(() => s.form().is_active === false);
  const res = await s.db.fetch('https://x/rest/v1/rpc/enterprise_get_public_form', { method: 'POST', headers: { Authorization: 'Bearer eyJxx' }, body: JSON.stringify({ p_token: 'acme-weddings' }) }); assert.equal(await res.json(), null, 'a paused form is not shown to clients');
  s.type(s.q('[data-add="0"]'), 'text'); s.click(s.$('reset')); await until(() => s.q('.e-modal.open [data-r="1"]')); s.click(s.q('.e-modal.open [data-r="1"]')); await until(() => s.rows(0).length === 3); assert.equal(s.$('slug').value, 'acme-weddings', 'reset keeps the link');
});
test('studio: copy, share and embed use the company link; the older code link can be reset', async () => {
  const s = await studio(); await sReady(s);
  s.click(s.$('copy')); await until(() => s.w.__copied === 'https://sakkhi.co.in/enquiry/acme-weddings'); assert.match(decodeURIComponent(s.$('share').href), /Planning an event with Acme Weddings\? Tell us about it here: https:\/\/sakkhi\.co\.in\/enquiry\/acme-weddings$/);
  s.click(s.$('embed')); await until(() => /<iframe src="https:\/\/sakkhi\.co\.in\/enquiry\/acme-weddings"/.test(s.w.__copied)); s.click(s.$('copytok')); await until(() => /\/enquiry\/a1b2c3d4e5f6a1b2c3$/.test(s.w.__copied));
  s.click(s.$('resettok')); await until(() => s.q('.e-modal.open [data-r="1"]')); s.click(s.q('.e-modal.open [data-r="1"]')); await until(() => /^[a-f0-9]{18}$/.test(s.form().token) && s.form().token !== 'a1b2c3d4e5f6a1b2c3'); assert.equal(s.form().slug, 'acme-weddings', 'the named link is untouched');
});
test('studio: only managers can open it, and company text is shown safely', async () => {
  const f = await studio({ user: 'u-fin', token: 'tok-f' }); await until(() => /Only owners, admins and managers/.test(f.d.body.textContent)); assert.equal(f.db.tables.enterprise_inquiry_forms.length, 0, 'no form is created for them');
  const sh = await studio({ user: 'u-shooter', token: 'tok-s' }); await until(() => /Only owners, admins and managers/.test(sh.d.body.textContent));
  const db = makeDb(seed()); db.tables.enterprise_inquiry_forms.push(formRow({ title: '<img src=x onerror=alert(1)>', config: CUSTOM, workspace_id: 'w1' }));
  const x = await studio({ db }); await sReady(x); assert.equal(x.d.querySelectorAll('img[src="x"]').length, 0); assert.ok(x.q('#f-title').value.includes('<img')); assert.ok(x.labels(1).some(l => l.includes('<b>request</b>')), 'text with markup is kept as text'); assert.equal(x.$('pv').style.getPropertyValue('--ef-a'), '#34d399');
});

/* ======================= Leads: answers to custom questions ======================= */
test('leads: answers to the form\'s own questions are shown, exported and escaped', async () => {
  const db = makeDb(seed()); db.tables.enterprise_leads[0].answers = { 'How many guests?': '50-150', '<b>Services</b>': 'Photo, Video' };
  const p = await open('enterprise/leads.html', { db, search: '?id=l1' }); await until(() => p.$('dr').classList.contains('open'));
  const body = p.$('dr-body').textContent; assert.match(body, /Form answers/); assert.ok(body.includes('How many guests?') && body.includes('50-150') && body.includes('Photo, Video')); assert.equal(p.$('dr-body').querySelectorAll('b').length, 0, 'answer text is not run as markup');
  const q = await open('enterprise/leads.html', { search: '?view=board', db }); await until(() => q.d.querySelector('.board')); q.click(q.$('export')); await until(() => q.blobs.length);
  const csv = await new Promise(r => { const fr = new q.w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(q.blobs[0]); }); assert.match(csv, /Form answers/); assert.match(csv, /How many guests\?: 50-150; <b>Services<\/b>: Photo, Video/);
  const none = await open('enterprise/leads.html', { search: '?id=l2' }); await until(() => none.$('dr').classList.contains('open')); assert.doesNotMatch(none.$('dr-body').textContent, /Form answers/, 'no empty section');
});

/* ======================= Stage 2: invoice engine ======================= */
const INV = require(path.join(ROOT, 'enterprise/assets/invoice.js'));
test('invoice engine: totals match the database to the paisa', () => {
  assert.deepEqual(INV.calc([{ qty: 1, rate: 100000 }, { qty: 2, rate: 7500.5 }], 5000, 18), { subtotal: 115001, discount: 5000, taxable: 110001, tax: 19800.18, total: 129801.18 });
  assert.equal(INV.calc([{ qty: 3, rate: 0.1 }], 0, 0).total, 0.3, 'no floating point drift');
  assert.equal(INV.calc([{ qty: 1, rate: 100 }], 999, 0).total, 0, 'a discount can never push the total below zero');
  assert.equal(INV.calc([{ qty: -2, rate: 100 }, { qty: 'abc', rate: 5 }], 0, 0).total, 0, 'bad rows count as nothing');
});
test('invoice engine: amount in words uses the Indian system', () => {
  assert.equal(INV.words(150000), 'One Lakh Fifty Thousand Rupees Only');
  assert.equal(INV.words(129801.18), 'One Lakh Twenty Nine Thousand Eight Hundred One Rupees and Eighteen Paise Only');
  assert.equal(INV.words(10000000), 'One Crore Rupees Only'); assert.equal(INV.words(0), 'Zero Rupees Only'); assert.equal(INV.words(0.5), 'Fifty Paise Only');
  assert.equal(INV.words(1234567), 'Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven Rupees Only');
});
test('invoice engine: overdue is worked out from the due date, never stored', () => {
  assert.equal(INV.effectiveStatus({ status: 'issued', due_date: '2020-01-01' }, '2026-11-09'), 'overdue');
  assert.equal(INV.effectiveStatus({ status: 'part_paid', due_date: '2020-01-01' }, '2026-11-09'), 'overdue');
  assert.equal(INV.effectiveStatus({ status: 'paid', due_date: '2020-01-01' }, '2026-11-09'), 'paid');
  assert.equal(INV.effectiveStatus({ status: 'issued', due_date: '2026-11-09' }, '2026-11-09'), 'issued', 'due today is not yet overdue');
  assert.equal(INV.effectiveStatus({ status: 'void', due_date: '2020-01-01' }, '2026-11-09'), 'void');
});
test('invoice engine: the printed invoice shows everything and escapes everything', () => {
  const html = INV.render({ invoice: { invoice_number: 'INV-9', status: 'issued', issued_at: '2026-10-01T00:00:00Z', due_date: '2026-10-10', items: [{ description: '<script>x</script> Album', qty: 2, rate: 7500 }], subtotal: 15000, discount: 500, tax_rate: 18, tax: 2610, total: 17110, amount_paid: 5000, terms: 'Net 10', notes: 'Thanks <b>' },
    studio: { name: 'Acme <Studio>', phone: '999', email: 'a@b.co', gstin: '29ABCDE1234F1Z5', logo: 'http://insecure/logo.png', bank: { account_name: 'Acme', account_number: '123', ifsc: 'HDFC0001', upi: 'acme@upi' }, currency: 'INR' },
    client: { name: 'Priya', address: 'Kochi' }, payments: [{ amount: 5000, paid_at: '2026-10-05T00:00:00Z', method: 'UPI' }] }, { today: '2026-11-01' });
  for (const s of ['INV-9', 'OVERDUE', '₹17,110.00', '₹12,110.00', 'GST (18%)', 'Seventeen Thousand One Hundred Ten Rupees Only', 'acme@upi', 'HDFC0001', 'GSTIN: 29ABCDE1234F1Z5', 'Payments received', 'Net 10']) assert.ok(html.includes(s), 'shows ' + s);
  assert.ok(!html.includes('<script>x') && !html.includes('Thanks <b>') && !html.includes('Acme <Studio>') && !html.includes('http://insecure'), 'injected markup is not output raw, and an insecure logo link is dropped');
  assert.ok(html.includes('&lt;script&gt;'));
});

/* ======================= Stage 2: invoices page ======================= */
const keep = w => { w.__opened = []; w.open = u => { w.__opened.push(u); return null; }; w.ENT_SHELL = { go: p => { w.__went = p; }, refresh() {} }; };
const invPage = (o = {}) => open('enterprise/invoices.html', Object.assign({ extra: keep }, o));
const row = (p, id) => p.d.querySelector('[data-id="' + id + '"]');
const fill = (p, id, v) => p.type(p.$(id), v);

test('invoices: figures, statuses and filters', async () => {
  const p = await invPage(); await until(() => row(p, 'i1'));
  const k = p.$('kpis').textContent.replace(/\s+/g, ' ');
  assert.match(k, /Outstanding₹45,000/); assert.match(k, /2 unpaid invoices/); assert.match(k, /Overdue₹30,000/); assert.match(k, /1 past due/); assert.match(k, /Collected this month₹35,000/); assert.match(k, /Drafts1/); assert.match(k, /₹15,000 not yet sent/);
  assert.equal(p.d.querySelectorAll('[data-id]').length, 4);
  assert.match(row(p, 'i1').textContent, /overdue/); assert.match(row(p, 'i2').textContent, /paid/); assert.match(row(p, 'i3').textContent, /part paid/);
  p.click(p.d.querySelector('#chips [data-st="overdue"]')); await until(() => p.d.querySelectorAll('[data-id]').length === 1); assert.ok(row(p, 'i1'));
  p.click(p.d.querySelector('#chips [data-st=""]')); p.type(p.$('cf'), 'c2'); await until(() => p.d.querySelectorAll('[data-id]').length === 2);
  p.type(p.$('cf'), ''); p.type(p.$('q'), 'inv-003'); await until(() => p.d.querySelectorAll('[data-id]').length === 1); assert.ok(row(p, 'i3'));
  p.type(p.$('q'), 'priya'); await until(() => p.d.querySelectorAll('[data-id]').length === 2);
  assert.deepEqual(p.errors, []);
});
test('invoices: opening an invoice shows the printable invoice, payments and the right actions', async () => {
  const p = await invPage(); await until(() => row(p, 'i1')); p.click(row(p, 'i1'));
  await until(() => p.$('dr').classList.contains('open') && p.d.querySelector('.ivc') && /Payments/.test(p.$('dr-body').textContent));
  const body = p.$('dr-body').textContent;
  assert.match(body, /INV-001/); assert.match(body, /Overdue/); assert.match(body, /Priya Nair Studio/); assert.match(body, /Wedding shoot/); assert.match(body, /₹30,000\.00/); assert.match(body, /acme@upi/);
  for (const id of ['a-pay', 'a-edit', 'a-wa', 'a-mail', 'a-copy', 'a-remind', 'a-print', 'a-dup']) assert.ok(p.$(id), id);
  assert.equal(p.$('a-void'), null, 'cannot void an invoice that already has a payment'); assert.equal(p.$('a-issue'), null, 'already issued');
  const d = await invPage({ search: '?id=i4' }); await until(() => d.$('a-issue'));
  assert.ok(d.$('a-del') && d.$('a-edit') && !d.$('a-pay') && !d.$('a-wa'), 'a draft can be issued, edited or deleted; not paid or sent');
  const paid = await invPage({ search: '?id=i2' }); await until(() => paid.$('a-wa')); assert.ok(!paid.$('a-pay') && !paid.$('a-remind') && !paid.$('a-edit'), 'a paid invoice only offers sharing and printing');
});
test('invoices: recording a payment updates the balance and status; a full payment marks it paid', async () => {
  const p = await invPage({ search: '?id=i1' }); await until(() => p.$('a-pay')); p.click(p.$('a-pay'));
  await until(() => p.$('md').classList.contains('open')); assert.equal(p.$('p-amt').value, '30000');
  fill(p, 'p-amt', '0'); p.click(p.$('p-save')); assert.ok(toasts(p).some(t => /greater than zero/.test(t)));
  assert.equal(p.db.tables.enterprise_invoice_payments.length, 3, 'nothing saved for zero');
  fill(p, 'p-amt', '10000'); fill(p, 'p-method', 'Bank transfer'); fill(p, 'p-ref', 'UTR123'); p.click(p.$('p-save'));
  await until(() => p.db.tables.enterprise_invoice_payments.length === 4);
  const pay = p.db.tables.enterprise_invoice_payments[3]; assert.equal(pay.amount, 10000); assert.equal(pay.reference, 'UTR123'); assert.equal(pay.recorded_by, 'u-owner'); assert.equal(pay.invoice_id, 'i1');
  await until(() => /₹20,000\.00/.test(p.$('dr-body').textContent) && /UTR123/.test(p.$('dr-body').textContent));
  assert.equal(p.db.tables.enterprise_invoices.find(i => i.id === 'i1').status, 'part_paid'); assert.ok(p.db.tables.enterprise_notifications.some(n => /Payment received for INV-001/.test(n.title)));
  p.click(p.$('a-pay')); await until(() => p.$('md').classList.contains('open')); assert.equal(p.$('p-amt').value, '20000'); p.click(p.$('p-save'));
  await until(() => p.db.tables.enterprise_invoices.find(i => i.id === 'i1').status === 'paid');
  await until(() => !p.$('a-pay') && /Fully paid/.test(p.$('dr-body').textContent)); assert.match(p.$('kpis').textContent.replace(/\s+/g, ' '), /Outstanding₹15,000/);
});
test('invoices: paying more than is owed asks first', async () => {
  const p = await invPage({ search: '?id=i3' }); await until(() => p.$('a-pay')); p.click(p.$('a-pay')); await until(() => p.$('md').classList.contains('open'));
  fill(p, 'p-amt', '99999'); p.click(p.$('p-save')); await until(() => p.d.querySelector('.e-modal.open [data-r="0"]') && /more than the balance/.test(p.d.body.textContent));
  p.click(p.d.querySelector('.e-modal.open [data-r="0"]')); await wait(80); assert.equal(p.db.tables.enterprise_invoice_payments.length, 3, 'cancelled: nothing recorded');
});
test('invoices: a payment can be deleted by a manager, and finance cannot', async () => {
  const p = await invPage({ search: '?id=i3' }); await until(() => p.d.querySelector('[data-delpay]')); p.click(p.d.querySelector('[data-delpay]'));
  await until(() => p.d.querySelector('.e-modal.open [data-r="1"]')); p.click(p.d.querySelector('.e-modal.open [data-r="1"]'));
  await until(() => p.db.tables.enterprise_invoice_payments.length === 2); await until(() => p.db.tables.enterprise_invoices.find(i => i.id === 'i3').status === 'issued');
  const f = await invPage({ search: '?id=i3', user: 'u-fin', token: 'tok-f' }); await until(() => f.$('a-pay')); assert.equal(f.d.querySelector('[data-delpay]'), null, 'finance sees no delete button');
  const d = await invPage({ search: '?id=i4', user: 'u-fin', token: 'tok-f' }); await until(() => d.$('a-issue')); assert.equal(d.$('a-del'), null, 'finance cannot delete a draft');
});
test('invoices: new invoice validates, calculates GST, numbers itself and can be issued', async () => {
  const p = await invPage(); await until(() => row(p, 'i1')); p.click(p.$('add')); await until(() => p.$('e-client'));
  p.click(p.$('e-draft')); assert.ok(toasts(p).some(t => /Choose a client/.test(t)));
  fill(p, 'e-client', 'c2'); p.click(p.$('e-draft')); assert.ok(toasts(p).some(t => /needs a description/.test(t)));
  const r0 = p.d.querySelector('#e-items .itrow'); fill(p, 'e-client', 'c2');
  p.type(r0.querySelector('[data-f="description"]'), 'Album design'); p.type(r0.querySelector('[data-f="qty"]'), '0'); p.type(r0.querySelector('[data-f="rate"]'), '7500'); p.click(p.$('e-draft')); assert.ok(toasts(p).some(t => /more than zero/.test(t)));
  p.type(r0.querySelector('[data-f="qty"]'), '2'); fill(p, 'e-disc', '500'); fill(p, 'e-tax', '18');
  assert.match(p.$('e-tot').textContent, /₹15,000/); assert.match(p.$('e-tot').textContent, /₹17,110/, 'live total: 15,000 - 500 + 18% GST');
  p.click(p.$('e-addrow')); const r1 = p.d.querySelectorAll('#e-items .itrow')[1]; p.type(r1.querySelector('[data-f="description"]'), 'Extra'); p.type(r1.querySelector('[data-f="rate"]'), '1000'); assert.match(p.$('e-tot').textContent, /₹18,290/);
  p.click(r1.querySelector('[data-rm]')); assert.equal(p.d.querySelectorAll('#e-items .itrow').length, 1);
  p.click(p.$('e-issue'));
  await until(() => p.db.tables.enterprise_invoices.some(i => i.invoice_number === 'INV-0001'));
  const inv = p.db.tables.enterprise_invoices.find(i => i.invoice_number === 'INV-0001');
  assert.equal(inv.status, 'issued'); assert.equal(inv.client_id, 'c2'); assert.equal(inv.total, 17110); assert.equal(inv.tax, 2610); assert.equal(inv.created_by, 'u-owner'); assert.deepEqual(inv.items, [{ description: 'Album design', qty: 2, rate: 7500 }]); assert.ok(inv.due_date && inv.issued_at);
  await until(() => /INV-0001/.test(p.$('dr-title').textContent) && p.d.querySelector('.ivc')); assert.ok(row(p, inv.id));
});
test('invoices: saving a draft, a clashing number, duplicate and quick-create client', async () => {
  const p = await invPage({ search: '?new=1&client=c1' }); await until(() => p.$('e-client')); assert.equal(p.$('e-client').value, 'c1', 'client pre-filled from the link');
  assert.equal(p.$('e-terms').value, 'Payment due within 15 days.', 'default terms come from settings');
  const r0 = p.d.querySelector('#e-items .itrow'); p.type(r0.querySelector('[data-f="description"]'), 'Shoot'); p.type(r0.querySelector('[data-f="rate"]'), '1000'); fill(p, 'e-num', 'INV-001'); p.click(p.$('e-draft'));
  await until(() => toasts(p).some(t => /already used/.test(t))); assert.equal(p.db.tables.enterprise_invoices.length, 4);
  fill(p, 'e-num', ''); p.click(p.$('e-newc')); await until(() => p.$('n-name')); p.click(p.$('n-save')); assert.ok(toasts(p).some(t => /client name/.test(t)));
  fill(p, 'n-name', 'New Client Co'); fill(p, 'n-email', 'N@Co.com'); p.click(p.$('n-save')); await until(() => p.db.tables.enterprise_clients.some(c => c.name === 'New Client Co'));
  await until(() => p.$('e-client').selectedOptions[0] && p.$('e-client').selectedOptions[0].textContent === 'New Client Co'); assert.equal(p.db.tables.enterprise_clients[2].email, 'n@co.com');
  p.click(p.$('e-draft')); await until(() => p.db.tables.enterprise_invoices.length === 5); assert.equal(p.db.tables.enterprise_invoices[4].status, 'draft');
  await until(() => p.$('a-dup')); p.click(p.$('a-dup')); await until(() => p.$('e-num') && p.$('e-num').value === ''); assert.equal(p.d.querySelector('#e-items [data-f="description"]').value, 'Shoot', 'duplicate keeps the items, takes a new number');
});
test('invoices: editing keeps the money consistent', async () => {
  const p = await invPage({ search: '?id=i1' }); await until(() => p.$('a-edit')); p.click(p.$('a-edit')); await until(() => p.$('e-save'));
  const r = p.d.querySelector('#e-items [data-f="rate"]'); p.type(r, '10000'); p.click(p.$('e-save'));
  await until(() => toasts(p).some(t => /cannot be lower than the payments/.test(t))); assert.equal(p.db.tables.enterprise_invoices.find(i => i.id === 'i1').total, 50000, 'refused: total unchanged');
  p.type(r, '60000'); p.click(p.$('e-save')); await until(() => p.db.tables.enterprise_invoices.find(i => i.id === 'i1').total === 60000);
  await until(() => /₹40,000\.00/.test(p.$('dr-body').textContent)); assert.equal(p.db.tables.enterprise_invoices.find(i => i.id === 'i1').status, 'part_paid');
});
test('invoices: issue a draft, void and reopen', async () => {
  const p = await invPage({ search: '?id=i4' }); await until(() => p.$('a-issue')); p.click(p.$('a-issue'));
  await until(() => p.db.tables.enterprise_invoices.find(i => i.id === 'i4').status === 'issued'); assert.ok(p.db.tables.enterprise_invoices.find(i => i.id === 'i4').due_date, 'gets a due date');
  await until(() => p.$('a-void')); p.click(p.$('a-void')); await until(() => p.d.querySelector('.e-modal.open [data-r="1"]')); p.click(p.d.querySelector('.e-modal.open [data-r="1"]'));
  await until(() => p.db.tables.enterprise_invoices.find(i => i.id === 'i4').status === 'void'); await until(() => p.$('a-reopen')); p.click(p.$('a-reopen'));
  await until(() => p.db.tables.enterprise_invoices.find(i => i.id === 'i4').status === 'issued');
  const empty = makeDb(seed()); empty.tables.enterprise_invoices.find(i => i.id === 'i4').total = 0;      // a draft with nothing to charge
  const e = await invPage({ db: empty, search: '?id=i4' }); await until(() => e.$('a-issue'));
  e.click(e.$('a-issue')); await until(() => toasts(e).some(t => /Add at least one item/.test(t))); assert.equal(empty.tables.enterprise_invoices.find(i => i.id === 'i4').status, 'draft', 'stays a draft');
});
test('invoices: share by WhatsApp, email and link; print; remind and remember the reminder', async () => {
  const p = await invPage({ search: '?id=i1' }); await until(() => p.$('a-wa'));
  p.click(p.$('a-wa')); const wa = decodeURIComponent(p.w.__opened[0]);
  assert.match(wa, /^https:\/\/wa\.me\/919876543210\?text=/); assert.match(wa, /INV-001/); assert.match(wa, /₹50,000/); assert.match(wa, /\/invoice\/\?t=a1a1a1a1a1a1a1a1a1a1a1a1/);
  await until(() => p.db.tables.enterprise_invoices.find(i => i.id === 'i1').sent_at, 2000);
  p.click(p.$('a-copy')); await until(() => p.w.__copied && /\/invoice\/\?t=a1a1a1a1a1a1a1a1a1a1a1a1$/.test(p.w.__copied));
  p.click(p.$('a-print')); assert.match(p.w.__opened[1], /\/invoice\/\?t=a1a1a1a1a1a1a1a1a1a1a1a1&print=1$/);
  p.click(p.$('a-remind')); await until(() => p.db.tables.enterprise_reminders.length === 1);
  const r = p.db.tables.enterprise_reminders[0]; assert.equal(r.reminder_type, 'client_payment'); assert.equal(r.subject_id, 'i1'); assert.equal(r.status, 'sent'); assert.equal(r.workspace_id, 'w1'); assert.match(r.message, /was due on/);
  await until(() => p.w.__opened.length === 3); assert.match(decodeURIComponent(p.w.__opened[2]), /gentle reminder.*INV-001.*₹30,000/s); await until(() => /reminded/.test(p.$('dr-meta').textContent));
  const quick = await invPage({ search: '?id=i1' }); await until(() => quick.$('a-remind')); quick.click(quick.$('a-remind')); assert.equal(quick.w.__opened.length, 1, 'WhatsApp opens immediately from the click, before anything is saved');
});
test('invoices: invoice settings are saved for owners and read-only for others', async () => {
  const p = await invPage(); await until(() => row(p, 'i1')); p.click(p.$('settings')); await until(() => p.$('s-save'));
  assert.equal(p.$('s-upi').value, 'acme@upi'); fill(p, 's-gstin', 'bad'); p.click(p.$('s-save')); assert.ok(toasts(p).some(t => /GSTIN/.test(t)));
  fill(p, 's-gstin', '29abcde1234f1z5'); fill(p, 's-upi', 'nope'); p.click(p.$('s-save')); assert.ok(toasts(p).some(t => /UPI ID/.test(t)));
  fill(p, 's-upi', 'acme@okhdfc'); assert.equal(p.$('s-logo'), null, 'the logo link is not shown');
  p.db.tables.enterprise_workspaces[0].logo_url = 'https://x.example/logo.png'; fill(p, 's-prefix', 'ac-m 1!'); fill(p, 's-terms', 'Net 7'); p.click(p.$('s-save'));
  await until(() => p.db.tables.enterprise_workspaces[0].invoice_prefix === 'ACM1');
  await until(() => toasts(p).some(t => /settings saved/.test(t)));
  const w = p.db.tables.enterprise_workspaces[0]; assert.equal(w.gstin, '29ABCDE1234F1Z5'); assert.equal(w.bank_details.upi, 'acme@okhdfc'); assert.equal(w.logo_url, 'https://x.example/logo.png'); assert.equal(w.invoice_terms, 'Net 7');
  p.click(p.$('add')); await until(() => p.$('e-terms')); assert.equal(p.$('e-terms').value, 'Net 7', 'new invoices pick up the saved terms');
  const f = await invPage({ user: 'u-fin', token: 'tok-f' }); await until(() => row(f, 'i1')); f.click(f.$('settings')); await until(() => f.$('s-cancel'));
  assert.equal(f.$('s-save'), null, 'no save button'); assert.ok(f.$('s-prefix').disabled && f.$('s-terms').disabled, 'fields are read-only');
});
test('invoices: export, access rules and safe display', async () => {
  const p = await invPage(); await until(() => row(p, 'i1')); p.click(p.d.querySelector('#chips [data-st="overdue"]')); p.click(p.$('export')); await until(() => p.blobs.length);
  const read = m => new Promise(r => { const fr = new p.w.FileReader(); fr.onload = () => r(fr.result); fr[m](p.blobs[0]); }); const csv = await read('readAsText'), bytes = new Uint8Array(await read('readAsArrayBuffer'));
  assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF]); assert.match(csv, /^Invoice,Client,Status,Issued,Due/); assert.match(csv, /INV-001,Priya Nair Studio,overdue/); assert.doesNotMatch(csv, /INV-002/, 'only the filtered invoices');
  const s = await invPage({ user: 'u-shooter', token: 'tok-s' }); await until(() => /does not have access/.test(s.d.body.textContent));
  const db = makeDb(seed()); db.tables.enterprise_clients[0].name = '<img src=x onerror=alert(1)>'; db.tables.enterprise_invoices[0].items[0].description = '<svg onload=alert(1)>';
  const x = await invPage({ db, search: '?id=i1' }); await until(() => x.d.querySelector('.ivc')); assert.equal(x.d.querySelectorAll('img[src="x"], svg').length, 0, 'names and descriptions are shown as text, never run');
  assert.deepEqual(p.errors, []);
});

/* ======================= Stage 2: clients page ======================= */
const cliPage = (o = {}) => open('enterprise/clients.html', Object.assign({ extra: keep }, o));
test('clients: list with billed and outstanding, search and the owes-money filter', async () => {
  const p = await cliPage(); await until(() => p.d.querySelector('[data-id="c1"]'));
  const k = p.$('kpis').textContent.replace(/\s+/g, ' '); assert.match(k, /Clients\s*2/); assert.match(k, /Owe you money\s*2/); assert.match(k, /Total outstanding\s*₹45,000/);
  const c1 = p.d.querySelector('[data-id="c1"]').textContent, c2 = p.d.querySelector('[data-id="c2"]').textContent;
  assert.match(c1, /Priya Nair Studio/); assert.match(c1, /₹80,000/); assert.match(c1, /₹30,000/); assert.match(c2, /₹20,000/, 'billed counts issued invoices, not drafts'); assert.match(c2, /₹15,000/);
  p.type(p.$('q'), 'acme'); await until(() => p.d.querySelectorAll('[data-id]').length === 1); p.type(p.$('q'), '');
  p.db.tables.enterprise_invoices.forEach(i => { if (i.client_id === 'c2') { i.status = 'paid'; i.amount_paid = i.total; } });
  const q2 = await cliPage({ db: p.db }); await until(() => q2.d.querySelector('[data-id="c1"]')); q2.click(q2.$('owing')); await until(() => q2.d.querySelectorAll('[data-id]').length === 1);
  assert.deepEqual(p.errors, []);
});
test('clients: add, validate, warn about duplicates, edit and delete', async () => {
  const p = await cliPage(); await until(() => p.d.querySelector('[data-id="c1"]')); p.click(p.$('add')); await until(() => p.$('c-save'));
  p.click(p.$('c-save')); assert.ok(toasts(p).some(t => /client name/.test(t)));
  fill(p, 'c-name', 'Lens & Co'); fill(p, 'c-email', 'bad'); p.click(p.$('c-save')); assert.ok(toasts(p).some(t => /email address/.test(t)));
  fill(p, 'c-email', 'Hi@Lens.com'); fill(p, 'c-gstin', 'short'); p.click(p.$('c-save')); assert.ok(toasts(p).some(t => /GSTIN/.test(t)));
  fill(p, 'c-gstin', '29abcde1234f1z5'); fill(p, 'c-phone', '98765 43210'); p.click(p.$('c-save'));
  await until(() => p.d.querySelector('.e-modal.open [data-r="0"]') && /same phone or email/.test(p.d.body.textContent)); p.click(p.d.querySelector('.e-modal.open [data-r="0"]')); await wait(80);
  assert.equal(p.db.tables.enterprise_clients.length, 2, 'cancelled: not saved');
  fill(p, 'c-phone', '70000 11111'); p.click(p.$('c-save')); await until(() => p.db.tables.enterprise_clients.length === 3);
  const c = p.db.tables.enterprise_clients[2]; assert.equal(c.name, 'Lens & Co'); assert.equal(c.email, 'hi@lens.com'); assert.equal(c.gstin, '29ABCDE1234F1Z5'); assert.equal(c.created_by, 'u-owner'); assert.equal(c.workspace_id, 'w1');
  await until(() => p.$('c-edit')); p.click(p.$('c-edit')); await until(() => p.$('c-name') && p.$('c-name').value === 'Lens & Co'); fill(p, 'c-notes', 'VIP'); p.click(p.$('c-save')); await until(() => p.db.tables.enterprise_clients[2].notes === 'VIP');
  await until(() => p.$('c-del')); p.click(p.$('c-del')); await until(() => p.d.querySelector('.e-modal.open [data-r="1"]')); p.click(p.d.querySelector('.e-modal.open [data-r="1"]')); await until(() => p.db.tables.enterprise_clients.length === 2);
});
test('clients: detail shows their invoices and links into invoicing; finance cannot delete', async () => {
  const p = await cliPage({ search: '?id=c1' }); await until(() => p.$('dr').classList.contains('open') && p.d.querySelector('[data-inv]'));
  assert.match(p.$('dr-body').textContent, /INV-001/); assert.match(p.$('dr-body').textContent, /overdue/); assert.match(p.$('dr-body').textContent, /₹80,000/); assert.match(p.$('dr-body').innerHTML, /wa\.me\/919876543210/);
  p.click(p.d.querySelector('[data-inv="i1"]')); assert.equal(p.w.__went, 'invoices.html?id=i1'); p.click(p.$('c-newinv')); assert.equal(p.w.__went, 'invoices.html?new=1&client=c1');
  const f = await cliPage({ search: '?id=c1', user: 'u-fin', token: 'tok-f' }); await until(() => f.$('c-edit')); assert.equal(f.$('c-del'), null);
  const s = await cliPage({ user: 'u-shooter', token: 'tok-s' }); await until(() => /does not have access/.test(s.d.body.textContent));
});
test('clients: export lists billed and outstanding per client', async () => {
  const p = await cliPage(); await until(() => p.d.querySelector('[data-id="c1"]')); p.click(p.$('export')); await until(() => p.blobs.length);
  const csv = await new Promise(r => { const fr = new p.w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(p.blobs[0]); });
  assert.match(csv, /Name,Type,Contact person,Phone,Email,GSTIN,Address,Invoices,Billed,Outstanding/); assert.match(csv, /Priya Nair Studio,Direct client,Priya Nair,9876543210.*,2,80000,30000/);
});

/* ======================= Stage 2: the link a client opens ======================= */
const INV_JS = fs.readFileSync(path.join(ROOT, 'enterprise/assets/invoice.js'), 'utf8');
async function pub(token, { ua, search, db } = {}) {
  db = db || makeDb(seed());
  const html = inline(fs.readFileSync(path.join(ROOT, 'invoice/index.html'), 'utf8'));
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) errors.push(e.message.slice(0, 140)); });
  const dom = new JSDOM(html, { url: 'https://sakkhi.co.in/invoice/' + (search === undefined ? '?t=' + token : search), runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fetch = db.fetch; w.print = () => { w.__printed = (w.__printed || 0) + 1; }; if (ua) Object.defineProperty(w.navigator, 'userAgent', { value: ua }); } });
  opened.push(dom); const w = dom.window; return { w, d: w.document, $: id => w.document.getElementById(id), errors, db };
}
test('public invoice: a client sees the package, payments and balance', async () => {
  const p = await pub('a1a1a1a1a1a1a1a1a1a1a1a1'); await until(() => !p.$('out').hidden);
  const t = p.d.body.textContent; for (const s of ['Acme Weddings', 'INV-001', 'Priya Nair Studio', 'Wedding shoot', 'Overdue', 'Payments received', 'Paid so far', '₹30,000.00', 'acme@upi', 'HDFC0001234', 'Pay within 15 days', '₹20,000.00']) assert.ok(t.includes(s), 'shows ' + s);
  assert.equal(p.d.title, 'Invoice INV-001 · Acme Weddings'); assert.equal(p.$('upi').style.display, 'none', 'UPI button only on phones'); assert.deepEqual(p.errors, []);
  assert.ok(!/priya@studio\.com|9876543210/.test(t), "the client's phone and email are not on the public page");
});
test('public invoice: UPI pay button on phones; print=1 opens the print dialog; paid invoices have none', async () => {
  const ua = 'Mozilla/5.0 (Linux; Android 14) Mobile'; const p = await pub('a1a1a1a1a1a1a1a1a1a1a1a1', { ua, search: '?t=a1a1a1a1a1a1a1a1a1a1a1a1&print=1' }); await until(() => !p.$('out').hidden);
  assert.equal(p.$('upi').style.display, 'flex'); assert.match(p.$('upi').href, /^upi:\/\/pay\?pa=acme%40upi&pn=Acme%20Weddings&am=30000\.00&cu=INR&tn=Invoice%20INV-001$/);
  await until(() => p.w.__printed === 1, 2500);
  const paid = await pub('b2b2b2b2b2b2b2b2b2b2b2b2', { ua }); await until(() => !paid.$('out').hidden); assert.equal(paid.$('upi'), null); assert.match(paid.d.body.textContent, /Fully paid/);
});
test('public invoice: drafts, unknown and malformed links show a clear page', async () => {
  for (const token of ['d4d4d4d4d4d4d4d4d4d4d4d4', 'f'.repeat(24), 'nope', '../../x']) { const p = await pub(token); await until(() => p.$('gone').style.display === 'block'); assert.equal(p.d.querySelector('.ivc'), null, 'nothing shown for ' + token); }
  const none = await pub('', { search: '' }); await until(() => none.$('gone').style.display === 'block');
});
test('shell: search and alerts jump straight to the invoice or client', async () => {
  const p = await open('enterprise/index.html'); await until(() => p.$('me-role').textContent === 'Owner');
  p.type(p.$('gs'), 'INV-001'); await until(() => /INV-001/.test(p.$('gs-pop').textContent), 2500); p.click(p.$('gs-pop').querySelector('[data-go^="invoices.html?id=i1"]')); assert.match(p.$('view').getAttribute('src'), /invoices\.html\?id=i1&v=\w+$/);
  p.type(p.$('gs'), 'acme'); await until(() => /Acme Corp/.test(p.$('gs-pop').textContent), 2500); p.click(p.$('gs-pop').querySelector('[data-go^="clients.html?id=c2"]')); assert.match(p.$('view').getAttribute('src'), /clients\.html\?id=c2&v=\w+$/);
  p.click(p.$('bell')); await until(() => /Invoice INV-001 is overdue/.test(p.$('bell-list').textContent)); p.click([...p.$('bell-list').querySelectorAll('button')].find(b => /INV-001/.test(b.textContent)));
  assert.match(p.$('view').getAttribute('src'), /invoices\.html\?id=i1&v=\w+$/);
});

/* ======================= Shoots and crew ======================= */
const crewEv = (id, title, d, over) => Object.assign({ id, workspace_id: 'w1', client_id: null, lead_id: null, title, event_type: null, status: 'booked', event_date: d, end_date: null, start_time: null, end_time: null, location: null, notes: null, fee: 0, created_by: 'u-owner', created_at: iso(-5) }, over);
const crewAsg = (id, ev, cr, over) => Object.assign({ id, workspace_id: 'w1', shoot_id: ev, crew_id: cr, assignment_role: 'photographer', call_time: null, payout_amount: 12000, payout_status: 'pending', status: 'confirmed', notes: null, created_by: 'u-owner', created_at: iso(-4), responded_at: null, paid_at: null }, over);
function crewDb() {
  const db = makeDb(seed()), T = db.tables;
  T.enterprise_workspace_members.push({ id: 'm4', workspace_id: 'w1', user_id: 'u-mgr', role: 'manager', status: 'active', display_name: 'Mia Manager', email: 'm@acme.com', created_at: iso(-60) });
  const c = (id, name, over) => Object.assign({ id, workspace_id: 'w1', user_id: null, name, role: 'photographer', employment_type: 'freelance', payout_rate: 0, payout_basis: 'per_event', email: null, phone: null, city: null, skills: [], portfolio_url: null, notes: null, active: true }, over);
  T.enterprise_crew.push(c('cr1', 'Sam Shooter', { user_id: 'u-shooter', payout_rate: 12000, email: 's@acme.com', phone: '9811111111', city: 'Kochi', skills: ['candid', 'drone'], portfolio_url: 'https://sam.example' }), c('cr2', 'Lee Videographer', { role: 'videographer', employment_type: 'in_house', payout_rate: 15000, payout_basis: 'per_day', city: 'Kochi' }), c('cr3', 'Retired Ravi', { active: false, role: 'editor' }));
  T.enterprise_events.push(crewEv('ev1', 'Sharma Wedding', day(10), { client_id: 'c1', event_type: 'Wedding', location: 'Kochi', start_time: '09:00:00', end_time: '13:00:00', fee: 150000 }), crewEv('ev2', 'Acme Product Shoot', day(12), { client_id: 'c2', event_type: 'Product / Commercial', location: 'Bengaluru' }), crewEv('ev3', 'Past Engagement', day(-10), { status: 'delivered', client_id: 'c1', event_type: 'Engagement' }), crewEv('ev4', 'Far Festival', day(40), { end_date: day(42) }));
  T.enterprise_shoot_assignments.push(crewAsg('a1', 'ev1', 'cr1', { status: 'invited' }), crewAsg('a2', 'ev3', 'cr1'), crewAsg('a3', 'ev3', 'cr2', { assignment_role: 'videographer', payout_amount: 15000, payout_status: 'approved' }), crewAsg('a4', 'ev1', 'cr2', { assignment_role: 'videographer', payout_amount: 20000 }));
  T.enterprise_crew_unavailability.push({ id: 'u1', workspace_id: 'w1', crew_id: 'cr2', from_date: day(-1), to_date: day(1), reason: 'Holiday', created_by: 'u-owner' });
  return db;
}
const MGR = { user: 'u-mgr', token: 'tok-m' }, FIN = { user: 'u-fin', token: 'tok-f' }, SHT = { user: 'u-shooter', token: 'tok-s' };
const pg = (file, o = {}) => open('enterprise/' + file, Object.assign({ extra: keep, db: crewDb() }, o));
const confirmYes = async p => { await until(() => p.d.querySelector('.e-modal.open [data-r="1"]')); p.click(p.d.querySelector('.e-modal.open [data-r="1"]')); };
const confirmNo = async p => { await until(() => p.d.querySelector('.e-modal.open [data-r="0"]')); p.click(p.d.querySelector('.e-modal.open [data-r="0"]')); await wait(60); };
const rowsOf = p => p.d.querySelectorAll('#main [data-id]').length;

/* ----- Shoots page ----- */
test('shoots: figures, tabs and filters', async () => {
  const p = await pg('shoots.html'); await until(() => row(p, 'ev1')); const T = p.db.tables;
  const k = p.$('kpis').textContent; const month = T.enterprise_events.filter(e => e.status !== 'cancelled' && e.event_date.slice(0, 7) === day(0).slice(0, 7)).length;
  assert.match(k, /Next 30 days2shoots/); assert.match(k, /Need crew2upcoming/); assert.match(k, /Waiting for a reply1crew/); assert.match(k, new RegExp('This month' + month + 'shoots in'));
  assert.equal(rowsOf(p), 3, 'the upcoming tab'); assert.ok(row(p, 'ev1') && row(p, 'ev2') && row(p, 'ev4'));
  assert.match(row(p, 'ev2').textContent, /Needs crew/); assert.match(row(p, 'ev4').textContent, /Needs crew/); assert.doesNotMatch(row(p, 'ev1').textContent, /Needs crew/);
  assert.deepEqual([...row(p, 'ev1').querySelectorAll('.av')].map(x => x.textContent), ['SS', 'LV'], 'who is on it, as initials'); assert.match(row(p, 'ev1').textContent, /₹1,50,000/); assert.match(row(p, 'ev4').textContent, /–/, 'a multi-day shoot shows its range');
  p.click(p.d.querySelector('#tabs [data-tab="past"]')); await until(() => rowsOf(p) === 1 && row(p, 'ev3'));
  p.click(p.d.querySelector('#tabs [data-tab="all"]')); await until(() => rowsOf(p) === 4); p.click(p.d.querySelector('#chips [data-st="delivered"]')); await until(() => rowsOf(p) === 1);
  p.click(p.d.querySelector('#chips [data-st=""]')); p.type(p.$('q'), 'product'); await until(() => rowsOf(p) === 1 && row(p, 'ev2')); p.type(p.$('q'), ''); p.type(p.$('cf'), 'c1'); await until(() => rowsOf(p) === 2 && row(p, 'ev1') && row(p, 'ev3'));
  assert.deepEqual(p.errors, []);
});
test('shoots: opening a shoot shows its details and crew; finance can only look', async () => {
  const p = await pg('shoots.html'); await until(() => row(p, 'ev1')); p.click(row(p, 'ev1')); await until(() => p.$('dr').classList.contains('open') && /Crew \(2\)/.test(p.$('dr-body').textContent));
  const b = p.$('dr-body').textContent; assert.equal(p.$('dr-title').textContent, 'Sharma Wedding'); for (const s of ['Priya Nair Studio', 'Wedding', 'Kochi', '₹1,50,000', 'Sam Shooter', 'Lee Videographer', 'photographer', 'videographer', '₹12,000', '₹20,000']) assert.ok(b.includes(s), 'shows ' + s);
  assert.ok(p.d.querySelector('#dr-body .e-badge.invited') && p.d.querySelector('#dr-body .e-badge.confirmed'), 'each person\'s reply'); for (const id of ['st', 'inv', 'edit', 'del', 'ac-add', 'ac-crew']) assert.ok(p.$(id), id);
  assert.deepEqual([...p.$('ac-crew').options].map(o => o.value), ['', 'cr2', 'cr1'], 'alphabetical, and people who are not active cannot be booked'); p.click(p.$('inv')); assert.equal(p.w.__went, 'invoices.html?new=1&client=c1&shoot=ev1');
  const f = await pg('shoots.html', Object.assign({ search: '?id=ev1' }, FIN)); await until(() => f.$('dr').classList.contains('open') && /Crew \(2\)/.test(f.$('dr-body').textContent));
  for (const id of ['st', 'edit', 'del', 'ac-add']) assert.equal(f.$(id), null, 'finance has no ' + id); assert.ok(f.$('add').classList.contains('hidden'), 'and cannot create shoots'); assert.equal(f.d.querySelector('[data-rm]'), null);
  const s = await pg('shoots.html', SHT); await until(() => /does not have access/.test(s.d.body.textContent));
});
test('shoots: a new shoot is checked, then saved; a won lead pre-fills it', async () => {
  const p = await pg('shoots.html'); await until(() => row(p, 'ev1')); p.click(p.$('add')); await until(() => p.$('s-title'));
  p.click(p.$('s-save')); assert.ok(toasts(p).some(t => /give the shoot a title/.test(t))); fill(p, 's-title', 'Nair Reception'); p.click(p.$('s-save')); assert.ok(toasts(p).some(t => /choose the date/.test(t)));
  fill(p, 's-date', day(20)); fill(p, 's-end', day(15)); p.click(p.$('s-save')); assert.ok(toasts(p).some(t => /cannot be before/.test(t))); fill(p, 's-end', day(60)); p.click(p.$('s-save')); assert.ok(toasts(p).some(t => /at most 30 days/.test(t)));
  fill(p, 's-end', ''); fill(p, 's-start', '14:00'); fill(p, 's-endt', '12:00'); p.click(p.$('s-save')); assert.ok(toasts(p).some(t => /end time must be after/.test(t))); fill(p, 's-endt', '18:00'); fill(p, 's-fee', '-5'); p.click(p.$('s-save')); assert.ok(toasts(p).some(t => /cannot be negative/.test(t)));
  assert.equal(p.db.tables.enterprise_events.length, 4, 'nothing saved while there are problems');
  fill(p, 's-fee', '90000'); fill(p, 's-client', 'c2'); fill(p, 's-type', 'Reception'); fill(p, 's-loc', 'Goa'); fill(p, 's-notes', 'Outdoor'); p.click(p.$('s-save')); await until(() => p.db.tables.enterprise_events.length === 5);
  const e = p.db.tables.enterprise_events[4]; assert.deepEqual([e.title, e.client_id, e.event_date, e.end_date, e.start_time, e.end_time, e.fee, e.status, e.workspace_id, e.created_by, e.lead_id, e.location, e.event_type], ['Nair Reception', 'c2', day(20), null, '14:00', '18:00', 90000, 'booked', 'w1', 'u-owner', null, 'Goa', 'Reception']);
  await until(() => p.$('dr-title').textContent === 'Nair Reception' && p.$('dr').classList.contains('open')); assert.ok(row(p, e.id), 'it is in the list');
  const l = await pg('shoots.html', { search: '?new=1&lead=l4' }); await until(() => l.$('s-title')); assert.equal(l.$('s-title').value, 'Wedding · Arjun Das'); assert.equal(l.$('s-date').value, day(20)); assert.equal(l.$('s-loc').value, 'Goa'); l.click(l.$('s-save')); await until(() => l.db.tables.enterprise_events.length === 5); assert.equal(l.db.tables.enterprise_events[4].lead_id, 'l4', 'remembers which lead it came from');
});
test('shoots: edit, change status, and cancelling asks first', async () => {
  const p = await pg('shoots.html', { search: '?id=ev2' }); await until(() => p.$('edit')); p.click(p.$('edit')); await until(() => p.$('s-title')); fill(p, 's-title', 'Acme Catalogue Shoot'); fill(p, 's-loc', 'Mysuru'); p.click(p.$('s-save'));
  await until(() => p.db.tables.enterprise_events.find(e => e.id === 'ev2').title === 'Acme Catalogue Shoot'); assert.equal(p.db.tables.enterprise_events.find(e => e.id === 'ev2').location, 'Mysuru'); await until(() => p.$('st'));
  p.type(p.$('st'), 'confirmed'); await until(() => p.db.tables.enterprise_events.find(e => e.id === 'ev2').status === 'confirmed'); await until(() => toasts(p).some(t => /Marked confirmed/.test(t)));
  p.type(p.$('st'), 'cancelled'); await confirmNo(p); assert.equal(p.db.tables.enterprise_events.find(e => e.id === 'ev2').status, 'confirmed', 'not cancelled unless you say so'); assert.equal(p.$('st').value, 'confirmed');
  p.type(p.$('st'), 'cancelled'); await confirmYes(p); await until(() => p.db.tables.enterprise_events.find(e => e.id === 'ev2').status === 'cancelled'); await until(() => !p.$('ac-add'), 2000); assert.ok(!p.$('ac-add'), 'a cancelled shoot takes no new crew');
});
test('shoots: booking crew warns about clashes first, and "book anyway" is a choice', async () => {
  const db = crewDb(); db.tables.enterprise_events.push(crewEv('evc', 'Clash Shoot', day(10), { start_time: '10:00:00', end_time: '12:00:00' })); db.tables.enterprise_crew_unavailability.push({ id: 'u2', workspace_id: 'w1', crew_id: 'cr2', from_date: day(11), to_date: day(13), reason: 'Wedding leave', created_by: 'x' });
  const p = await pg('shoots.html', { db, search: '?id=evc' }); await until(() => p.$('ac-add'));
  fill(p, 'ac-crew', 'cr1'); p.click(p.$('ac-add')); await until(() => p.$('ac-force')); assert.match(p.$('dr-body').textContent, /Sam Shooter is not free/); assert.match(p.$('dr-body').textContent, /Already on “Sharma Wedding”/); assert.equal(db.tables.enterprise_shoot_assignments.filter(a => a.shoot_id === 'evc').length, 0, 'nothing booked while the warning is showing');
  p.click(p.$('ac-cancel')); assert.equal(p.$('ac-force'), null, 'choose someone else');
  fill(p, 'ac-crew', 'cr1'); p.click(p.$('ac-add')); await until(() => p.$('ac-force')); p.click(p.$('ac-force')); await until(() => db.tables.enterprise_shoot_assignments.some(a => a.shoot_id === 'evc'));
  const a = db.tables.enterprise_shoot_assignments.find(x => x.shoot_id === 'evc'); assert.deepEqual([a.crew_id, a.assignment_role, a.payout_amount, a.status, a.payout_status], ['cr1', 'photographer', 12000, 'invited', 'pending'], 'role and payout come from the roster'); await until(() => /Crew \(1\)/.test(p.$('dr-body').textContent));
  fill(p, 'ac-crew', 'cr2'); fill(p, 'ac-role', 'lead videographer'); fill(p, 'ac-pay', '25000'); fill(p, 'ac-call', day(10) + 'T08:30'); p.click(p.$('ac-add')); await until(() => p.$('ac-force')); assert.match(p.$('dr-body').textContent, /Lee Videographer is not free/); p.click(p.$('ac-force')); await until(() => db.tables.enterprise_shoot_assignments.some(x => x.shoot_id === 'evc' && x.crew_id === 'cr2'));
  const b = db.tables.enterprise_shoot_assignments.find(x => x.shoot_id === 'evc' && x.crew_id === 'cr2'); assert.deepEqual([b.assignment_role, b.payout_amount], ['lead videographer', 25000]); assert.ok(/^\d{4}-\d\d-\d\dT/.test(b.call_time), 'call time saved'); await until(() => /Crew \(2\)/.test(p.$('dr-body').textContent) && !p.$('ac-force') && p.$('ac-role').value === '', 2000);
  fill(p, 'ac-crew', 'cr1'); p.click(p.$('ac-add')); await until(() => p.$('ac-force')); p.click(p.$('ac-force')); await until(() => toasts(p).some(t => /Already booked on this shoot in that role/.test(t)));
  const q = await pg('shoots.html', { db, search: '?id=ev2' }); await until(() => q.$('ac-add')); fill(q, 'ac-crew', 'cr2'); q.click(q.$('ac-add')); await until(() => q.$('ac-force')); assert.match(q.$('dr-body').textContent, /Away .*Wedding leave/, 'days away are reported too');
});
test('shoots: removing crew and deleting a shoot', async () => {
  const p = await pg('shoots.html', Object.assign({ search: '?id=ev1' }, MGR)); await until(() => p.d.querySelector('[data-rm="a1"]')); p.db.tables.enterprise_shoot_assignments.find(a => a.id === 'a4').payout_status = 'paid';
  p.click(p.d.querySelector('[data-rm="a1"]')); await confirmYes(p); await until(() => !p.db.tables.enterprise_shoot_assignments.some(a => a.id === 'a1')); await until(() => /Crew \(1\)/.test(p.$('dr-body').textContent));
  const q = await pg('shoots.html', Object.assign({ search: '?id=ev1' }, MGR)); q.db.tables.enterprise_shoot_assignments.find(a => a.id === 'a4').payout_status = 'paid'; await until(() => q.d.querySelector('[data-rm="a1"]'));
  const q2 = await pg('shoots.html', { db: q.db, search: '?id=ev1' }); await until(() => q2.d.querySelector('[data-rm="a4"]')); assert.ok(q2.d.querySelector('[data-rm="a4"]').disabled, 'someone who has been paid cannot be removed');
  q2.click(q2.$('del')); await confirmYes(q2); await until(() => !q2.db.tables.enterprise_events.some(e => e.id === 'ev1')); assert.equal(q2.db.tables.enterprise_shoot_assignments.filter(a => a.shoot_id === 'ev1').length, 0, 'deleting a shoot clears its bookings'); await until(() => !row(q2, 'ev1'));
});
test('shoots: export lists crew; shoot text is shown safely', async () => {
  const p = await pg('shoots.html'); await until(() => row(p, 'ev1')); p.click(p.$('export')); await until(() => p.blobs.length);
  const csv = await new Promise(r => { const fr = new p.w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(p.blobs[0]); }); assert.match(csv, /Shoot,Type,Client,Date/); assert.match(csv, /Sharma Wedding,Wedding,Priya Nair Studio/); assert.match(csv, /Sam Shooter \(photographer\); Lee Videographer \(videographer\)/);
  const db = crewDb(); db.tables.enterprise_events[0].title = '<img src=x onerror=alert(1)>'; db.tables.enterprise_events[0].notes = '<svg onload=alert(1)>'; const x = await pg('shoots.html', { db, search: '?id=ev1' }); await until(() => /Crew \(2\)/.test(x.$('dr-body').textContent));
  assert.equal(x.d.querySelectorAll('img[src="x"], svg').length, 0); assert.ok(x.$('dr-title').textContent.includes('<img'));
});

/* ----- Shooters page ----- */
test('shooters: roster figures, search, filters and who is away', async () => {
  const p = await pg('shooters.html'); await until(() => row(p, 'cr1')); const T = p.db.tables;
  const month = T.enterprise_shoot_assignments.filter(a => a.status !== 'declined' && T.enterprise_events.some(e => e.id === a.shoot_id && e.status !== 'cancelled' && e.event_date.slice(0, 7) === day(0).slice(0, 7))).length, k = p.$('kpis').textContent;
  assert.match(k, /Active people21 inactive/); assert.match(k, new RegExp('Booked this month' + month + 'bookings')); assert.match(k, /To approve₹12,000/); assert.match(k, /Owed to crew₹15,000/);
  assert.equal(rowsOf(p), 2); assert.ok(!row(p, 'cr3'), 'inactive people are hidden'); assert.match(row(p, 'cr1').textContent, /₹12,000 per event/); assert.match(row(p, 'cr2').textContent, /₹15,000 per day/); assert.ok(row(p, 'cr1').textContent.includes('candid'));
  assert.match(row(p, 'cr1').textContent, /available/); assert.match(row(p, 'cr2').textContent, /away/, 'Lee is away today'); assert.match(row(p, 'cr1').querySelector('td:nth-child(5)').textContent, /1/, 'upcoming bookings counted');
  p.type(p.$('q'), 'drone'); await until(() => rowsOf(p) === 1 && row(p, 'cr1')); p.type(p.$('q'), ''); p.click(p.d.querySelector('#chips [data-ty="in_house"]')); await until(() => rowsOf(p) === 1 && row(p, 'cr2')); p.click(p.d.querySelector('#chips [data-ty=""]'));
  p.click(p.d.querySelector('#chips [data-off]')); await until(() => rowsOf(p) === 3); assert.ok(row(p, 'cr3').className.includes('opacity-50')); assert.deepEqual(p.errors, []);
});
test('shooters: adding a person is checked, tidy and links a login', async () => {
  const p = await pg('shooters.html'); await until(() => row(p, 'cr1')); p.click(p.$('add')); await until(() => p.$('p-save'));
  p.click(p.$('p-save')); assert.ok(toasts(p).some(t => /enter a name/.test(t))); fill(p, 'p-name', 'New Person'); fill(p, 'p-email', 'nope'); p.click(p.$('p-save')); assert.ok(toasts(p).some(t => /email address/.test(t)));
  fill(p, 'p-email', 'New@Crew.com'); fill(p, 'p-link', 'http://x.com'); p.click(p.$('p-save')); assert.ok(toasts(p).some(t => /start with https/.test(t))); fill(p, 'p-link', 'https://folio.example');
  fill(p, 'p-skills', Array.from({ length: 13 }, (_, i) => 's' + i).join(',')); p.click(p.$('p-save')); assert.ok(toasts(p).some(t => /12 skills/.test(t))); fill(p, 'p-rate', '-1'); fill(p, 'p-skills', 'candid, drone, , albums, candid'); p.click(p.$('p-save')); assert.ok(toasts(p).some(t => /cannot be negative/.test(t)));
  assert.equal(p.db.tables.enterprise_crew.length, 3, 'nothing saved while there are problems'); assert.deepEqual([...p.$('p-login').options].map(o => o.value).sort(), ['', 'u-fin', 'u-mgr', 'u-owner'], 'a login already used by someone is not offered again');
  fill(p, 'p-rate', '8000'); fill(p, 'p-basis', 'per_day'); fill(p, 'p-phone', '98765 43210'); fill(p, 'p-city', 'Goa'); fill(p, 'p-login', 'u-mgr'); p.click(p.$('p-save')); await until(() => p.db.tables.enterprise_crew.length === 4);
  const c = p.db.tables.enterprise_crew[3]; assert.deepEqual([c.name, c.role, c.employment_type, c.payout_rate, c.payout_basis, c.email, c.city, c.portfolio_url, c.user_id, c.workspace_id, c.active], ['New Person', 'crew', 'freelance', 8000, 'per_day', 'new@crew.com', 'Goa', 'https://folio.example', 'u-mgr', 'w1', true]); assert.deepEqual(c.skills, ['candid', 'drone', 'albums'], 'skills tidied and deduplicated');
  await until(() => p.$('dr-title').textContent === 'New Person' && p.$('dr').classList.contains('open')); assert.ok(row(p, c.id));
});
test('shooters: edit, deactivate and bring back; days away', async () => {
  const p = await pg('shooters.html', Object.assign({ search: '?id=cr1' }, MGR)); await until(() => p.$('edit')); p.click(p.$('edit')); await until(() => p.$('p-name')); assert.equal(p.$('p-login').value, 'u-shooter', 'their own login stays selected'); fill(p, 'p-rate', '14000'); p.click(p.$('p-save'));
  await until(() => p.db.tables.enterprise_crew.find(c => c.id === 'cr1').payout_rate === 14000); await until(() => p.$('toggle')); p.click(p.$('toggle')); await until(() => p.db.tables.enterprise_crew.find(c => c.id === 'cr1').active === false); await until(() => !row(p, 'cr1')); assert.ok(!row(p, 'cr1'), 'off the active list'); await until(() => /Mark active/.test(p.$('toggle').textContent)); p.click(p.$('toggle')); await until(() => p.db.tables.enterprise_crew.find(c => c.id === 'cr1').active === true);
  const l = await pg('shooters.html', Object.assign({ search: '?id=cr2' }, MGR)); await until(() => /Holiday/.test(l.$('dr-body').textContent)); l.click(l.$('aw-add')); assert.ok(toasts(l).some(t => /first day away/.test(t))); fill(l, 'aw-from', day(22)); fill(l, 'aw-to', day(20)); l.click(l.$('aw-add')); assert.ok(toasts(l).some(t => /cannot be before/.test(t)));
  fill(l, 'aw-to', day(24)); fill(l, 'aw-why', 'Trip'); l.click(l.$('aw-add')); await until(() => l.db.tables.enterprise_crew_unavailability.length === 2); assert.equal(l.db.tables.enterprise_crew_unavailability[1].reason, 'Trip'); await until(() => /Trip/.test(l.$('dr-body').textContent));
  l.click(l.d.querySelector('[data-delaway="u1"]')); await until(() => l.db.tables.enterprise_crew_unavailability.length === 1);
  const f = await pg('shooters.html', Object.assign({ search: '?id=cr2' }, FIN)); await until(() => /Holiday/.test(f.$('dr-body').textContent)); for (const id of ['aw-add', 'edit', 'toggle']) assert.equal(f.$(id), null, 'finance has no ' + id); assert.equal(f.d.querySelector('[data-delaway]'), null); assert.ok(f.$('add').classList.contains('hidden'));
});
test('shooters: payouts follow the steps, and each role only sees the buttons it may use', async () => {
  const p = await pg('shooters.html'); await until(() => row(p, 'cr1')); p.click(p.$('t-pay')); await until(() => p.d.querySelectorAll('#main tbody tr').length === 4);
  assert.match(p.$('main').querySelector('tfoot').textContent, /4 payouts₹59,000/, 'what needs action, and the total'); const btn = (id, to) => p.d.querySelector('[data-pay="' + id + '"][data-to="' + to + '"]');
  assert.ok(btn('a2', 'approved') && btn('a3', 'paid') && !btn('a2', 'paid'), 'a pending payout can only be approved'); p.click(btn('a2', 'approved')); await until(() => p.db.tables.enterprise_shoot_assignments.find(a => a.id === 'a2').payout_status === 'approved'); await until(() => btn('a2', 'paid'));
  p.click(btn('a3', 'paid')); await until(() => p.db.tables.enterprise_shoot_assignments.find(a => a.id === 'a3').payout_status === 'paid'); assert.ok(p.db.tables.enterprise_shoot_assignments.find(a => a.id === 'a3').paid_at); await until(() => !btn('a3', 'paid') && p.d.querySelectorAll('#main tbody tr').length === 3);
  p.click(p.d.querySelector('#chips [data-pf="paid"]')); await until(() => btn('a3', 'approved')); assert.match(p.$('main').textContent, /Past Engagement/); p.click(btn('a3', 'approved')); await until(() => p.db.tables.enterprise_shoot_assignments.find(a => a.id === 'a3').payout_status === 'approved');
  p.click(p.d.querySelector('#chips [data-pf="all"]')); p.type(p.$('cf'), 'cr2'); await until(() => p.d.querySelectorAll('#main tbody tr').length === 2); assert.ok(!/Sam Shooter/.test(p.$('main').querySelector('tbody').textContent), 'filtered to one person'); p.click(p.d.querySelector('[data-person]')); await until(() => p.$('dr').classList.contains('open') && p.$('dr-title').textContent === 'Lee Videographer');
  const m = await pg('shooters.html', Object.assign({ db: p.db }, MGR)); await until(() => row(m, 'cr1')); m.click(m.$('t-pay')); await until(() => m.d.querySelectorAll('#main tbody tr').length >= 2); const mb = (id, to) => m.d.querySelector('[data-pay="' + id + '"][data-to="' + to + '"]');
  assert.ok(mb('a2', 'approved') || mb('a2', 'paid') === null, 'a manager can approve'); assert.equal(m.d.querySelector('[data-to="paid"]'), null, 'but not pay'); assert.ok(m.d.querySelector('[data-to="cancelled"]'), 'and can cancel');
  const f = await pg('shooters.html', Object.assign({ db: p.db }, FIN)); await until(() => row(f, 'cr1')); f.click(f.$('t-pay')); await until(() => f.d.querySelectorAll('#main tbody tr').length >= 2); assert.ok(f.d.querySelector('[data-to="paid"]'), 'finance can pay'); assert.equal(f.d.querySelector('[data-to="cancelled"]'), null, 'but not cancel'); f.click(f.d.querySelector('#chips [data-pf="paid"]')); assert.equal(f.d.querySelector('[data-to="approved"][data-pay]'), null, 'and cannot reopen a paid one');
  await assert.rejects(m.w.ENT.rpc('enterprise_set_payout_status', { p_assignment_id: 'a2', p_status: 'paid' }), /not allowed to make that change/); const db2 = crewDb(); const o = await pg('shooters.html', { db: db2 }); await until(() => row(o, 'cr1')); await assert.rejects(o.w.ENT.rpc('enterprise_set_payout_status', { p_assignment_id: 'a2', p_status: 'paid' }), /Approve the payout before marking it paid/);
});
test('shooters: exports and access', async () => {
  const p = await pg('shooters.html'); await until(() => row(p, 'cr1')); p.click(p.$('export')); await until(() => p.blobs.length); const rd = i => new Promise(r => { const fr = new p.w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(p.blobs[i]); });
  const csv = await rd(0); assert.match(csv, /^\uFEFF?Name,Role,Works as,Payout,Paid,Phone/); assert.match(csv, /Sam Shooter,photographer,Freelancer,12000,per event,9811111111,s@acme.com,Kochi,candid; drone,yes/);
  p.click(p.$('t-pay')); p.click(p.$('export')); await until(() => p.blobs.length === 2); const pay = await rd(1); assert.match(pay, /Person,Shoot,Date,Role,Amount/); assert.match(pay, /Sam Shooter,Past Engagement/);
  const s = await pg('shooters.html', SHT); await until(() => /does not have access/.test(s.d.body.textContent));
});

/* ----- My Shoots (what a crew member sees) ----- */
test('my shoots: my bookings, my team and my pay, and nothing else', async () => {
  const p = await pg('my-shoots.html', SHT); await until(() => p.d.querySelector('[data-reply]'));
  const k = p.$('kpis').textContent; assert.match(k, /Upcoming1/); assert.match(k, /Needs your reply1/); assert.match(k, /Pay on the way₹24,000/); assert.match(k, /Paid so far₹0/);
  const t = p.$('main').textContent; assert.match(t, /Needs your reply/); for (const s of ['Sharma Wedding', 'Wedding', 'Kochi', '09:00–13:00', 'Your role: photographer', 'With Lee Videographer \\(videographer\\)', '₹12,000']) assert.match(t, new RegExp(s));
  for (const s of ['₹20,000', '₹1,50,000', 'Priya', 'Acme Product Shoot']) assert.ok(!t.includes(s), 'must not show ' + s); assert.match(p.d.querySelector('a[href^="https://www.google.com/maps/search/"]').href, /query=Kochi/);
  assert.ok(!/Past Engagement/.test(t), 'past shoots are tucked away'); p.click(p.$('pastbtn')); assert.match(p.$('main').textContent, /Past Engagement/); assert.deepEqual(p.errors, []);
});
test('my shoots: confirm, decline (with a warning) and change your mind', async () => {
  const p = await pg('my-shoots.html', SHT); await until(() => p.d.querySelector('[data-reply="confirmed"]')); const a1 = () => p.db.tables.enterprise_shoot_assignments.find(a => a.id === 'a1');
  p.click(p.d.querySelector('[data-reply="confirmed"]')); await until(() => a1().status === 'confirmed'); assert.ok(a1().responded_at); assert.ok(p.db.tables.enterprise_notifications.some(n => n.title === 'Sam Shooter confirmed Sharma Wedding' && n.user_id === null), 'the team is told'); await until(() => !/Needs your reply/.test(p.$('main').textContent)); assert.match(p.$('main').textContent, /Upcoming/);
  p.click(p.d.querySelector('[data-reply="declined"]')); await confirmNo(p); assert.equal(a1().status, 'confirmed', 'not declined unless you say so'); p.click(p.d.querySelector('[data-reply="declined"]')); await confirmYes(p); await until(() => a1().status === 'declined'); assert.equal(a1().payout_status, 'cancelled', 'declining cancels the payout');
  await until(() => /You declined/.test(p.$('main').textContent)); p.click(p.d.querySelector('[data-reply="confirmed"]')); await until(() => a1().status === 'confirmed'); assert.equal(a1().payout_status, 'pending', 'changing your mind restores it');
  p.db.tables.enterprise_shoot_assignments.find(a => a.id === 'a1').payout_status = 'paid'; const q = await pg('my-shoots.html', Object.assign({ db: p.db }, SHT)); await until(() => /Sharma Wedding/.test(q.$('main').textContent)); assert.equal(q.d.querySelector('[data-id="a1"]'), null, 'a paid booking can no longer be changed');
  p.db.tables.enterprise_events.find(e => e.id === 'ev1').status = 'cancelled'; const c = await pg('my-shoots.html', Object.assign({ db: p.db }, SHT)); await until(() => /Sharma Wedding/.test(c.$('main').textContent)); assert.match(c.$('main').textContent, /cancelled/); assert.equal(c.d.querySelector('[data-reply]'), null, 'no buttons on a cancelled shoot');
});
test('my shoots: days away, and a login that is not linked yet', async () => {
  const p = await pg('my-shoots.html', SHT); await until(() => p.$('aw-add')); p.click(p.$('aw-add')); assert.ok(toasts(p).some(t => /first day/.test(t))); fill(p, 'aw-from', day(30)); fill(p, 'aw-to', day(28)); p.click(p.$('aw-add')); assert.ok(toasts(p).some(t => /cannot be before/.test(t)));
  fill(p, 'aw-to', day(32)); fill(p, 'aw-why', 'Family'); p.click(p.$('aw-add')); await until(() => p.db.tables.enterprise_crew_unavailability.some(u => u.crew_id === 'cr1')); const u = p.db.tables.enterprise_crew_unavailability.find(x => x.crew_id === 'cr1'); assert.deepEqual([u.from_date, u.to_date, u.reason, u.workspace_id, u.created_by], [day(30), day(32), 'Family', 'w1', 'u-shooter']);
  await until(() => /Family/.test(p.$('main').textContent)); p.click(p.d.querySelector('[data-delaway]')); await until(() => !p.db.tables.enterprise_crew_unavailability.some(x => x.crew_id === 'cr1'));
  const f = await pg('my-shoots.html', FIN); await until(() => /not linked to a crew profile/.test(f.$('main').textContent)); assert.equal(f.$('aw-add'), null);
});

/* ----- wiring: shell, search, alerts, dashboard, leads ----- */
test('shell: search finds shoots and crew, and an alert warns about shoots with nobody booked', async () => {
  const db = crewDb(); db.tables.enterprise_events.push(crewEv('evs', 'Soon Unstaffed', day(3)), crewEv('evt', 'Soon Staffed', day(4))); db.tables.enterprise_shoot_assignments.push(crewAsg('a9', 'evt', 'cr1'));
  const p = await open('enterprise/index.html', { db }); await until(() => p.$('me-role').textContent === 'Owner');
  p.type(p.$('gs'), 'sharma'); await until(() => /Sharma Wedding/.test(p.$('gs-pop').textContent), 2500); assert.match(p.$('gs-pop').textContent, /Shoots/); p.click(p.$('gs-pop').querySelector('[data-go="shoots.html?id=ev1"]')); assert.match(p.$('view').getAttribute('src'), /shoots\.html\?id=ev1&v=\w+$/);
  p.type(p.$('gs'), 'sam shoo'); await until(() => /Sam Shooter/.test(p.$('gs-pop').textContent), 2500); p.click(p.$('gs-pop').querySelector('[data-go="shooters.html?id=cr1"]')); assert.match(p.$('view').getAttribute('src'), /shooters\.html\?id=cr1&v=\w+$/);
  p.click(p.$('bell')); await until(() => /No crew booked for Soon Unstaffed/.test(p.$('bell-list').textContent)); assert.ok(!/Soon Staffed/.test(p.$('bell-list').textContent) && !/Sharma Wedding/.test(p.$('bell-list').textContent), 'only unstaffed shoots in the next 7 days');
  p.click([...p.$('bell-list').querySelectorAll('button')].find(b => /Soon Unstaffed/.test(b.textContent))); assert.match(p.$('view').getAttribute('src'), /shoots\.html\?id=evs&v=\w+$/);
  const f = await open('enterprise/index.html', Object.assign({ db }, FIN)); await until(() => f.$('me-role').textContent === 'Accounts'); f.click(f.$('bell')); await wait(250); assert.ok(!/No crew booked/.test(f.$('bell-list').textContent), 'booking crew is not finance\'s job');
});
test('dashboard and leads: shoots show up, and a won lead can be booked', async () => {
  const d = await pg('dashboard.html'); await until(() => /Sharma Wedding/.test(d.$('events').textContent)); assert.ok(d.$('events').querySelector('[data-go="shoots.html?id=ev1"], a[href*="shoots.html?id=ev1"], button')); assert.ok(!/Arjun Das/.test(d.$('events').textContent), 'real shoots replace the lead list once there are some');
  const n = await open('enterprise/dashboard.html'); await until(() => /Arjun Das/.test(n.$('events').textContent)); const l = await pg('leads.html', { search: '?id=l4' }); await until(() => l.$('d-book')); l.click(l.$('d-book')); assert.equal(l.w.__went, 'shoots.html?new=1&lead=l4');
  const l1 = await pg('leads.html', { search: '?id=l1' }); await until(() => l1.$('dr').classList.contains('open')); assert.equal(l1.$('d-book'), null, 'only won leads can be booked');
});

test('worker: files under /enquiry/ are never treated as a company link', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'cloudflare/company-link-preview-worker.js'), 'utf8').replace('export default', 'return');
  const calls = []; const worker = new Function('fetch', src)(async r => { calls.push(r.url); return new Response('js', { headers: { 'content-type': 'application/javascript' } }); });
  const res = await worker.fetch(new Request('https://sakkhi.co.in/enquiry/form-engine.js'), {});
  assert.equal(await res.text(), 'js'); assert.deepEqual(calls, ['https://sakkhi.co.in/enquiry/form-engine.js']);
});

test('master calendar: shows each shoot with its team and what is still needed', async () => {
  const db = makeDb(seed()); db.tokenOk.add('good'); db.userOf = { good: 'u-owner' };
  db.tables.enterprise_events = [{ id: 'e1', workspace_id: 'w1', title: 'Asha wedding', status: 'booked', event_date: day(0), crew_needed: 3 }];
  const html = fs.readFileSync(path.join(ROOT, 'enterprise/calendar.html'), 'utf8').replace(/<script src=\"assets\/ent\.js[^\"]*\"><\/script>/, () => '<script>' + ENT_JS + '</script>');
  const dom = new JSDOM(html, { url: 'https://sakkhi.co.in/enterprise/calendar.html', runScripts: 'dangerously', beforeParse(w) { w.fetch = db.fetch; w.localStorage.setItem('currentUser', JSON.stringify({ id: 'u-owner', token: 'good' })); } });
  opened.push(dom); const d = dom.window.document;
  await until(() => d.querySelector('[data-id="e1"]'));
  assert.match(d.querySelector('[data-id="e1"]').textContent, /Needs 3 more/);
  d.querySelector('[data-id="e1"]').click(); assert.ok(d.getElementById('assign'));
});

test('quotation: fills from the enquiry, counts the crew, and keeps versions', async () => {
  const p = await pg('quote.html', { search: '?lead=l1' }), { d, db } = p, Qs = () => db.tables.enterprise_quotes; await until(() => d.querySelector('[data-c="0|Candid photo|1"]'));
  assert.equal(d.querySelectorAll('.sec').length, 6, 'one page: no tabs'); assert.equal(d.querySelector('[data-p="name"]').value, 'Priya Nair');
  for (let n = 0; n < 4; n++) p.click(d.querySelector('[data-c="0|Candid photo|1"]'));
  assert.equal(d.querySelector('[data-people="0"]').textContent, '4'); assert.match(p.$('paper').textContent, /Candid photo4/);
  p.type(d.querySelector('[data-p="events.0.venue"]'), 'Taj Kochi'); await until(() => /Taj Kochi/.test(p.$('paper').textContent)); assert.match(d.querySelector('[data-open="0"]').textContent, /Taj Kochi/);
  p.click(d.querySelector('[data-newrole="0"]')); p.type(d.querySelector('[data-rolefor="0"]'), 'Photo booth'); assert.equal(d.querySelector('[data-people="0"]').textContent, '5', 'any other role can be added');
  p.click(d.querySelector('[data-save="1"]')); await until(() => Qs().length === 1); assert.equal(Qs()[0].version, 1); assert.equal(Qs()[0].lead_id, 'l1');
  await until(() => d.querySelector('[data-revise="1"]')); p.click(d.querySelector('[data-revise="1"]')); await until(() => Qs().length === 2 && Qs()[0].status === 'revised'); assert.equal(Qs()[1].version, 2);
  p.click(d.querySelector('[data-list="1"]')); await until(() => /2 versions/.test(p.$('edit').textContent)); assert.match(p.$('edit').textContent, /Priya Nair/); assert.deepEqual(p.errors, []);
});
test('rate card: the price follows the team, a missing price can be added on the spot, and the client never sees the cost', async () => {
  const db = crewDb(); db.tables.enterprise_pricing = [{ workspace_id: 'w1', margin: 25, rates: [{ name: 'Candid photo', cost: 10000, per: 'event' }, { name: 'Wall frame', cost: 8000, per: 'job' }] }];
  const p = await pg('quote.html', { db, search: '?new=1' }), d = p.d; await until(() => d.querySelector('[data-c="0|Candid photo|1"]')); const add = r => p.click(d.querySelector('[data-c="0|' + r + '|1"]'));
  p.type(d.querySelector('[data-p="name"]'), 'Asha'); add('Candid photo'); add('Candid photo'); assert.equal(d.querySelector('[data-p="price"]').value, '25000', '2 x 10,000 + 25%');
  add('LED wall'); assert.match(p.$('pbox').textContent, /LED wall has no price yet/); d.querySelector('[data-mcost="LED wall"]').value = '20000'; p.click(d.querySelector('[data-msave="LED wall"]')); await until(() => d.querySelector('[data-p="price"]').value === '50000');
  assert.equal(db.tables.enterprise_pricing[0].rates.length, 3); p.click(d.querySelector('[data-inc="Wall frame"]')); assert.equal(d.querySelector('[data-p="price"]').value, '60000');
  p.type(d.querySelector('[data-p="price"]'), '65000'); add('Candid photo'); assert.equal(d.querySelector('[data-p="price"]').value, '65000', 'a price typed by hand stays'); await wait(80); assert.match(p.$('paper').textContent, /65,000/); assert.doesNotMatch(p.$('paper').textContent, /profit|costs you/i);
  p.click(d.querySelector('[data-save="1"]')); await until(() => db.tables.enterprise_quotes.length === 1); assert.doesNotMatch(JSON.stringify(db.tables.enterprise_quotes[0].data), /margin|cost/, 'the saved quotation, which the client can read, holds no costs');
});
test('invoices: the new invoice editor shows a live preview of the client link', async () => {
  const p = await invPage(); await until(() => row(p, 'i1')); p.click(p.$('add')); await until(() => p.$('e-client') && p.$('e-pv'));
  fill(p, 'e-client', 'c2'); const it = p.$('e-items'); p.type(it.querySelector('[data-f="description"]'), 'Wedding package'); p.type(it.querySelector('[data-f="rate"]'), '50000');
  assert.match(p.$('e-pv').textContent, /Wedding package/); assert.match(p.$('e-pv').textContent, /50,000/);
});

/* ======================= Production pipelines ======================= */
const TK = o => o.db.tables.enterprise_production_tasks, STG = o => o.db.tables.enterprise_pipeline_stages;
function pipeDb() {
  const db = crewDb(); ['Backup', 'Editing', 'Client review', 'Delivered'].forEach((name, i) => db.tables.enterprise_pipeline_stages.push({ id: 'st' + i, workspace_id: 'w1', pipeline_type: 'photo', name, sort_order: i + 1, is_terminal: i === 3 }));
  const t = (id, title, o) => db.tables.enterprise_production_tasks.push(Object.assign({ id, workspace_id: 'w1', shoot_id: 'ev1', task_type: 'photo', title, stage_id: 'st0', assigned_to: null, due_date: day(5), notes: null, status: 'queued', completed_at: null, created_by: 'u-owner', created_at: iso(-1) }, o));
  t('t1', 'Edited photos'); t('t2', 'Late retouch', { due_date: day(-2), stage_id: 'st1', status: 'in_progress', assigned_to: 'u-fin' }); return db;
}
const act = (p, a) => p.click(p.d.querySelector('#dr-foot [data-a="' + a + '"], #dr-body [data-a="' + a + '"]'));
const dropOn = (p, card, col) => { const e = new p.w.Event('drop', { bubbles: true, cancelable: true }); e.dataTransfer = { getData: () => card }; p.d.querySelector('[data-col="' + col + '"]').dispatchEvent(e); };

test('pipelines: the first work added creates the ready-made stages and lands in the first one', async () => {
  const p = await pg('pipelines.html', { search: '?add=ev1' }); await until(() => p.d.querySelector('[data-w="0"]'));
  act(p, 'create'); await until(() => toasts(p).some(t => /at least one/.test(t))); assert.equal(TK(p).length, 0);
  p.d.querySelector('[data-w="0"]').checked = true; p.d.querySelector('[data-w="5"]').checked = true; act(p, 'create'); await until(() => TK(p).length === 2);
  assert.deepEqual(STG(p).filter(s => s.pipeline_type === 'photo').map(s => s.name), ['Backup', 'Culling', 'Editing', 'Client review', 'Delivered']); assert.equal(STG(p).filter(s => s.is_terminal).length, 2);
  const a = TK(p)[0]; assert.equal(a.title, 'Edited photos'); assert.equal(a.shoot_id, 'ev1'); assert.equal(a.due_date, day(40), '30 days after the shoot'); assert.equal(a.stage_id, STG(p)[0].id); assert.equal(TK(p)[1].task_type, 'album');
  await until(() => /0 of 2 done/.test(p.d.querySelector('[data-shoot="ev1"]').textContent)); assert.deepEqual(p.errors, []);
});
test('pipelines: moving work saves its stage; finishing everything offers to mark the shoot delivered', async () => {
  const p = await pg('pipelines.html', { db: pipeDb(), search: '?type=photo' }); await until(() => p.d.querySelector('[data-task="t2"].late'));
  dropOn(p, 't1', 'st3'); await until(() => TK(p)[0].status === 'complete'); assert.ok(TK(p)[0].completed_at); assert.equal(p.d.querySelector('.e-modal.open'), null, 'other work is still open');
  p.type(p.d.querySelector('[data-mvt="t2"]'), 'st3'); await confirmYes(p); await until(() => p.db.tables.enterprise_events[0].status === 'delivered');
  dropOn(p, 't1', 'st1'); await until(() => TK(p)[0].status === 'in_progress'); assert.equal(TK(p)[0].completed_at, null, 'moving it back reopens it');
});
test('pipelines: a failed move goes back to where it was', async () => {
  const p = await pg('pipelines.html', { db: pipeDb(), search: '?type=photo' }); await until(() => p.d.querySelector('[data-task="t1"]')); p.db.broken = /production_tasks/; dropOn(p, 't1', 'st1');
  await until(() => toasts(p).some(t => /Could not move/.test(t))); assert.ok(p.d.querySelector('[data-col="st0"] [data-task="t1"]'));
});
test('pipelines: people make their own pipeline, and rename, swap, add and remove stages', async () => {
  const p = await pg('pipelines.html', { db: pipeDb() }); await until(() => p.d.querySelector('[data-tab="photo"]')); p.click(p.$('newpipe')); p.$('p-name').value = 'Baby shoots'; p.$('p-stages').value = 'To do\nPrint\nDone'; act(p, 'mkpipe');
  await until(() => p.d.querySelector('[data-tab="Baby shoots"].on')); assert.equal(STG(p).filter(s => s.pipeline_type === 'Baby shoots').length, 3);
  p.click(p.d.querySelector('[data-tab="photo"]')); p.click(p.$('stages')); const n = i => p.d.querySelector('[data-sn="' + i + '"]');
  const put = (i, v) => { n(i).value = v; n(i).dispatchEvent(new p.w.Event('input', { bubbles: true })); };
  put(1, 'Client review'); put(2, 'Editing');                                   // two stages trade names
  p.click(p.d.querySelector('[data-rm="0"]')); act(p, 'addstage'); put(2, 'Printing'); act(p, 'savestages'); await until(() => toasts(p).some(t => /Stages saved/.test(t)));
  const s = STG(p).filter(x => x.pipeline_type === 'photo').sort((a, b) => a.sort_order - b.sort_order); assert.deepEqual(s.map(x => x.name), ['Client review', 'Editing', 'Printing', 'Delivered']); assert.equal(s[0].id, 'st1');
  assert.equal(TK(p)[0].stage_id, 'st1', 'work in the removed stage moved to the first one'); assert.equal(TK(p).length, 2);
});
test('pipelines: before the database update, a custom name explains itself', async () => {
  const db = pipeDb(); db.oldTypes = true; const p = await pg('pipelines.html', { db }); await until(() => p.d.querySelector('[data-tab="photo"]')); p.click(p.$('newpipe')); p.$('p-name').value = 'Baby shoots'; act(p, 'mkpipe'); await until(() => toasts(p).some(t => /pending database update/.test(t)));
});
test('pipelines: an editor sees only their own and open work, and finance and shooters see nothing', async () => {
  const db = pipeDb(); db.tables.enterprise_workspace_members.push({ id: 'm8', workspace_id: 'w1', user_id: 'u-ed', role: 'editor', status: 'active', display_name: 'Eva', email: 'e@acme.com' });
  const p = await pg('pipelines.html', { db, user: 'u-ed', token: 'tok-e' }); await until(() => p.d.querySelector('[data-task="t1"]')); assert.equal(p.d.querySelector('[data-task="t2"]'), null); assert.ok(p.$('addwork').classList.contains('hidden')); assert.match(p.d.querySelector('[data-task="t1"]').textContent, /Sharma Wedding/);
  p.click(p.d.querySelector('[data-task="t1"]')); p.$('t-who').value = 'u-ed'; p.$('t-col').value = 'st2'; act(p, 'save'); await until(() => TK(p)[0].assigned_to === 'u-ed'); assert.equal(TK(p)[0].status, 'review');
  const f = await pg('pipelines.html', FIN); await until(() => /does not have access/.test(f.d.body.textContent));
});

/* ======================= Calendar, money on a shoot, payments ======================= */
test('calendar: a row of dates with shoots first, and everything else one click away', async () => {
  const db = pipeDb(); db.tables.enterprise_events[0].event_date = day(0); db.tables.enterprise_invoices[0].due_date = day(0); db.tables.enterprise_production_tasks[0].due_date = day(0); const p = await pg('calendar.html', { db });
  await until(() => p.d.querySelector('[data-id="ev1"]')); const t = () => p.$('dayv').textContent; assert.ok(p.d.querySelectorAll('.e-strip [data-day]').length >= 28); assert.ok(p.d.querySelector('.e-strip [data-day="' + day(0) + '"]').classList.contains('has'));
  assert.match(t(), /Sharma Wedding/); assert.match(t(), /Also this day: .*1 payment due.*1 delivery due.*1 person away/); assert.ok(!t().includes('₹30,000 due'), 'folded until asked for'); assert.ok(p.d.querySelector('.tl .ev[data-id="ev1"]')); assert.match(p.d.querySelector('.al[data-day="' + day(0) + '"]').textContent, /reminders/); p.click(p.d.querySelector('[data-more]')); for (const s of ['₹30,000 due', 'Edited photos', 'Lee Videographer away']) assert.ok(t().includes(s), s);
  p.type(p.$('cf'), 'cr1'); assert.ok(t().includes('Sharma') && !t().includes('Lee Videographer away')); p.type(p.$('cf'), '');
  p.click(p.d.querySelector('[data-tab="month"]')); assert.ok(p.d.querySelector('.wk [data-open="ev1"]')); p.click(p.d.querySelector('[data-tab="days"]'));
  p.click(p.d.querySelector('#dayv [data-id="ev1"]')); assert.match(p.$('panel').innerHTML, /google\.com\/maps/); assert.match(p.$('panel').innerHTML, /wa\.me\/919811111111/); assert.deepEqual(p.errors, []);
});
test('calendar: a clash asks before booking; a new shoot opens ready for its team', async () => {
  const p = await pg('calendar.html'); await until(() => p.$('add') && !p.$('add').hidden && p.d.querySelector('[data-day]')); p.click(p.$('add')); p.click(p.d.querySelector('[data-save]')); assert.ok(toasts(p).some(t => /shoot name/.test(t)));
  p.$('n-title').value = 'Clash day'; p.$('n-date').value = day(0); p.$('n-need').value = '1'; p.click(p.d.querySelector('[data-save]')); await until(() => p.$('dr-title').textContent === 'Clash day' && p.$('assign'));
  const ev = p.db.tables.enterprise_events.find(e => e.title === 'Clash day'); assert.equal(ev.crew_needed, 1); p.type(p.$('assign'), 'cr2'); await confirmYes(p); await until(() => p.db.tables.enterprise_shoot_assignments.some(a => a.shoot_id === ev.id)); await until(() => /Team full/.test(p.$('panel').textContent));
});
test('shoots: money panel adds up, and an expense changes what is left', async () => {
  const db = pipeDb(); db.tables.enterprise_invoices[0].shoot_id = 'ev1'; const p = await pg('shoots.html', { db, search: '?id=ev1' }); await until(() => p.$('x-add')); const m = () => p.d.querySelector('.mny').textContent;
  assert.match(m(), /Invoiced₹50,000Received₹20,000Crew₹32,000Expenses₹0Left for you₹1,18,000/); assert.match(p.$('dr-body').textContent, /Late retouch/);
  p.click(p.$('x-add')); assert.ok(toasts(p).some(t => /what the expense/.test(t))); p.$('x-desc').value = '<img src=x onerror=alert(1)>'; p.$('x-amt').value = '3000'; p.click(p.$('x-add')); await until(() => /Left for you₹1,15,000/.test(m())); assert.equal(p.d.querySelector('#dr-body img'), null);
  p.type(p.d.querySelector('[data-exst]'), 'rejected'); await until(() => /Left for you₹1,18,000/.test(m())); assert.equal(db.tables.enterprise_shoot_expenses[0].status, 'rejected');
});
test('my shoots: crew send an expense for a confirmed shoot', async () => {
  const db = crewDb(); db.tables.enterprise_shoot_assignments[0].status = 'confirmed'; const p = await pg('my-shoots.html', Object.assign({ db }, SHT)); await until(() => p.d.querySelector('[data-xadd="ev1"]'));
  p.d.querySelector('[data-xd="ev1"]').value = 'Cab'; p.d.querySelector('[data-xa="ev1"]').value = '450'; p.click(p.d.querySelector('[data-xadd="ev1"]')); await until(() => db.tables.enterprise_shoot_expenses.length === 1); const x = db.tables.enterprise_shoot_expenses[0]; assert.equal(x.submitted_by, 'u-shooter'); assert.equal(x.status, undefined, 'the database marks it as waiting for approval');
});
test('invoices: a shoot fills the invoice and stays linked; payments have their own list', async () => {
  const p = await pg('invoices.html', { search: '?new=1&client=c1&shoot=ev1' }); await until(() => p.$('e-shoot')); assert.equal(p.$('e-shoot').value, 'ev1'); assert.equal(p.$('e-items').querySelector('[data-f="rate"]').value, '150000');
  p.click(p.$('e-draft') || [...p.$('dr-foot').querySelectorAll('button')].find(b => /draft/i.test(b.textContent))); await until(() => p.db.tables.enterprise_invoices.some(i => i.shoot_id === 'ev1'));
  const q = await pg('invoices.html', { search: '?view=pay' }); await until(() => /Bank transfer/.test(q.$('main').textContent)); assert.match(q.$('main').textContent, /₹35,000/); q.click(q.d.querySelector('[data-pf="all"]')); assert.match(q.$('main').textContent, /₹55,000/);
});
test('leads: warns when the date already has a shoot', async () => {
  const p = await pg('leads.html', { search: '?id=l1' }); await until(() => p.$('datenote')); assert.match(p.$('datenote').textContent, /No shoot booked/); p.type(p.$('f-date'), day(10)); assert.match(p.$('datenote').textContent, /Already shooting.*Sharma Wedding/);
});

/* ======================= Company settings, team, session, notifications ======================= */
test('company settings: checks, saves and keeps everything else', async () => {
  const p = await pg('account.html'); await until(() => p.$('name')); p.type(p.$('name'), 'Acme Films'); p.type(p.$('email'), 'wrong'); const submit = () => p.$('form').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); submit(); assert.ok(toasts(p).some(t => /email/.test(t)));
  p.type(p.$('email'), 'New@Acme.com'); submit(); await until(() => p.db.tables.enterprise_workspaces[0].name === 'Acme Films'); const w = p.db.tables.enterprise_workspaces[0]; assert.equal(w.email, 'new@acme.com'); assert.equal(w.bank_details.ifsc, 'HDFC0001234'); assert.equal(w.invoice_prefix, 'INV');
  const s = await pg('account.html', SHT); await until(() => s.$('pw')); assert.equal(s.$('save'), null, 'crew only manage their own account');
});
test('my account: password must match, then changes', async () => {
  const p = await pg('account.html', { search: '?tab=me' }); await until(() => p.$('p1')); const go = () => p.$('pw').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); p.$('p1').value = 'longenough1'; p.$('p2').value = 'other'; go(); assert.ok(toasts(p).some(t => /do not match/.test(t))); p.$('p2').value = 'longenough1'; go(); await until(() => p.db.passwordSet === 'longenough1');
});
test('team: invite, change a role and turn access off', async () => {
  const p = await pg('team.html', { search: '?new=1' }); await until(() => p.$('i-email')); p.$('i-name').value = 'Eva'; p.$('i-email').value = 'Eva@Acme.com'; p.click(p.d.querySelector('[data-role="editor"]')); act(p, 'invite'); const M = () => p.db.tables.enterprise_workspace_members; await until(() => M().some(m => m.email === 'eva@acme.com')); const e = M().find(m => m.email === 'eva@acme.com'); assert.equal(e.role, 'editor'); assert.equal(e.status, 'invited');
  p.click(p.d.querySelector('[data-open="m2"]')); act(p, 'off'); await confirmYes(p); await until(() => M().find(m => m.id === 'm2').status === 'disabled');
  p.click(p.d.querySelector('[data-open="m1"]')); assert.equal(p.d.querySelector('[data-a="off"]'), null, 'the owner cannot be locked out'); assert.equal(p.d.querySelector('[data-role-of="m1"]'), null);
});
test('shell: an invitation is only accepted by saying yes', async () => {
  const db = crewDb(); db.tables.enterprise_workspaces.push({ id: 'w2', name: 'Other Studio', currency: 'INR' }); db.tables.enterprise_workspace_members.push({ id: 'inv', workspace_id: 'w2', user_id: null, email: 'o@acme.com', role: 'editor', status: 'invited' }); db.invites = () => db.tables.enterprise_workspace_members.filter(m => m.status === 'invited').map(m => ({ id: m.id, workspace_id: 'w2', workspace: 'Other Studio', role: m.role }));
  const p = await open('enterprise/index.html', { db }); await until(() => p.$('inv-no')); assert.match(p.$('inv-m').textContent, /Other Studio/); p.click(p.$('inv-no')); await until(() => !db.tables.enterprise_workspace_members.some(m => m.id === 'inv'));
});
test('notifications: a problem is shown with a retry, not as an empty list', async () => {
  const db = pipeDb(); db.broken = /enterprise_notifications/; const p = await open('enterprise/index.html', { db }); await until(() => !p.$('bell-err').classList.contains('hidden')); assert.doesNotMatch(p.$('bell-list').textContent, /all caught up/);
  db.broken = null; p.click(p.$('bell-retry')); await until(() => p.$('bell-err').classList.contains('hidden')); assert.match(p.$('bell-list').textContent, /Priya Nair/); assert.match(p.$('bell-list').textContent, /Late retouch/);
});
test('session: a newer login saved by another tab is used without asking for a new one', async () => {
  const p = await pg('leads.html'); await until(() => p.$('main').textContent.includes('Priya')); p.db.tokenOk.delete('good'); p.db.tokenOk.add('from-other-tab'); p.w.navigator.locks || 0;
  const real = p.db.fetch; let refreshes = 0; p.w.fetch = async (u, o) => { if (/auth\/v1\/token/.test(u)) refreshes++; else if (!p.done) { p.done = true; p.w.localStorage.setItem('currentUser', JSON.stringify({ id: 'u-owner', email: 'x', token: 'from-other-tab', refreshToken: 'r9' })); } return real(u, o); };
  assert.equal((await p.w.ENT.sb('enterprise_clients?workspace_id=eq.w1&select=id')).length, 2); assert.equal(refreshes, 0); assert.equal(JSON.parse(p.w.localStorage.getItem('currentUser')).refreshToken, 'r9');
});
test('session: when the login is over it says so once and stops asking', async () => {
  const p = await pg('leads.html'); await until(() => p.$('main').textContent.includes('Priya')); p.db.tokenOk.clear(); p.db.refreshFail = true;
  await assert.rejects(p.w.ENT.sb('enterprise_clients?select=id')); await until(() => /sign in again/i.test(p.d.body.textContent)); const n = p.db.calls.length; await assert.rejects(p.w.ENT.sb('enterprise_clients?select=id')); assert.equal(p.db.calls.length, n, 'no more requests with a dead login');
});

/* ======================= The redesign: workflow, tracking link, rate card, team match ======================= */
const flowDb = () => { const db = pipeDb(), T = db.tables, j = db.project('w1', { title: 'Priya Nair · Wedding', client_id: 'c1', lead_id: 'l1', stage_id: 'w1-s4', share_token: 'ab'.repeat(16) }); T.enterprise_events.forEach(e => { if (e.client_id === 'c1') e.project_id = j.id; }); T.enterprise_invoices[0].project_id = j.id; db.job = j; return db; };
test('workflow: every client is one line from the first step to the last', async () => {
  const db = flowDb(), p = await pg('workflow.html', { db }), d = p.d, J = () => d.querySelector('.rw[data-job="' + db.job.id + '"]'); await until(J); assert.equal(d.querySelectorAll('.st').length, 9); assert.equal(J().querySelectorAll('.dt').length, 9); assert.equal(J().querySelectorAll('.dt.was').length, 4); assert.match(J().textContent, /Step 5 of 9/); assert.match(J().textContent, /Get your client’s approval/);
  p.click(J().querySelector('.dt[data-to="w1-s7"]')); await until(() => db.job.stage_id === 'w1-s7'); assert.equal(J().querySelectorAll('.dt.was').length, 7); await until(() => !p.$('snack').hidden); p.click(p.$('snack').querySelector('button')); await until(() => db.job.stage_id === 'w1-s4');
  p.click(d.querySelector('[data-only="w1-s8"]')); assert.equal(J(), null); assert.match(p.$('main').textContent, /Nobody is at this step/); p.click(d.querySelector('[data-only="w1-s8"]')); assert.ok(J());
  p.click(p.$('add')); const i = d.querySelector('[data-new]'); i.value = 'Tara Rao 98765 43210'; i.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await until(() => [...d.querySelectorAll('.rw .nm')].some(x => x.textContent === 'Tara Rao')); assert.deepEqual(p.errors, []);
});
test('workflow: the board shows each client at their step, moves by hand, and says what to do next', async () => {
  const db = flowDb(), p = await pg('workflow.html', { db, search: '?view=board' }), d = p.d; await until(() => d.querySelector('[data-job]')); assert.equal(d.querySelectorAll('[data-col]').length, 9);
  const c = d.querySelector('[data-job="' + db.job.id + '"]'); assert.equal(c.closest('[data-col]').dataset.col, 'w1-s4'); assert.match(c.textContent, /Get your client’s approval/); assert.match(c.textContent, /₹50,000/);
  const key = (el, k, o) => el.dispatchEvent(new p.w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o))), J = () => d.querySelector('[data-job="' + db.job.id + '"]');
  key(J(), 'ArrowRight', { altKey: true }); await until(() => db.job.stage_id === 'w1-s5'); await until(() => !p.$('snack').hidden); assert.match(p.$('snack').textContent, /moved to Shoot & team/); p.click(p.$('snack').querySelector('button')); await until(() => db.job.stage_id === 'w1-s4');
  p.click(d.querySelector('#view [data-v="line"]')); p.click(J().querySelector('.nxs [data-to]')); await until(() => db.job.stage_id === 'w1-s5'); p.click(d.querySelector('#view [data-v="board"]')); await until(() => d.querySelector('[data-job="' + db.job.id + '"]').closest('[data-col]').dataset.col === 'w1-s5'); assert.deepEqual(p.errors, []);
  const e = await pg('workflow.html', SHT); await until(() => /does not have access/.test(e.d.body.textContent));
});
test('workflow: a job page collects data, delivery links and approval, and controls the client link', async () => {
  const db = flowDb(), T = db.tables, p = await pg('workflow.html', { db, search: '?id=' + db.job.id }), d = p.d; await until(() => d.querySelector('#job .rail')); assert.ok(d.body.classList.contains('full')); assert.match(d.querySelector('#job a[target="_blank"]').href, /\/track\/\?t=(ab){16}$/);
  p.click(d.querySelector('[data-got="a2"]')); await until(() => T.enterprise_shoot_assignments.find(a => a.id === 'a2').data_received_at); await until(() => /Data from 1 of/.test(d.getElementById('job').textContent));
  const dl = d.querySelector('[data-dl]'); p.type(dl, 'http://x'); assert.ok(toasts(p).some(t => /https/.test(t))); p.type(dl, 'https://drive.example/a'); await until(() => T.enterprise_production_tasks.some(t => t.delivery_link === 'https://drive.example/a'));
  p.$('lk-n').value = '<b>Gallery</b>'; p.$('lk-u').value = 'https://g.example/1'; p.click(d.querySelector('[data-a="addlink"]')); await until(() => db.job.links.length === 1); await until(() => /<b>Gallery<\/b>/.test(d.getElementById('job').textContent));
  const sw = d.querySelector('[data-sw="show_payment"]'); sw.checked = false; sw.dispatchEvent(new p.w.Event('change', { bubbles: true })); await until(() => db.job.show_payment === false); p.click(d.querySelector('[data-a="approve"]')); await until(() => db.job.approved_at); assert.deepEqual(p.errors, []);
});
test('workflow: the pipeline is edited as joined boxes, and only changes when it is saved', async () => {
  const db = flowDb(), S = () => db.tables.enterprise_workflow_stages.filter(s => s.workspace_id === 'w1').sort((a, b) => a.sort_order - b.sort_order), p = await pg('workflow.html', { db, search: '?view=board' }), d = p.d; await until(() => d.querySelector('[data-job]')); const cv = p.$('cv'), nm = k => cv.querySelector('[data-nm="' + k + '"]'), boxes = () => cv.querySelectorAll('.nd').length, say = (k, v) => { nm(k).focus(); p.type(nm(k), v); nm(k).blur(); };
  p.click(p.$('edit')); assert.ok(d.body.classList.contains('flow')); assert.equal(boxes(), 9); assert.equal(cv.querySelectorAll('.ln').length, 8); assert.ok([...cv.querySelectorAll('.ln')].every(l => /^M[\d.-]+ /.test(l.getAttribute('d')) && !/NaN/.test(l.getAttribute('d')))); assert.equal(cv.querySelector('[data-pt="w1-s8"]'), null, 'nothing comes after Done');
  say('w1-s0', 'New <b>enquiry</b>'); p.click(cv.querySelector('[data-rm="w1-s4"]')); assert.equal(boxes(), 8); p.click(p.$('fl-undo')); assert.equal(boxes(), 9); p.click(cv.querySelector('[data-rm="w1-s4"]')); p.click(cv.querySelector('[data-eye="w1-s1"]'));
  p.click(cv.querySelector('[data-add="7"]')); const k = d.activeElement.dataset.nm; assert.ok(k); p.click(p.$('fl-save')); assert.ok(toasts(p).some(t => /needs a name/.test(t))); say(k, 'Album design');
  const key = () => cv.querySelector('[data-grip="' + k + '"]').dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); key(); assert.equal(S().map(s => s.name).join('|'), 'Enquiry|Lead|Quotation|Invoice|Client approval|Shoot & team|Data collection|Deliverables|Done', 'nothing is saved yet');
  p.click(p.$('fl-save')); await confirmYes(p); await until(() => !d.body.classList.contains('flow')); assert.deepEqual(S().map(s => s.name), ['New <b>enquiry</b>', 'Lead', 'Quotation', 'Invoice', 'Shoot & team', 'Data collection', 'Album design', 'Deliverables', 'Done']); assert.equal(S()[1].client_visible, true); assert.equal(db.job.stage_id, 'w1-s3', 'clients in a removed step go to the one before it'); assert.equal(d.querySelectorAll('[data-col]').length, 9); assert.equal(d.querySelector('.col header b'), null);
  p.click(p.$('edit')); say('w1-s1', 'Changed'); p.click(p.$('fl-x')); await confirmYes(p); await until(() => !d.body.classList.contains('flow')); assert.equal(S()[1].name, 'Lead'); assert.deepEqual(p.errors, []);
});
test('workflow: clients are added, edited and reordered on the board', async () => {
  const db = flowDb(), p = await pg('workflow.html', { db, search: '?view=board' }), d = p.d, col = id => [...d.querySelectorAll('[data-col="' + id + '"] [data-job]')].map(c => c.querySelector('b').textContent), key = (el, k, o) => el.dispatchEvent(new p.w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o))), L = db.tables.enterprise_leads; await until(() => d.querySelector('[data-job]'));
  const add = async t => { if (!d.querySelector('[data-new]')) p.click(d.querySelector('[data-plus="w1-s2"]')); const i = d.querySelector('[data-new]'); i.value = t; key(i, 'Enter'); await until(() => col('w1-s2').includes(t.replace(/ \d.*/, ''))); }; await add('Tara Rao 98765 43210'); await add('Kabir Sen');
  const lead = L.find(l => l.contact_name === 'Tara Rao'), M = db.tables.enterprise_projects.find(x => x.lead_id === lead.id); assert.equal(lead.contact_phone, '98765 43210'); assert.equal(M.stage_id, 'w1-s2'); const first = col('w1-s2'); assert.equal(first.length, 2);
  const top = db.tables.enterprise_projects.find(x => x.title === first[0]); key(d.querySelector('[data-job="' + top.id + '"]'), 'ArrowDown', { altKey: true }); await until(() => top.position != null); assert.deepEqual(col('w1-s2'), first.slice().reverse());
  p.click(d.querySelector('[data-pen="' + M.id + '"]')); const f = d.querySelector('form[data-edit]'); f.elements.title.value = 'Tara · Wedding'; f.elements.date.value = '2027-05-01'; f.elements.phone.value = '90000 00000'; f.dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); await until(() => M.title === 'Tara · Wedding'); assert.equal(lead.event_date, '2027-05-01'); assert.equal(lead.contact_phone, '90000 00000');
  db.broken = /enterprise_projects/; key(d.querySelector('[data-job="' + M.id + '"]'), 'ArrowRight', { altKey: true }); await until(() => toasts(p).some(t => /Could not save/.test(t))); assert.ok(col('w1-s2').includes('Tara · Wedding'), 'goes back when it could not be saved'); assert.deepEqual(p.errors, []);
});
async function track(db, token) {
  const html = theme(fs.readFileSync(path.join(ROOT, 'track/index.html'), 'utf8')), errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(html, { url: 'https://sakkhi.co.in/track/?t=' + token, runScripts: 'dangerously', virtualConsole: vc, beforeParse(w) { w.fetch = db.fetch; } }); opened.push(dom); return { d: dom.window.document, w: dom.window, errors };
}
test('tracking link: the client sees events, team, payments and delivery, and can approve', async () => {
  const db = flowDb(); db.job.note = '<img src=x onerror=alert(1)>'; db.job.links = [{ label: 'Gallery', url: 'https://g.example/1' }]; db.tables.enterprise_production_tasks[0].delivery_link = 'javascript:alert(1)'; const p = await track(db, 'ab'.repeat(16)), t = () => p.d.getElementById('out').textContent; await until(() => /Hello/.test(t()));
  for (const s of ['Wedding', 'Sam Shooter', '₹20,000', 'paid of ₹50,000', 'Gallery', 'Client approval', 'Happening now', 'Acme Weddings']) assert.ok(t().includes(s), s); assert.equal(p.d.querySelector('.note img'), null); assert.ok(![...p.d.querySelectorAll('a')].some(a => /^javascript/.test(a.href))); assert.doesNotMatch(t(), /12,000/, 'never what the shooter is paid');
  p.d.getElementById('nm').value = 'Priya'; p.d.getElementById('ap').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); await until(() => db.job.approved_by === 'Priya'); await until(() => /Approved by Priya/.test(t())); assert.equal(p.d.getElementById('ap'), null);
  db.job.show_team = false; db.job.show_payment = false; const q = await track(db, 'ab'.repeat(16)); await until(() => /Hello/.test(q.d.getElementById('out').textContent)); assert.doesNotMatch(q.d.getElementById('out').textContent, /Sam Shooter|paid of/);
  db.job.share_on = false; const g = await track(db, 'ab'.repeat(16)); await until(() => /not available/.test(g.d.getElementById('out').textContent)); const b = await track(db, 'nope'); assert.match(b.d.getElementById('out').textContent, /not available/); assert.deepEqual(p.errors, []);
});
test('invoices: a paid invoice books its dates in Shoots', async () => {
  const db = pipeDb(), i = db.tables.enterprise_invoices[0], had = db.tables.enterprise_events.length; Object.assign(i, { status: 'issued', events: [{ name: 'Haldi', date: day(20), venue: 'Kochi', crew: { 'Candid photo': 2 } }, { name: 'No date yet' }] }); const p = await pg('invoices.html', { db, search: '?id=' + i.id }); await until(() => p.$('a-pay')); p.click(p.$('a-pay')); await until(() => p.$('p-amt'));
  p.$('p-amt').value = '1000'; p.click(p.$('p-save')); await until(() => db.tables.enterprise_events.length === had + 1); const e = db.tables.enterprise_events[had]; assert.equal(e.event_date, day(20)); assert.equal(e.crew_needed, 2); assert.equal(e.location, 'Kochi');
});
test('team: someone who already uses Sakkhi joins at once, and their role can be changed from the list', async () => {
  const db = makeDb(seed()); db.logins = { 'eva@acme.com': 'u-eva' }; const p = await pg('team.html', { db, search: '?new=1' }), M = () => db.tables.enterprise_workspace_members.find(m => m.email === 'eva@acme.com'); await until(() => p.$('i-email')); p.$('i-name').value = 'Eva'; p.$('i-email').value = 'Eva@Acme.com'; p.click(p.d.querySelector('[data-role="shooter"]')); act(p, 'invite');
  await until(() => M()); assert.equal(M().status, 'active'); await until(() => toasts(p).some(t => /already uses Sakkhi/.test(t))); await until(() => p.d.querySelector('[data-role-of="' + M().id + '"]')); p.type(p.d.querySelector('[data-role-of="' + M().id + '"]'), 'editor'); await until(() => M().role === 'editor');
});
test('shooters: a company can add its own role and its own kind of worker', async () => {
  const p = await pg('shooters.html'), d = p.d; await until(() => row(p, 'cr1')); p.click(p.$('add')); p.$('p-name').value = 'Nila'; p.click(d.querySelector('[data-pick="p-role"] [data-own]')); p.type(d.querySelector('[data-typed="p-role"]'), 'Makeup artist'); p.click(d.querySelector('[data-pick="p-type"] [data-own]')); p.type(d.querySelector('[data-typed="p-type"]'), 'Intern'); p.click(p.$('p-save'));
  await until(() => p.db.tables.enterprise_crew.length === 4); const c = p.db.tables.enterprise_crew[3]; assert.equal(c.role, 'Makeup artist'); assert.equal(c.employment_type, 'Intern'); await until(() => d.querySelector('#chips [data-ty="Intern"]'));
});
test('company settings: Instagram is tidied, and the rate card is saved with the profit', async () => {
  const db = crewDb(), p = await pg('account.html', { db }), d = p.d, submit = () => p.$('form').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); db.tables.enterprise_workspaces[0].instagram = null; await until(() => p.$('instagram'));
  p.type(p.$('instagram'), 'https://www.instagram.com/acme.weddings/?hl=en'); assert.match(p.$('pv').innerHTML, /instagram\.com\/acme\.weddings"/); submit(); await until(() => db.tables.enterprise_workspaces[0].instagram === 'acme.weddings' || toasts(p).some(t => /saved/.test(t)));
  p.click(d.querySelector('[data-tab="rates"]')); await until(() => d.querySelector('[data-avg]')); p.click(d.querySelector('[data-margin="30"]')); p.type(d.querySelector('[data-r="0.cost"]'), '10000'); assert.equal(d.querySelector('[data-sell="0"]').textContent, '₹13,000'); p.click(d.querySelector('[data-avg]')); submit();
  await until(() => db.tables.enterprise_pricing.length === 1); const r = db.tables.enterprise_pricing[0]; assert.equal(r.margin, 30); assert.equal(r.rates.length, 2, 'lines without a price are not saved'); assert.equal(r.rates[0].cost, 10000); await until(() => toasts(p).some(t => /Rate card saved/.test(t))); assert.deepEqual(p.errors, []);
});
test('leads: a budget nobody typed is left empty', async () => {
  const db = makeDb(seed()); db.tables.enterprise_leads[0].budget = 999999999; const p = await pg('leads.html', { db }); await until(() => p.d.querySelector('[data-id="l1"],[data-row="l1"]')); assert.doesNotMatch(p.d.body.textContent, /99,99,99,999|No budget/);
});

for (const file of ['app/index.html', 'deep_analysis/index.html']) test('session: ' + file + ' shares one login with the Enterprise pages', async () => {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8'), i = src.indexOf('    async function refreshSupabaseSession()'), body = src.slice(i, src.indexOf('\n    }\n', i) + 7);
  const make = (stored, reply) => { const box = v => { const m = v ? { currentUser: JSON.stringify(v) } : {}; return { getItem: k => m[k] || null, setItem: (k, x) => { m[k] = x; } }; }, L = box(stored), calls = [], me = { id: 'u', token: 'old', refreshToken: 'r1' }; let q = Promise.resolve();
    const nav = { locks: { request: (n, f) => { assert.equal(n, 'sakkhi-session'); return q = q.then(f, f); } } }, run = new Function('currentUser', 'localStorage', 'sessionStorage', 'navigator', 'fetch', 'SUPABASE_URL', 'SUPABASE_KEY', body + ';return refreshSupabaseSession;')(me, L, box(), nav, async (u, o) => { calls.push(JSON.parse(o.body).refresh_token); return reply(L); }, 'x', 'k'); return { run, me, calls, L }; };
  const good = () => ({ ok: true, status: 200, json: async () => ({ access_token: 'new', refresh_token: 'r2' }) }), bad = s => () => ({ ok: false, status: s, json: async () => ({}) });
  const a = make({ id: 'u', token: 'old', refreshToken: 'r1' }, good); assert.deepEqual(await Promise.all([a.run(), a.run()]), [true, true]); assert.deepEqual(a.calls, ['r1'], 'a one-time token is only sent once'); assert.equal(JSON.parse(a.L.getItem('currentUser')).token, 'new');
  const b = make({ id: 'u', token: 'fresh', refreshToken: 'r9' }, good); assert.equal(await b.run(), true); assert.deepEqual(b.calls, []); assert.equal(b.me.token, 'fresh', 'picks up what another tab renewed');
  assert.equal(await make({ id: 'u', token: 'old', refreshToken: 'r1' }, bad(400)).run(), false); assert.equal(await make({ id: 'u', token: 'old', refreshToken: 'r1' }, bad(503)).run(), null, 'a busy server does not sign anyone out'); assert.equal(await make({ id: 'u', token: 'old', refreshToken: 'r1' }, () => { throw new Error('offline'); }).run(), null);
});

/* ======================= Data Collection ======================= */
test('data: each shooter’s data gets a place, which marks it received', async () => {
  const db = flowDb(), T = db.tables, R = T.enterprise_data_records, p = await pg('data.html', { db }), d = p.d, sh = () => d.querySelector('[data-shoot="ev3"]'); await until(sh); assert.equal(d.querySelector('[data-shoot="ev1"]'), null, 'a shoot still to come is not listed'); assert.match(sh().textContent, /0 of 2 saved/);
  const save = () => p.$('f').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })), open = s => { p.click(d.querySelector(s)); assert.ok(p.$('dr').classList.contains('open')); };
  open('[data-asg="a2"]'); assert.equal(p.$('f-who').value, 'a2'); save(); assert.ok(toasts(p).some(t => /where it is saved/.test(t))); assert.equal(R.length, 0);
  p.$('f-place').value = '<b>Disk 3</b>'; p.$('f-backup').value = '<B>disk 3</B>'; save(); assert.ok(toasts(p).some(t => /different place/.test(t))); p.$('f-backup').value = 'Disk 5'; p.$('f-folder').value = 'https://drive.example/a'; p.click(d.querySelector('[data-kind="Photos"]')); p.click(d.querySelector('[data-kind="Drone"]')); save();
  await until(() => /1 of 2 saved/.test(sh().textContent)); assert.equal(R[0].kind, 'Photos, Drone'); assert.equal(R[0].assignment_id, 'a2'); assert.ok(T.enterprise_shoot_assignments.find(a => a.id === 'a2').data_received_at); assert.match(sh().textContent, /<b>Disk 3<\/b>/); assert.equal(sh().querySelector('.pl a').href, 'https://drive.example/a');
  open('[data-asg="a3"]'); p.click(d.querySelector('[data-use="f-place"][data-v="Disk 5"]')); assert.equal(p.$('f-place').value, 'Disk 5'); save(); await until(() => /All saved/.test(sh().textContent)); assert.match(sh().textContent, /No second copy/);
  open('[data-add="ev3"]'); p.type(p.$('f-who'), ''); p.$('f-place').value = 'NAS'; save(); assert.ok(toasts(p).some(t => /whose data/.test(t))); p.$('f-name').value = 'Rented drone'; save(); await until(() => R.length === 3); assert.equal(R[2].assignment_id, null); await until(() => /Rented drone/.test(sh().textContent));
  p.type(p.$('at'), 'NAS'); assert.equal(sh().querySelectorAll('[data-rec]').length, 1); p.type(p.$('at'), 'Disk 5'); assert.equal(sh().querySelectorAll('[data-rec]').length, 2); p.type(p.$('at'), '');
  open('[data-edit="' + R[0].id + '"]'); assert.equal(p.$('f-place').value, '<b>Disk 3</b>'); p.click(d.querySelector('[data-del]')); await confirmYes(p); await until(() => R.length === 2); await until(() => T.enterprise_shoot_assignments.find(a => a.id === 'a2').data_received_at === null); assert.deepEqual(p.errors, []);
  const w = await pg('workflow.html', { db, search: '?id=' + db.job.id }); await until(() => /saved in Disk 5/.test(w.$('job').textContent)); assert.ok(w.d.querySelector('[data-go="data.html?shoot=ev3"]'));
});
test('data: accounts can look but not change, and shooters cannot open it', async () => {
  const p = await pg('data.html', FIN); await until(() => p.d.querySelector('[data-shoot]')); assert.equal(p.d.querySelector('[data-asg],[data-add]'), null);
  const e = await pg('data.html', SHT); await until(() => /does not have access/.test(e.d.body.textContent));
});

/* ======================= Hard drives and equipment ======================= */
const gsave = p => p.d.querySelector('.gd-form').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })), gopen = p => !!p.$('gd') && p.$('gd').classList.contains('open');
test('data: with no shoots and no drives the page shows an example and how to start', async () => {
  const db = crewDb(), T = db.tables; T.enterprise_events.length = 0; const p = await pg('data.html', { db }), d = p.d; await until(() => d.querySelectorAll('.gd-demo').length === 2);
  assert.match(p.$('main').textContent, /Example.*Priya and Karthik wedding.*2 of 3 saved.*Not collected yet/s); assert.ok(p.$('main').querySelector('[inert] .sh')); assert.ok(p.$('main').querySelector('[data-page="shoots.html?new=1"]')); assert.match(p.$('drv').textContent, /Travel SSD/); assert.equal(p.$('at').style.display, 'none', 'example drives are not real choices');
  T.enterprise_events.push(crewEv('evn', 'Next Wedding', day(5))); const u = await pg('data.html', { db }); await until(() => /Coming up:.*Next Wedding/s.test(u.$('main').textContent)); assert.deepEqual(p.errors.concat(u.errors), []);
  const f = await pg('data.html', Object.assign({}, FIN, { db: Object.assign(crewDb()) })); await until(() => f.d.querySelector('.gd-demo')); assert.equal(f.d.querySelector('[data-newdrive]'), null, 'accounts cannot add');
});
test('data: add a drive, see what is on it, rename it, give it out and get it back', async () => {
  const db = flowDb(), T = db.tables, E = T.enterprise_equipment; T.enterprise_data_records.push({ id: 'r1', workspace_id: 'w1', event_id: 'ev3', assignment_id: 'a2', who: 'Lee', place: 'disk 1', size: '500 GB', backup: 'NAS' }, { id: 'r2', workspace_id: 'w1', event_id: 'ev3', assignment_id: 'a3', who: 'Sam', place: 'Google Drive' });
  const p = await pg('data.html', { db }), d = p.d; await until(() => d.querySelector('#drv [data-newdrive]')); p.click(d.querySelector('[data-newdrive]')); assert.ok(gopen(p)); gsave(p); assert.ok(toasts(p).some(t => /Write a name/.test(t)));
  p.$('g-name').value = '<i>Disk 1</i>'; p.$('g-cap').value = 'big'; gsave(p); assert.ok(toasts(p).some(t => /like 2 TB/.test(t))); p.$('g-name').value = 'Disk 1'; p.click(d.querySelector('[data-fill="g-cap"][data-v="2 TB"]')); gsave(p); await until(() => !d.querySelector('#drv .gd-demo')); assert.equal(E[0].capacity_gb, 2000); assert.equal(E[0].kind, 'drive');
  const c = () => d.querySelector('.gd-d').textContent; assert.match(c(), /1\.5 TB free/); assert.match(c(), /1 shoot/); assert.deepEqual([...d.querySelectorAll('.more [data-newdrive]')].map(b => b.dataset.newdrive), ['NAS'], 'places that are not drives are not offered');
  p.click(d.querySelector('.more [data-newdrive="NAS"]')); assert.equal(p.$('g-name').value, 'NAS'); p.$('g-name').value = 'DISK 1'; gsave(p); await until(() => toasts(p).some(t => /already have a drive/.test(t))); p.click(d.querySelector('#gd [data-x]')); assert.ok(!gopen(p));
  p.click(d.querySelector('[data-drive="Disk 1"]')); assert.equal(p.$('at').value, 'Disk 1'); assert.equal(d.querySelectorAll('[data-rec]').length, 1); p.click(d.querySelector('[data-drive="Disk 1"]')); assert.equal(p.$('at').value, '');
  p.click(d.querySelector('[data-gear]')); p.$('g-name').value = 'Red disk'; p.$('g-used').value = '3 TB'; gsave(p); assert.ok(toasts(p).some(t => /more than the size/.test(t))); p.$('g-used').value = '1.9 TB'; gsave(p); await until(() => /Red disk/.test(c())); assert.equal(T.enterprise_data_records[0].place, 'Red disk'); assert.match(c(), /100 GB free/); assert.match(c(), /1 shoot/);
  p.click(d.querySelector('[data-give]')); await until(() => gopen(p)); gsave(p); assert.ok(toasts(p).some(t => /who is taking/.test(t))); p.click(d.querySelector('[data-fill="g-who"]')); const who = p.$('g-who').value; p.$('g-due').value = day(3); gsave(p); await until(() => c().includes('With ' + who)); assert.match(c(), /back by/);
  p.click(d.querySelector('[data-back]')); await until(() => /In the studio/.test(c())); assert.equal(T.enterprise_equipment_moves.length, 2); p.click(d.querySelector('[data-gear]')); await until(() => /Given to.*|Came back/.test((p.$('g-hist') || {}).textContent)); assert.deepEqual(p.errors, []);
});
test('equipment: example first, then add, sort by kind, search, stickers and delete', async () => {
  const db = crewDb(), T = db.tables, E = T.enterprise_equipment, p = await pg('equipment.html', { db }), d = p.d; await until(() => d.querySelector('.gd-demo [data-new]')); assert.ok(p.$('bar').classList.contains('hidden')); assert.equal(d.querySelectorAll('[inert] .gd-c').length, 6);
  p.click(d.querySelector('.gd-demo [data-new]')); const on = () => p.$('g-kind').querySelector('.on').dataset.kind; for (const [n, k] of [['Canon R5', 'camera'], ['Sigma 85mm', 'lens'], ['Samsung T7 SSD', 'drive'], ['SD card 128', 'card'], ['DJI Air 3', 'drone'], ['Godox light stand', 'support'], ['NP-FZ100', 'battery'], ['Table', 'other']]) { p.type(p.$('g-name'), n); assert.equal(on(), k, n); }
  p.click(d.querySelector('[data-kind="bag"]')); p.type(p.$('g-name'), 'Canon <b>R5</b>'); assert.equal(on(), 'bag', 'a kind you chose stays'); p.click(d.querySelector('[data-kind="camera"]')); p.$('g-serial').value = '77'; p.$('g-place').value = 'Shelf 2'; gsave(p); await until(() => !d.querySelector('.gd-demo')); assert.equal(E[0].capacity_gb, null); assert.match(d.querySelector('[data-item]').textContent, /Canon <b>R5<\/b>.*SN 77.*Shelf 2/s);
  E.push({ id: 'z1', workspace_id: 'w1', kind: 'drive', name: 'Disk 1', tag: 'ABC234', capacity_gb: 1000, status: 'ok' }, { id: 'z2', workspace_id: 'w1', kind: 'lens', name: 'Old lens', tag: 'ABC235', status: 'ok', holder: 'Sam', due_back: day(-2), held_since: iso(-9) });
  const q = await pg('equipment.html', { db, search: '?tag=abc234' }); await until(() => gopen(q)); assert.match(q.$('gd').textContent, /Disk 1.*Sticker ABC234.*In the studio/s, 'a scanned sticker opens the item'); q.click(q.d.querySelector('[data-v="change"]')); assert.equal(q.$('g-name').value, 'Disk 1'); assert.equal(q.$('g-tag').value, 'ABC234'); q.click(q.d.querySelector('#gd [data-x]')); await until(() => q.d.querySelectorAll('[data-item]').length === 3); assert.match(q.d.querySelector('[data-item]').textContent, /Old lens.*was due/s, 'late ones first');
  q.click(q.d.querySelector('[data-tab="out"]')); assert.equal(q.d.querySelectorAll('[data-item]').length, 1); q.click(q.d.querySelector('[data-tab="all"]')); q.type(q.$('kd'), 'drive'); assert.equal(q.d.querySelectorAll('[data-item]').length, 1); q.click(q.$('csv')); assert.equal(q.blobs.length, 1);
  q.w.eval(fs.readFileSync(path.join(ROOT, 'enterprise/assets/qrcode.js'), 'utf8')); let printed = 0; q.w.print = () => printed++; q.click(q.d.querySelector('[data-qr="z1"]')); await until(() => q.d.querySelector('.st-pv .q svg')); gsave(q); await until(() => printed === 1); assert.match(q.$('st-print').textContent, /ABC234.*Acme Weddings/s); assert.ok(q.$('st-print').querySelector('.hi'));
  q.click(q.d.querySelector('#gd [data-x]')); q.click(q.d.querySelector('[data-gear="z1"]')); q.click(q.d.querySelector('[data-del]')); await confirmYes(q); await until(() => E.length === 2); assert.deepEqual(p.errors.concat(q.errors), []);
  const x = await pg('equipment.html', { db, search: '?tag=NOPE22' }); await until(() => toasts(x).some(t => /not from your company/.test(t)));
});
test('equipment: accounts can look but not change, and shooters cannot open it', async () => {
  const db = crewDb(); db.tables.enterprise_equipment.push({ id: 'z1', workspace_id: 'w1', kind: 'camera', name: 'R5', tag: 'ABC234', status: 'ok' });
  const p = await pg('equipment.html', Object.assign({}, FIN, { db })); await until(() => p.d.querySelector('[data-item]')); assert.equal(p.d.querySelector('[data-give],[data-gear]'), null); assert.ok(p.$('add').classList.contains('hidden'));
  const e = await pg('equipment.html', SHT); await until(() => /does not have access/.test(e.d.body.textContent));
});

test('equipment: print new stickers with your own name, scan one, and put it on new or existing equipment', async () => {
  const db = crewDb(), T = db.tables, E = T.enterprise_equipment; E.push({ id: 'z1', workspace_id: 'w1', kind: 'camera', name: 'R5', tag: 'ABC234', status: 'ok' });
  const p = await pg('equipment.html', { db }), d = p.d; await until(() => d.querySelector('[data-item]')); p.w.eval(fs.readFileSync(path.join(ROOT, 'enterprise/assets/qrcode.js'), 'utf8')); let printed = 0; p.w.print = () => printed++;
  p.click(p.$('print')); await until(() => d.querySelector('.st-pv .st')); assert.match(d.querySelector('.st-pv').textContent, /Acme Weddings/); p.type(p.$('k-name'), 'Acme <gear>'); assert.match(d.querySelector('.st-pv .st span').textContent, /^Acme <gear>$/); p.click(d.querySelector('[data-look="black"]')); assert.ok(d.querySelector('.st-pv .st-black'));
  p.$('k-count').value = '500'; gsave(p); assert.ok(toasts(p).some(t => /1 to 200/.test(t))); p.$('k-count').value = '3'; p.$('k-con').checked = false; gsave(p); await until(() => printed === 1); assert.equal(T.enterprise_stickers.length, 3); assert.equal(d.querySelectorAll('#st-print .st').length, 3); assert.deepEqual([T.enterprise_sticker_settings[0].label, T.enterprise_sticker_settings[0].style, T.enterprise_sticker_settings[0].contact], ['Acme <gear>', 'black', false]);
  gsave(p); await until(() => printed === 2); assert.equal(T.enterprise_stickers.length, 3, 'printing again does not make more'); p.click(d.querySelector('#gd [data-x]'));
  const [c1, c2] = T.enterprise_stickers.map(x => x.code), scan = c => { p.click(p.$('scan')); type(c); }, type = c => { p.$('sc-c').value = c; p.$('sc-f').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); };
  scan('NOPE22'); assert.match(p.$('sc-s').textContent, /not from your company/); type('hello'); assert.match(p.$('sc-s').textContent, /not an equipment sticker/); type(c1.toLowerCase()); assert.ok(!d.querySelector('.sc.open')); assert.match(p.$('gd').textContent, /What is this sticker on/);
  p.click(d.querySelector('[data-add]')); assert.equal(p.$('g-tag').value, c1); p.type(p.$('g-name'), 'Godox flash'); gsave(p); await until(() => E.length === 2); assert.equal(E[1].tag, c1); await until(() => d.querySelectorAll('[data-item]').length === 2);
  scan(c2); p.click(d.querySelector('#k-list [data-id="z1"]')); await until(() => E[0].tag === c2); await until(() => toasts(p).some(t => /is now on R5/.test(t))); assert.equal(p.w.STK.read('https://sakkhi.co.in/gear/?t=' + c1), c1); assert.equal(p.w.STK.read('https://example.com/?t=toolong1'), null); assert.deepEqual(p.errors, []);
});
test('equipment: assign a kit to someone in the team, by choosing and by scanning', async () => {
  const db = crewDb(), T = db.tables, E = T.enterprise_equipment, it = (id, name, tag, o) => E.push(Object.assign({ id, workspace_id: 'w1', kind: 'camera', name, tag, status: 'ok' }, o)); it('z1', 'R5', 'AAAAA2'); it('z2', '85mm', 'AAAAA3'); it('z3', 'Drone', 'AAAAA4', { status: 'repair' }); it('z4', 'Mic', 'AAAAA5', { holder: 'Zed' });
  const p = await pg('equipment.html', { db }), d = p.d; await until(() => d.querySelector('[data-item]')); p.click(p.$('give')); assert.match(p.$('gd').textContent, /Your team.*Sam Shooter/s); assert.equal(d.querySelectorAll('#g-list input').length, 2, 'only what is free'); gsave(p); assert.ok(toasts(p).some(t => /who is taking/.test(t)));
  p.click(d.querySelector('[data-fill="g-who"][data-v="Sam Shooter"]')); gsave(p); assert.ok(toasts(p).some(t => /what they are taking/.test(t))); const b = d.querySelector('#g-list [data-id="z1"]'); b.checked = true; b.dispatchEvent(new p.w.Event('change', { bubbles: true }));
  p.click(d.querySelector('#gd [data-scan]')); const type = c => { p.$('sc-c').value = c; p.$('sc-f').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); }, say = () => p.$('sc-s').textContent; type('AAAAA5'); assert.match(say(), /already with Zed/); type('AAAAA4'); assert.match(say(), /in repair/); type('AAAAA2'); assert.match(say(), /already chosen/); type('AAAAA3'); assert.match(say(), /85mm added/); p.click(p.$('sc-x')); assert.match(p.$('g-ok').textContent, /Assign 2 items/);
  gsave(p); await until(() => E.filter(i => i.holder === 'Sam Shooter').length === 2); assert.equal(T.enterprise_equipment_moves.length, 2); await until(() => d.querySelectorAll('[data-back]').length === 3); assert.deepEqual(p.errors, []);
});
test('sticker page: anyone who scans sees which company owns it, and how to reach them if allowed', async () => {
  const db = crewDb(), T = db.tables; T.enterprise_equipment.push({ id: 'z1', workspace_id: 'w1', kind: 'camera', name: '<i>R5</i>', tag: 'AAAAA2', status: 'lost', holder: 'Sam', place: 'Locker' }); T.enterprise_stickers.push({ code: 'BBBBB2', workspace_id: 'w1' });
  const go = async (t, user) => { const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message)); const dom = new JSDOM(theme(fs.readFileSync(path.join(ROOT, 'gear/index.html'), 'utf8')), { url: 'https://sakkhi.co.in/gear/?t=' + t, runScripts: 'dangerously', virtualConsole: vc, beforeParse(w) { w.fetch = db.fetch; if (user) w.localStorage.setItem('currentUser', '{}'); } }); opened.push(dom); const o = dom.window.document.getElementById('out'); await until(() => !/Looking up/.test(o.textContent)); assert.deepEqual(errors, []); return o; };
  const a = await go('aaaaa2'); assert.match(a.textContent, /This belongs to.*Acme Weddings.*reported lost.*<i>R5<\/i>.*Camera.*Call/s); assert.doesNotMatch(a.textContent, /Sam|Locker|work here/); assert.equal(a.querySelector('.btn.p').getAttribute('href'), 'tel:+919876543210');
  const b = await go('BBBBB2', true); assert.match(b.textContent, /Not put on any equipment yet.*Say what this sticker is on/s); assert.ok(b.querySelector('a[href="/enterprise/#equipment.html?tag=BBBBB2"]')); T.enterprise_sticker_settings.push({ workspace_id: 'w1', contact: false }); const c = await go('AAAAA2'); assert.equal(c.querySelector('.btn'), null); assert.match(c.textContent, /return it to Acme Weddings/);
  assert.match((await go('CCCCC2')).textContent, /Sticker not found/); assert.match((await go('x')).textContent, /not complete/);
});

/* ======================= Company logo ======================= */
test('company logo: kept in the company’s own folder, and removed when it is no longer used', async () => {
  const db = crewDb(), w = db.tables.enterprise_workspaces[0], p = await pg('account.html', { db }), d = p.d; await until(() => p.$('lg-up')); assert.equal(p.$('lg-rm'), null); assert.equal(p.$('logo_url'), null, 'the logo link is not shown');
  const url = await p.w.ENT.putLogo('w1', new p.w.Blob(['x'], { type: 'image/png' })); assert.match(url, /^https:\/\/[a-z]+\.supabase\.co\/storage\/v1\/object\/public\/company-logos\/w1\/[a-z0-9]+\.png$/); assert.deepEqual(db.files[0], ['POST', 'company-logos/' + url.split('company-logos/')[1]]);
  w.logo_url = url; const q = await pg('account.html', { db }); await until(() => q.$('lg-rm')); q.click(q.$('lg-rm')); await confirmYes(q); await until(() => w.logo_url === null); await until(() => db.files.some(f => f[0] === 'DELETE' && url.endsWith(f[1]))); await until(() => !q.$('lg-rm'));
  await q.w.ENT.dropLogo('https://elsewhere.example/a.png'); assert.equal(db.files.length, 2, 'pictures kept elsewhere are left alone'); db.noFiles = true; await assert.rejects(p.w.ENT.putLogo('w1', new p.w.Blob(['x'], { type: 'image/png' }))); assert.deepEqual(q.errors, []);
  const f = await pg('account.html', FIN); await until(() => f.$('name')); assert.equal(f.$('lg-up'), null, 'only owners and admins change the logo');
});

test('company logo: a saved Instagram link brings its profile picture, but never over an uploaded logo', async () => {
  const LOGO = 'https://x.supabase.co/storage/v1/object/public/company-logos/w1/', setup = o => { const db = crewDb(); Object.assign(db.tables.enterprise_workspaces[0], { instagram: null }, o); return db; }, save = p => p.$('form').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
  const db = setup(), p = await pg('account.html', { db }); await until(() => p.$('instagram')); assert.equal(p.$('lg-ig'), null); db.igPicture = LOGO + 'ig-1.jpg'; p.type(p.$('instagram'), 'https://www.instagram.com/acme.weddings/?hl=en'); save(p);
  await until(() => toasts(p).some(t => /now your logo/.test(t))); assert.deepEqual(db.igAsked, [['acme.weddings', false]]); assert.equal(p.$('logo').querySelector('img').src, LOGO + 'ig-1.jpg'); assert.ok(p.$('lg-ig')); assert.ok(![...p.d.querySelectorAll('input,textarea')].some(x => /company-logos/.test(x.value)) && !/company-logos|supabase/.test(p.$('form').textContent), 'the storage link is never shown'); assert.equal(p.$('bar').hidden, true, 'nothing is left unsaved');
  p.click(p.$('lg-rm')); await confirmYes(p); await until(() => !p.$('lg-rm')); p.type(p.$('phone'), '90000 00000'); save(p); await until(() => db.tables.enterprise_workspaces[0].phone === '90000 00000'); await new Promise(r => setTimeout(r, 30)); assert.equal(db.igAsked.length, 1, 'a removed logo stays removed'); assert.deepEqual(p.errors, []);
  const own = setup({ logo_url: LOGO + 'abc.png' }), q = await pg('account.html', { db: own }); await until(() => q.$('instagram')); q.type(q.$('instagram'), 'acme'); save(q); await until(() => own.tables.enterprise_workspaces[0].instagram === 'acme'); await until(() => q.$('lg-ig')); assert.equal(own.igAsked, undefined, 'an uploaded logo is kept'); q.click(q.$('lg-ig')); await confirmYes(q); await until(() => own.igAsked); assert.deepEqual(own.igAsked, [['acme', true]]); await until(() => toasts(q).some(t => /Could not find a picture for @acme/.test(t))); assert.equal(own.tables.enterprise_workspaces[0].logo_url, LOGO + 'abc.png');
  const old = setup({ instagram: 'acme' }); old.igPicture = LOGO + 'ig-2.jpg'; const o = await pg('account.html', { db: old }); await until(() => o.$('logo').querySelector('img')); assert.equal(old.igAsked.length, 1, 'companies that already gave their Instagram get it too');
});
test('company logo: only a real profile picture from the right account is used', async () => {
  const { findPicture, cleanHandle } = await import(require('url').pathToFileURL(path.join(ROOT, 'supabase/functions/instagram-logo/picture.ts')).href), pg_ = (t, i) => '<meta property="og:image" content="' + i + '" /><meta property="og:title" content="' + t + '" />', ok = 'https://scontent-iad3-1.cdninstagram.com/v/a.jpg?x=1&amp;y=2';
  assert.equal(findPicture(pg_('Acme (&#064;Acme.Weddings) &#x2022; Instagram', ok), 'acme.weddings'), 'https://scontent-iad3-1.cdninstagram.com/v/a.jpg?x=1&y=2'); assert.equal(findPicture(pg_('Login • Instagram', ok), 'acme'), null); assert.equal(findPicture(pg_('A (@other)', ok), 'acme'), null); assert.equal(findPicture('<html></html>', 'acme'), null);
  for (const bad of ['http://scontent.cdninstagram.com/a.jpg', 'https://evil.example/a.jpg', 'https://cdninstagram.com.evil.example/a.jpg', 'https://scontent.cdninstagram.com/44884218_345707102882519_2446069589734326272_n.jpg', 'x']) assert.equal(findPicture(pg_('A (@acme)', bad), 'acme'), null, bad);
  assert.equal(cleanHandle('Acme.W'), 'acme.w'); assert.equal(cleanHandle('../x'), '');
});

test('company logo: the embed page gives the picture of the account itself, not of someone tagged in a post', async () => {
  const { findEmbedPicture } = await import(require('url').pathToFileURL(path.join(ROOT, 'supabase/functions/instagram-logo/picture.ts')).href), at = n => 'https://scontent-iad3-1.cdninstagram.com/v/' + n + '.jpg?a=1&b="2"', page = (username, pic) => '<script>[{"isProfileEmbed":true,"contextJSON":' + JSON.stringify(JSON.stringify({ context: { username, profile_pic_url: pic, graphql_media: [{ owner: { username: 'other', profile_pic_url: at('other') } }] } })) + '}]</script>';
  assert.equal(findEmbedPicture(page('Acme', at('own')), 'acme'), new URL(at('own')).href); assert.equal(findEmbedPicture(page('other', at('own')), 'acme'), null); assert.equal(findEmbedPicture(page('acme', 'https://evil.example/a.jpg'), 'acme'), null); assert.equal(findEmbedPicture(page('acme', null), 'acme'), null); assert.equal(findEmbedPicture('<html>"contextJSON":"{bad"</html>', 'acme'), null); assert.equal(findEmbedPicture('', 'acme'), null);
});

test('enquiry form: each company writes its own budget choices', async () => {
  assert.deepEqual(['Under ₹50,000', '₹50,000 to ₹1 lakh', '₹1 to 2 lakh', '50K', '1.5L', '₹2 crore', 'Not sure'].map(EF.amount), ['50000', '50000', '100000', '50000', '150000', '20000000', '']);
  const b = x => EF.allFields(EF.normalize({ steps: [{ fields: [{ id: 'name', type: 'text' }, { id: 'phone', type: 'phone', required: false }, Object.assign({ id: 'budget', type: 'budget' }, x)] }] })), f = x => b(x)[2];
  assert.equal(b({})[1].required, false, 'a company can make the mobile number optional'); assert.deepEqual(f({}).options, EF.DEFAULT_BUDGETS); assert.deepEqual(f({ options: ['A', ' A ', '', 'B'], own: false }), Object.assign(f({}), { options: ['A', 'B'], own: false })); assert.equal(f({ options: [], own: false }).own, true, 'without choices clients can always type');
  assert.equal(EF.validateField(f({ own: false }), '70000'), 'Please pick one of the options.'); assert.equal(EF.validateField(f({}), '70000'), '');
  const p = EF.buildPayload({ steps: [{ fields: [f({ options: ['Above ₹3 lakh'] })] }] }, { budget: 'Above ₹3 lakh' }); assert.equal(p.budget, '300000'); assert.equal(p.budget_choice, 'Above ₹3 lakh');
  const s = await studio(); await sReady(s); const box = () => s.q('[aria-label="Budget choices"]'); assert.equal(box().value, EF.DEFAULT_BUDGETS.join('\n')); s.type(box(), 'Up to ₹3 lakh\nAbove ₹3 lakh'); s.check(s.q('[data-ff="own"]'), false); s.click(s.$('save')); await until(() => s.form().config);
  const saved = s.form().config.steps[2].fields[0]; assert.deepEqual(saved.options, ['Up to ₹3 lakh', 'Above ₹3 lakh']); assert.equal(saved.own, false); assert.equal(s.form().config.steps[0].fields[1].required, true, 'the mobile number is required to begin with');
  s.click(s.q('#pvchips [data-pv="2"]')); await until(() => s.qa('#pv [data-c="budget"]').map(x => x.dataset.v).join() === saved.options.join()); assert.equal(s.q('#pv [data-own]'), null, 'typing is switched off');
});

/* ----- Packages and the client look ----- */
const PID = n => '00000000-0000-4000-8000-00000000000' + n;
const packDb = () => { const db = crewDb(), W = db.tables.enterprise_workspaces[0]; Object.assign(W, { client_style: 'elegant', client_color: 'gold' }); db.tables.enterprise_inquiry_forms = [formRow({ workspace_id: W.id, slug: 'acme-weddings', packages_page: {} })];
  const mk = (n, o) => ({ id: PID(n), workspace_id: W.id, name: 'P' + n, category: null, tagline: null, price: 0, includes: '', events: [], cover_url: null, popular: false, visible: true, sort_order: n, created_by: 'u-owner', ...o });
  db.tables.enterprise_packages = [mk(1, { name: 'Classic <b>', category: 'Wedding', price: 80000, includes: '300 photos\nAlbum', popular: true, events: [{ name: 'Haldi', hours: 3, crew: { 'Candid photo': 1 } }, { name: 'Wedding', hours: 10, crew: { 'Candid photo': 2 } }] }), mk(2, { name: 'Mini', category: 'Birthday', price: 20000, includes: '50 photos', events: [{ name: '', hours: 4, crew: { Assistant: 1 } }] }), mk(3, { name: 'Secret', visible: false, price: 5 })]; return db; };
async function packPage(db, url) {
  const html = theme(fs.readFileSync(path.join(ROOT, 'packages/index.html'), 'utf8')).replace(/<script src="\/enterprise\/assets\/package-view\.js[^"]*"><\/script>/, () => '<script>' + fs.readFileSync(path.join(ROOT, 'enterprise/assets/package-view.js'), 'utf8') + '</script>');
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: 'https://sakkhi.co.in' + url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { w.fetch = db.fetch; w.scrollTo = () => {}; } }); opened.push(dom); const d = dom.window.document;
  return { d, w: dom.window, errors, click: el => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })), names: () => [...d.querySelectorAll('.pk .p h2')].map(x => x.textContent) };
}
test('client look: every style and colour is complete, and anything unknown falls back', async () => {
  const CT = require(path.join(ROOT, 'enterprise/assets/client-theme.js')), keys = Object.keys(CT.STYLES.elegant.v).sort();
  Object.values(CT.STYLES).forEach(s => assert.deepEqual(Object.keys(s.v).sort(), keys));
  for (const t of [null, {}, { style: 'x', color: 'constructor' }, { style: '__proto__' }]) { const p = CT.pick(t); assert.equal(p.style, 'elegant'); assert.equal(p.a, '#c9a96e'); }
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }, ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  for (const style of Object.keys(CT.STYLES)) for (const color of Object.keys(CT.COLORS)) { const p = CT.pick({ style, color }); for (const [a, b] of [[p.a, p.v.card], [p.a, p.v.in], [p.v.on, p.a], [p.v.on, p.b], [p.v.mu, p.v.card], [p.v.tx, p.v.card], [p.v.bad, p.v.card], [p.v.ok, p.v.in]]) assert.ok(ratio(a, b) >= 4.5, style + ' ' + color + ' ' + a + ' on ' + b + ' is ' + ratio(a, b).toFixed(2)); }
  let seed = 7; const rnd = () => '#' + ((seed = (seed * 16807) % 2147483647) % 0x1000000).toString(16).padStart(6, '0'), any = ['#000000', '#ffffff', '#ffff00', '#0000ff', '#808080', '#1a2a6c'].concat(Array.from({ length: 150 }, rnd));
  for (const style of Object.keys(CT.STYLES)) for (const color of any) { const p = CT.pick({ style, color }); for (const [a, b] of [[p.a, p.v.card], [p.a, p.v.in], [p.v.on, p.a], [p.v.on, p.b], [p.paper.text, '#ffffff']]) assert.ok(ratio(a, b) >= 4.5, style + ' ' + color + ' ' + a + ' on ' + b + ' is ' + ratio(a, b).toFixed(2)); }
  assert.equal(CT.pick({ color: '#FF8A65' }).a, '#ff8a65'); assert.equal(CT.pick({ style: 'light', color: '#1a2a6c' }).a, '#1a2a6c', 'used exactly as chosen when it is readable'); assert.equal(CT.pick({ color: '#ff8a65' }).a, '#ff8a65'); for (const bad of ['#fff', 'red', '#12345g', '#123456;x']) assert.equal(CT.pick({ color: bad }).color, 'gold');
  assert.equal(CT.emph('Tell <us> now'), 'Tell &lt;us&gt; <em>now</em>');
});
test('packages link: clients see what is on offer, filter it, and choose one', async () => {
  const db = packDb(), p = await packPage(db, '/packages/acme-weddings'); await until(() => p.names().length); assert.deepEqual(p.names(), ['Classic <b>', 'Mini'], 'hidden ones are left out, names are text'); const t = p.d.getElementById('out').textContent;
  for (const s of ['₹80,000', '300 photos', 'Haldi', '3 hours · 1 Candid photo', 'Most chosen']) assert.ok(t.includes(s), s); assert.equal(p.d.querySelector('.p .cta').getAttribute('href'), '/enquiry/acme-weddings?package=' + PID(1));
  p.click(p.d.querySelector('[data-cat="Birthday"]')); assert.deepEqual(p.names(), ['Mini']); assert.deepEqual(p.errors, []);
  const one = await packPage(db, '/packages/acme-weddings?p=' + PID(2)); await until(() => one.names().length); assert.deepEqual(one.names(), ['Mini']); one.click(one.d.querySelector('[data-all]')); assert.equal(one.names().length, 2);
  db.tables.enterprise_inquiry_forms[0].packages_page = { title: 'Pick yours', show_prices: false }; db.tables.enterprise_inquiry_forms[0].is_active = false; db.tables.enterprise_workspaces[0].client_style = 'light'; const q = await packPage(db, '/packages/?c=acme-weddings'); await until(() => q.names().length); assert.match(q.d.querySelector('#out h1').textContent, /Pick yours/); assert.doesNotMatch(q.d.body.textContent, /80,000/); assert.match(q.d.querySelector('.p .cta').href, /^https:\/\/wa\.me\//, 'with the enquiry form paused, they write on WhatsApp'); assert.equal(q.d.documentElement.dataset.look, 'light');
  const bad = await packPage(db, '/packages/nobody'); await until(() => !bad.d.getElementById('gone').hidden);
});
test('tracking link: wears the company look', async () => { const db = flowDb(); Object.assign(db.tables.enterprise_workspaces[0], { client_style: 'light', client_color: '#1a2a6c' }); const p = await track(db, 'ab'.repeat(16)); await until(() => p.d.querySelector('header h1')); assert.equal(p.d.documentElement.style.getPropertyValue('--a'), '#1a2a6c'); assert.equal(p.d.documentElement.dataset.look, 'light'); });
test('packages: choosing one goes into the enquiry, and from there into the quotation', async () => {
  const db = packDb(), c = await client({ slug: 'acme-weddings' }, '/enquiry/acme-weddings?package=' + PID(1), { db }); await ready(c); assert.match(c.q('.ef-pkg').textContent, /Classic <b>/);
  c.type(c.$('ef-name'), 'Lena'); c.type(c.$('ef-phone'), '9876543210'); c.next(); c.next(); c.next(); assert.match(c.q('.ef-rev').textContent, /PackageClassic/); c.next(); await until(() => c.q('.ef-done')); const l = db.tables.enterprise_leads.find(x => x.contact_name === 'Lena'); assert.equal(l.package_id, PID(1)); assert.equal(l.answers.Package, 'Classic <b>'); l.event_type = 'Wedding'; l.event_date = '2099-01-05';
  const x = await client({ slug: 'acme-weddings' }, '/enquiry/acme-weddings?package=' + PID(3), { db: packDb() }); await ready(x); assert.equal(x.q('.ef-pkg'), null, 'a hidden package is ignored');
  const p = await pg('quote.html', { db, search: '?lead=' + l.id }), v = k => p.d.querySelector('[data-p="' + k + '"]').value; await until(() => p.$('paper') && /80,000/.test(p.$('paper').textContent)); assert.equal(v('price'), '80000'); assert.equal(v('deliverables'), '300 photos\nAlbum'); assert.match(p.$('paper').textContent, /5 Jan 2099 · 10 hours/); assert.match(p.$('paper').textContent, /Haldi/); assert.equal(p.d.querySelectorAll('.ev').length, 2);
  p.click(p.d.querySelector('[data-pk="' + PID(2) + '"]')); await until(() => v('price') === '20000'); assert.equal(v('deliverables'), '50 photos'); assert.equal(p.d.querySelectorAll('.ev').length, 1, 'the event the first package added is gone'); assert.match(p.$('paper').textContent, /Wedding.*4 hours/); assert.match(p.$('paper').textContent, /Mini/);
  p.type(p.d.querySelector('[data-p="deliverables"]'), 'My own list'); p.click(p.d.querySelector('[data-pk="' + PID(1) + '"]')); await confirmNo(p); assert.equal(v('deliverables'), 'My own list', 'typed text is not lost without asking');
  p.click(p.d.querySelector('[data-save="1"]')); await until(() => db.tables.enterprise_quotes.some(q => q.lead_id === l.id)); const q = db.tables.enterprise_quotes.find(q => q.lead_id === l.id); assert.equal(q.data.pkg.name, 'Mini'); assert.equal(q.total, 20000); assert.deepEqual(p.errors, []);
});
test('packages page: make, change, hide, order, copy and delete', async () => {
  const db = packDb(); db.tables.enterprise_packages = []; const p = await pg('packages.html', { db }), { d } = p, T = () => db.tables.enterprise_packages, q = s => d.querySelector(s); await until(() => q('[data-start="wedding"]'));
  p.click(q('[data-start="wedding"]')); assert.match(p.$('pv').textContent, /Signature Wedding/); p.type(q('[data-p="price"]'), '90000'); assert.match(p.$('pv').textContent, /90,000/); p.click(q('[data-open="0"]')); p.click(q('[data-c="0|Assistant|1"]')); p.click(q('[data-inc="Teaser reel"]')); assert.match(q('[data-p="includes"]').value, /Online gallery\nTeaser reel$/); p.click(q('[data-kind="Engagement"]'));
  p.click(q('[data-save]')); await until(() => T().length === 1 && q('.pc')); assert.equal(T()[0].price, 90000); assert.equal(T()[0].category, 'Engagement'); assert.equal(T()[0].events[0].crew.Assistant, 1); assert.equal(q('a.url').href, 'https://sakkhi.co.in/packages/acme-weddings');
  p.click(q('[data-edit]')); p.click(q('[data-dup]')); p.type(q('[data-p="name"]'), 'Second'); p.click(q('[data-save]')); await until(() => T().length === 2 && q('.pc')); assert.notEqual(T()[0].id, T()[1].id);
  p.click(q('[data-up="1"]:not([data-keep])')); await until(() => T().find(x => x.name === 'Second').sort_order === 1); await until(() => /Second/.test(q('.pc').textContent));
  const c = q('[data-vis]'); c.checked = false; c.dispatchEvent(new p.w.Event('change', { bubbles: true })); await until(() => T().find(x => x.name === 'Second').visible === false && q('.pc.off'));
  p.click(q('[data-words]')); p.type(p.$('w-title'), 'Our stories'); p.$('w-price').checked = false; p.$('words').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); await until(() => db.tables.enterprise_inquiry_forms[0].packages_page.title === 'Our stories'); assert.equal(db.tables.enterprise_inquiry_forms[0].packages_page.show_prices, false);
  await until(() => p.$('words').hidden); p.click(q('[data-edit]')); p.type(q('[data-p="name"]'), ''); p.click(q('[data-save]')); assert.equal(T().length, 2); p.type(q('[data-p="name"]'), 'Second'); p.click(q('[data-del0]')); await confirmYes(p); await until(() => T().length === 1); assert.deepEqual(p.errors, []);
  const f = await pg('packages.html', { db, user: 'u-fin', token: 'fin' }); await until(() => f.d.querySelector('.pc')); assert.equal(f.d.querySelector('[data-new],[data-vis]'), null, 'accounts can look and share, not change');
});
test('company settings: one look for every client page', async () => {
  const db = packDb(), p = await pg('account.html', { db, search: '?tab=look' }), q = s => p.d.querySelector(s); await until(() => q('[data-style="light"]')); assert.match(p.$('lkp').textContent, /Tell us about your event/);
  p.click(q('[data-style="light"]')); p.click(q('[data-color="rose"]')); assert.equal(p.$('lkp').dataset.look, 'light');
  for (const [k, re] of [['quote', /Anita Rao/], ['bill', /Payments received/], ['pack', /Signature/]]) { p.click(q('[data-show="' + k + '"]')); assert.match(p.$('lkp').textContent, re); assert.equal(p.$('lkp').style.getPropertyValue('--a'), '#a8365a'); }
  p.$('form').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); await until(() => db.tables.enterprise_workspaces[0].client_style === 'light'); assert.equal(db.tables.enterprise_workspaces[0].client_color, 'rose');
  const cu = () => p.$('cu'), fire = (el, t) => el.dispatchEvent(new p.w.Event(t, { bubbles: true })); await until(() => cu() && p.$('bar').hidden); const same = cu(); cu().value = '#ff8a65'; fire(cu(), 'input'); assert.equal(cu(), same, 'the picker stays while a colour is dragged'); assert.ok(!p.$('bar').hidden); fire(cu(), 'change'); assert.ok(q('.cu.on')); assert.equal(p.$('cu-t').value, '#ff8a65'); assert.equal(q('[data-color].on'), null);
  p.type(p.$('cu-t'), '1A2A6C'); assert.equal(cu().value, '#1a2a6c'); assert.equal(p.$('lkp').style.getPropertyValue('--a'), '#1a2a6c'); p.type(p.$('cu-t'), 'zzz'); assert.equal(p.$('cu-t').value, '#1a2a6c', 'a wrong code goes back to the last good one');
  p.click(q('[data-show="track"]')); assert.equal(q('#trk').getAttribute('src'), '/track/?t=preview'); p.$('form').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true })); await until(() => db.tables.enterprise_workspaces[0].client_color === '#1a2a6c');
  const inv = await pg('invoices.html', { db, search: '?new=1' }); await until(() => inv.d.querySelector('.ivc')); assert.equal(inv.d.querySelector('.ivc').style.getPropertyValue('--a'), '#1a2a6c'); assert.match(inv.w.INV.render({ invoice: {}, studio: { style: 'light', color: '#1a2a6c' } }), /iv-paper serif" style="--iv:#1a2a6c;--iv-t:#1a2a6c;--iv-d:#[0-9a-f]{6}"/); assert.deepEqual(p.errors.concat(inv.errors), []);
});
