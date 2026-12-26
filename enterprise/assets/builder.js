/* What quotations and invoices share: the events editor, the company's rate card, and keeping the client view in step. */
window.EB = (function () {
  'use strict';
  const esc = ENT.esc, num = v => Math.max(0, Number(v) || 0);
  const ROLES = ['Traditional photo', 'Traditional video', 'Candid photo', 'Candid video', 'Drone / aerial', 'LED wall', 'Live streaming', 'Assistant'];
  const QUICK = ['Wedding', 'Reception', 'Engagement', 'Haldi', 'Birthday'];
  const newEvent = (name, date, venue) => ({ name: name || '', date: date || '', venue: venue || '', hours: '', crew: {}, notes: '' });
  const people = e => Object.values(e.crew || {}).reduce((t, n) => t + num(n), 0);
  const key = s => String(s || '').trim().toLowerCase();
  let P = { rates: [], margin: 0 }, WS = null, CUR = 'INR';

  /* ---------- rate card. Only ever shown to the company: it is never saved inside a quotation or an invoice ---------- */
  async function load(ws) {
    WS = ws.id; CUR = ws.currency || 'INR'; P = { rates: [], margin: 0, ok: true };
    try { const r = (await ENT.sb('enterprise_pricing?workspace_id=eq.' + WS + '&select=rates,margin') || [])[0]; if (r) Object.assign(P, { rates: Array.isArray(r.rates) ? r.rates : [], margin: Number(r.margin) || 0 }); } catch (e) { P.ok = false; }
    return P;
  }
  const rate = name => P.rates.find(r => key(r.name) === key(name));
  const priced = r => !!r && num(r.cost) > 0;
  const sell = cost => Math.round(num(cost) * (1 + num(P.margin) / 100));
  const extras = () => P.rates.filter(r => r.per === 'job');
  const roles = events => [...new Set(P.rates.filter(r => r.per !== 'job').map(r => r.name).concat(ROLES.filter(x => !P.rates.some(r => key(r.name) === key(x)))).concat(...(events || []).map(e => Object.keys(e.crew || {}).filter(k => num(e.crew[k])))))];
  function work(events, picked) {
    const miss = new Set(); let cost = 0;
    const add = (name, n) => { const r = rate(name); if (priced(r)) { cost += num(r.cost) * n; return num(r.cost) * n; } miss.add(name); return 0; };
    const per = (events || []).map(e => Object.entries(e.crew || {}).filter(x => num(x[1])).reduce((t, x) => t + add(x[0], num(x[1])), 0));
    const more = Object.entries(picked || {}).filter(x => num(x[1])).map(x => ({ name: x[0], qty: num(x[1]), cost: add(x[0], num(x[1])) }));
    return { cost, price: sell(cost), per, more, miss: [...miss] };
  }
  // Invoice lines made from the events: one per event, naming who comes, and one per extra.
  function lines(events, picked) {
    const w = work(events, picked);
    return (events || []).map((e, i) => { const c = Object.entries(e.crew || {}).filter(x => num(x[1])); return !c.length && !e.name ? null : { description: ((e.name || 'Event') + (c.length ? ': ' + c.map(x => num(x[1]) + ' ' + x[0]).join(', ') : '')).slice(0, 200), qty: 1, rate: sell(w.per[i]) }; }).filter(Boolean)
      .concat(w.more.map(m => ({ description: m.name, qty: m.qty, rate: sell(m.cost / m.qty) })));
  }
  async function savePrice(name, cost, per) {
    const r = rate(name); if (r) r.cost = cost; else P.rates.push({ name, cost, per: per || 'event' });
    await ENT.sb('enterprise_pricing?on_conflict=workspace_id', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { workspace_id: WS, rates: P.rates, margin: P.margin } });
  }
  function priceBox(events, picked, auto, canEdit) {
    if (!P.ok) return ''; const w = work(events, picked), m = n => ENT.money(n, CUR), any = P.rates.some(priced);
    if (!any && !w.miss.length) return '<div class="quote-box"><b style="color:#fff;font-size:13px">Let Sakkhi work out the price</b><p class="e-sub" style="margin:4px 0 10px">Save what each shooter, LED wall or album usually costs you and the profit you add. The price then fills itself in from the team you pick.</p>' + (canEdit ? '<button type="button" class="e-btn sm" data-rates="1">Set up my rate card</button>' : '') + '</div>';
    return '<div class="quote-box"><div class="r"><span>What it costs you</span><b>' + m(w.cost) + '</b></div><div class="r"><span>Your profit (' + num(P.margin) + '%)</span><b>' + m(w.price - w.cost) + '</b></div><div class="r tot"><span>Suggested price</span><b data-suggest="' + w.price + '">' + m(w.price) + '</b></div>' +
      (w.miss.length ? '<div style="margin-top:8px">' + w.miss.slice(0, 4).map(n => '<div class="miss"><span style="flex:1">' + esc(n) + ' has no price yet</span>' + (canEdit ? '<input class="e-input" type="number" min="0" placeholder="Your cost" aria-label="Cost of ' + esc(n) + '" data-mcost="' + esc(n) + '"><button type="button" class="e-btn sm" data-msave="' + esc(n) + '">Save</button>' : '') + '</div>').join('') + '</div>' : '') +
      '<div class="foot"><label class="sw"><input type="checkbox" data-auto="1"' + (auto ? ' checked' : '') + '>Use this price as I edit</label><span>Only your team sees this. ' + (canEdit ? '<button type="button" class="linkish" data-rates="1">Rate card</button>' : '') + '</span></div></div>';
  }

  /* ---------- events ---------- */
  function eventsHtml(events, open, plain) {   // plain: for packages, which have no date or venue
    const names = roles(events);
    return events.map((e, i) => {
      const n = people(e), on = i === open, f = (p, label, type, val, ph) => '<label class="fld"><span>' + label + '</span><input class="e-input" type="' + type + '"' + (type === 'number' ? ' min="0"' : ' maxlength="160"') + ' data-p="events.' + i + '.' + p + '" value="' + esc(val) + '" placeholder="' + (ph || '') + '"></label>';
      return '<div class="ev' + (on ? ' open' : '') + '"><button type="button" class="ev-h" data-open="' + i + '" aria-expanded="' + on + '"><span style="min-width:0">' + esc(e.name || 'New event') + '<small>' + esc(plain ? (e.hours ? e.hours + ' hours' : 'Hours and team') : [e.date ? ENT.day(e.date) : 'No date yet', e.venue].filter(Boolean).join(' · ')) + '</small></span><span class="n"><span data-people="' + i + '">' + n + '</span> ' + (n === 1 ? 'person' : 'people') + '</span><i class="ti ti-chevron-' + (on ? 'up' : 'down') + '"></i></button>' + (!on ? '' :
        '<div class="ev-b"><div class="' + (plain ? 'g2' : 'g3') + '">' + f('name', 'Event', 'text', e.name, 'Wedding') + (plain ? '' : f('date', 'Date', 'date', e.date)) + f('hours', 'Hours', 'number', e.hours, '8') + '</div>' + (plain ? '' : f('venue', 'Venue', 'text', e.venue, 'Hall or area, city')) +
        '<div class="fld" style="margin-bottom:4px"><span>Who is going <em>tap to add</em></span></div><div class="chips">' + names.map(r => { const c = num(e.crew[r]), k = i + '|' + esc(r) + '|'; return c ? '<span class="step">' + esc(r) + '<button type="button" data-c="' + k + '-1" aria-label="Fewer ' + esc(r) + '">−</button><b>' + c + '</b><button type="button" data-c="' + k + '1" aria-label="More ' + esc(r) + '">+</button></span>' : '<button type="button" class="chip" data-c="' + k + '1">' + esc(r) + '</button>'; }).join('') + '<button type="button" class="chip dash" data-newrole="' + i + '">+ Something else</button></div>' +
        '<div class="g2 fold">' + f('photos', 'Edited photos', 'number', e.photos || '') + f('notes', 'Anything else', 'text', e.notes) + '</div><div class="chips" style="margin:0"><button type="button" class="e-btn sm" data-dupev="' + i + '">Copy event</button>' + (events.length > 1 ? '<button type="button" class="e-btn sm danger" data-del="' + i + '">Remove</button>' : '') + '</div></div>') + '</div>';
    }).join('') + '<div class="chips">' + QUICK.concat('Other').map(n => '<button type="button" class="chip dash" data-add="' + n + '">+ ' + n + '</button>').join('') + '</div>';
  }
  // Handles a click inside the events editor. Returns the event to keep open, or null when the click was for someone else.
  function eventClick(d, events, open) {
    if (d.open != null) return open === +d.open ? -1 : +d.open;
    if (d.c) { const a = d.c.split('|'), n = +a.pop(), i = +a.shift(), r = a.join('|'), c = events[i].crew; c[r] = Math.min(20, Math.max(0, num(c[r]) + n)); if (!c[r]) delete c[r]; return open; }
    if (d.add) { const n = d.add === 'Other' ? '' : d.add, last = events[events.length - 1]; if (events.length >= 20) { ENT.toast('Up to 20 events fit here', 'err'); return open; } if (events.length === 1 && !last.name) { last.name = n; return 0; } events.push(newEvent(n, last && last.date, last && last.venue)); return events.length - 1; }
    if (d.dupev != null) { events.splice(+d.dupev + 1, 0, JSON.parse(JSON.stringify(events[+d.dupev]))); return +d.dupev + 1; }
    if (d.del != null) { events.splice(+d.del, 1); return 0; }
    if (d.newrole != null) { const h = document.createElement('input'); h.className = 'e-input'; h.style.cssText = 'width:170px;padding:.35rem .7rem;border-radius:99px'; h.maxLength = 40; h.placeholder = 'e.g. Photo booth'; h.dataset.rolefor = d.newrole; const b = document.querySelector('[data-newrole="' + d.newrole + '"]'); b.replaceWith(h); h.focus(); return 'typing'; }
    return null;
  }

  /* ---------- the client view follows the part being edited ---------- */
  function follow(form, box) {
    let last = '';
    form.addEventListener('focusin', e => { const s = e.target.closest('[data-sec]'), p = s && s.dataset.sec; if (!p || p === last) return; const t = box.querySelector('[data-part="' + p + '"]'); last = t || p === 'client' ? p : ''; if (last && box.scrollTo) { const y = !t ? 0 : t.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 16; box.scrollTo({ top: Math.max(0, p === 'client' ? 0 : y), behavior: 'smooth' }); } });
  }
  const setPath = (o, path, v) => { const k = path.split('.'), last = k.pop(); k.reduce((a, x) => a[x], o)[last] = v; };
  return { load, get pricing() { return P; }, work, lines, extras, sell, priceBox, savePrice, eventsHtml, eventClick, follow, newEvent, people, setPath, ROLES, rate };
})();
