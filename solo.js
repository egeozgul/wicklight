// The Wicklight server (strata-server.wasm, built from server/*.cpp) running inside this Web Worker.
// Used for solo play and for hosting from the browser (web/net.js relays WebRTC peers in as extra connections).
//
// page -> worker: {cmd:'init', dir, files?, cloud?}   files = {name: base64} downloaded from the shared world
//                 {cmd:'open'|'drop', fd}             a player connected / left (fd 1 = this tab)
//                 {fd, b: ArrayBuffer}                one raw client message
//                 {cmd:'save'}                        save now (tab hidden / closing)
// worker -> page: {ready:1} · {fd, b} batch of [u32 LE length][message]... · {fd, closed:1}
//                 {upload: {name: base64}} world files changed since the last upload (cloud worlds only)
//                 {error}
'use strict';
let ready = false, syncing = false, again = false, dir = '/world', cloud = false;
const early = [], sent = new Map();   // file name -> mtime last uploaded

function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s) {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function worldFiles() { return FS.readdir(dir).filter((n) => n !== '.' && n !== '..' && !n.endsWith('.tmp')); }
function mtime(n) { return FS.stat(dir + '/' + n).mtime.getTime(); }

function uploadChanged() {
  if (!cloud) return;
  const out = {};
  let any = false;
  for (const n of worldFiles()) {
    const t = mtime(n);
    if (sent.get(n) === t) continue;
    sent.set(n, t);
    out[n] = b64(FS.readFile(dir + '/' + n));
    any = true;
  }
  if (any) postMessage({ upload: out });
}

self.soloSync = function () {   // called by the server after every save
  uploadChanged();
  if (syncing) { again = true; return; }
  syncing = true;
  FS.syncfs(false, (err) => {
    syncing = false;
    if (err) console.warn('[solo] local save failed', err);
    if (again) { again = false; self.soloSync(); }
  });
};

function deliver(fd, buf) {
  const u = new Uint8Array(buf);
  HEAPU8.set(u, Module._srv_buf(u.length));
  Module._srv_recv(fd, u.length);
}

function init(m) {
  dir = m.dir || '/world';
  cloud = !!m.cloud;
  let p = '';
  for (const part of dir.split('/').filter(Boolean)) { p += '/' + part; try { FS.mkdir(p); } catch (e) { /* exists */ } }
  FS.mount(IDBFS, {}, dir);
  FS.syncfs(true, (err) => {
    if (err) console.warn('[solo] could not read the local copy', err);
    try {
      if (m.files) {   // the shared copy wins over whatever this browser had
        for (const n of worldFiles()) if (!(n in m.files)) FS.unlink(dir + '/' + n);
        for (const [n, data] of Object.entries(m.files)) FS.writeFile(dir + '/' + n, unb64(data));
      }
      for (const n of worldFiles()) sent.set(n, mtime(n));
      const dp = Module.stringToNewUTF8(dir);
      Module._srv_init(dp, (Math.random() * 4294967296) >>> 0);
    } catch (x) { postMessage({ error: String(x) }); return; }
    ready = true;
    uploadChanged();   // a brand-new world: send its seed etc.
    postMessage({ ready: 1 });
    for (const d of early) handle(d);
    early.length = 0;
    setInterval(() => Module._srv_pump(performance.now()), 10);
  });
}

let runtime = false, pendingInit = null;
function handle(d) {
  if (d.b) deliver(d.fd, d.b);
  else if (d.cmd === 'open') Module._srv_open(d.fd);
  else if (d.cmd === 'drop') Module._srv_drop(d.fd);
  else if (d.cmd === 'save') Module._srv_save();
}
self.onmessage = (e) => {
  const d = e.data;
  if (d.cmd === 'init') { if (runtime) init(d); else pendingInit = d; }
  else if (ready) handle(d);
  else early.push(d);
};

self.Module = {
  print: (t) => console.log('[server] ' + t),
  printErr: (t) => console.warn('[server] ' + t),
  onAbort: (w) => postMessage({ error: String(w) }),
  onRuntimeInitialized() { runtime = true; if (pendingInit) init(pendingInit); },
};
importScripts('strata-server.js');
