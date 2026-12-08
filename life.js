// Wicklight v3 — life workstream UI (owned by the life workstream). Uses window.WL (wl.js) and window.ST (ui.js).
// Floating sign labels, the sign text editor, and the music bridge (context from C++ + 'tension' events -> STAudio).
(() => {
  'use strict';
  const SIGN_MAX = 40, SLOTS = 12;
  let box = null, editor = null, input = null, count = null, editing = null;
  const slots = [];

  function ensure() {
    if (box) return;
    box = WL.mount('<div id="life-signs" aria-hidden="true"></div>');
    for (let i = 0; i < SLOTS; i++) {
      const el = document.createElement('div'); el.className = 'life-sign'; el.style.display = 'none';
      box.appendChild(el); slots.push({ el, x: -1, y: -1, a: -1, s: -1, vis: false });
    }
    editor = WL.mount('<div id="life-sign-edit" class="modal screen" style="display:none"><div class="card">' +
      '<h2>Sign</h2><p class="sub">Write something for whoever passes by.</p>' +
      '<input type="text" id="life-sign-text" maxlength="' + SIGN_MAX + '" autocomplete="off" spellcheck="false" placeholder="Here lies a very brave torch">' +
      '<div class="life-sign-row"><span id="life-sign-count"></span><span class="life-sign-keys">Enter to save · Esc to cancel</span></div>' +
      '<div class="life-sign-btns"><button class="btn" id="life-sign-cancel">Cancel</button><button class="btn primary" id="life-sign-ok">Save</button></div>' +
      '</div></div>');
    input = editor.querySelector('#life-sign-text'); count = editor.querySelector('#life-sign-count');
    const upd = () => { count.textContent = [...input.value].length + ' / ' + SIGN_MAX; };
    input.addEventListener('input', () => { const cp = [...input.value]; if (cp.length > SIGN_MAX) input.value = cp.slice(0, SIGN_MAX).join(''); upd(); });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); close(true); } else if (e.key === 'Escape') { e.preventDefault(); close(false); }
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    editor.querySelector('#life-sign-ok').onclick = () => close(true);
    editor.querySelector('#life-sign-cancel').onclick = () => close(false);
    editor._upd = upd;
  }

  function relock() {
    const c = document.getElementById('canvas');
    try { const p = c && c.requestPointerLock && c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* needs a gesture; the pause screen covers it */ }
  }
  function close(save) {
    if (!editing) return;
    const { x, y, z } = editing; editing = null;
    if (save) WL.call('st_life_sign', x, y, z, input.value.trim());
    editor.style.display = 'none'; input.blur();
    WL.call('st_capture', 0);
    if (window.STAudio) STAudio.play(save ? 'ui_close' : 'ui_click', undefined, undefined, undefined, 0.5);
    relock();
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let vw = innerWidth, vh = innerHeight;
  addEventListener('resize', () => { vw = innerWidth; vh = innerHeight; });

  // ---------------------------------------------------------------- music bridge
  // C++ (client/life.cpp) sends the context once per second; other modules may emit WL 'tension' (0..1 or {level}).
  let ctxName = 'day', ctxTension = 0, extTension = 0, extAt = 0, sent = '';
  const log = WL.state.musicLog = [];
  function pushMusic() {
    const ext = performance.now() - extAt < 4000 ? extTension : 0;
    const t = Math.max(ctxTension, ext);
    const key = ctxName + ':' + t.toFixed(2);
    if (key === sent) return;
    sent = key; log.push({ t: Math.round(performance.now()), ctx: ctxName, tension: +t.toFixed(2) });
    if (log.length > 200) log.shift();
    WL.state.music = { ctx: ctxName, tension: t };
    if (window.STAudio && STAudio.music) STAudio.music(ctxName, t);
  }
  WL.on('tension', (d) => { const v = typeof d === 'number' ? d : (d && +d.level) || 0; extTension = Math.max(0, Math.min(1, v)); extAt = performance.now(); pushMusic(); });
  setInterval(() => { if (extAt && performance.now() - extAt > 4000 && extTension) { extTension = 0; pushMusic(); } }, 1000);

  window.WLLife = {
    signText(i, text) { ensure(); const s = slots[i]; if (s) s.el.innerHTML = esc(text); },
    signPos(i, x, y, a, sc) {
      ensure(); const s = slots[i]; if (!s) return;
      if (!s.vis) { s.vis = true; s.el.style.display = ''; }
      const px = Math.round(x * vw), py = Math.round(y * vh), aa = Math.round(a * 20) / 20, ss = Math.round(sc * 40) / 40;
      if (px !== s.x || py !== s.y || ss !== s.s) { s.x = px; s.y = py; s.s = ss; s.el.style.transform = 'translate3d(' + px + 'px,' + py + 'px,0) translate(-50%,-100%) scale(' + ss + ')'; }
      if (aa !== s.a) { s.a = aa; s.el.style.opacity = aa; }
    },
    signHideFrom(n) { ensure(); for (let i = n; i < SLOTS; i++) { const s = slots[i]; if (s.vis) { s.vis = false; s.el.style.display = 'none'; } } },
    editSign(x, y, z, text) {
      ensure(); editing = { x, y, z };
      WL.call('st_capture', 1);
      if (document.pointerLockElement) document.exitPointerLock();
      editor.style.display = ''; input.value = text || ''; editor._upd();
      if (window.STAudio) STAudio.play('ui_open', undefined, undefined, undefined, 0.5);
      setTimeout(() => { input.focus(); input.select(); }, 0);
    },
    editing() { return !!editing; },
    music(ctx, t) { ctxName = String(ctx); ctxTension = Math.max(0, Math.min(1, +t || 0)); pushMusic(); },
  };
})();
