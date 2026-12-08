// Wicklight v3 — progress workstream UI (owned by the progress workstream). Uses window.WL (wl.js) and window.ST (ui.js).
// Hints (one calm card at a time), context prompts, world markers, death tips, the Journal (J), boon + Night choice cards,
// pings (G / middle mouse), photo mode (P).
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const TEST = params.has('test');
  const canvas = $('canvas');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('strata.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('strata.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const call = (fn, ...a) => (window.WL ? WL.call(fn, ...a) : 0);
  const sfx = (name, vol, pitch) => { try { if (window.STAudio && STAudio.play) STAudio.play(name, NaN, NaN, NaN, vol == null ? 0.5 : vol, pitch || 1); } catch (e) { /* */ } };
  const S = () => (WL.state.p || {});

  // ================================================================== input glyphs (keyboard or controller, whichever was used last)
  let mode = 'kb';
  const G = {
    kb: { move: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', look: 'the mouse', mine: 'hold <b>left click</b>', attack: '<b>left click</b>', use: '<b>right-click</b>',
      inv: '<kbd>E</kbd>', flare: '<kbd>Q</kbd>', jump: '<kbd>Space</kbd>', ping: '<kbd>G</kbd>', journal: '<kbd>J</kbd>', hint: '<kbd>H</kbd>',
      photo: '<kbd>P</kbd>', throttle: '<kbd>R</kbd> or the wheel', pullback: '<kbd>S</kbd>', nosedown: '<kbd>W</kbd>', key: 'Right-click' },
    pad: { move: 'the <b>left stick</b>', look: 'the <b>right stick</b>', mine: 'hold <kbd>RT</kbd>', attack: '<kbd>RT</kbd>', use: '<kbd>LT</kbd>',
      inv: '<kbd>Y</kbd>', flare: '<kbd>X</kbd>', jump: '<kbd>A</kbd>', ping: '<kbd>RS</kbd> click', journal: 'hold <kbd>◀</kbd>', hint: '<kbd>◀</kbd>',
      photo: '<kbd>P</kbd>', throttle: '<kbd>RT</kbd>', pullback: 'the stick back', nosedown: 'the stick forward', key: 'LT' },
  };
  const glyph = (html) => html.replace(/\{(\w+)\}/g, (m, k) => (G[mode][k] != null ? G[mode][k] : m));
  function setMode(m) {
    if (m === mode) return;
    mode = m;
    if (cur) renderHint(cur.def);                     // re-render what's on screen with the right glyphs
    if (promptText) setPrompt(promptText, true);
    if (journalOpen) renderJournal();
  }
  WL.on('input', (m) => setMode(m));
  const kbInput = (e) => { if (e.isTrusted) setMode('kb'); };
  window.addEventListener('keydown', kbInput, true);
  window.addEventListener('mousedown', kbInput, true);

  // ================================================================== hint table
  // pri: 3 urgent (shows even in a fight), 2 important, 1 normal, 0 minor.  max: how many times it may ever show.
  // skip(s): the lesson is already learned (s = WL.state.p snapshot from the client). voice: the Lamplighter speaks.
  const TOPICS = ['Light', 'Gloom', 'Crafting', 'Exploring', 'Shrines', 'Flyer', 'World'];
  const H = [
    // ---- the first minutes
    { ev: 'welcome', t: 'Exploring', pri: 2, max: 1, skip: (s) => s.moved || s.tier >= 1, text: 'Welcome, wanderer. Move with {move} and look around with {look}.' },
    { ev: 'need_wood', t: 'Crafting', pri: 2, max: 1, skip: (s) => s.wood, text: 'Trees are your first friends. Walk up to a trunk and {mine} to gather wood.' },
    { ev: 'stuck_wood', t: 'Crafting', pri: 2, max: 1, voice: 1, skip: (s) => s.wood, text: 'Any trunk will do, friend. Stand close, keep your aim on the bark, and {mine} until it gives.' },
    { ev: 'got_wood', t: 'Crafting', pri: 2, max: 1, skip: (s) => s.tier >= 1, text: 'Wood! Press {inv} to craft: logs → planks → sticks → a <b>Wooden Pickaxe</b>.' },
    { ev: 'stuck_craft', t: 'Crafting', pri: 2, max: 1, voice: 1, skip: (s) => s.tier >= 1, text: 'Open your pack with {inv}. What you can make glows at the top of the list — start with Planks.' },
    { ev: 'first_pick', t: 'Crafting', pri: 2, max: 1, skip: (s) => s.tier >= 2, text: 'A pickaxe! Mine 3 stone and craft a <b>Stone Pickaxe</b> — it digs much faster.' },
    { ev: 'coal', t: 'Light', pri: 2, max: 1, skip: (s) => s.torch || s.lantern, text: 'Coal! One Coal and one Stick make 4 <b>Torches</b>. Light keeps the Gloom away.' },
    { ev: 'torches', t: 'Light', pri: 2, max: 1, text: 'Place torches with {use}. Standing in light refills your <b>Lumen</b> — the bar beside your hearts.' },
    { ev: 'night', t: 'Gloom', pri: 2, max: 2, skip: (s) => s.creative || !s.night, text: 'Night falls and the Gloom wakes. Stay near light — ring yourself with torches, or dig in until dawn.' },
    { ev: 'lumen_low', t: 'Light', pri: 3, max: 3, skip: (s) => s.lumen > 45 || s.creative || s.dead, text: 'Your Lumen is low. Get into light — sun, a torch, a lamp — and it refills fast.' },
    { ev: 'lumen_zero', t: 'Light', pri: 3, max: 2, skip: (s) => s.lumen > 0 || s.creative || s.dead, text: 'The Gloom is eating at you! Place a torch with {use} right now, or run for the light.' },
    { ev: 'low_hp', t: 'Light', pri: 2, max: 2, skip: (s) => s.hp > 10 || s.dead, text: 'You\'re hurt. With Lumen above half you heal slowly — rest in the light, or drink a Tonic.' },
    { ev: 'first_gloomling', t: 'Gloom', pri: 3, max: 1, text: 'A <b>Gloomling</b>! It fears light. Hit it with {attack}, or press {flare} for a Flare — 25 Lumen to scorch everything near you.' },
    { ev: 'first_shade', t: 'Gloom', pri: 3, max: 1, text: 'A <b>Shade</b> — tough, and it blinks close. Flare ({flare}) as it arrives and back toward the light.' },
    { ev: 'wisp_seen', t: 'Exploring', pri: 1, max: 1, text: 'A <b>Wisp</b> drifts nearby. Catch it with a swing: Lumen for you, Wisp Essence for tonics and Hearts.' },
    { ev: 'iron_ore', t: 'Crafting', pri: 2, max: 1, skip: (s) => s.ingot || s.tier >= 3, text: 'Iron ore! No furnace needed — Iron Ore and Coal become an <b>Iron Ingot</b> in your crafting list.' },
    { ev: 'iron_ingot', t: 'Light', pri: 2, max: 1, skip: (s) => s.lantern, text: '2 Ingots, a Torch and Glass make a <b>Lantern</b> — light that travels with you. (Glass is Sand and Coal.)' },
    { ev: 'lantern', t: 'Light', pri: 2, max: 1, text: 'A Lantern anywhere in your hotbar keeps your Lumen up. You don\'t even need to hold it.' },
    { ev: 'iron_pick', t: 'Exploring', pri: 1, max: 1, text: 'An Iron Pickaxe opens the deep. Dig down to <b>Mossdeep</b>, below height 56 — and bring torches.' },
    { ev: 'hearth', t: 'Light', pri: 2, max: 1, skip: (s) => s.hearth, text: 'You rose at the Sunspire. Craft a <b>Hearth</b> and {use} it — you\'ll rise there instead.' },
    { ev: 'new_recipe', t: 'Crafting', pri: 0, max: 3, text: 'You can craft something new — have a look with {inv}.' },
    { ev: 'inventory_full', t: 'Crafting', pri: 2, max: 2, skip: (s) => !s.full, text: 'Your pack is full — new finds will be lost. Press {inv} and drop what you don\'t need on <b>Discard</b>.' },
    { ev: 'depth_mossdeep', t: 'Exploring', pri: 1, max: 1, text: '<b>Mossdeep</b>: glowing caps and soft moss. Moss, Glowcaps and Wisp Essence make the Heart of Moss.' },
    { ev: 'depth_crystal', t: 'Exploring', pri: 1, max: 1, text: 'The <b>Crystal Veins</b>. Ember ore glows here — an Iron Pickaxe will free it for Ember tools.' },
    { ev: 'depth_molten', t: 'Exploring', pri: 2, max: 1, text: 'The <b>Molten Root</b>. Magma burns underfoot and Shades walk here. Bridge the glow with cobble.' },
    // ---- shrines & the long arc
    { ev: 'shrine_near_no_heart', t: 'Shrines', pri: 2, max: 1, skip: (s) => s.heart, text: 'An ancient <b>Shrine</b>. Its altar waits for a Heart crafted from this stratum\'s treasures.' },
    { ev: 'shrine_stuck', t: 'Shrines', pri: 2, max: 1, voice: 1, skip: (s) => s.heart, text: 'The altar won\'t wake for empty hands. Find the Heart in your crafting list ({inv}) — its ingredients grow and drift right here in the deep.' },
    { ev: 'heart_ready', t: 'Shrines', pri: 2, max: 1, text: 'You carry the Heart of Moss. Follow the compass at the top of the screen and {use} the altar.' },
    { ev: 'heart_ready_1', t: 'Shrines', pri: 2, max: 1, text: 'You carry the Heart of Crystal. The compass leads to the second Shrine.' },
    { ev: 'heart_ready_2', t: 'Shrines', pri: 2, max: 1, text: 'You carry the Heart of Embers. The last Shrine waits deep in the Molten Root.' },
    { ev: 'sun_shard', t: 'Shrines', pri: 2, max: 1, text: 'The <b>Sun Shard</b>! Carry it home to the Dawn Altar atop the Sunspire.' },
    { ev: 'glider', t: 'Exploring', pri: 2, max: 1, text: 'The <b>Glider</b> is yours. Leap from somewhere high and hold {jump} while falling to soar.' },
    { ev: 'grapple', t: 'Exploring', pri: 2, max: 1, text: 'The <b>Grapple</b> is yours. Hold it and {use} a block up to 32 away — it pulls you there.' },
    { ev: 'boon', t: 'Shrines', pri: 2, max: 1, text: 'Each relit Shrine offers every lightbearer a <b>Boon</b> — a lasting gift. Choose the one that fits how you play.' },
    { ev: 'dawn', t: 'Shrines', pri: 2, max: 1, text: 'Dawn! When you\'re ready, the Dawn Altar can begin a <b>Second Night</b> — darker and richer, and your world stays.' },
    { ev: 'cycle_begin', t: 'Shrines', pri: 2, max: 2, text: 'A new Night: the shrines sleep and the Gloom is stronger. Relight them together — each offers another Boon.' },
    { ev: 'friend_online', t: 'World', pri: 1, max: 1, text: 'Show a friend the way: aim at a spot and press {ping} to drop a marker they can see.' },
    { ev: 'pinged', t: 'World', pri: 1, max: 1, text: 'A friend pinged a spot — follow the marker. Ping back with {ping}.' },
    { ev: 'journal', t: 'World', pri: 1, max: 1, text: 'Your <b>Journal</b> ({journal}) keeps every note, lore page, omen and achievement. Press {photo} for photo mode.' },
    // ---- light (beacons, tides, the new Gloom)
    { ev: 'beacon_held', t: 'Light', pri: 2, max: 1, text: 'A <b>Beacon</b>. The ring shows the land it will guard — place it on ground you want to reclaim.' },
    { ev: 'beacon_placed', t: 'Light', pri: 2, max: 1, text: 'Your Beacon is cold. {use} it while holding Coal, Lumite or Wisp Essence to light it.' },
    { ev: 'beacon_unfuelled', t: 'Light', pri: 2, max: 2, text: 'This Beacon needs fuel: Coal +10, Lumite +25, Wisp Essence +40, a Sunbloom fills it.' },
    { ev: 'beacon_lit', t: 'Light', pri: 2, max: 1, text: 'It burns! Within 24 blocks no Gloom is born and your Lumen refills. Keep it fed.' },
    { ev: 'beacon_low', t: 'Light', pri: 2, max: 2, text: 'A beacon is running low. Feed it before the dark takes the land back.' },
    { ev: 'beacon_out', t: 'Light', pri: 2, max: 2, text: 'A beacon went out — its land is open to the Gloom again. Refuel it to reclaim it.' },
    { ev: 'tide_warning', t: 'Gloom', pri: 3, max: 2, text: 'A <b>Gloom Tide</b> gathers! Tonight it marches on your weakest beacon. Fuel it and stand guard.' },
    { ev: 'tide_start', t: 'Gloom', pri: 3, max: 1, text: 'The Tide is here — three waves. Keep the beacon burning; Flares ({flare}) break their ranks.' },
    { ev: 'tide_repelled', t: 'Gloom', pri: 1, max: 1, text: 'Tide repelled! Every third night the Gloom tests you. Fuller beacons, safer land.' },
    { ev: 'tide_lost', t: 'Gloom', pri: 2, max: 1, text: 'The beacon fell. Relight it — and keep it fuller before the next Tide.' },
    { ev: 'nest_seen', t: 'Gloom', pri: 2, max: 1, text: 'A <b>Gloom Nest</b>. It spreads Gloomstone and breeds Gloomlings. Break it with a Stone Pickaxe or better.' },
    { ev: 'snuffler_seen', t: 'Gloom', pri: 2, max: 1, text: 'A <b>Snuffler</b> sniffs out torches and snuffs them. Lanterns scare it away.' },
    { ev: 'leech_seen', t: 'Gloom', pri: 3, max: 1, text: 'A <b>Leech</b> drinks your Lumen from afar. Break its line of sight — or Flare it twice.' },
    { ev: 'wraith_seen', t: 'Gloom', pri: 3, max: 1, text: '<b>Night Wraiths</b> hunt the sky! Fly low and fast, or land and fight under light.' },
    { ev: 'map_opened', t: 'Exploring', pri: 1, max: 1, text: 'Gold circles are lit beacons. Reclaim the land around the Sunspire, circle by circle.' },
    // ---- world (places, lore, guardians, the Lamplighter)
    { ev: 'cache_seen', t: 'Exploring', pri: 1, max: 1, text: 'A <b>Supply Cache</b> from a lost expedition. {use} it to see what they left behind.' },
    { ev: 'cache_opened', t: 'Exploring', pri: 0, max: 1, text: 'Caches hide fuel, tonics and sometimes a Treasure Map. Each opens once — for the whole world.' },
    { ev: 'lore_seen', t: 'World', pri: 1, max: 1, text: 'A <b>Lore Stone</b>. {use} it to read what the Lamplighters carved here.' },
    { ev: 'lore_found', t: 'World', pri: 1, max: 1, text: 'Every page you find is kept in your Journal ({journal}).' },
    { ev: 'map_held', t: 'Exploring', pri: 2, max: 1, text: 'A <b>Treasure Map</b>. Keep it in your hotbar and a marker points to the nearest unopened cache.' },
    { ev: 'guardian_awake', t: 'Shrines', pri: 3, max: 2, text: 'A <b>guardian</b> wakes to defend the altar! Watch it — every guardian has a weakness.' },
    { ev: 'guardian_immune', t: 'Shrines', pri: 3, max: 2, text: 'Your blows glance off. Bring light into the fight — place torches near it, or Flare ({flare}).' },
    { ev: 'guardian_reflect', t: 'Shrines', pri: 3, max: 2, text: 'The Mirror throws your Flares back. Fight it with your blade.' },
    { ev: 'guardian_defeated', t: 'Shrines', pri: 2, max: 1, text: 'The guardian falls! The altar will take your Heart now.' },
    { ev: 'lamplighter_near', t: 'World', pri: 1, max: 1, text: 'The <b>Lamplighter</b> keeps the Sunspire\'s flame. {use} to talk.' },
    { ev: 'lamplighter_talk', t: 'World', pri: 0, max: 1, text: 'The Lamplighter trades Shadow Essence for maps, torches and Flyer parts.' },
    { ev: 'hollow_open', t: 'Shrines', pri: 2, max: 1, text: '<b>The Hollow</b> has opened, far below. Its altar wants a Heart of the Hollow — Voidshards grow down there.' },
    // ---- flyer
    { ev: 'plane_held', t: 'Flyer', pri: 2, max: 1, skip: (s) => s.plane, text: 'The <b>Wright Flyer</b>! Aim at open ground — about 12 m clear — and {use} to set it down.' },
    { ev: 'plane_near_water', t: 'Flyer', pri: 1, max: 1, text: 'Water nearby: aim at it and {use} to set the Flyer down on floats.' },
    { ev: 'plane_no_room', t: 'Flyer', pri: 2, max: 2, text: 'Not enough room — the Flyer needs about 12 m of flat, open ground.' },
    { ev: 'plane_first_flight', t: 'Flyer', pri: 2, max: 1, text: 'Open the throttle ({throttle}), roll to about 11 m/s, then ease back ({pullback}). Gently!' },
    { ev: 'flight_school_done', t: 'Flyer', pri: 1, max: 1, text: 'Flight school complete. Fuel runs, rescues and the ring race are waiting.' },
    { ev: 'stall', t: 'Flyer', pri: 3, max: 3, text: 'Stall! Lower the nose ({nosedown}) and let speed build before you pull up again.' },
    { ev: 'crash', t: 'Flyer', pri: 2, max: 2, text: 'Touch down slower: keep your sink under 3 m/s and ease back just before the skids touch.' },
    { ev: 'ditch', t: 'Flyer', pri: 2, max: 1, text: 'Ditched! Water is kinder on floats — aim at water to launch from it.' },
    { ev: 'hangar_seen', t: 'Flyer', pri: 1, max: 1, text: 'A <b>Hangar</b>: install upgrade kits and choose your paint.' },
    { ev: 'upgrade_kit', t: 'Flyer', pri: 1, max: 1, text: 'An upgrade kit! {use} a Hangar to install it.' },
    { ev: 'upgrade_installed', t: 'Flyer', pri: 0, max: 1, text: 'Installed — your Flyer is better for it.' },
    { ev: 'mission_offered', t: 'Flyer', pri: 1, max: 2, text: 'A mission! Its marker shows where to fly.' },
    { ev: 'race_seen', t: 'Flyer', pri: 1, max: 1, text: 'Glowing rings in the sky — fly through them in order to race. Your best time goes on the board.' },
    { ev: 'seaplane_seen', t: 'Flyer', pri: 0, max: 1, text: 'A seaplane! Your Flyer launches on floats too: aim at water.' },
    { ev: 'passenger_possible', t: 'Flyer', pri: 1, max: 1, text: 'A friend\'s aircraft is close — {use} it to ride along. The Heron seats 4, the balloon 5.' },
    { ev: 'swallow_held', t: 'Swallow', pri: 2, max: 1, text: 'The <b>Swallow</b>: the fastest thing in the sky, with a rear seat for a friend. She needs a long run of open ground — {use} to set her down.' },
    { ev: 'heron_held', t: 'Heron', pri: 2, max: 1, text: 'The <b>Heron</b> is a flying boat: aim at open water (or ground — she has wheels) and {use}. Three friends can ride along.' },
    { ev: 'balloon_held', t: 'Balloon', pri: 2, max: 1, text: 'The <b>Lantern Balloon</b> carries five. Inflate it in a clear spot, then <b>R</b> to burn, <b>S</b> to vent. You cannot steer — but the wind blows a different way at every height.' },
    { ev: 'balloon_seen', t: 'Balloon', pri: 0, max: 1, text: 'A balloon! If it lands near you, {use} its basket to climb in.' },
    { ev: 'birds_scatter', t: 'Flyer', pri: 0, max: 1, text: 'The birds scatter at your engine\'s clatter.' },
    // ---- life (weather, creatures, building)
    { ev: 'fog', t: 'World', pri: 1, max: 1, text: 'Fog rolls in. The Gloom grows bold in it — keep your light close.' },
    { ev: 'rain', t: 'World', pri: 0, max: 1, text: 'Rain. Nights in the rain drain your Lumen a little slower.' },
    { ev: 'storm', t: 'World', pri: 2, max: 1, text: 'A storm! Lightning finds whoever stands in the open — get under a roof.' },
    { ev: 'lightning_near', t: 'World', pri: 3, max: 1, text: 'Too close! Lightning hurts anyone within a couple of blocks. Find cover.' },
    { ev: 'aurora', t: 'World', pri: 1, max: 1, text: 'An <b>aurora</b>. Its light feeds your Lumen while you\'re outdoors.' },
    { ev: 'firefly_seen', t: 'World', pri: 1, max: 1, text: '<b>Fireflies</b>! Swing at one while holding an Empty Jar to catch it.' },
    { ev: 'jar_held', t: 'World', pri: 1, max: 1, text: 'An Empty Jar. Swing it at a firefly after dark.' },
    { ev: 'firefly_caught', t: 'World', pri: 1, max: 1, text: 'A Jar of Fireflies is a little light for your hotbar — or {use} a block to set it down as a lamp.' },
    { ev: 'door_held', t: 'World', pri: 0, max: 1, text: 'Place the door, then {use} it to open and close.' },
    { ev: 'sign_placed', t: 'World', pri: 0, max: 1, text: 'Up to 40 letters. {use} the sign later to change its words.' },
    { ev: 'glimmerhorn_seen', t: 'World', pri: 1, max: 1, text: '<b>Glimmerhorns</b> graze only on reclaimed land. The more you light, the more they come.' },
  ];
  H.forEach((h, i) => { h.id = h.ev; h.i = i; });
  const BY_EV = new Map(H.map((h) => [h.ev, h]));

  // ================================================================== hint engine
  let hintMode = store.get('hints', 'all');            // 'all' | 'important' | 'off'
  let seen = {};                                       // id -> times shown (server-persisted)
  let loaded = false, pendingEv = [];
  const queue = [];
  let cur = null, curUntil = 0, gapUntil = 0, lastShown = null;
  let fight = false, photo = false, dialog = null, journalOpen = false, deadNow = false;
  let saveTimer = 0;

  function serializeSeen() { return Object.keys(seen).map((k) => k + ':' + seen[k]).join(';'); }
  function saveSeen() { clearTimeout(saveTimer); saveTimer = setTimeout(() => call('st_progress_hints_save', serializeSeen()), 1200); }
  function parseSeen(str) {
    const o = {};
    for (const part of (str || '').split(';')) { const [k, v] = part.split(':'); if (k && BY_EV.has(k)) o[k] = Math.max(1, parseInt(v, 10) || 1); }
    return o;
  }
  WL.on('hints_loaded', (str) => {
    seen = parseSeen(str); loaded = true;
    const ev = pendingEv; pendingEv = [];
    for (const e of ev) onEvent(e);
    if (journalOpen) renderJournal();
  });
  WL.on('welcome', () => { loaded = false; queue.length = 0; hide(true); });

  const allowed = (h) => hintMode !== 'off' && (hintMode === 'all' || h.pri >= 2);
  const learned = (h) => !!(h.skip && h.skip(S()));
  function onEvent(e) {
    if (e === 'moved') { const s = S(); s.moved = true; return; }
    const h = BY_EV.get(e);
    if (!h) return;
    if (!loaded) { if (pendingEv.length < 40) pendingEv.push(e); return; }
    if (!allowed(h) || (seen[h.id] || 0) >= h.max || learned(h)) return;
    if ((cur && cur.def === h) || queue.includes(h)) return;
    if (cur && h.pri >= 3 && cur.def.pri < 3) { requeue(); }   // urgent replaces a calm hint at once
    queue.push(h);
    queue.sort((a, b) => b.pri - a.pri || a.i - b.i);
    if (queue.length > 12) queue.length = 12;
    pump();
  }
  WL.on('hint', onEvent);

  function requeue() {   // take the current hint off screen and give it back its show
    if (!cur) return;
    const h = cur.def;
    if (!cur.reshow) { seen[h.id] = Math.max(0, (seen[h.id] || 1) - 1); if (!seen[h.id]) delete seen[h.id]; }
    hide(true);
    if (!queue.includes(h)) queue.unshift(h);
  }
  const busy = () => photo || dialog || journalOpen || deadNow;
  function pump() {
    const now = performance.now();
    if (cur) {
      if (!cur.reshow && learned(cur.def) && now - cur.at > 1500) { hide(); return; }   // lesson done: let it go
      if (fight && cur.def.pri < 3) { requeue(); return; }
      if (busy()) { requeue(); return; }
      if (now > curUntil) hide();
      return;
    }
    if (now < gapUntil || busy() || !queue.length) return;
    for (let i = 0; i < queue.length; i++) {
      const h = queue[i];
      if (!allowed(h) || (seen[h.id] || 0) >= h.max || learned(h)) { queue.splice(i--, 1); continue; }
      if (fight && h.pri < 3) continue;
      queue.splice(i, 1);
      show(h, false);
      return;
    }
  }
  setInterval(pump, 300);

  // card
  const hintEl = WL.mount('<div id="wl-hint" class="wl-hint"><div class="wl-hint-top"><span class="wl-topic"></span><span class="wl-keys"></span></div>' +
    '<div class="wl-hint-text"></div><div class="wl-hint-bar"><i></i></div></div>');
  function renderHint(h) {
    hintEl.querySelector('.wl-topic').textContent = h.voice ? 'The Lamplighter' : h.t;
    hintEl.querySelector('.wl-hint-text').innerHTML = (h.voice ? '“' : '') + glyph(h.text) + (h.voice ? '”' : '');
    hintEl.querySelector('.wl-keys').innerHTML = glyph('{hint} again · {journal} notes');
    hintEl.classList.toggle('voice', !!h.voice);
    hintEl.classList.toggle('urgent', h.pri >= 3);
  }
  function show(h, reshow) {
    const now = performance.now();
    cur = { def: h, at: now, reshow };
    if (!reshow) { seen[h.id] = (seen[h.id] || 0) + 1; saveSeen(); }
    lastShown = h;
    renderHint(h);
    const words = h.text.replace(/<[^>]+>/g, '').split(/\s+/).length;
    const dur = Math.min(9000, Math.max(6000, 3500 + words * 230));
    curUntil = now + dur;
    const bar = hintEl.querySelector('.wl-hint-bar i');
    bar.style.transition = 'none'; bar.style.transform = 'scaleX(1)';
    void bar.offsetWidth;
    bar.style.transition = 'transform ' + dur + 'ms linear'; bar.style.transform = 'scaleX(0)';
    hintEl.classList.remove('on'); void hintEl.offsetWidth; hintEl.classList.add('on');
    sfx('toast', h.pri >= 3 ? 0.35 : 0.22, h.voice ? 0.8 : 1.15);
    if (journalOpen) renderJournal();
    WL.emit('hint_shown', h.id);
  }
  function hide(now) {
    if (!cur) return;
    cur = null;
    hintEl.classList.remove('on');
    gapUntil = performance.now() + (now ? 400 : 1400);
  }
  WL.on('hint_reshow', () => {
    if (cur) { hide(true); return; }
    if (!lastShown) { const ids = Object.keys(seen); if (ids.length) lastShown = BY_EV.get(ids[ids.length - 1]); }
    if (lastShown) show(lastShown, true);
  });
  WL.on('fight', (f) => { fight = !!f; pump(); });
  WL.on('pstate', () => pump());

  // ================================================================== context prompt
  const promptEl = WL.mount('<div id="wl-prompt" class="wl-prompt"></div>');
  let promptText = '';
  function setPrompt(t, force) {
    if (t === promptText && !force) return;
    promptText = t;
    if (!t) { promptEl.classList.remove('on'); return; }
    const key = mode === 'pad' ? 'LT' : 'Right-click';
    promptEl.innerHTML = esc(t).replace(/\{use\}\s*/g, '<kbd>' + key + '</kbd> ').replace(/\{(\w+)\}/g, (m, k) => (G[mode][k] != null ? G[mode][k] : ''));
    promptEl.classList.add('on');
  }

  // ================================================================== world markers
  const mkBox = WL.mount('<div id="wl-markers"></div>');
  const marks = [];
  function mkEl(i) {
    let m = marks[i];
    if (!m) {
      const el = document.createElement('div'); el.className = 'wl-mk';
      el.innerHTML = '<i class="pip"></i><i class="arw"></i><span class="lb"></span><span class="ds"></span>';
      mkBox.appendChild(el);
      m = marks[i] = { el, lb: el.querySelector('.lb'), ds: el.querySelector('.ds'), arw: el.querySelector('.arw'), dist: -1, mode: -1 };
    }
    return m;
  }

  // ================================================================== bridge object for C++ (EM_ASM calls window.WLP.*)
  window.WLP = {
    prompt(t) { setPrompt(t); },
    mkLabel(i, label, color) {
      const m = mkEl(i);
      m.lb.textContent = label;
      m.el.style.setProperty('--c', '#' + (color >>> 0).toString(16).padStart(6, '0'));
      m.el.classList.remove('gone');
    },
    mk(i, x, y, md, ang, dist) {
      const m = mkEl(i);
      if (md !== m.mode) { m.mode = md; m.el.className = 'wl-mk' + (md === 0 ? ' off' : md === 2 ? ' edge' : ''); }
      m.el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
      if (md === 2) m.arw.style.transform = 'rotate(' + ang + 'deg)';
      if (dist !== m.dist) { m.dist = dist; m.ds.textContent = dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : dist + ' m'; }
    },
    mkRemove(i) { const m = marks[i]; if (m) { m.el.remove(); marks[i] = null; } },
    photoSave() { photoSave(); },
    lastPhotoBytes: 0,
  };

  // ================================================================== death tips (one per cause, incl. v3 causes)
  const DEATH_TIPS = [
    'Craft a <b>Hearth</b> and {use} it near where you work — you\'ll rise right there.',
    'Long drops hurt. Water breaks a fall, and the Glider from the first Shrine turns a fall into flight.',
    'Lumen at zero hurts. Keep a Lantern in your hotbar and set torches as you go.',
    'Gloomlings fear light. A Flare ({flare}) scatters them — fight with your back to a torch.',
    'Shades blink close. Flare ({flare}) as one arrives and keep moving toward light.',
    'Magma burns. Bridge over the glow with cobble, and watch where you land in the Molten Root.',
    'Keep your head above water — swim up with {jump} before your breath runs out.',
    'The world has a floor. Don\'t dig straight down past it.',
    'Snufflers prowl the dark around snuffed torches. A Lantern scares them; a blade finishes them.',
    'Leeches drink from afar. Break their line of sight, or Flare twice to burst one.',
    'Wraiths hunt the night sky. Fly low, land under light, or fit a Landing Light — they hate its beam.',
    'Each guardian has a weakness: the Warden needs light, the Mirror reflects flares, and the Colossus is slow — keep moving.',
    'Storms strike whoever stands in the open. Shelter under a roof until it passes.',
    'Touch down gently: sink under 3 m/s, throttle low, ease back just before the skids touch.',
  ];
  WL.on('death_tip', (cause) => {
    deadNow = true;
    let el = $('wl-deathtip');
    const box = $('death');
    if (!box) return;
    if (!el) {
      el = document.createElement('div'); el.id = 'wl-deathtip'; el.className = 'wl-deathtip';
      const after = $('deathCause');
      if (after && after.nextSibling) box.insertBefore(el, after.nextSibling); else box.appendChild(el);
    }
    el.innerHTML = '<b>Tip</b> ' + glyph(DEATH_TIPS[cause] || DEATH_TIPS[0]);
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  });
  {
    const prev = window.ST && ST.onRespawn;
    // the death card closes via ST.onRespawn; hints may resume afterwards
    const t = setInterval(() => {
      if (!window.ST || !ST.onRespawn || ST.onRespawn.__wl) return;
      const orig = ST.onRespawn;
      ST.onRespawn = function () { deadNow = false; return orig.apply(this, arguments); };
      ST.onRespawn.__wl = 1; clearInterval(t);
    }, 200);
    void prev;
  }

  // ================================================================== dialogs (journal, boon, next night): capture input, free the cursor
  function grab() {
    call('st_capture', 1);
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function release() {
    call('st_capture', 0);
    if (!TEST && !document.pointerLockElement) {
      try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* the pause screen will offer Resume */ }
    }
  }
  // a pointer-lock request still in flight when a dialog opens (e.g. closing the victory screen, then using
  // the altar at once) would land afterwards and steal every click from the card: drop it again
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement && (dialog || journalOpen)) document.exitPointerLock();
  });
  const navHandlers = {};
  WL.on('pad_nav', (d) => {
    if (dialog && navHandlers[dialog]) navHandlers[dialog](d);
    else if (journalOpen) navHandlers.journal(d);
  });
  // capture-phase keys while one of our screens is open (stop ui.js from opening chat/inventory underneath)
  window.addEventListener('keydown', (e) => {
    if (photo) { photoKeyDown(e); return; }
    if (!dialog && !journalOpen) return;
    e.stopPropagation();
    const k = e.code;
    const d = k === 'Escape' ? 'back' : k === 'Enter' || k === 'Space' ? 'ok' : k === 'ArrowLeft' ? 'left' : k === 'ArrowRight' ? 'right'
      : k === 'ArrowUp' ? 'up' : k === 'ArrowDown' ? 'down' : k === 'KeyJ' ? 'journal' : /^Digit[1-9]$/.test(k) ? 'n' + k.slice(5) : null;
    if (!d) return;
    e.preventDefault();
    if (dialog) navHandlers[dialog](d); else navHandlers.journal(d);
  }, true);
  window.addEventListener('keyup', (e) => { if (photo) photoKeyUp(e); else if (dialog || journalOpen) e.stopPropagation(); }, true);

  // ================================================================== achievements / omens / paints / boons (mirror server/progress.cpp order)
  const ACH = [
    ['First Light', 'Light your first beacon.'], ['Lamplighter', 'Light 10 beacons.'], ['Tidebreaker', 'Repel a Gloom Tide.'],
    ['Nest Breaker', 'Destroy 3 Gloom Nests.'], ['Wardenfall', 'Defeat the Moss Warden.'], ['Mirror Breaker', 'Shatter the Crystal Mirror.'],
    ['Colossus Slayer', 'Topple the Molten Colossus.'], ['Hollow Star', 'Relight the Hollow.'], ['Archivist', 'Find all 24 lore pages.'],
    ['Seaplane', 'Land the Flyer on water.'], ['Barnstormer', 'Finish the ring race in under 1:30.'], ['Lifeline', 'Rescue a friend by air.'],
    ['Courier', 'Deliver fuel to beacons 3 times.'], ['Co-pilot', 'Fly with a friend in the second seat.'], ['Firefly Keeper', 'Catch 10 fireflies.'],
    ['Homemaker', 'Build 10 doors, signs or furniture.'], ['Storm Chaser', 'Fly 1 km through a storm.'], ['Dawnbringer', 'End the Long Night.'],
    ['Second Night', 'Begin a new Night at the Dawn Altar.'], ['Keeper of Shrines', 'Be there when 3 shrines are relit.'],
    ['Gloombane', 'Defeat 50 Gloomlings.'], ['Shade Hunter', 'Defeat 10 Shades.'], ['Scavenger', 'Open 5 supply caches.'],
    ['Long Haul', 'Fly 10 km in total.'], ['Flarebearer', 'Fire 100 flares.'], ['Good Company', 'Trade with the Lamplighter 5 times.'],
    ['Omen Reader', 'Fulfil 10 daily omens.'],
  ];
  const OMENS = ['Light 2 beacons', 'Feed 60 fuel to beacons', 'Land on water 3 times', 'Catch 5 fireflies', 'Defeat 10 Gloomlings',
    'Defeat 2 Shades', 'Open a supply cache', 'Fly 3 km', 'Make 5 safe landings', 'Read a Lore Stone', 'Destroy a Gloom Nest',
    'Repel a Gloom Tide', 'Deliver fuel by air', 'Craft 16 Torches', 'Fire 5 flares', 'Trade with the Lamplighter', 'Place 3 pieces of furniture',
    'Finish the ring race', 'Drive off 3 Snufflers', 'Down 2 Night Wraiths', 'Make 8 Glass', 'Burst a Leech'];
  const REWARDS = ['a Radiant Tonic', 'a Sunbloom', 'a Fuel Crate', '4 Shadow Essence'];
  const PAINTS = [
    { n: 'Barnstormer Red', c: ['#b8322a', '#f1e4cf'], a: 10 }, { n: 'Night Blue', c: ['#1d2f5e', '#b9c7e8'], a: 23 },
    { n: 'Ember', c: ['#c4521c', '#2a1a12'], a: 6 }, { n: 'Dawn Gold', c: ['#e2a93b', '#fff2cf'], a: 17 },
    { n: 'Hollow Violet', c: ['#5b2f8c', '#d8c6f2'], a: 7 }, { n: 'Seafoam', c: ['#4fb8a5', '#eafaf4'], a: 9 },
  ];
  const BOONS = [
    { b: 1, n: 'Lightbearer', d: 'Flares cost only 15 Lumen and mend friends within 7 blocks by 2 hearts.', i: '✦' },
    { b: 2, n: 'Delver', d: 'Mine 30% faster, and your Grapple reaches 48 blocks.', i: '⛏' },
    { b: 4, n: 'Aviator', d: 'Your Flyer pulls 15% harder and stalls later.', i: '✈' },
    { b: 8, n: 'Builder', d: 'Your beacons burn 40% longer, and Snufflers leave your torches alone.', i: '⌂' },
  ];
  const SHRINES = ['Mossdeep', 'Crystal', 'Molten', 'Hollow'];
  const MODS = [
    { n: 'No omen', d: 'The Night as it comes.' },
    { n: 'Eclipse', d: 'Days pass 1.6× faster. Less time in the sun.' },
    { n: 'Wildfire', d: 'The Gloom hits 50% harder.' },
    { n: 'Silence', d: 'No flares. Light is all you have.' },
  ];
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const roman = (n) => ROMAN[n] || String(n);

  let rec = null, boonState = { boons: 0, pending: 0 }, cyc = { cycle: 1, modifier: 0, stars: 0 };
  WL.on('record', (r) => { rec = r; omenLine(); if (journalOpen) renderJournal(); });
  WL.on('cycle', (c) => { cyc = c; starsHud(); if (journalOpen) renderJournal(); });
  WL.on('lore', () => { if (journalOpen) renderJournal(); });
  WL.on('ping', (p) => { if (!p.mine) onEvent('pinged'); });

  // ---- stars + night on the objective header
  function starsHud() {
    const head = document.querySelector('#objective .obj-head');
    if (!head) return;
    let el = $('wl-stars');
    if (!el) { el = document.createElement('span'); el.id = 'wl-stars'; head.insertBefore(el, head.lastElementChild); }
    const show = cyc.cycle > 1 || cyc.stars > 0;
    el.innerHTML = show ? 'Night ' + roman(cyc.cycle) + (cyc.modifier ? ' · ' + MODS[cyc.modifier].n : '') + ' <b>' + '★'.repeat(Math.min(cyc.stars, 9)) + '</b>' : '';
  }

  // ================================================================== Journal
  const TABS = [['notes', 'Field Notes'], ['lore', 'Lore'], ['ach', 'Achievements'], ['omens', 'Omens'], ['paints', 'Paints'], ['world', 'World']];
  let tab = 'notes', openLore = -1;
  const jEl = WL.mount('<div id="wl-journal" class="screen wl-screen hidden"><div class="card wl-jcard">' +
    '<button class="close-x" data-wl="close">✕</button><h2>Journal</h2><div class="sub" id="wl-jsub"></div>' +
    '<div class="wl-tabs">' + TABS.map(([k, n], i) => '<button data-tab="' + k + '"><span>' + (i + 1) + '</span>' + n + '</button>').join('') + '</div>' +
    '<div class="wl-jbody" id="wl-jbody"></div><div class="wl-jfoot" id="wl-jfoot"></div></div></div>');
  jEl.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab],[data-wl],[data-paint],[data-lore],[data-boonpick]');
    if (e.target === jEl) { closeJournal(); return; }
    if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; sfx('ui_click', 0.3); renderJournal(); }
    else if (t.dataset.wl === 'close') closeJournal();
    else if (t.dataset.paint != null) { call('st_progress_paint', parseInt(t.dataset.paint, 10)); sfx('ui_click', 0.4); }
    else if (t.dataset.lore != null) { const i = parseInt(t.dataset.lore, 10); openLore = openLore === i ? -1 : i; renderJournal(); }
    else if (t.dataset.boonpick != null) { closeJournal(); setTimeout(maybeBoon, 50); }
  });
  function openJournal() {
    if (journalOpen || dialog || photo) return;
    const inv = $('inv'); if (inv && !inv.classList.contains('hidden')) return;
    journalOpen = true; if (cur) requeue();
    grab(); jEl.classList.remove('hidden'); sfx('ui_open', 0.5);
    renderJournal();
  }
  function closeJournal() {
    if (!journalOpen) return;
    journalOpen = false; jEl.classList.add('hidden'); sfx('ui_close', 0.5);
    release();
  }
  WL.on('journal', () => (journalOpen ? closeJournal() : openJournal()));
  navHandlers.journal = (d) => {
    const i = TABS.findIndex(([k]) => k === tab);
    if (d === 'back' || d === 'journal') closeJournal();
    else if (d === 'left' || d === 'lb') { tab = TABS[(i + TABS.length - 1) % TABS.length][0]; renderJournal(); }
    else if (d === 'right' || d === 'rb') { tab = TABS[(i + 1) % TABS.length][0]; renderJournal(); }
    else if (d === 'up' || d === 'down') { $('wl-jbody').scrollTop += d === 'up' ? -120 : 120; }
    else if (d[0] === 'n') { const k = parseInt(d.slice(1), 10) - 1; if (TABS[k]) { tab = TABS[k][0]; renderJournal(); } }
  };
  function bit(mask, i) { return typeof mask === 'bigint' ? ((mask >> BigInt(i)) & 1n) === 1n : Math.floor((mask || 0) / Math.pow(2, i)) % 2 === 1; }
  function bar(p, t) { const k = t ? Math.min(1, p / t) : 0; return '<div class="wl-bar"><i style="transform:scaleX(' + k.toFixed(3) + ')"></i></div>'; }
  function untilReset() {
    const now = Date.now(), next = (Math.floor(now / 86400000) + 1) * 86400000, m = Math.ceil((next - now) / 60000);
    return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  }
  function renderJournal() {
    for (const b of jEl.querySelectorAll('[data-tab]')) b.classList.toggle('on', b.dataset.tab === tab);
    const body = $('wl-jbody'), foot = $('wl-jfoot');
    let h = '', sub = '';
    if (tab === 'notes') {
      const ids = H.filter((x) => seen[x.id]);
      sub = ids.length + ' of ' + H.length + ' notes gathered';
      for (const t of TOPICS) {
        const list = ids.filter((x) => x.t === t);
        if (!list.length) continue;
        h += '<h3>' + t + '</h3><ul class="wl-notes">' + list.map((x) => '<li class="' + (x.voice ? 'voice' : '') + '">' + glyph(x.text) + '</li>').join('') + '</ul>';
      }
      if (!ids.length) h = '<p class="wl-empty">Your notes fill in as you play. Every hint you see is kept here.</p>';
      foot.innerHTML = glyph('Hints: ' + ['all', 'important', 'off'].map((m) => '<button class="wl-seg' + (hintMode === m ? ' on' : '') + '" data-hm="' + m + '">' + { all: 'All', important: 'Important only', off: 'Off' }[m] + '</button>').join('') + '<span>{hint} shows the last one again</span>');
    } else if (tab === 'lore') {
      const L = window.WL_LORE || [], n = Math.max(L.length, 24), mask = WL.state.lore || 0;
      let found = 0;
      for (let i = 0; i < n; i++) {
        const ok = bit(mask, i) && L[i];
        if (ok) found++;
        h += '<div class="wl-lore' + (ok ? '' : ' locked') + (openLore === i && ok ? ' open' : '') + '"' + (ok ? ' data-lore="' + i + '"' : '') + '><b>' + (i + 1) + '</b><span>' +
          (ok ? esc(L[i].title) : '???') + '</span>' + (ok && openLore === i ? '<p>' + esc(L[i].text) + '</p>' : '') + '</div>';
      }
      sub = found + ' of ' + n + ' pages found';
      h = '<div class="wl-lgrid">' + h + '</div>';
      foot.innerHTML = 'Lore Stones lie in lost camps, sunken wrecks and old ruins.';
    } else if (tab === 'ach') {
      const m = rec ? rec.ach : 0; let k = 0;
      h = '<div class="wl-agrid">' + ACH.map(([n, d], i) => {
        const ok = bit(m, i); if (ok) k++;
        const paint = PAINTS.findIndex((p) => p.a === i);
        return '<div class="wl-ach' + (ok ? ' ok' : '') + '"><i></i><b>' + esc(n) + '</b><span>' + esc(d) + '</span>' +
          (paint >= 0 ? '<em style="--p1:' + PAINTS[paint].c[0] + '">Paint: ' + PAINTS[paint].n + '</em>' : '') + '</div>';
      }).join('') + '</div>';
      sub = k + ' of ' + ACH.length + ' achievements';
      foot.innerHTML = '';
    } else if (tab === 'omens') {
      sub = 'Three small omens each day · new omens in ' + untilReset();
      if (!rec) h = '<p class="wl-empty">Reading the signs…</p>';
      else h = rec.omens.map(([t, p, tg], i) => {
        const done = !!(rec.omenDone & (1 << i));
        return '<div class="wl-omen' + (done ? ' done' : '') + '"><div class="t"><b>' + esc(OMENS[t] || '?') + '</b><span>' + (done ? 'Fulfilled' : Math.min(p, tg) + ' / ' + tg) +
          '</span></div>' + bar(done ? tg : p, tg) + '<div class="r">Reward: ' + REWARDS[(rec.day + i) % 4] + '</div></div>';
      }).join('');
      foot.innerHTML = 'Omens are the same for everyone today. Fulfil them together.';
    } else if (tab === 'paints') {
      const un = rec ? rec.paints : 0, cp = rec ? rec.paint : -1;
      sub = 'Your Flyer\'s colours, seen by everyone';
      h = '<div class="wl-pgrid">' + '<div class="wl-paint' + (cp < 0 ? ' on' : '') + '" data-paint="-1"><i style="--p1:#d8cfb8;--p2:#8a6d4a"></i><b>Wright Original</b><span>Muslin and spruce</span></div>' +
        PAINTS.map((p, i) => {
          const ok = bit(un, i);
          return '<div class="wl-paint' + (ok ? '' : ' locked') + (cp === i ? ' on' : '') + '"' + (ok ? ' data-paint="' + i + '"' : '') + '><i style="--p1:' + p.c[0] + ';--p2:' + p.c[1] + '"></i><b>' + p.n +
            '</b><span>' + (ok ? (cp === i ? 'Painted' : 'Click to paint') : 'Unlock: ' + ACH[p.a][0]) + '</span></div>';
        }).join('') + '</div>';
      foot.innerHTML = '';
    } else if (tab === 'world') {
      const s = S(), pr = s.progress || 0, g = rec ? rec.guardians : 0;
      const recl = typeof WL.state.reclaimed === 'number' ? Math.round(WL.state.reclaimed) + '%' : '—';
      sub = 'Night ' + roman(cyc.cycle) + (cyc.modifier ? ' · ' + MODS[cyc.modifier].n : '');
      const pips = (names, test) => names.map((n, i) => '<span class="wl-pip' + (test(i) ? ' on' : '') + '">' + n + '</span>').join('');
      h = '<div class="wl-world">' +
        '<div class="wl-stat big"><b>' + (cyc.stars ? '★'.repeat(Math.min(cyc.stars, 12)) : '☆') + '</b><span>' + (cyc.stars ? cyc.stars + (cyc.stars > 1 ? ' Nights ended' : ' Night ended') : 'Bring the dawn to earn your first star') + '</span></div>' +
        '<div class="wl-stat"><b>' + recl + '</b><span>Land reclaimed</span></div>' +
        '<div class="wl-row"><label>Shrines</label>' + pips(['I Mossdeep', 'II Crystal', 'III Molten', 'Dawn'], (i) => pr & [1, 2, 4, 8][i]) + (pr & 16 ? '<span class="wl-pip on">Hollow</span>' : '') + '</div>' +
        '<div class="wl-row"><label>Guardians felled</label>' + pips(['Moss Warden', 'Crystal Mirror', 'Molten Colossus', 'Hollow King'], (i) => g & (1 << i)) + '</div>' +
        '<div class="wl-row"><label>Your boons</label>' + pips(BOONS.map((b) => b.n), (i) => boonState.boons & BOONS[i].b) +
        (boonState.pending ? '<button class="btn wl-mini" data-boonpick="1">Choose a boon</button>' : '') + '</div>' +
        '</div>';
      foot.innerHTML = 'Each Night you end at the Dawn Altar earns a star. The next Night is darker — and richer.';
    }
    $('wl-jsub').textContent = sub;
    body.innerHTML = h;
  }
  jEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hm]');
    if (!b) return;
    setHintMode(b.dataset.hm); renderJournal();
  });

  // ================================================================== boon choice card
  const boonEl = WL.mount('<div id="wl-boon" class="screen wl-screen hidden"><div class="card wl-choice"><h2>Choose a Boon</h2><div class="sub" id="wl-boonsub"></div>' +
    '<div class="wl-opts" id="wl-boonopts"></div><div class="wl-cfoot">A boon lasts through every Night. You\'ll choose another at each relit shrine.</div></div></div>');
  let boonFocus = 0, boonOpts = [], boonShrine = 0;
  WL.on('boons', (b) => {
    boonState = b; WL.state.boons = b.boons;
    if (journalOpen) renderJournal();
    if (b.pending) setTimeout(maybeBoon, 600); else if (dialog === 'boon') closeDialog();
  });
  function maybeBoon() {
    if (!boonState.pending || dialog || journalOpen || photo || deadNow) return;
    if (fight) { setTimeout(maybeBoon, 1500); return; }
    boonShrine = [0, 1, 2, 3].find((i) => boonState.pending & (1 << i));
    boonOpts = BOONS.filter((x) => !(boonState.boons & x.b));
    if (!boonOpts.length) return;
    boonFocus = 0;
    $('wl-boonsub').textContent = 'The ' + SHRINES[boonShrine] + ' Shrine burns again. Its light offers you one lasting gift.';
    renderBoon();
    openDialog('boon', boonEl);
  }
  function renderBoon() {
    $('wl-boonopts').innerHTML = boonOpts.map((x, i) => '<button class="wl-opt' + (i === boonFocus ? ' focus' : '') + '" data-boon="' + i + '"><i>' + x.i + '</i><b>' + x.n + '</b><span>' + x.d + '</span></button>').join('');
  }
  boonEl.addEventListener('click', (e) => { const t = e.target.closest('[data-boon]'); if (t) { boonFocus = +t.dataset.boon; pickBoon(); } });
  boonEl.addEventListener('pointermove', (e) => { const t = e.target.closest('[data-boon]'); if (t && +t.dataset.boon !== boonFocus) { boonFocus = +t.dataset.boon; renderBoon(); } });
  function pickBoon() {
    const x = boonOpts[boonFocus]; if (!x) return;
    call('st_progress_boon', boonShrine, x.b); sfx('shrine_lit', 0.35);
    closeDialog();
  }
  navHandlers.boon = (d) => {
    if (d === 'left' || d === 'up') boonFocus = (boonFocus + boonOpts.length - 1) % boonOpts.length;
    else if (d === 'right' || d === 'down') boonFocus = (boonFocus + 1) % boonOpts.length;
    else if (d === 'ok') { pickBoon(); return; }
    else if (d === 'back') { closeDialog(); setTimeout(() => { if (boonState.pending) WL.emit('hint', 'boon'); }, 100); return; }   // later, from the Journal
    else if (d[0] === 'n') { const k = +d.slice(1) - 1; if (boonOpts[k]) { boonFocus = k; pickBoon(); return; } }
    renderBoon();
  };

  // ================================================================== next Night card (risen Dawn Altar)
  const cycEl = WL.mount('<div id="wl-cycle" class="screen wl-screen hidden"><div class="card wl-choice"><h2 id="wl-cyct"></h2>' +
    '<div class="sub">The shrines will sleep and must be relit. The Gloom grows stronger each Night. You keep everything you carry and everything you built — and earn a star.</div>' +
    '<div class="lbl">Choose an omen for this Night</div><div class="wl-opts four" id="wl-cycopts"></div>' +
    '<div class="btn-row"><button class="btn" data-cyc="no">Not yet</button><button class="btn primary" data-cyc="go" id="wl-cycgo"></button></div></div></div>');
  let cycMod = 0;
  function renderCycle() {
    $('wl-cyct').textContent = 'Begin the next Night?';
    $('wl-cycgo').textContent = 'Begin Night ' + roman(cyc.cycle + 1);
    $('wl-cycopts').innerHTML = MODS.map((m, i) => '<button class="wl-opt' + (i === cycMod ? ' focus' : '') + '" data-mod="' + i + '"><b>' + m.n + '</b><span>' + m.d + '</span></button>').join('');
  }
  WL.on('dawn_altar', () => { if (dialog || journalOpen) return; cycMod = 0; renderCycle(); openDialog('cycle', cycEl); });
  cycEl.addEventListener('click', (e) => {
    const m = e.target.closest('[data-mod]'), c = e.target.closest('[data-cyc]');
    if (m) { cycMod = +m.dataset.mod; renderCycle(); sfx('ui_click', 0.3); }
    if (c) { if (c.dataset.cyc === 'go') { call('st_progress_cycle', cycMod); } closeDialog(); }
  });
  navHandlers.cycle = (d) => {
    if (d === 'left' || d === 'up') cycMod = (cycMod + 3) % 4;
    else if (d === 'right' || d === 'down') cycMod = (cycMod + 1) % 4;
    else if (d === 'ok') { call('st_progress_cycle', cycMod); closeDialog(); return; }
    else if (d === 'back') { closeDialog(); return; }
    renderCycle();
  };

  function openDialog(name, el) {
    dialog = name;
    if (cur) requeue();
    grab(); el.classList.remove('hidden'); sfx('ui_open', 0.5);
    openEl = el;
  }
  let openEl = null;
  function closeDialog() {
    if (!dialog) return;
    dialog = null; if (openEl) openEl.classList.add('hidden'); openEl = null; sfx('ui_close', 0.4);
    release();
  }

  // ================================================================== ping: middle mouse (G and the controller are handled in C++)
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 1) return;
    e.preventDefault();
    if (photo || dialog || journalOpen) return;
    if (document.pointerLockElement === canvas || TEST) call('st_progress_ping');
  });
  window.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });

  // ================================================================== photo mode
  const photoEl = WL.mount('<div id="wl-photo" class="wl-photo-ui"><div class="wl-ph-keys" id="wl-phkeys"></div><div class="wl-flash" id="wl-flash"></div></div>');
  const phKeys = new Set();
  let phTimer = 0;
  function photoHelp() {
    $('wl-phkeys').innerHTML = mode === 'pad'
      ? 'Photo mode · <kbd>L</kbd> fly · <kbd>R</kbd> look · <kbd>LT</kbd>/<kbd>RT</kbd> down/up · <kbd>LB</kbd> slow · <kbd>RB</kbd> fast · <kbd>A</kbd> save · <kbd>B</kbd> exit'
      : 'Photo mode · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly · mouse look · <kbd>E</kbd>/<kbd>Q</kbd> up/down · <kbd>Shift</kbd> slow · <kbd>Ctrl</kbd> fast · <kbd>Space</kbd> save · <kbd>P</kbd> exit';
    const k = $('wl-phkeys'); k.classList.add('on'); clearTimeout(phTimer); phTimer = setTimeout(() => k.classList.remove('on'), 4000);
  }
  WL.on('photo', (on) => {
    photo = !!on;
    document.body.classList.toggle('wl-photo', photo);
    phKeys.clear();
    if (photo) { if (cur) requeue(); call('st_capture', 1); photoHelp(); }
    else { call('st_capture', 0); $('wl-phkeys').classList.remove('on'); }
  });
  function photoPush(dyaw, dpitch) {
    const f = (phKeys.has('KeyW') ? 1 : 0) - (phKeys.has('KeyS') ? 1 : 0), s = (phKeys.has('KeyD') ? 1 : 0) - (phKeys.has('KeyA') ? 1 : 0);
    const u = (phKeys.has('KeyE') ? 1 : 0) - (phKeys.has('KeyQ') ? 1 : 0);
    const sp = phKeys.has('ShiftLeft') || phKeys.has('ShiftRight') ? 0.25 : phKeys.has('ControlLeft') || phKeys.has('ControlRight') ? 3.5 : 1;
    call('st_progress_photo_input', f, s, u, sp, dyaw || 0, dpitch || 0);
  }
  function photoKeyDown(e) {
    e.stopPropagation();
    const k = e.code;
    if (k === 'KeyP' || k === 'Escape') { e.preventDefault(); call('st_progress_photo', 0); return; }
    if (k === 'Space') { e.preventDefault(); if (!e.repeat) photoSave(); return; }
    if (k === 'Tab' || k === 'KeyE' || k === 'KeyQ' || k.startsWith('Control')) e.preventDefault();
    if (!phKeys.has(k)) { phKeys.add(k); photoPush(); }
  }
  function photoKeyUp(e) { e.stopPropagation(); if (phKeys.delete(e.code)) photoPush(); }
  document.addEventListener('mousemove', (e) => {
    if (!photo || document.pointerLockElement !== canvas) return;
    const s = 0.0022 * (store.get('sens', 1) || 1);
    photoPush(e.movementX * s, e.movementY * s);
  });
  document.addEventListener('pointerlockchange', () => { if (photo && !document.pointerLockElement && !TEST) call('st_progress_photo', 0); });
  function stamp() { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }
  function photoSave() {
    // read the canvas right after the next frame is drawn (works without preserveDrawingBuffer)
    requestAnimationFrame(() => {
      try {
        canvas.toBlob((blob) => {
          if (!blob) return;
          WLP.lastPhotoBytes = blob.size;
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = 'wicklight-' + stamp() + '.png';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          WL.emit('photo_saved', blob.size);
        }, 'image/png');
      } catch (e) { console.warn('[progress] photo', e); }
      const f = $('wl-flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
      sfx('ui_click', 0.6, 0.7);
    });
  }

  // ================================================================== settings row + pause-screen additions
  function setHintMode(m) {
    hintMode = m; store.set('hints', m);
    for (const b of document.querySelectorAll('[data-hintmode]')) b.classList.toggle('on', b.dataset.hintmode === m);
    if (m === 'off') { queue.length = 0; hide(true); }
  }
  {
    const grid = document.querySelector('#settings .set-grid');
    if (grid) {
      const head = document.createElement('div'); head.className = 'set-head'; head.textContent = 'Hints';
      const row = document.createElement('div'); row.className = 'full';
      row.innerHTML = '<label class="lbl">Show hints</label><div class="wl-segs">' +
        [['all', 'All'], ['important', 'Important only'], ['off', 'Off']].map(([k, n]) => '<button class="wl-seg' + (hintMode === k ? ' on' : '') + '" data-hintmode="' + k + '">' + n + '</button>').join('') +
        '</div><div class="wl-setnote">H shows the last hint again · J opens your Journal · P photo mode · G ping</div>';
      row.addEventListener('click', (e) => { const b = e.target.closest('[data-hintmode]'); if (b) setHintMode(b.dataset.hintmode); });
      grid.append(head, row);
    }
    const pc = document.querySelector('#pause .card');
    if (pc) {
      const omen = document.createElement('div'); omen.id = 'wl-pomen'; omen.className = 'wl-pomen';
      const sub = pc.querySelector('.sub'); if (sub) sub.after(omen); else pc.prepend(omen);
      const jb = document.createElement('button'); jb.className = 'btn'; jb.id = 'wl-pjournal'; jb.textContent = 'Journal';
      const ht = $('p-howto'); if (ht) ht.after(jb); else pc.appendChild(jb);
      jb.onclick = () => openJournal();
    }
  }
  function omenLine() {
    const el = $('wl-pomen'); if (!el || !rec) return;
    const left = rec.omens.map(([t, p, tg], i) => ({ t, p, tg, done: rec.omenDone & (1 << i) })).filter((o) => !o.done);
    el.innerHTML = left.length ? '<b>Today\'s omen</b> ' + esc(OMENS[left[0].t]) + ' <span>' + Math.min(left[0].p, left[0].tg) + '/' + left[0].tg + '</span>' + (left.length > 1 ? ' <em>+' + (left.length - 1) + ' more in the Journal</em>' : '')
      : '<b>All omens fulfilled today.</b> <span>Rest well.</span>';
  }
})();
