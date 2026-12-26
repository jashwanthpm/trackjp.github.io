/* QR stickers for equipment: print, scan, and put a new one on an item. window.STK (needs gear.js) */
(function () {
  const esc = ENT.esc, $ = id => document.getElementById(id), HI = {"w": 282, "h": 210, "d": "M32.5 208.3 C26.3 205.1 19.1 198.0 16.6 192.7 C13.1 185.3 13.1 184.9 11.5 63.5 C11.2 41.5 10.7 22.3 10.4 20.9 C9.8 17.8 6.6 14.6 2.7 13.1 C0.6 12.3 -0.1 11.4 0.2 9.7 C0.5 7.8 1.3 7.4 7.0 6.9 C22.4 5.4 27.7 5.8 33.3 9.0 C40.6 13.1 52.5 25.3 54.3 30.4 C55.1 32.7 56.3 36.3 57.0 38.5 C57.9 40.9 58.5 48.0 58.6 56.3 C59.0 74.2 59.6 75.9 64.8 73.1 C87.9 60.5 110.5 61.2 124.3 74.7 C136.6 86.8 136.7 87.2 137.6 156.0 C137.9 181.6 138.4 202.8 138.6 203.1 C138.8 203.4 138.4 204.5 137.7 205.4 C136.7 206.7 134.4 207.1 124.5 207.2 L112.5 207.4L106.5 203.6 C96.1 197.0 90.7 185.1 91.2 170.0 C91.6 159.7 89.7 92.4 89.0 91.5 C88.6 91.0 88.0 88.1 87.8 85.2 C87.1 77.8 83.9 74.6 77.2 74.6 C64.5 74.6 58.4 82.1 59.4 96.5 C59.7 100.9 60.2 127.7 60.6 156.0 L61.2 207.6L58.6 208.8 C54.5 210.6 36.2 210.3 32.5 208.3 Z M186.5 203.8 C177.4 200.5 173.0 196.2 168.3 186.0 C166.5 182.1 166.4 179.1 165.2 114.8 L164.5 76.1L161.6 73.1 C160.1 71.5 157.7 69.9 156.3 69.5 C152.5 68.6 153.3 62.8 157.5 61.9 C163.9 60.5 172.7 61.0 178.6 63.1 C181.8 64.2 185.6 65.4 186.8 65.7 C191.1 66.7 204.4 80.9 208.0 88.2 C211.2 94.8 211.2 95.3 212.1 113.7 C213.1 136.6 213.4 202.5 212.5 203.9 C211.7 205.3 190.5 205.2 186.5 203.8 Z M252.8 203.1 C243.9 202.0 235.1 191.2 234.9 181.2 C234.4 160.2 260.5 149.3 275.2 164.2 C284.8 174.1 284.1 188.1 273.4 198.1 C270.0 201.3 261.4 204.6 258.2 203.8 C257.8 203.8 255.4 203.4 252.8 203.1 Z M176.2 42.6 C162.4 36.3 159.6 15.5 171.2 4.3 C174.4 1.2 175.0 1.1 185.0 0.4 C197.0 -0.4 199.5 0.4 204.7 6.4 C213.9 16.8 211.7 31.4 199.5 40.5 C194.7 44.1 182.2 45.2 176.2 42.6 Z"};
  const LINK = 'https://sakkhi.co.in/gear/?t=';
  const LOOKS = { maroon: 'Maroon', black: 'Black', plain: 'White' }, SIZES = { s: ['Small', '2 × 3 cm'], w: ['Wide', '4.2 × 2 cm'], l: ['Large', '6.3 × 3 cm'] };
  const libs = {}, lib = (name, v, has) => has() ? Promise.resolve() : libs[name] = libs[name] || new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'assets/' + name + '?v=' + v; s.onload = ok; s.onerror = () => { delete libs[name]; no(new Error('This part could not be loaded. Check your internet connection and try again.')); }; document.head.appendChild(s); });

  /* ---------- the sticker ---------- */
  const qr = code => { const q = window.qrcode(0, 'M'); q.addData(LINK + code); q.make(); return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); };
  const hi = '<svg class="hi" viewBox="0 0 ' + HI.w + ' ' + HI.h + '" role="img" aria-label="hi"><path d="' + HI.d + '" fill="currentColor" fill-rule="evenodd"/></svg>';
  const tag = (code, name, look, size) => '<div class="st st-' + look + ' st-' + size + '"><div class="q">' + qr(code) + '</div><div class="t"><div class="n">' + hi + '<b>' + esc(code) + '</b></div><span>' + esc(name) + '</span></div></div>';

  // o: { ws, co, look: saved settings, one: [item], items: shown list, unused: codes, done }
  async function print(o) {
    try { await lib('qrcode.js', 1, () => window.qrcode); } catch (e) { return ENT.toast(e.message, 'err'); }
    let look = o.look.style || 'maroon', size = 's', from = o.one ? 'one' : 'new', made = null, contact = o.look.contact !== false; const n = o.items.length, u = o.unused.length;
    const name = () => GEAR.val('k-name') || o.co.name, pick = (k, list, cur) => '<div class="gd-pk">' + list.map(x => '<button type="button" data-' + k + '="' + x[0] + '" class="' + (x[0] === cur ? 'on' : '') + '" aria-pressed="' + (x[0] === cur) + '">' + x[1] + '</button>').join('') + '</div>';
    GEAR.show(o.one ? 'QR sticker for ' + o.one[0].name : 'QR stickers', o.one ? '' : 'Print them, stick them on, then scan each one to say what it is on.',
      '<div class="st-pv" id="k-pv"></div>' + (o.one ? '' : '<div><span class="l">Which stickers</span>' + pick('from', [['new', 'New stickers']].concat(u ? [['old', 'My ' + u + ' unused again']] : [], n ? [['items', 'For the ' + n + ' in my list']] : []), from) + '</div><div id="k-cw">' + GEAR.fld('k-count', 'How many', 'type="number" min="1" max="200" inputmode="numeric"', 20, '<div class="gd-pk">' + [10, 20, 50, 100].map(x => '<button type="button" data-fill="k-count" data-v="' + x + '">' + x + '</button>').join('') + '</div>') + '</div>') +
      GEAR.fld('k-name', 'Name below the number', 'maxlength="40" placeholder="' + esc(o.co.name) + '"', o.look.label || o.co.name) +
      '<div class="two"><div><span class="l">Colour</span>' + pick('look', Object.entries(LOOKS), look) + '</div><div><span class="l">Size</span>' + pick('size', Object.entries(SIZES).map(x => [x[0], x[1][0]]), size) + '<p class="hint" id="k-sz"></p></div></div>' +
      '<label class="st-ok"><input type="checkbox" id="k-con"' + (contact ? ' checked' : '') + '><span><b>Let people who find it contact you</b><small>Anyone who scans it sees that ' + esc(o.co.name) + ' owns it. ' + (o.co.phone || o.co.instagram ? 'With this on, they also see your phone number and Instagram.' : 'Add a phone number in Company Settings so they can also call you.') + '</small></span></label>',
      '<span class="flex-1"></span><button type="button" class="e-btn" data-x>Close</button><button class="e-btn primary" id="g-ok"><i class="ti ti-printer"></i> Print</button>',
      { click: (b, d) => {
        if (d.fill) { $(d.fill).value = d.v; return; } for (const k of ['from', 'look', 'size']) if (d[k]) { if (k === 'from') { from = d.from; made = null; $('k-cw').style.display = from === 'new' ? '' : 'none'; } else if (k === 'look') look = d.look; else size = d.size; b.parentNode.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); paint(); }
      }, submit: async () => {
        const b = $('g-ok'), count = Math.round(+GEAR.val('k-count')); if (from === 'new' && !made && !(count >= 1 && count <= 200)) return GEAR.bad('Choose 1 to 200 stickers', 'k-count');
        b.disabled = true;
        try {
          const label = GEAR.val('k-name'), con = $('k-con').checked, want = { label: label && label !== o.co.name ? label : null, style: look, contact: con };
          if (want.label !== (o.look.label || null) || look !== (o.look.style || 'maroon') || con !== contact) { await ENT.sb('enterprise_sticker_settings?on_conflict=workspace_id', { method: 'POST', prefer: 'resolution=merge-duplicates', body: Object.assign({ workspace_id: o.ws }, want) }); Object.assign(o.look, want); contact = con; }
          // The same new stickers are used if Print is pressed again.
          if (from === 'new' && !made) made = await ENT.rpc('enterprise_make_stickers', { p_workspace: o.ws, p_count: count });
          const codes = o.one ? [o.one[0].tag] : from === 'new' ? made : from === 'old' ? o.unused : o.items.map(i => i.tag);
          let p = $('st-print'); if (!p) { p = document.createElement('div'); p.id = 'st-print'; document.body.appendChild(p); } p.innerHTML = codes.map(c => tag(c, name(), look, size)).join('');
          if (from === 'new') { $('k-cw').innerHTML = '<div class="st-next"><b>' + made.length + ' new stickers are ready</b><p>Stick them on your equipment. Then press Scan on the Equipment page and scan each one to choose what it is on.</p></div>'; b.innerHTML = '<i class="ti ti-printer"></i> Print again'; o.done(); }
          window.print();
        } catch (e) { ENT.toast(e.message, 'err'); }
        b.disabled = false;
      } });
    const paint = () => { const list = o.one ? [o.one[0].tag] : from === 'items' ? o.items.slice(0, 2).map(i => i.tag) : from === 'old' ? o.unused.slice(0, 2) : (made || ['K7M2Q4', 'H9T3XA']).slice(0, 2); $('k-pv').innerHTML = list.map(c => tag(c, name(), look, size)).join(''); $('k-sz').textContent = SIZES[size][1]; };
    $('k-name').oninput = paint; paint();
  }

  /* ---------- a printed sticker that is not on anything yet ---------- */
  function fresh(o) {
    let q = ''; const rows = () => o.items.filter(i => !q || [i.name, i.serial].join(' ').toLowerCase().includes(q)).map(i => '<button type="button" class="gd-ck" data-id="' + i.id + '"><i class="ti ti-' + GEAR.kind(i.kind)[2] + '"></i><span><b>' + esc(i.name) + '</b><small>' + esc([GEAR.kind(i.kind)[1], i.serial ? 'SN ' + i.serial : ''].filter(Boolean).join(' · ')) + '</small></span></button>').join('') || '<p class="hint" style="padding:10px">Nothing matches.</p>';
    GEAR.show('What is this sticker on?', 'Sticker ' + o.code + ' is new and ready to use.', '<button type="button" class="e-btn primary" data-add style="min-height:46px"><i class="ti ti-plus"></i> Add new equipment with this sticker</button>' + (o.items.length ? '<div><span class="l">Or choose something already in your list</span>' + (o.items.length > 6 ? '<input id="k-q" class="e-input" placeholder="Search equipment" aria-label="Search equipment" style="margin-bottom:8px">' : '') + '<div class="gd-list" id="k-list">' + rows() + '</div></div>' : ''), '<span class="flex-1"></span><button type="button" class="e-btn" data-x>Cancel</button>',
      { click: async (b, d) => { if ('add' in d) { GEAR.close(); return o.add(); } if (d.id) { const i = o.items.find(x => x.id === d.id); b.disabled = true; try { await ENT.sb('enterprise_equipment?id=eq.' + i.id, { method: 'PATCH', body: { tag: o.code } }); GEAR.close(); await o.done(); ENT.toast('Sticker ' + o.code + ' is now on ' + i.name, 'ok'); } catch (e) { b.disabled = false; ENT.toast('Could not save: ' + e.message, 'err'); } } } });
    if ($('k-q')) $('k-q').oninput = e => { q = e.target.value.trim().toLowerCase(); $('k-list').innerHTML = rows(); };
  }

  /* ---------- the scanner ---------- */
  // The code inside a sticker link, or a code typed by hand.
  const read = t => { t = String(t || '').trim(); const m = t.match(/[?&]t(?:ag)?=([A-Za-z0-9]{6})(?![A-Za-z0-9])/) || t.match(/^([A-Za-z0-9]{6})$/); return m ? m[1].toUpperCase() : null; };
  let ov, box, cam, timer, cb, nat, busy = false, cv, seen = '', seenAt = 0;
  function stop() { clearInterval(timer); if (cam) cam.getTracks().forEach(t => t.stop()); cam = null; }
  function shut() { stop(); cb = null; ov.classList.remove('open'); box.classList.remove('open'); }
  const say = (m, c) => { const s = $('sc-s'); s.textContent = m; s.className = 'sc-s ' + (c || ''); };
  // onCode gives true (done), { ok: text } (done, keep scanning) or a text that says what is wrong.
  function got(raw) {
    const code = read(raw); if (!cb) return; if (raw === seen && Date.now() - seenAt < 2500) return; seen = raw; seenAt = Date.now();
    if (!code) return say('That is not an equipment sticker.', 'bad'); if (navigator.vibrate) navigator.vibrate(50);
    const f = cb, r = f(code); if (r === true) return shut(); if (r && r.ok) return say(r.ok, 'ok'); say(r, 'bad');
  }
  async function decode(src, w, h) {
    if (nat) { try { const f = await nat.detect(src); if (f.length) return f[0].rawValue; } catch (e) { /* the other reader tries too */ } }
    if (!window.jsQR) return null; const k = Math.min(1, 900 / w); cv = cv || document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k); const c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(src, 0, 0, cv.width, cv.height); const r = window.jsQR(c.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height); return r && r.data;
  }
  const reader = async () => { const js = lib('jsqr.js', 1, () => window.jsQR); if ('BarcodeDetector' in window && !nat) { try { if ((await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) nat = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { /* use jsQR */ } } if (nat) return js.catch(() => {}); return js; };
  function scan(o) {
    if (!box) {
      ov = document.createElement('div'); ov.className = 'e-overlay'; ov.style.zIndex = 64; box = document.createElement('div'); box.className = 'e-modal sc'; box.style.zIndex = 65; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Scan a sticker'); document.body.append(ov, box);
      box.innerHTML = '<div class="sc-h"><b id="sc-t"></b><button type="button" class="gd-i" id="sc-x" aria-label="Close"><i class="ti ti-x"></i></button></div><div class="sc-v"><video id="sc-v" playsinline muted></video><span></span></div><p class="sc-s" id="sc-s" role="status"></p><form class="gd-row" id="sc-f"><input id="sc-c" class="e-input" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Or type the number" aria-label="Sticker number"><button class="e-btn">OK</button></form><label class="sc-p">Use a photo of the sticker<input type="file" id="sc-p" accept="image/*"></label>';
      ov.onclick = $('sc-x').onclick = shut; document.addEventListener('keydown', e => { if (e.key === 'Escape' && cb) shut(); });
      $('sc-f').onsubmit = e => { e.preventDefault(); seen = ''; got($('sc-c').value); if (!cb || $('sc-s').classList.contains('ok')) $('sc-c').value = ''; };
      $('sc-p').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; say('Reading the photo...'); try { await reader(); const i = new Image(), u = URL.createObjectURL(f); await new Promise((a, b) => { i.onload = a; i.onerror = b; i.src = u; }); const t = await decode(i, i.naturalWidth, i.naturalHeight); URL.revokeObjectURL(u); seen = ''; t ? got(t) : say('No QR code was found. Take the photo closer, in good light.', 'bad'); } catch (x) { say('This photo could not be read.', 'bad'); } };
    }
    cb = o.onCode; seen = ''; $('sc-t').textContent = o.hint || 'Scan a sticker'; $('sc-c').value = ''; ov.classList.add('open'); box.classList.add('open'); start(); return true;
  }
  async function start() {
    const v = $('sc-v'), mine = cb; v.parentNode.classList.remove('off'); say('Starting the camera...');
    const no = m => { v.parentNode.classList.add('off'); say(m, 'bad'); };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return no('The camera cannot open here. Type the number or use a photo.');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (cb !== mine) return s.getTracks().forEach(t => t.stop()); stop(); cam = s; v.srcObject = s; await v.play(); await reader(); if (cb !== mine) return; say('Hold the sticker inside the frame.');
      timer = setInterval(async () => { if (busy || !cam || !v.videoWidth) return; busy = true; try { const t = await decode(v, v.videoWidth, v.videoHeight); if (t) got(t); } catch (e) { /* try the next picture */ } busy = false; }, 160);
    } catch (e) { if (cb !== mine) return; stop(); no(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in your browser, or type the number.' : e.name === 'NotFoundError' ? 'No camera was found. Type the number or use a photo.' : 'The camera did not start. Type the number or use a photo.'); }
  }

  const css = document.createElement('style'); css.textContent = `
.st{--u:1mm;box-sizing:border-box;display:flex;overflow:hidden;font-family:'Plus Jakarta Sans',Arial,sans-serif;border-radius:calc(var(--u)*1.2);flex-shrink:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;break-inside:avoid}
.st .q{background:#fff;border-radius:calc(var(--u)*.8);padding:calc(var(--u)*1.2);width:calc(var(--u)*17);height:calc(var(--u)*17);box-sizing:border-box;flex-shrink:0}.st .q svg{width:100%;height:100%;display:block}
.st .t{min-width:0}.st .n{display:flex;align-items:center}.st .hi{display:block;flex-shrink:0}.st b{font-weight:800;letter-spacing:.05em;line-height:1;white-space:nowrap}.st span{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;font-weight:600;line-height:1.2;overflow-wrap:anywhere}
.st-maroon{background:#601c27;color:#fff}.st-black{background:#0b0b0b;color:#dab77e}.st-black span{color:#fff}.st-plain{background:#fff;color:#601c27;outline:.1mm solid #cfc7c2;outline-offset:-.1mm}.st-plain .q{padding:calc(var(--u)*.6)}
.st-s{flex-direction:column;align-items:center;justify-content:center;width:calc(var(--u)*20);height:calc(var(--u)*30);padding:calc(var(--u)*1.5);gap:calc(var(--u)*1.1)}.st-s .t{width:calc(var(--u)*17);text-align:center}.st-s .n{justify-content:space-between}.st-s .hi{height:calc(var(--u)*3.2)}.st-s b{font-size:calc(var(--u)*2.45)}.st-s span{-webkit-line-clamp:2;font-size:calc(var(--u)*1.9);margin-top:calc(var(--u)*.7)}
.st-w,.st-l{align-items:center;width:calc(var(--u)*42);height:calc(var(--u)*20);padding:calc(var(--u)*1.5);gap:calc(var(--u)*2)}.st-w .n,.st-l .n{flex-direction:column;align-items:flex-start;gap:calc(var(--u)*1.3)}.st-w .hi,.st-l .hi{height:calc(var(--u)*4.6)}.st-w b,.st-l b{font-size:calc(var(--u)*3.6)}.st-w span,.st-l span{-webkit-line-clamp:3;font-size:calc(var(--u)*2.1);margin-top:calc(var(--u)*.9)}.st-l{--u:1.5mm}
.st-pv{display:flex;flex-wrap:wrap;gap:14px;justify-content:center;align-items:center;background:#161616;border-radius:14px;padding:18px;min-height:150px}.st-pv .st{--u:1.45mm}.st-pv .st-s{--u:1.7mm}.st-pv .st-l{--u:1.7mm}
.st-ok{display:flex;gap:11px;align-items:flex-start;cursor:pointer}.st-ok input{color-scheme:dark;width:19px;height:19px;accent-color:var(--gold);margin-top:1px;flex-shrink:0}.st-ok b{display:block;font-size:13px;color:#fff}.st-ok small{display:block;font-size:12.5px;color:#8a8a8a;line-height:1.5;margin-top:2px}.st-next{border:1px solid #3c3427;background:#14110b;border-radius:12px;padding:13px 15px}.st-next b{color:var(--gold2);font-size:13.5px}.st-next p{font-size:13px;color:#c9c4bb;line-height:1.5;margin-top:3px}
.sc{padding:16px}.sc-h{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}.sc-h b{font-size:15px;color:#fff}.sc-v{position:relative;aspect-ratio:1;max-height:46vh;width:100%;background:#000;border-radius:14px;overflow:hidden}.sc-v.off{display:none}.sc-v video{width:100%;height:100%;object-fit:cover}.sc-v span{position:absolute;inset:18%;border:3px solid var(--gold);border-radius:18px;box-shadow:0 0 0 999px rgba(0,0,0,.35)}
.sc-s{min-height:38px;padding:9px 0;text-align:center;font-size:13px;color:#a3a3a3}.sc-s.bad{color:var(--bad)}.sc-s.ok{color:var(--ok);font-weight:700}.sc-p{display:block;text-align:center;font-size:12.5px;font-weight:600;color:var(--gold2);padding:13px 0 0;cursor:pointer}.sc-p input{position:absolute;opacity:0;width:1px;height:1px}.sc-p:focus-within{outline:2px solid var(--gold);border-radius:8px}
#st-print{display:none}@media print{@page{size:A4;margin:8mm}html,body{background:#fff!important}body>*{display:none!important}body>#st-print{display:flex!important;flex-wrap:wrap;gap:2mm;align-content:flex-start}}`;
  document.head.appendChild(css);
  window.STK = { print, fresh, scan, read, tag, LOOKS, SIZES };
})();
