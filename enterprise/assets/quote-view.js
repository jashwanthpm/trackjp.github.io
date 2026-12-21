/* One quotation design, used by the editor preview and the client's link. All text is escaped. */
window.QV = (function () {
  const THEMES = { noir: ['#0b0a09', '#f5efe4', '#d6ad60'], ivory: ['#f7f2ea', '#1d1915', '#a5642a'], crimson: ['#16070a', '#fbeeee', '#ff5470'], emerald: ['#04130f', '#e9fbf4', '#3ddc97'], royal: ['#0a0a1f', '#eeeeff', '#8f8bff'] };
  const e = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const css = `.qv{--bg:#0b0a09;--fg:#f5efe4;--a:#d6ad60;background:var(--bg);color:var(--fg);font:14px/1.65 'Plus Jakarta Sans',system-ui,sans-serif;border-radius:22px;overflow:hidden;container-type:inline-size;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.qv *{box-sizing:border-box}.qv h1,.qv h2,.qv h3,.qv .big{font-family:Syne,sans-serif;line-height:1.1;margin:0;overflow-wrap:anywhere}.qv section{padding:30px clamp(18px,6cqw,56px)}
.qv .hero{min-height:420px;display:flex;flex-direction:column;justify-content:space-between;gap:40px;background:radial-gradient(90% 70% at 100% 0,color-mix(in srgb,var(--a) 45%,transparent),transparent 70%)}
.qv img{width:74px;height:74px;object-fit:cover;border-radius:50%;border:2px solid var(--a)}.qv h1{font-size:clamp(38px,11cqw,88px);font-weight:800}.qv h2{font-size:26px;color:var(--a);margin-bottom:16px}
.qv .meta{display:flex;flex-wrap:wrap;gap:10px 34px}.qv small{display:block;opacity:.65}
.qv .ev{border:1px solid color-mix(in srgb,var(--a) 35%,transparent);border-radius:20px;padding:22px;margin-bottom:16px;break-inside:avoid;background:color-mix(in srgb,var(--fg) 4%,transparent)}.qv h3{font-size:24px}
.qv .crew{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-top:16px}.qv .crew div{border-top:2px solid var(--a);padding-top:8px}.qv .crew b{display:block;font:800 30px Syne,sans-serif}
.qv .pre{white-space:pre-line;overflow-wrap:anywhere}.qv .price{background:var(--a);color:var(--bg);text-align:center;break-inside:avoid}.qv .big{font-size:clamp(40px,13cqw,96px);font-weight:800}
.qv .end{text-align:center}.qv .end h2{font-size:34px}`;
  function render(el, q, s) {
    if (!document.getElementById('qv-css')) document.head.insertAdjacentHTML('beforeend', '<link href="https://fonts.googleapis.com/css2?family=Syne:wght@700;800&family=Plus+Jakarta+Sans:wght@400;600;800&display=swap" rel="stylesheet"><style id="qv-css">' + css + '</style>');
    const t = THEMES[q.theme] || THEMES.noir, money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: s.currency || 'INR', maximumFractionDigits: 0 }).format(n);
    const total = Math.max(0, (+q.price || 0) - (+q.discount || 0)), adv = total * (+q.advance || 0) / 100;
    const block = (title, text) => text ? '<section><h2>' + title + '</h2><div class="pre">' + e(text) + '</div></section>' : '';
    el.className = 'qv'; el.style.cssText = '--bg:' + t[0] + ';--fg:' + t[1] + ';--a:' + t[2];
    el.innerHTML = '<section class="hero"><div>' + (/^https:\/\//.test(s.logo || '') ? '<img src="' + e(s.logo) + '" alt="">' : '') + '<h3>' + e(s.name) + '</h3><small>' + e([s.phone, s.email, s.address].filter(Boolean).join(' | ')) + '</small></div><div><h1>' + e(q.name || 'Your celebration') + '</h1><p>A quotation made for you</p></div><div class="meta">' + [['Quotation date', day(q.date)], ['Valid until', day(q.valid)], ['Phone', q.phone]].filter(x => x[1]).map(x => '<div><small>' + x[0] + '</small>' + e(x[1]) + '</div>').join('') + '</div></section>' +
      '<section><h2>Your events</h2>' + (q.events || []).map((v, i) => '<div class="ev"><small>Event ' + (i + 1) + '</small><h3>' + e(v.name || 'Event') + '</h3><div>' + e([day(v.date), v.venue, v.hours ? v.hours + ' hours' : ''].filter(Boolean).join(' | ')) + '</div><div class="crew">' + Object.entries(v.crew || {}).filter(x => +x[1]).map(x => '<div><b>' + +x[1] + '</b>' + e(x[0]) + '</div>').join('') + '</div><p class="pre">' + e(v.notes) + '</p></div>').join('') + '</section>' +
      block('Deliverables', q.deliverables) + block('Albums', q.album) + block('Our equipment', q.gear) +
      '<section class="price"><div>Complete package</div>' + (+q.discount ? '<s>' + money(+q.price || 0) + '</s>' : '') + '<div class="big">' + money(total) + '</div><p>Advance to book: <b>' + money(adv) + '</b> | Balance: <b>' + money(total - adv) + '</b></p></section>' +
      block('Bank details', q.bank) + block('Terms and conditions', q.terms) + '<section class="end"><h2>Thank you</h2><p class="pre">' + e(q.thanks) + '</p></section>';
  }
  return { render, THEMES };
})();
