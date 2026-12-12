/* Sakkhi Enterprise — Enquiry Form Studio controller. The public form engine remains shared with the client form. */
(async function () {
  const $ = id => document.getElementById(id);
  const withTimeout = (promise, ms, message) => {
    let timer;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })
    ]).finally(() => clearTimeout(timer));
  };
  const showBootError = (message) => {
    const main = $('main');
    if (!main) return;
    main.innerHTML = '<div class="e-card e-empty" role="alert" style="grid-column:1/-1;padding:28px;text-align:center"><i class="ti ti-alert-triangle" style="font-size:24px;color:var(--warn)"></i><h2 class="text-sm font-bold text-white mt-3">Enquiry Form Studio could not start</h2><p class="e-sub mt-2" style="line-height:1.6"></p><button type="button" class="e-btn primary mt-4" id="ef-retry">Try again</button></div>';
    main.querySelector('.e-sub').textContent = message || 'Please check your connection and try again.';
    main.querySelector('#ef-retry').onclick = () => location.reload();
  };
  const esc = window.ENT && ENT.esc ? ENT.esc : (v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  if (!window.ENT || !window.EF) {
    const missing = [!window.ENT && 'Enterprise runtime', !window.EF && 'Enquiry form engine'].filter(Boolean);
    throw new Error('Form Studio dependencies unavailable: ' + missing.join(' and ') + '. Please reopen Enterprise and try again.');
  }
  $('ef-css').textContent = EF.CSS;
  let parentContext = null;
  try { if (window.parent && window.parent !== window) parentContext = window.parent.ENT_CTX || null; } catch (e) { /* use the local session fallback */ }
  const ctx = parentContext || await withTimeout(ENT.loadContext(), 15000, 'Workspace sign-in is taking too long. Please try again.');
  if (!ctx || !ctx.ws || !ctx.user) throw new Error('Your Enterprise workspace session is unavailable. Please return to Enterprise and open Enquiry Forms again.');
  if (!ENT.can(ctx.role, 'forms')) { $('main').innerHTML = '<div class="e-card e-empty" style="grid-column:1/-1"><i class="ti ti-lock"></i>Only owners, admins and managers can edit enquiry forms.</div>'; return; }
  const W = ctx.ws.id, me = ctx.user.id, host = location.host || 'sakkhi.co.in';
  const SLUG_OK = /^[a-z0-9](?:[a-z0-9]|-(?!-)){1,38}[a-z0-9]$/;
  const ICON = { text: 'ti-cursor-text', long: 'ti-align-left', phone: 'ti-phone', email: 'ti-mail', date: 'ti-calendar', budget: 'ti-currency-rupee', chips: 'ti-circle-dot', multi: 'ti-checkbox', select: 'ti-selector' };
  let form = null, draft = null, snap = '', count30 = 0, ctrl = null, pvStep = 0, slugState = { kind: 'current' }, slugTimer = null, pvTimer = null;
  const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
  const link = () => location.origin + '/enquiry/' + draft.slug;
  const fromForm = f => ({ slug: f.slug || '', title: f.title, intro: f.intro, success: f.success_message, active: !!f.is_active, config: EF.normalize(f.config, f) });
  const isDirty = () => JSON.stringify(draft) !== snap;
  const fields = () => EF.allFields(draft.config);

  async function load() {
    try {
      let rows = await withTimeout(ENT.sb('enterprise_inquiry_forms?workspace_id=eq.' + W + '&select=*&order=created_at.asc&limit=1'), 15000, 'The enquiry form database request timed out.');
      if (!rows.length) rows = await withTimeout(ENT.sb('enterprise_inquiry_forms', { method: 'POST', prefer: 'return=representation', body: { workspace_id: W, created_by: me } }), 15000, 'Creating the enquiry form timed out.');
      if (!rows || !rows[0]) throw new Error('No enquiry form was returned by the database. Please try again.');
      form = rows[0]; draft = fromForm(form); snap = JSON.stringify(draft);
      // Open the editor as soon as the saved form is available. The analytics count
      // is secondary and must never keep the whole studio on its loading skeleton.
      draw(); drawPreview(); sync();
      const since = new Date(Date.now() - 30 * 864e5).toISOString();
      withTimeout(ENT.sb('enterprise_leads?workspace_id=eq.' + W + '&form_id=eq.' + form.id + '&created_at=gte.' + encodeURIComponent(since) + '&select=id'), 15000, 'Loading recent enquiry counts timed out.')
        .then(rows => {
          count30 = (rows || []).length;
          const count = $('ef-count30');
          if (count) count.textContent = String(count30);
        })
        .catch(e => console.warn('[Enquiry Form Studio] Recent enquiry count unavailable:', e));
    } catch (e) {
      const message = 'Could not load your form: ' + (e && e.message ? e.message : 'Please try again.');
      $('main').innerHTML = '<div class="e-card e-empty" role="alert" style="grid-column:1/-1;padding:28px;text-align:center"><i class="ti ti-alert-triangle" style="font-size:24px;color:var(--warn)"></i><h2 class="text-sm font-bold text-white mt-3">Could not load your enquiry form</h2><p class="e-sub mt-2" id="ef-load-error" style="line-height:1.6"></p><button type="button" class="e-btn primary mt-4" id="ef-load-retry">Try again</button></div>';
      $('ef-load-error').textContent = message;
      $('ef-load-retry').onclick = load;
    }
  }

  /* ---------- page ---------- */
  function draw() {
    $('main').innerHTML = '<div class="space-y-4 min-w-0">' +
      '<section class="e-card p-5" id="card-link"></section>' +
      '<section class="e-card p-5"><h2 class="text-sm font-bold text-white mb-4">Look &amp; messages</h2>' +
        '<div class="e-label">Colour</div><div class="flex gap-3 mb-4" id="swatches">' + Object.entries(EF.ACCENTS).map(([k, a]) => '<button class="swatch' + (draft.config.accent === k ? ' on' : '') + '" data-accent="' + k + '" title="' + a.name + '" aria-label="' + a.name + '" style="background:' + a.a + '"></button>').join('') + '</div>' +
        '<div class="mb-3"><label class="e-label" for="f-title">Heading</label><input id="f-title" class="e-input" maxlength="90" value="' + esc(draft.title) + '"></div>' +
        '<div class="mb-3"><label class="e-label" for="f-intro">Short introduction</label><textarea id="f-intro" class="e-textarea" maxlength="300" style="min-height:70px">' + esc(draft.intro) + '</textarea></div>' +
        '<div><label class="e-label" for="f-ok">Message after sending</label><textarea id="f-ok" class="e-textarea" maxlength="300" style="min-height:70px">' + esc(draft.success) + '</textarea></div></section>' +
      '<section class="e-card p-5"><div class="flex items-center justify-between mb-1"><h2 class="text-sm font-bold text-white">Steps &amp; questions</h2><button class="e-btn sm" id="reset"><i class="ti ti-restore"></i> Reset to default</button></div><p class="e-sub mb-4">Clients answer one step at a time. Your name question is always asked, and clients must be able to give a phone number or an email.</p><div id="steps" class="space-y-3"></div>' +
        '<button class="e-btn mt-3 w-full" id="addstep"' + (draft.config.steps.length >= 6 ? ' disabled' : '') + '><i class="ti ti-plus"></i> Add a step</button></section></div>' +
      '<aside class="sticky-pv"><div class="e-card p-4"><div class="flex items-center justify-between mb-3"><h2 class="text-sm font-bold text-white">Live preview</h2><span class="e-sub">What clients see</span></div><div id="pvchips" class="flex gap-2 flex-wrap mb-3"></div><div class="pvframe"><div id="pv"></div></div></div></aside>';
    drawLink(); drawSteps();
  }

  function drawLink() {
    const st = slugState, msg = { current: ['This is your live link', '#737373'], checking: ['Checking…', '#737373'], ok: ['✓ Available', 'var(--ok)'], taken: ['Already taken by another company, try another', 'var(--bad)'], reserved: ['That name is reserved, try another', 'var(--bad)'], format: ['Use 3 to 40 letters, numbers or single hyphens', 'var(--bad)'], error: ['Could not check right now', 'var(--warn)'] }[st.kind];
    $('card-link').innerHTML = '<div class="flex items-start justify-between gap-3 mb-3"><div><h2 class="text-sm font-bold text-white">Your form link</h2><p class="e-sub">Made from your company name. Change it to anything you like.</p></div>' +
      '<label class="tg" style="color:' + (draft.active ? 'var(--ok)' : '#8a8a8a') + '"><input type="checkbox" id="f-active" ' + (draft.active ? 'checked' : '') + '>' + (draft.active ? 'Accepting enquiries' : 'Paused') + '</label></div>' +
      '<div class="slugbox"><span>' + esc(host) + '/enquiry/</span><input id="slug" value="' + esc(draft.slug) + '" maxlength="40" spellcheck="false" autocapitalize="off" aria-label="Link name"></div>' +
      '<div id="slugmsg" class="text-[12px] mt-1.5" style="color:' + msg[1] + ';min-height:16px">' + msg[0] + '</div>' +
      (form.slug && draft.slug !== form.slug ? '<div class="text-[12px] mt-1" style="color:var(--warn)">Changing the link: the old name stops working once you publish. Links that use the older code keep working.</div>' : '') +
      '<div class="grid grid-cols-2 gap-2 mt-3"><button class="e-btn" id="copy"><i class="ti ti-copy"></i> Copy link</button><a class="e-btn" id="open" target="_blank" rel="noopener" href="' + esc(link()) + '"><i class="ti ti-external-link"></i> Open</a>' +
      '<a class="e-btn" id="share" target="_blank" rel="noopener" href="https://wa.me/?text=' + ENT.q('Planning an event with ' + ctx.ws.name + '? Tell us about it here: ' + link()) + '"><i class="ti ti-brand-whatsapp"></i> Share</a><button class="e-btn" id="embed"><i class="ti ti-code"></i> Copy embed code</button></div>' +
      '<div class="e-sub mt-3"><i class="ti ti-inbox" style="color:var(--gold)"></i> <b class="text-white" id="ef-count30">' + count30 + '</b> enquiries from this form in the last 30 days</div>' +
      '<details class="mt-3"><summary class="e-sub cursor-pointer">Older code link</summary><div class="mt-2 flex gap-2"><input class="e-input" readonly value="' + esc(location.origin + '/enquiry/' + form.token) + '" aria-label="Older code link"><button class="e-btn sm" id="copytok">Copy</button><button class="e-btn danger sm" id="resettok">Reset</button></div></details>';
  }

  function drawSteps() {
    const steps = draft.config.steps;
    $('steps').innerHTML = steps.map((s, si) => {
      const hasStd = s.fields.some(f => EF.STD[f.id]);
      return '<div class="e-card p-3" style="background:#0a0a0a" data-si="' + si + '"><div class="flex items-center gap-2 mb-2"><span class="e-badge qualified">Step ' + (si + 1) + '</span>' +
        '<input class="e-input" style="padding:.4rem .6rem" data-sf="title" maxlength="60" placeholder="Step title" value="' + esc(s.title) + '" aria-label="Step title">' +
        '<button class="ibtn" data-act="step-up" ' + (si === 0 ? 'disabled' : '') + ' title="Move up" aria-label="Move step up"><i class="ti ti-arrow-up"></i></button><button class="ibtn" data-act="step-down" ' + (si === steps.length - 1 ? 'disabled' : '') + ' title="Move down" aria-label="Move step down"><i class="ti ti-arrow-down"></i></button>' +
        '<button class="ibtn del" data-act="step-del" ' + (hasStd ? 'disabled title="Built-in questions in this step must be moved first"' : 'title="Delete step"') + ' aria-label="Delete step"><i class="ti ti-trash"></i></button></div>' +
        '<input class="e-input mb-3" style="padding:.4rem .6rem;font-size:12px" data-sf="subtitle" maxlength="120" placeholder="Short helper text (optional)" value="' + esc(s.subtitle) + '" aria-label="Step helper text">' +
        '<div class="space-y-2">' + s.fields.map((f, fi) => fieldRow(f, fi, si, s, steps)).join('') + '</div>' +
        '<select class="mini mt-3" data-add="' + si + '" aria-label="Add a question"><option value="">+ Add a question…</option>' + Object.entries(EF.CUSTOM_TYPES).map(([k, l]) => '<option value="' + k + '">' + l + '</option>').join('') + '</select></div>';
    }).join('');
    const add = $('addstep'); if (add) add.disabled = steps.length >= 6;      // the limit shows on the button itself
  }
  function fieldRow(f, fi, si, s, steps) {
    const std = !!EF.STD[f.id], locked = f.id === 'name';
    return '<div class="frow' + (f.visible ? '' : ' off') + '" data-fi="' + fi + '"><div class="flex items-center gap-2"><i class="ti ' + (ICON[f.type] || 'ti-cursor-text') + ' text-[#c9a96e]"></i>' +
      '<input class="e-input" style="padding:.4rem .6rem" data-ff="label" maxlength="120" value="' + esc(f.label) + '" aria-label="Question">' +
      '<button class="ibtn" data-act="f-up" ' + (fi === 0 ? 'disabled' : '') + ' aria-label="Move question up"><i class="ti ti-arrow-up"></i></button><button class="ibtn" data-act="f-down" ' + (fi === s.fields.length - 1 ? 'disabled' : '') + ' aria-label="Move question down"><i class="ti ti-arrow-down"></i></button>' +
      (std ? '' : '<button class="ibtn del" data-act="f-del" title="Delete question" aria-label="Delete question"><i class="ti ti-trash"></i></button>') + '</div>' +
      '<div class="flex items-center gap-4 mt-2 flex-wrap"><span class="e-sub" style="font-size:10px">' + (std ? 'Built-in' : EF.CUSTOM_TYPES[f.type] || f.type) + '</span>' +
      (locked ? '<span class="e-sub" style="font-size:11px">Always shown and required</span>' : '<label class="tg"><input type="checkbox" data-ff="visible" ' + (f.visible ? 'checked' : '') + '>Show</label><label class="tg"><input type="checkbox" data-ff="required" ' + (f.required ? 'checked' : '') + (f.visible ? '' : ' disabled') + '>Required</label>') +
      (steps.length > 1 ? '<select class="mini ml-auto" data-ff="moveto" aria-label="Move to step">' + steps.map((x, k) => '<option value="' + k + '" ' + (k === si ? 'selected' : '') + '>Step ' + (k + 1) + '</option>').join('') + '</select>' : '') + '</div>' +
      (EF.CHOICE(f.type) ? '<textarea class="e-textarea mt-2" style="min-height:64px;font-size:12px" data-ff="options" placeholder="One option per line" aria-label="Options">' + esc((f.options || []).join('\n')) + '</textarea>' : '') + '</div>';
  }

  /* ---------- preview ---------- */
  function drawPreview() {
    if (ctrl) { pvStep = ctrl.step(); ctrl.destroy(); }
    ctrl = EF.mount($('pv'), { config: draft.config, legacy: draft, studio: { name: ctx.ws.name, logo: ctx.ws.logo_url, phone: ctx.ws.phone }, title: draft.title, intro: draft.intro, success: draft.success, preview: true, startAt: pvStep });
    $('pvchips').innerHTML = Array.from({ length: ctrl.count() + 1 }, (_, i) => '<button class="e-chip' + (i === ctrl.step() ? ' on' : '') + '" data-pv="' + i + '">' + (i < ctrl.count() ? 'Step ' + (i + 1) : 'Review') + '</button>').join('');
  }
  const schedulePreview = () => { clearTimeout(pvTimer); pvTimer = setTimeout(drawPreview, 220); };
  const sync = () => { const d = isDirty(); $('dirty').classList.toggle('hidden', !d); $('discard').classList.toggle('hidden', !d); $('save').disabled = !d || ['checking', 'taken', 'reserved', 'format'].includes(slugState.kind); };
  const changed = (structure) => { draft.config = EF.normalize(draft.config, draft); if (structure) { drawSteps(); } schedulePreview(); sync(); };

  /* ---------- link name ---------- */
  const tidySlug = v => v.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-{2,}/g, '-').slice(0, 40);
  function checkSlug() {
    clearTimeout(slugTimer); const s = draft.slug;
    if (s === form.slug) { slugState = { kind: 'current' }; paintSlug(); return; }
    if (!SLUG_OK.test(s)) { slugState = { kind: 'format' }; paintSlug(); return; }
    slugState = { kind: 'checking' }; paintSlug();
    slugTimer = setTimeout(async () => {
      try { const r = await ENT.rpc('enterprise_slug_available', { p_slug: s, p_form_id: form.id }); if (draft.slug !== s) return; slugState = { kind: r.ok ? 'ok' : (r.reason || 'taken') }; }
      catch (e) { slugState = { kind: 'error' }; }
      paintSlug();
    }, 380);
  }
  function paintSlug() { drawLinkKeepInput(); sync(); }
  function drawLinkKeepInput() { const i = $('slug'), pos = i ? i.selectionStart : 0, focus = document.activeElement === i; drawLink(); if (focus) { const n = $('slug'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } }

  /* ---------- events ---------- */
  const main = $('main');
  main.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'slug') { const v = tidySlug(t.value); if (v !== t.value) t.value = v; draft.slug = v; checkSlug(); return; }
    if (t.id === 'f-title') draft.title = t.value; else if (t.id === 'f-intro') draft.intro = t.value; else if (t.id === 'f-ok') draft.success = t.value;
    else if (t.dataset.sf) draft.config.steps[+t.closest('[data-si]').dataset.si][t.dataset.sf] = t.value;
    else if (t.dataset.ff === 'label') draft.config.steps[+t.closest('[data-si]').dataset.si].fields[+t.closest('[data-fi]').dataset.fi].label = t.value;
    else if (t.dataset.ff === 'options') draft.config.steps[+t.closest('[data-si]').dataset.si].fields[+t.closest('[data-fi]').dataset.fi].options = t.value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 12);
    else return;
    schedulePreview(); sync();
  });
  main.addEventListener('change', e => {
    const t = e.target, step = t.closest('[data-si]'), row = t.closest('[data-fi]');
    if (t.id === 'f-active') { draft.active = t.checked; drawLink(); sync(); return; }
    if (t.dataset.add != null) { const type = t.value; if (!type) return; const f = { id: EF.uid(), type, label: type === 'date' ? 'Date' : 'New question', required: false, visible: true }; if (EF.CHOICE(type)) f.options = ['Option 1', 'Option 2'];
      if (EF.allFields(draft.config).length >= 25) { ENT.toast('A form can have at most 25 questions', 'err'); t.value = ''; return; } draft.config.steps[+t.dataset.add].fields.push(f); changed(true); return; }
    if (!row) return; const si = +step.dataset.si, fi = +row.dataset.fi, f = draft.config.steps[si].fields[fi];
    if (t.dataset.ff === 'visible' || t.dataset.ff === 'required') {
      const before = f[t.dataset.ff]; f[t.dataset.ff] = t.checked;
      if (t.dataset.ff === 'visible' && !t.checked && (f.id === 'phone' || f.id === 'email') && !fields().some(x => (x.id === 'phone' || x.id === 'email') && x.visible)) { f.visible = before; ENT.toast('Keep a phone number or an email so you can reply to clients', 'err'); }
      if (t.dataset.ff === 'visible' && !f.visible) f.required = false; changed(true);
    } else if (t.dataset.ff === 'moveto') { const to = +t.value; if (to !== si) { draft.config.steps[si].fields.splice(fi, 1); draft.config.steps[to].fields.push(f); changed(true); } }
  });
  main.addEventListener('click', async e => {
    const t = e.target.closest('button, a'); if (!t) return;
    if (t.dataset.accent) { draft.config.accent = t.dataset.accent; document.querySelectorAll('.swatch').forEach(s => s.classList.toggle('on', s === t)); schedulePreview(); sync(); return; }
    if (t.dataset.pv != null) { ctrl.goto(+t.dataset.pv); pvStep = +t.dataset.pv; document.querySelectorAll('#pvchips .e-chip').forEach(c => c.classList.toggle('on', c === t)); return; }
    const copy = async (v, m) => { try { await navigator.clipboard.writeText(v); ENT.toast(m, 'ok'); } catch (x) { ENT.toast(v); } };
    if (t.id === 'copy') return copy(link(), 'Link copied'); if (t.id === 'copytok') return copy(location.origin + '/enquiry/' + form.token, 'Code link copied');
    if (t.id === 'embed') return copy('<iframe src="' + link() + '" width="100%" height="860" style="border:0;border-radius:24px" title="Enquiry form"></iframe>', 'Embed code copied');
    if (t.id === 'resettok') { if (!await ENT.confirm('Anyone using the older code link will see “not available”. Your named link is not affected.', { title: 'Reset the code link?', danger: true, ok: 'Reset' })) return;
      try { const token = hex(9); await ENT.sb('enterprise_inquiry_forms?id=eq.' + form.id, { method: 'PATCH', body: { token, updated_at: new Date().toISOString() } }); form.token = token; drawLink(); ENT.toast('New code link created', 'ok'); } catch (x) { ENT.toast('Could not reset: ' + x.message, 'err'); } return; }
    if (t.id === 'reset') { if (!await ENT.confirm('Your questions and steps go back to the standard form. Your link and messages stay as they are.', { title: 'Reset the form layout?', ok: 'Reset' })) return; draft.config = Object.assign(EF.defaultConfig(draft), { accent: draft.config.accent }); changed(true); return; }
    if (t.id === 'addstep') { if (draft.config.steps.length < 6) { draft.config.steps.push({ id: 's' + Math.random().toString(36).slice(2, 6), title: 'New step', subtitle: '', fields: [{ id: EF.uid(), type: 'text', label: 'New question', required: false, visible: true }] }); changed(true); } return; }
    const act = t.dataset.act; if (!act) return; const stepEl = t.closest('[data-si]'), si = +stepEl.dataset.si, steps = draft.config.steps, swap = (a, i, j) => { const x = a[i]; a[i] = a[j]; a[j] = x; };
    if (act === 'step-up' && si > 0) swap(steps, si, si - 1); else if (act === 'step-down' && si < steps.length - 1) swap(steps, si, si + 1);
    else if (act === 'step-del') { if (steps[si].fields.some(f => EF.STD[f.id])) return; if (steps[si].fields.length && !await ENT.confirm('This removes the step and its ' + steps[si].fields.length + ' question(s).', { title: 'Delete step?', danger: true, ok: 'Delete' })) return; steps.splice(si, 1); }
    else { const fi = +t.closest('[data-fi]').dataset.fi, a = steps[si].fields; if (act === 'f-up' && fi > 0) swap(a, fi, fi - 1); else if (act === 'f-down' && fi < a.length - 1) swap(a, fi, fi + 1); else if (act === 'f-del') a.splice(fi, 1); }
    changed(true);
  });

  /* ---------- save / discard ---------- */
  async function save() {
    if (!isDirty()) return;
    const cfg = EF.normalize(draft.config, draft), title = draft.title.trim();
    if (!title) return ENT.toast('Please add a heading for the form', 'err');
    if (cfg.steps.flatMap(s => s.fields).some(f => !f.label.trim())) return ENT.toast('Every question needs some text', 'err');
    $('save').disabled = true;
    try {
      if (draft.slug !== form.slug) {
        const r = await ENT.rpc('enterprise_slug_available', { p_slug: draft.slug, p_form_id: form.id });
        if (!r.ok) { slugState = { kind: r.reason || 'taken' }; drawLink(); sync(); return ENT.toast(r.reason === 'reserved' ? 'That link name is reserved' : r.reason === 'format' ? 'Please fix the link name' : 'That link name is already taken', 'err'); }
      }
      const body = Object.assign({ slug: draft.slug, title, intro: draft.intro.trim(), success_message: draft.success.trim() || 'Thank you! We will be in touch soon.', is_active: draft.active, config: cfg, updated_at: new Date().toISOString() }, EF.legacyFromConfig(cfg));
      const rows = await ENT.sb('enterprise_inquiry_forms?id=eq.' + form.id, { method: 'PATCH', prefer: 'return=representation', body });
      form = rows[0]; draft = fromForm(form); snap = JSON.stringify(draft); slugState = { kind: 'current' };
      draw(); drawPreview(); sync(); ENT.toast('Form published', 'ok');
    } catch (e) { sync(); ENT.toast(/duplicate key|unique/i.test(e.message) ? 'That link name was just taken. Please try another.' : 'Could not save: ' + e.message, 'err'); }
  }
  $('save').onclick = save;
  $('discard').onclick = async () => { if (!await ENT.confirm('Your changes will be lost.', { title: 'Discard changes?', danger: true, ok: 'Discard' })) return; draft = fromForm(form); slugState = { kind: 'current' }; draw(); drawPreview(); sync(); };
  window.addEventListener('beforeunload', e => { if (form && isDirty()) { e.preventDefault(); e.returnValue = ''; } });
  load();
})().catch(error => {
  console.error('[Enquiry Form Studio] Startup failed:', error);
  const main = document.getElementById('main');
  if (main) {
    main.innerHTML = '<div class="e-card e-empty" role="alert" style="grid-column:1/-1;padding:28px;text-align:center"><i class="ti ti-alert-triangle" style="font-size:24px;color:var(--warn)"></i><h2 class="text-sm font-bold text-white mt-3">Enquiry Form Studio could not start</h2><p class="e-sub mt-2" id="ef-boot-error" style="line-height:1.6"></p><button type="button" class="e-btn primary mt-4" id="ef-boot-retry">Try again</button></div>';
    const detail = error && error.message ? error.message : 'Please refresh the page and try again.';
    main.querySelector('#ef-boot-error').textContent = detail;
    main.querySelector('#ef-boot-retry').onclick = () => location.reload();
  }
});
