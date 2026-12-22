/* The client's invoice view. Used by the invoice link and by the live preview in the studio. */
window.IV = (function () {
  function render(el, d) {
    if (!document.getElementById('iv-css')) { var st0 = document.createElement('style'); st0.id = 'iv-css'; st0.textContent = IV_CSS; document.head.appendChild(st0); }
    var inv = d.invoice, st = d.studio || {}, cl = d.client || {}, e = INV.esc, number = inv.number || inv.invoice_number || '', cur = st.currency, m = function (n) { return INV.money(n, cur); };
    var day = function (x) { return x ? new Date(String(x).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
    var bal = INV.balance(inv), eff = inv.status === 'draft' ? 'draft' : INV.effectiveStatus(inv), total = +inv.total || 0, paid = +inv.amount_paid || 0, pct = total ? Math.min(100, Math.round(paid / total * 100)) : 0, bank = st.bank || {}, pays = d.payments || [], items = inv.items || [];
    var label = { draft: 'Draft', paid: 'Fully paid', part_paid: 'Part paid', issued: 'Payment pending', overdue: 'Overdue', void: 'Cancelled' }[eff] || eff;
    var bankRows = [['Account name', bank.account_name], ['Account no.', bank.account_number], ['IFSC', bank.ifsc], ['Bank', [bank.bank, bank.branch].filter(Boolean).join(', ')], ['UPI', bank.upi]].filter(function (r) { return r[1]; });
    var booked = '';
    if (d.quote) {
      var evs = (d.quote.events || []).map(function (v) {
        var crew = Object.keys(v.crew || {}).filter(function (k) { return +v.crew[k]; }).map(function (k) { return '<div class="row"><span>' + e(k) + '</span><b>' + +v.crew[k] + '</b></div>'; }).join('');
        return '<div class="box"><b>' + e(v.name || 'Event') + '</b><br><small>' + e([day(v.date), v.venue, v.hours ? v.hours + ' hours' : '', v.photos ? v.photos + ' photos' : ''].filter(Boolean).join(' \u2022 ')) + '</small>' + (crew ? '<div style="margin-top:8px">' + crew + '</div>' : '') + (v.notes ? '<p style="margin-top:8px">' + e(v.notes) + '</p>' : '') + '</div>';
      }).join('');
      var inc = String(d.quote.deliverables || '').split('\n').filter(function (x) { return x.trim(); }).map(function (x) { return '<div class="row"><span>\u2713 ' + e(x.trim()) + '</span></div>'; }).join('');
      booked = '<h2>What you booked</h2>' + evs + (inc ? '<div class="box">' + inc + '</div>' : '') + (d.quote.album ? '<div class="box pre"><small>Albums</small><br>' + e(d.quote.album) + '</div>' : '');
    }
    el.className = 'ivc';
    el.innerHTML = '<div class="head">' + (/^https:\/\//.test(st.logo || '') ? '<img class="logo" src="' + e(st.logo) + '" alt=""><br>' : '') + '<b>' + e(st.name) + '</b><h1>' + e(cl.name || 'Your invoice') + '</h1><small>Invoice ' + e(number) + (inv.issued_at ? ' \u2022 ' + day(inv.issued_at) : '') + '</small><br><span class="pill ' + eff + '">' + label + '</span></div>' +
      '<h2>Your package</h2><div class="box" style="text-align:center"><small>Total</small><div class="big">' + m(total) + '</div><div class="bar"><i style="width:' + pct + '%"></i></div><small>' + pct + '% paid</small></div>' +
      '<div class="two"><div class="box"><small>Paid so far</small><br><b style="color:#4ade80">' + m(paid) + '</b></div><div class="box"><small>Balance</small><br><b>' + m(bal) + '</b></div></div>' +
      (bal > 0 && eff !== 'void' && inv.due_date ? '<p class="next">' + (eff === 'overdue' ? 'Balance was due on ' : 'Next payment due by ') + day(inv.due_date) + '</p>' : '') +
      '<h2>Payments received</h2><div class="box tl">' + (pays.length ? pays.map(function (p) { return '<div class="row"><span><i class="dot"></i><span>' + day(p.paid_at) + (p.method ? '<br><small>' + e(p.method) + '</small>' : '') + '</span></span><b>' + m(p.amount) + '</b></div>'; }).join('') : '<small>No payments yet. They will appear here as soon as the studio records them.</small>') + '</div>' + booked +
      (items.length ? '<h2>What this covers</h2><div class="box">' + items.map(function (i) { return '<div class="row"><span>' + e(i.description) + (+i.qty > 1 ? ' <small>x ' + e(i.qty) + '</small>' : '') + '</span><b>' + m((+i.qty || 0) * (+i.rate || 0)) + '</b></div>'; }).join('') + (+inv.discount ? '<div class="row"><span>Discount</span><b>- ' + m(inv.discount) + '</b></div>' : '') + (+inv.tax ? '<div class="row"><span>Tax (' + e(inv.tax_rate) + '%)</span><b>' + m(inv.tax) + '</b></div>' : '') + '</div>' : '') +
      (d.quote_token && /^[a-f0-9]{32}$/.test(d.quote_token) ? '<a class="btn" style="background:none;border:1px solid #c9a96e;color:#c9a96e" href="/enterprise/quote-view.html?t=' + d.quote_token + '">View your quotation</a>' : '') +
      (bal > 0 && eff !== 'void' && bankRows.length ? '<h2>How to pay</h2><div class="box">' + bankRows.map(function (r) { return '<div class="row"><small>' + r[0] + '</small><b>' + e(r[1]) + '</b></div>'; }).join('') + '</div><a id="upi" class="btn" style="display:none">Pay with UPI</a>' : '') +
      (inv.terms || inv.notes ? '<h2>Notes</h2><div class="box pre">' + e([inv.notes, inv.terms].filter(Boolean).join('\n\n')) + '</div>' : '') +
      '<div class="end"><p>Thank you for choosing ' + e(st.name) + '.</p>' + (st.phone ? '<a class="btn" href="tel:' + e(st.phone) + '">Call ' + e(st.name) + '</a>' : '') + '</div>';
    var u = el.querySelector('#upi');
    if (u && bank.upi && /^[\w.\-]{2,256}@[\w.\-]{2,64}$/.test(bank.upi) && /Android|iPhone|iPad/i.test(navigator.userAgent)) { u.href = 'upi://pay?pa=' + encodeURIComponent(bank.upi) + '&pn=' + encodeURIComponent(st.name || '') + '&am=' + bal.toFixed(2) + '&cu=INR&tn=' + encodeURIComponent('Invoice ' + number); u.style.display = 'block'; }
  }
  var IV_CSS = `.ivc{max-width:560px;margin:auto;color:#a3a3a3;font:14px/1.65 'Plus Jakarta Sans',system-ui,sans-serif;background:radial-gradient(120% 360px at 50% 0,rgba(201,169,110,.13),transparent 70%),#0a0a0a;border:1px solid #ffffff12;border-radius:28px;padding:28px 22px;box-shadow:0 0 60px #0006}
.ivc *{box-sizing:border-box;margin:0;padding:0;overflow-wrap:anywhere}.ivc .head{text-align:center}.ivc .logo{width:48px;height:48px;border-radius:14px;object-fit:cover;border:1px solid #c9a96e4d;margin-bottom:6px}
.ivc .head b,.ivc h1,.ivc h2,.ivc .box b{color:#fff}.ivc h1{font-size:24px;line-height:1.3;margin:12px 0 2px}.ivc h2{font-size:16px;margin:28px 0 10px;color:#fff}.ivc small{font-size:12px;color:#8a8a8a}
.ivc .pill{display:inline-block;margin-top:10px;padding:4px 14px;border-radius:99px;font-size:12px;font-weight:800;border:1px solid}.ivc .paid{color:#4ade80}.ivc .part_paid,.ivc .issued,.ivc .draft{color:#c9a96e}.ivc .overdue{color:#f87171}.ivc .void{color:#8a8a8a}
.ivc .box{border:1px solid #232323;background:#050505;border-radius:16px;padding:15px 16px;margin-bottom:10px}.ivc .big{font-size:38px;font-weight:800;line-height:1.25;background:linear-gradient(135deg,#c9a96e,#dab77e);-webkit-background-clip:text;background-clip:text;color:transparent}
.ivc .bar{height:8px;border-radius:9px;background:#1b1b1b;margin:14px 0 4px;overflow:hidden}.ivc .bar i{display:block;height:100%;background:linear-gradient(90deg,#c9a96e,#dab77e);border-radius:9px}
.ivc .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ivc .two .box{text-align:center;margin:0}.ivc .two b{font-size:18px}.ivc .row{display:flex;justify-content:space-between;gap:12px;padding:6px 0}.ivc .row+.row{border-top:1px solid #1b1b1b}.ivc .row b{white-space:nowrap}
.ivc .tl .row{align-items:center}.ivc .dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:#4ade80;flex:none;margin-right:12px}.ivc .next{color:#c9a96e;font-weight:700;margin-top:10px;text-align:center}
.ivc .pre{white-space:pre-line}.ivc .btn{display:block;margin-top:14px;padding:13px;border-radius:14px;background:linear-gradient(135deg,#c9a96e,#dab77e);color:#000;font-weight:800;text-decoration:none;text-align:center}.ivc .end{text-align:center;margin-top:28px}`;
  return { render: render };
})();
