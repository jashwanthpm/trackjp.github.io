/* The client's invoice view. Used by the invoice link and by the live preview in the studio. */
window.IV = (function () {
  function render(el, d) {
    if (!document.getElementById('iv-css')) { var st0 = document.createElement('style'); st0.id = 'iv-css'; st0.textContent = IV_CSS; document.head.appendChild(st0); }
    var inv = d.invoice, st = d.studio || {}, cl = d.client || {}, e = INV.esc, number = inv.number || inv.invoice_number || '', cur = st.currency, m = function (n) { return INV.money(n, cur); };
    var day = function (x) { return x ? new Date(String(x).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
    var bal = INV.balance(inv), eff = inv.status === 'draft' ? 'draft' : INV.effectiveStatus(inv), total = +inv.total || 0, paid = +inv.amount_paid || 0, pct = total ? Math.min(100, Math.round(paid / total * 100)) : 0, bank = st.bank || {}, pays = d.payments || [], items = inv.items || [];
    var label = { draft: 'Draft', paid: 'Fully paid', part_paid: 'Part paid', issued: 'Payment pending', overdue: 'Overdue', void: 'Cancelled' }[eff] || eff;
    var bankRows = [['Account name', bank.account_name], ['Account no.', bank.account_number], ['IFSC', bank.ifsc], ['Bank', [bank.bank, bank.branch].filter(Boolean).join(', ')], ['UPI', bank.upi]].filter(function (r) { return r[1]; });
    var booked = '', q = d.quote || {}, own = (inv.events || []).filter(function (v) { return v && (v.name || v.date || v.venue); }), evl = own.length ? own : (q.events || []);
    var evs = evl.map(function (v) {
      var crew = Object.keys(v.crew || {}).filter(function (k) { return +v.crew[k]; }).map(function (k) { return '<div class="row"><span>' + e(k) + '</span><b>' + +v.crew[k] + '</b></div>'; }).join('');
      return '<div class="box"><b>' + e(v.name || 'Event') + '</b><br><small>' + e([day(v.date), v.venue, v.hours ? v.hours + ' hours' : '', v.photos ? v.photos + ' photos' : ''].filter(Boolean).join(' \u00b7 ')) + '</small>' + (crew ? '<div class="crew">' + crew + '</div>' : '') + (v.notes ? '<p style="margin-top:8px">' + e(v.notes) + '</p>' : '') + '</div>';
    }).join('');
    var inc = String(q.deliverables || '').split('\n').filter(function (x) { return x.trim(); }).map(function (x) { return '<div class="row"><span>\u2713 ' + e(x.trim()) + '</span></div>'; }).join('');
    if (evs) booked += '<h2 data-part="events">' + CT.emph('Your events') + '</h2>' + evs;
    if (inc) booked += '<h2>' + CT.emph('What\'s included') + '</h2><div class="box">' + inc + '</div>' + (q.album ? '<div class="box pre"><small>Albums</small><br>' + e(q.album) + '</div>' : '');
    // The payment plan: each step is paid once the money received covers it.
    var run = 0, plan = (inv.schedule || []).filter(function (p) { return +p.percent > 0; }).map(function (p) {
      var amt = INV.round2(total * p.percent / 100); run = INV.round2(run + amt); var ok = total > 0 && paid + 0.01 >= run, late = !ok && p.due && p.due < INV.todayStr() && ['draft', 'void'].indexOf(eff) < 0;
      return '<div class="row"><span><i class="dot' + (ok ? '' : ' off') + '"></i><span>' + e(p.label || 'Payment') + '<br><small>' + (+p.percent) + '%' + (p.due ? ' \u00b7 ' + (late ? 'was due ' : 'due ') + day(p.due) : '') + '</small></span></span><b>' + (ok ? '<em>Paid</em> ' : '') + m(amt) + '</b></div>';
    }).join('');
    el.className = 'cv ivc'; CT.apply(el, st);
    el.innerHTML = CT.brand(st) + '<div class="top"><small>Invoice ' + e(number) + (inv.issued_at ? ' \u00b7 ' + day(inv.issued_at) : '') + '</small><h1>' + CT.emph(cl.name || 'Your invoice') + '</h1><span class="pill ' + eff + '">' + label + '</span></div>' +
      '<h2 data-part="price">' + CT.emph('Your package') + '</h2><div class="box price"><small>Total</small><div class="big">' + m(total) + '</div><div class="bar"><i style="width:' + pct + '%"></i></div><small>' + pct + '% paid</small></div>' +
      '<div class="two"><div class="box"><small>Paid so far</small><br><b class="okc">' + m(paid) + '</b></div><div class="box"><small>Balance</small><br><b>' + m(bal) + '</b></div></div>' +
      (bal > 0 && eff !== 'void' && inv.due_date ? '<p class="next">' + (eff === 'overdue' ? 'Balance was due on ' : 'Next payment due by ') + day(inv.due_date) + '</p>' : '') +
      (d.track_token && /^[a-f0-9]{32}$/.test(d.track_token) ? '<a class="cta" href="/track/?t=' + d.track_token + '">Track your events and delivery</a>' : '') + booked +
      (plan ? '<h2 data-part="plan">' + CT.emph('Payment plan') + '</h2><div class="box tl">' + plan + '</div>' : '') +
      '<h2>' + CT.emph('Payments received') + '</h2><div class="box tl">' + (pays.length ? pays.map(function (p) { return '<div class="row"><span><i class="dot"></i><span>' + day(p.paid_at) + (p.method ? '<br><small>' + e(p.method) + '</small>' : '') + '</span></span><b>' + m(p.amount) + '</b></div>'; }).join('') : '<small>No payments yet. They will appear here as soon as the studio records them.</small>') + '</div>' +
      (items.length ? '<h2 data-part="items">' + CT.emph('What this covers') + '</h2><div class="box">' + items.map(function (i) { return '<div class="row"><span>' + e(i.description) + (+i.qty > 1 ? ' <small>x ' + e(i.qty) + '</small>' : '') + '</span><b>' + m((+i.qty || 0) * (+i.rate || 0)) + '</b></div>'; }).join('') + (+inv.discount ? '<div class="row"><span>Discount</span><b>- ' + m(inv.discount) + '</b></div>' : '') + (+inv.tax ? '<div class="row"><span>Tax (' + e(inv.tax_rate) + '%)</span><b>' + m(inv.tax) + '</b></div>' : '') + '</div>' : '') +
      (d.quote_token && /^[a-f0-9]{32}$/.test(d.quote_token) ? '<a class="cta line" href="/enterprise/quote-view.html?t=' + d.quote_token + '">View your quotation</a>' : '') +
      (bal > 0 && eff !== 'void' && bankRows.length ? '<h2>' + CT.emph('How to pay') + '</h2><div class="box">' + bankRows.map(function (r) { return '<div class="row"><small>' + r[0] + '</small><b>' + e(r[1]) + '</b></div>'; }).join('') + '</div><a id="upi" class="cta" style="display:none">Pay with UPI</a>' : '') +
      (inv.terms || inv.notes ? '<h2 data-part="pay">' + CT.emph('Notes') + '</h2><div class="box pre">' + e([inv.notes, inv.terms].filter(Boolean).join('\n\n')) + '</div>' : '') +
      '<div class="end"><p>Thank you for choosing ' + e(st.name) + '.</p>' + (st.phone ? '<a class="cta" href="tel:' + e(st.phone) + '">Call ' + e(st.name) + '</a>' : '') + '</div>';
    var u = el.querySelector('#upi');
    if (u && bank.upi && /^[\w.\-]{2,256}@[\w.\-]{2,64}$/.test(bank.upi) && /Android|iPhone|iPad/i.test(navigator.userAgent)) { u.href = 'upi://pay?pa=' + encodeURIComponent(bank.upi) + '&pn=' + encodeURIComponent(st.name || '') + '&am=' + bal.toFixed(2) + '&cu=INR&tn=' + encodeURIComponent('Invoice ' + number); u.style.display = 'flex'; }
  }
  var IV_CSS = `.ivc .pill{display:inline-block;margin-top:12px;padding:4px 14px;border-radius:99px;font-size:12.5px;font-weight:700;border:1px solid}.ivc .paid,.ivc .okc,.ivc .tl em{color:var(--c-ok)}.ivc .part_paid,.ivc .issued,.ivc .draft{color:var(--a)}.ivc .overdue{color:var(--c-bad)}.ivc .void{color:var(--c-mu)}
.ivc .bar{height:8px;border-radius:9px;background:var(--c-line);margin:14px 0 4px;overflow:hidden}.ivc .bar i{display:block;height:100%;background:linear-gradient(90deg,var(--a),var(--b));border-radius:9px}
.ivc .row+.row{border-top:1px solid var(--c-line)}.ivc .tl .row{align-items:center}.ivc .dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--c-ok);flex:none;margin-right:12px}.ivc .dot.off{background:none;border:2px solid var(--c-off)}.ivc .tl .row>span{display:flex;align-items:center}.ivc .tl em{font-style:normal;font-size:12px;margin-right:4px}.ivc .next{color:var(--a);font-weight:700;margin-top:4px;text-align:center}`;
  return { render: render };
})();
