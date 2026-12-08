// Wicklight v3 — world workstream UI (owned by the world workstream). Uses window.WL (wl.js) and window.ST (ui.js).
// Lore entries (WL_LORE), the lore reading card, the Lamplighter dialog/trade card and the guardian boss bar.
(() => {
  'use strict';

  // ------------------------------------------------------------------ lore (index = bit in WL.state.lore; 28 entries)
  window.WL_LORE = [
    { title: 'The First Wick', text: 'Before the long nights there was a lamp in the sky, and it needed tending like any other. Those who tended it called themselves the Lamplighters.' },
    { title: 'The Oath of Wicks', text: 'We trim, we fill, we kindle. We do not ask whose house the light falls on.' },
    { title: 'A Camp Ledger', text: 'Day four. Oil low, spirits lower. Torvin swears he saw the old sun in a puddle last night. We let him keep the watch.' },
    { title: 'The Three Wells of Light', text: 'The sun drank from three wells beneath the world: the green well of Mossdeep, the bright well of the Crystal Veins, the red well of the Molten Root. We built shrines over each.' },
    { title: 'The Dimming', text: 'It did not go out at once. Every evening came a breath earlier. Every dawn arrived a little more tired. We counted, and stopped counting.' },
    { title: 'Scratched in a Hull', text: 'If you find this, the sea took the rest of us. The cache is dry. Take what you need. Light something.' },
    { title: 'What the Gloom Is', text: 'The Gloom is not darkness. Darkness is only absence. The Gloom is hungry, and it learned our names.' },
    { title: 'On Gloomlings', text: 'They are small and they are many and they hate a clean flame. Sunlight unmakes them. A flare sends them scattering like spilled ink.' },
    { title: 'The Wardens', text: 'Each shrine was given a keeper woven from the well it guards: bark and moss, crystal, slag and fire. They were meant to protect the light. They forgot whose light it was.' },
    { title: 'The Moss Warden', text: 'Old bark grows hard in the dark. Our blades turned on it until Mira set torches around its feet. In the light its skin went soft as wet leaves.' },
    { title: 'The Crystal Mirror', text: 'Do not throw light at the Mirror. It loves light. It will hold it, admire it, and give it back to you sharpened.' },
    { title: 'The Molten Colossus', text: 'It is slow and it knows it. Watch the ground. Where the stone begins to glow, do not be.' },
    { title: 'Lumen', text: 'The old sun lives on in us in small amounts. We called it Lumen. Darkness drinks it. Lanterns, wisps and sunbloom give it back.' },
    { title: 'The Wisps', text: 'Some say wisps are crumbs of the fallen sun. Some say they are Lamplighters who did not want to stop working. Both are kind thoughts.' },
    { title: 'Sky Islands', text: 'When the sun dimmed, the earth reached for it. Pieces of the hills tore loose and rose, and they are rising still, very slowly.' },
    { title: 'A Map Maker’s Note', text: 'I marked every cache we left. A map is only a promise that someone was here before you and thought of you.' },
    { title: 'The Sunspire', text: 'We raised the Spire on the last hill that still caught morning. From its top, the first Lamplighter could touch the lamp. Now it touches only cloud.' },
    { title: 'The Dawn Altar', text: 'Light all three wells and the Spire will remember the shape of morning. It cannot hold it forever. Nothing can. That is why there are Lamplighters.' },
    { title: 'Cycles', text: 'Every dawn we win, the Night returns a little stronger. We did not lose the sun once. We lose it again and again, and we take it back again and again.' },
    { title: 'Beneath the Wells', text: 'Under the three wells is a fourth place that is not a well. Things flow into it, not out. The miners called it the Hollow.' },
    { title: 'The Seal', text: 'We sealed the Hollow with stone cut from its own walls. The seal holds through the first Night. After that it only remembers that it was meant to hold.' },
    { title: 'Voidshard', text: 'In the Hollow the stone grows crystals that give no light. Hold one to a candle and the flame leans toward it, as if listening.' },
    { title: 'The First Lamplighter', text: 'She carried a piece of the sun down into the Hollow to close it from inside. The light went out. The Hollow did not close.' },
    { title: 'The Hollow King', text: 'Something wears her crown now. It moves the way shadows move when a candle gutters. It still holds out its hands, as if waiting to be given back the light.' },
    { title: 'A Child’s Rhyme', text: 'Trim the wick and fill the bowl, keep a lantern, keep a soul. When the dark comes knocking, sing, light a torch for the Hollow King.' },
    { title: 'The Last of the Order', text: 'I am the last who still carries the lantern. I am not brave. I simply never learned how to put it down.' },
    { title: 'For Whoever Comes Next', text: 'Leave a torch where it is dark. Leave a cache where it is lonely. Leave a stone where it is forgotten. That is all the order ever was.' },
    { title: 'Morning', text: 'Some day the lamp will light itself, and we will sleep. Until then: trim, fill, kindle.' },
  ];
  const LORE_N = window.WL_LORE.length;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const count = (m) => { let n = 0; for (let i = 0; i < 32; i++) if ((m >>> i) & 1) n++; return n; };
  const sfx = (n, v) => { try { if (window.STAudio && STAudio.play) STAudio.play(n, NaN, NaN, NaN, v, 1); } catch (e) { /* */ } };

  // ------------------------------------------------------------------ lore card (non-blocking, fades by itself)
  const lore = WL.mount(
    '<div id="w-lore" class="w-lore hidden"><div class="w-lore-k">Lore Stone <span id="w-lore-n"></span></div>' +
    '<div class="w-lore-t" id="w-lore-t"></div><div class="w-lore-x" id="w-lore-x"></div><div class="w-lore-new" id="w-lore-new">New entry</div></div>');
  let loreTimer = 0;
  function showLore(id, fresh, mask) {
    const e = window.WL_LORE[id]; if (!e) return;
    $('w-lore-t').textContent = e.title;
    $('w-lore-x').textContent = e.text;
    $('w-lore-n').textContent = count(mask) + ' / ' + LORE_N;
    $('w-lore-new').style.display = fresh ? '' : 'none';
    lore.classList.remove('hidden', 'out'); void lore.offsetWidth; lore.classList.add('on');
    clearTimeout(loreTimer);
    loreTimer = setTimeout(() => { lore.classList.add('out'); loreTimer = setTimeout(() => lore.classList.add('hidden'), 700); }, 9000 + e.text.length * 30);
  }
  lore.addEventListener('pointerdown', () => { clearTimeout(loreTimer); lore.classList.add('hidden'); });
  WL.on('lore', (d) => { if (d && d.id >= 0) showLore(d.id, d.fresh, d.mask); });

  // ------------------------------------------------------------------ Lamplighter dialog + trades
  const dlg = WL.mount(
    '<div id="w-dlg" class="w-dlg hidden" data-wl-panel><div class="w-dlg-card">' +
    '<div class="w-dlg-head"><div class="w-dlg-lamp"></div><div class="w-dlg-title" id="w-dlg-title"></div>' +
    '<button class="w-dlg-close" id="w-dlg-close" title="Close (Esc)">×</button></div>' +
    '<div class="w-dlg-lines" id="w-dlg-lines"></div><div class="w-dlg-opts" id="w-dlg-opts"></div>' +
    '<div class="w-dlg-foot" id="w-dlg-foot">Esc to close</div></div></div>');
  let dlgOpen = false;
  // integration: a greeting with no trades closes with a tap/click anywhere on it (phones have no Esc key)
  dlg.addEventListener('click', (e) => { if (dlg.classList.contains('greet') && !e.target.closest('.w-trade')) closeDialog(); });
  function itemCell(id, n) {
    if (!id) return '<span class="w-it w-it-q" title="A random flyer kit">?</span>';
    const inf = window.STUI ? STUI.info(id) : { name: '#' + id };
    const ic = window.STUI ? STUI.icon(id) : 'none';
    return '<span class="w-it" title="' + esc(inf.name) + '"><span class="ico" style="background-image:' + ic + '"></span><b>' + n + '</b></span>';
  }
  function openDialog(d) {
    $('w-dlg-title').textContent = d.title || 'The Lamplighter';
    $('w-dlg-lines').innerHTML = (d.lines || []).map((l) => '<p>' + esc(l) + '</p>').join('');
    const opts = $('w-dlg-opts'); opts.innerHTML = '';
    for (const o of d.options || []) {
      const b = document.createElement('button');
      b.className = 'w-trade' + (o.enabled ? '' : ' off');
      b.disabled = !o.enabled;
      b.innerHTML = itemCell(o.give, o.giveN) + '<span class="w-arrow">→</span>' + itemCell(o.get, o.getN) + '<span class="w-tl">' + esc(o.label) + '</span>';
      b.onclick = () => { WL.call('st_world_trade', o.id); sfx('ui_click', 0.5); };
      opts.appendChild(b);
    }
    opts.style.display = (d.options || []).length ? '' : 'none';
    dlg.classList.toggle('greet', d.mood === 1 && !(d.options || []).length);
    $('w-dlg-foot').textContent = matchMedia('(pointer: coarse)').matches ? 'Tap to close' : 'Esc to close';
    if (!dlgOpen) {
      dlgOpen = true; WL.state.uiOpen = true;
      dlg.classList.remove('hidden');
      WL.call('st_capture', 1);
      if (document.pointerLockElement) document.exitPointerLock();
      sfx('ui_open', 0.5);
    }
  }
  function closeDialog() {
    if (!dlgOpen) return;
    dlgOpen = false; WL.state.uiOpen = false;
    dlg.classList.add('hidden');
    WL.call('st_capture', 0);
    sfx('ui_close', 0.5);
    const c = $('canvas');
    let relocked = false;
    try { const p = c && c.requestPointerLock && c.requestPointerLock(); relocked = !!p; if (p && p.catch) p.catch(() => document.dispatchEvent(new Event('pointerlockchange'))); } catch (e) { /* */ }
    if (!relocked) document.dispatchEvent(new Event('pointerlockchange'));   // let ui.js show the pause screen
  }
  WL.on('dialog', (d) => { if (d) openDialog(d); });
  $('w-dlg-close').onclick = closeDialog;
  dlg.addEventListener('pointerdown', (e) => { if (e.target === dlg) closeDialog(); });
  window.addEventListener('keydown', (e) => {
    if (!dlgOpen) return;
    if (e.code === 'Escape' || e.code === 'KeyE') { e.preventDefault(); e.stopImmediatePropagation(); closeDialog(); return; }
    const k = /^Digit([1-9])$/.exec(e.code);
    if (k) { const b = $('w-dlg-opts').children[+k[1] - 1]; if (b && !b.disabled) b.click(); e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  window.WL_WORLD = { closeDialog, isDialogOpen: () => dlgOpen };

  // ------------------------------------------------------------------ boss bar
  const boss = WL.mount(
    '<div id="w-boss" class="w-boss hidden"><div class="w-boss-name" id="w-boss-name"></div>' +
    '<div class="w-boss-bar"><div class="w-boss-lag" id="w-boss-lag"></div><div class="w-boss-fill" id="w-boss-fill"></div></div>' +
    '<div class="w-boss-state" id="w-boss-state"></div></div>');
  let bossKey = '', bossG = -1;
  function stateText(d) {
    const f = d.flags | 0;
    if (f & 4) return 'The ground glows — move!';
    if (f & 8) return 'Darkness gathers…';
    if (d.g === 0) return (f & 1) ? 'Lit — its bark softens' : 'Shrouded — bring light to its feet';
    if (d.g === 1) return 'It drinks light — strike with steel';
    if (d.g === 2) return (f & 2) ? 'Enraged' : 'Watch the ground';
    if (d.g === 3) return 'It moves like a guttering shadow';
    return '';
  }
  WL.on('boss', (d) => {
    if (!d) { boss.classList.add('hidden'); document.body.classList.remove('w-bossing'); bossG = -1; bossKey = ''; return; }
    document.body.classList.add('w-bossing');
    const key = d.g + ':' + d.hp + ':' + d.max + ':' + d.flags;
    if (key === bossKey) return;
    bossKey = key;
    if (bossG !== d.g) { bossG = d.g; boss.className = 'w-boss g' + d.g; $('w-boss-name').textContent = d.name; }
    boss.classList.remove('hidden');
    const r = d.max > 0 ? Math.max(0, Math.min(1, d.hp / d.max)) : 0;
    $('w-boss-fill').style.transform = 'scaleX(' + r + ')';
    $('w-boss-lag').style.transform = 'scaleX(' + r + ')';
    boss.classList.toggle('lit', !!(d.flags & 1));
    boss.classList.toggle('rage', !!(d.flags & 2));
    boss.classList.toggle('warn', !!(d.flags & 12));
    $('w-boss-state').textContent = stateText(d);
  });
})();
