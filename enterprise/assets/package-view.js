/* The packages page clients open, also used as the live preview while a package is being made. All text is escaped. */
window.PV = (function () {
  const e = CT.esc, lines = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
  const CSS = `
.pk{max-width:none;padding:22px 18px 30px;background:none;border:0;border-radius:0}.pk .hd{margin:34px 0 26px;max-width:640px}.pk .hd h1{font-size:calc(clamp(40px,6vw,58px)*var(--c-hk));line-height:1}.pk .hd p{margin-top:12px;font-size:15.5px;max-width:52ch}
.pk .fl{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:20px}.pk .fl button{min-height:42px;padding:0 18px;border-radius:99px;border:1px solid var(--c-line);background:none;color:var(--c-tx);font:600 14px 'Plus Jakarta Sans',system-ui,sans-serif;cursor:pointer}.pk .fl .on{background:var(--a);border-color:var(--a);color:var(--c-on)}.pk .fl button:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.pk .gr{display:grid;gap:18px;grid-template-columns:repeat(auto-fill,minmax(min(100%,310px),1fr));align-items:start}.pk .gr.few{max-width:760px}.pk .gr.one{max-width:460px}
.pk .p{background:var(--c-card);border:1px solid var(--c-line);border-radius:22px;overflow:hidden;display:flex;flex-direction:column}.pk .p.best{border-color:var(--a);box-shadow:0 0 0 1px var(--a)}
.pk .cov{display:block;width:100%;aspect-ratio:16/10;object-fit:cover}.pk .in{padding:20px 18px 18px;display:flex;flex-direction:column}.pk .best-t{align-self:flex-start;margin-bottom:10px;padding:4px 12px;border-radius:99px;background:var(--a);color:var(--c-on);font-size:12.5px;font-weight:700}
.pk .p h2{font-size:calc(32px*var(--c-hk));line-height:1.05;margin:0}.pk .tag{margin-top:6px;color:var(--c-mu)}.pk .p .big{font-size:calc(42px*var(--c-hk));margin:14px 0 2px}.pk .ask{margin:16px 0 4px;font-weight:700;color:var(--a);font-size:16px}
.pk .p ul{border-top:1px solid var(--c-line);margin-top:14px;padding-top:10px;color:var(--c-tx)}.pk .p li{font-size:14.5px}.pk .ev{border-top:1px solid var(--c-line);margin-top:12px;padding-top:12px}.pk .ev div+div{margin-top:9px}.pk .ev small{display:block}
.pk details{margin-top:4px}.pk details ul{border:0;margin:0;padding:0}.pk summary{cursor:pointer;color:var(--a);font-weight:600;font-size:13.5px;padding:8px 0;list-style:none}.pk summary::-webkit-details-marker{display:none}.pk details[open] summary{display:none}
.pk .none{padding:46px 20px;text-align:center;border:1px dashed var(--c-line);border-radius:22px}.pk .all{display:inline-block;margin-bottom:18px;color:var(--a);font-weight:600}
@media (prefers-reduced-motion:no-preference){.pk.first .p{animation:pkUp .5s cubic-bezier(.2,.8,.2,1) both}.pk.first .p:nth-child(2){animation-delay:.08s}.pk.first .p:nth-child(n+3){animation-delay:.16s}@keyframes pkUp{from{opacity:0;transform:translateY(16px)}}}
@media(min-width:900px){.pk{max-width:1120px;padding:34px 30px 50px}}`;
  const li = a => a.map(x => '<li><span>' + e(x) + '</span></li>').join('');
  function card(p, d, preview) {
    const s = d.studio, inc = lines(p.includes), top = inc.length > 8 ? 6 : inc.length, evs = (p.events || []).filter(v => v && (v.name || v.hours || Object.values(v.crew || {}).some(n => +n)));
    const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: s.currency || 'INR', maximumFractionDigits: 0 }).format(+p.price || 0), key = d.slug || '';
    const href = d.enquire && key ? '/enquiry/' + encodeURIComponent(key) + '?package=' + encodeURIComponent(p.id || '') : CT.wa(s.phone, 'Hi ' + (s.name || '') + ', I like your package: ' + p.name + '.');
    return '<article class="p' + (p.popular ? ' best' : '') + '">' + (/^https:\/\//.test(p.cover_url || '') ? '<img class="cov" src="' + e(p.cover_url) + '" alt="" loading="lazy">' : '') + '<div class="in">' + (p.popular ? '<span class="best-t">Most chosen</span>' : '') + '<h2>' + CT.emph(p.name || 'Package name') + '</h2>' + (p.tagline ? '<p class="tag">' + e(p.tagline) + '</p>' : '') +
      (+p.price > 0 && d.show_prices !== false ? '<div class="big">' + money + '</div>' : '<p class="ask">Price on request</p>') +
      (evs.length ? '<div class="ev">' + evs.map(v => '<div><b>' + e(v.name || 'Your event') + '</b><small>' + e([v.hours ? v.hours + ' hours' : ''].concat(Object.entries(v.crew || {}).filter(x => +x[1]).map(x => +x[1] + ' ' + x[0])).concat(v.photos ? v.photos + ' edited photos' : '', v.notes || '').filter(Boolean).join(' · ')) + '</small></div>').join('') + '</div>' : '') +
      (inc.length ? '<ul>' + li(inc.slice(0, top)) + '</ul>' + (top < inc.length ? '<details><summary>See ' + (inc.length - top) + ' more</summary><ul>' + li(inc.slice(top)) + '</ul></details>' : '') : '') +
      (preview ? '<span class="cta">Choose this package</span>' : href ? '<a class="cta" href="' + e(href) + '"' + (/^https/.test(href) ? ' target="_blank" rel="noopener"' : '') + ' aria-label="Choose ' + e(p.name) + '">Choose this package</a>' : '') + '</div></article>';
  }
  // d: { studio, slug, enquire, title, intro, show_prices, packages }. o: { preview, only (one package id), cat }
  function render(el, d, o) {
    o = o || {}; const doc = el.ownerDocument; if (!doc.getElementById('pv-css')) { const s = doc.createElement('style'); s.id = 'pv-css'; s.textContent = CSS; doc.head.appendChild(s); }
    const all = d.packages || [], one = o.only && all.filter(p => p.id === o.only), cats = [...new Set(all.map(p => p.category).filter(Boolean))], cat = cats.includes(o.cat) ? o.cat : '', show = one && one.length ? one : all.filter(p => !cat || p.category === cat);
    el.className = 'cv pk' + (o.preview || o.again ? '' : ' first'); CT.apply(el, d.studio);
    el.innerHTML = CT.brand(d.studio) + '<header class="hd"><h1>' + CT.emph(d.title || 'Our packages') + '</h1>' + (d.intro ? '<p class="pre">' + e(d.intro) + '</p>' : '') + '</header>' +
      (one && one.length && all.length > 1 ? '<a class="all" href="?" data-all="1">See all packages</a>' : !(one && one.length) && cats.length > 1 ? '<div class="fl" role="group" aria-label="Kind of package">' + [''].concat(cats).map(c => '<button type="button" data-cat="' + e(c) + '" class="' + (c === cat ? 'on' : '') + '" aria-pressed="' + (c === cat) + '">' + e(c || 'All') + '</button>').join('') + '</div>' : '') +
      (show.length ? '<div class="gr' + (show.length === 1 ? ' one' : show.length === 2 ? ' few' : '') + '">' + show.map(p => card(p, d, o.preview)).join('') + '</div>' : '<div class="none"><h3>Packages are on the way</h3><p>Please ask ' + e(d.studio.name) + ' for the details.</p></div>');
  }
  return { render };
})();
