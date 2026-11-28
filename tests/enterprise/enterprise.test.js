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
    enterprise_notifications: [
      { id: 'n1', workspace_id: 'w1', kind: 'lead', title: 'New enquiry from Priya Nair', body: 'Wedding', link: 'leads.html?id=l1', read_by: [], created_at: iso(-1 / 24) },
      { id: 'n2', workspace_id: 'w1', kind: 'lead', title: 'New enquiry from Kiran', body: 'Birthday', link: 'leads.html?id=l3', read_by: [], created_at: iso(-3 / 24) },
      { id: 'n3', workspace_id: 'w1', kind: 'lead', title: 'Old news', body: '', link: null, read_by: ['u-owner'], created_at: iso(-9) }],
    enterprise_inquiry_forms: []
  };
}

async function open(file, { db, url, user = 'u-owner', token = 'good', extra, search = '' } = {}) {
  db = db || makeDb(seed());
  db.tokenOk.add(token); db.userOf = Object.assign(db.userOf || {}, { [token]: user });
  let html = fs.readFileSync(path.join(ROOT, file), 'utf8').replace('<script src="assets/ent.js"></script>', '<script>' + ENT_JS + '</script>');
  html = html.replace('<script src="assets/invoice.js"></script>', () => '<script>' + fs.readFileSync(path.join(ROOT, 'enterprise/assets/invoice.js'), 'utf8') + '</script>');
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
  await until(() => p.$('me-role').textContent === 'owner');
  assert.equal(p.$('me-name').textContent, 'Olivia Owner');
  assert.equal(p.$('me-ws').textContent, 'Acme Weddings');
  assert.match(p.$('view').getAttribute('src'), /dashboard\.html$/);
  assert.ok([...p.d.querySelectorAll('[data-perm]')].every(e => e.style.display !== 'none'), 'owner sees every menu item');
  assert.equal(p.$('me-solo').getAttribute('href'), '/app/', 'Switch to Solo goes to the Solo app');
  assert.equal(p.$('side-solo').getAttribute('href'), '/app/');
  assert.deepEqual(p.errors, []);
});
test('shell: a shooter only sees what their role allows', async () => {
  const p = await open('enterprise/index.html', { user: 'u-shooter', token: 'tok-s' });
  await until(() => p.$('me-role').textContent === 'shooter');
  const hidden = [...p.d.querySelectorAll('[data-perm]')].filter(e => e.style.display === 'none').map(e => e.getAttribute('href'));
  for (const h of ['leads.html', 'forms.html', 'invoices.html', 'team.html', 'dashboard.html']) assert.ok(hidden.includes(h), h + ' hidden');
  assert.match(p.$('view').getAttribute('src'), /calendar\.html$/, 'lands on the calendar, not the money dashboard');
  p.w.ENT_SHELL.go('leads.html');
  assert.match(p.$('view').getAttribute('src'), /dashboard\.html$|calendar\.html$/, 'typing a forbidden page in the URL does not open it');
});
test('shell: deep links only open pages from the allow-list', async () => {
  const p = await open('enterprise/index.html', { url: 'https://sakkhi.co.in/enterprise/#leads.html%3Fid%3Dl2' });
  await until(() => p.$('me-role').textContent === 'owner');
  assert.match(p.$('view').getAttribute('src'), /leads\.html\?id=l2$/);
  p.w.ENT_SHELL.go('https://evil.example/x.html'); assert.match(p.$('view').getAttribute('src'), /dashboard\.html$/);
  p.w.ENT_SHELL.go('javascript:alert(1)'); assert.match(p.$('view').getAttribute('src'), /dashboard\.html$/);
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
  assert.match(p.$('view').getAttribute('src'), /leads\.html\?id=l1$/);
  assert.ok(p.db.calls.some(c => c.path === 'rpc/enterprise_mark_notifications_read' && c.body.p_ids[0] === 'n1'));
  p.click(p.$('mark-all'));
  await until(() => p.$('bell-dot').textContent === '2', 2000);     // only the two live alerts remain
  assert.deepEqual(p.db.tables.enterprise_notifications.map(n => n.read_by.includes('u-owner')), [true, true, true]);
});
test('shell: global search finds leads, clients and invoices, and opens them', async () => {
  const p = await open('enterprise/index.html');
  await until(() => p.$('me-role').textContent === 'owner');
  p.type(p.$('gs'), 'priya');
  await until(() => p.$('gs-pop').classList.contains('open') && /Priya Nair/.test(p.$('gs-pop').textContent), 2500);
  assert.match(p.$('gs-pop').textContent, /Leads/); assert.match(p.$('gs-pop').textContent, /Clients/); assert.match(p.$('gs-pop').textContent, /Priya Nair Studio/);
  p.click(p.$('gs-pop').querySelector('[data-go^="leads.html?id=l1"]'));
  assert.match(p.$('view').getAttribute('src'), /leads\.html\?id=l1$/);
  assert.equal(p.$('gs').value, '');
  p.type(p.$('gs'), 'INV-00'); await until(() => /INV-001/.test(p.$('gs-pop').textContent), 2500);
  p.type(p.$('gs'), 'zzzz'); await until(() => /No matches/.test(p.$('gs-pop').textContent), 2500);
  p.type(p.$('gs'), '),(x'); await wait(400);   // characters that could break the filter are neutralised, no crash
  assert.deepEqual(p.errors, []);
});
test('shell: sign out wipes the session but keeps the device id', async () => {
  const p = await open('enterprise/index.html', { extra: w => w.localStorage.setItem('current_device_id', 'dev-9') });
  await until(() => p.$('me-role').textContent === 'owner');
  p.click(p.$('signout'));
  assert.equal(p.w.localStorage.getItem('currentUser'), null); assert.equal(p.w.localStorage.getItem('current_device_id'), 'dev-9');
});
test('shell: if the database update was not run yet, say so instead of showing a blank page', async () => {
  const db = makeDb(seed()); db.missingColumns = true;
  const p = await open('enterprise/index.html', { db });
  await until(() => p.$('me-ws').textContent === 'Acme Weddings');
  assert.ok(!p.$('mig').classList.contains('hidden'), 'banner shown'); assert.match(p.$('mig').textContent, /Apply Enterprise database update/);
  const ok = await open('enterprise/index.html'); await until(() => ok.$('me-role').textContent === 'owner'); assert.ok(ok.$('mig').classList.contains('hidden'), 'no banner when everything is up to date');
});
test('shell: a new company is asked to set up its workspace first', async () => {
  const p = await open('enterprise/index.html', { user: 'u-new', token: 'tok-new' });
  await until(() => p.$('onb').classList.contains('open'));
  p.click(p.$('onb-go')); assert.match(p.$('onb-err').textContent, /company name/);
  p.type(p.$('onb-name'), 'Fresh Frames'); p.click(p.$('onb-go'));
  await until(() => !p.$('onb').classList.contains('open') && p.$('me-ws').textContent === 'Fresh Frames', 2500);
  assert.equal(p.$('me-role').textContent, 'owner');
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
  const p = await open('enterprise/leads.html');
  await until(() => p.d.querySelector('.board'));
  assert.equal(p.d.querySelectorAll('.col').length, 6);
  assert.match(cardsIn(p, 'new')[0], /Priya Nair/); assert.match(cardsIn(p, 'contacted')[0], /follow up/, 'overdue follow-up is flagged'); assert.match(cardsIn(p, 'won')[0], /Arjun Das/); assert.match(cardsIn(p, 'lost')[0], /Old Lead/);
  assert.match(p.$('sub').textContent, /5 total · 3 active/);
  assert.deepEqual(p.errors, []);
});
test('leads: search, source filter, list view and stage chips', async () => {
  const p = await open('enterprise/leads.html'); await until(() => p.d.querySelector('.board'));
  p.type(p.$('q'), 'rahul'); await until(() => p.d.querySelectorAll('.lcard').length === 1);
  p.type(p.$('q'), ''); await until(() => p.d.querySelectorAll('.lcard').length === 5);
  p.type(p.$('src'), 'Instagram'); await until(() => p.d.querySelectorAll('.lcard').length === 1); p.type(p.$('src'), '');
  p.click(p.$('v-list')); await until(() => p.d.querySelector('.e-table'));
  assert.equal(p.d.querySelectorAll('[data-row]').length, 5);
  p.click(p.d.querySelector('#chips [data-st="won"]')); await until(() => p.d.querySelectorAll('[data-row]').length === 1);
  assert.match(p.d.querySelector('[data-row]').textContent, /Arjun Das/);
});
test('leads: moving a lead changes its stage and saves it; a failure rolls it back', async () => {
  const p = await open('enterprise/leads.html'); await until(() => p.d.querySelector('.board'));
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
  const p = await open('enterprise/leads.html'); await until(() => p.d.querySelector('.board'));
  p.type(p.d.querySelector('[data-mv="l2"]'), 'lost');
  await until(() => p.$('lostm').classList.contains('open'));
  p.type(p.$('lost-r'), 'Budget too high'); p.click(p.$('lost-ok'));
  await until(() => p.db.tables.enterprise_leads.find(l => l.id === 'l2').status === 'lost');
  assert.equal(p.db.tables.enterprise_leads.find(l => l.id === 'l2').lost_reason, 'Budget too high');
});
test('leads: adding a lead validates, saves and appears on the board', async () => {
  const p = await open('enterprise/leads.html'); await until(() => p.d.querySelector('.board'));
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
  const p = await open('enterprise/leads.html'); await until(() => p.d.querySelector('.board'));
  p.click(p.d.querySelector('.lcard[data-id="l1"]')); await until(() => p.$('dr').classList.contains('open'));
  assert.equal(p.$('f-name').value, 'Priya Nair'); assert.match(p.$('dr-body').innerHTML, /wa\.me\/919876543210/, 'WhatsApp link adds the country code'); assert.match(p.$('dr-body').innerHTML, /tel:9876543210/);
  p.type(p.$('f-phone'), '90000 99999'); p.type(p.$('f-fu'), '2030-01-02T10:30'); p.click(p.$('d-save'));
  await until(() => p.db.tables.enterprise_leads.find(l => l.id === 'l1').contact_phone === '90000 99999');
  assert.ok(p.db.calls.find(c => c.method === 'PATCH' && c.path.includes('id=eq.l1')));
  assert.equal(p.db.tables.enterprise_leads.find(l => l.id === 'l2').contact_phone, '9000000002', 'other leads untouched');
  assert.match(p.db.tables.enterprise_leads.find(l => l.id === 'l1').follow_up_at, /^2030-01-02T/);
});
test('leads: making a lead a client creates the client and links it', async () => {
  const p = await open('enterprise/leads.html'); await until(() => p.d.querySelector('.board'));
  p.click(p.d.querySelector('.lcard[data-id="l4"]')); await until(() => p.$('d-conv'));
  p.click(p.$('d-conv'));
  await until(() => p.db.tables.enterprise_clients.some(c => c.name === 'Arjun Das'));
  const client = p.db.tables.enterprise_clients.find(c => c.name === 'Arjun Das');
  assert.equal(client.email, 'arjun@x.com'); assert.equal(client.created_by, 'u-owner');
  await until(() => p.db.tables.enterprise_leads.find(l => l.id === 'l4').client_id === client.id);
});
test('leads: delete asks first, and only managers can do it', async () => {
  const p = await open('enterprise/leads.html'); await until(() => p.d.querySelector('.board'));
  p.click(p.d.querySelector('.lcard[data-id="l5"]')); await until(() => p.$('d-del'));
  p.click(p.$('d-del')); await until(() => p.d.querySelector('.e-modal.open [data-r="0"]'));
  p.click(p.d.querySelector('.e-modal.open [data-r="0"]')); await wait(60); assert.ok(p.db.tables.enterprise_leads.some(l => l.id === 'l5'), 'cancel keeps it');
  p.click(p.$('d-del')); await until(() => p.d.querySelector('.e-modal.open [data-r="1"]')); p.click(p.d.querySelector('.e-modal.open [data-r="1"]'));
  await until(() => !p.db.tables.enterprise_leads.some(l => l.id === 'l5'));
  const f = await open('enterprise/leads.html', { user: 'u-fin', token: 'tok-f' }); await until(() => f.d.querySelector('.board'));
  f.click(f.d.querySelector('.lcard[data-id="l1"]')); await until(() => f.$('d-save')); assert.equal(f.$('d-del'), null, 'finance sees no delete button');
});
test('leads: deep links open the right lead or a blank form', async () => {
  const a = await open('enterprise/leads.html', { search: '?id=l2' }); await until(() => a.$('dr').classList.contains('open')); assert.equal(a.$('f-name').value, 'Rahul Verma');
  const b = await open('enterprise/leads.html', { search: '?new=1' }); await until(() => b.$('dr').classList.contains('open')); assert.equal(b.$('f-name').value, ''); assert.equal(b.$('dr-title').textContent, 'New lead');
  const c = await open('enterprise/leads.html', { search: '?id=nope' }); await until(() => toasts(c).some(t => /no longer exists/.test(t)));
});
test('leads: export downloads the visible leads as CSV', async () => {
  const p = await open('enterprise/leads.html'); await until(() => p.d.querySelector('.board'));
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
  const p = await open('enterprise/leads.html', { db }); await until(() => p.d.querySelector('.board'));
  assert.equal(p.d.querySelectorAll('img[src="x"]').length, 0); assert.match(p.d.querySelector('.lcard[data-id="l1"]').textContent, /<img src=x/);
});

