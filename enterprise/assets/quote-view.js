/* One quotation design, used by the editor preview and the client's link. The colours and fonts come from the company's client theme. All text is escaped. */
window.QV = (function () {
  const e = CT.esc, day = (d, o) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', o || { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const lines = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
  function render(el, q, s) {
    const money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: s.currency || 'INR', maximumFractionDigits: 0 }).format(n);
    const total = Math.max(0, (+q.price || 0) - (+q.discount || 0)), adv = total * (+q.advance || 0) / 100, link = CT.wa(s.phone);
    const part = (title, inner, id) => inner ? '<h2' + (id ? ' data-part="' + id + '"' : '') + '>' + CT.emph(title) + '</h2>' + inner : '';
    const note = text => text ? '<div class="box pre">' + e(text) + '</div>' : '';
    const list = text => lines(text).length ? '<ul class="box">' + lines(text).map(x => '<li><span>' + e(x) + '</span></li>').join('') + '</ul>' : '';
    el.className = 'cv qv'; CT.apply(el, s);
    el.innerHTML = CT.brand(s) + '<div class="top"><small>Quotation' + (q.date ? ' · ' + day(q.date) : '') + (q.valid ? ' · valid until ' + day(q.valid) : '') + '</small><h1>' + CT.emph(q.name || 'Your quotation') + '</h1>' + (q.greeting ? '<p class="greet">' + e(q.greeting) + '</p>' : '') + '</div>' +
      part('Your events', (q.events || []).map(v => '<div class="box"><h3>' + e(v.name || 'Event') + '</h3><small>' + e([day(v.date), v.venue, v.hours ? v.hours + ' hours' : '', v.photos ? v.photos + ' photos' : ''].filter(Boolean).join(' · ')) + '</small>' + (Object.values(v.crew || {}).some(n => +n) ? '<div class="crew">' + Object.entries(v.crew).filter(x => +x[1]).map(x => '<div class="row"><span>' + e(x[0]) + '</span><b>' + +x[1] + '</b></div>').join('') + '</div>' : '') + (v.notes ? '<p class="pre">' + e(v.notes) + '</p>' : '') + '</div>').join(''), 'events') +
      part("What's included", list(q.deliverables), 'package') + part('Albums', note(q.album)) + part('Equipment', note(q.gear)) +
      part('Your package', '<div class="box price">' + (q.pkg && q.pkg.name ? '<h3>' + e(q.pkg.name) + '</h3>' : '') + (+q.discount ? '<s>' + money(+q.price || 0) + '</s>' : '') + '<div class="big">' + money(total) + '</div></div><div class="two"><div class="box"><small>Advance (' + (+q.advance || 0) + '%)</small><br><b>' + money(adv) + '</b></div><div class="box"><small>Balance</small><br><b>' + money(total - adv) + '</b></div></div>', 'price') +
      part('Payment details', note(q.bank), 'pay') + part('Good to know', list(q.terms)) +
      '<div class="end"><p class="pre">' + e(q.thanks) + '</p>' + (link ? '<a class="cta" href="' + link + '" target="_blank" rel="noopener">Confirm on WhatsApp</a>' : '') + '</div>';
  }
  return { render };
})();
