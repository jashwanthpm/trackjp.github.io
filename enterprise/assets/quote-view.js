/* One quotation design, used by the editor preview and the client's link. All text is escaped. */
window.QV = (function () {
  const THEMES = { gold: ['#c9a96e', '#dab77e'], rose: ['#e0788f', '#f0a0b2'], emerald: ['#34d399', '#6ee7b7'], sky: ['#60a5fa', '#93c5fd'] };
  const e = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = (d, o) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', o || { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const lines = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
  const ig = h => /^[\w.]{1,30}$/.test(h || '') ? '<a class="ig" href="https://www.instagram.com/' + h + '/" target="_blank" rel="noopener" aria-label="Instagram"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17 7v.01"/></svg>@' + h + '</a>' : '';
  const css = `.qv{max-width:560px;margin:auto;color:#a3a3a3;font:13.5px/1.65 'Plus Jakarta Sans',system-ui,sans-serif;background:radial-gradient(120% 360px at 50% 0,color-mix(in srgb,var(--a) 13%,transparent),transparent 70%),#0a0a0a;border:1px solid #ffffff12;border-radius:28px;padding:28px 22px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.qv *{box-sizing:border-box;margin:0;padding:0;overflow-wrap:anywhere}.qv .head{text-align:center}.qv .logo{width:48px;height:48px;border-radius:14px;object-fit:cover;border:1px solid color-mix(in srgb,var(--a) 30%,transparent)}
.qv h1{color:#fff;font-size:26px;line-height:1.25;margin:14px 0 4px}.qv h2{color:#fff;font-size:16px;margin:28px 0 10px}.qv b,.qv h3{color:#fff}.qv h3{font-size:15px}.qv small{font-size:12px;color:#8a8a8a}
.qv .box{border:1px solid #232323;background:#050505;border-radius:16px;padding:15px 16px;margin-bottom:10px;break-inside:avoid;white-space:normal}.qv .pre{white-space:pre-line}
.qv .row{display:flex;justify-content:space-between;gap:12px;padding:5px 0}.qv .crew{border-top:1px solid #1d1d1d;margin-top:10px;padding-top:6px}.qv .crew b{color:var(--a)}
.qv ul{list-style:none}.qv li{display:flex;gap:10px;padding:5px 0}.qv li:before{content:'✓';color:var(--a)}
.qv .price{text-align:center;border-color:color-mix(in srgb,var(--a) 45%,transparent)}.qv .big{font-size:36px;font-weight:800;color:var(--a);line-height:1.3}.qv .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.qv .two .box{text-align:center}
.qv .ig{display:inline-flex;align-items:center;gap:6px;color:var(--a)!important;font-size:12.5px;font-weight:700;text-decoration:none}.qv .greet{color:#d4d4d4;font-size:14px;margin-bottom:4px}
.qv .end{text-align:center;margin-top:28px}.qv .end a.cta{display:block;margin-top:14px;padding:13px;border-radius:14px;background:linear-gradient(135deg,var(--a),var(--b));color:#000;font-weight:800;text-decoration:none}`;
  function render(el, q, s) {
    if (!document.getElementById('qv-css')) document.head.insertAdjacentHTML('beforeend', '<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet"><style id="qv-css">' + css + '</style>');
    const t = THEMES[q.theme] || THEMES.gold, money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: s.currency || 'INR', maximumFractionDigits: 0 }).format(n);
    const total = Math.max(0, (+q.price || 0) - (+q.discount || 0)), adv = total * (+q.advance || 0) / 100, phone = String(s.phone || '').replace(/\D/g, '');
    const part = (title, inner, id) => inner ? '<h2' + (id ? ' data-part="' + id + '"' : '') + '>' + title + '</h2>' + inner : '';
    const note = text => text ? '<div class="box pre">' + e(text) + '</div>' : '';
    const list = text => lines(text).length ? '<ul class="box">' + lines(text).map(x => '<li><span>' + e(x) + '</span></li>').join('') + '</ul>' : '';
    el.className = 'qv'; el.style.cssText = '--a:' + t[0] + ';--b:' + t[1];
    el.innerHTML = '<div class="head">' + (/^https:\/\//.test(s.logo || '') ? '<img class="logo" src="' + e(s.logo) + '" alt=""><br>' : '') + '<b>' + e(s.name) + '</b>' + (ig(s.instagram) ? '<br>' + ig(s.instagram) : '') + '<h1>' + e(q.name || 'Your quotation') + '</h1>' + (q.greeting ? '<p class="greet">' + e(q.greeting) + '</p>' : '') + '<p>Your quotation' + (q.date ? ' • ' + day(q.date) : '') + '</p>' + (q.valid ? '<small>Valid until ' + day(q.valid) + '</small>' : '') + '</div>' +
      part('Events', (q.events || []).map(v => '<div class="box"><h3>' + e(v.name || 'Event') + '</h3><small>' + e([day(v.date), v.venue, v.hours ? v.hours + ' hours' : '', v.photos ? v.photos + ' photos' : ''].filter(Boolean).join(' • ')) + '</small>' + (Object.values(v.crew || {}).some(n => +n) ? '<div class="crew">' + Object.entries(v.crew).filter(x => +x[1]).map(x => '<div class="row"><span>' + e(x[0]) + '</span><b>' + +x[1] + '</b></div>').join('') + '</div>' : '') + (v.notes ? '<p class="pre">' + e(v.notes) + '</p>' : '') + '</div>').join(''), 'events') +
      part("What's included", list(q.deliverables), 'package') + part('Albums', note(q.album)) + part('Equipment', note(q.gear)) +
      part('Package', '<div class="box price">' + (+q.discount ? '<s>' + money(+q.price || 0) + '</s>' : '') + '<div class="big">' + money(total) + '</div></div><div class="two"><div class="box"><small>Advance (' + (+q.advance || 0) + '%)</small><br><b>' + money(adv) + '</b></div><div class="box"><small>Balance</small><br><b>' + money(total - adv) + '</b></div></div>', 'price') +
      part('Payment details', note(q.bank), 'pay') + part('Terms', list(q.terms)) +
      '<div class="end"><p class="pre">' + e(q.thanks) + '</p>' + (phone ? '<a class="cta" href="https://wa.me/' + (phone.length === 10 ? '91' : '') + phone + '" target="_blank" rel="noopener">Confirm on WhatsApp</a>' : '') + '</div>';
  }
  return { render, THEMES, ig };
})();
