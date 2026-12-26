/* Sakkhi invoice engine: calculations, amount in words, status, and the printable invoice layout.
   Used by the Invoices page, the print view and the public link a client opens. Works in a browser and in Node (tests). */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.INV = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
  const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

  // Same arithmetic as the database trigger: each line rounded, discount off the subtotal, tax on what is left.
  function calc(items, discount, taxRate) {
    let sub = 0; (items || []).forEach(i => { sub += round2(Math.max(0, num(i.qty)) * Math.max(0, num(i.rate))); });
    sub = round2(sub);
    const disc = Math.min(Math.max(num(discount), 0), sub), taxable = round2(sub - disc), tax = round2(taxable * num(taxRate) / 100);
    return { subtotal: sub, discount: disc, taxable, tax, total: round2(taxable + tax) };
  }

  const todayStr = () => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); };
  // "Overdue" is not stored: an unpaid or part-paid invoice past its due date simply shows as overdue.
  function effectiveStatus(inv, today) {
    today = today || todayStr();
    if ((inv.status === 'issued' || inv.status === 'part_paid' || inv.status === 'overdue') && inv.due_date && inv.due_date < today) return 'overdue';
    return inv.status === 'overdue' ? 'issued' : inv.status;
  }
  const balance = inv => round2(num(inv.total) - num(inv.amount_paid));

  const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const below100 = n => n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  const below1000 = n => (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? below100(n % 100) : '');
  // Amount in words using the Indian system (thousand, lakh, crore).
  function words(amount, cur) {
    const total = Math.round(Math.abs(num(amount)) * 100); let r = Math.floor(total / 100); const p = total % 100;
    const major = cur && cur !== 'INR' ? cur : 'Rupees', minor = cur && cur !== 'INR' ? 'Cents' : 'Paise';
    if (!r && !p) return 'Zero ' + major + ' Only';
    const out = []; const cr = Math.floor(r / 1e7); r %= 1e7; const lk = Math.floor(r / 1e5); r %= 1e5; const th = Math.floor(r / 1e3); r %= 1e3;
    if (cr) out.push(below1000(cr) + ' Crore'); if (lk) out.push(below100(lk) + ' Lakh'); if (th) out.push(below100(th) + ' Thousand'); if (r) out.push(below1000(r));
    return (out.length ? out.join(' ') + ' ' + major : '') + (p ? (out.length ? ' and ' : '') + below100(p) + ' ' + minor : '') + ' Only';
  }

  const money = (n, cur) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur || 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num(n));
  const day = d => { if (!d) return ''; const t = new Date(String(d).length <= 10 ? d + 'T00:00:00' : d); return isNaN(t) ? '' : t.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };

  const CSS = `
.iv-paper{background:#fff;color:#1a1a1a;width:794px;max-width:100%;margin:0 auto;padding:44px 48px 36px;font-family:'Plus Jakarta Sans',system-ui,sans-serif;font-size:13px;line-height:1.5;position:relative;box-sizing:border-box;border-top:6px solid var(--iv,#c9a96e);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.iv-paper *{box-sizing:border-box}
.iv-head{display:flex;justify-content:space-between;gap:24px;align-items:flex-start}
.iv-studio{max-width:55%}.iv-logo{max-height:56px;max-width:180px;object-fit:contain;margin-bottom:10px;display:block}
.iv-name{font-size:19px;font-weight:800;letter-spacing:-.01em;color:#111}
.iv-muted{color:#6b6b6b;white-space:pre-line}
.iv-title{text-align:right}.iv-title h1{margin:0;font-size:30px;letter-spacing:.22em;font-weight:800;color:var(--iv-t,#8a6a32)}
.iv-num{font-size:15px;font-weight:700;margin-top:2px}
.iv-meta{display:grid;grid-template-columns:auto auto;gap:2px 18px;justify-content:end;margin-top:12px;font-size:12px}.iv-meta dt{color:#8a8a8a;text-align:right}.iv-meta dd{margin:0;font-weight:600;text-align:right}
.iv-stamp{display:inline-block;margin-top:12px;border:2px solid;border-radius:6px;padding:2px 12px;font-weight:800;letter-spacing:.16em;font-size:12px;transform:rotate(-4deg)}
.iv-stamp.paid{color:#16a34a}.iv-stamp.overdue{color:#dc2626}.iv-stamp.void,.iv-stamp.draft{color:#8a8a8a}.iv-stamp.part_paid{color:#d97706}
.iv-bill{margin:30px 0 22px;padding:14px 16px;background:#faf9f7;background:color-mix(in srgb,var(--iv,#c9a96e) 9%,#fff);border-left:3px solid var(--iv,#c9a96e);border-radius:4px}
.iv-label{font-size:10px;letter-spacing:.14em;text-transform:uppercase;font-weight:800;color:var(--iv-t,#7d5f28);margin-bottom:4px}
.iv-table{width:100%;border-collapse:collapse}
.iv-table th{text-align:left;font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#6b6b6b;padding:9px 8px;border-bottom:2px solid #1a1a1a}
.iv-table th.r,.iv-table td.r{text-align:right}
.iv-table td{padding:11px 8px;border-bottom:1px solid #ececec;vertical-align:top}
.iv-table td.n{color:#9a9a9a;width:28px}
.iv-sum{display:flex;justify-content:space-between;gap:24px;margin-top:18px;align-items:flex-start}
.iv-words{flex:1;font-size:12px;color:#555}.iv-words b{display:block;color:#111;margin-top:2px}
.iv-totals{width:290px}.iv-totals div{display:flex;justify-content:space-between;padding:5px 0;font-size:13px}
.iv-totals .strong{border-top:1px solid #1a1a1a;margin-top:4px;padding-top:9px;font-weight:800;font-size:15px}
.iv-totals .due{background:#1a1a1a;color:#fff;border-radius:6px;padding:10px 12px;margin-top:8px;font-weight:800;font-size:15px}.iv-totals .due span:last-child{color:var(--iv-d,#e0c488)}
.iv-paper.serif .iv-name,.iv-paper.serif .iv-title h1{font-family:'Cormorant Garamond',Georgia,serif;font-weight:600}.iv-paper.serif .iv-name{font-size:26px;line-height:1.1}.iv-paper.serif .iv-title h1{font-size:36px;letter-spacing:.14em;line-height:1.1}
.iv-cols{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin-top:26px}
.iv-box{font-size:12px}.iv-box p{margin:2px 0;white-space:pre-line}
.iv-pay td{padding:4px 8px 4px 0;font-size:12px;border:0}
.iv-foot{margin-top:30px;padding-top:14px;border-top:1px solid #ececec;text-align:center;color:#8a8a8a;font-size:11px}
@media (max-width:640px){.iv-paper{padding:26px 18px}.iv-head{flex-direction:column}.iv-studio{max-width:100%}.iv-title{text-align:left}.iv-meta{justify-content:start}.iv-meta dt,.iv-meta dd{text-align:left}.iv-sum{flex-direction:column}.iv-totals{width:100%}.iv-cols{grid-template-columns:1fr}}
@media print{@page{size:A4;margin:10mm}html,body{background:#fff!important}.no-print{display:none!important}.iv-paper{width:auto;margin:0;box-shadow:none;border-top-width:6px;padding:8px 4px}}
`;

  // d = { invoice, studio, client, payments }; returns the invoice as HTML (all values escaped).
  function render(d, o) {
    o = o || {}; const inv = d.invoice || {}, st = d.studio || {}, cl = d.client, cur = st.currency || 'INR', bank = st.bank || {};
    const items = Array.isArray(inv.items) ? inv.items : [], eff = effectiveStatus(inv, o.today), bal = balance(inv);
    const stampTxt = { paid: 'PAID', overdue: 'OVERDUE', void: 'VOID', draft: 'DRAFT', part_paid: 'PART PAID' }[eff];
    const line = (k, v, cls) => '<div' + (cls ? ' class="' + cls + '"' : '') + '><span>' + k + '</span><span>' + v + '</span></div>';
    const bankRows = [['Account name', bank.account_name], ['Account no.', bank.account_number], ['IFSC', bank.ifsc], ['Bank', [bank.bank, bank.branch].filter(Boolean).join(', ')], ['UPI', bank.upi]].filter(r => r[1]);
    const pays = Array.isArray(d.payments) ? d.payments : [];
    const look = typeof CT !== 'undefined' ? CT.pick(st) : null;   // the company's own style and colour
    return '<div class="iv-paper' + (look && look.style !== 'modern' ? ' serif' : '') + '"' + (look ? ' style="--iv:' + look.paper.line + ';--iv-t:' + look.paper.text + ';--iv-d:' + look.paper.dark + '"' : '') + '>' +
      '<div class="iv-head"><div class="iv-studio">' + (st.logo && /^https:\/\//.test(st.logo) ? '<img class="iv-logo" src="' + esc(st.logo) + '" alt="">' : '') +
        '<div class="iv-name">' + esc(st.name) + '</div>' + (st.address ? '<div class="iv-muted">' + esc(st.address) + '</div>' : '') +
        '<div class="iv-muted">' + [st.phone, st.email, st.instagram ? '@' + st.instagram : ''].filter(Boolean).map(esc).join('  ·  ') + '</div>' + (st.gstin ? '<div class="iv-muted">GSTIN: ' + esc(st.gstin) + '</div>' : '') + '</div>' +
        '<div class="iv-title"><h1>INVOICE</h1><div class="iv-num">' + esc(inv.number || inv.invoice_number) + '</div>' +
        '<dl class="iv-meta"><dt>Issued</dt><dd>' + esc(day(inv.issued_at) || '—') + '</dd><dt>Due</dt><dd>' + esc(day(inv.due_date) || 'On receipt') + '</dd></dl>' +
        (stampTxt ? '<div class="iv-stamp ' + eff + '">' + stampTxt + '</div>' : '') + '</div></div>' +
      '<div class="iv-bill"><div class="iv-label">Billed to</div>' + (cl ? '<div style="font-weight:700;font-size:14px">' + esc(cl.name) + '</div>' + (cl.contact && cl.contact !== cl.name ? '<div class="iv-muted">' + esc(cl.contact) + '</div>' : '') + (cl.address ? '<div class="iv-muted">' + esc(cl.address) + '</div>' : '') + (cl.gstin ? '<div class="iv-muted">GSTIN: ' + esc(cl.gstin) + '</div>' : '') : '<div class="iv-muted">—</div>') + '</div>' +
      ((inv.events || []).some(v => v && (v.name || v.date)) ? '<div class="iv-label">Events</div><table class="iv-pay" style="margin-bottom:16px">' + inv.events.filter(v => v && (v.name || v.date)).map(v => '<tr><td><b>' + esc(v.name || 'Event') + '</b></td><td>' + esc(day(v.date)) + '</td><td style="color:#6b6b6b">' + esc(v.venue || '') + '</td></tr>').join('') + '</table>' : '') +
      '<table class="iv-table"><thead><tr><th>#</th><th>Description</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>' +
        (items.length ? items.map((i, k) => '<tr><td class="n">' + (k + 1) + '</td><td>' + esc(i.description) + '</td><td class="r">' + esc(num(i.qty)) + '</td><td class="r">' + money(i.rate, cur) + '</td><td class="r">' + money(round2(num(i.qty) * num(i.rate)), cur) + '</td></tr>').join('') : '<tr><td colspan="5" class="iv-muted" style="text-align:center;padding:22px">No items yet</td></tr>') + '</tbody></table>' +
      '<div class="iv-sum"><div class="iv-words">Amount in words<b>' + esc(words(inv.total, cur)) + '</b></div><div class="iv-totals">' +
        line('Subtotal', money(inv.subtotal, cur)) + (num(inv.discount) ? line('Discount', '− ' + money(inv.discount, cur)) : '') + (num(inv.tax) || num(inv.tax_rate) ? line('GST (' + esc(num(inv.tax_rate)) + '%)', money(inv.tax, cur)) : '') +
        line('Total', money(inv.total, cur), 'strong') + (num(inv.amount_paid) ? line('Paid', '− ' + money(inv.amount_paid, cur)) : '') + line('Balance due', money(bal, cur), 'due') + '</div></div>' +
      '<div class="iv-cols"><div class="iv-box">' + (bankRows.length ? '<div class="iv-label">Pay to</div><table class="iv-pay">' + bankRows.map(r => '<tr><td style="color:#8a8a8a">' + r[0] + '</td><td><b>' + esc(r[1]) + '</b></td></tr>').join('') + '</table>' : '') +
        ((inv.schedule || []).some(p => num(p.percent)) ? '<div class="iv-label" style="margin-top:12px">Payment plan</div><table class="iv-pay">' + inv.schedule.filter(p => num(p.percent)).map(p => '<tr><td>' + esc(p.label || 'Payment') + ' (' + num(p.percent) + '%)</td><td><b>' + money(round2(num(inv.total) * num(p.percent) / 100), cur) + '</b></td><td style="color:#8a8a8a">' + esc(day(p.due)) + '</td></tr>').join('') + '</table>' : '') +
        (pays.length ? '<div class="iv-label" style="margin-top:12px">Payments received</div><table class="iv-pay">' + pays.map(p => '<tr><td style="color:#8a8a8a">' + esc(day(p.paid_at)) + '</td><td><b>' + money(p.amount, cur) + '</b></td><td style="color:#8a8a8a">' + esc(p.method || '') + '</td></tr>').join('') + '</table>' : '') + '</div>' +
        '<div class="iv-box">' + (inv.terms ? '<div class="iv-label">Terms</div><p>' + esc(inv.terms) + '</p>' : '') + (inv.notes ? '<div class="iv-label" style="margin-top:10px">Notes</div><p>' + esc(inv.notes) + '</p>' : '') + '</div></div>' +
      '<div class="iv-foot">Thank you for choosing ' + esc(st.name) + '. This is a computer-generated invoice.</div></div>';
  }

  return { esc, num, round2, calc, effectiveStatus, balance, words, money, day, todayStr, render, CSS };
});
