/* One quotation design, used by the editor preview and the client's link. All text is escaped. */
window.QV = (function () {
  const THEMES = { gold: ['#c9a96e', '#dab77e'], rose: ['#e0788f', '#f0a0b2'], emerald: ['#34d399', '#6ee7b7'], sky: ['#60a5fa', '#93c5fd'] };
  const e = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const css = `.qv{color:#d4d4d4;font:14px/1.7 'Plus Jakarta Sans',system-ui,sans-serif;background:radial-gradient(120% 520px at 50% 0,color-mix(in srgb,var(--a) 15%,transparent),transparent 70%),#0a0a0a;border:1px solid #ffffff12;border-radius:28px;padding:10px clamp(14px,5cqw,44px) 34px;box-shadow:0 0 60px #00000073;container-type:inline-size;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.qv *{box-sizing:border-box}.qv h1,.qv h2,.qv h3,.qv .big{color:#fff;margin:0;line-height:1.25;font-weight:800;overflow-wrap:anywhere}.qv section{margin-top:28px}
.qv .hero{text-align:center;padding-top:20px}.qv img{width:60px;height:60px;object-fit:cover;border-radius:16px;border:1px solid color-mix(in srgb,var(--a) 35%,transparent);margin-bottom:8px}
.qv h1{font-size:clamp(26px,7cqw,40px);margin:26px 0 4px}.qv h2{font-size:17px;margin-bottom:12px}.qv h3{font-size:17px}.qv small{display:block;color:#8a8a8a}
.qv .meta{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:16px}.qv .meta div{border:1px solid #2a2a2a;border-radius:999px;padding:6px 16px;color:#fff}.qv .meta small{display:inline;margin-right:6px}
.qv .ev,.qv .box,.qv .price{border:1px solid #262626;border-radius:20px;background:#050505;padding:20px;break-inside:avoid}.qv .ev{margin-bottom:12px}
.qv .crew{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.qv .crew div{border:1px solid color-mix(in srgb,var(--a) 40%,transparent);border-radius:999px;padding:7px 15px;font-weight:600;color:#fff}.qv .crew b{color:var(--a);margin-right:7px}
.qv .pre{white-space:pre-line;overflow-wrap:anywhere}.qv .price{text-align:center;border-color:color-mix(in srgb,var(--a) 45%,transparent);background:radial-gradient(90% 100% at 50% 0,color-mix(in srgb,var(--a) 20%,transparent),transparent),#050505;padding:28px 18px}
.qv .big{font-size:clamp(36px,10cqw,58px);background:linear-gradient(135deg,var(--a),var(--b));-webkit-background-clip:text;background-clip:text;color:transparent}
.qv .end{text-align:center}`;
  function render(el, q, s) {
    if (!document.getElementById('qv-css')) document.head.insertAdjacentHTML('beforeend', '<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;800&display=swap" rel="stylesheet"><style id="qv-css">' + css + '</style>');
    const t = THEMES[q.theme] || THEMES.gold, money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: s.currency || 'INR', maximumFractionDigits: 0 }).format(n);
    const total = Math.max(0, (+q.price || 0) - (+q.discount || 0)), adv = total * (+q.advance || 0) / 100;
    const block = (title, text) => text ? '<section><h2>' + title + '</h2><div class="box pre">' + e(text) + '</div></section>' : '';
    el.className = 'qv'; el.style.cssText = '--a:' + t[0] + ';--b:' + t[1];
    el.innerHTML = '<section class="hero"><div>' + (/^https:\/\//.test(s.logo || '') ? '<img src="' + e(s.logo) + '" alt="">' : '') + '<h3>' + e(s.name) + '</h3><small>' + e([s.phone, s.email, s.address].filter(Boolean).join(' | ')) + '</small></div><div><h1>' + e(q.name || 'Your celebration') + '</h1><p>A quotation made for you</p></div><div class="meta">' + [['Quotation date', day(q.date)], ['Valid until', day(q.valid)], ['Phone', q.phone]].filter(x => x[1]).map(x => '<div><small>' + x[0] + '</small>' + e(x[1]) + '</div>').join('') + '</div></section>' +
      '<section><h2>Your events</h2>' + (q.events || []).map((v, i) => '<div class="ev"><small>Event ' + (i + 1) + '</small><h3>' + e(v.name || 'Event') + '</h3><div>' + e([day(v.date), v.venue, v.hours ? v.hours + ' hours' : ''].filter(Boolean).join(' | ')) + '</div><div class="crew">' + Object.entries(v.crew || {}).filter(x => +x[1]).map(x => '<div><b>' + +x[1] + '</b>' + e(x[0]) + '</div>').join('') + '</div><p class="pre">' + e(v.notes) + '</p></div>').join('') + '</section>' +
      block('Deliverables', q.deliverables) + block('Albums', q.album) + block('Our equipment', q.gear) +
      '<section class="price"><div>Complete package</div>' + (+q.discount ? '<s>' + money(+q.price || 0) + '</s>' : '') + '<div class="big">' + money(total) + '</div><p>Advance to book: <b>' + money(adv) + '</b> | Balance: <b>' + money(total - adv) + '</b></p></section>' +
      block('Bank details', q.bank) + block('Terms and conditions', q.terms) + '<section class="end"><h2>Thank you</h2><p class="pre">' + e(q.thanks) + '</p></section>';
  }
  return { render, THEMES };
})();
