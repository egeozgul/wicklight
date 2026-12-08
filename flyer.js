// Wicklight v3 — flyer workstream UI (owned by the flyer workstream). Uses window.WL (wl.js) and window.STUI (ui.js).
// Flight school card, crash / ditch tip card, stall warning, ring-race strip, and the Hangar panel
// (upgrades, paint, missions board, race leaderboard).
(() => {
  'use strict';
  if (!window.WL) return;
  const TEST = new URLSearchParams(location.search).has('test');
  const PAINTS = [
    ['Barnstormer Red', '#bd2b21'], ['Night Blue', '#26366b'], ['Ember', '#e06b1f'],
    ['Dawn Gold', '#edbf57'], ['Hollow Violet', '#663f94'], ['Seafoam', '#85d1b8'],
  ];
  const UP_ICON_ITEM = [256 + 31, 256 + 32, 256 + 33, 256 + 34, 256 + 35];   // I_ENGINE_KIT .. I_SECOND_SEAT
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (ms) => { const s = ms / 1000; const m = Math.floor(s / 60); return m + ':' + (s - m * 60).toFixed(1).padStart(4, '0'); };
  const icon = (id) => (window.STUI && STUI.icon ? STUI.icon(id) : 'none');
  const sfx = (n, v) => { try { if (window.STAudio && STAudio.play) STAudio.play(n, NaN, 0, 0, v || 0.5, 1); } catch (e) { /* */ } };

  // ------------------------------------------------------------------ DOM
  const school = WL.mount(`<div id="flSchool" class="fl-card off">
      <div class="fl-sh"><span class="fl-tag">Flight school</span><span id="flSchStep"></span></div>
      <div class="fl-dots" id="flSchDots"><i></i><i></i><i></i><i></i><i></i></div>
      <div class="fl-st" id="flSchTitle"></div><div class="fl-sx" id="flSchText"></div><div class="fl-live" id="flSchLive"></div></div>`);
  const tip = WL.mount(`<div id="flTip" class="fl-card off"><div class="fl-tt" id="flTipTitle"></div><div class="fl-sx" id="flTipText"></div></div>`);
  const warn = WL.mount(`<div id="flWarn" class="off"></div>`);
  const race = WL.mount(`<div id="flRace" class="off"><span class="fl-rl">RING</span><b id="flRaceRing">1/10</b><span class="fl-rt" id="flRaceT">0:00.0</span><span id="flRaceD"></span></div>`);
  const panel = WL.mount(`<div id="flHangar" class="screen hidden"><div class="card fl-hcard">
      <div class="fl-hhead"><div><h2>Hangar</h2><div class="sub">Spruce, muslin and a little lumite. Fit her out, take a job, race the rings.</div></div>
        <button class="fl-x" id="flClose" title="Close (Esc)">&times;</button></div>
      <div class="fl-cols">
        <section><div class="lbl">Upgrades</div><div id="flUps"></div>
          <div class="lbl">Paint</div><div id="flPaint" class="fl-paint"></div></section>
        <section><div class="lbl">Missions board</div><div id="flMissions"></div>
          <div class="lbl">Ring race &middot; top 10</div><div id="flBoard"></div><div id="flCourse" class="fl-note"></div></section>
      </div></div></div>`);
  const $ = (id) => document.getElementById(id);

  // ------------------------------------------------------------------ flight school
  WL.on('flyer_school', (d) => {
    if (!d || d.off || d.done || d.pause) {
      school.classList.add('off');
      if (d && d.done) { school.classList.add('done'); }
      return;
    }
    school.classList.remove('off', 'done');
    $('flSchStep').textContent = 'Step ' + (d.step + 1) + ' of ' + d.n;
    const dots = $('flSchDots').children;
    for (let i = 0; i < dots.length; i++) dots[i].className = i < d.step ? 'ok' : i === d.step ? 'on' : '';
    if ($('flSchTitle').textContent !== d.title) {
      $('flSchTitle').textContent = d.title; $('flSchText').textContent = d.text;
      school.classList.remove('pop'); void school.offsetWidth; school.classList.add('pop');
    }
    $('flSchLive').textContent = d.live || '';
  });

  // ------------------------------------------------------------------ tips (crash / ditch / hard landing)
  let tipTimer = 0;
  WL.on('flyer_tip', (d) => {
    if (!d) return;
    $('flTipTitle').textContent = d.title || 'Tip';
    $('flTipText').textContent = d.text || '';
    tip.classList.remove('off'); tip.classList.remove('pop'); void tip.offsetWidth; tip.classList.add('pop');
    clearTimeout(tipTimer); tipTimer = setTimeout(() => tip.classList.add('off'), 10000);
  });

  // ------------------------------------------------------------------ stall warning
  WL.on('flyer_warn', (d) => {
    const l = d && d.level | 0;
    warn.className = l === 2 ? 'stall' : l === 1 ? 'near' : 'off';
    warn.textContent = l === 2 ? 'STALLED - lower the nose' : l === 1 ? 'Stall warning - ease forward (' + (d.v || 0).toFixed(1) + ' m/s)' : '';
  });

  // ------------------------------------------------------------------ race strip
  let raceHide = 0;
  WL.on('flyer_race', (d) => {
    if (!d) return;
    if (d.on) {
      clearTimeout(raceHide);
      race.classList.remove('off', 'fin');
      $('flRaceRing').textContent = d.next + '/' + d.n;
      $('flRaceT').textContent = fmt(d.t * 1000);
      $('flRaceD').textContent = d.dist + ' m' + (Math.abs(d.dy) >= 3 ? (d.dy > 0 ? '  ▲' : '  ▼') + Math.abs(d.dy) : '');
    } else if (d.finished) {
      race.classList.add('fin'); $('flRaceRing').textContent = 'FINISH'; $('flRaceT').textContent = fmt(d.finished); $('flRaceD').textContent = '';
      raceHide = setTimeout(() => race.classList.add('off'), 6000);
    } else race.classList.add('off');
  });

  // ------------------------------------------------------------------ hangar panel
  let open = false, data = null;
  function render() {
    if (!data) return;
    const d = data;
    let h = '';
    for (let i = 0; i < 5; i++) {
      const has = (d.up >> i) & 1;
      const kit = d.kits.find((k) => k.bit === i);
      h += '<div class="fl-up' + (has ? ' has' : '') + '"><span class="ico" style="background-image:' + icon(UP_ICON_ITEM[i]) + '"></span>' +
        '<div class="fl-ut"><b>' + esc(d.names[i]) + '</b><small>' + esc(d.desc[i]) + '</small></div>' +
        (has ? '<span class="fl-st ok">Installed</span>'
          : kit ? '<button class="btn fl-ib" data-slot="' + kit.slot + '">Install</button>'
            : '<span class="fl-st">Kit needed</span>') + '</div>';
    }
    $('flUps').innerHTML = h;
    $('flUps').querySelectorAll('button[data-slot]').forEach((b) => { b.onclick = () => { WL.call('st_flyer_install', +b.dataset.slot); b.disabled = true; sfx('craft', 0.5); }; });
    const p = d.paint >= 0 && d.paint < 6 ? PAINTS[d.paint] : null;
    $('flPaint').innerHTML = '<span class="fl-sw" style="background:' + (p ? p[1] : '#e9dcbc') + '"></span><div><b>' + esc(d.paintName) +
      '</b><small>Paints are earned with achievements. Choose yours in the Journal (J).</small></div><div class="fl-pal">' +
      PAINTS.map((q, i) => '<i title="' + q[0] + '" class="' + (i === d.paint ? 'on' : '') + '" style="background:' + q[1] + '"></i>').join('') + '</div>';
    let m = '';
    if (!d.missions.length) m = '<div class="fl-empty">No jobs right now. Low beacons far from a Hangar and friends stranded in the dark show up here.</div>';
    for (const x of d.missions) {
      const fuel = x.kind === 0;
      m += '<div class="fl-m ' + (fuel ? 'fuel' : 'rescue') + '"><div class="fl-mt"><b>' + esc(x.label) + '</b><small>' +
        (fuel ? 'Beacon at ' + x.pct + '% &middot; deliver ' + x.need + ' Fuel Crates (' + x.done + '/' + x.need + ') &middot; ' + x.dist + ' m away'
          : (x.mine ? 'That is you. Hold on: a pilot can land beside you.' : 'Lumen ' + x.pct + ' &middot; land within 12 blocks of them &middot; ' + x.dist + ' m away')) +
        '</small></div>' + (fuel ? '<button class="btn fl-ab' + (x.accepted ? ' on' : '') + '" data-i="' + x.i + '">' + (x.accepted ? 'Tracking' : 'Take the job') + '</button>' : '<span class="fl-st warn">Urgent</span>') + '</div>';
    }
    if (d.crates === 0 && d.missions.some((x) => x.kind === 0)) m += '<div class="fl-note">Fuel Crates: 4 Lumite + 2 Planks at the crafting panel. More than one needs a Cargo Rack.</div>';
    $('flMissions').innerHTML = m;
    $('flMissions').querySelectorAll('button[data-i]').forEach((b) => { b.onclick = () => { WL.call('st_flyer_accept', +b.dataset.i); sfx('ui_click', 0.5); }; });
    let t = '<table class="fl-board">';
    if (!d.board.length) t += '<tr><td class="fl-empty">No times yet. Fly through the green start ring to begin.</td></tr>';
    d.board.forEach((e, i) => { t += '<tr><td class="r">' + (i + 1) + '</td><td>' + esc(e.name) + '</td><td class="t">' + fmt(e.ms) + '</td></tr>'; });
    $('flBoard').innerHTML = t + '</table>';
    $('flCourse').textContent = d.course.rings ? d.course.rings + ' rings, ' + d.course.len + ' m loop above the land around the Sunspire. The timer starts at the green ring.' : '';
  }
  function show(on) {
    if (open === on) return;
    open = on;
    panel.classList.toggle('hidden', !on);
    document.body.classList.toggle('fl-panel', on);
    WL.call('st_capture', on ? 1 : 0);
    WL.call('st_flyer_panel', on ? 1 : 0);
    sfx(on ? 'ui_open' : 'ui_close', 0.5);
    if (on) { if (document.pointerLockElement) document.exitPointerLock(); }
    else if (!TEST) { try { const c = document.getElementById('canvas'); const r = c.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* */ } }
  }
  WL.on('flyer_hangar', (d) => { data = d; render(); });
  WL.on('flyer_hangar_open', () => { show(true); render(); });
  $('flClose').onclick = () => show(false);
  panel.addEventListener('pointerdown', (e) => { if (e.target === panel) show(false); });
  window.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.code === 'Escape' || e.code === 'KeyE') { e.preventDefault(); e.stopImmediatePropagation(); show(false); }
  }, true);
  // controller: B closes the panel (polled; the game ignores the pad while input is captured)
  setInterval(() => {
    if (!open || !navigator.getGamepads) return;
    for (const g of navigator.getGamepads()) if (g && g.buttons[1] && g.buttons[1].pressed) { show(false); break; }
  }, 120);
  window.FlyerUI = { show, get open() { return open; } };
})();
