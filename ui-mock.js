// Strata UI mock mode (?mock). Loaded only by ui.js when ?mock is in the URL.
// Fakes the C++ exports (inventory, recipes, textures, sprites) and drives window.ST callbacks so every screen
// can be screenshotted without the game. Extra params: &screen=title|hud|inventory|death|victory|pause|howto|settings|loading|disconnect
// &still (no live simulation). window.STMock exposes helpers for automated tests.
(function () {
  'use strict';
  const BLOCKS = ['Air', 'Stone', 'Dirt', 'Grass', 'Snowy Grass', 'Sand', 'Water', 'Oak Log', 'Leaves', 'Planks', 'Cobblestone', 'Glass', 'Snow',
    'Brick', 'Lamp', 'Gravel', 'Tall Grass', 'Red Flower', 'Yellow Flower', 'Bedrock', 'Sandstone', 'Pine Log', 'Pine Needles', 'Cactus',
    'Coal Ore', 'Iron Ore', 'Ice', 'Clay', 'Mossy Cobble', 'Stone Brick', 'Dark Planks', 'White Wool', 'Red Wool', 'Blue Wool', 'Green Wool',
    'Yellow Wool', 'Black Wool', 'Mossrock', 'Moss', 'Glowcap', 'Duskstone', 'Ember Ore', 'Lumite', 'Basalt', 'Magma', 'Magmite Ore',
    'Ancient Brick', 'Ancient Tile', 'Altar', 'Lit Altar', 'Dawn Altar', 'Hearth', 'Torch', 'Sapling', 'Sunbloom', 'Sunstone', 'Risen Dawn Altar'];
  const NB = BLOCKS.length;
  const COL = [[0, 0, 0], [125, 125, 128], [134, 96, 67], [95, 159, 53], [240, 245, 250], [219, 206, 160], [50, 90, 200], [104, 82, 50], [60, 120, 40],
    [176, 140, 88], [112, 112, 112], [200, 230, 240], [245, 248, 252], [150, 70, 55], [255, 220, 140], [130, 120, 115], [90, 150, 50], [220, 40, 40],
    [240, 210, 40], [50, 50, 50], [215, 200, 150], [70, 52, 35], [40, 90, 50], [70, 140, 60], [125, 125, 128], [125, 125, 128], [160, 200, 255],
    [160, 165, 180], [100, 120, 95], [120, 120, 120], [90, 65, 40], [230, 230, 230], [180, 40, 40], [50, 70, 180], [60, 130, 50], [230, 200, 50],
    [30, 30, 35], [70, 95, 70], [80, 140, 60], [120, 255, 170], [70, 60, 110], [80, 60, 90], [140, 170, 255], [45, 45, 50], [230, 90, 30], [45, 45, 50],
    [180, 165, 130], [160, 150, 120], [190, 175, 140], [255, 220, 140], [230, 210, 170], [130, 110, 100], [255, 190, 80], [70, 140, 50], [255, 210, 90],
    [240, 225, 180], [255, 235, 180]];
  const SPECK = { 24: [25, 25, 25], 25: [215, 170, 130], 41: [255, 140, 50], 45: [255, 90, 40] };
  const PLANTS = new Set([16, 17, 18, 39, 42, 52, 53, 54]);
  const ITEMS = [
    ['Stick', 2, 64, 'A simple wooden stick.'], ['Coal', 2, 64, 'Burns hot. Used for torches and smelting.'],
    ['Iron Ingot', 2, 64, 'Smelted from iron ore and coal.'], ['Ember Crystal', 2, 64, 'Warm to the touch. Found in the Crystal Veins.'],
    ['Magmite', 2, 64, 'Molten-hearted ore from the Molten Root.'], ['Shadow Essence', 2, 64, 'What remains of a creature of the Gloom.'],
    ['Wisp Essence', 2, 64, 'A captured spark of living light.'], ['Plant Fiber', 2, 64, 'Gathered from tall grass. Spun into wool.'],
    ['Wooden Pickaxe', 3, 1, 'Mines stone. Twice as fast as bare hands.'], ['Stone Pickaxe', 3, 1, 'Mines iron ore.'],
    ['Iron Pickaxe', 3, 1, 'Mines Ember ore and Duskstone.'], ['Ember Pickaxe', 3, 1, 'Mines Magmite. Glows faintly.'],
    ['Wooden Sword', 4, 1, 'Better than fists.'], ['Stone Sword', 4, 1, 'A sturdy blade.'], ['Iron Sword', 4, 1, 'Cuts through shadow.'],
    ['Ember Sword', 4, 1, 'Burns the Gloom on every strike.'],
    ['Lantern', 5, 1, 'Keep it in your hotbar: lights your way and keeps your Lumen up.'], ['Ember Lantern', 5, 1, 'A brighter lantern fuelled by ember crystals.'],
    ['Glider', 6, 1, 'Hold Space while falling to glide. Gift of the Mossdeep Shrine.'], ['Grapple', 7, 1, 'Right-click to hook onto a block up to 32 away. Gift of the Crystal Shrine.'],
    ['Heart of Moss', 8, 1, 'Offer it at the Mossdeep Shrine.'], ['Heart of Crystal', 8, 1, 'Offer it at the Crystal Shrine.'],
    ['Heart of Embers', 8, 1, 'Offer it at the Molten Shrine.'], ['Sun Shard', 8, 1, 'A fragment of the lost sun. Place it on the Dawn Altar.'],
    ['Glow Tonic', 9, 16, 'Restores 8 health. Right-click to drink.'], ['Radiant Tonic', 9, 16, 'Fully restores health and Lumen.'],
  ];
  const I_END = 256 + ITEMS.length;
  const RECIPES = [
    [9, 4, [[7, 1]]], [30, 4, [[21, 1]]], [256, 4, [[9, 2]]], [264, 1, [[9, 3], [256, 2]]], [268, 1, [[9, 2], [256, 1]]], [52, 4, [[256, 1], [257, 1]]],
    [265, 1, [[10, 3], [256, 2]]], [269, 1, [[10, 2], [256, 1]]], [258, 1, [[25, 1], [257, 1]]], [266, 1, [[258, 3], [256, 2]]], [270, 1, [[258, 2], [256, 1]]],
    [11, 2, [[5, 2], [257, 1]]], [272, 1, [[258, 2], [52, 1], [11, 1]]], [14, 1, [[11, 2], [52, 2]]], [51, 1, [[10, 6], [257, 2], [258, 1]]],
    [29, 4, [[10, 4]]], [13, 4, [[27, 4], [257, 1]]], [20, 1, [[5, 4]]], [28, 2, [[10, 2], [38, 1]]], [31, 1, [[263, 4]]], [32, 1, [[31, 1], [17, 1]]],
    [35, 1, [[31, 1], [18, 1]]], [34, 1, [[31, 1], [38, 1]]], [33, 1, [[31, 1], [42, 1]]], [36, 1, [[31, 1], [257, 1]]], [280, 1, [[39, 2], [262, 1]]],
    [281, 1, [[54, 1], [262, 2]]], [276, 1, [[38, 4], [39, 4], [262, 2]]], [267, 1, [[259, 3], [258, 1], [256, 2]]], [271, 1, [[259, 2], [258, 1], [256, 1]]],
    [273, 1, [[272, 1], [259, 2]]], [277, 1, [[259, 4], [42, 2], [261, 4]]], [278, 1, [[260, 4], [259, 2], [261, 8]]],
  ];

  // ---------------------------------------------------------------- fake heap: block texture layers + item sprites
  const TEX_LAYERS = NB * 2, SPRITE_BASE = TEX_LAYERS * 1024;
  const HEAP = new Uint8Array(SPRITE_BASE + ITEMS.length * 1024);
  const hash = (a, b, c) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  function put(base, x, y, c, a) {
    if (x < 0 || y < 0 || x > 15 || y > 15) return;
    const i = base + (y * 16 + x) * 4; HEAP[i] = c[0]; HEAP[i + 1] = c[1]; HEAP[i + 2] = c[2]; HEAP[i + 3] = a == null ? 255 : a;
  }
  const mul = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
  function blockLayer(id, top) {
    const base = (id * 2 + (top ? 0 : 1)) * 1024;
    const c = COL[id] || [128, 128, 128];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let f = 0.86 + hash(id, x, y + (top ? 0 : 99)) * 0.28;
      let col = c;
      if (id === 3 && !top) col = y < 3 + (hash(x, 1, 3) * 2 | 0) ? COL[3] : COL[2];
      if ((id === 7 || id === 21) && !top) f *= x % 4 === 0 ? 0.7 : 1;
      if ((id === 7 || id === 21) && top) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); col = d > 6.5 ? c : [170, 135, 85]; if ((d | 0) % 2) f *= 0.85; }
      if (id === 9 || id === 30) f *= y % 4 === 3 ? 0.68 : 1;
      if (id === 13 || id === 29 || id === 46) { if (y % 4 === 3 || (x + (y >> 2) % 2 * 4) % 8 === 7) { col = id === 13 ? [190, 180, 170] : mul(c, 0.6); f = 1; } }
      if (SPECK[id] && hash(x, y, id * 7) > 0.8) { col = SPECK[id]; f = 1; }
      if (id === 44 && hash(x, y, 5) > 0.7) col = [255, 200, 80];
      if (id === 51 && top && Math.abs(x - 7.5) < 4 && Math.abs(y - 7.5) < 4) col = [255, 160, 60];
      let a = 255;
      if (id === 11 || id === 26) a = (x === 0 || y === 0 || x === 15 || y === 15) ? 255 : (id === 26 ? 170 : 60);
      if (id === 8 || id === 22) a = hash(x, y, 3) > 0.15 ? 255 : 0;
      put(base, x, y, mul(col, f), a);
    }
  }
  function plantLayer(id) {
    const base = (id * 2 + 1) * 1024; HEAP.fill(0, base, base + 1024);
    const c = COL[id], g = [60, 130, 45];
    if (id === 52) { for (let y = 6; y < 16; y++) put(base, 7, y, [120, 85, 45]), put(base, 8, y, [100, 70, 35]); for (let y = 3; y < 7; y++) for (let x = 6; x < 10; x++) put(base, x, y, y < 5 ? [255, 240, 170] : c); return; }
    if (id === 16 || id === 53) { for (let k = 0; k < 7; k++) { const x = 2 + k * 2; const h = 6 + (hash(k, id, 1) * 8 | 0); for (let y = 16 - h; y < 16; y++) put(base, x + (y % 3 === 0 ? 1 : 0), y, mul(g, 0.8 + hash(x, y, 2) * 0.4)); } return; }
    for (let y = 8; y < 16; y++) put(base, 7, y, g), put(base, 8, y, mul(g, 0.8));
    put(base, 6, 11, g); put(base, 9, 12, g);
    if (id === 42) { for (let y = 2; y < 14; y++) { const w = Math.max(0, 3 - Math.abs(y - 8) / 2) | 0; for (let x = 7 - w; x <= 8 + w; x++) put(base, x, y, mul(c, 0.8 + (x - 5) * 0.06)); } return; }
    for (let y = 3; y < 9; y++) for (let x = 4; x < 12; x++) { const d = Math.hypot(x - 7.5, y - 5.5); if (d < 3.6) put(base, x, y, mul(c, d < 1.4 ? 1.25 : 0.9)); }
  }
  for (let id = 1; id < NB; id++) { blockLayer(id, true); if (PLANTS.has(id)) plantLayer(id); else blockLayer(id, false); }

  function sprite(k) {
    const base = SPRITE_BASE + k * 1024;
    const P = (x, y, c) => put(base, x, y, c);
    const line = (x0, y0, x1, y1, c) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let i = 0; i <= n; i++) P(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), c); };
    const disc = (cx, cy, r, c, hi) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - cx, y - cy); if (d <= r) P(x, y, d < r * 0.45 && hi ? hi : mul(c, 1.1 - d / r * 0.4)); } };
    const gem = (c) => { for (let y = 2; y < 15; y++) { const w = 6 - Math.abs(y - 8); for (let x = 8 - w; x <= 7 + w; x++) P(x, y, mul(c, x < 8 ? 1.2 : 0.85)); } };
    const handle = [110, 78, 40];
    const tierC = [[160, 120, 70], [140, 140, 140], [225, 225, 230], [255, 130, 50]];
    if (k === 0) { line(3, 13, 12, 2, handle); line(4, 13, 13, 2, [80, 55, 28]); }
    else if (k === 1) disc(8, 9, 5, [40, 40, 44], [70, 70, 75]);
    else if (k === 2) { for (let y = 6; y < 11; y++) for (let x = 2 + (y - 6); x < 14 - (y - 6) / 2; x++) P(x, y, y === 6 ? [245, 245, 250] : [200, 200, 205]); }
    else if (k === 3) gem([255, 140, 50]);
    else if (k === 4) disc(8, 8, 5.5, [200, 60, 20], [255, 180, 60]);
    else if (k === 5) disc(8, 8, 5, [80, 50, 130], [20, 10, 30]);
    else if (k === 6) disc(8, 8, 5, [120, 240, 255], [255, 255, 255]);
    else if (k === 7) { for (let i = 0; i < 4; i++) line(4 + i * 2, 14, 6 + i * 2 + (i % 2), 2, [120, 180, 70]); }
    else if (k >= 8 && k <= 11) { const c = tierC[k - 8]; line(3, 14, 11, 6, handle); line(4, 14, 12, 6, mul(handle, 0.8)); line(5, 3, 13, 11, c); line(6, 2, 14, 10, mul(c, 1.2)); line(4, 3, 6, 2, c); line(13, 12, 14, 10, c); }
    else if (k >= 12 && k <= 15) { const c = tierC[k - 12]; line(5, 10, 13, 2, c); line(6, 10, 14, 2, mul(c, 1.25)); line(3, 9, 7, 13, [90, 70, 40]); line(2, 14, 4, 12, handle); }
    else if (k === 16 || k === 17) { const c = k === 16 ? [255, 210, 110] : [255, 130, 60]; for (let y = 4; y < 14; y++) for (let x = 4; x < 12; x++) { const edge = x === 4 || x === 11 || y === 4 || y === 13; P(x, y, edge ? [60, 50, 40] : mul(c, 1.15 - Math.hypot(x - 7.5, y - 8.5) * 0.1)); } line(6, 2, 9, 2, [60, 50, 40]); P(5, 3, [60, 50, 40]); P(10, 3, [60, 50, 40]); }
    else if (k === 18) { for (let y = 4; y < 11; y++) for (let x = 8 - (y - 3); x <= 7 + (y - 3); x++) if (x >= 0 && x < 16) P(x, y, y % 2 ? [220, 200, 160] : [190, 160, 120]); line(8, 4, 8, 14, handle); }
    else if (k === 19) { line(8, 2, 8, 9, [160, 160, 170]); for (let a = 0; a < 3.2; a += 0.15) P(Math.round(8 + Math.cos(a) * 4), Math.round(10 + Math.sin(a) * 3), [200, 200, 210]); line(3, 2, 13, 2, [110, 78, 40]); }
    else if (k >= 20 && k <= 22) { const c = [[110, 220, 110], [170, 130, 255], [255, 110, 70]][k - 20]; const H = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...']; H.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') { P(x * 2 + 1, y * 2 + 3, mul(c, 1.1 - y * 0.08)); P(x * 2 + 2, y * 2 + 3, c); P(x * 2 + 1, y * 2 + 4, c); P(x * 2 + 2, y * 2 + 4, mul(c, 0.85)); } })); P(4, 5, [255, 255, 255]); }
    else if (k === 23) { gem([255, 230, 120]); disc(8, 8, 2, [255, 255, 255]); }
    else if (k === 24 || k === 25) { const c = k === 24 ? [90, 230, 200] : [255, 220, 100]; for (let y = 7; y < 15; y++) for (let x = 4; x < 12; x++) if (Math.hypot(x - 7.5, y - 10.5) < 4.3) P(x, y, mul(c, 1.1 - (y - 7) * 0.05)); for (let y = 3; y < 7; y++) P(7, y, [200, 220, 230]), P(8, y, [200, 220, 230]); line(6, 2, 9, 2, [140, 100, 60]); P(5, 9, [255, 255, 255]); }
  }
  for (let k = 0; k < ITEMS.length; k++) sprite(k);

  // ---------------------------------------------------------------- fake game state
  const inv = Array.from({ length: 36 }, () => ({ id: 0, c: 0 }));
  const START = [[266, 1], [270, 1], [272, 1], [52, 24], [10, 64], [9, 37], [274, 1], [280, 3], [0, 0],
    [7, 12], [257, 18], [256, 9], [25, 5], [258, 4], [38, 6], [39, 4], [262, 1], [5, 20], [11, 3], [2, 64], [259, 2], [261, 5], [42, 3], [31, 2], [17, 1], [29, 16]];
  START.forEach(([id, c], i) => { inv[i].id = id; inv[i].c = c; });
  let sel = 0, gm = 0, hp = 15, lumen = 72, ST = null, name = 'Wanderer';
  const maxStack = (id) => id >= 256 ? (ITEMS[id - 256] || [0, 0, 64])[2] : 64;
  const later = (f, ms) => setTimeout(f, ms == null ? 40 : ms);
  const changed = () => later(() => ST.onInventory());
  function total(id) { let n = 0; for (const s of inv) if (s.id === id) n += s.c; return n; }
  function take(id, n) { for (let i = 35; i >= 0 && n > 0; i--) if (inv[i].id === id) { const m = Math.min(n, inv[i].c); inv[i].c -= m; n -= m; if (!inv[i].c) inv[i].id = 0; } }
  function give(id, n) {
    const mx = maxStack(id);
    for (const s of inv) if (n > 0 && s.id === id && s.c < mx) { const m = Math.min(n, mx - s.c); s.c += m; n -= m; }
    for (const s of inv) if (n > 0 && !s.id) { const m = Math.min(n, mx); s.id = id; s.c = m; n -= m; }
    return n;
  }
  const canCraft = (r) => gm === 1 || RECIPES[r][2].every(([id, n]) => total(id) >= n);

  const exports = {
    st_start(n) { name = n; ST.onStatus('Connecting…'); later(() => ST.onStatus('Loading terrain… 38%'), 300); later(() => ST.onStatus('Loading terrain… 91%'), 650); later(enterWorld, 950); },
    st_capture() {}, st_set_view() {}, st_set_fov() {}, st_set_sens() {}, st_set_scale() {}, st_set_volume() {},
    st_chat(t) { later(() => ST.onChat(t.startsWith('/') ? 'Unknown command: ' + t : '<' + name + '> ' + t), 60); },
    st_inv_item: (s) => inv[s] ? inv[s].id : 0,
    st_inv_count: (s) => inv[s] ? inv[s].c : 0,
    st_selected: () => sel,
    st_select(s) { sel = Math.max(0, Math.min(8, s)); changed(); },
    st_inv_move(from, to, count) {
      const a = inv[from]; if (!a || !a.id) return;
      if (to === 255) { const n = count ? Math.min(count, a.c) : a.c; a.c -= n; if (!a.c) a.id = 0; changed(); return; }
      const b = inv[to]; if (!b || from === to) return;
      const n = count ? Math.min(count, a.c) : a.c;
      if (!b.id) { b.id = a.id; b.c = n; a.c -= n; }
      else if (b.id === a.id) { const m = Math.min(n, maxStack(a.id) - b.c); b.c += m; a.c -= m; }
      else if (n === a.c) { const t = { id: a.id, c: a.c }; a.id = b.id; a.c = b.c; b.id = t.id; b.c = t.c; }
      else return;
      if (!a.c) a.id = 0;
      changed();
    },
    st_recipe_count: () => RECIPES.length,
    st_recipe_out: (r) => RECIPES[r][0], st_recipe_out_count: (r) => RECIPES[r][1], st_recipe_nin: (r) => RECIPES[r][2].length,
    st_recipe_in_item: (r, k) => RECIPES[r][2][k][0], st_recipe_in_count: (r, k) => RECIPES[r][2][k][1],
    st_can_craft: (r) => canCraft(r) ? 1 : 0,
    st_craft(r, times) {
      let made = 0;
      for (let t = 0; t < times && canCraft(r); t++) { if (gm !== 1) RECIPES[r][2].forEach(([id, n]) => take(id, n)); give(RECIPES[r][0], RECIPES[r][1]); made += RECIPES[r][1]; }
      if (made) { later(() => ST.onPickup(RECIPES[r][0], made), 60); changed(); }
    },
    st_item_name: (id) => id >= 256 ? (ITEMS[id - 256] || ['?'])[0] : (BLOCKS[id] || ''),
    st_item_desc: (id) => id >= 256 ? (ITEMS[id - 256] || ['', 0, 0, ''])[3] : '',
    st_item_kind: (id) => id >= 256 ? (ITEMS[id - 256] || [0, 0])[1] : id > 0 ? 1 : 0,
    st_item_max_stack: maxStack,
    st_item_is_block: (id) => id > 0 && id < 256 ? 1 : 0,
    st_block_name: (id) => BLOCKS[id] || '',
    st_block_info: (id, what) => what === 0 ? (PLANTS.has(id) ? 4 : id === 6 ? 3 : 1) : what === 1 ? id * 2 : id * 2 + 1,
    st_tex: () => 0,
    st_item_sprite: (id) => id >= 256 && id < I_END ? SPRITE_BASE + (id - 256) * 1024 : 0,
    st_num_items: () => I_END, st_num_blocks: () => NB,
    st_respawn() { hp = 20; lumen = 60; later(() => { ST.onRespawn(); ST.onStats(hp, 20, lumen, gm); }, 100); },
    st_use_selected() {}, st_gamemode: () => gm,
  };

  // ---------------------------------------------------------------- fake world backdrop (2D canvas, drawn once)
  function backdrop(canvas, mode) {
    const dpr = 1, W = innerWidth, H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const g = canvas.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, H);
    if (mode === 'cave') { sky.addColorStop(0, '#0b1210'); sky.addColorStop(1, '#050806'); }
    else { sky.addColorStop(0, '#0d1430'); sky.addColorStop(0.55, '#3a2b4a'); sky.addColorStop(1, '#7a4a48'); }
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const bs = Math.max(18, H / 26);
    const layers = mode === 'cave' ? [['#1c2a1f', 0.35, 1.3], ['#25382a', 0.55, 1.0], ['#304a33', 0.75, 0.8]] : [['#1b1a2c', 0.45, 0.8], ['#1c2a22', 0.6, 1.0], ['#22382a', 0.78, 1.2]];
    layers.forEach(([c, base, amp], li) => {
      g.fillStyle = c;
      for (let x = 0; x < W; x += bs) {
        const n = Math.sin(x * 0.004 + li * 2) * 0.08 + Math.sin(x * 0.013 + li) * 0.04 * amp;
        const top = Math.round((H * (base + n)) / bs) * bs;
        g.fillRect(x, top, bs + 1, H - top);
        g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(x, top, bs + 1, 3); g.fillStyle = c;
      }
    });
    for (let i = 0; i < 7; i++) {
      const x = W * (0.1 + i * 0.13), y = H * (0.62 + (i % 3) * 0.07);
      const rg = g.createRadialGradient(x, y, 0, x, y, bs * 3);
      rg.addColorStop(0, mode === 'cave' ? 'rgba(130,255,170,.55)' : 'rgba(255,190,90,.6)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.fillRect(x - bs * 3, y - bs * 3, bs * 6, bs * 6);
      g.fillStyle = mode === 'cave' ? '#b8ffcf' : '#ffe3a0'; g.fillRect(x - 3, y - 6, 6, 9);
    }
  }

  // ---------------------------------------------------------------- scripted world
  let simT = 0, simTimer = 0, flareCd = 0;
  const P = new URLSearchParams(location.search);
  function enterWorld() {
    backdrop(document.getElementById('canvas'), P.get('scene') || 'surface');
    ST.onReady();
    ST.onStats(hp, 20, lumen, gm);
    ST.onProgress(1);
    ST.onObjective(9, 'Find Ember ore in the Crystal Veins', 'Craft an Ember Pickaxe (3 Ember Crystal, 1 Iron Ingot, 2 Sticks)');
    ST.onCompass(1, 0.6, 142, -18);
    ST.onTarget('Iron Ore');
    ST.onFlare(0);
    ST.onTag(2, 'Mira', 0.38, 0.47, 1); ST.onTag(3, 'Tobin', 0.63, 0.52, 1);
    ST.onChat('Mira joined the game'); ST.onChat('<Mira> found a cave entrance by the lake, heading down');
    ST.onChat('<Tobin> bring torches, it gets dark fast');
    ST.onDebug('60 fps  1.9 ms cpu\nxyz 104.5 / 41.0 / -87.2\nchunks 441  meshes 388\nlight 6 (sky 0, block 6)  Lumen 72\nlayer: Mossdeep');
    ST.onToast('Mossdeep Shrine relit by Mira', 2);
    ST.onToast('Requires Iron Pickaxe', 1);
    ST.onPickup(25, 2); ST.onPickup(257, 3);
    if (!P.has('still')) simTimer = setInterval(sim, 100);
    const scr = P.get('screen');
    if (scr) later(() => screen(scr), 200);
  }
  function sim() {
    simT += 0.1;
    lumen = Math.max(0, Math.min(100, 72 + Math.sin(simT * 0.35) * 55));
    ST.onStats(hp, 20, lumen, gm);
    ST.onCompass(1, 0.6 + Math.sin(simT * 0.5) * 0.9, 142 - (simT * 2 | 0) % 100, -18);
    if (flareCd > 0) { flareCd = Math.max(0, flareCd - 0.033); ST.onFlare(flareCd); }
    ST.onTag(2, 'Mira', 0.38 + Math.sin(simT) * 0.02, 0.47, 1);
    if (Math.abs(simT % 12 - 6) < 0.05) ST.onPickup(259, 1);
  }
  function screen(s) {
    if (s === 'inventory') window.STUI.openInv();
    else if (s === 'death') ST.onDeath('The Gloom consumed you. Stay in the light.');
    else if (s === 'victory') { ST.onTag(4, 'Ash', 0.5, 0.5, 0); ST.onVictory(); }
    else if (s === 'howto') window.STUI.openModal('howto');
    else if (s === 'settings') window.STUI.openModal('settings');
    else if (s === 'disconnect') { ST.onChat('Server is full (5/5 players). Try again later.'); ST.onDisconnect('Connection closed.'); }
    else if (s === 'banner') ST.onToast('The Mossdeep Shrine is lit!', 3);
    else if (s === 'hurt') { hp = 3; lumen = 8; ST.onStats(hp, 20, lumen, gm); ST.onHurt(4); }
    else if (s === 'flare') { flareCd = 0.6; ST.onFlare(flareCd); }
  }

  // keys the C++ side would normally handle (hotbar select, wheel, flare)
  window.addEventListener('keydown', (e) => {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    if (!document.getElementById('inv').classList.contains('hidden')) return;
    if (/^Digit[1-9]$/.test(e.code)) exports.st_select(e.code.charCodeAt(5) - 49);
    if (e.code === 'KeyQ' && flareCd <= 0 && lumen >= 25) { flareCd = 1; ST.onFlare(1); }
    if (e.code === 'KeyK') ST.onDeath('You were overwhelmed by Gloomlings.');
  });
  window.addEventListener('wheel', (e) => { if (document.getElementById('inv').classList.contains('hidden')) exports.st_select((sel + (e.deltaY > 0 ? 1 : 8)) % 9); });

  window.STMockModule = {
    exports,
    install(ctx) {
      ST = ctx.ST;
      Module.HEAPU8 = HEAP;
      Module.UTF8ToString = (s) => s;
      window.STMock = { screen, exports, inv, setStats(h, l, g) { hp = h; lumen = l; gm = g | 0; ST.onStats(hp, 20, lumen, gm); }, stop() { clearInterval(simTimer); } };
      ST.onBoot();
      const scr = P.get('screen');
      if (scr === 'loading') { document.getElementById('title').classList.add('hidden'); document.getElementById('loading').classList.remove('hidden'); ST.onStatus('Loading terrain… 64%'); }
      else if (scr === 'howto' || scr === 'settings') { if (!P.has('autostart')) screen(scr); }
    },
  };
})();
