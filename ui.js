// Wicklight — The Long Night · DOM UI (window.ST implementation, JS -> C++ bridge calls, ?mock mode)
// Rules: never touch the DOM per frame unless a value changed; every export call is guarded so a missing
// export never breaks the UI; all icons are rendered once into a dataURL cache.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  // offline copy of the game (web/sw.js): lets the page open, and solo play run, while the server is down
  if ('serviceWorker' in navigator && !params.has('nosw')) navigator.serviceWorker.register('sw.js').catch(() => {});
  const MOCK = params.has('mock');
  const TEST = params.has('test');
  const canvas = $('canvas');

  // ------------------------------------------------------------------ settings (localStorage)
  const store = {
    get(k, d) { try { const v = localStorage.getItem('strata.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('strata.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const S = {
    name: store.get('name', ''), view: store.get('view', 10), fov: store.get('fov', 75), sens: store.get('sens', 1),
    scale: store.get('scale', 1), aa: store.get('aa', true),
    waves: store.get('waves', true), waveq: store.get('waveq', 2),
    vmaster: store.get('vmaster', 80), vmusic: store.get('vmusic', 50), vsfx: store.get('vsfx', 80),   // v3-life: music default 50%
  };

  window.Module = window.Module || {};
  Object.assign(window.Module, {
    canvas, stAntialias: S.aa, stPreserve: TEST,
    print: (t) => console.log(t), printErr: (t) => console.warn(t),
  });

  // ------------------------------------------------------------------ bridge
  let Mock = null;
  const warned = {};
  function has(n) {
    if (MOCK) return !!(Mock && Mock.exports[n]);
    return typeof Module['_' + n] === 'function';
  }
  function cc(n, ret, types, args, def) {
    try {
      if (MOCK) { const f = Mock && Mock.exports[n]; return f ? f.apply(null, args || []) : def; }
      if (!has(n)) return def;
      return Module.ccall(n, ret, types, args || []);
    } catch (e) {
      if (!warned[n]) { warned[n] = 1; console.warn('[ui] export ' + n + ' failed', e); }
      return def;
    }
  }
  const num = (n, ...a) => cc(n, 'number', a.map(() => 'number'), a, 0);
  const str = (n, ...a) => cc(n, 'string', a.map(() => 'number'), a, '') || '';
  const voidc = (n, ...a) => cc(n, null, a.map((x) => typeof x === 'string' ? 'string' : 'number'), a, undefined);

  function sfx(name, vol) {
    try { if (window.STAudio && STAudio.play) STAudio.play(name, NaN, NaN, NaN, vol == null ? 0.6 : vol, 1); } catch (e) { /* audio optional */ }
  }
  let audioInit = false;
  function firstGesture() {
    if (audioInit) return;
    audioInit = true;
    try { if (window.STAudio && STAudio.init) STAudio.init(); } catch (e) { /* */ }
    applyVolume();
    try { if (!started && window.STAudio && STAudio.music) STAudio.music('menu'); } catch (e) { /* */ }
  }
  window.addEventListener('pointerdown', firstGesture, true);
  window.addEventListener('keydown', firstGesture, true);

  // ------------------------------------------------------------------ item data
  const ITEM_BASE = 256, INV = 36, HB = 9;
  const KIND = ['', 'Block', 'Material', 'Pickaxe', 'Sword', 'Lantern', 'Glider', 'Grapple', 'Offering', 'Consumable'];
  const infoCache = new Map();
  function isBlockId(id) { return id > 0 && id < ITEM_BASE; }
  function info(id) {
    let i = infoCache.get(id);
    if (i) return i;
    let name = has('st_item_name') ? str('st_item_name', id) : '';
    if (!name && isBlockId(id)) name = str('st_block_name', id);
    if (!name) name = id >= ITEM_BASE ? 'Item #' + id : 'Block #' + id;
    const kind = has('st_item_kind') ? num('st_item_kind', id) : (isBlockId(id) ? 1 : 2);
    i = {
      id, name, kind, kindName: KIND[kind] || '', desc: has('st_item_desc') ? str('st_item_desc', id) : '',
      max: has('st_item_max_stack') ? num('st_item_max_stack', id) : 64,
      block: has('st_item_is_block') ? !!num('st_item_is_block', id) : isBlockId(id),
    };
    infoCache.set(id, i);
    return i;
  }

  // ------------------------------------------------------------------ icons (rendered once, cached as dataURL)
  const iconCache = new Map();
  function heap() { return Module.HEAPU8; }
  function rgbaCanvas(ptr, shade) {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const g = c.getContext('2d'); const img = g.createImageData(16, 16); const H = heap();
    let alpha = 0;
    for (let i = 0; i < 1024; i += 4) {
      img.data[i] = H[ptr + i] * shade; img.data[i + 1] = H[ptr + i + 1] * shade; img.data[i + 2] = H[ptr + i + 2] * shade;
      img.data[i + 3] = H[ptr + i + 3]; alpha |= H[ptr + i + 3];
    }
    g.putImageData(img, 0, 0);
    return alpha ? c : null;
  }
  function fallbackIcon(g, id) {
    const h = (id * 2654435761) >>> 0;
    const hue = h % 360;
    g.fillStyle = 'hsl(' + hue + ',45%,42%)'; g.fillRect(8, 8, 32, 32);
    g.fillStyle = 'hsl(' + hue + ',55%,62%)'; g.fillRect(8, 8, 32, 6);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(8, 34, 32, 6);
    g.fillStyle = '#fff'; g.font = 'bold 18px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(info(id).name.charAt(0), 24, 25);
  }
  function makeIcon(id) {
    const c = document.createElement('canvas'); c.width = c.height = 48;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    let ok = false;
    try {
      if (isBlockId(id) && has('st_tex') && has('st_block_info')) {
        const base = num('st_tex');
        const render = num('st_block_info', id, 0), top = num('st_block_info', id, 1), side = num('st_block_info', id, 2);
        if (render === 4) {   // plants / torches: flat sprite
          const s = rgbaCanvas(base + side * 1024, 1);
          if (s) { g.drawImage(s, 0, 0, 16, 16, 0, 0, 48, 48); ok = true; }
        } else {
          const t = rgbaCanvas(base + top * 1024, 1), l = rgbaCanvas(base + side * 1024, 0.78), r = rgbaCanvas(base + side * 1024, 0.6);
          if (t && l && r) {
            g.setTransform(20 / 16, -10 / 16, 20 / 16, 10 / 16, 4, 13); g.drawImage(t, 0, 0);
            g.setTransform(20 / 16, 10 / 16, 0, 22 / 16, 4, 13); g.drawImage(l, 0, 0);
            g.setTransform(20 / 16, -10 / 16, 0, 22 / 16, 24, 23); g.drawImage(r, 0, 0);
            g.setTransform(1, 0, 0, 1, 0, 0);
            ok = true;
          }
        }
      } else if (id >= ITEM_BASE && has('st_item_sprite')) {
        const p = num('st_item_sprite', id);
        const s = p ? rgbaCanvas(p, 1) : null;
        if (s) { g.drawImage(s, 0, 0, 16, 16, 0, 0, 48, 48); ok = true; }
      }
    } catch (e) { console.warn('[ui] icon', id, e); }
    if (!ok) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 48, 48); fallbackIcon(g, id); }
    return 'url(' + c.toDataURL() + ')';
  }
  function icon(id) {
    if (!id) return 'none';
    let u = iconCache.get(id);
    if (!u) { u = makeIcon(id); iconCache.set(id, u); }
    return u;
  }

  // ------------------------------------------------------------------ state
  let started = false, ready = false, chatOpen = false, invOpen = false, debugOn = false, dead = false, victoryOpen = false, gone = false;
  let lastServerMsg = '', gamemode = 0, hp = 20, maxHp = 20, lumen = 100;
  const players = new Set();
  const inv = Array.from({ length: INV }, () => ({ id: 0, c: 0 }));
  let sel = 0;

  let padPlay = false;   // playing with a game controller (no pointer lock)
  function locked() { return document.pointerLockElement === canvas || padPlay; }
  function lock() {
    if (!started || dead || victoryOpen || gone || MOCK && TEST) return;
    try {
      const p = canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { try { const q = canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch (e) { /* */ } });
    } catch (e) { try { const q = canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch (e2) { /* */ } }
  }
  function unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  function setPadPlay(on) { if (padPlay === !!on) return; padPlay = !!on; voidc('st_pad_play', padPlay ? 1 : 0); updateOverlays(); }
  function capture(on) { voidc('st_capture', on ? 1 : 0); }
  const show = (el, on) => el.classList.toggle('hidden', !on);

  // ------------------------------------------------------------------ title screen
  const TIPS = [
    'Keep a <b>Lantern</b> anywhere in your hotbar — it lights your way and keeps your Lumen up.',
    'Gloomlings burn in sunlight. Dig in at night and work in the light.',
    'A <b>Flare</b> (Q) costs 25 Lumen but sends every Gloomling nearby running.',
    'Place a <b>Hearth</b> and right-click it to set where you rise after falling.',
    'Wisps drift in the caves. Catch one for Lumen and Wisp Essence.',
    'Magma glows beautifully — and burns. Watch your step in the Molten Root.',
    'Shrines must be relit in order: Mossdeep, Crystal Veins, then Molten Root.',
    'When a friend lights a Shrine, everyone receives its gift.',
    'Glowcaps and Lumite are natural lights — but they are sparse. Bring torches.',
    'Your inventory is kept when you die. Only your pride is lost.',
    'Hold Space while falling to glide once the Mossdeep Shrine is lit.',
  ];
  let tipIdx = Math.floor(Math.random() * TIPS.length), tipTimer = 0;
  function rotateTip(el) {
    el.style.opacity = 0;
    setTimeout(() => { tipIdx = (tipIdx + 1) % TIPS.length; el.innerHTML = TIPS[tipIdx]; el.style.opacity = 1; }, 400);
  }
  function startTips() {
    const el = $('tiptext'); el.innerHTML = TIPS[tipIdx];
    clearInterval(tipTimer); tipTimer = setInterval(() => { if (!started) rotateTip(el); else rotateTip($('loadtip')); }, 7000);
    $('loadtip').innerHTML = TIPS[(tipIdx + 3) % TIPS.length];
  }
  function buildEmbers() {
    const box = $('embers'); let html = '';
    for (let i = 0; i < 26; i++) {
      const left = Math.random() * 100, dur = 9 + Math.random() * 10, delay = -Math.random() * dur, dx = (Math.random() * 120 - 60) | 0;
      const sz = 2 + Math.random() * 2.5;
      html += '<i style="left:' + left.toFixed(1) + '%;width:' + sz.toFixed(1) + 'px;height:' + sz.toFixed(1) + 'px;animation-duration:' + dur.toFixed(1) +
        's;animation-delay:' + delay.toFixed(1) + 's;--dx:' + dx + 'px"></i>';
    }
    box.innerHTML = html;
  }
  function serverUrl() {
    const p = params.get('server');
    if (p) return /^wss?:\/\//.test(p) ? p : ((location.protocol === 'https:' ? 'wss://' : 'ws://') + p.replace(/\/$/, '') + '/ws');
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || 'localhost') + '/ws';
  }

  // Is the multiplayer server reachable? (The page may come from the browser cache or a static host.)
  let soloMode = false;
  function probeServer() {
    let done = false;
    const finish = (ok) => {
      if (done) return; done = true;
      const card = document.querySelector('.title-card');
      if (ok) return;
      card.classList.add('offline');
      $('play').classList.remove('primary'); $('solo').classList.add('primary');
      $('serverline').textContent = 'Server offline \u00b7 solo play works without it';
      const sub = card.querySelector('.sub'); if (sub) sub.textContent = 'No server found. Play your own world in this browser.';
    };
    try {
      const ws = new WebSocket(serverUrl());
      ws.onopen = () => { finish(true); ws.close(); };
      ws.onerror = ws.onclose = () => finish(false);
      setTimeout(() => { finish(false); try { ws.close(); } catch (e) { /* */ } }, 5000);
    } catch (e) { finish(false); }
  }

  // mode: false = the server this page came from, true = solo, or a WLNet url ('host:<world>|<name>', 'join:<code>')
  function start(mode) {
    if (started) return;
    soloMode = mode !== false;
    const url = mode === false ? serverUrl() : mode === true ? 'solo' : mode;
    const name = ($('name').value.trim() || 'Wanderer').slice(0, 16);
    S.name = name; store.set('name', name); players.add(name);
    if (window.WLNet) WLNet.playerName = name;
    if (window.WLStats) WLStats.starting(mode === false ? 'server' : mode === true ? 'solo' : String(mode).split(':')[0]);
    started = true;
    sfx('ui_click');
    voidc('st_start', name, url, S.view);
    show($('title'), false); show($('loading'), true);
    $('loadtext').textContent = mode === false ? 'Connecting…' : 'Starting…';
    lock();
  }

  // ------------------------------------------------------------------ host / join (web/net.js)
  function fillWorlds() {
    const sel = $('hostworld'); sel.innerHTML = '';
    const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
    const known = window.WLNet ? WLNet.knownWorlds() : [];
    for (const w of known) add(w.id, w.name + ' \u00b7 ' + new Date(w.last).toLocaleDateString());
    add('new', 'A new world');
  }
  $('host').onclick = () => { sfx('ui_click'); fillWorlds(); show($('joinpanel'), false); show($('hostpanel'), $('hostpanel').classList.contains('hidden')); };
  $('join').onclick = () => {
    sfx('ui_click'); show($('hostpanel'), false); show($('joinpanel'), $('joinpanel').classList.contains('hidden'));
    if (!$('joinpanel').classList.contains('hidden')) $('joincode').focus();
  };
  $('hostgo').onclick = () => start('host:' + $('hostworld').value);
  const joinCode = () => $('joincode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  $('joingo').onclick = () => { if (joinCode().length >= 4) start('join:' + joinCode()); else $('joincode').focus(); };
  $('joincode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joingo').onclick(); e.stopPropagation(); });
  if (window.WL) {
    WL.on('netStatus', (t) => { $('loadtext').textContent = t; });
    WL.on('netWarn', (t) => { addChat(t, 'sys'); toast(t, 1); });
    WL.on('netHosting', (r) => {
      // inside itch.io's iframe the page URL is not shareable: invite to the public build instead
      const home = /(^|\.)itch\.(zone|io)$/.test(location.hostname) ? 'https://egeozgul.github.io/wicklight/' : location.origin + location.pathname;
      const link = home + '?join=' + r.code;
      const b = WL.mount('<div id="roombadge" title="Click to copy an invite link">Room <b></b><small></small></div>');
      b.querySelector('b').textContent = r.code;
      b.querySelector('small').textContent = r.name + ' \u00b7 click to copy invite link';
      b.onclick = () => { try { navigator.clipboard.writeText(link); toast('Invite link copied', 0); } catch (e) { /* */ } };
      setTimeout(() => addChat('Your world is open. Friends join with room code ' + r.code + ' (or the link ' + link + ').', 'sys'), 1500);
    });
    WL.on('netJoined', (r) => setTimeout(() => addChat('Joined ' + (r.name || 'the world') + ' in room ' + r.code + '.', 'sys'), 1500));
  }

  // ------------------------------------------------------------------ settings + modals
  function applyVolume() {
    const m = S.vmaster / 100, mu = S.vmusic / 100, sx = S.vsfx / 100;
    if (has('st_set_volume')) voidc('st_set_volume', m, mu, sx);
    else { try { if (window.STAudio && STAudio.setVolume) STAudio.setVolume(m, mu, sx); } catch (e) { /* */ } }
  }
  function bindRange(id, key, fmt, apply) {
    const el = $(id), v = $(id + '-v');
    el.value = S[key]; v.textContent = fmt(S[key]);
    el.addEventListener('input', () => {
      S[key] = parseFloat(el.value); v.textContent = fmt(S[key]); store.set(key, S[key]);
      if (apply) apply(S[key]);
    });
  }
  function bindSettings() {
    if (window.WLStats) { const c = $('s-stats'); c.checked = WLStats.enabled(); c.onchange = () => WLStats.setEnabled(c.checked); }
    bindRange('s-view', 'view', (x) => x + ' ch', (x) => { if (started) voidc('st_set_view', x); });
    bindRange('s-fov', 'fov', (x) => x + '°', (x) => voidc('st_set_fov', x));
    bindRange('s-sens', 'sens', (x) => x.toFixed(2), (x) => voidc('st_set_sens', x));
    bindRange('s-scale', 'scale', (x) => Math.round(x * 100) + '%', (x) => voidc('st_set_scale', x));
    bindRange('s-vmaster', 'vmaster', (x) => x + '%', applyVolume);
    bindRange('s-vmusic', 'vmusic', (x) => x + '%', applyVolume);
    bindRange('s-vsfx', 'vsfx', (x) => x + '%', applyVolume);
    const applyWaves = () => voidc('st_set_waves', S.waves ? S.waveq : 0);
    bindRange('s-waveq', 'waveq', (x) => ['', 'Low', 'Medium', 'High'][x] || x, applyWaves);
    $('s-waves').checked = S.waves;
    $('s-waves').onchange = () => { S.waves = $('s-waves').checked; store.set('waves', S.waves); $('s-waveq').disabled = !S.waves; applyWaves(); };
    $('s-waveq').disabled = !S.waves;
    applyWaves();
    $('s-aa').checked = S.aa;
    $('s-aa').onchange = () => { S.aa = $('s-aa').checked; store.set('aa', S.aa); };
    voidc('st_set_fov', S.fov); voidc('st_set_sens', S.sens); voidc('st_set_scale', S.scale);
    applyVolume();
  }
  let modal = null;
  function openModal(id) {
    if (modal) closeModal();
    modal = id; show($(id), true); sfx('ui_open', 0.5);
    $(id).firstElementChild.scrollTop = 0;
    updateOverlays();
  }
  function closeModal() {
    if (!modal) return;
    show($(modal), false); modal = null; sfx('ui_close', 0.5);
    updateOverlays();
  }
  document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = closeModal; });
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('pointerdown', (e) => { if (e.target === m) closeModal(); }));

  // ------------------------------------------------------------------ HUD: hearts, lumen, flare, hotbar
  const HEART_SVG = '<path class="o" d="M1 0H4V1H5V0H8V1H9V4H8V5H7V6H6V7H5V8H4V7H3V6H2V5H1V4H0V1H1Z"/>' +
    '<path class="f" d="M1 0H4V1H5V0H8V1H9V4H8V5H7V6H6V7H5V8H4V7H3V6H2V5H1V4H0V1H1Z" transform="translate(.9 .8) scale(.8)"/>' +
    '<rect class="s" x="1.6" y="1.4" width="1.3" height="1.3"/>';
  const hearts = [];
  function buildHearts(n) {
    const box = $('hearts'); box.innerHTML = ''; hearts.length = 0;
    for (let i = 0; i < n; i++) {
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('viewBox', '-0.6 -0.6 10.2 9.2'); s.setAttribute('class', 'heart');
      s.innerHTML = HEART_SVG; box.appendChild(s); hearts.push({ el: s, st: '' });
    }
  }
  function setHearts(v) {
    for (let i = 0; i < hearts.length; i++) {
      const x = v - i * 2, st = x >= 2 ? 'heart' : x >= 1 ? 'heart h' : 'heart e';
      if (hearts[i].st !== st) { hearts[i].st = st; hearts[i].el.setAttribute('class', st); }
    }
    $('hearts').classList.toggle('crit', v > 0 && v <= 4);
  }
  let lumenShown = -1, lumenCls = '';
  function setLumen(l) {
    const r = Math.max(0, Math.min(100, Math.round(l)));
    if (r === lumenShown) return;
    lumenShown = r;
    $('lumenFill').style.transform = 'scaleX(' + (r / 100) + ')';
    $('lumenNum').textContent = r;
    const cls = r <= 0 ? 'lumen low empty' : r < 25 ? 'lumen low' : 'lumen';
    if (cls !== lumenCls) { lumenCls = cls; $('lumen').className = cls; }
  }
  let flareP = -1;
  function setFlare(p) {
    p = Math.max(0, Math.min(1, p));
    if (Math.abs(p - flareP) < 0.01 && !(p === 0 && flareP !== 0)) return;
    flareP = p;
    const f = $('flare');
    f.style.setProperty('--p', p.toFixed(3));
    f.classList.toggle('ready', p <= 0);
  }

  const hbEls = [];
  function buildHotbar() {
    const hb = $('hotbar');
    for (let i = 0; i < HB; i++) {
      const s = document.createElement('div'); s.className = 'slot';
      s.innerHTML = '<div class="ico"></div><span class="cnt"></span><span class="key">' + (i + 1) + '</span>';
      hb.appendChild(s);
      hbEls.push({ el: s, ico: s.firstChild, cnt: s.children[1], id: -1, c: -1 });
    }
  }
  function paintSlot(rec, id, c) {
    if (rec.id !== id) { rec.id = id; rec.ico.style.backgroundImage = icon(id); }
    const shown = id && c > 1 ? c : 0;
    if (rec.c !== shown) { rec.c = shown; rec.cnt.textContent = shown ? shown : ''; }
  }
  let nameTimer = 0, lastHeldKey = '';
  function showHeldName(force) {
    const it = inv[sel];
    const key = sel + ':' + it.id;
    if (key === lastHeldKey && !force) return;
    lastHeldKey = key;
    const el = $('heldname');
    el.textContent = it.id ? info(it.id).name : '';
    el.style.opacity = it.id ? 1 : 0;
    clearTimeout(nameTimer); nameTimer = setTimeout(() => { el.style.opacity = 0; }, 2000);
  }

  // ------------------------------------------------------------------ inventory reading
  function legacy() { return !has('st_inv_item') && has('st_hotbar'); }
  function readInv() {
    const L = legacy(), hasInv = has('st_inv_item');
    for (let i = 0; i < INV; i++) {
      let id = 0, c = 0;
      if (hasInv) { id = num('st_inv_item', i); c = id ? num('st_inv_count', i) : 0; if (id && !has('st_inv_count')) c = 1; }
      else if (L && i < HB) { id = num('st_hotbar', i); c = id ? 1 : 0; }
      inv[i].id = id; inv[i].c = c;
    }
    sel = Math.max(0, Math.min(8, num('st_selected')));
  }
  function refreshInventory() {
    readInv();
    for (let i = 0; i < HB; i++) {
      paintSlot(hbEls[i], inv[i].id, inv[i].c);
      hbEls[i].el.classList.toggle('sel', i === sel);
    }
    showHeldName(false);
    if (held) {
      const s = inv[held.slot];
      if (!s.id || s.id !== held.id) held = null; else held.count = Math.min(held.count, s.c);
      renderHeld();
    }
    if (invOpen) { paintInvGrid(); updateRecipes(); }
  }

  // ------------------------------------------------------------------ inventory screen
  const invEls = [];
  let held = null, hover = -1, dragFrom = -1, mouseX = 0, mouseY = 0;
  function buildInvGrid() {
    const back = $('invBack'), hot = $('invHotbar');
    for (let i = 0; i < INV; i++) {
      const s = document.createElement('div'); s.className = 'slot'; s.dataset.slot = i;
      s.innerHTML = '<div class="ico"></div><span class="cnt"></span>' + (i < HB ? '<span class="key">' + (i + 1) + '</span>' : '');
      invEls[i] = { el: s, ico: s.firstChild, cnt: s.children[1], id: -1, c: -1 };
      (i < HB ? hot : back).appendChild(s);
      s.addEventListener('pointerdown', (e) => slotDown(e, i));
      s.addEventListener('pointerup', (e) => slotUp(e, i));
      s.addEventListener('pointerenter', () => { hover = i; slotTip(i); });
      s.addEventListener('pointerleave', () => { if (hover === i) { hover = -1; hideTip(); } });
    }
    $('trash').addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (!held) return;
      move(held.slot, 255, held.count >= inv[held.slot].c ? 0 : held.count);
      held = null; renderHeld(); sfx('ui_click', 0.4);
    });
    $('inv').addEventListener('pointerdown', (e) => { if (held && !e.target.closest('.slot,#trash,.rec')) { held = null; renderHeld(); } });
    $('inv').addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('pointermove', (e) => {
      mouseX = e.clientX; mouseY = e.clientY;
      if (!invOpen) return;
      if (held) $('held').style.transform = 'translate3d(' + (mouseX - 22) + 'px,' + (mouseY - 22) + 'px,0)';
      if (tipOn) placeTip();
    });
  }
  function paintInvGrid() {
    for (let i = 0; i < INV; i++) {
      paintSlot(invEls[i], inv[i].id, inv[i].c);
      invEls[i].el.classList.toggle('src', !!held && held.slot === i && held.count >= inv[i].c);
      invEls[i].el.classList.toggle('selhb', i === sel);
    }
    $('invHp').textContent = Math.ceil(hp / 2) + ' ♥';
    $('invLumen').textContent = Math.round(lumen);
    $('invMode').textContent = gamemode ? 'Creative' : '';
  }
  function move(from, to, count) {
    voidc('st_inv_move', from, to, count);
  }
  function quickMove(i) {
    const it = inv[i]; const max = info(it.id).max;
    const range = i < HB ? [HB, INV] : [0, HB];
    let target = -1;
    for (let k = range[0]; k < range[1]; k++) if (inv[k].id === it.id && inv[k].c < max) { target = k; break; }
    if (target < 0) for (let k = range[0]; k < range[1]; k++) if (!inv[k].id) { target = k; break; }
    if (target < 0) { sfx('deny', 0.4); return; }
    move(i, target, 0); sfx('ui_click', 0.35);
  }
  function slotDown(e, i) {
    e.preventDefault(); e.stopPropagation();
    if (legacy()) { voidc('st_select', i); return; }
    const it = inv[i];
    if (e.button === 2) {
      if (!held) { if (it.id) { held = { slot: i, id: it.id, count: Math.ceil(it.c / 2) }; sfx('ui_click', 0.3); } }
      else if (i !== held.slot) {
        const t = inv[i];
        if (!t.id || (t.id === held.id && t.c < info(t.id).max)) {
          move(held.slot, i, 1); held.count--; sfx('ui_click', 0.25);
          if (held.count <= 0) held = null;
        } else sfx('deny', 0.35);
      }
      renderHeld(); hideTip(); return;
    }
    if (e.button !== 0) return;
    if (e.shiftKey && !held) { if (it.id) quickMove(i); return; }
    if (!held) {
      if (it.id) { held = { slot: i, id: it.id, count: it.c }; dragFrom = i; sfx('ui_click', 0.3); }
    } else placeHeld(i);
    renderHeld(); hideTip();
  }
  function slotUp(e, i) {
    if (e.button !== 0) return;
    if (dragFrom >= 0 && held && dragFrom !== i) { placeHeld(i); renderHeld(); }
    dragFrom = -1;
  }
  window.addEventListener('pointerup', () => { dragFrom = -1; });
  function placeHeld(i) {
    if (!held) return;
    if (i !== held.slot) {
      const src = inv[held.slot], t = inv[i];
      const full = held.count >= src.c;
      if (t.id && t.id !== held.id && !full) { sfx('deny', 0.35); return; }   // partial stack can't swap
      move(held.slot, i, full ? 0 : held.count);
      sfx('ui_click', 0.35);
    }
    held = null;
  }
  function renderHeld() {
    const h = $('held');
    if (!held || !invOpen) { show(h, false); for (const r of invEls) r.el.classList.remove('src'); return; }
    h.querySelector('.ico').style.backgroundImage = icon(held.id);
    h.querySelector('.cnt').textContent = held.count > 1 ? held.count : '';
    h.style.transform = 'translate3d(' + (mouseX - 22) + 'px,' + (mouseY - 22) + 'px,0)';
    show(h, true);
    for (let k = 0; k < INV; k++) invEls[k].el.classList.toggle('src', k === held.slot && held.count >= inv[k].c);
  }

  // tooltips
  let tipOn = false;
  function setTip(id, extra) {
    const t = $('tip'), I = info(id);
    t.querySelector('.t').textContent = I.name;
    const k = t.querySelector('.k'); k.textContent = I.kindName; k.className = 'k kc' + I.kind;
    t.querySelector('.d').textContent = I.desc;
    t.querySelector('.x').textContent = extra || '';
    show(t.querySelector('.x'), !!extra);
    tipOn = true; show(t, true); placeTip();
  }
  function placeTip() {
    const t = $('tip'); const w = t.offsetWidth, h = t.offsetHeight;
    let x = mouseX + 16, y = mouseY + 14;
    if (x + w > innerWidth - 8) x = mouseX - w - 12;
    if (y + h > innerHeight - 8) y = innerHeight - h - 8;
    t.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
  }
  function hideTip() { if (tipOn) { tipOn = false; show($('tip'), false); } }
  function slotTip(i) {
    if (held || !inv[i].id) { hideTip(); return; }
    const I = info(inv[i].id);
    setTip(inv[i].id, (inv[i].c > 1 ? inv[i].c + ' / ' + I.max : '') );
  }

  // crafting
  const recipes = [];
  let recipesBuilt = false, craftFilter = 'all';
  function buildRecipes() {
    const box = $('recipes'); box.innerHTML = ''; recipes.length = 0;
    if (legacy()) { buildPalette(box); recipesBuilt = true; return; }
    const n = num('st_recipe_count');
    if (!n) { box.innerHTML = '<div class="empty">No recipes available.</div>'; recipesBuilt = true; return; }
    for (let r = 0; r < n; r++) {
      const out = num('st_recipe_out', r), oc = num('st_recipe_out_count', r), nin = num('st_recipe_nin', r);
      const ins = [];
      for (let k = 0; k < nin; k++) ins.push({ id: num('st_recipe_in_item', r, k), n: num('st_recipe_in_count', r, k) });
      const el = document.createElement('div'); el.className = 'rec';
      el.innerHTML = '<div class="out"><div class="ico"></div><span class="cnt">' + (oc > 1 ? oc : '') + '</span></div>' +
        '<div class="info"><div class="nm"></div><div class="ins"></div></div><span class="mk"></span>';
      el.querySelector('.out .ico').style.backgroundImage = icon(out);
      el.querySelector('.nm').textContent = info(out).name;
      const insBox = el.querySelector('.ins');
      const chips = ins.map((g) => {
        const c = document.createElement('span'); c.className = 'chip';
        c.innerHTML = '<span class="ico"></span><span class="q"></span>';
        c.firstChild.style.backgroundImage = icon(g.id); c.title = info(g.id).name;
        insBox.appendChild(c); return { el: c, q: c.lastChild, st: '' };
      });
      const rec = { r, out, oc, ins, el, chips, mk: el.querySelector('.mk'), can: false, max: 0, st: '' };
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); craftClick(rec, e.shiftKey); });
      el.addEventListener('pointerenter', () => {
        const need = rec.ins.map((g) => g.n + '× ' + info(g.id).name).join(', ');
        setTip(rec.out, 'Makes ' + rec.oc + ' · needs ' + need);
      });
      el.addEventListener('pointerleave', hideTip);
      box.appendChild(el); recipes.push(rec);
    }
    recipesBuilt = true;
  }
  function buildPalette(box) {   // v1 compatibility: no inventory exports yet -> creative block palette
    box.style.flexDirection = 'row'; box.style.flexWrap = 'wrap';
    const n = num('st_num_blocks');
    for (let id = 1; id < n; id++) {
      const nm = info(id).name; if (nm === 'Bedrock' || nm === 'Water' || nm === 'Air') continue;
      const s = document.createElement('div'); s.className = 'slot'; s.style.cursor = 'pointer';
      s.innerHTML = '<div class="ico"></div>'; s.firstChild.style.backgroundImage = icon(id);
      s.addEventListener('pointerdown', (e) => { e.preventDefault(); voidc('st_set_slot', sel, id); sfx('ui_click', 0.35); });
      s.addEventListener('pointerenter', () => setTip(id, 'Click: put in the selected hotbar slot'));
      s.addEventListener('pointerleave', hideTip);
      box.appendChild(s);
    }
    $('craftCount').textContent = 'creative palette';
    document.querySelector('.craft h2').textContent = 'Blocks';
    show(document.querySelector('.craft-tabs'), false);
    document.querySelector('.craft .foot').textContent = 'click a block to put it in the selected hotbar slot';
  }
  function updateRecipes() {
    if (!recipesBuilt) buildRecipes();
    if (!recipes.length) return;
    const tot = new Map();
    for (const s of inv) if (s.id) tot.set(s.id, (tot.get(s.id) || 0) + s.c);
    const canExp = has('st_can_craft');
    let nCan = 0;
    for (const rec of recipes) {
      let max = 1e9;
      rec.ins.forEach((g, k) => {
        const have = tot.get(g.id) || 0; max = Math.min(max, Math.floor(have / g.n));
        const miss = have < g.n;
        const st = (miss ? 'm' : '') + have;
        if (rec.chips[k].st !== st) {
          rec.chips[k].st = st;
          rec.chips[k].el.classList.toggle('miss', miss);
          rec.chips[k].q.textContent = miss ? Math.min(have, 999) + '/' + g.n : g.n;
        }
      });
      if (gamemode === 1) max = Math.max(max, 64);
      let can = max > 0;
      if (canExp) can = !!num('st_can_craft', rec.r);
      rec.can = can; rec.max = can ? Math.max(1, Math.min(max, 64)) : 0;
      if (can) nCan++;
      const st = (can ? 'y' : 'n') + rec.max + craftFilter;
      if (st !== rec.st) {
        rec.st = st;
        rec.el.className = 'rec ' + (can ? 'yes' : 'no');
        rec.el.style.order = can ? rec.r : 1000 + rec.r;
        rec.mk.textContent = can && rec.max > 1 ? '×' + rec.max : '';
        rec.el.style.display = craftFilter === 'can' && !can ? 'none' : '';
      }
    }
    $('craftCount').textContent = nCan + ' craftable';
  }
  function craftClick(rec, shift) {
    if (!rec.can) { sfx('deny', 0.4); return; }
    const times = shift ? rec.max : 1;
    voidc('st_craft', rec.r, times);
    rec.el.classList.remove('flash'); void rec.el.offsetWidth; rec.el.classList.add('flash');
    sfx('ui_click', 0.35);
  }
  $('tabAll').onclick = () => { craftFilter = 'all'; $('tabAll').className = 'on'; $('tabCan').className = ''; updateRecipes(); };
  $('tabCan').onclick = () => { craftFilter = 'can'; $('tabCan').className = 'on'; $('tabAll').className = ''; updateRecipes(); };

  function openInv() {
    if (invOpen) return;
    invOpen = true; held = null; capture(true); unlock();
    readInv(); paintInvGrid(); updateRecipes();
    show($('inv'), true); sfx('ui_open', 0.5); updateOverlays();
  }
  function closeInv() {
    if (!invOpen) return;
    invOpen = false; held = null; renderHeld(); hideTip();
    show($('inv'), false); capture(false); lock(); sfx('ui_close', 0.5); updateOverlays();
  }

  // ------------------------------------------------------------------ chat
  const chatlog = $('chatlog'), chatinput = $('chatinput');
  function addChat(msg, cls) {
    const d = document.createElement('div'); d.textContent = msg; if (cls) d.className = cls;
    chatlog.appendChild(d);
    while (chatlog.children.length > 80) chatlog.removeChild(chatlog.firstChild);
    setTimeout(() => d.classList.add('old'), 9000);
    const n = chatlog.children.length;
    if (n > 10) chatlog.children[n - 11].classList.add('gone');
    if (chatOpen) chatlog.scrollTop = chatlog.scrollHeight;
  }
  function openChat(prefix) {
    chatOpen = true; capture(true);
    $('chat').classList.add('open'); show(chatinput, true); chatinput.value = prefix || '';
    chatlog.scrollTop = chatlog.scrollHeight;
    setTimeout(() => chatinput.focus(), 0); updateOverlays();
  }
  function closeChat() {
    chatOpen = false; chatinput.blur(); show(chatinput, false); $('chat').classList.remove('open');
    capture(false); if (!locked()) lock(); updateOverlays();
  }
  chatinput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { const v = chatinput.value.trim(); if (v) voidc('st_chat', v); closeChat(); }
    else if (e.key === 'Escape') closeChat();
  });

  // ------------------------------------------------------------------ toasts / pickups / banner
  function toast(text, kind) {
    if (kind === 3) { banner(text); return; }
    const box = $('toasts');
    const t = document.createElement('div'); t.className = 'toast k' + (kind | 0); t.textContent = text;
    box.appendChild(t);
    while (box.children.length > 4) box.removeChild(box.firstChild);
    sfx(kind === 1 ? 'deny' : 'toast', 0.45);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, kind === 1 ? 3200 : 4200);
  }
  let bannerTimer = 0;
  function banner(text) {
    const b = $('banner');
    $('bannerText').textContent = text;
    b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
    sfx('toast', 0.8);
    clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove('on'), 5200);
  }
  const picks = new Map();
  function pickup(id, n) {
    if (!id || !n) return;
    let p = picks.get(id);
    if (p) {
      p.n += n; p.num.textContent = '+' + p.n;
      p.el.classList.remove('bump', 'out'); void p.el.offsetWidth; p.el.classList.add('bump');
      clearTimeout(p.timer);
    } else {
      const el = document.createElement('div'); el.className = 'pick';
      el.innerHTML = '<span class="ico"></span><span class="n"></span><span class="nm"></span>';
      el.firstChild.style.backgroundImage = icon(id);
      p = { el, n, num: el.children[1] }; p.num.textContent = '+' + n; el.children[2].textContent = info(id).name;
      const box = $('pickups'); box.appendChild(el); picks.set(id, p);
      while (box.children.length > 5) { const f = box.firstChild; for (const [k, v] of picks) if (v.el === f) { clearTimeout(v.timer); picks.delete(k); } f.remove(); }
    }
    p.timer = setTimeout(() => { p.el.classList.add('out'); picks.delete(id); setTimeout(() => p.el.remove(), 500); }, 2600);
  }

  // ------------------------------------------------------------------ overlays / input routing
  function updateOverlays() {
    const showPause = !TEST && started && ready && !locked() && !chatOpen && !invOpen && !dead && !victoryOpen && !gone
      && !(window.WL && WL.state.uiOpen);   // v3-world: a v3 card (Lamplighter dialog) owns the unlocked pointer
    show($('pause'), showPause);
    $('crosshair').style.visibility = (locked() || TEST) && !invOpen && !dead && !victoryOpen ? 'visible' : 'hidden';
  }
  document.addEventListener('pointerlockchange', () => { if (locked() && modal) closeModal(); updateOverlays(); });
  canvas.addEventListener('mousedown', () => { if (started && ready && document.pointerLockElement !== canvas && !chatOpen && !invOpen && !dead && !victoryOpen) lock(); });
  $('resume').onclick = () => { sfx('ui_click'); lock(); };
  $('p-settings').onclick = () => openModal('settings');
  $('p-howto').onclick = () => openModal('howto');
  $('p-leave').onclick = () => { location.href = location.pathname + (MOCK ? '?mock' : ''); };
  $('t-settings').onclick = () => openModal('settings');
  $('t-howto').onclick = () => openModal('howto');
  $('play').onclick = () => start(false);
  $('solo').onclick = () => start(true);
  $('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); });

  window.addEventListener('keydown', (e) => {
    if (modal && e.code === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (!started || !ready) return;
    if (e.code === 'F3') { e.preventDefault(); debugOn = !debugOn; show($('debug'), debugOn); show($('fps'), !debugOn); return; }
    if (dead || victoryOpen || chatOpen || modal) return;
    if (invOpen) {
      if (e.code === 'KeyE' || e.code === 'Escape') { e.preventDefault(); closeInv(); }
      else if (/^Digit[1-9]$/.test(e.code) && hover >= 0 && inv[hover].id && !legacy()) {
        const to = e.code.charCodeAt(5) - 49; if (to !== hover) { move(hover, to, 0); sfx('ui_click', 0.3); }
      }
      return;
    }
    if (!locked() && !TEST) return;
    if (padPlay && e.code === 'Escape' && !document.pointerLockElement) { e.preventDefault(); setPadPlay(false); return; }
    if (e.code === 'KeyT' || e.code === 'Enter') { e.preventDefault(); openChat(''); }
    else if (e.code === 'Slash') { e.preventDefault(); openChat('/'); }
    else if (e.code === 'KeyE') { e.preventDefault(); openInv(); }
  });
  let vw = innerWidth, vh = innerHeight;
  window.addEventListener('resize', () => { vw = innerWidth; vh = innerHeight; });

  // ------------------------------------------------------------------ death / victory / disconnect
  function buildCredits() {
    const roles = [
      ['Architect', 'Game design & architecture'], ['Server engineer', 'Server, creatures & Shrines'],
      ['World engineer', 'Strata, caves & structures'], ['Render engineer', 'Light, particles & models'],
      ['Client engineer', 'Gameplay, physics & netcode'], ['UI engineer', 'Interface'], ['Audio engineer', 'Procedural sound & music'],
    ];
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    let h = '<h4>Wicklight — The Long Night</h4><p>a co-op game of light and depth</p><h4>Made by</h4>';
    for (const [r, w] of roles) h += '<p><span>' + esc(r) + '</span>' + esc(w) + '</p>';
    h += '<h4>Lightbearers</h4>';
    const ps = [...players]; if (!ps.length) ps.push(S.name || 'Wanderer');
    for (const p of ps) h += '<p>' + esc(p) + '</p>';
    h += '<h4>And</h4><p>every torch you placed in the dark</p><h4>Thank you for playing</h4><p>The world remains — build freely beneath the aurora.</p>';
    $('roll').innerHTML = h;
  }
  $('respawn').onclick = () => {
    sfx('ui_click'); voidc('st_respawn');
    ST.onRespawn();
  };
  $('vicClose').onclick = () => {
    victoryOpen = false; show($('victory'), false); document.body.classList.remove('victory'); capture(false); sfx('ui_close'); lock(); updateOverlays();
  };
  function showFatal(title, text, btn) {
    const box = $('fatalmsg'); box.innerHTML = '';
    const h = document.createElement('h2'); h.textContent = title;
    const p = document.createElement('p'); p.textContent = text;
    box.append(h, p);
    if (btn) { const b = document.createElement('button'); b.className = 'btn primary'; b.textContent = btn; b.onclick = () => location.reload(); box.append(b); }
    const jw = window.WLNet && WLNet.joined();
    if (btn && jw) {   // the host left: carry on in the same world, hosted from this browser
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Host this world yourself'; b.style.marginTop = '8px';
      b.onclick = () => { location.href = location.pathname + '?host=' + encodeURIComponent(jw.world) + '&autostart&name=' + encodeURIComponent(S.name || ''); };
      box.append(b);
    }
    if (btn && !soloMode) {   // the server is gone: offer the in-browser world instead
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Play solo instead'; b.style.marginTop = '8px';
      b.onclick = () => { const u = new URL(location.href); u.searchParams.set('solo', '1'); location.href = u.toString(); };
      box.append(b);
    }
    show($('fatal'), true);
  }

  // ------------------------------------------------------------------ window.ST (C++ -> JS)
  let statsKey = '', targetText = null, objIdx = -1, progMask = -1, fpsText = '';
  let planeVis = false, hudCraft = -1, hudEq = 0, hudWind = 0;
  let compassVis = false, compassAng = 1e9, compassDist = -1, compassDy = '';
  window.ST = {
    onBoot() {
      bindSettings(); buildHotbar(); buildInvGrid(); buildHearts(10); buildEmbers(); startTips();
      $('name').value = params.get('name') || S.name;
      $('serverline').textContent = serverUrl().replace(/^wss?:\/\//, '');
      show($('title'), true);
      if (!TEST) $('name').focus();
      if (params.has('join')) {   // an invite link
        $('joincode').value = params.get('join'); show($('joinpanel'), true);
        if (params.has('autostart')) start('join:' + joinCode());
      }
      if (started) { /* */ }
      else if (params.has('solo')) start(true);
      else if (params.has('host') && params.has('autostart')) start('host:' + params.get('host'));
      else if (params.has('autostart')) start(false);
      else probeServer();
    },
    onStatus(s) { $('status').textContent = s; $('loadtext').textContent = s; },
    onReady() {
      ready = true; show($('loading'), false); show($('hud'), true); show($('fps'), true);
      $('embers').innerHTML = '';
      refreshInventory(); updateOverlays();
      addChat('Welcome to Wicklight. T to chat · E inventory & crafting · Q flare · F3 stats.', 'sys');
    },
    onDisconnect(why) {
      gone = true; dead = false; unlock(); capture(true);
      ['loading', 'pause', 'inv', 'death', 'hud'].forEach((id) => show($(id), false));
      const full = /server is full/i.test(lastServerMsg) || /server is full/i.test(why || '');
      showFatal(full ? 'Server is full' : 'Disconnected', lastServerMsg || why || 'The connection was lost.', 'Reconnect');
    },
    onFatal(msg) { showFatal('Something went wrong', msg, null); },
    onChat(m) {
      if (/^Server is full/i.test(m)) lastServerMsg = m;
      addChat(m);
    },
    onDebug(t) {
      if (debugOn) $('debug').textContent = t;
      const f = t.split('  ')[0];
      if (f !== fpsText) { fpsText = f; $('fps').textContent = f; }
    },
    onTag(id, name, x, y, vis) {
      let el = document.getElementById('tag' + id);
      if (!el) { el = document.createElement('div'); el.id = 'tag' + id; $('tags').appendChild(el); el._v = -1; }
      if (el.textContent !== name) { el.textContent = name; if (name) players.add(name); }
      const v = vis ? 1 : 0;
      if (el._v !== v) { el._v = v; el.style.display = v ? '' : 'none'; }
      if (v) {
        const px = Math.round(x * vw), py = Math.round(y * vh);
        if (px !== el._x || py !== el._y) { el._x = px; el._y = py; el.style.transform = 'translate3d(' + px + 'px,' + py + 'px,0) translate(-50%,-100%)'; }
      }
    },
    onTagRemove(id) { const el = document.getElementById('tag' + id); if (el) el.remove(); },
    onInventory() { if (ready) refreshInventory(); },
    onHotbar() { if (ready) refreshInventory(); },   // v1 name
    onStats(h, mh, l, gm) {
      const key = h + ',' + mh + ',' + Math.round(l) + ',' + gm;
      if (key === statsKey) return;
      statsKey = key;
      hp = h; lumen = l;
      if (mh !== maxHp || !hearts.length) { maxHp = mh; buildHearts(Math.max(1, Math.ceil(mh / 2))); }
      if (gm !== gamemode) {
        gamemode = gm;
        $('hearts').classList.toggle('creative', gm === 1);
        show($('lumen'), gm !== 1);
        $('modeTag').classList.toggle('on', gm === 1);
        $('flare').classList.toggle('off', gm === 1);
      }
      setHearts(h); setLumen(l);
      if (invOpen) { $('invHp').textContent = Math.ceil(h / 2) + ' ♥'; $('invLumen').textContent = Math.round(l); }
    },
    onHurt(amount) {
      const el = $('hurt');
      el.style.setProperty('--hi', Math.min(1, 0.45 + (amount || 1) * 0.12).toFixed(2));
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      const hs = $('hearts'); hs.classList.remove('shake'); void hs.offsetWidth; hs.classList.add('shake');
    },
    onDeath(cause) {
      dead = true; capture(true); unlock();
      if (invOpen) { invOpen = false; show($('inv'), false); held = null; renderHeld(); hideTip(); }
      if (chatOpen) { chatOpen = false; show(chatinput, false); $('chat').classList.remove('open'); }
      $('deathCause').textContent = cause || 'You died.';
      const b = $('respawn'); b.disabled = true; setTimeout(() => { b.disabled = false; }, 1200);
      show($('death'), true); document.body.classList.add('dead'); updateOverlays();
    },
    onRespawn() {
      if (!dead) return;
      dead = false; show($('death'), false); document.body.classList.remove('dead'); capture(false); lock(); updateOverlays();
    },
    onToast(text, kind) { toast(text, kind | 0); },
    onPickup(id, n) { pickup(id, n); },
    onObjective(index, title, detail) {
      const o = $('objective');
      show(o, true);
      $('objNum').textContent = index >= 15 ? 'Dawn' : 'Objective ' + index + ' / 15';
      $('objTitle').textContent = title;
      $('objDetail').textContent = detail || '';
      if (index !== objIdx) {
        if (objIdx >= 0) { o.classList.remove('new'); void o.offsetWidth; o.classList.add('new'); sfx('toast', 0.4); }
        objIdx = index;
      }
    },
    onCompass(visible, ang, dist, dy) {
      const c = $('compass');
      if (!!visible !== compassVis) { compassVis = !!visible; c.classList.toggle('off', !compassVis); }
      if (!visible) return;
      if (Math.abs(ang - compassAng) > 0.004) { compassAng = ang; $('arrow').style.transform = 'rotate(' + ang.toFixed(3) + 'rad)'; }
      const d = Math.round(dist);
      if (d !== compassDist) { compassDist = d; $('cdist').textContent = d + ' m'; }
      const ady = Math.round(dy);
      const ds = ady > 3 ? 'up' : ady < -3 ? 'down' : 'lvl';
      const txt = ds === 'up' ? '▲ ' + ady + ' above' : ds === 'down' ? '▼ ' + -ady + ' below' : 'same depth';
      if (txt !== compassDy) { compassDy = txt; const e = $('cdepth'); e.textContent = txt; e.className = ds; }
    },
    onProgress(mask) {
      if (mask === progMask) return;
      progMask = mask;
      [...$('shrines').children].forEach((el, i) => el.classList.toggle('lit', !!(mask & (1 << i))));
    },
    onVictory() {
      victoryOpen = true; capture(true); unlock();
      if (invOpen) { invOpen = false; show($('inv'), false); held = null; renderHeld(); hideTip(); }
      buildCredits(); show($('victory'), true); document.body.classList.add('victory'); updateOverlays();
    },
    onTarget(text) {
      if (text === targetText) return;
      targetText = text;
      const t = $('target'); if (text) t.textContent = text; t.style.opacity = text ? 1 : 0;
    },
    onFlare(p) { setFlare(p); },
    onPadPlay(on) { setPadPlay(on); },
    // which aircraft the instruments belong to (0 Wright Flyer, 1 Swallow, 2 Heron, 3 Lantern Balloon) + balloon extras
    onCraft(craft, a, b) {
      if (craft !== hudCraft) {
        hudCraft = craft;
        const f = $('flight'), kv = f.querySelectorAll('.fl-kv b'), small = f.querySelector('.fl-big small');
        const bal = craft === 3;
        f.classList.toggle('balloon', bal);
        if (kv[2]) kv[2].textContent = bal ? 'HEAT' : 'RPM';
        if (small) small.textContent = bal ? 'm/s drift' : 'm/s air';
        const thrLbl = f.querySelector('.fl-thr span'); if (thrLbl) thrLbl.textContent = bal ? 'BURN' : 'THR';
        const keys = f.querySelector('.fl-keys');
        const K = (k) => '<kbd>' + k + '</kbd>';
        const view = ' · ' + K('V') + ' <span id="flView">pilot view</span> · ' + K('X');
        if (keys) keys.innerHTML = bal
          ? K('R') + '/' + K('F') + ' burner (' + K('Space') + ' blast) · ' + K('S') + ' vent · ' + K('A') + '/' + K('D') + ' turn' + view + ' step out · <i>the wind turns with height</i>'
          : craft === 1 ? K('S') + '/' + K('W') + ' elevator · ' + K('A') + '/' + K('D') + ' ailerons + rudder · ' + K('R') + '/' + K('F') + ' throttle (idle = brakes)' + view + ' climb out'
          : craft === 2 ? K('S') + '/' + K('W') + ' elevator · ' + K('A') + '/' + K('D') + ' ailerons + rudder · ' + K('R') + '/' + K('F') + ' throttle (idle = brakes)' + view + ' climb out'
          : K('S') + '/' + K('W') + ' elevator · ' + K('A') + '/' + K('D') + ' warp + rudder · ' + K('R') + '/' + K('F') + ' throttle' + view + ' climb out';
      }
      if (craft === 3) { hudEq = a; hudWind = b; }
    },
    // aircraft instruments (10 Hz while flying)
    onPlane(vis, spd, alt, vs, thr, rpm, stall, view, ground, slip, bank) {
      if (hudCraft === 3 && vis) {
        const f = $('flight');
        if (!planeVis) { planeVis = true; f.classList.remove('off'); $('hud').classList.add('flying'); }
        $('flSpd').textContent = spd.toFixed(1);
        $('flKmh').textContent = Math.round(spd * 3.6) + ' km/h';
        $('flAlt').textContent = (ground ? 0 : alt).toFixed(alt < 10 ? 1 : 0) + ' m';
        const v = $('flVs'); v.textContent = (vs >= 0 ? '+' : '') + vs.toFixed(1); v.className = vs > 0.3 ? 'up' : vs < -1.5 ? 'dn' : '';
        const heat = Math.round(rpm), need = Math.round(hudEq * 100);
        const r = $('flRpm'); r.textContent = heat + '%' + (heat > need + 2 ? ' ▲' : heat < need - 2 ? ' ▼' : ' ='); r.title = 'Hover needs about ' + need + '% heat here';
        r.className = heat > need + 2 ? 'up' : heat < need - 2 ? 'dn' : '';
        $('flThr').style.height = Math.round(thr * 100) + '%';
        $('flHorizon').style.transform = 'rotate(' + (-bank).toFixed(3) + 'rad)';
        $('flString').style.transform = 'rotate(' + (hudWind || 0).toFixed(3) + 'rad)';
        $('flBank').textContent = 'wind';
        f.classList.remove('stall');
        const fv = $('flView'); if (fv) fv.textContent = view ? 'chase view' : 'basket view';
        return;
      }
      return this.onPlaneCore(vis, spd, alt, vs, thr, rpm, stall, view, ground, slip, bank);
    },
    onPlaneCore(vis, spd, alt, vs, thr, rpm, stall, view, ground, slip, bank) {
      const f = $('flight');
      if (!!vis !== planeVis) { planeVis = !!vis; f.classList.toggle('off', !planeVis); $('hud').classList.toggle('flying', planeVis); }
      if (!vis) return;
      $('flSpd').textContent = spd.toFixed(1);
      $('flKmh').textContent = Math.round(spd * 3.6) + ' km/h';
      $('flAlt').textContent = (ground ? 0 : alt).toFixed(alt < 10 ? 1 : 0) + ' m';
      const v = $('flVs'); v.textContent = (vs >= 0 ? '+' : '') + vs.toFixed(1); v.className = vs > 0.3 ? 'up' : vs < -1.5 ? 'dn' : '';
      $('flRpm').textContent = Math.round(rpm);
      $('flThr').style.height = Math.round(thr * 100) + '%';
      $('flHorizon').style.transform = 'rotate(' + (-bank).toFixed(3) + 'rad)';
      $('flString').style.transform = 'rotate(' + Math.max(-1, Math.min(1, -slip * 3)).toFixed(3) + 'rad)';
      $('flBank').textContent = Math.round(bank * 57.3) + '°';
      f.classList.toggle('stall', !!stall);
      const fv = $('flView'); if (fv) fv.textContent = view ? 'chase view' : 'pilot view';
    },
  };

  // ------------------------------------------------------------------ boot
  if (MOCK) {
    const s = document.createElement('script'); s.src = 'ui-mock.js';
    s.onload = () => { Mock = window.STMockModule; Mock.install({ ST: window.ST, params, canvas, inv: () => inv, sel: () => sel }); };
    document.body.appendChild(s);
  } else {
    const s = document.createElement('script'); s.src = 'strata.js'; s.async = true;
    s.onerror = () => ST.onFatal('Could not load the game client (strata.js).');
    document.body.appendChild(s);
  }
  window.STUI = { openInv, closeInv, openModal, closeModal, openChat, toast, pickup, has, info, icon };
  // v3-mobile: read-only UI state for the touch layer (web/mobile.js)
  STUI.state = () => ({ started, ready, padPlay, invOpen, chatOpen, dead, victoryOpen, gone, modal });
})();
