// Wicklight connections that are not a plain WebSocket to a server:
//   solo        the server runs in this tab (web/solo.js), world kept in this browser
//   host:<wid>  the same, plus friends connect to this tab over WebRTC; the world lives in Firebase so anyone
//               in the group can host it next time (wid 'new' = start a new world)
//   join:<code> connect to a friend's tab by room code
// Firebase (Realtime Database + anonymous auth) only does matchmaking and world storage; gameplay goes
// browser to browser. The C++ client talks to whichever transport is open through WLNet.send / handlers.
'use strict';
(function () {
  const FIREBASE = {
    apiKey: 'AIzaSyAzoF5vXB8mFjLG9am6p2pRJOpj1wDwl6U',
    authDomain: 'wicklight-9ef55a.firebaseapp.com',
    databaseURL: 'https://wicklight-9ef55a-default-rtdb.firebaseio.com',
    projectId: 'wicklight-9ef55a',
    appId: '1:900503861659:web:1324b2ba95d6e4526a493e',
  };
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const CHUNK = 60000;          // data channel messages are split below this (browsers cap ~256 KB)
  const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

  let h = null;                 // handlers from the C++ client: {msg(Uint8Array), open(), lost(text)}
  let sendFn = () => {};
  const log = (...a) => console.log('[net]', ...a);
  const fbKey = (n) => n.replace(/\./g, ',');
  const fbName = (k) => k.replace(/,/g, '.');

  // ---------------------------------------------------------------- known worlds (this browser)
  const KNOWN = 'wl.worlds';
  function knownWorlds() { try { return JSON.parse(localStorage.getItem(KNOWN)) || []; } catch (e) { return []; } }
  function rememberWorld(id, name) {
    const l = knownWorlds().filter((w) => w.id !== id);
    l.unshift({ id, name: name || 'Shared world', last: Date.now() });
    localStorage.setItem(KNOWN, JSON.stringify(l.slice(0, 12)));
  }

  // ---------------------------------------------------------------- Firebase (loaded on demand)
  let fbReady = null;
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('could not load ' + src)); document.head.appendChild(s); });
  }
  function firebaseUp() {
    if (!fbReady) fbReady = (async () => {
      await loadScript('firebase-app-compat.js');
      await loadScript('firebase-auth-compat.js');
      await loadScript('firebase-database-compat.js');
      firebase.initializeApp(FIREBASE);
      const cred = await firebase.auth().signInAnonymously();
      return { db: firebase.database(), uid: cred.user.uid };
    })();
    return fbReady;
  }

  // ---------------------------------------------------------------- framing over a data channel
  // each data channel message = [u8 last?][bytes]; a whole payload is the concatenation up to a 'last' chunk
  function sendFramed(dc, u8) {
    for (let o = 0; o < u8.length || o === 0; o += CHUNK) {
      const part = u8.subarray(o, Math.min(u8.length, o + CHUNK));
      const m = new Uint8Array(part.length + 1);
      m[0] = o + CHUNK >= u8.length ? 1 : 0;
      m.set(part, 1);
      dc.send(m);
      if (u8.length === 0) break;
    }
  }
  function reassembler(onWhole) {
    let parts = [], size = 0;
    return (ev) => {
      const u = new Uint8Array(ev.data);
      parts.push(u.subarray(1)); size += u.length - 1;
      if (!u[0]) return;
      const whole = new Uint8Array(size); let o = 0;
      for (const p of parts) { whole.set(p, o); o += p.length; }
      parts = []; size = 0;
      onWhole(whole);
    };
  }
  // non-trickle ICE: wait until candidates are gathered so one offer/answer string is enough
  function gathered(pc) {
    return new Promise((res) => {
      if (pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, 5000);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }

  // ---------------------------------------------------------------- the in-tab server
  let worker = null;
  const peers = new Map();   // fd -> {dc, pc, pid}
  function startServer(dir, files, cloud, onUpload) {
    return new Promise((resolve, reject) => {
      worker = new Worker('solo.js');
      worker.onmessage = (e) => {
        const d = e.data;
        if (d.b) {
          if (d.fd === 1) h.msg(new Uint8Array(d.b));
          else { const p = peers.get(d.fd); if (p && p.dc.readyState === 'open') sendFramed(p.dc, new Uint8Array(d.b)); }
        } else if (d.closed) {
          const p = peers.get(d.fd);
          if (p) { peers.delete(d.fd); setTimeout(() => { try { p.pc.close(); } catch (x) { /* */ } }, 500); }
        } else if (d.upload) { if (onUpload) onUpload(d.upload); }
        else if (d.ready) { worker.postMessage({ cmd: 'open', fd: 1 }); resolve(); }
        else if (d.error) { console.error('[server]', d.error); reject(new Error(d.error)); h.lost('The world stopped unexpectedly.'); }
      };
      worker.onerror = (e) => { console.error('[server]', e.message); reject(new Error(e.message)); h.lost('The world stopped unexpectedly.'); };
      worker.postMessage({ cmd: 'init', dir, files, cloud });
      sendFn = (u8) => worker.postMessage({ fd: 1, b: u8.buffer }, [u8.buffer]);
      const save = () => { try { worker.postMessage({ cmd: 'save' }); } catch (x) { /* */ } };
      document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
      addEventListener('pagehide', save);
    });
  }

  async function openSolo() {
    WL.emit('netStatus', 'Starting your world…');
    await startServer('/world', null, false, null);
    h.open();
  }

  // ---------------------------------------------------------------- hosting
  let hosting = null, joined = null;   // {code, world, name}
  async function openHost(wid, worldName) {
    WL.emit('netStatus', 'Connecting to the world store…');
    const { db, uid } = await firebaseUp();
    const fresh = !wid || wid === 'new';
    if (fresh) wid = db.ref('worlds').push().key.replace(/^-/, 'w');
    const wref = db.ref('worlds/' + wid);
    // 1. take the host lock (fails if someone else is hosting this world right now)
    WL.emit('netStatus', 'Taking the world…');
    const lockRef = wref.child('lock');
    const me = { uid, t: firebase.database.ServerValue.TIMESTAMP, name: (WLNet.playerName || 'Host').slice(0, 40) };
    const lock = (await lockRef.get()).val();
    if (lock && lock.uid !== uid && Date.now() - lock.t < 90000) {
      throw new Error((lock.name || 'Someone') + ' is hosting this world right now. Join their room instead.');
    }
    try { await lockRef.set(me); } catch (e) { throw new Error('Someone else just started hosting this world.'); }
    lockRef.onDisconnect().remove();   // tab closed: the next player can host straight away
    // 2. download the world
    let files = null, meta = null;
    if (!fresh) {
      WL.emit('netStatus', 'Downloading the world…');
      const snap = (await wref.get()).val() || {};
      meta = snap.meta || null;
      files = {};
      for (const [k, v] of Object.entries(snap.files || {})) files[fbName(k)] = v;
    }
    const name = (meta && meta.name) || worldName || (WLNet.playerName || 'Wanderer') + "'s world";
    if (!meta) await wref.child('meta').set({ name: name.slice(0, 40), created: firebase.database.ServerValue.TIMESTAMP });
    rememberWorld(wid, name);
    // 3. run the server; changed files go back to the store after every save (every 20 s)
    let lost = false;
    const upload = (u) => {
      if (lost) return;
      const up = {};
      for (const [n, d] of Object.entries(u)) up[fbKey(n)] = d;
      wref.child('files').update(up).then(() => wref.child('meta/saved').set(firebase.database.ServerValue.TIMESTAMP))
        .catch((e) => { lost = true; console.warn('[net] upload refused', e); WL.emit('netWarn', 'This world is no longer saving: another player took over hosting it.'); });
    };
    WL.emit('netStatus', 'Starting the world…');
    await startServer('/w/' + wid, files, true, upload);
    // 4. open a room
    let code = '', room = null;
    for (let tries = 0; tries < 8; tries++) {
      code = Array.from({ length: 6 }, () => CODE_ABC[Math.floor(Math.random() * CODE_ABC.length)]).join('');
      room = db.ref('rooms/' + code);
      const ex = (await room.child('host').get()).val();
      if (ex && Date.now() - ex.t < 120000) continue;
      await room.child('host').set({ uid, t: firebase.database.ServerValue.TIMESTAMP, world: wid, name: name.slice(0, 40) });
      break;
    }
    room.child('host').onDisconnect().remove();
    const beat = setInterval(() => {
      room.child('host/t').set(firebase.database.ServerValue.TIMESTAMP).catch(() => {});
      if (!lost) lockRef.child('t').set(firebase.database.ServerValue.TIMESTAMP).catch(() => { lost = true; });
    }, 30000);
    addEventListener('pagehide', () => { clearInterval(beat); room.child('host').remove(); });
    // 5. answer joiners
    let nextFd = 2;
    room.child('peers').on('child_added', async (snap) => {
      const v = snap.val(), pid = snap.key;
      if (!v || !v.offer || v.answer || Date.now() - (v.t || 0) > 60000) return;
      const pc = new RTCPeerConnection({ iceServers: ICE });
      const fd = nextFd++;
      pc.ondatachannel = (ev) => {
        const dc = ev.channel; dc.binaryType = 'arraybuffer';
        const p = { dc, pc, pid };
        dc.onopen = () => { peers.set(fd, p); worker.postMessage({ cmd: 'open', fd }); log('peer', fd, 'connected'); };
        dc.onmessage = reassembler((u8) => worker.postMessage({ fd, b: u8.buffer }, [u8.buffer]));
        dc.onclose = () => { if (peers.has(fd)) { peers.delete(fd); worker.postMessage({ cmd: 'drop', fd }); log('peer', fd, 'left'); } };
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          if (peers.has(fd)) { peers.delete(fd); worker.postMessage({ cmd: 'drop', fd }); }
        }
      };
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp: v.offer });
        await pc.setLocalDescription(await pc.createAnswer());
        await gathered(pc);
        await snap.ref.update({ answer: pc.localDescription.sdp });
        setTimeout(() => snap.ref.remove().catch(() => {}), 30000);
      } catch (e) { console.warn('[net] could not answer a joiner', e); pc.close(); }
    });
    hosting = { code, world: wid, name };
    h.open();
    WL.emit('netHosting', hosting);
  }

  // ---------------------------------------------------------------- joining
  async function openJoin(code) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    WL.emit('netStatus', 'Looking for room ' + code + '…');
    const { db, uid } = await firebaseUp();
    const room = db.ref('rooms/' + code);
    const host = (await room.child('host').get()).val();
    if (!host || Date.now() - host.t > 120000) throw new Error('No game is open with the code ' + code + '. Check the code with your host.');
    WL.emit('netStatus', 'Connecting to ' + (host.name || 'the host') + '…');
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const dc = pc.createDataChannel('game', { ordered: true });
    dc.binaryType = 'arraybuffer';
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    const me = room.child('peers/' + uid);
    await me.set({ offer: pc.localDescription.sdp, t: firebase.database.ServerValue.TIMESTAMP });
    me.onDisconnect().remove();
    const answer = await new Promise((res, rej) => {
      const t = setTimeout(() => { me.child('answer').off(); rej(new Error('The host did not answer. Is their game still open?')); }, 25000);
      me.child('answer').on('value', (s) => { if (s.val()) { clearTimeout(t); me.child('answer').off(); res(s.val()); } });
    });
    await pc.setRemoteDescription({ type: 'answer', sdp: answer });
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('Could not reach the host directly. Your networks may block it (a relay server would be needed).')), 20000);
      dc.onopen = () => { clearTimeout(t); res(); };
    });
    me.remove().catch(() => {});
    dc.onmessage = reassembler((u8) => h.msg(u8));
    let gone = false;
    const end = () => { if (!gone) { gone = true; h.lost('The host closed the game.'); } };
    dc.onclose = end;
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') setTimeout(() => { if (pc.connectionState !== 'connected') end(); }, 4000); };
    // the store drops the room when the host's tab goes away: quicker than waiting for the connection to time out
    room.child('host').on('value', (sn) => { const v = sn.val(); if (!v || v.uid !== host.uid) { room.child('host').off(); end(); } });
    sendFn = (u8) => { if (dc.readyState === 'open') sendFramed(dc, u8); };
    rememberWorld(host.world, host.name);
    joined = { code, world: host.world, name: host.name };
    h.open();
    WL.emit('netJoined', { code, world: host.world, name: host.name });
  }

  // ---------------------------------------------------------------- API
  window.WLNet = {
    playerName: '',
    knownWorlds,
    isLocal: (url) => url === 'solo' || /^(host|join):/.test(url),
    open(url, handlers) {
      h = handlers;
      let p;
      if (url === 'solo') p = openSolo();
      else if (url.startsWith('host:')) { const [wid, ...nm] = url.slice(5).split('|'); p = openHost(wid, nm.join('|')); }
      else if (url.startsWith('join:')) p = openJoin(url.slice(5));
      else p = Promise.reject(new Error('unknown connection ' + url));
      p.catch((e) => { console.error('[net]', e); h.lost(e.message || String(e)); });
    },
    send(u8) { sendFn(u8); },
    firebase: firebaseUp,   // {db, uid} once signed in (web/stats.js uses it too)
    hosting: () => hosting,
    joined: () => joined,
  };
})();
