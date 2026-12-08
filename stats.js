// Anonymous play statistics in the Wicklight Firebase database (see firebase/database.rules.json).
// Written by each browser about itself; nobody can read them back except the project owner.
// What is stored: the player's name, a country guessed from the time zone + language (no IP address, no location),
// device class / OS / browser / screen / graphics chip / frame rate, how they play (solo, host, join, server),
// sessions, minutes played, deaths, aircraft flown and first-time milestones. Settings -> "Share anonymous play stats" turns it off.
'use strict';
(function () {
  const OPT = 'wl.stats';
  const enabled = () => localStorage.getItem(OPT) !== 'off';
  const TZ = {"AD":"Europe/Andorra","AE":"Asia/Dubai","AF":"Asia/Kabul","AG":"America/Antigua","AI":"America/Anguilla","AL":"Europe/Tirane","AM":"Asia/Yerevan","AO":"Africa/Luanda","AQ":"Antarctica/Casey|Antarctica/Davis|Antarctica/DumontDUrville|Antarctica/Mawson|Antarctica/McMurdo|Antarctica/Palmer|Antarctica/Rothera|Antarctica/South_Pole|Antarctica/Syowa|Antarctica/Troll|Antarctica/Vostok","AR":"America/Argentina/Buenos_Aires|America/Argentina/Catamarca|America/Argentina/ComodRivadavia|America/Argentina/Cordoba|America/Argentina/Jujuy|America/Argentina/La_Rioja|America/Argentina/Mendoza|America/Argentina/Rio_Gallegos|America/Argentina/Salta|America/Argentina/San_Juan|America/Argentina/San_Luis|America/Argentina/Tucuman|America/Argentina/Ushuaia|America/Buenos_Aires|America/Catamarca|America/Cordoba|America/Jujuy|America/Mendoza|America/Rosario","AS":"Pacific/Pago_Pago|Pacific/Samoa|US/Samoa","AT":"Europe/Vienna","AU":"Antarctica/Macquarie|Australia/ACT|Australia/Adelaide|Australia/Brisbane|Australia/Broken_Hill|Australia/Canberra|Australia/Currie|Australia/Darwin|Australia/Eucla|Australia/Hobart|Australia/LHI|Australia/Lindeman|Australia/Lord_Howe|Australia/Melbourne|Australia/NSW|Australia/North|Australia/Perth|Australia/Queensland|Australia/South|Australia/Sydney|Australia/Tasmania|Australia/Victoria|Australia/West|Australia/Yancowinna","AW":"America/Aruba","AX":"Europe/Mariehamn","AZ":"Asia/Baku","BA":"Europe/Sarajevo","BB":"America/Barbados","BD":"Asia/Dacca|Asia/Dhaka","BE":"Europe/Brussels","BF":"Africa/Ouagadougou","BG":"Europe/Sofia","BH":"Asia/Bahrain","BI":"Africa/Bujumbura","BJ":"Africa/Porto-Novo","BL":"America/St_Barthelemy","BM":"Atlantic/Bermuda","BN":"Asia/Brunei","BO":"America/La_Paz","BQ":"America/Kralendijk","BR":"America/Araguaina|America/Bahia|America/Belem|America/Boa_Vista|America/Campo_Grande|America/Cuiaba|America/Eirunepe|America/Fortaleza|America/Maceio|America/Manaus|America/Noronha|America/Porto_Acre|America/Porto_Velho|America/Recife|America/Rio_Branco|America/Santarem|America/Sao_Paulo|Brazil/Acre|Brazil/DeNoronha|Brazil/East|Brazil/West","BS":"America/Nassau","BT":"Asia/Thimbu|Asia/Thimphu","BW":"Africa/Gaborone","BY":"Europe/Minsk","BZ":"America/Belize","CA":"America/Atikokan|America/Blanc-Sablon|America/Cambridge_Bay|America/Coral_Harbour|America/Creston|America/Dawson|America/Dawson_Creek|America/Edmonton|America/Fort_Nelson|America/Glace_Bay|America/Goose_Bay|America/Halifax|America/Inuvik|America/Iqaluit|America/Moncton|America/Montreal|America/Nipigon|America/Pangnirtung|America/Rainy_River|America/Rankin_Inlet|America/Regina|America/Resolute|America/St_Johns|America/Swift_Current|America/Thunder_Bay|America/Toronto|America/Vancouver|America/Whitehorse|America/Winnipeg|America/Yellowknife|Canada/Atlantic|Canada/Central|Canada/Eastern|Canada/Mountain|Canada/Newfoundland|Canada/Pacific|Canada/Saskatchewan|Canada/Yukon","CC":"Indian/Cocos","CD":"Africa/Kinshasa|Africa/Lubumbashi","CF":"Africa/Bangui","CG":"Africa/Brazzaville","CH":"Europe/Zurich","CI":"Africa/Abidjan","CK":"Pacific/Rarotonga","CL":"America/Coyhaique|America/Punta_Arenas|America/Santiago|Chile/Continental|Chile/EasterIsland|Pacific/Easter","CM":"Africa/Douala","CN":"Asia/Chongqing|Asia/Chungking|Asia/Harbin|Asia/Kashgar|Asia/Shanghai|Asia/Urumqi|PRC","CO":"America/Bogota","CR":"America/Costa_Rica","CU":"America/Havana|Cuba","CV":"Atlantic/Cape_Verde","CW":"America/Curacao","CX":"Indian/Christmas","CY":"Asia/Famagusta|Asia/Nicosia|Europe/Nicosia","CZ":"Europe/Prague","DE":"Europe/Berlin|Europe/Busingen","DJ":"Africa/Djibouti","DK":"Europe/Copenhagen","DM":"America/Dominica","DO":"America/Santo_Domingo","DZ":"Africa/Algiers","EC":"America/Guayaquil|Pacific/Galapagos","EE":"Europe/Tallinn","EG":"Africa/Cairo|Egypt","EH":"Africa/El_Aaiun","ER":"Africa/Asmara|Africa/Asmera","ES":"Africa/Ceuta|Atlantic/Canary|Europe/Madrid","ET":"Africa/Addis_Ababa","FI":"Europe/Helsinki","FJ":"Pacific/Fiji","FK":"Atlantic/Stanley","FM":"Pacific/Chuuk|Pacific/Kosrae|Pacific/Pohnpei|Pacific/Ponape|Pacific/Truk|Pacific/Yap","FO":"Atlantic/Faeroe|Atlantic/Faroe","FR":"Europe/Paris","GA":"Africa/Libreville","GB":"Europe/Belfast|Europe/London|GB|GB-Eire","GD":"America/Grenada","GE":"Asia/Tbilisi","GF":"America/Cayenne","GG":"Europe/Guernsey","GH":"Africa/Accra","GI":"Europe/Gibraltar","GL":"America/Danmarkshavn|America/Godthab|America/Nuuk|America/Scoresbysund|America/Thule","GM":"Africa/Banjul","GN":"Africa/Conakry","GP":"America/Guadeloupe","GQ":"Africa/Malabo","GR":"Europe/Athens","GS":"Atlantic/South_Georgia","GT":"America/Guatemala","GU":"Pacific/Guam","GW":"Africa/Bissau","GY":"America/Guyana","HK":"Asia/Hong_Kong|Hongkong","HN":"America/Tegucigalpa","HR":"Europe/Zagreb","HT":"America/Port-au-Prince","HU":"Europe/Budapest","ID":"Asia/Jakarta|Asia/Jayapura|Asia/Makassar|Asia/Pontianak|Asia/Ujung_Pandang","IE":"Eire|Europe/Dublin","IL":"Asia/Jerusalem|Asia/Tel_Aviv|Israel","IM":"Europe/Isle_of_Man","IN":"Asia/Calcutta|Asia/Kolkata","IO":"Indian/Chagos","IQ":"Asia/Baghdad","IR":"Asia/Tehran|Iran","IS":"Atlantic/Reykjavik|Iceland","IT":"Europe/Rome","JE":"Europe/Jersey","JM":"America/Jamaica|Jamaica","JO":"Asia/Amman","JP":"Asia/Tokyo|Japan","KE":"Africa/Nairobi","KG":"Asia/Bishkek","KH":"Asia/Phnom_Penh","KI":"Pacific/Enderbury|Pacific/Kanton|Pacific/Kiritimati|Pacific/Tarawa","KM":"Indian/Comoro","KN":"America/St_Kitts","KP":"Asia/Pyongyang","KR":"Asia/Seoul|ROK","KW":"Asia/Kuwait","KY":"America/Cayman","KZ":"Asia/Almaty|Asia/Aqtau|Asia/Aqtobe|Asia/Atyrau|Asia/Oral|Asia/Qostanay|Asia/Qyzylorda","LA":"Asia/Vientiane","LB":"Asia/Beirut","LC":"America/St_Lucia","LI":"Europe/Vaduz","LK":"Asia/Colombo","LR":"Africa/Monrovia","LS":"Africa/Maseru","LT":"Europe/Vilnius","LU":"Europe/Luxembourg","LV":"Europe/Riga","LY":"Africa/Tripoli|Libya","MA":"Africa/Casablanca","MC":"Europe/Monaco","MD":"Europe/Chisinau|Europe/Tiraspol","ME":"Europe/Podgorica","MF":"America/Marigot","MG":"Indian/Antananarivo","MH":"Kwajalein|Pacific/Kwajalein|Pacific/Majuro","MK":"Europe/Skopje","ML":"Africa/Bamako|Africa/Timbuktu","MM":"Asia/Rangoon|Asia/Yangon","MN":"Asia/Choibalsan|Asia/Hovd|Asia/Ulaanbaatar|Asia/Ulan_Bator","MO":"Asia/Macao|Asia/Macau","MP":"Pacific/Saipan","MQ":"America/Martinique","MR":"Africa/Nouakchott","MS":"America/Montserrat","MT":"Europe/Malta","MU":"Indian/Mauritius","MV":"Indian/Maldives","MW":"Africa/Blantyre","MX":"America/Bahia_Banderas|America/Cancun|America/Chihuahua|America/Ciudad_Juarez|America/Ensenada|America/Hermosillo|America/Matamoros|America/Mazatlan|America/Merida|America/Mexico_City|America/Monterrey|America/Ojinaga|America/Santa_Isabel|America/Tijuana|Mexico/BajaNorte|Mexico/BajaSur|Mexico/General","MY":"Asia/Kuala_Lumpur|Asia/Kuching","MZ":"Africa/Maputo","NA":"Africa/Windhoek","NC":"Pacific/Noumea","NE":"Africa/Niamey","NF":"Pacific/Norfolk","NG":"Africa/Lagos","NI":"America/Managua","NL":"Europe/Amsterdam","NO":"Atlantic/Jan_Mayen|Europe/Oslo","NP":"Asia/Kathmandu|Asia/Katmandu","NR":"Pacific/Nauru","NU":"Pacific/Niue","NZ":"NZ|NZ-CHAT|Pacific/Auckland|Pacific/Chatham","OM":"Asia/Muscat","PA":"America/Panama","PE":"America/Lima","PF":"Pacific/Gambier|Pacific/Marquesas|Pacific/Tahiti","PG":"Pacific/Bougainville|Pacific/Port_Moresby","PH":"Asia/Manila","PK":"Asia/Karachi","PL":"Europe/Warsaw|Poland","PM":"America/Miquelon","PN":"Pacific/Pitcairn","PR":"America/Puerto_Rico","PS":"Asia/Gaza|Asia/Hebron","PT":"Atlantic/Azores|Atlantic/Madeira|Europe/Lisbon|Portugal","PW":"Pacific/Palau","PY":"America/Asuncion","QA":"Asia/Qatar","RE":"Indian/Reunion","RO":"Europe/Bucharest","RS":"Europe/Belgrade","RU":"Asia/Anadyr|Asia/Barnaul|Asia/Chita|Asia/Irkutsk|Asia/Kamchatka|Asia/Khandyga|Asia/Krasnoyarsk|Asia/Magadan|Asia/Novokuznetsk|Asia/Novosibirsk|Asia/Omsk|Asia/Sakhalin|Asia/Srednekolymsk|Asia/Tomsk|Asia/Ust-Nera|Asia/Vladivostok|Asia/Yakutsk|Asia/Yekaterinburg|Europe/Astrakhan|Europe/Kaliningrad|Europe/Kirov|Europe/Moscow|Europe/Samara|Europe/Saratov|Europe/Ulyanovsk|Europe/Volgograd|W-SU","RW":"Africa/Kigali","SA":"Asia/Riyadh","SB":"Pacific/Guadalcanal","SC":"Indian/Mahe","SD":"Africa/Khartoum","SE":"Europe/Stockholm","SG":"Asia/Singapore|Singapore","SH":"Atlantic/St_Helena","SI":"Europe/Ljubljana","SJ":"Arctic/Longyearbyen","SK":"Europe/Bratislava","SL":"Africa/Freetown","SM":"Europe/San_Marino","SN":"Africa/Dakar","SO":"Africa/Mogadishu","SR":"America/Paramaribo","SS":"Africa/Juba","ST":"Africa/Sao_Tome","SV":"America/El_Salvador","SX":"America/Lower_Princes","SY":"Asia/Damascus","SZ":"Africa/Mbabane","TC":"America/Grand_Turk","TD":"Africa/Ndjamena","TF":"Indian/Kerguelen","TG":"Africa/Lome","TH":"Asia/Bangkok","TJ":"Asia/Dushanbe","TK":"Pacific/Fakaofo","TL":"Asia/Dili","TM":"Asia/Ashgabat|Asia/Ashkhabad","TN":"Africa/Tunis","TO":"Pacific/Tongatapu","TR":"Asia/Istanbul|Europe/Istanbul|Turkey","TT":"America/Port_of_Spain","TV":"Pacific/Funafuti","TW":"Asia/Taipei|ROC","TZ":"Africa/Dar_es_Salaam","UA":"Europe/Kiev|Europe/Kyiv|Europe/Simferopol|Europe/Uzhgorod|Europe/Zaporozhye","UG":"Africa/Kampala","UM":"Pacific/Midway|Pacific/Wake","US":"America/Adak|America/Anchorage|America/Atka|America/Boise|America/Chicago|America/Denver|America/Detroit|America/Fort_Wayne|America/Indiana/Indianapolis|America/Indiana/Knox|America/Indiana/Marengo|America/Indiana/Petersburg|America/Indiana/Tell_City|America/Indiana/Vevay|America/Indiana/Vincennes|America/Indiana/Winamac|America/Indianapolis|America/Juneau|America/Kentucky/Louisville|America/Kentucky/Monticello|America/Knox_IN|America/Los_Angeles|America/Louisville|America/Menominee|America/Metlakatla|America/New_York|America/Nome|America/North_Dakota/Beulah|America/North_Dakota/Center|America/North_Dakota/New_Salem|America/Phoenix|America/Shiprock|America/Sitka|America/Yakutat|Navajo|Pacific/Honolulu|Pacific/Johnston|US/Alaska|US/Aleutian|US/Arizona|US/Central|US/East-Indiana|US/Eastern|US/Hawaii|US/Indiana-Starke|US/Michigan|US/Mountain|US/Pacific","UY":"America/Montevideo","UZ":"Asia/Samarkand|Asia/Tashkent","VA":"Europe/Vatican","VC":"America/St_Vincent","VE":"America/Caracas","VG":"America/Tortola","VI":"America/St_Thomas|America/Virgin","VN":"Asia/Ho_Chi_Minh|Asia/Saigon","VU":"Pacific/Efate","WF":"Pacific/Wallis","WS":"Pacific/Apia","YE":"Asia/Aden","YT":"Indian/Mayotte","ZA":"Africa/Johannesburg","ZM":"Africa/Lusaka","ZW":"Africa/Harare"};
  let tzMap = null;
  function countryGuess() {
    let tz = '', lang = navigator.language || '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* */ }
    if (!tzMap) { tzMap = {}; for (const [cc, zones] of Object.entries(TZ)) for (const z of zones.split('|')) tzMap[z] = cc; }
    const byTz = tzMap[tz] || '';
    const m = /^[a-z]{2,3}[-_]([A-Z]{2})$/i.exec(lang);
    return { country: byTz || (m ? m[1].toUpperCase() : '') || '??', tz: tz.slice(0, 40), lang: lang.slice(0, 16) };
  }
  // "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2504) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 3060"
  function cleanGpu(g) {
    const m = /^ANGLE \((.*?), (.*), ([^,]*)\)$/.exec(g);
    if (m) g = m[2];
    return g.replace(/^ANGLE Metal Renderer: /, '').replace(/ Direct3D.*$/, '').replace(/\s*\(0x[0-9a-f]+\)/gi, '')
      .replace(/^Vulkan [0-9.]+ \((.*)\)$/, '$1').replace(/\s+/g, ' ').trim().slice(0, 60);
  }
  function device() {
    const ua = navigator.userAgent || '', uad = navigator.userAgentData;
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iOS'
      : /CrOS/.test(ua) ? 'ChromeOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
    const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung' : /Firefox\//.test(ua) ? 'Firefox'
      : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other';
    const touch = navigator.maxTouchPoints > 0;
    const short = Math.min(screen.width, screen.height);
    const mobile = (uad && uad.mobile) || /Mobi|iPhone|Android.*Mobile/.test(ua);
    const type = mobile ? 'phone' : (touch && (os === 'iOS' || os === 'Android' || short <= 900)) ? 'tablet' : 'desktop';
    let gpu = '';
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
      gpu = cleanGpu(String(gpu));
    } catch (e) { /* */ }
    return {
      type, os, browser, touch, gpu,
      screen: screen.width + 'x' + screen.height + '@' + (Math.round((devicePixelRatio || 1) * 100) / 100),
      cores: navigator.hardwareConcurrency || 0, mem: navigator.deviceMemory || 0,
    };
  }
  const ym = () => { const d = new Date(); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };

  let fb = null, mode = 'server', started = 0, loadMs = 0, fpsSum = 0, fpsN = 0, peak = 1, sessRef = null, seenMs = new Set(), q = [];
  const inc = (n) => firebase.database.ServerValue.increment(n);
  const NOW = () => firebase.database.ServerValue.TIMESTAMP;
  // public monthly totals (no names), shown at /playstats: every write is a +1 increment
  const pubKey = (k) => String(k).replace(/[^A-Za-z0-9_?]/g, '').slice(0, 40);
  function pub(keys) {
    later(({ db }) => { const up = {}; for (const k of keys) up[pubKey(k)] = inc(1); db.ref('stats/public/' + ym()).update(up).catch((e) => console.warn('[stats] public', e.message)); });
  }
  function later(fn) { if (fb) { try { fn(fb); } catch (e) { console.warn('[stats]', e); } } else q.push(fn); }

  async function begin() {
    if (!enabled() || !window.WLNet) return;
    try { fb = await WLNet.firebase(); } catch (e) { console.warn('[stats] off:', e.message); return; }
    const { db, uid } = fb, m = ym(), where = countryGuess(), dev = device();
    const name = (WLNet.playerName || localStorage.getItem('st.name') || 'Wanderer').slice(0, 24);
    const me = db.ref('stats/players/' + uid);
    const had = (await me.child('first').get()).val();
    const counted = (await me.child('pm').get()).val();   // last month this player was counted in the public totals
    const ms = (await me.child('m').get()).val() || {};
    for (const k of Object.keys(ms)) seenMs.add(k);
    const up = { name, last: NOW(), country: where.country, tz: where.tz, lang: where.lang, dev, sessions: inc(1) };
    if (!had) up.first = NOW();
    up.pm = m;
    await me.update(up);
    const pk = ['sessions', 'm_' + mode];
    if (counted !== m) pk.push('players', 'c_' + where.country, 'd_' + dev.type, 'os_' + dev.os, 'br_' + dev.browser);
    if (!had) pk.push('new');
    pub(pk);
    await db.ref('stats/months/' + m + '/' + uid).update({ name, country: where.country, type: dev.type, last: NOW(), s: inc(1), ['mode_' + mode]: inc(1) });
    sessRef = db.ref('stats/sessions/' + m).push();
    await sessRef.set({ uid, name, start: NOW(), min: 0, mode, country: where.country, type: dev.type, os: dev.os, browser: dev.browser, load: Math.round(loadMs), peak });
    for (const fn of q.splice(0)) later(fn);
    for (const k of earlyMs.splice(0)) milestone(k);
    setInterval(beat, 60000);
  }
  function beat() {
    if (!document.hidden) later(({ db, uid }) => {
      db.ref('stats/months/' + ym() + '/' + uid).update({ t: inc(1), last: NOW() });
      db.ref('stats/players/' + uid).update({ t: inc(1), last: NOW() });
      pub(['minutes']);
      if (sessRef) sessRef.update({ min: inc(1), fps: fpsN ? Math.round(fpsSum / fpsN) : 0, peak });
      fpsSum = 0; fpsN = 0;
    });
    const n = document.querySelectorAll('#tags > div').length + 1;   // other players' name tags + me
    if (n > peak) peak = Math.min(n, 5);
  }
  const earlyMs = [];
  function milestone(k) {
    k = String(k).replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!fb) { earlyMs.push(k); return; }   // wait until this player's past milestones are known
    if (!k || seenMs.has(k)) return;
    seenMs.add(k);
    later(({ db, uid }) => db.ref('stats/players/' + uid + '/m/' + k).set(NOW()));
    pub(['ms_' + k]);
  }
  function count(field) {
    later(({ db, uid }) => db.ref('stats/months/' + ym() + '/' + uid + '/' + field).set(inc(1)));
    pub([field === 'd' ? 'deaths' : 'flights']);
  }

  // ---- hooks into the UI (installed once ui.js has defined window.ST)
  const MILESTONES = new Set(['lamplighter_talk', 'beacon_lit', 'tide_repelled', 'hollow_open', 'lore_found', 'firefly_caught', 'map_opened', 'aurora']);
  function hook() {
    if (!window.ST || !window.WL) return setTimeout(hook, 200);
    const emit = WL.emit;
    WL.emit = function (ev, data) {
      if (ev === 'hint' && MILESTONES.has(data)) milestone(data);
      if (ev === 'netHosting') mode = 'host';
      return emit.apply(this, arguments);
    };
    const wrap = (name, fn) => { const o = ST[name]; ST[name] = function () { try { fn.apply(null, arguments); } catch (e) { /* */ } return o && o.apply(this, arguments); }; };
    wrap('onReady', () => { loadMs = performance.now() - started; mode = WLNet.hosting() ? 'host' : WLNet.joined() ? 'join' : mode; begin(); });
    wrap('onDeath', () => count('d'));
    wrap('onProgress', (mask) => { for (let i = 0; i < 8; i++) if (mask & (1 << i)) milestone('progress_' + i); });
    wrap('onVictory', () => milestone('dawn'));
    let lastCraft = -1, lastCraftT = 0;   // onCraft runs every frame in flight: count a flight when one starts
    wrap('onCraft', (craft) => {
      const t = performance.now();
      if (craft >= 0 && craft < 4 && (craft !== lastCraft || t - lastCraftT > 5000)) { milestone('fly_' + craft); count('air' + craft); }
      lastCraft = craft; lastCraftT = t;
    });
    wrap('onDebug', (t) => { const f = parseInt(t, 10); if (f > 0 && f < 500) { fpsSum += f; fpsN++; } });
  }
  hook();

  window.WLStats = {
    enabled, setEnabled(on) { localStorage.setItem(OPT, on ? 'on' : 'off'); },
    starting(m) { started = performance.now(); mode = m; },
  };
})();
