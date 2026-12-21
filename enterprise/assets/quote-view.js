/* One quotation design, used by the editor preview and the client's link. All text is escaped. */
window.QV = (function () {
  const THEMES = { gold: ['#0a0a0a', '#c9a96e', '#0a0a0a', '#8a6b33'], rose: ['#3d1424', '#c9466a', '#fff', '#c9466a'], emerald: ['#0c2e26', '#168a68', '#fff', '#168a68'], sky: ['#10213f', '#2f6fd6', '#fff', '#2f6fd6'] };
  const e = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = (d, o) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', o || { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const lines = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
  const css = `.qv{background:#fbf8f3;color:#2a2723;font:15px/1.65 'Plus Jakarta Sans',system-ui,sans-serif;border-radius:22px;overflow:hidden;container-type:inline-size;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.qv *{box-sizing:border-box;margin:0;padding:0;overflow-wrap:anywhere}.qv section{padding:34px 7cqw 0}
.qv .top{background:var(--d);color:#fff;padding:28px 7cqw 90px;border-bottom:6px solid var(--a)}.qv .brand{display:flex;align-items:center;gap:12px;font-weight:800}.qv .brand img{width:52px;height:52px;border-radius:50%;object-fit:cover}
.qv h1{font-size:clamp(34px,8cqw,68px);line-height:1.08;letter-spacing:-.02em;margin-top:46px}.qv .top p{opacity:.75}
.qv .strip{display:flex;flex-wrap:wrap;gap:14px 40px;background:#fff;margin:-44px 7cqw 0;padding:20px 24px;border-radius:18px;box-shadow:0 14px 40px #0000001a}.qv small{display:block;font-size:12px;color:#8b847a}
.qv h2{font-size:22px;color:var(--d);margin-bottom:16px}
.qv .ticket{display:flex;background:#fff;border-radius:18px;box-shadow:0 6px 24px #00000012;margin-bottom:16px;overflow:hidden;break-inside:avoid}
.qv .stub{width:130px;flex:none;background:var(--a);color:var(--on);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;border-right:3px dashed #fbf8f3}.qv .stub b{font-size:46px;line-height:1}
.qv .body{padding:20px 22px;flex:1;min-width:0}.qv h3{font-size:21px;color:var(--d)}
.qv .crew{display:flex;flex-wrap:wrap;gap:10px 26px;margin-top:14px;padding-top:14px;border-top:1px solid #eee7dc}.qv .crew b{font-size:26px;color:var(--ink);margin-right:8px;vertical-align:middle}
.qv ul,.qv ol{list-style:none}.qv .inc{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px}.qv .inc li{background:#fff;border-radius:14px;padding:14px 16px;display:flex;gap:10px;font-weight:600}.qv .inc li:before{content:'✓';color:var(--ink);font-weight:800}
.qv .price{margin:40px 7cqw 0;background:var(--d);color:#fff;border-radius:22px;padding:30px;break-inside:avoid}.qv .price small{color:#ffffffb0}.qv .big{color:var(--a)}.qv h1{color:#fff}.qv .big{font-size:clamp(40px,10cqw,72px);font-weight:800;line-height:1.1}
.qv .pay{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:20px}.qv .pay div{border-top:4px solid var(--a);padding-top:10px;font-size:20px;font-weight:800}
.qv .note{background:#fff;border-radius:16px;padding:18px 20px;white-space:pre-line}
.qv ol{counter-reset:t}.qv ol li{counter-increment:t;display:flex;gap:14px;padding:11px 0;border-bottom:1px solid #eae3d8}.qv ol li:before{content:counter(t);color:var(--ink);font-weight:800;min-width:18px}
.qv .end{text-align:center;padding:44px 7cqw}.qv .end a{display:inline-block;margin:16px 5px 0;padding:11px 24px;border-radius:99px;background:var(--a);color:var(--on);font-weight:700;text-decoration:none}
@container (max-width:520px){.qv .ticket{display:block}.qv .stub{width:auto;flex-direction:row;gap:10px;border-right:0;border-bottom:3px dashed #fbf8f3}.qv .stub b{font-size:30px}}`;
  function render(el, q, s) {
    if (!document.getElementById('qv-css')) document.head.insertAdjacentHTML('beforeend', '<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet"><style id="qv-css">' + css + '</style>');
    const t = THEMES[q.theme] || THEMES.gold, money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: s.currency || 'INR', maximumFractionDigits: 0 }).format(n);
    const total = Math.max(0, (+q.price || 0) - (+q.discount || 0)), adv = total * (+q.advance || 0) / 100, phone = String(s.phone || '').replace(/\D/g, '');
    const part = (title, inner) => inner ? '<section><h2>' + title + '</h2>' + inner + '</section>' : '';
    const note = text => text ? '<div class="note">' + e(text) + '</div>' : '';
    const inc = lines(q.deliverables);
    el.className = 'qv'; el.style.cssText = '--d:' + t[0] + ';--a:' + t[1] + ';--on:' + t[2] + ';--ink:' + t[3];
    el.innerHTML = '<div class="top"><div class="brand">' + (/^https:\/\//.test(s.logo || '') ? '<img src="' + e(s.logo) + '" alt="">' : '') + e(s.name) + '</div><h1>' + e(q.name || 'Your celebration') + '</h1><p>Here is what we have planned for you.</p></div>' +
      '<div class="strip">' + [['Quoted on', day(q.date)], ['Valid until', day(q.valid)], ['Contact', q.phone]].filter(x => x[1]).map(x => '<div><small>' + x[0] + '</small><b>' + e(x[1]) + '</b></div>').join('') + '</div>' +
      part('Your events', (q.events || []).map(v => '<div class="ticket"><div class="stub">' + (v.date ? '<b>' + day(v.date, { day: 'numeric' }) + '</b><span>' + day(v.date, { month: 'short', year: 'numeric' }) + '</span>' : '<span>Date to be fixed</span>') + '</div><div class="body"><h3>' + e(v.name || 'Event') + '</h3><div>' + e([v.venue, v.hours ? v.hours + ' hours' : '', v.photos ? v.photos + ' edited photos' : ''].filter(Boolean).join(' • ')) + '</div><div class="crew">' + Object.entries(v.crew || {}).filter(x => +x[1]).map(x => '<span><b>' + +x[1] + '</b>' + e(x[0]) + '</span>').join('') + '</div>' + (v.notes ? '<p style="margin-top:10px">' + e(v.notes) + '</p>' : '') + '</div></div>').join('')) +
      part("What's included", inc.length ? '<ul class="inc">' + inc.map(x => '<li>' + e(x) + '</li>').join('') + '</ul>' : '') + part('Albums', note(q.album)) + part('What we shoot with', note(q.gear)) +
      '<div class="price"><small>Complete package</small>' + (+q.discount ? '<s>' + money(+q.price || 0) + '</s>' : '') + '<div class="big">' + money(total) + '</div><div class="pay"><div><small>To book your date (' + (+q.advance || 0) + '%)</small>' + money(adv) + '</div><div><small>Balance</small>' + money(total - adv) + '</div></div></div>' +
      part('Payment details', note(q.bank)) + part('Good to know', lines(q.terms).length ? '<ol>' + lines(q.terms).map(x => '<li><span>' + e(x) + '</span></li>').join('') + '</ol>' : '') +
      '<div class="end"><h2>Let’s make it happen</h2><p>' + e(q.thanks) + '</p>' + (phone ? '<a href="https://wa.me/' + (phone.length === 10 ? '91' : '') + phone + '" target="_blank" rel="noopener">Message us</a><a href="tel:' + e(s.phone) + '">Call ' + e(s.name) + '</a>' : '') + '</div>';
  }
  return { render, THEMES };
})();
