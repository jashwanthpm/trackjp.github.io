/* Sakkhi enquiry form engine: the step-by-step form clients fill in, and the same form shown as a live preview in the Form Studio.
   Works in a browser and in Node (tests). Everything shown to a visitor is escaped. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EF = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ACCENTS = { gold: { a: '#c9a96e', b: '#dab77e', name: 'Gold' }, rose: { a: '#e0788f', b: '#f0a0b2', name: 'Rose' }, emerald: { a: '#34d399', b: '#6ee7b7', name: 'Emerald' }, sky: { a: '#60a5fa', b: '#93c5fd', name: 'Sky' }, violet: { a: '#a78bfa', b: '#c4b5fd', name: 'Violet' } };
  const STD = {
    name: { type: 'text', label: 'Your name', ph: 'Full name' }, phone: { type: 'phone', label: 'Phone / WhatsApp', ph: '98765 43210' }, email: { type: 'email', label: 'Email', ph: 'you@example.com' },
    event_type: { type: 'chips', label: 'What are you planning?' }, event_date: { type: 'date', label: 'Event date' }, location: { type: 'text', label: 'Location', ph: 'City or venue' },
    budget: { type: 'budget', label: 'Budget (approx.)' }, message: { type: 'long', label: 'Anything else we should know?', ph: 'Tell us about your event, the style you like, number of days...' }
  };
  const DEFAULT_EVENTS = ['Wedding', 'Pre-wedding', 'Engagement', 'Birthday', 'Corporate event', 'Product / Commercial', 'Other'];
  const CUSTOM_TYPES = { text: 'Short answer', long: 'Long answer', chips: 'Single choice', select: 'Dropdown', multi: 'Multiple choice', date: 'Date' };
  const ALL_TYPES = ['text', 'long', 'phone', 'email', 'date', 'budget', 'chips', 'multi', 'select'];
  const CHOICE = t => t === 'chips' || t === 'multi' || t === 'select';
  const uid = () => 'q_' + Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(2, 9).padEnd(5, 'x');
  const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
  const todayStr = () => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); };

  const stdField = (id, over) => Object.assign({ id, type: STD[id].type, label: STD[id].label, required: id === 'name', visible: true }, over || {});
  function defaultConfig(legacy) {
    legacy = legacy || {}; const ev = Array.isArray(legacy.event_types) && legacy.event_types.length ? legacy.event_types : DEFAULT_EVENTS;
    return { accent: 'gold', steps: [
      { id: 's1', title: 'About you', subtitle: 'So we know who to reply to', fields: [stdField('name'), stdField('phone'), stdField('email')] },
      { id: 's2', title: 'Your event', subtitle: 'Tell us what you are planning', fields: [stdField('event_type', { options: ev.slice(0, 12) }), stdField('event_date', { visible: legacy.ask_date !== false }), stdField('location', { visible: legacy.ask_location !== false })] },
      { id: 's3', title: 'Final details', subtitle: 'Anything else we should know?', fields: [stdField('budget', { visible: legacy.ask_budget !== false }), stdField('message')] }] };
  }

  // Makes any layout safe and complete: limits, valid ids and types, name always asked, a way to reach the visitor.
  function normalize(cfg, legacy) {
    if (!cfg || typeof cfg !== 'object' || !Array.isArray(cfg.steps) || !cfg.steps.length) return defaultConfig(legacy);
    const used = new Set(), out = { accent: ACCENTS[cfg.accent] ? cfg.accent : 'gold', steps: [] }; let total = 0;
    cfg.steps.slice(0, 6).forEach((s, si) => {
      if (!s || !Array.isArray(s.fields)) return;
      const step = { id: /^s[a-z0-9]{0,8}$/.test(s.id || '') ? s.id : 's' + (si + 1), title: str(s.title, 60), subtitle: str(s.subtitle, 120), fields: [] };
      s.fields.forEach(f => {
        if (!f || total >= 25) return; const std = STD[f.id]; const isCustom = /^q_[a-z0-9]{1,20}$/.test(f.id || '');
        if (!std && !isCustom) return; if (used.has(f.id)) return;
        let type = ALL_TYPES.includes(f.type) ? f.type : (std ? std.type : 'text');
        if (std) type = f.id === 'event_type' && (f.type === 'chips' || f.type === 'select') ? f.type : std.type;
        const field = { id: f.id, type, label: str(f.label, 120) || (std ? std.label : 'Question'), required: !!f.required, visible: f.visible !== false };
        if (std && std.ph) field.ph = std.ph;
        if (CHOICE(type)) { field.options = (Array.isArray(f.options) ? f.options : []).map(o => str(o, 60)).filter(Boolean).slice(0, 12); if (!field.options.length) field.options = f.id === 'event_type' ? DEFAULT_EVENTS.slice() : ['Option 1']; }
        used.add(f.id); total++; step.fields.push(field);
      });
      if (step.fields.length) out.steps.push(step);
    });
    if (!out.steps.length) return defaultConfig(legacy);
    if (!used.has('name')) out.steps[0].fields.unshift(stdField('name'));
    const name = out.steps.flatMap(s => s.fields).find(f => f.id === 'name'); name.visible = true; name.required = true;
    const reach = out.steps.flatMap(s => s.fields).filter(f => (f.id === 'phone' || f.id === 'email') && f.visible);
    if (!reach.length) { const p = out.steps.flatMap(s => s.fields).find(f => f.id === 'phone'); if (p) p.visible = true; else out.steps[0].fields.push(stdField('phone')); }
    return out;
  }
  const allFields = cfg => cfg.steps.flatMap(s => s.fields);
  const visibleSteps = cfg => cfg.steps.map((s, sourceIndex) => Object.assign({}, s, { _sourceIndex: sourceIndex, fields: s.fields.filter(f => f.visible) })).filter(s => s.fields.length);
  // Keeps the older columns (still used by older links) in step with the layout.
  function legacyFromConfig(cfg) {
    const f = id => allFields(cfg).find(x => x.id === id);
    return { event_types: (f('event_type') && f('event_type').options) || DEFAULT_EVENTS, ask_date: !!(f('event_date') && f('event_date').visible), ask_location: !!(f('location') && f('location').visible), ask_budget: !!(f('budget') && f('budget').visible) };
  }

  const empty = v => v == null || (Array.isArray(v) ? v.length === 0 : String(v).trim() === '');
  function validateField(f, v, today) {
    if (empty(v)) return f.required ? (f.id === 'name' ? 'Please enter your name.' : CHOICE(f.type) ? 'Please choose an option.' : 'Please fill this in.') : '';
    const s = Array.isArray(v) ? v : String(v).trim();
    switch (f.type) {
      case 'phone': { const d = s.replace(/\D/g, ''); return d.length < 7 ? 'That phone number looks too short.' : d.length > 15 ? 'That phone number looks too long.' : ''; }
      case 'email': return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? '' : 'That email address does not look right.';
      case 'date': return !/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s)) ? 'Please choose a valid date.' : s < (today || todayStr()) ? 'Please choose a date from today onwards.' : '';
      case 'budget': { const n = Number(s.replace(/[^0-9.]/g, '')); return !isFinite(n) || !/\d/.test(s) ? 'Enter the budget as a number.' : ''; }
      case 'chips': case 'select': return f.options.includes(s) ? '' : 'Please pick one of the options.';
      case 'multi': return s.every(x => f.options.includes(x)) ? '' : 'Please pick from the options.';
      case 'long': return s.length > 2000 ? 'That is a little too long.' : '';
      default: return s.length > 200 ? 'That is a little too long.' : '';
    }
  }
  function validateStep(step, values, today) {
    const errs = {}; step.fields.forEach(f => { const e = validateField(f, values[f.id], today); if (e) errs[f.id] = e; });
    const contact = step.fields.filter(f => f.id === 'phone' || f.id === 'email');
    if (contact.length && !errs[contact[0].id] && contact.every(f => empty(values[f.id])) && !step.__skipReach) errs[contact[0].id] = 'Add a phone number or an email so the studio can reply.';
    return errs;
  }
  function buildPayload(cfg, values) {
    const p = { name: '', phone: '', email: '', event_type: '', event_date: '', location: '', budget: '', message: '', answers: {}, website: '' };
    allFields(cfg).forEach(f => { if (!f.visible) return; const v = values[f.id]; if (empty(v)) return;
      if (STD[f.id]) p[f.id] = Array.isArray(v) ? v.join(', ') : String(v).trim(); else p.answers[f.id] = Array.isArray(v) ? v.slice() : String(v).trim(); });
    return p;
  }
  const show = (f, v) => Array.isArray(v) ? v.join(', ') : f.type === 'date' && v ? new Date(v + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : f.type === 'budget' && v ? '₹' + Number(String(v).replace(/[^0-9.]/g, '')).toLocaleString('en-IN') : String(v);

  const CSS = `
.ef{--ef-a:#c9a96e;--ef-b:#dab77e;color:#e8e8e8;font-family:inherit;line-height:1.45}
.ef *{box-sizing:border-box}
.ef-card{background:#0a0a0a;border:1px solid rgba(255,255,255,.08);border-radius:20px;padding:16px;overflow:hidden}
.ef-brand{display:flex;align-items:center;gap:10px}
.ef-logo{width:36px;height:36px;border-radius:50%;background:#15120c;border:1px solid color-mix(in srgb,var(--ef-a) 30%,transparent);display:flex;align-items:center;justify-content:center;overflow:hidden;color:var(--ef-a);font-weight:800;font-size:14px;flex-shrink:0}
.ef-logo img{width:100%;height:100%;object-fit:cover}
.ef-studio{font-size:13.5px;font-weight:700;color:#fff;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ef-ig{margin-left:auto;width:36px;height:36px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;color:var(--ef-a);flex-shrink:0}
.ef-title{font-size:17px;font-weight:800;color:#fff;margin:14px 0 0;line-height:1.3;overflow-wrap:anywhere}
.ef-intro{font-size:12.5px;color:#9a9a9a;margin:3px 0 0}
.ef-prog{display:flex;gap:4px;margin:14px 0 12px}.ef-seg{flex:1;height:3px;border-radius:3px;background:#222;overflow:hidden;position:relative}.ef-seg>i{position:absolute;inset:0;transform:scaleX(0);transform-origin:left;background:linear-gradient(90deg,var(--ef-a),var(--ef-b));transition:transform .45s cubic-bezier(.2,.8,.2,1)}.ef-seg.on>i{transform:scaleX(1)}
.ef-count,.ef-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ef-step{animation:efIn .3s cubic-bezier(.2,.8,.2,1) both}
@keyframes efIn{from{opacity:0;transform:translateX(12px)}to{opacity:1;transform:none}}
.ef-h2{font-size:14.5px;font-weight:700;color:#fff;margin:0}.ef-sub{font-size:12px;color:#8a8a8a;margin:1px 0 0}.ef-h2,.ef-sub{line-height:1.4}.ef-step>.ef-fs{margin-top:12px}
.ef-field{margin-bottom:12px}.ef-lbl{display:block;font-size:12px;font-weight:600;color:#a8a8a8;margin-bottom:5px}.ef-lbl b{color:var(--ef-a)}
.ef-in{display:block;width:100%;height:42px;background:#050505;border:1px solid #2a2a2a;border-radius:11px;padding:0 12px;font-size:14px;color:#fff;outline:none;font-family:inherit;transition:border-color .15s,box-shadow .15s;color-scheme:dark}
.ef-in:focus{border-color:var(--ef-a);box-shadow:0 0 0 3px color-mix(in srgb,var(--ef-a) 15%,transparent)}.ef-in::placeholder{color:#5c5c5c}.ef-in.bad{border-color:#f87171}
@supports (-webkit-touch-callout:none){.ef-in{font-size:16px;-webkit-appearance:none}}
textarea.ef-in{height:66px;padding:9px 12px;line-height:1.4;resize:vertical}select.ef-in{appearance:none;background-image:linear-gradient(45deg,transparent 50%,#737373 50%),linear-gradient(135deg,#737373 50%,transparent 50%);background-position:calc(100% - 18px) 54%,calc(100% - 13px) 54%;background-size:5px 5px;background-repeat:no-repeat}
.ef-chips{display:flex;flex-wrap:wrap;gap:6px}.ef-chip{min-height:34px;padding:5px 12px;border-radius:10px;border:1px solid #2a2a2a;background:transparent;color:#b5b5b5;font-weight:600;font-size:12.5px;line-height:1.3;font-family:inherit;cursor:pointer;transition:border-color .15s,background .15s,color .15s}
.ef-chip:hover{border-color:#4a4a4a;color:#fff}.ef-chip.on{background:var(--ef-a);border-color:var(--ef-a);color:#000}
.ef-chip:focus-visible,.ef-btn:focus-visible,.ef-edit:focus-visible,.ef-ig:focus-visible,.ef-link:focus-visible{outline:2px solid var(--ef-a);outline-offset:2px}
.ef-money{position:relative}.ef-money>span{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:#8a8a8a;font-weight:600;font-size:14px}.ef-money .ef-in{padding-left:27px}.ef-quick{margin-top:6px;flex-wrap:nowrap}.ef-quick .ef-chip{flex:1;padding:5px 4px;font-size:12px}
.ef-err{font-size:12px;color:#f87171;margin-top:4px}.ef-top{font-size:12.5px;color:#f87171;margin:0 0 8px}.ef-top:empty{display:none}
.ef-nav{display:flex;gap:8px;margin-top:4px}.ef-btn{flex:1;height:44px;display:flex;align-items:center;justify-content:center;padding:0 12px;border-radius:12px;font-weight:700;font-size:14px;font-family:inherit;border:1px solid #2a2a2a;background:transparent;color:#d4d4d4;cursor:pointer;transition:.15s}
.ef-btn:hover{border-color:#4a4a4a;color:#fff}.ef-btn.go{background:linear-gradient(135deg,var(--ef-a),var(--ef-b));border-color:transparent;color:#000;flex:2.4}.ef-btn.go:hover{filter:brightness(1.07)}.ef-btn:active{transform:scale(.985)}.ef-btn:disabled{opacity:.6;cursor:wait}
.ef-rev{border:1px solid #1f1f1f;border-radius:12px;overflow:hidden;margin:0 0 12px}.ef-row{display:flex;align-items:baseline;gap:10px;padding:7px 12px;border-bottom:1px solid #171717;font-size:12.5px}.ef-row:last-child{border:0}.ef-row dt{width:36%;color:#8a8a8a;font-size:12px;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ef-row dd{margin:0;color:#fff;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.ef-edit{margin-left:auto;background:none;border:0;padding:4px 0 4px 8px;color:var(--ef-a);font-weight:600;font-size:12px;font-family:inherit;cursor:pointer;flex-shrink:0}
.ef-done{text-align:center;padding:10px 0 2px}.ef-tick{width:48px;height:48px;margin:0 auto 10px;border-radius:50%;background:rgba(74,222,128,.1);border:1px solid rgba(74,222,128,.3);display:flex;align-items:center;justify-content:center;font-size:22px;color:#4ade80}
.ef-wa{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:14px;height:44px;border-radius:12px;color:#4ade80;border:1px solid rgba(74,222,128,.3);background:rgba(74,222,128,.06);font-weight:700;text-decoration:none;font-size:13.5px}
.ef-link{background:none;border:0;color:#8a8a8a;font-size:12px;font-family:inherit;text-decoration:underline;cursor:pointer;margin-top:12px;padding:6px}
.ef-hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
@media (prefers-reduced-motion:reduce){.ef-step{animation:none}.ef-seg>i{transition:none}}
`;

  // o: { config, legacy, studio:{name,logo,phone}, title, intro, success, preview, storageKey, startAt, onSubmit(payload) -> Promise<{message}> }
  function mount(el, o) {
    const cfg = normalize(o.config, o.legacy), steps = visibleSteps(cfg), N = steps.length, acc = ACCENTS[cfg.accent] || ACCENTS.gold;
    const doc = el.ownerDocument, key = !o.preview && o.storageKey ? 'ef_draft_' + o.storageKey : null, today = todayStr();
    let idx = Math.min(Math.max(o.startAt || 0, 0), N), values = {}, errs = {}, top = '', busy = false, finished = null;
    if (key) { try { values = JSON.parse(sessionStorage.getItem(key) || '{}') || {}; } catch (e) { values = {}; } }
    el.classList.add('ef'); el.style.setProperty('--ef-a', acc.a); el.style.setProperty('--ef-b', acc.b);
    const save = () => { if (key) try { sessionStorage.setItem(key, JSON.stringify(values)); } catch (e) { /* private mode */ } };
    const val = f => values[f.id];
    const fid = f => 'ef-' + f.id;

    function fieldHtml(f) {
      const v = val(f), e = errs[f.id], req = f.required ? ' <b>*</b>' : '', id = fid(f), bad = e ? ' bad' : '';
      let inp = '';
      if (f.type === 'long') inp = '<textarea class="ef-in' + bad + '" id="' + id + '" data-f="' + f.id + '" maxlength="2000" placeholder="' + esc(f.ph || '') + '">' + esc(v || '') + '</textarea>';
      else if (f.type === 'date') inp = '<input class="ef-in' + bad + '" id="' + id + '" data-f="' + f.id + '" type="date" min="' + today + '" value="' + esc(v || '') + '">';
      else if (f.type === 'budget') inp = '<div class="ef-money"><span>₹</span><input class="ef-in' + bad + '" id="' + id + '" data-f="' + f.id + '" inputmode="numeric" maxlength="12" placeholder="150000" value="' + esc(v || '') + '"></div><div class="ef-chips ef-quick">' + [['50000', '₹50K'], ['100000', '₹1L'], ['200000', '₹2L'], ['500000', '₹5L']].map(q => '<button type="button" class="ef-chip" data-q="' + f.id + '" data-v="' + q[0] + '">' + q[1] + '</button>').join('') + '</div>';
      else if (f.type === 'chips' || f.type === 'multi') inp = '<div class="ef-chips" role="' + (f.type === 'multi' ? 'group' : 'radiogroup') + '" aria-label="' + esc(f.label) + '">' + f.options.map(opt => { const on = f.type === 'multi' ? (v || []).includes(opt) : v === opt; return '<button type="button" class="ef-chip' + (on ? ' on' : '') + '" data-c="' + f.id + '" data-v="' + esc(opt) + '" aria-pressed="' + on + '">' + esc(opt) + '</button>'; }).join('') + '</div>';
      else if (f.type === 'select') inp = '<select class="ef-in' + bad + '" id="' + id + '" data-f="' + f.id + '"><option value="">Choose...</option>' + f.options.map(opt => '<option value="' + esc(opt) + '"' + (v === opt ? ' selected' : '') + '>' + esc(opt) + '</option>').join('') + '</select>';
      else { const t = f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'text', ac = f.id === 'name' ? 'name' : f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'off'; inp = '<input class="ef-in' + bad + '" id="' + id + '" data-f="' + f.id + '" type="' + t + '" ' + (f.type === 'phone' ? 'inputmode="tel" ' : '') + 'autocomplete="' + ac + '" maxlength="' + (f.type === 'phone' ? 30 : 200) + '" placeholder="' + esc(f.ph || '') + '" value="' + esc(v || '') + '">'; }
      return '<div class="ef-field"><label class="ef-lbl" for="' + id + '">' + esc(f.label) + req + '</label>' + inp + (e ? '<div class="ef-err" role="alert">' + esc(e) + '</div>' : '') + '</div>';
    }

    let lastNotifiedStep = -1;
    function notifyStep() {
      if (typeof o.onStepChange !== 'function' || lastNotifiedStep === idx) return;
      lastNotifiedStep = idx;
      o.onStepChange(idx, N, idx < N ? steps[idx]._sourceIndex : cfg.steps.length);
    }
    function render(focus) {
      if (finished) { el.innerHTML = '<div class="ef-card"><div class="ef-done"><div class="ef-tick">✓</div><h2 class="ef-title" style="margin-top:0">' + (o.preview ? 'That is the whole form' : 'Enquiry sent') + '</h2><p class="ef-intro">' + esc(finished) + '</p>' +
        (o.preview ? '<p class="ef-intro" style="margin-top:10px;color:#737373">Preview only. Nothing was sent.</p>' : '') + (!o.preview && o.studio && o.studio.phone && waLink(o.studio.phone, o.studio.name) ? '<a class="ef-wa" target="_blank" rel="noopener" href="' + esc(waLink(o.studio.phone, o.studio.name)) + '">Chat on WhatsApp</a>' : '') + '<button type="button" class="ef-link" data-again="1">' + (o.preview ? 'Start again' : 'Send another enquiry') + '</button></div></div>'; return; }
      const review = idx >= N, step = steps[idx], st = o.studio || {};
      const head = '<div class="ef-brand"><div class="ef-logo">' + (st.logo && /^https:\/\//.test(st.logo) ? '<img src="' + esc(st.logo) + '" alt="">' : esc((st.name || 'S').trim().charAt(0).toUpperCase())) + '</div><div class="ef-studio">' + esc(st.name || 'Your studio') + '</div>' + (/^[\w.]{1,30}$/.test(st.instagram || '') ? '<a class="ef-ig" href="https://www.instagram.com/' + st.instagram + '/" target="_blank" rel="noopener" aria-label="' + esc(st.name || 'Studio') + ' on Instagram"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17 7v.01"/></svg></a>' : '') + '</div>' +
        (idx === 0 ? '<h1 class="ef-title">' + esc(o.title || 'Tell us about your event') + '</h1>' + (o.intro ? '<p class="ef-intro">' + esc(o.intro) + '</p>' : '') : '');
      const prog = '<div class="ef-prog" aria-hidden="true">' + Array.from({ length: N + 1 }, (_, i) => '<div class="ef-seg' + (i <= idx ? ' on' : '') + '"><i></i></div>').join('') + '</div><div class="ef-count">' + (review ? '<span>Review and send</span>' : '<span class="ef-sr">Step ' + (idx + 1) + ' of ' + (N + 1) + '</span><span>' + esc(step.title) + '</span>') + '</div>';
      let body;
      if (review) {
        body = '<div class="ef-step"><h2 class="ef-h2">Everything look right?</h2><p class="ef-sub">Check your details, then send.</p><dl class="ef-rev ef-fs">' +
          steps.map((s, si) => s.fields.filter(f => !empty(val(f))).map(f => '<div class="ef-row"><dt title="' + esc(f.label) + '">' + esc(f.label) + '</dt><dd>' + esc(show(f, val(f))) + '</dd><button type="button" class="ef-edit" data-go="' + si + '">Edit</button></div>').join('')).join('') + '</dl></div>';
      } else {
        body = '<div class="ef-step"><h2 class="ef-h2">' + esc(step.title) + '</h2>' + (step.subtitle ? '<p class="ef-sub">' + esc(step.subtitle) + '</p>' : '') + '<div class="ef-fs">' + step.fields.map(fieldHtml).join('') + '</div></div>';
      }
      const hp = '<div class="ef-hp" aria-hidden="true"><label>Website<input data-hp="1" tabindex="-1" autocomplete="off"></label></div>';
      el.innerHTML = '<div class="ef-card">' + head + prog + body + hp + '<div class="ef-top" role="alert">' + esc(top) + '</div><div class="ef-nav">' + (idx > 0 ? '<button type="button" class="ef-btn" data-back="1">Back</button>' : '') +
        '<button type="button" class="ef-btn go" data-next="1"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Sending...' : review ? 'Send enquiry' : idx === N - 1 ? 'Review' : 'Continue') + '</button></div></div>';
      if (focus && !o.preview) { const first = el.querySelector('.ef-in.bad') || el.querySelector('.ef-field:first-child .ef-in'); const w = doc.defaultView, touch = w && w.matchMedia && w.matchMedia('(hover:none)').matches; if (first && !review && (!touch || first.classList.contains('bad'))) first.focus({ preventScroll: !touch }); }
      notifyStep();
    }
    function waLink(phone, name) { let d = String(phone || '').replace(/\D/g, ''); if (d.length === 10) d = '91' + d; return d ? 'https://wa.me/' + d + '?text=' + encodeURIComponent('Hi ' + (name || '') + ', I just sent an enquiry through your form.') : ''; }
    function go(i, focus) { idx = Math.max(0, Math.min(N, i)); errs = {}; top = ''; render(focus !== false); if (!o.preview && el.scrollIntoView && focus !== false) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    function next() {
      if (busy) return;
      if (idx < N) { errs = validateStep(steps[idx], values, today); if (Object.keys(errs).length) { top = 'Please check the highlighted answers.'; render(true); return; } go(idx + 1); return; }
      // review: validate everything once more, jump to the first step with a problem
      for (let i = 0; i < N; i++) { const e = validateStep(steps[i], values, today); if (Object.keys(e).length) { idx = i; errs = e; top = 'Please check the highlighted answers.'; render(true); return; } }
      const payload = buildPayload(cfg, values); const hp = el.querySelector('[data-hp]'); payload.website = hp ? hp.value : '';
      busy = true; top = ''; render(false);
      const done = o.preview ? Promise.resolve({ message: o.success || 'Thank you! We will be in touch soon.' }) : o.onSubmit(payload);
      Promise.resolve(done).then(r => { finished = (r && r.message) || o.success || 'Thank you! We will be in touch soon.'; busy = false; if (key) try { sessionStorage.removeItem(key); } catch (e) { /* ignore */ } render(false); })
        .catch(e => { busy = false; top = (e && e.message) || 'Something went wrong. Please try again.'; render(false); });
    }
    const onInput = e => { const t = e.target; if (t.dataset && t.dataset.f) { values[t.dataset.f] = t.value; save(); if (errs[t.dataset.f]) { delete errs[t.dataset.f]; t.classList.remove('bad'); const m = t.closest('.ef-field').querySelector('.ef-err'); if (m) m.remove(); } } };
    const onClick = e => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.next) return next(); if (t.dataset.back) return go(idx - 1); if (t.dataset.go != null) return go(+t.dataset.go);
      if (t.dataset.again) { values = {}; finished = null; save(); return go(0); }
      const f = allFields(cfg).find(x => x.id === (t.dataset.c || t.dataset.q)); if (!f) return;
      if (t.dataset.q) { values[f.id] = t.dataset.v; } else if (f.type === 'multi') { const cur = values[f.id] || []; values[f.id] = cur.includes(t.dataset.v) ? cur.filter(x => x !== t.dataset.v) : cur.concat(t.dataset.v); } else values[f.id] = values[f.id] === t.dataset.v ? '' : t.dataset.v;
      delete errs[f.id]; save(); render(false);
    };
    const onKey = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.target.dataset.hp) { e.preventDefault(); next(); } };
    el.addEventListener('input', onInput); el.addEventListener('change', onInput); el.addEventListener('click', onClick); el.addEventListener('keydown', onKey);
    render(false);
    return { goto: i => go(i, false), step: () => idx, count: () => N, values: () => values, destroy() { el.removeEventListener('input', onInput); el.removeEventListener('change', onInput); el.removeEventListener('click', onClick); el.removeEventListener('keydown', onKey); el.innerHTML = ''; } };
  }

  return { esc, ACCENTS, STD, DEFAULT_EVENTS, CUSTOM_TYPES, ALL_TYPES, CHOICE, uid, defaultConfig, normalize, legacyFromConfig, visibleSteps, allFields, validateField, validateStep, buildPayload, todayStr, CSS, mount };
});
