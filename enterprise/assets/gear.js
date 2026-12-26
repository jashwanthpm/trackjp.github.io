/* Equipment and hard drives: shared by Data Collection and Equipment. window.GEAR */
(function () {
  const esc = ENT.esc, lc = v => String(v || '').trim().toLowerCase();
  const KINDS = [['camera', 'Camera', 'camera'], ['lens', 'Lens', 'aperture'], ['video', 'Video camera', 'video'], ['light', 'Light', 'bulb'], ['mic', 'Microphone', 'microphone'], ['headphones', 'Headphones', 'headphones'], ['drone', 'Drone', 'drone'], ['support', 'Tripod or gimbal', 'viewfinder'], ['battery', 'Battery', 'battery-charging'], ['cable', 'Cable or charger', 'plug'], ['drive', 'Hard drive', 'database'], ['card', 'Memory card', 'device-sd-card'], ['reader', 'Card reader', 'usb'], ['laptop', 'Laptop', 'device-laptop'], ['monitor', 'Monitor', 'device-desktop'], ['phone', 'Phone', 'device-mobile'], ['bag', 'Bag', 'backpack'], ['other', 'Other', 'box']];
  const kind = k => KINDS.find(x => x[0] === k) || KINDS[KINDS.length - 1];
  const STATUS = { ok: 'Working', repair: 'In repair', lost: 'Lost', retired: 'Not used now' };
  // The kind is guessed from the name, the same way as in the Solo app.
  const RULES = [['drive', /\b(ssd|hdd|hard (drive|disk)|disk|seagate|sandisk extreme|lacie|nas|external drive|t7|t9|my passport)\b/], ['reader', /\bcard reader\b/], ['card', /\b(memory card|sd card|cf ?express|sdxc|cf ?ast)\b/], ['battery', /\b(battery|batteries|np fz100|lp e6\w*|power bank|v mount)\b/], ['cable', /\b(charger|cable|adapter)\b/], ['bag', /\b(backpack|bag|case|pelican)\b/], ['support', /\b(tripod|monopod|gimbal|stabilizer|slider|ronin|rs ?[234]|light stand|cage)\b/], ['mic', /\b(microphone|mic|rode|lapel|recorder|zoom h\d\w*)\b/], ['headphones', /\b(headphones?|earphones?)\b/], ['drone', /\b(drone|mavic|dji (mini|air)|air [23]s?|mini [34])\b/], ['light', /\b(pavotube|nanlite|aputure|amaran|softbox|led|strobe|speedlight|flash|godox|tube light|light)\b/], ['lens', /\b(lens|lenses|tamron|sigma|\d{2,3} ?mm|24 70|28 75|70 200|16 35)\b/], ['video', /\b(fx[369]|fx30|c70|c200|c300|camcorder|video camera|bmpcc|blackmagic)\b/], ['camera', /\b(canon|eos|r[35678]|5d|sony|a7\w*|a9\w*|nikon|z[5-9]|fujifilm|lumix|camera|dslr|gopro|osmo)\b/], ['laptop', /\b(macbook|laptop|thinkpad)\b/], ['monitor', /\b(monitor|display|screen)\b/], ['phone', /\b(iphone|phone|pixel)\b/]];
  const infer = n => { n = lc(n).replace(/[^a-z0-9]+/g, ' ').trim(); const r = n && RULES.find(x => x[1].test(n)); return r ? r[0] : null; };

  // "2 TB", "500gb" and "1.5" (a small bare number means TB) → GB
  function gb(t) { const m = String(t || '').replace(/,/g, '').trim().match(/^(\d+(?:\.\d+)?)\s*(tb|gb|mb|t|g|m)?$/i); if (!m) return null; const n = +m[1], u = (m[2] || (n <= 24 ? 't' : 'g'))[0].toLowerCase(); return Math.round(n * (u === 't' ? 1000 : u === 'm' ? .001 : 1) * 10) / 10; }
  const size = n => n == null || n === '' ? '' : +n >= 1000 ? +(n / 1000).toFixed(2) + ' TB' : +(+n).toFixed(1) + ' GB';
  const late = i => !!(i.holder && i.due_back && i.due_back < ENT.todayStr());
  const where = i => i.holder ? 'With ' + i.holder : i.status === 'lost' ? (i.place ? 'Was at ' + i.place : 'Not known where') : i.place || (i.status === 'ok' ? 'In the studio' : 'Place not written');
  const load = ws => ENT.sb('enterprise_equipment?workspace_id=eq.' + ws + '&select=*&order=created_at.desc&limit=1000').then(r => r || []);

  // What is on a drive: the shoots that name it, and how full it is.
  function usage(d, recs) {
    const n = lc(d.name), on = recs.filter(r => lc(r.place) === n || lc(r.backup) === n), sum = on.reduce((s, r) => s + (gb(r.size) || 0), 0), used = d.used_gb != null ? +d.used_gb : sum, cap = +d.capacity_gb || 0;
    return { shoots: new Set(on.map(r => r.event_id)).size, used, cap, pct: cap ? Math.min(100, Math.round(used / cap * 100)) : 0, counted: d.used_gb == null };
  }
  const whereLine = i => '<span class="gd-w' + (late(i) ? ' late' : i.holder ? ' out' : '') + '"><i class="ti ti-' + (i.holder ? 'user' : 'map-pin') + '"></i><span>' + esc(where(i)) + (i.holder && i.due_back ? '<em>' + (late(i) ? 'was due ' : 'back by ') + ENT.dayShort(i.due_back) + '</em>' : i.holder && i.held_since ? '<em>since ' + ENT.dayShort(i.held_since) + '</em>' : '') + '</span></span>';
  const badge = i => i.status && i.status !== 'ok' ? '<span class="e-badge ' + (i.status === 'lost' ? 'bad' : i.status === 'repair' ? 'warn' : '') + '">' + STATUS[i.status] + '</span>' : '';
  const acts = (i, edit) => edit ? (i.holder ? '<button class="e-btn sm" data-back="' + i.id + '"><i class="ti ti-arrow-back-up"></i> Returned</button>' : i.status === 'ok' ? '<button class="e-btn sm" data-give="' + i.id + '"><i class="ti ti-user-share"></i> Assign</button>' : '') + '<button class="gd-i" data-gear="' + i.id + '" title="Edit" aria-label="Edit ' + esc(i.name) + '"><i class="ti ti-pencil"></i></button>' : '';

  function driveCard(d, recs, edit, on) {
    const u = usage(d, recs), n = u.shoots, full = u.pct >= 90;
    return '<article class="gd-d' + (on ? ' on' : '') + (d.status !== 'ok' ? ' off' : '') + '"><button class="gd-face" data-drive="' + esc(d.name) + '" aria-pressed="' + !!on + '" title="Show the shoots on this drive"><span class="gd-lbl">' + esc(d.name) + '</span><span class="gd-cap">' + (size(d.capacity_gb) || 'Size not set') + '</span><span class="gd-led' + (full ? ' full' : '') + '"></span></button>' +
      '<div class="gd-b"><div class="gd-bar" role="img" aria-label="' + (u.cap ? u.pct + '% full' : 'Size not set') + '"><i class="' + (full ? 'full' : '') + '" style="width:' + u.pct + '%"></i></div>' +
      '<div class="gd-n"><span>' + (u.cap ? size(Math.max(0, u.cap - u.used)) + ' free' : u.used ? size(u.used) + ' used' : 'Space not written') + '</span><span>' + (n ? n + ' shoot' + (n > 1 ? 's' : '') : 'No shoots yet') + '</span></div>' +
      '<div class="gd-f">' + (badge(d) || whereLine(d)) + '<div class="gd-a">' + acts(d, edit) + '</div></div></div></article>';
  }
  function itemCard(i, edit) {
    const k = kind(i.kind);
    return '<article class="gd-c' + (i.status !== 'ok' ? ' off' : '') + '" data-item="' + i.id + '"><div class="gd-t"><span class="gd-ic"><i class="ti ti-' + k[2] + '"></i></span><div class="min-w-0 flex-1"><h3>' + esc(i.name) + '</h3><p>' + esc([k[1], i.kind === 'drive' ? size(i.capacity_gb) : '', i.serial ? 'SN ' + i.serial : ''].filter(Boolean).join(' · ')) + '</p></div>' + badge(i) + (i.tag && edit ? '<button class="gd-i" data-qr="' + i.id + '" title="QR sticker" aria-label="QR sticker for ' + esc(i.name) + '"><i class="ti ti-qrcode"></i></button>' : '') + '</div>' +
      '<div class="gd-f">' + whereLine(i) + '<div class="gd-a">' + acts(i, edit) + '</div></div></article>';
  }

  /* ---------- drawers ---------- */
  let ov, dr, cur = null, back = null;
  function shell() {
    if (dr) return; ov = document.createElement('div'); ov.className = 'e-overlay'; dr = document.createElement('aside'); dr.className = 'e-drawer gd-dr'; dr.id = 'gd'; dr.setAttribute('role', 'dialog'); dr.setAttribute('aria-modal', 'true'); document.body.append(ov, dr);
    ov.onclick = close; document.addEventListener('keydown', e => { if (e.key === 'Escape' && cur && !document.querySelector('.e-modal.open')) close(); });
    dr.addEventListener('click', e => { const b = e.target.closest('button'); if (b && 'x' in b.dataset) return close(); if (b && cur && cur.click) cur.click(b, b.dataset); });
    dr.addEventListener('submit', e => { e.preventDefault(); if (cur && cur.submit) cur.submit(); });
  }
  function close() { cur = null; ov.classList.remove('open'); dr.classList.remove('open'); if (back && back.isConnected) back.focus(); }
  function show(title, sub, body, foot, on, focus) {
    shell(); back = document.activeElement; cur = on; dr.setAttribute('aria-label', title);
    dr.innerHTML = '<form class="gd-form" novalidate><div class="gd-h"><div class="min-w-0"><h2>' + esc(title) + '</h2>' + (sub ? '<p class="e-sub mt-1">' + esc(sub) + '</p>' : '') + '</div><button type="button" class="gd-i" data-x aria-label="Close"><i class="ti ti-x"></i></button></div><div class="gd-fl">' + body + '</div><div class="gd-foot">' + foot + '</div></form>';
    ov.classList.add('open'); dr.classList.add('open'); const f = focus && dr.querySelector(focus); if (f && (!window.matchMedia || matchMedia('(hover:hover)').matches)) f.focus();
  }
  const $ = id => document.getElementById(id), val = id => $(id) ? $(id).value.trim() : '', bad = (m, id) => { ENT.toast(m, 'err'); if ($(id)) $(id).focus(); };
  const fld = (id, label, attrs, v, extra) => '<div><label class="l" for="' + id + '">' + label + '</label><input id="' + id + '" class="e-input" ' + attrs + ' value="' + esc(v == null ? '' : v) + '">' + (extra || '') + '</div>';
  const chips = (f, list) => list.length ? '<div class="gd-pk">' + list.map(x => '<button type="button" data-fill="' + f + '" data-v="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div>' : '';
  const save = async (b, run, done, msg) => { b.disabled = true; try { await run(); close(); await done(); ENT.toast(msg, 'ok'); } catch (e) { b.disabled = false; ENT.toast(/duplicate key|drive_name/.test(e.message) ? 'You already have a drive with this name. Give it another name.' : 'Could not save: ' + e.message, 'err'); } };

  // o: { ws, by, item, drive (add a hard drive), name, places, done }
  function edit(o) {
    const i = o.item || { kind: o.drive ? 'drive' : 'other', name: o.name || '', status: 'ok' }; let k = i.kind, st = i.status, auto = !o.item && !o.drive;
    const only = o.drive, places = [...new Set((o.places || []).filter(Boolean))].slice(0, 5), grid = () => KINDS.map(x => '<button type="button" data-kind="' + x[0] + '" class="' + (x[0] === k ? 'on' : '') + '" aria-pressed="' + (x[0] === k) + '"><i class="ti ti-' + x[2] + '"></i>' + x[1] + '</button>').join('');
    show(o.item ? 'Edit ' + (k === 'drive' ? 'hard drive' : 'equipment') : only ? 'Add hard drive' : 'Add equipment', only && !o.item ? 'Use the name written on it, so everyone picks the right one.' : '',
      fld('g-name', 'Name', 'maxlength="80" autocomplete="off" placeholder="' + (only ? 'e.g. Disk 1 or Seagate red' : 'e.g. Canon R5 or PavoTube 15C') + '"', i.name) +
      (only ? '' : '<div><span class="l">What is it</span><div class="gd-k" id="g-kind">' + grid() + '</div></div>') +
      '<div id="g-drv" class="two' + (k === 'drive' ? '' : ' hidden') + '">' + fld('g-cap', 'Size', 'maxlength="12" placeholder="e.g. 2 TB"', size(i.capacity_gb), chips('g-cap', ['500 GB', '1 TB', '2 TB', '4 TB'])) + fld('g-used', 'Used so far (optional)', 'maxlength="12" placeholder="e.g. 700 GB"', size(i.used_gb), '<p class="hint">Leave empty to count it from your shoots.</p>') + '</div>' +
      '<div class="two">' + fld('g-place', 'Kept at (optional)', 'maxlength="80" placeholder="e.g. Office shelf 2"', i.place, chips('g-place', places)) + fld('g-serial', 'Serial number (optional)', 'maxlength="80" placeholder="e.g. SN-2381029"', i.serial) + '</div>' +
      (o.scan ? '<div><label class="l" for="g-tag">QR sticker number (optional)</label><div class="gd-row"><input id="g-tag" class="e-input" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="e.g. K7M2Q4" value="' + esc(o.tag || i.tag || '') + '"><button type="button" class="e-btn" data-scan><i class="ti ti-scan"></i> Scan</button></div><p class="hint">' + (o.item ? 'Scan another sticker to change it.' : 'If a sticker is already on it, scan it. You can also leave this empty and print one later.') + '</p></div>' : '') +
      '<div><span class="l">Condition</span><div class="gd-pk" id="g-st">' + Object.keys(STATUS).map(s => '<button type="button" data-st="' + s + '" class="' + (s === st ? 'on' : '') + '" aria-pressed="' + (s === st) + '">' + STATUS[s] + '</button>').join('') + '</div></div>' +
      '<div><label class="l" for="g-note">Note (optional)</label><textarea id="g-note" class="e-textarea" maxlength="500" style="min-height:64px" placeholder="Accessories, purchase date, anything else">' + esc(i.note || '') + '</textarea></div>' + (o.item ? '<div id="g-hist"></div>' : ''),
      (o.item ? '<button type="button" class="e-btn danger" data-del>Delete</button>' : '') + '<span class="flex-1"></span><button type="button" class="e-btn" data-x>Cancel</button><button class="e-btn primary" id="g-ok">' + (o.item ? 'Save' : only ? 'Add drive' : 'Add equipment') + '</button>',
      { click: async (b, d) => {
        if (d.fill) { $(d.fill).value = d.v; return; }
        if ('scan' in d) return o.scan(c => { $('g-tag').value = c; return true; }, 'Scan the sticker on ' + (val('g-name') || 'this item'));
        if (d.kind) { k = d.kind; auto = false; paint(); return; }
        if (d.st) { st = d.st; dr.querySelectorAll('[data-st]').forEach(x => { const on = x.dataset.st === st; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); }); return; }
        if ('del' in d) { if (!await ENT.confirm(i.kind === 'drive' ? 'It leaves your list. Shoots that name it keep the name.' : 'It leaves your list, with the record of who had it.', { title: 'Delete ' + i.name + '?', danger: true, ok: 'Delete' })) return; try { await ENT.sb('enterprise_equipment?id=eq.' + i.id, { method: 'DELETE' }); close(); await o.done(); ENT.toast('Deleted', 'ok'); } catch (e) { ENT.toast('Could not delete: ' + e.message, 'err'); } }
      }, submit: () => {
        const name = val('g-name'), drv = k === 'drive', cap = drv ? gb(val('g-cap')) : null, used = drv ? gb(val('g-used')) : null;
        if (!name) return bad('Write a name', 'g-name'); if (drv && val('g-cap') && !cap) return bad('Write the size like 2 TB or 500 GB', 'g-cap'); if (drv && val('g-used') && used == null) return bad('Write the used space like 700 GB', 'g-used'); if (cap && used > cap) return bad('Used space is more than the size of the drive', 'g-used');
        const body = { name, kind: k, serial: val('g-serial') || null, place: val('g-place') || null, status: st, note: val('g-note') || null, capacity_gb: cap, used_gb: used };
        const t = o.scan ? val('g-tag').toUpperCase() : ''; if (t && t !== i.tag) { if (!/^[A-Z0-9]{6}$/.test(t)) return bad('A sticker number has 6 letters and numbers', 'g-tag'); body.tag = t; }
        save($('g-ok'), () => o.item ? ENT.sb('enterprise_equipment?id=eq.' + i.id, { method: 'PATCH', body }) : ENT.sb('enterprise_equipment', { method: 'POST', body: Object.assign({ workspace_id: o.ws, created_by: o.by }, body) }), o.done, o.item ? 'Saved' : 'Added');
      } }, '#g-name');
    function paint() { if ($('g-kind')) $('g-kind').innerHTML = grid(); $('g-drv').classList.toggle('hidden', k !== 'drive'); }
    if (!only) $('g-name').oninput = () => { if (auto) { k = infer(val('g-name')) || 'other'; paint(); } };
    if (o.item) history(i);
  }
  async function history(i) {
    let m = []; try { m = await ENT.sb('enterprise_equipment_moves?equipment_id=eq.' + i.id + '&select=holder,due_back,moved_at&order=moved_at.desc&limit=20') || []; } catch (e) { return; }
    const h = $('g-hist'); if (h && m.length) h.innerHTML = '<span class="l">Who has had it</span><ol class="gd-hist">' + m.map(x => '<li class="' + (x.holder ? 'o' : '') + '"><b>' + esc(x.holder ? 'Given to ' + x.holder : 'Came back') + '</b><span>' + ENT.day(x.moved_at) + '</span></li>').join('') + '</ol>';
  }
  // Everyone who can take equipment: the company's own team first, then its shooters and crew.
  async function people(ws) {
    const [t, c] = await Promise.all(['enterprise_workspace_members?workspace_id=eq.' + ws + '&status=eq.active&select=display_name,email&order=created_at.asc', 'enterprise_crew?workspace_id=eq.' + ws + '&active=eq.true&select=name&order=name.asc'].map(u => ENT.sb(u).then(r => r || []).catch(() => [])));
    const seen = new Set(), add = (n, team) => { n = String(n || '').trim().slice(0, 80); if (!n || seen.has(lc(n))) return null; seen.add(lc(n)); return { name: n, team }; };
    return t.map(m => add(m.display_name || String(m.email || '').split('@')[0], true)).concat(c.map(x => add(x.name, false))).filter(Boolean);
  }
  // o: { items, item or picked, people, done, scan }: one person takes one item, or a whole kit
  function assign(o) {
    const one = o.item, free = (o.items || []).filter(i => !i.holder && i.status === 'ok'), on = new Set(one ? [one.id] : o.picked || []); let q = '';
    const pp = (t, l) => { const x = (o.people || []).filter(p => p.team === t); return x.length ? '<p class="gd-g">' + l + '</p>' + chips('g-who', x.slice(0, 20).map(p => p.name)) : ''; };
    const rows = () => { const f = free.filter(i => !q || [i.name, i.serial, i.tag, kind(i.kind)[1]].join(' ').toLowerCase().includes(q)); return f.map(i => '<label class="gd-ck"><input type="checkbox" data-id="' + i.id + '"' + (on.has(i.id) ? ' checked' : '') + '><i class="ti ti-' + kind(i.kind)[2] + '"></i><span><b>' + esc(i.name) + '</b><small>' + esc([i.serial ? 'SN ' + i.serial : '', i.place].filter(Boolean).join(' · ') || kind(i.kind)[1]) + '</small></span></label>').join('') || '<p class="hint" style="padding:10px">' + (free.length ? 'Nothing matches.' : 'Everything is already with someone or in repair.') + '</p>'; };
    const count = () => { if (!one) { $('g-ok').textContent = on.size ? 'Assign ' + on.size + (on.size > 1 ? ' items' : ' item') : 'Assign'; $('g-n').textContent = on.size ? on.size + ' chosen' : ''; } };
    show(one ? 'Assign ' + one.name : 'Assign equipment', one ? '' : 'Choose who is taking it and what they are taking.', fld('g-who', 'Who is taking it', 'maxlength="80" autocomplete="off" placeholder="Choose below or type a name"', one && one.holder, pp(true, 'Your team') + pp(false, 'Shooters and crew')) + fld('g-due', 'Back by (optional)', 'type="date" min="' + ENT.todayStr() + '"', one && one.due_back) +
      (one ? '' : '<div><div class="gd-lh"><span class="l">What they are taking <em id="g-n"></em></span>' + (o.scan ? '<button type="button" class="e-btn sm" data-scan><i class="ti ti-scan"></i> Scan stickers</button>' : '') + '</div>' + (free.length > 6 ? '<input id="g-q" class="e-input" placeholder="Search equipment" aria-label="Search equipment" style="margin-bottom:8px">' : '') + '<div class="gd-list" id="g-list">' + rows() + '</div></div>'),
      '<span class="flex-1"></span><button type="button" class="e-btn" data-x>Cancel</button><button class="e-btn primary" id="g-ok">Assign</button>',
      { click: (b, d) => { if (d.fill) $(d.fill).value = d.v; if ('scan' in d) o.scan(c => { const i = (o.items || []).find(x => x.tag === c); if (!i) return 'No equipment has the sticker ' + c; if (!free.includes(i)) return i.name + (i.holder ? ' is already with ' + i.holder : ' is ' + STATUS[i.status].toLowerCase()); if (on.has(i.id)) return i.name + ' is already chosen'; on.add(i.id); $('g-list').innerHTML = rows(); count(); return { ok: i.name + ' added. Scan the next one.' }; }, 'Scan each item they are taking'); },
        submit: () => { const who = val('g-who'), ids = [...on]; if (!who) return bad('Choose who is taking it', 'g-who'); if (!ids.length) return ENT.toast('Choose what they are taking', 'err'); save($('g-ok'), () => ENT.sb('enterprise_equipment?id=in.(' + ids.join(',') + ')', { method: 'PATCH', body: { holder: who, due_back: val('g-due') || null } }), o.done, (ids.length > 1 ? ids.length + ' items are' : (one || free.find(i => i.id === ids[0])).name + ' is') + ' with ' + who); } }, '#g-who');
    if (!one) { $('g-list').onchange = e => { const c = e.target.dataset.id; if (e.target.checked) on.add(c); else on.delete(c); count(); }; if ($('g-q')) $('g-q').oninput = e => { q = lc(e.target.value); $('g-list').innerHTML = rows(); }; count(); }
  }
  // What the team sees after scanning a sticker of theirs.
  function view(o) {
    const i = o.item, k = kind(i.kind);
    show(i.name, [k[1], i.serial ? 'SN ' + i.serial : '', 'Sticker ' + i.tag].filter(Boolean).join(' · '), '<div class="gd-now">' + whereLine(i) + badge(i) + '</div>' + (i.note ? '<p class="gd-note">' + esc(i.note) + '</p>' : '') + '<div id="g-hist"></div>',
      o.edit ? '<button type="button" class="e-btn" data-v="change"><i class="ti ti-pencil"></i> Edit</button><span class="flex-1"></span>' + (i.holder ? '<button type="button" class="e-btn primary" data-v="back"><i class="ti ti-arrow-back-up"></i> Returned</button>' : i.status === 'ok' ? '<button type="button" class="e-btn primary" data-v="give"><i class="ti ti-user-share"></i> Assign</button>' : '') : '<span class="flex-1"></span><button type="button" class="e-btn" data-x>Close</button>',
      { click: (b, d) => { if (d.v) { close(); o[d.v](i); } } }); history(i);
  }
  async function got(i, done) { try { await ENT.sb('enterprise_equipment?id=eq.' + i.id, { method: 'PATCH', body: { holder: null, due_back: null } }); await done(); ENT.toast(i.name + ' is back', 'ok'); } catch (e) { ENT.toast('Could not save: ' + e.message, 'err'); } }

  /* ---------- shown until there is something real ---------- */
  const soon = n => ENT.addDays(ENT.todayStr(), n);
  const DEMO = {
    drives: [{ id: 'x1', name: 'Disk 1', capacity_gb: 4000, used_gb: 2600, place: 'Office shelf', status: 'ok' }, { id: 'x2', name: 'Travel SSD', capacity_gb: 1000, used_gb: 940, holder: 'Arjun', due_back: soon(3), status: 'ok' }, { id: 'x3', name: 'Backup disk', capacity_gb: 8000, used_gb: 1900, place: 'Home locker', status: 'ok' }],
    recs: [['Disk 1', 'e1'], ['Disk 1', 'e2'], ['Travel SSD', 'e1'], ['Backup disk', 'e1']].map(x => ({ place: x[0], event_id: x[1] })),
    items: [{ id: 'y1', kind: 'camera', name: 'Canon R5', serial: '2381029', tag: 'DEMO', holder: 'Arjun', due_back: soon(2), status: 'ok' }, { id: 'y2', kind: 'lens', name: 'Sigma 85mm f/1.4', serial: '55120', tag: 'DEMO', place: 'Office shelf', status: 'ok' }, { id: 'y3', kind: 'drone', name: 'DJI Air 3', tag: 'DEMO', status: 'repair' }, { id: 'y4', kind: 'light', name: 'PavoTube 15C', tag: 'DEMO', place: 'Light bag', status: 'ok' }, { id: 'y5', kind: 'drive', name: 'Disk 1', capacity_gb: 4000, tag: 'DEMO', place: 'Office shelf', status: 'ok' }, { id: 'y6', kind: 'mic', name: 'DJI Mic 2', tag: 'DEMO', holder: 'Meera', due_back: soon(1), status: 'ok' }]
  };
  // An example cannot be clicked; the message over it says how to start.
  const demo = (html, icon, title, text, btn) => '<div class="gd-demo"><div class="gd-hello"><span class="gd-ic"><i class="ti ti-' + icon + '"></i></span><div class="min-w-0 flex-1"><b>' + title + '</b><p>' + text + '</p></div>' + (btn || '') + '</div><div class="gd-x"><span class="gd-tag">Example</span><div inert aria-hidden="true">' + html + '</div></div></div>';

  const css = document.createElement('style'); css.textContent = `
.gd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:14px}
.gd-d,.gd-c{border:1px solid var(--line);border-radius:18px;background:var(--card);overflow:hidden;display:flex;flex-direction:column}.gd-d.on{border-color:var(--gold)}.gd-d.off .gd-face,.gd-c.off .gd-t>.gd-ic{opacity:.45}
.gd-face{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;gap:10px;margin:12px 12px 0;padding:13px 14px;border-radius:12px;background:linear-gradient(180deg,#1b1b1b,#121212);border:1px solid #272727;box-shadow:inset 0 1px 0 rgba(255,255,255,.05)}.gd-face:hover{border-color:#3a3a3a}.gd-face:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
.gd-lbl{background:var(--gold2);color:#141008;font-size:13.5px;font-weight:800;border-radius:5px;padding:4px 9px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.gd-cap{flex:1;text-align:right;font-size:12.5px;font-weight:600;color:#a3a3a3;white-space:nowrap}.gd-led{width:7px;height:7px;border-radius:50%;background:var(--ok);flex-shrink:0}.gd-led.full{background:var(--warn)}.gd-d.off .gd-led{background:#525252}
.gd-b{padding:12px 14px 12px}.gd-bar{height:6px;border-radius:6px;background:#1c1c1c;overflow:hidden}.gd-bar i{display:block;height:100%;border-radius:6px;background:var(--gold)}.gd-bar i.full{background:var(--warn)}.gd-n{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:#a3a3a3;margin:8px 0 12px}.gd-n span:first-child{color:#fff;font-weight:700}
.gd-f{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:36px;margin-top:auto}.gd-w{display:flex;gap:7px;min-width:0;font-size:12.5px;color:#a3a3a3;line-height:1.35}.gd-w>span{min-width:0;overflow-wrap:break-word}.gd-w i{font-size:15px;margin-top:1px;flex-shrink:0}.gd-w em{display:block;font-style:normal;font-size:12px;color:#8a8a8a}.gd-w.out{color:#fff;font-weight:600}.gd-w.out em{font-weight:500}.gd-w.out i{color:var(--gold)}.gd-w.late,.gd-w.late em{color:var(--bad);font-weight:600}
.gd-a{display:flex;gap:6px;align-items:center;flex-shrink:0}.gd-a .e-btn{height:36px;font-size:12px}.gd-i{width:36px;height:36px;border-radius:10px;border:1px solid var(--line2);background:none;color:#a3a3a3;font-size:15px;cursor:pointer;flex-shrink:0}.gd-i:hover{color:#fff;border-color:#454545}.gd-i:focus-visible{outline:2px solid var(--gold)}
.gd-c{padding:14px;gap:14px}.gd-t{display:flex;align-items:flex-start;gap:12px}.gd-ic{width:44px;height:44px;border-radius:12px;background:#121212;border:1px solid var(--line2);color:var(--gold);display:flex;align-items:center;justify-content:center;font-size:21px;flex-shrink:0}.gd-c h3{font-size:14.5px;font-weight:800;color:#fff;margin:2px 0 0;overflow-wrap:anywhere}.gd-c p{font-size:12.5px;color:#8a8a8a;margin:1px 0 0;overflow-wrap:anywhere}
.gd-hello{display:flex;align-items:center;gap:14px;border:1px solid var(--line2);border-radius:18px;background:var(--card2);padding:16px;margin-bottom:14px}.gd-hello b{color:#fff;font-size:14.5px;font-weight:800}.gd-hello p{font-size:13px;color:#a3a3a3;margin:2px 0 0;line-height:1.5}
.gd-x{position:relative;border:1px dashed #2c2c2c;border-radius:22px;padding:34px 12px 12px}.gd-x>div{opacity:.85;pointer-events:none;user-select:none}.gd-tag{position:absolute;left:16px;top:10px;font-size:12px;font-weight:700;color:#8a8a8a}
.gd-form{display:flex;flex-direction:column;max-height:calc(100vh - 42px);max-height:calc(100dvh - 42px)}.gd-h{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:20px;border-bottom:1px solid var(--line)}.gd-h h2{font-size:16px;font-weight:800;color:#fff;overflow-wrap:anywhere}.gd-fl{padding:18px 20px;display:grid;grid-auto-rows:max-content;gap:16px;overflow-y:auto;flex:1;min-height:0}.gd-fl .l{display:block;font-size:12.5px;font-weight:600;color:#a3a3a3;margin-bottom:6px}.gd-fl .two{display:grid;grid-template-columns:1fr 1fr;gap:14px}.gd-fl .two.hidden{display:none}.gd-fl .hint{font-size:12px;color:#8a8a8a;margin:6px 0 0;line-height:1.5}.gd-foot{display:flex;align-items:center;gap:8px;padding:16px 20px;border-top:1px solid var(--line)}
.gd-pk{display:flex;flex-wrap:wrap;gap:7px}.e-input+.gd-pk{margin-top:8px}.gd-pk button,.gd-k button{border:1px solid var(--line2);background:none;color:#a3a3a3;border-radius:10px;font:600 12.5px 'Plus Jakarta Sans',system-ui,sans-serif;padding:8px 12px;cursor:pointer}.gd-pk button:hover,.gd-k button:hover{color:#fff}.gd-pk button.on,.gd-k button.on{border-color:var(--gold);color:var(--gold2);background:#14110b}.gd-pk button:focus-visible,.gd-k button:focus-visible{outline:2px solid var(--gold)}
.gd-k{display:grid;grid-template-columns:repeat(6,1fr);gap:7px}.gd-k button{display:flex;flex-direction:column;align-items:center;gap:5px;padding:9px 3px;font-size:12px;line-height:1.2;text-align:center}.gd-k i{font-size:19px}
.gd-hist{list-style:none;margin:0;padding:0}.gd-hist li{position:relative;display:flex;justify-content:space-between;gap:12px;padding:7px 0 7px 20px;font-size:13px;color:#8a8a8a}.gd-hist li:before{content:"";position:absolute;left:3px;top:13px;width:8px;height:8px;border-radius:50%;background:#404040}.gd-hist li.o:before{background:var(--gold)}.gd-hist b{color:#e5e5e5;font-weight:600;overflow-wrap:anywhere}.gd-hist span{white-space:nowrap}
.gd-row{display:flex;gap:8px}.gd-row .e-input{flex:1;min-width:0}.gd-g{font-size:12px;color:#8a8a8a;margin:10px 0 6px}.gd-g+.gd-pk{margin-top:0}.gd-lh{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}.gd-lh .l{margin:0}.gd-lh em{font-style:normal;color:var(--gold2)}
.gd-list{border:1px solid var(--line2);border-radius:12px;max-height:290px;overflow-y:auto}.gd-ck{display:flex;align-items:center;gap:11px;padding:10px 12px;border-top:1px solid var(--line);cursor:pointer;min-height:44px;width:100%;background:none;border-left:0;border-right:0;border-bottom:0;text-align:left;font:inherit}.gd-ck:first-child{border-top:0}.gd-ck:hover{background:#101010}.gd-ck input{color-scheme:dark;width:18px;height:18px;accent-color:var(--gold);flex-shrink:0}.gd-ck>i{font-size:18px;color:var(--gold)}.gd-ck span{min-width:0}.gd-ck b{display:block;font-size:13px;color:#fff;font-weight:700;overflow-wrap:anywhere}.gd-ck small{font-size:12px;color:#8a8a8a}
.gd-now{display:flex;align-items:center;justify-content:space-between;gap:12px}.gd-now .gd-w{font-size:15px}.gd-now .gd-w i{font-size:18px}.gd-note{font-size:13px;color:#a3a3a3;white-space:pre-line}
@media(max-width:640px){.gd-x .gd-d:nth-child(n+3),.gd-x .gd-c:nth-child(n+5){display:none}.gd-grid{grid-template-columns:minmax(0,1fr);gap:12px}.gd-k{grid-template-columns:repeat(3,1fr)}.gd-fl .two{grid-template-columns:1fr}.gd-hello{flex-wrap:wrap}.gd-hello .e-btn{width:100%;min-height:44px}.gd-a .e-btn,.gd-i{height:40px}.gd-i{width:40px}}`;
  document.head.appendChild(css);
  window.GEAR = { KINDS, STATUS, kind, infer, gb, size, late, where, load, people, usage, driveCard, itemCard, edit, assign, view, got, DEMO, demo, close, show, fld, val, bad };
})();
