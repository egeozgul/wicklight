// Wicklight v3 — MOBILE: touch play for phones (Chrome on Android). Loaded BEFORE ui.js so the Phone graphics preset
// is in localStorage when ui.js reads its settings. Touch mode = coarse primary pointer (or ?touch / ?touch=0).
// Play without pointer lock reuses the controller mode (ST.onPadPlay / st_pad_play). C++ side: client/mobile.cpp.
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  const tp = params.get('touch');
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  let TOUCH = tp !== null ? tp !== '0' : !!(coarse && navigator.maxTouchPoints > 0);
  const store = {
    get(k, d) { try { const v = localStorage.getItem('strata.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('strata.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };

  // ------------------------------------------------------------------ Phone preset (first visit on a touch device)
  const PRESET_V = 1;
  function phonePreset() {
    const dpr = window.devicePixelRatio || 1;
    const scale = Math.max(0.5, Math.min(1, Math.floor((1.5 / dpr) * 20) / 20));   // cap the effective DPR at 1.5
    store.set('view', 6); store.set('scale', scale); store.set('aa', false); store.set('waves', false); store.set('waveq', 1);
    store.set('phoneGfx', true); store.set('mobilePreset', PRESET_V);
  }
  if (TOUCH && store.get('mobilePreset', 0) < PRESET_V) phonePreset();
  if (TOUCH) {
    document.documentElement.classList.add('touch');
    // touch play never uses pointer lock (ui.js asks for it on Play / Resume / closing panels)
    const cv = document.getElementById('canvas');
    if (cv) cv.requestPointerLock = function () { return Promise.resolve(); };
  }

  const T = { sens: store.get('tsens', 1), alpha: store.get('talpha', 0.8), size: store.get('tsize', 1), gfx: store.get('phoneGfx', TOUCH) };
  const K = (n) => (window.Module && typeof Module['_' + n] === 'function') ? Module['_' + n] : null;
  const call = (n, ...a) => { const f = K(n); if (f) { try { return f(...a); } catch (e) { /* */ } } return 0; };
  const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* */ } };
  const sfx = (n, v) => { try { if (window.STAudio && STAudio.play) STAudio.play(n, NaN, NaN, NaN, v, 1); } catch (e) { /* */ } };
  const $ = (id) => document.getElementById(id);

  // ------------------------------------------------------------------ icons (inline SVG, 24×24)
  const P = (d) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
  const ICON = {
    jump: P('<path d="M5 14l7-7 7 7" /><path d="M5 19l7-7 7 7" opacity=".45"/>'),
    mine: P('<path d="M4 7c4-4 12-4 16 0-4-1.6-12-1.6-16 0z" fill="currentColor"/><path d="M12 5.6L12 21"/>'),
    use: P('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" opacity=".6"/>'),
    sneak: P('<path d="M5 6l7 7 7-7"/><path d="M5 18h14"/>'),
    inv: P('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
    chat: P('<path d="M4 5h16v10H9l-5 4z"/>'),
    map: P('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14" opacity=".6"/>'),
    journal: P('<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>'),
    pause: P('<path d="M9 5v14M15 5v14"/>'),
    view: P('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    exit: P('<path d="M14 4h5v16h-5"/><path d="M4 12h10M9 7l-5 5 5 5"/>'),
    close: P('<path d="M6 6l12 12M18 6L6 18"/>'),
    rotate: P('<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M2 14a10 10 0 0 0 6 7" /><path d="M4.5 21.5L8 21l-.5-3.5"/>'),
  };

  // ------------------------------------------------------------------ DOM
  function mount(html) {
    const t = document.createElement('template'); t.innerHTML = html.trim();
    const el = t.content.firstElementChild; document.body.appendChild(el); return el;
  }
  const btn = (b, cls, label) => '<div class="tb ' + cls + '" data-b="' + b + '" aria-label="' + label + '">' + ICON[b] + '<span>' + label + '</span></div>';
  let root, stickBase, stickKnob, thrKnob, thrFill, backBtn, rotateEl;
  function build() {
    root = mount('<div id="touch" class="off">' +
      '<div id="tStick"><div id="tKnob"></div></div>' +
      '<div class="tfoot">' + btn('jump', 'big', 'Jump') + btn('mine', 'big', 'Mine') + btn('use', 'mid', 'Use') + btn('sneak', 'sm', 'Sneak') + '</div>' +
      '<div class="tfly">' + btn('view', 'sm', 'View') + btn('exit', 'sm', 'Exit') +
        '<div class="tthr" data-b="thr"><div class="tthr-fill"></div><div class="tthr-knob"></div><b>THR</b></div></div>' +
      '<div class="tmenu">' + btn('map', 'menu', 'Map') + btn('journal', 'menu', 'Journal') + btn('chat', 'menu', 'Chat') +
        btn('inv', 'menu', 'Bag') + btn('pause', 'menu', 'Pause') + '</div>' +
      '<div class="tcoach"><div class="c-move"><i></i>Thumb here to move<br><small>push to the rim to sprint</small></div>' +
        '<div class="c-look">Drag here to look<br><small>hold Mine to dig · Use to place</small></div></div>' +
      '</div>');
    stickBase = $('tStick'); stickKnob = $('tKnob');
    thrKnob = root.querySelector('.tthr-knob'); thrFill = root.querySelector('.tthr-fill');
    backBtn = mount('<div id="tBack" class="hidden" aria-label="Close">' + ICON.close + '</div>');
    rotateEl = mount('<div id="tRotate"><div class="rot-ico">' + ICON.rotate + '</div><div class="rot-t">Turn your phone sideways</div>' +
      '<div class="rot-s">Wicklight plays in landscape.</div></div>');
    applyLook();
  }
  function applyLook() {
    document.documentElement.style.setProperty('--t-alpha', T.alpha);
    document.documentElement.style.setProperty('--t-size', T.size);
  }

  // ------------------------------------------------------------------ UI state
  const st = () => (window.STUI && STUI.state) ? STUI.state() : {};
  const KNOWN = new Set(['title', 'loading', 'pause', 'death', 'victory', 'fatal', 'inv', 'settings', 'howto']);
  // Another workstream's panel (map, journal, hangar, dialogs) is open: any visible .screen / .modal we don't own.
  function foreignPanel() {
    const els = document.querySelectorAll('.screen:not(.hidden), .modal:not(.hidden), [data-wl-panel]:not(.hidden)');
    for (const el of els) {
      if (KNOWN.has(el.id) || el.id === 'tRotate') continue;
      if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
      const cs = getComputedStyle(el);
      if (cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05) return el;
    }
    return null;
  }
  let shown = false, flying = false, wasReady = false;
  function setShown(on) {
    if (on === shown) return;
    shown = on; root.classList.toggle('off', !on);
    if (!on) releaseAll();
  }

  // ------------------------------------------------------------------ touch tracking
  const recs = new Map();       // touch identifier -> record
  let stickId = null, sneakLatched = false;
  const STICK_R = 58;
  function releaseAll() {
    for (const [, r] of recs) if (r.el) r.el.classList.remove('on');
    recs.clear(); stickId = null;
    stickBase.classList.remove('on');
    stickKnob.style.transform = '';
    call('st_touch_release');
  }
  const BTN = { jump: 0, mine: 1, use: 2, view: 6, exit: 7 };
  function press(b, down, r) {
    if (b in BTN) { call('st_touch_btn', BTN[b], down ? 1 : 0); if (down) buzz(b === 'mine' ? 12 : 8); return; }
    if (b === 'sneak') {
      if (down) { r.t0 = performance.now(); r.was = sneakLatched; call('st_touch_btn', 3, 1); buzz(8); return; }
      call('st_touch_btn', 3, 0);
      if (performance.now() - r.t0 < 350) { sneakLatched = !r.was; call('st_touch_btn', 4, sneakLatched ? 1 : 0); }
      r.el.classList.toggle('latched', sneakLatched);
      return;
    }
    if (!down) return;
    buzz(8);
    if (b === 'inv') { if (window.STUI) STUI.openInv(); }
    else if (b === 'chat') { if (window.STUI) STUI.openChat(''); }
    else if (b === 'map') keyTap('KeyM', 'm');
    else if (b === 'journal') keyTap('KeyJ', 'j');
    else if (b === 'pause') pause();
  }
  function keyTap(code, key) {
    const o = { code, key, bubbles: true, cancelable: true };
    window.dispatchEvent(new KeyboardEvent('keydown', o));
    setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', o)), 30);
  }
  function setThrottle(r, y) {
    const box = r.el.getBoundingClientRect();
    const v = Math.max(0, Math.min(1, 1 - (y - box.top - 14) / (box.height - 28)));
    call('st_plane_input', v); paintThr(v);
  }
  let thrShown = -1;
  function paintThr(v) {
    if (Math.abs(v - thrShown) < 0.004) return;
    thrShown = v;
    thrFill.style.transform = 'scaleY(' + v.toFixed(3) + ')';
    thrKnob.style.bottom = 'calc((100% - 44px) * ' + v.toFixed(3) + ')';
  }
  function look(r, t) {
    const dx = t.clientX - r.lx, dy = t.clientY - r.ly;
    r.lx = t.clientX; r.ly = t.clientY;
    if (!dx && !dy) return;
    // gentle acceleration: slow drags are precise, flicks turn fast
    const v = Math.hypot(dx, dy), g = T.sens * (1 + Math.min(v / 28, 1) * 0.55);
    call('st_touch_look', dx * g, dy * g);
  }
  function stickMove(r, t) {
    let dx = t.clientX - r.x0, dy = t.clientY - r.y0;
    const m = Math.hypot(dx, dy);
    if (m > STICK_R) { dx *= STICK_R / m; dy *= STICK_R / m; }
    stickKnob.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0)';
    stickBase.classList.toggle('rim', m > STICK_R * 0.93 && dy < -STICK_R * 0.5 && !flying);
    call('st_touch_stick', dx / STICK_R, dy / STICK_R, 1);
  }
  function onStart(e) {
    e.preventDefault();
    audioKick();
    for (const t of e.changedTouches) {
      const el = t.target.closest ? t.target.closest('[data-b]') : null;
      if (el) {
        const b = el.dataset.b, r = { kind: b === 'thr' ? 'thr' : 'btn', b, el, lx: t.clientX, ly: t.clientY };
        recs.set(t.identifier, r); el.classList.add('on');
        if (b === 'thr') setThrottle(r, t.clientY); else press(b, true, r);
        continue;
      }
      if (stickId === null && t.clientX < innerWidth * 0.42) {
        // floating stick: appears under the thumb, kept on screen
        const x0 = Math.max(STICK_R + 14, Math.min(innerWidth * 0.42, t.clientX));
        const y0 = Math.max(STICK_R + 14, Math.min(innerHeight - STICK_R - 14, t.clientY));
        const r = { kind: 'stick', x0, y0 };
        recs.set(t.identifier, r); stickId = t.identifier;
        stickBase.style.left = x0 + 'px'; stickBase.style.top = y0 + 'px';
        stickBase.classList.add('on'); hideCoach();
        stickMove(r, t);
        continue;
      }
      recs.set(t.identifier, { kind: 'look', lx: t.clientX, ly: t.clientY }); hideCoach();
    }
  }
  function onMove(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const r = recs.get(t.identifier); if (!r) continue;
      if (r.kind === 'stick') stickMove(r, t);
      else if (r.kind === 'look') look(r, t);
      else if (r.kind === 'thr') setThrottle(r, t.clientY);
      else if (r.b === 'mine' || r.b === 'use') look(r, t);   // aim while holding Mine / Use
    }
  }
  function onEnd(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const r = recs.get(t.identifier); if (!r) continue;
      recs.delete(t.identifier);
      if (r.kind === 'stick') {
        stickId = null; stickBase.classList.remove('on', 'rim'); stickKnob.style.transform = '';
        call('st_touch_stick', 0, 0, 0);
      } else if (r.kind === 'btn') { r.el.classList.remove('on'); press(r.b, false, r); }
      else if (r.kind === 'thr') r.el.classList.remove('on');
    }
  }

  // ------------------------------------------------------------------ session: play / pause / fullscreen / wake lock
  let wake = null;
  async function wakeOn() {
    try { if ('wakeLock' in navigator && !wake && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { wake = null; }
  }
  function fullscreen() {
    const d = document.documentElement;
    try {
      if (!document.fullscreenElement && d.requestFullscreen) {
        const p = d.requestFullscreen({ navigationUI: 'hide' });
        if (p && p.then) p.then(lockLandscape, () => {});
      } else lockLandscape();
    } catch (e) { /* not allowed */ }
  }
  function lockLandscape() { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* */ } }
  function play() {
    fullscreen(); wakeOn(); audioKick(true);
    if (window.ST && ST.onPadPlay) ST.onPadPlay(1);
    call('st_pad_play', 1);
  }
  function pause() {
    releaseAll();
    if (window.ST && ST.onPadPlay) ST.onPadPlay(0);
  }
  let audioDue = true;
  function audioKick(force) {
    if (!audioDue && !force) return;
    audioDue = false;
    try { if (window.STAudio && STAudio.init) STAudio.init(); } catch (e) { /* */ }
  }

  // ------------------------------------------------------------------ inventory: tap modes (no drag, no right-click)
  let invMode = '';   // '' tap = pick up / place, 'half' = right-click behaviour, 'quick' = shift-click
  const synth = new WeakSet();
  function invTouch() {
    const head = document.querySelector('#inv .inv-head');
    if (head && !$('tInvClose')) {
      const x = document.createElement('button'); x.id = 'tInvClose'; x.className = 'close-x t-close'; x.innerHTML = '✕';
      x.addEventListener('click', () => { if (window.STUI) STUI.closeInv(); });
      head.appendChild(x);
    }
    const foot = document.querySelector('#inv .card .inv-foot:last-child');
    if (foot && !$('tInvModes')) {
      const box = document.createElement('div'); box.id = 'tInvModes';
      box.innerHTML = '<span class="tm-l">Tap</span><button data-m="" class="on">Move</button><button data-m="half">Split ½</button><button data-m="quick">Quick ⇄</button>';
      box.addEventListener('pointerdown', (e) => {
        const b = e.target.closest('button'); if (!b) return; e.preventDefault(); e.stopPropagation();
        invMode = b.dataset.m; for (const k of box.children) k.classList.toggle('on', k === b); sfx('ui_click', 0.3);
      });
      foot.appendChild(box);
    }
    const cf = document.querySelector('#inv .craft .foot'); if (cf) cf.dataset.touch = 'tap: craft 1 · Quick mode: craft max';
    $('inv').addEventListener('pointerdown', (e) => {
      if (!invMode || synth.has(e)) return;
      const el = e.target.closest('.slot, .rec'); if (!el) return;
      e.stopPropagation(); e.preventDefault();
      const ev = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: invMode === 'half' && el.classList.contains('slot') ? 2 : 0,
        shiftKey: invMode === 'quick', clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType });
      synth.add(ev); el.dispatchEvent(ev);
    }, true);
  }

  // ------------------------------------------------------------------ settings + how-to additions
  function settingsTouch() {
    const grid = document.querySelector('#settings .set-grid');
    if (!grid || $('t-sens')) return;
    const heads = grid.querySelectorAll('.set-head'), audio = heads[heads.length - 1];
    const html = '<div class="set-head">Touch</div>' +
      '<div><label class="lbl">Look sensitivity</label><div class="range"><input id="t-sens" type="range" min="0.3" max="3" step="0.05"><span class="val" id="t-sens-v"></span></div></div>' +
      '<div><label class="lbl">Button size</label><div class="range"><input id="t-size" type="range" min="0.8" max="1.3" step="0.05"><span class="val" id="t-size-v"></span></div></div>' +
      '<div><label class="lbl">Button opacity</label><div class="range"><input id="t-alpha" type="range" min="0.3" max="1" step="0.05"><span class="val" id="t-alpha-v"></span></div></div>' +
      '<div><label class="check"><input id="t-gfx" type="checkbox"> Phone graphics (lighter sky, fewer particles)</label></div>' +
      '<div class="full"><button class="btn" id="t-preset">Reset to the Phone preset</button></div>';
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    for (const el of [...tmp.children]) grid.insertBefore(el, audio);
    const bind = (id, key, fmt, apply) => {
      const el = $(id), v = $(id + '-v'); el.value = T[key]; v.textContent = fmt(T[key]);
      el.addEventListener('input', () => { T[key] = parseFloat(el.value); v.textContent = fmt(T[key]); store.set(id.replace('-', ''), T[key]); apply(); });
    };
    bind('t-sens', 'sens', (x) => x.toFixed(2), () => {});
    bind('t-size', 'size', (x) => Math.round(x * 100) + '%', applyLook);
    bind('t-alpha', 'alpha', (x) => Math.round(x * 100) + '%', applyLook);
    $('t-gfx').checked = !!T.gfx;
    $('t-gfx').onchange = () => { T.gfx = $('t-gfx').checked; store.set('phoneGfx', T.gfx); applyGfx(); };
    $('t-preset').onclick = () => { phonePreset(); location.reload(); };
  }
  function howtoTouch() {
    const ctl = document.querySelector('#howto .controls');
    if (!ctl || $('t-howto-sec')) return;
    const s = document.createElement('section'); s.className = 'wide'; s.id = 't-howto-sec';
    s.innerHTML = '<h3><i class="glyph flyer"></i>Touch controls</h3><p><b>Left thumb</b> anywhere on the left: move — push to the rim to sprint. ' +
      '<b>Drag the right side</b> to look. <b>Mine</b> (hold) digs and attacks, <b>Use</b> places blocks and uses items — keep your thumb on them and slide to aim. ' +
      '<b>Jump</b> also swims and glides (double-tap to fly in creative). <b>Sneak</b>: tap to toggle, hold for a moment. ' +
      'Tap a hotbar slot to pick it, the ring beside it fires a <b>Flare</b>. Top right: map, journal, chat, bag and pause. ' +
      'In the <b>Flyer</b> the stick is the elevator (pull down = nose up) and wing-warp, the slider on the right is the throttle.</p>';
    ctl.parentNode.insertBefore(s, ctl);
  }
  function applyGfx() { call('st_set_fx_cap', T.gfx ? 1200 : 0); call('st_set_sky_lite', T.gfx ? 1 : 0); }

  // ------------------------------------------------------------------ coach marks (first touch session)
  let coachT = 0;
  function showCoach() {
    if (store.get('tcoach', 0)) return;
    root.classList.add('coach'); coachT = setTimeout(hideCoach, 7000);
  }
  function hideCoach() { if (!root.classList.contains('coach')) return; root.classList.remove('coach'); clearTimeout(coachT); store.set('tcoach', 1); }

  // ------------------------------------------------------------------ main loop (10 Hz; no per-frame DOM work)
  function tick() {
    const s = st();
    if (s.ready && !wasReady) {   // runtime is up: sync controller-mode flag, graphics, sensitivity
      wasReady = true;
      applyGfx(); call('st_touch_sens', 1);
      if (!s.padPlay && !s.dead) play(); else call('st_pad_play', 1);
      showCoach();
    }
    const foreign = s.started ? foreignPanel() : null;
    const chat = !!s.chatOpen;
    const playing = !!(s.started && s.ready && s.padPlay && !s.invOpen && !chat && !s.dead && !s.victoryOpen && !s.gone && !s.modal && !foreign);
    setShown(playing);
    const back = !!(s.ready && (chat || foreign));
    backBtn.classList.toggle('hidden', !back);
    if (flying && shown && !recs.size) { const v = call('st_touch_throttle'); if (typeof v === 'number') paintThr(v); }
  }

  function init() {
    if (!TOUCH) return;
    build();
    root.addEventListener('touchstart', onStart, { passive: false });
    root.addEventListener('touchmove', onMove, { passive: false });
    root.addEventListener('touchend', onEnd, { passive: false });
    root.addEventListener('touchcancel', onEnd, { passive: false });
    // hotbar taps + flare ring (they live in the HUD above the touch layer)
    const hb = $('hotbar');
    hb.addEventListener('touchstart', (e) => {
      e.preventDefault(); audioKick();
      const slot = e.target.closest('.slot'); if (!slot) return;
      const i = [...hb.children].indexOf(slot);
      if (i >= 0) { call('st_select', i); buzz(6); }
    }, { passive: false });
    $('flare').addEventListener('touchstart', (e) => { e.preventDefault(); call('st_touch_btn', 5, 1); buzz(14); }, { passive: false });
    backBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (st().chatOpen) { const ci = $('chatinput'); ci.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); }
      else keyTap('Escape', 'Escape');
    }, { passive: false });
    // Play / Resume: enter touch play (fullscreen, landscape, wake lock) instead of pointer lock
    document.addEventListener('click', (e) => {
      const t = e.target.closest && e.target.closest('#play, #resume, #respawn');
      if (!t) return;
      if (t.id === 'resume') { e.stopPropagation(); e.preventDefault(); sfx('ui_click', 0.6); play(); }
      else if (t.id === 'play') { fullscreen(); wakeOn(); audioKick(true); }
      else { fullscreen(); }
    }, true);
    // no long-press menus, selection, double-tap zoom or pull-to-refresh
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('selectstart', (e) => { if (!e.target.closest || !e.target.closest('input, textarea')) e.preventDefault(); });
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    // compatibility mouse events after a tap must not reach the game (they would mine / place)
    let lastTouch = 0;
    window.addEventListener('touchstart', () => { lastTouch = performance.now(); }, { capture: true, passive: true });
    window.addEventListener('touchend', () => { lastTouch = performance.now(); }, { capture: true, passive: true });
    const eat = (e) => {
      const fromTouch = (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) || performance.now() - lastTouch < 900;
      if (fromTouch && shown) e.stopImmediatePropagation();
    };
    for (const ev of ['mousedown', 'mouseup']) window.addEventListener(ev, eat, true);
    document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
    // background / resume / rotation
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { if (shown) pause(); releaseAll(); }
      else { audioDue = true; if (st().started) wakeOn(); }
    });
    const reflow = () => { releaseAll(); document.documentElement.classList.toggle('portrait', innerHeight > innerWidth); };
    window.addEventListener('resize', reflow); window.addEventListener('orientationchange', reflow); reflow();
    // Flyer HUD: show the flight controls while the instruments are up
    if (window.ST && ST.onPlane) {
      const orig = ST.onPlane;
      ST.onPlane = function (vis, ...rest) {
        orig.call(this, vis, ...rest);
        if (!!vis !== flying) { flying = !!vis; root.classList.toggle('flying', flying); releaseAll(); thrShown = -1; }
      };
    }
    invTouch(); settingsTouch(); howtoTouch();
    setInterval(tick, 100);
  }
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init); else init();
  window.STMobile = { get touch() { return TOUCH; }, play, pause, releaseAll };
})();
