// Wicklight v3 — light workstream UI (owned by the light workstream). Uses window.WL (wl.js) and window.ST (ui.js).
//   · Map screen (M / controller d-pad up): explored terrain from the client's surface cache, lit-beacon sanctuaries and
//     links, players, the Sunspire, discovered shrines, seen Gloom Nests, POIs from other workstreams, "Reclaimed: N%".
//   · Gloom Tide HUD strip (wave n/3, remaining, target fuel) + tension for the music.
//   · Sanctuary glyph next to the Lumen bar while you stand inside a lit beacon's radius.
(() => {
  'use strict';
  if (!window.WL) return;
  const TEST = /[?&]test\b/.test(location.search);
  const $ = (id) => document.getElementById(id);
  const SHIRTS = ['#d94038', '#3873d9', '#40b34d', '#e6b333', '#994dcc', '#33bfbf', '#f2802f', '#d9d9d9'];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sfx = (n, v) => { try { if (window.STAudio) STAudio.play(n, NaN, NaN, NaN, v || 0.5, 1); } catch (e) { /* */ } };
  const fmtPct = (p) => (p < 1 ? p.toFixed(2) : p < 10 ? p.toFixed(1) : p.toFixed(0)) + '%';

  // ------------------------------------------------------------------ DOM
  WL.mount(`
<div id="lmap" class="lmap hidden">
  <canvas id="lmapCv"></canvas>
  <div class="lmap-head">
    <div class="lmap-title"><h2>The Map</h2><span id="lmapSub">Explored land</span></div>
    <div class="lmap-rec"><span class="lbl">Reclaimed</span><b id="lmapRec">0%</b><div class="lmap-recbar"><i id="lmapRecBar"></i></div><span class="sm" id="lmapRecSub">of the land within 1 km of the Sunspire</span></div>
  </div>
  <div class="lmap-legend">
    <span><i class="lg beacon"></i>Lit beacon · sanctuary</span>
    <span><i class="lg cold"></i>Cold beacon</span>
    <span><i class="lg link"></i>Beacon link</span>
    <span><i class="lg me"></i>You</span>
    <span><i class="lg ally"></i>Friends</span>
    <span><i class="lg spire"></i>Sunspire</span>
    <span><i class="lg shrine"></i>Shrine</span>
    <span><i class="lg nest"></i>Gloom Nest</span>
  </div>
  <div class="lmap-foot"><span id="lmapCoord"></span><span class="keys"><kbd>Drag</kbd> pan · <kbd>Wheel</kbd> zoom · <kbd>C</kbd> centre · <kbd>M</kbd> / <kbd>Esc</kbd> close</span></div>
  <button class="close-x" id="lmapClose" title="Close (M)">✕</button>
</div>`);
  WL.mount(`
<div id="ltide" class="ltide off">
  <div class="lt-icon"></div>
  <div class="lt-body"><div class="lt-title" id="ltTitle">Gloom Tide</div><div class="lt-detail" id="ltDetail"></div>
    <div class="lt-bar"><i id="ltFuel"></i></div></div>
  <div class="lt-waves" id="ltWaves"><i></i><i></i><i></i></div>
</div>`);
  const sanct = document.createElement('div');
  sanct.id = 'lsanct'; sanct.className = 'lsanct'; sanct.title = 'Sanctuary: a lit beacon keeps the Gloom away and your Lumen up';
  function placeSanct() { const l = document.querySelector('.lumen'); if (l && sanct.parentNode !== l) l.insertBefore(sanct, l.firstChild); }
  placeSanct();

  // ------------------------------------------------------------------ sanctuary + tide HUD
  WL.on('light_sanct', (on) => { placeSanct(); sanct.classList.toggle('on', !!on); });

  let tideHideT = 0;
  WL.on('light_tide', (t) => {
    const el = $('ltide');
    if (!t || !t.phase) { el.classList.add('off'); return; }
    clearTimeout(tideHideT);
    el.classList.remove('off');
    el.className = 'ltide p' + t.phase;
    const fuel = Math.max(0, Math.min(100, Math.round(t.fuel)));
    $('ltFuel').style.transform = 'scaleX(' + (fuel / 100) + ')';
    const where = Math.round(t.x) + ', ' + Math.round(t.z);
    const waves = $('ltWaves').children;
    for (let i = 0; i < 3; i++) waves[i].className = i < t.wave - (t.phase === 2 ? 1 : 0) ? 'done' : (i === t.wave - 1 && t.phase === 2 ? 'now' : '');
    if (t.phase === 1) {
      const s = Math.max(0, Math.round(t.countdown));
      $('ltTitle').textContent = 'The Gloom gathers';
      $('ltDetail').textContent = 'Tide at nightfall (' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ') · beacon ' + where + ' · ' + fuel + '%';
    } else if (t.phase === 2) {
      $('ltTitle').textContent = 'Gloom Tide · wave ' + Math.max(1, t.wave) + ' of ' + (t.waves || 3);
      $('ltDetail').textContent = (t.remaining ? t.remaining + ' creature' + (t.remaining === 1 ? '' : 's') + ' remain' : 'the next wave gathers…') + ' · beacon ' + fuel + '%';
    } else if (t.phase === 3) {
      $('ltTitle').textContent = 'Tide repelled'; $('ltDetail').textContent = 'The beacon at ' + where + ' holds.';
      tideHideT = setTimeout(() => el.classList.add('off'), 7000);
    } else if (t.phase === 4) {
      $('ltTitle').textContent = 'The beacon has fallen'; $('ltDetail').textContent = 'Relight it before the Gloom spreads.';
      tideHideT = setTimeout(() => el.classList.add('off'), 7000);
    }
  });

  // ------------------------------------------------------------------ POIs from other workstreams
  const pois = new Map();
  WL.on('poi', (p) => { if (p && p.id != null) { if (p.remove) pois.delete(p.id); else pois.set(p.id, p); } });

  // ------------------------------------------------------------------ map
  const cv = $('lmapCv'), ctx = cv.getContext('2d');
  const terr = document.createElement('canvas'), tctx = terr.getContext('2d');
  let open = false, wasLocked = false, cx = 0, cz = 0, zoom = 2, follow = true, info = null;
  let dpr = 1, W = 0, H = 0, lastTerr = 0, terrKey = '', drag = null, hover = null, raf = 0, lastDraw = 0;
  const ZOOMS = [0.25, 0.5, 1, 2, 3, 4, 6, 8];   // screen px per block
  const ready = () => !!(window.Module && Module.ccall && Module.HEAPU8);

  function fetchInfo() {
    try { info = JSON.parse(Module.ccall('st_light_map_info', 'string', [], [])); } catch (e) { info = null; }
  }
  function resize() {
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    W = Math.round(cv.clientWidth * dpr); H = Math.round(cv.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; terrKey = ''; }
  }
  function ppb() { return ZOOMS[zoom] * dpr; }
  function toScreen(x, z) { const k = ppb(); return [W / 2 + (x - cx) * k, H / 2 + (z - cz) * k]; }
  function toWorld(sx, sy) { const k = ppb(); return [cx + (sx - W / 2) / k, cz + (sy - H / 2) / k]; }

  function renderTerrain(now) {
    const k = ppb();
    const key = cx.toFixed(1) + ',' + cz.toFixed(1) + ',' + zoom + ',' + W + 'x' + H;
    if (key === terrKey && now - lastTerr < 1000) return;
    terrKey = key; lastTerr = now;
    let bpp, w, h;
    if (k >= 1) { bpp = 1; w = Math.ceil(W / k) + 2; h = Math.ceil(H / k) + 2; }
    else { bpp = 1 / k; w = W; h = H; }
    // snap the sample grid to whole blocks so panning does not shimmer
    const ox = bpp === 1 ? Math.floor(cx) + 0.5 : cx, oz = bpp === 1 ? Math.floor(cz) + 0.5 : cz;
    let ptr;
    try { ptr = Module.ccall('st_light_map_render', 'number', ['number', 'number', 'number', 'number', 'number'], [ox, oz, bpp, w, h]); } catch (e) { return; }
    const data = new Uint8ClampedArray(Module.HEAPU8.buffer, ptr, w * h * 4);
    if (terr.width !== w || terr.height !== h) { terr.width = w; terr.height = h; }
    tctx.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
    terr._ox = ox; terr._oz = oz; terr._bpp = bpp;
  }

  function drawTerrain() {
    ctx.fillStyle = '#0a0b12'; ctx.fillRect(0, 0, W, H);
    if (!terr.width) return;
    const k = ppb(), bpp = terr._bpp;
    // the image's centre block maps to (terr._ox, terr._oz)
    const iw = terr.width * bpp * k, ih = terr.height * bpp * k;
    const [sx, sy] = toScreen(terr._ox, terr._oz);
    ctx.imageSmoothingEnabled = k < 1;
    ctx.drawImage(terr, sx - iw / 2, sy - ih / 2, iw, ih);
    // vignette for depth
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  function diamond(x, y, r, fill, stroke) {
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.2 * dpr; ctx.stroke(); }
  }
  function label(text, x, y, color, size) {
    ctx.font = `600 ${Math.round((size || 11) * dpr)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.lineWidth = 3 * dpr; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = color || '#f1ebde'; ctx.fillText(text, x, y);
  }

  function drawOverlay(now) {
    if (!info) return;
    const k = ppb(), t = now / 1000;
    const R = 24 * k;
    const B = info.beacons || [];
    // sanctuaries
    for (const b of B) {
      const [x, y] = toScreen(b[0] + 0.5, b[2] + 0.5);
      if (x < -R - 40 || y < -R - 40 || x > W + R + 40 || y > H + R + 40) continue;
      const lit = b[4] & 1, target = b[4] & 4;
      if (lit) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, 'rgba(255,214,130,0.30)'); g.addColorStop(0.75, 'rgba(255,190,90,0.16)'); g.addColorStop(1, 'rgba(255,190,90,0.05)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, 6.2832); ctx.fill();
        ctx.strokeStyle = target ? `rgba(190,120,255,${0.6 + 0.35 * Math.sin(t * 5)})` : 'rgba(255,207,122,0.75)';
        ctx.lineWidth = (target ? 2.5 : 1.4) * dpr; ctx.setLineDash([]); ctx.stroke();
      }
    }
    // links
    ctx.setLineDash([6 * dpr, 5 * dpr]); ctx.lineDashOffset = -t * 12 * dpr;
    ctx.strokeStyle = 'rgba(255,220,150,0.7)'; ctx.lineWidth = 1.6 * dpr;
    for (const l of info.links || []) {
      const a = B[l[0]], b = B[l[1]]; if (!a || !b) continue;
      const [x1, y1] = toScreen(a[0] + 0.5, a[2] + 0.5), [x2, y2] = toScreen(b[0] + 0.5, b[2] + 0.5);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.setLineDash([]);
    // beacon icons
    for (const b of B) {
      const [x, y] = toScreen(b[0] + 0.5, b[2] + 0.5);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const lit = b[4] & 1, r = 6 * dpr;
      if (lit) {
        ctx.fillStyle = 'rgba(255,200,110,0.35)'; ctx.beginPath(); ctx.arc(x, y, r * (1.9 + 0.15 * Math.sin(t * 4 + b[0])), 0, 6.2832); ctx.fill();
        diamond(x, y, r, '#ffe3a0', '#5a3a0c');
      } else diamond(x, y, r * 0.85, '#5d5850', '#1a1814');
      if (zoom >= 3 || (hover && Math.hypot(hover[0] - x, hover[1] - y) < 14 * dpr)) {
        const bw = 26 * dpr, bh = 3 * dpr;
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - bw / 2, y + r + 3 * dpr, bw, bh);
        ctx.fillStyle = b[3] < 15 ? '#ff6b3d' : '#ffcf7a'; ctx.fillRect(x - bw / 2, y + r + 3 * dpr, bw * b[3] / 100, bh);
      }
    }
    // nests
    for (const n of info.nests || []) {
      const [x, y] = toScreen(n[0] + 0.5, n[1] + 0.5), r = 6 * dpr;
      ctx.fillStyle = `rgba(170,70,255,${0.25 + 0.15 * Math.sin(t * 2.2 + n[0])})`; ctx.beginPath(); ctx.arc(x, y, r * 2.1, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#2a0f38'; ctx.strokeStyle = '#c98cff'; ctx.lineWidth = 1.4 * dpr;
      ctx.beginPath();
      for (let i = 0; i < 12; i++) { const a = i / 12 * 6.2832, rr = i & 1 ? r * 0.55 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // shrines (discovered) and the Sunspire
    const SH = [['Mossdeep Shrine', '#8fe08a'], ['Crystal Shrine', '#b79bff'], ['Molten Shrine', '#ff8a4a']];
    (info.shrines || []).forEach((s, i) => {
      if (!s[3] && !s[2]) return;
      const [x, y] = toScreen(s[0] + 0.5, s[1] + 0.5), r = 7 * dpr;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fillStyle = s[2] ? SH[i][1] : 'rgba(20,20,28,0.9)'; ctx.fill();
      ctx.strokeStyle = SH[i][1]; ctx.lineWidth = 2 * dpr; ctx.stroke();
      label(SH[i][0] + (s[2] ? ' · lit' : ''), x, y + r + 3 * dpr, SH[i][1], 10.5);
    });
    if (info.spawn) {
      const [x, y] = toScreen(info.spawn[0] + 0.5, info.spawn[1] + 0.5), r = 8 * dpr;
      ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.3);
      ctx.beginPath();
      for (let i = 0; i < 16; i++) { const a = i / 16 * 6.2832, rr = i & 1 ? r * 0.45 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      ctx.closePath(); ctx.fillStyle = '#fff1c4'; ctx.fill(); ctx.strokeStyle = '#7a4a10'; ctx.lineWidth = 1.2 * dpr; ctx.stroke();
      ctx.restore();
      label('Sunspire', x, y + r + 3 * dpr, '#ffcf7a', 10.5);
    }
    // POIs other workstreams emitted
    for (const p of pois.values()) {
      const [x, y] = toScreen(p.x, p.z);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const col = p.color || (p.kind === 'cache' ? '#e7c46a' : p.kind === 'lore' ? '#9fd4ff' : p.kind === 'hangar' ? '#9fe08a' : '#e0d6c4');
      ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 1.2 * dpr;
      ctx.fillRect(x - 4 * dpr, y - 4 * dpr, 8 * dpr, 8 * dpr); ctx.strokeRect(x - 4 * dpr, y - 4 * dpr, 8 * dpr, 8 * dpr);
      if (p.label && zoom >= 2) label(p.label, x, y + 6 * dpr, col, 10);
    }
    // tide target
    if (info.tide && (info.tide.phase === 1 || info.tide.phase === 2)) {
      const [x, y] = toScreen(info.tide.x + 0.5, info.tide.z + 0.5);
      const rr = (12 + 6 * Math.sin(t * 6)) * dpr;
      ctx.strokeStyle = 'rgba(200,120,255,0.9)'; ctx.lineWidth = 2 * dpr;
      ctx.beginPath(); ctx.arc(x, y, rr, 0, 6.2832); ctx.stroke();
      label(info.tide.phase === 2 ? 'Gloom Tide!' : 'Tide target', x, y - rr - 16 * dpr, '#d6a8ff', 11);
    }
    // friends
    for (const p of info.players || []) {
      const [x, y] = toScreen(p.x, p.z), r = 5 * dpr;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fillStyle = SHIRTS[p.c & 7]; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * dpr; ctx.stroke();
      label(p.n + (p.plane ? ' ✈' : ''), x, y + r + 3 * dpr, '#fff', 10.5);
    }
    // you
    {
      const me = info.me, [x, y] = toScreen(me.x, me.z), r = 9 * dpr;
      ctx.save(); ctx.translate(x, y); ctx.rotate(-me.yaw);
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.7, r * 0.75); ctx.lineTo(0, r * 0.35); ctx.lineTo(-r * 0.7, r * 0.75); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(255,220,150,0.9)'; ctx.shadowBlur = 10 * dpr; ctx.fill();
      ctx.shadowBlur = 0; ctx.strokeStyle = '#3a2508'; ctx.lineWidth = 1.5 * dpr; ctx.stroke();
      ctx.restore();
    }
    // north + scale
    ctx.fillStyle = 'rgba(255,240,210,0.85)'; ctx.font = `700 ${Math.round(12 * dpr)}px Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', W - 34 * dpr, 92 * dpr);
    ctx.beginPath(); ctx.moveTo(W - 34 * dpr, 70 * dpr); ctx.lineTo(W - 29 * dpr, 82 * dpr); ctx.lineTo(W - 39 * dpr, 82 * dpr); ctx.closePath(); ctx.fill();
    const blocks = [16, 32, 64, 128, 256, 512].find((b) => b * k > 70 * dpr) || 512;
    const sx = 24 * dpr, sy = H - 46 * dpr;
    ctx.strokeStyle = 'rgba(255,240,210,0.8)'; ctx.lineWidth = 2 * dpr;
    ctx.beginPath(); ctx.moveTo(sx, sy - 4 * dpr); ctx.lineTo(sx, sy); ctx.lineTo(sx + blocks * k, sy); ctx.lineTo(sx + blocks * k, sy - 4 * dpr); ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.font = `600 ${Math.round(10.5 * dpr)}px system-ui, sans-serif`;
    ctx.fillText(blocks + ' m', sx + 2 * dpr, sy - 6 * dpr);
  }

  function updateHeader() {
    if (!info) return;
    const r = info.reclaimed || 0;
    $('lmapRec').textContent = fmtPct(r);
    $('lmapRecBar').style.transform = 'scaleX(' + Math.min(1, r / 100) + ')';
    const lit = (info.beacons || []).filter((b) => b[4] & 1).length;
    $('lmapSub').textContent = lit + ' lit beacon' + (lit === 1 ? '' : 's') + ' · ' + (info.links || []).length + ' link' + ((info.links || []).length === 1 ? '' : 's') +
      ' · ' + (info.nests || []).length + ' known nest' + ((info.nests || []).length === 1 ? '' : 's');
  }

  function frame(now) {
    raf = 0;
    if (!open) return;
    raf = requestAnimationFrame(frame);
    if (now - lastDraw < 45) return;   // ~20 fps is plenty for a map
    const death = $('death');
    if (death && !death.classList.contains('hidden')) { closeMap(); return; }
    lastDraw = now;
    resize();
    fetchInfo();
    if (follow && info) { cx = info.me.x; cz = info.me.z; }
    renderTerrain(now);
    drawTerrain();
    drawOverlay(now);
    updateHeader();
    if (hover) {
      const [wx, wz] = toWorld(hover[0], hover[1]);
      $('lmapCoord').textContent = 'X ' + Math.floor(wx) + '  Z ' + Math.floor(wz);
    } else if (info) $('lmapCoord').textContent = 'You: X ' + Math.floor(info.me.x) + '  Z ' + Math.floor(info.me.z);
  }

  function openMap() {
    if (open || !ready()) return;
    open = true; follow = true; terrKey = '';
    wasLocked = !!document.pointerLockElement;
    WL.call('st_capture', 1);
    WL.call('st_light_map_opened', 1);
    if (document.pointerLockElement) document.exitPointerLock();
    $('lmap').classList.remove('hidden');
    sfx('ui_open', 0.5);
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function closeMap() {
    if (!open) return;
    open = false;
    $('lmap').classList.add('hidden');
    WL.call('st_light_map_opened', 0);
    WL.call('st_capture', 0);
    sfx('ui_close', 0.5);
    if (wasLocked && !TEST) { try { const c = $('canvas'); const p = c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* */ } }
  }
  WL.on('light_map_toggle', () => (open ? closeMap() : openMap()));
  WL.state.openMap = openMap;

  // keys while the map is open: swallow everything (the game and ui.js must not react), handle our own
  window.addEventListener('keydown', (e) => {
    if (!open) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'KeyM' || e.code === 'Escape') closeMap();
    else if (e.code === 'KeyC') { follow = true; terrKey = ''; }
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') { zoom = Math.min(ZOOMS.length - 1, zoom + 1); terrKey = ''; }
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') { zoom = Math.max(0, zoom - 1); terrKey = ''; }
    else if (/^(KeyW|KeyA|KeyS|KeyD|Arrow)/.test(e.code)) {
      const s = 48 / ZOOMS[zoom]; follow = false;
      if (e.code === 'KeyW' || e.code === 'ArrowUp') cz -= s;
      if (e.code === 'KeyS' || e.code === 'ArrowDown') cz += s;
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') cx -= s;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') cx += s;
    }
  }, true);
  window.addEventListener('keyup', (e) => { if (open) e.stopImmediatePropagation(); }, true);
  cv.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY, cx, cz]; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    const r = cv.getBoundingClientRect();
    hover = [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr];
    if (!drag) return;
    const k = ZOOMS[zoom];
    cx = drag[2] - (e.clientX - drag[0]) / k; cz = drag[3] - (e.clientY - drag[1]) / k;
    if (Math.abs(e.clientX - drag[0]) + Math.abs(e.clientY - drag[1]) > 3) follow = false;
  });
  cv.addEventListener('pointerup', () => { drag = null; });
  cv.addEventListener('pointerleave', () => { hover = null; });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) * dpr, my = (e.clientY - r.top) * dpr;
    const before = toWorld(mx, my);
    zoom = Math.max(0, Math.min(ZOOMS.length - 1, zoom + (e.deltaY < 0 ? 1 : -1)));
    const after = toWorld(mx, my);
    if (!follow) { cx += before[0] - after[0]; cz += before[1] - after[1]; }
    terrKey = '';
  }, { passive: false });
  $('lmapClose').onclick = closeMap;
})();
