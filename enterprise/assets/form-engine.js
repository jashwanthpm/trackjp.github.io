/* Sakkhi enquiry form engine: the step-by-step form clients fill in, and the same form shown as a live preview in the Form Studio.
   Works in a browser and in Node (tests). Everything shown to a visitor is escaped. */
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EF = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ACCENTS = { gold: { a: '#c9a96e', b: '#dab77e', name: 'Gold' }, rose: { a: '#e0788f', b: '#f0a0b2', name: 'Rose' }, emerald: { a: '#34d399', b: '#6ee7b7', name: 'Emerald' }, sky: { a: '#60a5fa', b: '#93c5fd', name: 'Sky' }, violet: { a: '#a78bfa', b: '#c4b5fd', name: 'Violet' } };
  const STD = {
    name: { type: 'text', label: 'Your name', ph: 'Full name' }, phone: { type: 'phone', label: 'Mobile number', ph: '98765 43210' }, email: { type: 'email', label: 'Email', ph: 'you@example.com' },
    event_type: { type: 'chips', label: 'What are you planning?' }, event_date: { type: 'date', label: 'Event date' }, location: { type: 'text', label: 'Location', ph: 'City or venue' },
    budget: { type: 'budget', label: 'Your budget' }, message: { type: 'long', label: 'Anything else we should know?', ph: 'Tell us about your event, the style you like, number of days...' }
  };
  const DEFAULT_EVENTS = ['Wedding', 'Pre-wedding', 'Engagement', 'Birthday', 'Corporate', 'Product', 'Other'];
  const DEFAULT_BUDGETS = ['Under ₹50,000', '₹50,000 to ₹1 lakh', '₹1 to 2 lakh', 'Above ₹2 lakh'];
  const CUSTOM_TYPES = { text: 'Short answer', long: 'Long answer', chips: 'Single choice', select: 'Dropdown', multi: 'Multiple choice', date: 'Date' };
  const ALL_TYPES = ['text', 'long', 'phone', 'email', 'date', 'budget', 'chips', 'multi', 'select'];
  const CHOICE = t => t === 'chips' || t === 'multi' || t === 'select';
  const uid = () => 'q_' + Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(2, 9).padEnd(5, 'x');
  const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
  const todayStr = () => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); };

  // The mobile number is asked for unless the company makes it optional.
  const stdField = (id, over) => Object.assign({ id, type: STD[id].type, label: STD[id].label, required: id === 'name' || id === 'phone', visible: true }, id === 'budget' ? { options: DEFAULT_BUDGETS.slice(), own: true } : {}, over || {});
  // "₹1 to 2 lakh" -> 100000. A range counts as its lower amount; words without a number give ''.
  function amount(text) {
    const unit = u => !u ? 1 : /^k|^t/i.test(u) ? 1e3 : /^l/i.test(u) ? 1e5 : 1e7, all = Array.from(String(text || '').matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand|lakhs?|lacs?|l\b|crores?|cr\b)?/gi));
    if (!all.length) return ''; const n = Number(all[0][1].replace(/,/g, '')), u = all[0][2] || (all[1] && n < 1000 ? all[1][2] : ''); return String(Math.round(n * unit(u)));
  }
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
        if (type === 'budget') { field.options = Array.isArray(f.options) ? Array.from(new Set(f.options.map(o => str(o, 60)).filter(Boolean))).slice(0, 8) : DEFAULT_BUDGETS.slice(); field.own = f.own !== false || !field.options.length; }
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
    if (empty(v)) return f.required ? (f.id === 'name' ? 'Please enter your name.' : f.id === 'phone' ? 'Please enter your mobile number.' : f.type === 'date' ? 'Please choose a date.' : CHOICE(f.type) || (f.type === 'budget' && (f.options || []).length) ? 'Please choose an option.' : 'Please fill this in.') : '';
    const s = Array.isArray(v) ? v : String(v).trim();
    switch (f.type) {
      case 'phone': { const d = s.replace(/\D/g, ''); return d.length < 7 ? 'That phone number looks too short.' : d.length > 15 ? 'That phone number looks too long.' : ''; }
      case 'email': return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? '' : 'That email address does not look right.';
      case 'date': return !/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s)) ? 'Please choose a valid date.' : s < (today || todayStr()) ? 'Please choose a date from today onwards.' : '';
      case 'budget': { if ((f.options || []).includes(s)) return ''; if (f.own === false) return 'Please pick one of the options.'; const n = Number(s.replace(/[^0-9.]/g, '')); return !isFinite(n) || !/\d/.test(s) ? 'Enter the budget as a number.' : ''; }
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
      if (f.type === 'budget' && (f.options || []).includes(v)) { p.budget = amount(v); p.budget_choice = v; return; }
      if (STD[f.id]) p[f.id] = Array.isArray(v) ? v.join(', ') : String(v).trim(); else p.answers[f.id] = Array.isArray(v) ? v.slice() : String(v).trim(); });
    return p;
  }
  const show = (f, v) => Array.isArray(v) ? v.join(', ') : f.type === 'date' && v ? new Date(v + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : f.type === 'budget' && v && !(f.options || []).includes(v) ? '₹' + Number(String(v).replace(/[^0-9.]/g, '')).toLocaleString('en-IN') : String(v);

  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const iso = (y, m, d) => y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  // Headings get one standout word: the last one, or the one written between *stars*.
  function emph(t) {
    t = String(t || '').trim(); if (/\*[^*]+\*/.test(t)) return esc(t).replace(/\*([^*]+)\*/g, '<em>$1</em>');
    const m = t.match(/^(.*\s)(\S+)$/); return m ? esc(m[1]) + '<em>' + esc(m[2]) + '</em>' : esc(t);
  }

  const CSS = `
.ef{--ef-a:#c9a96e;--ef-b:#dab77e;--ef-line:var(--c-line,#2e2925);--ef-mute:var(--c-mu,#a39a8e);--e-card:var(--c-card,#0f0e0c);--e-in:var(--c-in,#171411);--e-hi:var(--c-hi,#fff);--e-tx:var(--c-tx,#efe9df);--e-off:var(--c-off,#574f46);--e-key:var(--c-key,#25201b);--e-pop:var(--c-pop,#1a1714);--e-on:var(--c-on,#18120a);--e-bad:var(--c-bad,#ff9b8a);--e-ok:var(--c-ok,#4ade80);--e-hov:color-mix(in srgb,var(--ef-mute) 45%,var(--ef-line));color:var(--e-tx);font-family:inherit;line-height:1.45}
.ef *{box-sizing:border-box}
.ef-card{position:relative;background:var(--e-card);border:1px solid var(--ef-line);border-radius:22px;padding:16px;overflow:hidden}.ef-card.pop{min-height:452px}
.ef-brand{display:flex;align-items:center;gap:12px}
.ef-logo{width:44px;height:44px;border-radius:13px;background:var(--e-in);border:1px solid color-mix(in srgb,var(--ef-a) 40%,transparent);display:flex;align-items:center;justify-content:center;overflow:hidden;color:var(--ef-a);font-weight:800;font-size:18px;flex-shrink:0}
.ef-logo img{width:100%;height:100%;object-fit:cover}
.ef-studio{font-size:16px;font-weight:800;color:var(--e-hi);min-width:0;line-height:1.2;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ef-brand.big .ef-logo{width:60px;height:60px;border-radius:17px;font-size:24px}.ef-brand.big .ef-studio{font-size:20px;letter-spacing:-.01em}
.ef-ig{margin-left:auto;width:40px;height:40px;border-radius:50%;border:1px solid var(--ef-line);display:inline-flex;align-items:center;justify-content:center;color:var(--ef-a);flex-shrink:0}
.ef-prog{display:flex;align-items:center;gap:4px;margin:14px 0 12px}.ef-seg{flex:1;height:3px;border-radius:3px;background:var(--ef-line);overflow:hidden;position:relative}.ef-seg>i{position:absolute;inset:0;transform:scaleX(0);transform-origin:left;background:linear-gradient(90deg,var(--ef-a),var(--ef-b))}.ef-seg.on>i{transform:scaleX(1)}.ef-of{margin-left:8px;font-size:11.5px;font-weight:600;color:var(--ef-mute)}
.ef-anim .ef-seg.now>i{animation:efBar .5s cubic-bezier(.2,.8,.2,1) both}@keyframes efBar{from{transform:scaleX(0)}}
.ef-count,.ef-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ef-title,.ef-h2{font-family:var(--c-head,'Cormorant Garamond',Georgia,serif);font-weight:var(--c-hw,500);font-size:calc(32px*var(--c-hk,1));letter-spacing:var(--c-ls,-.01em);line-height:1.05;color:var(--e-hi);margin:0;overflow-wrap:anywhere}.ef-title em,.ef-h2 em{font-style:var(--c-em,italic);color:var(--ef-a)}
.ef-intro,.ef-sub{font-size:13px;color:var(--ef-mute);margin:4px 0 0}
.ef-part{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 8px;margin-top:12px}.ef-part .ef-h2{font-family:inherit;font-weight:700;font-size:13px;line-height:1.4;letter-spacing:0;color:var(--ef-a)}.ef-part .ef-h2 em{font-style:normal}.ef-part .ef-sub{margin:0;font-size:12.5px}.ef-part+.ef-fs{margin-top:10px}
.ef-fs{margin-top:16px}.ef-field{margin-bottom:14px}
.ef-anim .ef-field,.ef-anim .ef-rev,.ef-anim .ef-head{animation:efUp .42s cubic-bezier(.2,.8,.2,1) both}.ef-anim .ef-field:nth-child(1){animation-delay:.07s}.ef-anim .ef-field:nth-child(2){animation-delay:.14s}.ef-anim .ef-field:nth-child(n+3){animation-delay:.21s}
@keyframes efUp{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
.ef-lrow{display:flex;align-items:baseline;gap:8px;margin-bottom:7px}.ef-lbl{font-size:15px;font-weight:700;line-height:1.3;color:var(--e-hi);overflow-wrap:anywhere}.ef-lbl b{color:var(--ef-a)}.ef-opt{font-size:12px;color:var(--ef-mute)}
.ef-swap{margin-left:auto;background:none;border:0;padding:3px 0;color:var(--ef-a);font-family:inherit;font-weight:600;font-size:12.5px;cursor:pointer;white-space:nowrap}
.ef-in{display:block;width:100%;height:46px;background:var(--e-in);border:1px solid var(--ef-line);border-radius:12px;padding:0 14px;font-size:15px;color:var(--e-hi);outline:none;font-family:inherit;text-align:left;transition:border-color .15s,box-shadow .15s;color-scheme:var(--c-sch,dark)}
.ef-in:focus{border-color:var(--ef-a);box-shadow:0 0 0 3px color-mix(in srgb,var(--ef-a) 18%,transparent)}.ef-in::placeholder{color:var(--ef-mute);opacity:1}.ef-in.bad{border-color:var(--e-bad)}
@supports (-webkit-touch-callout:none){.ef-in{font-size:16px;-webkit-appearance:none}}
textarea.ef-in{height:68px;padding:10px 14px;line-height:1.4;resize:vertical}select.ef-in{appearance:none;background-image:linear-gradient(45deg,transparent 50%,var(--ef-mute) 50%),linear-gradient(135deg,var(--ef-mute) 50%,transparent 50%);background-position:calc(100% - 20px) 54%,calc(100% - 15px) 54%;background-size:5px 5px;background-repeat:no-repeat}
.ef-date{display:flex;align-items:center;gap:10px;cursor:pointer}.ef-date svg{color:var(--ef-a);flex-shrink:0}.ef-date.none{color:var(--ef-mute)}
.ef-chips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.ef-chips.c3{grid-template-columns:repeat(3,minmax(0,1fr))}.ef-chips.c3 .ef-chip{padding:6px 3px;font-size:12.5px}.ef-chips.c1{grid-template-columns:minmax(0,1fr)}
.ef-chip{min-height:42px;padding:6px 8px;border-radius:12px;border:1px solid var(--ef-line);background:var(--e-in);color:var(--e-tx);font-weight:600;font-size:13px;line-height:1.25;font-family:inherit;cursor:pointer;overflow-wrap:anywhere;transition:border-color .15s,background .15s,color .15s}
.ef-chip:hover{border-color:var(--e-hov)}.ef-chip.on{background:color-mix(in srgb,var(--ef-a) 18%,var(--e-in));border-color:var(--ef-a);box-shadow:inset 0 0 0 1px var(--ef-a);color:var(--ef-b)}
.ef-chip:focus-visible,.ef-btn:focus-visible,.ef-edit:focus-visible,.ef-ig:focus-visible,.ef-link:focus-visible,.ef-swap:focus-visible,.ef-cal button:focus-visible{outline:2px solid var(--ef-a);outline-offset:2px}
.ef-money{position:relative}.ef-money>span{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:var(--ef-a);font-weight:700;font-size:15px}.ef-money .ef-in{padding-left:32px}
.ef-err{font-size:12.5px;color:var(--e-bad);margin-top:5px}.ef-top{font-size:12.5px;color:var(--e-bad);margin:0 0 8px}.ef-top:empty{display:none}
.ef-nav{display:flex;gap:8px;margin-top:2px}.ef-btn{flex:1;height:48px;display:flex;align-items:center;justify-content:center;padding:0 12px;border-radius:13px;font-weight:700;font-size:15px;font-family:inherit;border:1px solid var(--ef-line);background:transparent;color:var(--e-tx);cursor:pointer;transition:.15s}
.ef-btn:hover{border-color:var(--e-hov);color:var(--e-hi)}.ef-btn.go{background:linear-gradient(135deg,var(--ef-a),var(--ef-b));border-color:transparent;color:var(--e-on);flex:2.4}.ef-btn.go:hover{filter:brightness(1.07)}.ef-btn:active{transform:scale(.985)}.ef-btn:disabled{opacity:.6;cursor:wait}
.ef-pop{position:absolute;inset:0;z-index:5;display:flex;align-items:flex-end;background:rgba(5,4,3,.72);animation:efFade .18s both}.ef-cal{width:100%;background:var(--e-pop);border-top:1px solid color-mix(in srgb,var(--ef-a) 35%,transparent);border-radius:20px 20px 0 0;padding:14px 14px 12px}.ef-anim2 .ef-cal{animation:efUp .28s cubic-bezier(.2,.8,.2,1) both}.ef-pop:not(.ef-anim2){animation:none}@keyframes efFade{from{opacity:0}}
.ef-calh{display:flex;align-items:center;gap:6px;margin-bottom:8px}.ef-cal button{font-family:inherit;cursor:pointer;border:0;background:none;color:var(--e-tx)}.ef-calh button{height:42px;border-radius:12px;background:var(--e-key);font-weight:700;font-size:15px}.ef-calh .ar{width:46px;font-size:20px;color:var(--ef-a)}.ef-calh .mid{flex:1}.ef-calh .mid span{color:var(--ef-a);font-size:11px;margin-left:6px}
.ef-days{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center}.ef-days i{font-style:normal;font-size:11.5px;font-weight:600;color:var(--ef-mute);padding:3px 0}.ef-days button{height:42px;border-radius:12px;font-size:15px;font-weight:600;padding:0}.ef-cal button:disabled{color:var(--e-off);cursor:default}.ef-days button:not(:disabled):hover,.ef-mons button:not(:disabled):hover{background:var(--ef-line)}.ef-days .today{box-shadow:inset 0 0 0 1px var(--e-hov)}.ef-cal .sel,.ef-cal .sel:hover{background:var(--ef-a)!important;color:var(--e-on)!important}
.ef-mons{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.ef-mons button{height:54px;border-radius:12px;background:var(--e-key);font-size:14px;font-weight:600}
.ef-calf{display:flex;justify-content:space-between;margin-top:8px}.ef-calf button{padding:9px 6px;font-size:13.5px;font-weight:700;color:var(--ef-mute)}.ef-calf button:last-child{margin-left:auto;color:var(--ef-a)}
.ef-rev{border:1px solid var(--ef-line);border-radius:14px;overflow:hidden;margin:14px 0 14px;background:var(--e-in)}.ef-row{display:flex;align-items:baseline;gap:10px;padding:4px 12px;border-bottom:1px solid var(--ef-line);font-size:13px}.ef-row:last-child{border:0}.ef-row dt{width:32%;color:var(--ef-mute);font-size:12px;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ef-row dd{margin:0;color:var(--e-hi);font-weight:600;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ef-edit{margin-left:auto;background:none;border:0;padding:4px 0 4px 8px;color:var(--ef-a);font-weight:600;font-size:12px;font-family:inherit;cursor:pointer;flex-shrink:0}
.ef-done{text-align:center;padding:14px 0 2px}.ef-tick{width:52px;height:52px;margin:0 auto 12px;border-radius:50%;background:color-mix(in srgb,var(--ef-a) 12%,transparent);border:1px solid var(--ef-a);display:flex;align-items:center;justify-content:center;font-size:23px;color:var(--ef-a)}
.ef-wa{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:16px;height:48px;border-radius:13px;color:var(--e-ok);border:1px solid color-mix(in srgb,var(--e-ok) 35%,transparent);background:color-mix(in srgb,var(--e-ok) 7%,transparent);font-weight:700;text-decoration:none;font-size:14px}
.ef-link{background:none;border:0;color:var(--ef-mute);font-size:12.5px;font-family:inherit;text-decoration:underline;cursor:pointer;margin-top:12px;padding:6px}
.ef-hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
@media (prefers-reduced-motion:reduce){.ef *,.ef-pop{animation:none!important;transition:none!important}}
.ef-pkg{display:flex;align-items:center;gap:10px;margin-top:12px;padding:8px 6px 8px 14px;border:1px solid color-mix(in srgb,var(--ef-a) 50%,transparent);border-radius:12px;background:color-mix(in srgb,var(--ef-a) 9%,transparent);font-size:13.5px}.ef-pkg b{color:var(--e-hi)}.ef-pkg span{min-width:0;flex:1;overflow-wrap:anywhere}.ef-pkg button{width:36px;height:36px;border:0;background:none;color:var(--ef-mute);font-size:20px;line-height:1;cursor:pointer}
`;

  // o: { config, legacy, studio:{name,logo,phone}, title, intro, success, preview, storageKey, startAt, onSubmit(payload) -> Promise<{message}> }
  function mount(el, o) {
    const cfg = normalize(o.config, o.legacy), steps = visibleSteps(cfg), N = steps.length, T = typeof CT !== 'undefined' && o.theme && o.theme.style ? CT.apply(el, o.theme) : null, acc = T || ACCENTS[cfg.accent] || ACCENTS.gold;
    let pkg = o.pkg || null;   // the package a client chose before opening the form
    const doc = el.ownerDocument, key = !o.preview && o.storageKey ? 'ef_draft_' + o.storageKey : null, today = todayStr();
    let idx = Math.min(Math.max(o.startAt || 0, 0), N), values = {}, errs = {}, top = '', busy = false, finished = null, cal = null, own = {}, drawn = -1;
    if (key) { try { values = JSON.parse(sessionStorage.getItem(key) || '{}') || {}; } catch (e) { values = {}; } }
    el.classList.add('ef'); el.style.setProperty('--ef-a', acc.a); el.style.setProperty('--ef-b', acc.b);
    const save = () => { if (key) try { sessionStorage.setItem(key, JSON.stringify(values)); } catch (e) { /* private mode */ } };
    const val = f => values[f.id];
    const fid = f => 'ef-' + f.id;

    const typesBudget = f => !f.options.length || (f.own && (own[f.id] || (!empty(val(f)) && !f.options.includes(val(f)))));
    // With neither a phone nor an email required, one of the two is still needed, so neither is called optional.
    const needsReply = f => (f.id === 'phone' || f.id === 'email') && !allFields(cfg).some(x => (x.id === 'phone' || x.id === 'email') && x.visible && x.required);
    function chips(f, v) {
      const multi = f.type === 'multi', long = Math.max.apply(null, f.options.map(x => x.length)), cols = long > 24 ? ' c1' : long <= 12 && f.options.length !== 2 && f.options.length !== 4 ? ' c3' : '';
      return '<div class="ef-chips' + cols + '" role="group" aria-label="' + esc(f.label) + '">' + f.options.map(opt => { const on = multi ? (v || []).includes(opt) : v === opt; return '<button type="button" class="ef-chip' + (on ? ' on' : '') + '" data-c="' + f.id + '" data-v="' + esc(opt) + '" aria-pressed="' + on + '">' + esc(opt) + '</button>'; }).join('') + '</div>';
    }
    function calHtml() {
      const v = values[cal.id] || '', ty = +today.slice(0, 4), tm = +today.slice(5, 7) - 1, y = cal.y, m = cal.m, first = y === ty && m <= tm, yr = cal.mode === 'months';
      const head = '<div class="ef-calh"><button type="button" class="ar" data-mv="-1" aria-label="' + (yr ? 'Previous year' : 'Previous month') + '"' + ((yr ? y <= ty : first) ? ' disabled' : '') + '>‹</button><button type="button" class="mid" data-mode="1" aria-live="polite">' + (yr ? y : MON[m] + ' ' + y + '<span>▼</span>') + '</button><button type="button" class="ar" data-mv="1" aria-label="' + (yr ? 'Next year' : 'Next month') + '"' + (y >= ty + 5 && (yr || m === 11) ? ' disabled' : '') + '>›</button></div>';
      let body;
      if (yr) body = '<div class="ef-mons">' + MON.map((n, i) => '<button type="button" data-mon="' + i + '"' + (y === ty && i < tm ? ' disabled' : '') + (v.slice(0, 7) === iso(y, i, 1).slice(0, 7) ? ' class="sel"' : '') + '>' + n.slice(0, 3) + '</button>').join('') + '</div>';
      else { const pad = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(); body = '<div class="ef-days">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(d => '<i aria-hidden="true">' + d + '</i>').join('') + '<i></i>'.repeat(pad) + Array.from({ length: days }, (_, i) => { const d = iso(y, m, i + 1), c = (d === v ? 'sel' : '') + (d === today ? ' today' : ''); return '<button type="button" data-day="' + d + '"' + (c ? ' class="' + c.trim() + '"' : '') + (d < today ? ' disabled' : '') + ' aria-label="' + (i + 1) + ' ' + MON[m] + ' ' + y + '"' + (d === v ? ' aria-pressed="true"' : '') + '>' + (i + 1) + '</button>'; }).join('') + '</div>'; }
      return '<div class="ef-pop' + (cal.fresh ? ' ef-anim2' : '') + '" data-shut="1"><div class="ef-cal" role="dialog" aria-modal="true" aria-label="Choose a date">' + head + body + '<div class="ef-calf">' + (v ? '<button type="button" data-clear="1">Clear date</button>' : '') + '<button type="button" data-close="1">Close</button></div></div></div>';
    }
    function openCal(id) { const d = values[id] && values[id] >= today ? values[id] : today; cal = { id, y: +d.slice(0, 4), m: +d.slice(5, 7) - 1, mode: 'days', fresh: true }; render(false); cal.fresh = false; const s = el.querySelector('.ef-days .sel, .ef-days .today'); if (s) s.focus({ preventScroll: true }); }
    function closeCal() { const id = cal.id; cal = null; render(false); const b = [...el.querySelectorAll('[data-cal]')].find(x => x.dataset.cal === id); if (b) b.focus({ preventScroll: true }); }
    function setDate(v) { values[cal.id] = v; delete errs[cal.id]; save(); closeCal(); }

    function fieldHtml(f) {
      const v = val(f), e = errs[f.id], req = f.required ? ' <b aria-label="required">*</b>' : '', id = fid(f), bad = e ? ' bad' : '';
      let inp = '', swap = '';
      if (f.type === 'long') inp = '<textarea class="ef-in' + bad + '" id="' + id + '" data-f="' + f.id + '" maxlength="2000" placeholder="' + esc(f.ph || '') + '">' + esc(v || '') + '</textarea>';
      else if (f.type === 'date') inp = '<button type="button" class="ef-in ef-date' + bad + (v ? '' : ' none') + '" id="' + id + '" data-cal="' + f.id + '" aria-haspopup="dialog"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="5" width="16" height="16" rx="3"/><path d="M4 11h16M8 3v4M16 3v4"/></svg><span>' + (v ? esc(show(f, v)) : 'Tap to choose a date') + '</span></button>';
      else if (f.type === 'budget') { const typing = typesBudget(f); if (f.options.length && f.own) swap = '<button type="button" class="ef-swap" data-own="' + f.id + '">' + (typing ? 'Choose a range' : 'Type an amount') + '</button>';
        inp = typing ? '<div class="ef-money"><span>₹</span><input class="ef-in' + bad + '" id="' + id + '" data-f="' + f.id + '" inputmode="numeric" maxlength="12" placeholder="150000" value="' + esc(v || '') + '"></div>' : chips(f, v); }
      else if (f.type === 'chips' || f.type === 'multi') inp = chips(f, v);
      else if (f.type === 'select') inp = '<select class="ef-in' + bad + '" id="' + id + '" data-f="' + f.id + '"><option value="">Choose...</option>' + f.options.map(opt => '<option value="' + esc(opt) + '"' + (v === opt ? ' selected' : '') + '>' + esc(opt) + '</option>').join('') + '</select>';
      else { const t = f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'text', ac = f.id === 'name' ? 'name' : f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'off'; inp = '<input class="ef-in' + bad + '" id="' + id + '" data-f="' + f.id + '" type="' + t + '" ' + (f.type === 'phone' ? 'inputmode="tel" ' : '') + 'autocomplete="' + ac + '" maxlength="' + (f.type === 'phone' ? 30 : 200) + '" placeholder="' + esc(f.ph || '') + '" value="' + esc(v || '') + '">'; }
      return '<div class="ef-field"><div class="ef-lrow"><label class="ef-lbl" for="' + id + '">' + esc(f.label) + req + '</label>' + (f.required || needsReply(f) ? '' : '<span class="ef-opt">optional</span>') + swap + '</div>' + inp + (e ? '<div class="ef-err" role="alert">' + esc(e) + '</div>' : '') + '</div>';
    }

    let lastNotifiedStep = -1;
    function notifyStep() {
      if (typeof o.onStepChange !== 'function' || lastNotifiedStep === idx) return;
      lastNotifiedStep = idx;
      o.onStepChange(idx, N, idx < N ? steps[idx]._sourceIndex : cfg.steps.length);
    }
    function render(focus) {
      if (finished) { el.innerHTML = '<div class="ef-card"><div class="ef-done"><div class="ef-tick">✓</div><h2 class="ef-title" style="margin-top:0">' + (o.preview ? 'That is the whole form' : 'Enquiry sent') + '</h2><p class="ef-intro">' + esc(finished) + '</p>' +
        (o.preview ? '<p class="ef-intro" style="margin-top:10px">Preview only. Nothing was sent.</p>' : '') + (!o.preview && o.studio && o.studio.phone && waLink(o.studio.phone, o.studio.name) ? '<a class="ef-wa" target="_blank" rel="noopener" href="' + esc(waLink(o.studio.phone, o.studio.name)) + '">Chat on WhatsApp</a>' : '') + '<button type="button" class="ef-link" data-again="1">' + (o.preview ? 'Start again' : 'Send another enquiry') + '</button></div></div>'; return; }
      const review = idx >= N, step = steps[idx], st = o.studio || {};
      const head = '<div class="ef-brand' + (idx === 0 ? ' big' : '') + '"><div class="ef-logo">' + (st.logo && /^https:\/\//.test(st.logo) ? '<img src="' + esc(st.logo) + '" alt="">' : esc((st.name || 'S').trim().charAt(0).toUpperCase())) + '</div><div class="ef-studio">' + esc(st.name || 'Your studio') + '</div>' + (/^[\w.]{1,30}$/.test(st.instagram || '') ? '<a class="ef-ig" href="https://www.instagram.com/' + st.instagram + '/" target="_blank" rel="noopener" aria-label="' + esc(st.name || 'Studio') + ' on Instagram"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17 7v.01"/></svg></a>' : '') + '</div>';
      const prog = '<div class="ef-prog" aria-hidden="true">' + Array.from({ length: N + 1 }, (_, i) => '<div class="ef-seg' + (i <= idx ? ' on' : '') + (i === idx ? ' now' : '') + '"><i></i></div>').join('') + '<span class="ef-of">' + (idx + 1) + ' of ' + (N + 1) + '</span></div><div class="ef-count">' + (review ? '<span>Review and send</span>' : '<span class="ef-sr">Step ' + (idx + 1) + ' of ' + (N + 1) + '</span><span>' + esc(step.title) + '</span>') + '</div>';
      let body;
      if (review) {
        body = '<div class="ef-step"><div class="ef-head"><h2 class="ef-h2">' + emph('Everything look right?') + '</h2><p class="ef-sub">Check your details, then send.</p></div><dl class="ef-rev">' + (pkg ? '<div class="ef-row"><dt>Package</dt><dd>' + esc(pkg.name) + '</dd><button type="button" class="ef-edit" data-nopkg="1">Remove</button></div>' : '') +
          steps.map((s, si) => s.fields.filter(f => !empty(val(f))).map(f => '<div class="ef-row"><dt title="' + esc(f.label) + '">' + esc(f.label) + '</dt><dd>' + esc(show(f, val(f))) + '</dd><button type="button" class="ef-edit" data-go="' + si + '">Edit</button></div>').join('')).join('') + '</dl></div>';
      } else {
        const sub = step.subtitle ? '<p class="ef-sub">' + esc(step.subtitle) + '</p>' : '';
        body = '<div class="ef-step">' + (idx === 0 ? '<div class="ef-head"><h1 class="ef-title">' + emph(o.title || 'Tell us about your event') + '</h1>' + (o.intro ? '<p class="ef-intro">' + esc(o.intro) + '</p>' : '') + (pkg ? '<div class="ef-pkg"><span>Your package: <b>' + esc(pkg.name) + '</b></span><button type="button" data-nopkg="1" aria-label="Remove this package">×</button></div>' : '') + '<div class="ef-part"><h2 class="ef-h2">' + esc(step.title) + '</h2>' + sub + '</div></div>' : '<div class="ef-head"><h2 class="ef-h2">' + emph(step.title) + '</h2>' + sub + '</div>') + '<div class="ef-fs">' + step.fields.map(fieldHtml).join('') + '</div></div>';
      }
      const hp = '<div class="ef-hp" aria-hidden="true"><label>Website<input data-hp="1" tabindex="-1" autocomplete="off"></label></div>';
      const act = doc.activeElement, back = act && el.contains(act) && act.dataset && act.dataset.c ? [act.dataset.c, act.dataset.v] : null, moved = drawn !== idx; drawn = idx;
      el.innerHTML = '<div class="ef-card' + (moved ? ' ef-anim' : '') + (cal ? ' pop' : '') + '"><div' + (cal ? ' inert' : '') + '>' + head + prog + body + hp + '<div class="ef-top" role="alert">' + esc(top) + '</div><div class="ef-nav">' + (idx > 0 ? '<button type="button" class="ef-btn" data-back="1">Back</button>' : '') +
        '<button type="button" class="ef-btn go" data-next="1"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Sending...' : review ? 'Send enquiry' : idx === N - 1 ? 'Review' : 'Continue') + '</button></div></div>' + (cal ? calHtml() : '') + '</div>';
      if (back) { const b = [...el.querySelectorAll('[data-c]')].find(x => x.dataset.c === back[0] && x.dataset.v === back[1]); if (b) b.focus({ preventScroll: true }); }
      if (focus && !o.preview) { const first = el.querySelector('.ef-in.bad') || el.querySelector('.ef-field:first-child .ef-in'); const w = doc.defaultView, touch = w && w.matchMedia && w.matchMedia('(hover:none)').matches; if (first && !review && (!touch || first.classList.contains('bad'))) first.focus({ preventScroll: !touch }); }
      notifyStep();
    }
    function waLink(phone, name) { let d = String(phone || '').replace(/\D/g, ''); if (d.length === 10) d = '91' + d; return d ? 'https://wa.me/' + d + '?text=' + encodeURIComponent('Hi ' + (name || '') + ', I just sent an enquiry through your form.') : ''; }
    function go(i, focus) { cal = null; idx = Math.max(0, Math.min(N, i)); errs = {}; top = ''; render(focus !== false); if (!o.preview && el.scrollIntoView && focus !== false) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    function next() {
      if (busy) return;
      if (idx < N) { errs = validateStep(steps[idx], values, today); if (Object.keys(errs).length) { top = 'Please check the highlighted answers.'; render(true); return; } go(idx + 1); return; }
      // review: validate everything once more, jump to the first step with a problem
      for (let i = 0; i < N; i++) { const e = validateStep(steps[i], values, today); if (Object.keys(e).length) { idx = i; errs = e; top = 'Please check the highlighted answers.'; render(true); return; } }
      const payload = buildPayload(cfg, values); const hp = el.querySelector('[data-hp]'); payload.website = hp ? hp.value : ''; if (pkg) payload.package_id = pkg.id;
      busy = true; top = ''; render(false);
      const done = o.preview ? Promise.resolve({ message: o.success || 'Thank you! We will be in touch soon.' }) : o.onSubmit(payload);
      Promise.resolve(done).then(r => { finished = (r && r.message) || o.success || 'Thank you! We will be in touch soon.'; busy = false; if (key) try { sessionStorage.removeItem(key); } catch (e) { /* ignore */ } render(false); })
        .catch(e => { busy = false; top = (e && e.message) || 'Something went wrong. Please try again.'; render(false); });
    }
    const onInput = e => { const t = e.target; if (t.dataset && t.dataset.f) { values[t.dataset.f] = t.value; save(); if (errs[t.dataset.f]) { delete errs[t.dataset.f]; t.classList.remove('bad'); const m = t.closest('.ef-field').querySelector('.ef-err'); if (m) m.remove(); } } };
    const onClick = e => {
      if (e.target.dataset && e.target.dataset.shut) return closeCal();
      const t = e.target.closest('button'); if (!t || t.disabled) return;
      if (t.dataset.cal) return openCal(t.dataset.cal);
      if (cal) {
        if (t.dataset.day) return setDate(t.dataset.day); if (t.dataset.clear) return setDate(''); if (t.dataset.close) return closeCal();
        if (t.dataset.mode) cal.mode = cal.mode === 'days' ? 'months' : 'days'; else if (t.dataset.mon != null) { cal.m = +t.dataset.mon; cal.mode = 'days'; }
        else if (t.dataset.mv) { if (cal.mode === 'months') cal.y += +t.dataset.mv; else { const d = new Date(cal.y, cal.m + +t.dataset.mv, 1); cal.y = d.getFullYear(); cal.m = d.getMonth(); } const nowM = +today.slice(5, 7) - 1; if (cal.y === +today.slice(0, 4) && cal.m < nowM) cal.m = nowM; }
        else return;
        const mv = t.dataset.mv; render(false); const n = mv && el.querySelector('[data-mv="' + mv + '"]:not(:disabled)') || el.querySelector('.mid'); if (n) n.focus({ preventScroll: true }); return;
      }
      if (t.dataset.own) { const f = allFields(cfg).find(x => x.id === t.dataset.own), typing = typesBudget(f); own[f.id] = !typing; values[f.id] = ''; delete errs[f.id]; save(); render(false); if (!typing) { const i = el.querySelector('#' + fid(f)); if (i) i.focus({ preventScroll: true }); } return; }
      if (t.dataset.nopkg) { pkg = null; return render(false); }
      if (t.dataset.next) return next(); if (t.dataset.back) return go(idx - 1); if (t.dataset.go != null) return go(+t.dataset.go);
      if (t.dataset.again) { values = {}; finished = null; own = {}; drawn = -1; save(); return go(0); }
      const f = allFields(cfg).find(x => x.id === t.dataset.c); if (!f) return;
      if (f.type === 'multi') { const cur = values[f.id] || []; values[f.id] = cur.includes(t.dataset.v) ? cur.filter(x => x !== t.dataset.v) : cur.concat(t.dataset.v); } else values[f.id] = values[f.id] === t.dataset.v ? '' : t.dataset.v;
      delete errs[f.id]; save(); render(false);
    };
    const onKey = e => {
      if (cal) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closeCal(); }
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key], at = e.target.dataset && e.target.dataset.day; if (!step || !at) return; e.preventDefault();
        const d = new Date(+at.slice(0, 4), +at.slice(5, 7) - 1, +at.slice(8) + step), to = iso(d.getFullYear(), d.getMonth(), d.getDate()); if (to < today || d.getFullYear() > +today.slice(0, 4) + 5) return;
        if (d.getMonth() !== cal.m) { cal.y = d.getFullYear(); cal.m = d.getMonth(); render(false); } const b = el.querySelector('[data-day="' + to + '"]'); if (b) b.focus({ preventScroll: true }); return;
      }
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.target.dataset.hp) { e.preventDefault(); next(); } };
    el.addEventListener('input', onInput); el.addEventListener('change', onInput); el.addEventListener('click', onClick); el.addEventListener('keydown', onKey);
    render(false);
    return { goto: i => go(i, false), step: () => idx, count: () => N, values: () => values, destroy() { el.removeEventListener('input', onInput); el.removeEventListener('change', onInput); el.removeEventListener('click', onClick); el.removeEventListener('keydown', onKey); el.innerHTML = ''; } };
  }

  return { esc, ACCENTS, STD, DEFAULT_EVENTS, DEFAULT_BUDGETS, amount, CUSTOM_TYPES, ALL_TYPES, CHOICE, uid, defaultConfig, normalize, legacyFromConfig, visibleSteps, allFields, validateField, validateStep, buildPayload, todayStr, CSS, mount };
});
