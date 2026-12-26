/* One look for everything a client opens: enquiry form, packages, quotation, invoice and tracking.
   The company picks a style and a colour in Company Settings; this file turns that into colours and fonts. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CT = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SERIF = "'Cormorant Garamond',Georgia,serif", SANS = "'Plus Jakarta Sans',system-ui,sans-serif";
  const STYLES = {
    elegant: { name: 'Elegant', note: 'Classic lettering on warm black', v: { bg: '#0a0908', card: '#0f0e0c', in: '#171411', line: '#2e2925', hi: '#ffffff', tx: '#d9d1c5', mu: '#a39a8e', off: '#574f46', key: '#25201b', pop: '#1a1714', ok: '#4ade80', bad: '#ff9b8a', on: '#18120a', head: SERIF, hw: '500', hk: '1', em: 'italic', ls: '-.01em', sch: 'dark' } },
    modern: { name: 'Modern', note: 'Bold lettering on pure black', v: { bg: '#050505', card: '#0a0a0a', in: '#121212', line: '#262626', hi: '#ffffff', tx: '#d4d4d4', mu: '#9a9a9a', off: '#4a4a4a', key: '#1e1e1e', pop: '#151515', ok: '#4ade80', bad: '#f87171', on: '#0a0a0a', head: SANS, hw: '800', hk: '.8', em: 'normal', ls: '-.025em', sch: 'dark' } },
    light: { name: 'Light', note: 'Classic lettering on white', v: { bg: '#eeeeec', card: '#ffffff', in: '#f7f7f6', line: '#dddcd8', hi: '#1a1918', tx: '#403e3b', mu: '#696661', off: '#b9b6b0', key: '#ecebe8', pop: '#ffffff', ok: '#15803d', bad: '#b42318', on: '#ffffff', head: SERIF, hw: '600', hk: '1', em: 'italic', ls: '-.01em', sch: 'light' } } };
  // a, b: on dark. la, lb: deeper versions that stay readable on white.
  const COLORS = { gold: { name: 'Gold', a: '#c9a96e', b: '#dab77e', la: '#7d5f28', lb: '#8a6a32' }, rose: { name: 'Rose', a: '#e0788f', b: '#f0a0b2', la: '#a8365a', lb: '#bd4c6f' }, emerald: { name: 'Emerald', a: '#34d399', b: '#6ee7b7', la: '#0b6b4d', lb: '#148060' }, sky: { name: 'Sky', a: '#60a5fa', b: '#93c5fd', la: '#1d5a9e', lb: '#2f70b8' }, violet: { name: 'Violet', a: '#a78bfa', b: '#c4b5fd', la: '#5f3fb8', lb: '#7354ca' } };
  const FONTS = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  // A colour of the company's own (#rrggbb). It is used as chosen, and moved lighter or darker only as far as needed to stay readable.
  const HEX = /^#[0-9a-f]{6}$/i, rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), mix = (h, to, k) => '#' + rgb(h).map((c, i) => Math.round(c + (rgb(to)[i] - c) * k).toString(16).padStart(2, '0')).join('');
  const lum = h => { const c = rgb(h).map(x => x / 255).map(x => x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }, ratio = (x, y) => { const p = lum(x), q = lum(y); return (Math.max(p, q) + .05) / (Math.min(p, q) + .05); };
  const readable = (h, on, to) => { for (let k = 0; k < 1; k += .04) { const c = mix(h, to, k); if (on.every(x => ratio(c, x) >= 4.6)) return c; } return to; };
  function custom(h) { h = h.toLowerCase(); const a = readable(h, ['#171411', '#18120a', '#121212'], '#ffffff'), la = readable(h, ['#ffffff', '#f7f7f6'], '#000000'); return { name: 'Custom', a, b: mix(a, '#ffffff', .25), la, lb: readable(mix(la, '#ffffff', .14), ['#ffffff'], '#000000') }; }
  // paper: the same colour for the white, printed invoice.
  function pick(t) { t = t || {}; const style = own(STYLES, t.style) ? t.style : 'elegant', color = own(COLORS, t.color) ? t.color : HEX.test(t.color || '') ? t.color.toLowerCase() : 'gold', c = COLORS[color] || custom(color), light = style === 'light'; return { style, color, a: light ? c.la : c.a, b: light ? c.lb : c.b, v: STYLES[style].v, paper: { line: COLORS[color] ? c.a : color, text: c.la, dark: c.a } }; }
  function apply(el, theme, wholePage) {
    const p = pick(theme), set = x => { x.style.setProperty('--a', p.a); x.style.setProperty('--b', p.b); Object.keys(p.v).forEach(k => x.style.setProperty('--c-' + k, p.v[k])); x.dataset.look = p.style; }, doc = el.ownerDocument;
    set(el);
    if (!doc.getElementById('ct-font')) { const l = doc.createElement('link'); l.id = 'ct-font'; l.rel = 'stylesheet'; l.href = FONTS; doc.head.appendChild(l); }
    if (!doc.getElementById('ct-css')) { const s = doc.createElement('style'); s.id = 'ct-css'; s.textContent = CSS; doc.head.insertBefore(s, doc.head.firstChild); }
    if (wholePage) { set(doc.documentElement); doc.body.style.background = p.v.bg; doc.body.style.color = p.v.tx; const m = doc.querySelector('meta[name="theme-color"]'); if (m) m.content = p.v.bg; }
    return p;
  }
  // The last word of a heading is set in the company colour. *word* marks a different one.
  const emph = t => { const s = String(t || '').trim(); if (/\*[^*]+\*/.test(s)) return esc(s).replace(/\*([^*]+)\*/, '<em>$1</em>'); const i = s.lastIndexOf(' '); return i < 1 ? esc(s) : esc(s.slice(0, i + 1)) + '<em>' + esc(s.slice(i + 1)) + '</em>'; };
  const IGI = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17 7v.01"/></svg>';
  const brand = s => '<div class="cv-brand"><span class="cv-logo">' + (/^https:\/\//.test(s.logo || '') ? '<img src="' + esc(s.logo) + '" alt="">' : esc((s.name || 'S').trim().charAt(0).toUpperCase())) + '</span><b>' + esc(s.name || 'Your studio') + '</b>' + (/^[\w.]{1,30}$/.test(s.instagram || '') ? '<a class="cv-ig" href="https://www.instagram.com/' + s.instagram + '/" target="_blank" rel="noopener" aria-label="' + esc(s.name || 'Studio') + ' on Instagram">' + IGI + '</a>' : '') + '</div>';
  const wa = (phone, text) => { let d = String(phone || '').replace(/\D/g, ''); if (d.length === 10) d = '91' + d; return d ? 'https://wa.me/' + d + (text ? '?text=' + encodeURIComponent(text) : '') : ''; };
  const CSS = `
.cv{max-width:560px;margin:auto;color:var(--c-tx);font:14px/1.6 'Plus Jakarta Sans',system-ui,sans-serif;background:radial-gradient(120% 340px at 50% 0,color-mix(in srgb,var(--a) 11%,transparent),transparent 70%),var(--c-card);border:1px solid var(--c-line);border-radius:24px;padding:20px 18px 26px;color-scheme:var(--c-sch);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.cv *{box-sizing:border-box;margin:0;padding:0;overflow-wrap:anywhere}
.cv-brand{display:flex;align-items:center;gap:12px;text-align:left}.cv-brand b{font-size:19px;font-weight:800;line-height:1.2;color:var(--c-hi);letter-spacing:-.01em;min-width:0}.cv-logo{width:56px;height:56px;border-radius:16px;flex:none;overflow:hidden;display:flex;align-items:center;justify-content:center;background:var(--c-in);border:1px solid color-mix(in srgb,var(--a) 40%,transparent);color:var(--a);font-weight:800;font-size:22px}.cv-logo img{width:100%;height:100%;object-fit:cover}
.cv-ig{margin-left:auto;width:40px;height:40px;flex:none;border-radius:50%;border:1px solid var(--c-line);display:inline-flex;align-items:center;justify-content:center;color:var(--a)}
.cv h1,.cv h2,.cv .big{font-family:var(--c-head);font-weight:var(--c-hw);letter-spacing:var(--c-ls);color:var(--c-hi)}.cv h1{font-size:calc(37px*var(--c-hk));line-height:1.05}.cv h2{font-size:calc(26px*var(--c-hk));line-height:1.15;margin:30px 0 12px}.cv h1 em,.cv h2 em{font-style:var(--c-em);color:var(--a)}
.cv h3{font-size:15px;font-weight:700;color:var(--c-hi)}.cv b{color:var(--c-hi);font-weight:700}.cv small{font-size:12.5px;color:var(--c-mu)}
.cv .top{margin:26px 0 0}.cv .top>small{display:block;margin-bottom:6px}.cv .greet{margin-top:8px;font-size:15px}
.cv .box{border:1px solid var(--c-line);background:var(--c-in);border-radius:16px;padding:14px 16px;margin-bottom:10px;break-inside:avoid}.cv .pre{white-space:pre-line}
.cv .row{display:flex;justify-content:space-between;gap:12px;padding:6px 0}.cv .row b{white-space:nowrap}.cv .crew{border-top:1px solid var(--c-line);margin-top:10px;padding-top:6px}.cv .crew b{color:var(--a)}
.cv ul{list-style:none}.cv li{display:flex;gap:10px;padding:5px 0}.cv li:before{content:'✓';color:var(--a);font-weight:700}
.cv .big{font-size:calc(46px*var(--c-hk));line-height:1.15;color:var(--a);font-variant-numeric:lining-nums}.cv .price{text-align:center;border-color:color-mix(in srgb,var(--a) 45%,var(--c-line))}.cv .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.cv .two .box{text-align:center}.cv .two b{font-size:17px}
.cv .cta{display:flex;align-items:center;justify-content:center;min-height:48px;margin-top:14px;padding:10px 16px;border-radius:13px;background:linear-gradient(135deg,var(--a),var(--b));color:var(--c-on);font-weight:700;font-size:15px;text-decoration:none;text-align:center}.cv .cta.line{background:none;border:1px solid color-mix(in srgb,var(--a) 55%,transparent);color:var(--a)}
.cv .end{text-align:center;margin-top:28px}.cv a:focus-visible,.cv summary:focus-visible{outline:2px solid var(--a);outline-offset:2px}
`;
  return { STYLES, COLORS, FONTS, pick, apply, emph, brand, esc, wa, CSS };
});