/* ======================= Enquiry forms (admin) ======================= */
test('forms: first visit creates the form; settings, link, embed and reset work', async () => {
  const p = await open('enterprise/forms.html');
  await until(() => p.$('lnk')); assert.equal(p.db.tables.enterprise_inquiry_forms.length, 1);
  assert.match(p.$('lnk').value, /\/enquiry\/\?f=a1b2c3d4e5f6a1b2c3$/); assert.match(p.$('emb').value, /<iframe src=".*enquiry\/\?f=/);
  p.click(p.$('copy')); await until(() => p.w.__copied === p.$('lnk').value);
  p.type(p.$('f-title'), 'Book your date'); p.type(p.$('f-types'), 'Wedding\n\nBirthday\n  Engagement  '); p.$('f-budget').checked = false; p.$('f-active').checked = false; p.click(p.$('save'));
  await until(() => p.db.tables.enterprise_inquiry_forms[0].title === 'Book your date');
  const f = p.db.tables.enterprise_inquiry_forms[0];
  assert.deepEqual(f.event_types, ['Wedding', 'Birthday', 'Engagement']); assert.equal(f.ask_budget, false); assert.equal(f.is_active, false);
  p.click(p.$('reset')); await until(() => p.d.querySelector('.e-modal.open [data-r="1"]')); p.click(p.d.querySelector('.e-modal.open [data-r="1"]'));
  await until(() => f.token !== 'a1b2c3d4e5f6a1b2c3'); assert.match(f.token, /^[a-f0-9]{18}$/);
  assert.match(p.$('lnk').value, new RegExp(f.token));
});
test('forms: only managers can open it', async () => {
  const p = await open('enterprise/forms.html', { user: 'u-fin', token: 'tok-f' });
  await until(() => /Only owners, admins and managers/.test(p.d.body.textContent));
  assert.equal(p.db.tables.enterprise_inquiry_forms.length, 0, 'no form is created for them');
});

/* ======================= Public enquiry page ======================= */
const formRow = () => ({ id: 'f1', workspace_id: 'w1', token: 'a1b2c3d4e5f6a1b2c3', is_active: true, title: 'Tell us about your event', intro: 'Share a few details.', event_types: ['Wedding', 'Birthday'], ask_date: true, ask_location: true, ask_budget: true, success_message: 'Thanks, we will call you!' });
async function enquiry(over, search) {
  const db = makeDb(seed()); db.tables.enterprise_inquiry_forms = [Object.assign(formRow(), over || {})];
  const p = await open('enquiry/index.html', { db, search: search === undefined ? '?f=a1b2c3d4e5f6a1b2c3' : search, extra: w => w.localStorage.clear() });
  return p;
}
test('enquiry page: shows the studio and form; sends an enquiry; thanks the visitor', async () => {
  const p = await enquiry(); await until(() => !p.$('form').classList.contains('hidden'));
  assert.equal(p.$('studio').textContent, 'Acme Weddings'); assert.equal(p.$('title').textContent, 'Tell us about your event'); assert.equal(p.$('types').children.length, 2);
  assert.ok(p.$('date').min >= '2024-01-01', 'cannot pick a past date');
  p.click(p.$('send')); assert.match(p.$('err').textContent, /enter your name/);
  p.type(p.$('name'), 'Anita Rao'); p.click(p.$('send')); assert.match(p.$('err').textContent, /phone number or an email/);
  p.type(p.$('phone'), '123'); p.click(p.$('send')); assert.match(p.$('err').textContent, /too short/);
  p.type(p.$('phone'), '98765 43210'); p.type(p.$('email'), 'bad'); p.click(p.$('send')); assert.match(p.$('err').textContent, /email address/); p.type(p.$('email'), '');
  p.click(p.$('types').children[0]); assert.equal(p.$('types').children[0].getAttribute('aria-checked'), 'true');
  p.type(p.$('loc'), 'Kochi'); p.type(p.$('budget'), '120000'); p.type(p.$('msg'), 'Two days');
  p.click(p.$('send'));
  await until(() => !p.$('done').classList.contains('hidden'));
  assert.equal(p.$('ok').textContent, 'Thanks, we will call you!');
  const lead = p.db.tables.enterprise_leads.find(l => l.contact_name === 'Anita Rao');
  assert.equal(lead.event_type, 'Wedding'); assert.equal(lead.budget, 120000); assert.equal(lead.location, 'Kochi');
  assert.match(p.$('wa').href, /^https:\/\/wa\.me\/919876543210\?text=/, 'thank-you page links to the studio on WhatsApp');
  assert.deepEqual(p.errors, []);
});
test('enquiry page: bots (filled hidden field) get no lead; a closed or wrong link shows a clear page', async () => {
  const p = await enquiry(); await until(() => !p.$('form').classList.contains('hidden'));
  p.type(p.$('name'), 'Bot'); p.type(p.$('email'), 'bot@spam.com'); p.type(p.$('website'), 'http://spam'); p.click(p.$('send'));
  await until(() => !p.$('done').classList.contains('hidden')); assert.equal(p.db.tables.enterprise_leads.filter(l => l.contact_name === 'Bot').length, 0);
  for (const [over, search] of [[{ is_active: false }], [{}, '?f=ffffffffffffffffff'], [{}, '?f=../../etc'], [{}, '']]) {
    const q = await enquiry(over, search); await until(() => !q.$('gone').classList.contains('hidden')); assert.ok(q.$('form').classList.contains('hidden'));
  }
});
test('enquiry page: optional fields can be switched off and a server error is shown kindly', async () => {
  const p = await enquiry({ ask_date: false, ask_location: false, ask_budget: false }); await until(() => !p.$('form').classList.contains('hidden'));
  assert.equal(p.$('r-date-loc').style.display, 'none'); assert.equal(p.$('w-budget').style.display, 'none');
  p.db.tables.enterprise_inquiry_forms[0].is_active = false;       // paused after the page loaded
  p.type(p.$('name'), 'Late Visitor'); p.type(p.$('email'), 'late@x.com'); p.click(p.$('send'));
  await until(() => /not accepting enquiries/.test(p.$('err').textContent)); assert.ok(!p.$('send').disabled, 'can try again');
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
  await until(() => p.$('dr').classList.contains('open') && p.d.querySelector('.iv-paper') && /Payments/.test(p.$('dr-body').textContent));
  const body = p.$('dr-body').textContent;
  assert.match(body, /INV-001/); assert.match(body, /OVERDUE/); assert.match(body, /Priya Nair Studio/); assert.match(body, /Wedding shoot/); assert.match(body, /₹30,000\.00/); assert.match(body, /acme@upi/); assert.match(body, /Fifty Thousand Rupees Only/);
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
  await until(() => !p.$('a-pay') && /PAID/.test(p.$('dr-body').textContent)); assert.match(p.$('kpis').textContent.replace(/\s+/g, ' '), /Outstanding₹15,000/);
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
  await until(() => /INV-0001/.test(p.$('dr-title').textContent) && p.d.querySelector('.iv-paper')); assert.ok(row(p, inv.id));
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
  fill(p, 's-upi', 'acme@okhdfc'); fill(p, 's-logo', 'http://x/y.png'); p.click(p.$('s-save')); assert.ok(toasts(p).some(t => /https/.test(t)));
  fill(p, 's-logo', 'https://x.example/logo.png'); fill(p, 's-prefix', 'ac-m 1!'); fill(p, 's-terms', 'Net 7'); p.click(p.$('s-save'));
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
  const x = await invPage({ db, search: '?id=i1' }); await until(() => x.d.querySelector('.iv-paper')); assert.equal(x.d.querySelectorAll('img[src="x"], svg').length, 0, 'names and descriptions are shown as text, never run');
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
  const html = fs.readFileSync(path.join(ROOT, 'invoice/index.html'), 'utf8').replace('<script src="../enterprise/assets/invoice.js"></script>', () => '<script>' + INV_JS + '</script>');
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) errors.push(e.message.slice(0, 140)); });
  const dom = new JSDOM(html, { url: 'https://sakkhi.co.in/invoice/' + (search === undefined ? '?t=' + token : search), runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fetch = db.fetch; w.print = () => { w.__printed = (w.__printed || 0) + 1; }; if (ua) Object.defineProperty(w.navigator, 'userAgent', { value: ua }); } });
  opened.push(dom); const w = dom.window; return { w, d: w.document, $: id => w.document.getElementById(id), errors, db };
}
test('public invoice: a client sees the invoice and can print it', async () => {
  const p = await pub('a1a1a1a1a1a1a1a1a1a1a1a1'); await until(() => p.d.querySelector('.iv-paper'));
  const t = p.d.body.textContent; for (const s of ['Acme Weddings', 'INV-001', 'Priya Nair Studio', 'Wedding shoot', 'OVERDUE', '₹30,000.00', 'acme@upi', 'HDFC0001234', 'Pay within 15 days', '₹20,000.00']) assert.ok(t.includes(s), 'shows ' + s);
  assert.equal(p.d.title, 'Invoice INV-001 · Acme Weddings'); assert.equal(p.$('bar').style.display, 'flex'); assert.equal(p.$('upi').style.display, 'none', 'UPI button only on phones');
  p.$('print').click(); assert.equal(p.w.__printed, 1); assert.deepEqual(p.errors, []);
  assert.ok(!/priya@studio\.com|9876543210/.test(t), "the client's phone and email are not on the public page");
});
test('public invoice: UPI pay button on phones; print=1 opens the print dialog; paid invoices have none', async () => {
  const ua = 'Mozilla/5.0 (Linux; Android 14) Mobile'; const p = await pub('a1a1a1a1a1a1a1a1a1a1a1a1', { ua, search: '?t=a1a1a1a1a1a1a1a1a1a1a1a1&print=1' }); await until(() => p.$('bar').style.display === 'flex');
  assert.equal(p.$('upi').style.display, 'inline-flex'); assert.match(p.$('upi').href, /^upi:\/\/pay\?pa=acme%40upi&pn=Acme%20Weddings&am=30000\.00&cu=INR&tn=Invoice%20INV-001$/);
  await until(() => p.w.__printed === 1, 2500);
  const paid = await pub('b2b2b2b2b2b2b2b2b2b2b2b2', { ua }); await until(() => paid.d.querySelector('.iv-paper')); assert.equal(paid.$('upi').style.display, 'none'); assert.match(paid.d.body.textContent, /PAID/);
});
test('public invoice: drafts, unknown and malformed links show a clear page', async () => {
  for (const token of ['d4d4d4d4d4d4d4d4d4d4d4d4', 'f'.repeat(24), 'nope', '../../x']) { const p = await pub(token); await until(() => p.$('gone').style.display === 'block'); assert.equal(p.d.querySelector('.iv-paper'), null, 'nothing shown for ' + token); }
  const none = await pub('', { search: '' }); await until(() => none.$('gone').style.display === 'block');
});
test('shell: search and alerts jump straight to the invoice or client', async () => {
  const p = await open('enterprise/index.html'); await until(() => p.$('me-role').textContent === 'owner');
  p.type(p.$('gs'), 'INV-001'); await until(() => /INV-001/.test(p.$('gs-pop').textContent), 2500); p.click(p.$('gs-pop').querySelector('[data-go^="invoices.html?id=i1"]')); assert.match(p.$('view').getAttribute('src'), /invoices\.html\?id=i1$/);
  p.type(p.$('gs'), 'acme'); await until(() => /Acme Corp/.test(p.$('gs-pop').textContent), 2500); p.click(p.$('gs-pop').querySelector('[data-go^="clients.html?id=c2"]')); assert.match(p.$('view').getAttribute('src'), /clients\.html\?id=c2$/);
  p.click(p.$('bell')); await until(() => /Invoice INV-001 is overdue/.test(p.$('bell-list').textContent)); p.click([...p.$('bell-list').querySelectorAll('button')].find(b => /INV-001/.test(b.textContent)));
  assert.match(p.$('view').getAttribute('src'), /invoices\.html\?id=i1$/);
});
