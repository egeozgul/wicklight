// Wicklight v3 — tiny event bus + shared state for the v3 UI modules (light.js, world.js, flyer.js, life.js, progress.js).
// C++ talks to these modules with EM_ASM: `if (window.WL) WL.emit('name', data)`. Modules talk to C++ via Module.ccall.
(() => {
  const handlers = {};
  window.WL = {
    state: {},                                   // shared read-only-ish state, e.g. WL.state.lore (bitmask), WL.state.boons
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    emit(ev, data) { for (const fn of handlers[ev] || []) { try { fn(data); } catch (e) { console.error('WL', ev, e); } } },
    call(fn, ...args) {                          // call an exported C function (void or int args); safe before the client loads
      try { if (window.Module && Module.ccall) return Module.ccall(fn, 'number', args.map(a => typeof a === 'string' ? 'string' : 'number'), args); } catch (e) { console.error('WL.call', fn, e); }
      return 0;
    },
    // A module adds its own DOM with WL.mount('<div id=...>...</div>'); it is appended to <body>.
    mount(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); const el = t.content.firstElementChild; document.body.appendChild(el); return el; },
  };
})();
