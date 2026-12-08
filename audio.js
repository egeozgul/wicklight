// Strata — The Long Night: procedural audio engine (window.STAudio). No audio files: every sound is synthesized.
// Contract: DESIGN.md §9. All functions are safe no-ops before init() and for unknown names.
//
// Structure
//   DSP kit (pure JS, Float32Array) -> RECIPES (one-shot SFX), LOOPS (seamless ambience), INSTS (music instruments)
//   Bank: renders everything into AudioBuffers in small time-budgeted jobs (idle callbacks), normalizes loudness.
//   Engine(ctx): bus graph (sfx / music / reverb -> limiter -> master), voices (24, oldest stolen),
//                positional panners, ambience loops, generative music layers with lookahead scheduling + crossfades.
(function () {
'use strict';
const G = typeof window !== 'undefined' ? window : globalThis;

// ----------------------------------------------------------------------------------------------------------------
// DSP kit
// ----------------------------------------------------------------------------------------------------------------
const TAU = Math.PI * 2;
const SIN_N = 4096, SIN_T = new Float32Array(SIN_N + 1);
for (let i = 0; i <= SIN_N; i++) SIN_T[i] = Math.sin(TAU * i / SIN_N);
const fsin = (x) => { const p = (x - Math.floor(x)) * SIN_N, i = p | 0; return SIN_T[i] + (SIN_T[i + 1] - SIN_T[i]) * (p - i); }; // sin(2*pi*x)
function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

class BQ { // RBJ biquad, direct form I
    constructor() { this.x1 = this.x2 = this.y1 = this.y2 = 0; this.b0 = 1; this.b1 = this.b2 = this.a1 = this.a2 = 0; }
    set(type, f, q, sr) {
        const w = TAU * Math.min(Math.max(f, 10), sr * 0.45) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * (q || 0.707));
        const a0 = 1 + al; let b0, b1, b2;
        if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
        else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
        else { b0 = al; b1 = 0; b2 = -al; } // bp, 0 dB peak
        this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = -2 * c / a0; this.a2 = (1 - al) / a0;
    }
    p(x) {
        const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
        this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y;
    }
}

function Syn(sr, seed) {
    const rnd = mulberry32(seed);
    const S = { sr, rnd };
    S.r = (a, b) => a + (b - a) * rnd();
    S.pick = (arr) => arr[(rnd() * arr.length) | 0];
    S.buf = (sec) => new Float32Array(Math.max(1, Math.ceil(sec * sr)));
    // Filtered noise. o: type lp|hp|bp|none, f, f2 (exp sweep), q, a, h, d (decay tau), g, o2 (2nd filter stage), am [rate, depth]
    S.noise = (b, t0, o) => {
        const a = o.a ?? 0.001, h = o.h ?? 0, d = o.d ?? 0.05, g = o.g ?? 1;
        const dur = o.dur ?? (a + h + d * 7);
        const s0 = Math.max(0, (t0 * sr) | 0), n = Math.min(b.length - s0, (dur * sr) | 0);
        if (n <= 0) return;
        const type = o.type || 'bp', f1 = o.f || 1000, f2 = o.f2 || f1, q = o.q || 0.707;
        const bq = new BQ(), bq2 = o.o2 ? new BQ() : null, fade = Math.min(n, (0.003 * sr) | 0);
        const am = o.am;
        const sweep = f2 !== f1; let ed = 1; const kd = Math.exp(-1 / (d * sr)), sa = a * sr, sh = (a + h) * sr;
        for (let i = 0; i < n; i++) {
            if (type !== 'none' && (i === 0 || (sweep && (i & 15) === 0))) {
                const f = f1 * Math.pow(f2 / f1, i / n); bq.set(type, f, q, sr); if (bq2) bq2.set(type, f, q, sr);
            }
            const t = i / sr;
            let e = (i < sa ? i / sa : (i < sh ? 1 : (ed *= kd))) * g;
            if (am) e *= 1 - am[1] * (0.5 + 0.5 * Math.sin(TAU * am[0] * t));
            if (i > n - fade) e *= (n - i) / fade;
            let y = rnd() * 2 - 1;
            if (type !== 'none') { y = bq.p(y); if (bq2) y = bq2.p(y); }
            b[s0 + i] += y * e;
        }
    };
    // Oscillator. o: f, f2 (exp glide over gt or dur), w sine|tri|saw|sq, a, h, d, g, vib [rate, depth ratio], fm [ratio, index]
    S.tone = (b, t0, o) => {
        const a = o.a ?? 0.002, h = o.h ?? 0, d = o.d ?? 0.1, g = o.g ?? 1;
        const dur = o.dur ?? (a + h + d * 7);
        const s0 = Math.max(0, (t0 * sr) | 0), n = Math.min(b.length - s0, (dur * sr) | 0);
        if (n <= 0) return;
        const f1 = o.f, f2 = o.f2 ?? f1, gt = o.gt ?? dur, w = o.w || 'sine', vib = o.vib, fm = o.fm;
        let ph = o.ph ?? rnd(), fph = 0; const fade = Math.min(n, (0.003 * sr) | 0);
        const glide = f2 !== f1, lr = Math.log(f2 / f1); let ed = 1; const kd = Math.exp(-1 / (d * sr)), sa = a * sr, sh = (a + h) * sr;
        for (let i = 0; i < n; i++) {
            const t = i / sr;
            let f = glide ? f1 * Math.exp(lr * Math.min(1, t / gt)) : f1;
            if (vib) f *= 1 + vib[1] * fsin(vib[0] * t);
            let p = ph;
            if (fm) { fph += f * fm[0] / sr; p += fm[1] * fsin(fph) / TAU; }
            ph += f / sr; if (ph > 1) ph -= 1;
            const x = p - Math.floor(p);
            let y;
            if (w === 'sine') y = fsin(x);
            else if (w === 'tri') y = 1 - 4 * Math.abs(x - 0.5);
            else if (w === 'saw') y = 2 * x - 1;
            else y = x < 0.5 ? 1 : -1;
            let e = (i < sa ? i / sa : (i < sh ? 1 : (ed *= kd))) * g;
            if (i > n - fade) e *= (n - i) / fade;
            b[s0 + i] += y * e;
        }
    };
    // Bank of damped resonators (recursive): parts [[freq, amp, tau], ...]. o: g, a (soft attack tau)
    S.modal = (b, t0, parts, o = {}) => {
        const g = o.g ?? 1, at = o.a ?? 0.0004, s0 = Math.max(0, (t0 * sr) | 0);
        for (const [f, amp, tau] of parts) {
            if (f >= sr * 0.48) continue;
            const n = Math.min(b.length - s0, (tau * 9 * sr) | 0);
            if (n <= 0) continue;
            const w = TAU * f / sr, r = Math.exp(-1 / (tau * sr)), c = 2 * r * Math.cos(w), r2 = r * r;
            const ph = rnd() * TAU, A = amp * g;
            let y2 = A * Math.sin(ph - w) / r, y1 = A * Math.sin(ph);
            const ka = Math.exp(-1 / (at * sr)); let ea = 1;
            for (let i = 0; i < n; i++) {
                b[s0 + i] += y1 * (1 - ea); if (ea > 1e-7) ea *= ka; else ea = 0;
                const y = c * y1 - r2 * y2; y2 = y1; y1 = y;
            }
        }
    };
    S.grains = (t0, dur, n, fn, skew = 1) => { for (let k = 0; k < n; k++) fn(t0 + Math.pow(rnd(), skew) * dur, k); };
    S.filt = (b, type, f, q) => { const bq = new BQ(); bq.set(type, f, q || 0.707, sr); for (let i = 0; i < b.length; i++) b[i] = bq.p(b[i]); return b; };
    S.drive = (b, k) => { const n = Math.tanh(k); for (let i = 0; i < b.length; i++) b[i] = Math.tanh(b[i] * k) / n; return b; };
    return S;
}

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ----------------------------------------------------------------------------------------------------------------
// SFX recipes. Each: (S) => Float32Array  (S.v = variant index; randomness from S.r / S.rnd)
// ----------------------------------------------------------------------------------------------------------------
const MATS = ['stone', 'wood', 'dirt', 'grass', 'sand', 'snow', 'glass', 'wool', 'metal', 'crystal'];
const R = {};
const thump = (S, b, t, f, d, g) => { S.tone(b, t, { f: f * 1.6, f2: f, gt: d, d, g }); S.noise(b, t, { type: 'lp', f: f * 3, d: d * 0.8, g: g * 0.8 }); };
const PENTA_HI = [84, 86, 88, 91, 93, 96, 98];

const MAT = {
    stone: {
        step(S, b) { thump(S, b, 0, S.r(90, 120), 0.02, 0.7); S.noise(b, 0, { f: S.r(1800, 2800), q: 1.2, d: 0.01, g: 1.2 });
            S.grains(0.004, 0.04, 3, (t) => S.noise(b, t, { f: S.r(3000, 5500), q: 2, d: 0.003, g: 0.6 })); },
        dig(S, b) { S.noise(b, 0, { type: 'hp', f: 2500, d: 0.006, g: 1.3 }); const f = S.r(1600, 2600);
            S.modal(b, 0, [[f, 1, 0.03], [f * 2.31, 0.5, 0.02], [f * 3.7, 0.25, 0.012]], { g: 0.25 });
            S.grains(0.01, 0.12, 7, (t) => S.noise(b, t, { f: S.r(1500, 4000), q: 1.5, d: 0.008, g: 0.5 }), 1.5); thump(S, b, 0, 110, 0.03, 0.6); },
        break(S, b) { thump(S, b, 0, S.r(60, 80), 0.08, 0.9); S.noise(b, 0, { type: 'lp', f: 700, d: 0.12, g: 0.7 });
            S.grains(0, 0.36, 20, (t) => S.noise(b, t, { f: S.r(700, 3500), q: 1.5, d: S.r(0.008, 0.025), g: S.r(0.4, 1) }), 1.6); },
        place(S, b) { thump(S, b, 0, S.r(85, 110), 0.035, 1); S.noise(b, 0, { type: 'lp', f: 450, d: 0.03, g: 0.6 }); S.noise(b, 0, { f: 2800, q: 1.2, d: 0.006, g: 1.4 });
            const f = S.r(900, 1300); S.modal(b, 0, [[f, 1, 0.02], [f * 2.31, 0.4, 0.012]], { g: 0.2 }); },
    },
    wood: {
        step(S, b) { const f = S.r(200, 290); S.modal(b, 0, [[f, 1, 0.045], [f * 2.43, 0.5, 0.03], [f * 4.1, 0.22, 0.015]], { g: 0.5 });
            S.noise(b, 0, { f: 1200, q: 1, d: 0.006, g: 0.6 }); thump(S, b, 0, 90, 0.02, 0.4); },
        dig(S, b) { const f = S.r(300, 430); S.modal(b, 0, [[f, 1, 0.07], [f * 2.6, 0.55, 0.04], [f * 4.3, 0.3, 0.02]], { g: 0.5 });
            S.noise(b, 0, { f: 1800, q: 0.8, d: 0.01, g: 1 }); S.noise(b, 0.002, { type: 'hp', f: 3000, d: 0.004, g: 0.5 }); },
        break(S, b) { S.noise(b, 0, { type: 'hp', f: 1800, d: 0.025, g: 1 }); const f = S.r(170, 240);
            S.modal(b, 0, [[f, 1, 0.1], [f * 2.5, 0.5, 0.06], [f * 4.2, 0.3, 0.03]], { g: 0.5 });
            S.grains(0.01, 0.25, 11, (t) => { const ff = S.r(900, 2200); S.modal(b, t, [[ff, 1, 0.012], [ff * 2.7, 0.4, 0.008]], { g: 0.25 }); S.noise(b, t, { f: S.r(2000, 5000), q: 2, d: 0.004, g: 0.4 }); }, 1.5); },
        place(S, b) { const f = S.r(150, 210); S.modal(b, 0, [[f, 1, 0.06], [f * 2.4, 0.4, 0.035]], { g: 0.6 }); thump(S, b, 0, 80, 0.03, 0.7); },
    },
    dirt: {
        step(S, b) { S.grains(0, 0.08, 10, (t) => S.noise(b, t, { f: S.r(400, 1200), q: 0.7, d: S.r(0.006, 0.014), g: S.r(0.3, 0.7) })); thump(S, b, 0, 70, 0.03, 0.8); },
        dig(S, b) { S.grains(0, 0.15, 16, (t) => S.noise(b, t, { f: S.r(300, 1500), q: 0.8, d: S.r(0.01, 0.02), g: S.r(0.3, 0.7) }), 1.3); thump(S, b, 0, 75, 0.04, 0.7); },
        break(S, b) { S.grains(0, 0.3, 26, (t) => S.noise(b, t, { f: S.r(250, 1400), q: 0.8, d: S.r(0.01, 0.025), g: S.r(0.3, 0.8) }), 1.5);
            thump(S, b, 0, 60, 0.06, 0.8); S.noise(b, 0, { type: 'lp', f: 500, a: 0.01, d: 0.08, g: 0.5 }); },
        place(S, b) { thump(S, b, 0, 70, 0.04, 1); S.grains(0, 0.05, 6, (t) => S.noise(b, t, { f: S.r(400, 1000), q: 0.8, d: 0.01, g: 0.4 })); },
    },
    grass: {
        step(S, b) { MAT.dirt.step(S, b); S.grains(0, 0.1, 12, (t) => S.noise(b, t, { f: S.r(3000, 6500), q: 1.2, d: S.r(0.004, 0.009), g: S.r(0.2, 0.45) })); },
        dig(S, b) { MAT.dirt.dig(S, b); S.grains(0, 0.15, 16, (t) => S.noise(b, t, { f: S.r(3000, 7000), q: 1.2, d: 0.007, g: S.r(0.2, 0.45) })); },
        break(S, b) { MAT.dirt.break(S, b); S.noise(b, 0, { f: 4500, f2: 2500, q: 0.8, a: 0.01, d: 0.08, g: 0.35 });
            S.grains(0, 0.3, 22, (t) => S.noise(b, t, { f: S.r(3000, 7000), q: 1.2, d: 0.008, g: S.r(0.2, 0.5) }), 1.4); },
        place(S, b) { MAT.dirt.place(S, b); S.grains(0, 0.06, 8, (t) => S.noise(b, t, { f: S.r(3000, 6000), q: 1.2, d: 0.006, g: 0.3 })); },
    },
    sand: {
        step(S, b) { S.noise(b, 0, { f: S.r(2800, 4200), q: 0.6, a: 0.012, d: 0.04, g: 0.9 }); S.grains(0, 0.06, 20, (t) => S.noise(b, t, { type: 'hp', f: 4000, d: 0.002, g: 0.25 })); thump(S, b, 0, 70, 0.02, 0.3); },
        dig(S, b) { S.noise(b, 0, { f: 5000, f2: 2400, q: 0.6, a: 0.02, h: 0.04, d: 0.05, g: 0.9 }); S.grains(0, 0.12, 30, (t) => S.noise(b, t, { type: 'hp', f: 3500, d: 0.002, g: 0.25 })); },
        break(S, b) { S.noise(b, 0, { f: 4000, f2: 1800, q: 0.6, a: 0.02, h: 0.12, d: 0.1, g: 0.9 }); S.noise(b, 0, { type: 'lp', f: 400, a: 0.01, d: 0.08, g: 0.4 });
            S.grains(0, 0.3, 40, (t) => S.noise(b, t, { type: 'hp', f: 3000, d: 0.003, g: 0.2 })); },
        place(S, b) { S.noise(b, 0, { f: 3000, q: 0.7, a: 0.008, d: 0.035, g: 0.8 }); thump(S, b, 0, 70, 0.03, 0.6); },
    },
    snow: {
        step(S, b) { S.grains(0, 0.09, 16, (t) => S.noise(b, t, { f: S.r(1500, 3500), q: 2, d: S.r(0.003, 0.007), g: S.r(0.4, 0.9) }), 0.8);
            const f = S.r(950, 1350); S.tone(b, 0.01, { f, f2: f * 0.82, w: 'tri', a: 0.006, d: 0.025, g: 0.14, vib: [55, 0.05] }); thump(S, b, 0, 80, 0.02, 0.35); },
        dig(S, b) { S.grains(0, 0.14, 24, (t) => S.noise(b, t, { f: S.r(1500, 4000), q: 2, d: S.r(0.003, 0.008), g: S.r(0.4, 0.9) }), 1.2);
            S.noise(b, 0, { f: 5000, q: 0.7, a: 0.01, d: 0.04, g: 0.25 }); },
        break(S, b) { S.grains(0, 0.3, 40, (t) => S.noise(b, t, { f: S.r(1200, 4500), q: 2, d: S.r(0.003, 0.01), g: S.r(0.3, 0.9) }), 1.5);
            S.noise(b, 0, { f: 4000, f2: 2000, q: 0.6, a: 0.01, d: 0.1, g: 0.3 }); thump(S, b, 0, 70, 0.04, 0.4); },
        place(S, b) { S.grains(0, 0.06, 12, (t) => S.noise(b, t, { f: S.r(1500, 3500), q: 2, d: 0.005, g: 0.7 })); thump(S, b, 0, 80, 0.03, 0.6); },
    },
    glass: {
        step(S, b) { const f = S.r(2200, 3200); S.modal(b, 0, [[f, 1, 0.04], [f * 2.71, 0.5, 0.025], [f * 5.2, 0.25, 0.012]], { g: 0.4 }); thump(S, b, 0, 100, 0.02, 0.4); },
        dig(S, b) { const f = S.r(2600, 3800); S.modal(b, 0, [[f, 1, 0.06], [f * 2.71, 0.5, 0.03]], { g: 0.4 }); S.noise(b, 0, { f: 6000, q: 3, d: 0.02, g: 0.5 }); },
        break(S, b) { S.noise(b, 0, { type: 'hp', f: 2500, d: 0.05, g: 1 }); thump(S, b, 0, 90, 0.04, 0.5);
            S.grains(0, 0.45, 26, (t) => { const f = S.r(2500, 8500); S.modal(b, t, [[f, 1, S.r(0.02, 0.08)], [f * 2.4, 0.4, 0.015]], { g: S.r(0.1, 0.35) }); }, 1.8); },
        place(S, b) { MAT.glass.step(S, b); thump(S, b, 0, 110, 0.03, 0.6); },
    },
    wool: {
        step(S, b) { S.noise(b, 0, { type: 'lp', f: 380, a: 0.012, d: 0.035, g: 1, o2: true }); },
        dig(S, b) { S.noise(b, 0, { type: 'lp', f: 520, a: 0.01, h: 0.03, d: 0.05, g: 1, o2: true }); S.noise(b, 0, { f: 1500, q: 0.7, a: 0.02, d: 0.03, g: 0.1 }); },
        break(S, b) { S.noise(b, 0, { type: 'lp', f: 650, a: 0.02, h: 0.06, d: 0.09, g: 1, o2: true }); S.grains(0, 0.2, 8, (t) => S.noise(b, t, { type: 'lp', f: 400, a: 0.005, d: 0.02, g: 0.6 })); },
        place(S, b) { S.noise(b, 0, { type: 'lp', f: 300, a: 0.006, d: 0.045, g: 1, o2: true }); },
    },
    metal: {
        step(S, b) { const f = S.r(480, 680); S.modal(b, 0, [[f, 1, 0.07], [f * 2.76, 0.6, 0.05], [f * 5.4, 0.4, 0.03], [f * 8.93, 0.2, 0.015]], { g: 0.3 });
            S.noise(b, 0, { f: 4000, q: 1.5, d: 0.003, g: 0.6 }); thump(S, b, 0, 90, 0.02, 0.4); },
        dig(S, b) { const f = S.r(800, 1150); S.modal(b, 0, [[f, 1, 0.14], [f * 2.76, 0.6, 0.09], [f * 5.4, 0.4, 0.05], [f * 8.93, 0.25, 0.03]], { g: 0.3 });
            S.noise(b, 0, { type: 'hp', f: 3000, d: 0.005, g: 1 }); },
        break(S, b) { const f = S.r(280, 380); S.modal(b, 0, [[f, 1, 0.3], [f * 2.76, 0.7, 0.2], [f * 5.4, 0.5, 0.12], [f * 8.93, 0.3, 0.06], [f * 1.5, 0.4, 0.15]], { g: 0.3 });
            S.noise(b, 0, { type: 'hp', f: 2000, d: 0.01, g: 1 }); thump(S, b, 0, 70, 0.05, 0.6);
            S.grains(0.05, 0.35, 8, (t) => { const ff = S.r(1500, 4000); S.modal(b, t, [[ff, 1, 0.03], [ff * 2.76, 0.5, 0.02]], { g: 0.12 }); }); },
        place(S, b) { const f = S.r(380, 520); S.modal(b, 0, [[f, 1, 0.1], [f * 2.76, 0.5, 0.07], [f * 5.4, 0.3, 0.04]], { g: 0.3 }); thump(S, b, 0, 85, 0.035, 0.8); },
    },
    crystal: {
        step(S, b) { const f = mtof(S.pick(PENTA_HI) - 12); S.modal(b, 0, [[f, 1, 0.22], [f * 2, 0.4, 0.15], [f * 3.01, 0.2, 0.08], [f * 4.16, 0.15, 0.05]], { g: 0.25, a: 0.002 }); thump(S, b, 0, 100, 0.02, 0.35); },
        dig(S, b) { const f = mtof(S.pick(PENTA_HI)); S.modal(b, 0, [[f, 1, 0.3], [f * 2, 0.4, 0.2], [f * 2.98, 0.2, 0.1]], { g: 0.25, a: 0.002 }); S.noise(b, 0, { f: 6500, q: 2, d: 0.015, g: 0.35 }); },
        break(S, b) { const base = S.r(0, 3) | 0; S.noise(b, 0, { type: 'hp', f: 6000, a: 0.01, d: 0.25, g: 0.2 });
            for (let k = 0; k < 6; k++) { const f = mtof(PENTA_HI[Math.max(0, 6 - k - base)] - (k > 3 ? 12 : 0)); S.modal(b, k * S.r(0.05, 0.09), [[f, 1, 0.35], [f * 2, 0.35, 0.2], [f * 3.01, 0.15, 0.1]], { g: 0.2 * (1 - k * 0.08), a: 0.002 }); } },
        place(S, b) { const f = mtof(S.pick(PENTA_HI) - 12); S.modal(b, 0, [[f, 1, 0.3], [f * 2, 0.35, 0.2], [f * 4.16, 0.12, 0.06]], { g: 0.25, a: 0.002 }); thump(S, b, 0, 90, 0.03, 0.5); },
    },
};
const MAT_DUR = { step: 0.22, dig: 0.3, break: 0.6, place: 0.3 };
const MAT_DUR_X = { metal: 2.2, crystal: 3, glass: 1.4 };
for (const m of MATS) for (const k of ['step', 'dig', 'break', 'place'])
    R[`${k}_${m}`] = (S) => { const b = S.buf(MAT_DUR[k] * (MAT_DUR_X[m] || 1)); MAT[m][k](S, b); return b; };

// Named effects
const E = {
    swing(S) { const b = S.buf(0.25); S.noise(b, 0, { f: 400, f2: 1600, q: 1.2, a: 0.07, d: 0.04, g: 1, dur: 0.24 }); return b; },
    hit(S) { const b = S.buf(0.25); thump(S, b, 0, S.r(70, 95), 0.05, 1); S.noise(b, 0, { f: S.r(900, 1400), q: 0.9, d: 0.025, g: 1 }); S.noise(b, 0, { type: 'hp', f: 3000, d: 0.004, g: 0.5 }); return b; },
    hurt(S) { const b = S.buf(0.5); thump(S, b, 0, 75, 0.06, 1); S.tone(b, 0, { f: S.r(330, 380), f2: 190, w: 'saw', a: 0.005, d: 0.08, g: 0.25 }); S.filt(b, 'lp', 1600, 0.8);
        S.noise(b, 0, { f: 800, q: 1.5, a: 0.01, d: 0.06, g: 0.4 }); return b; },
    death(S) { const b = S.buf(2.6); for (const [m, g] of [[45, 1], [52, 0.6], [56, 0.4]]) S.tone(b, 0, { f: mtof(m), f2: mtof(m - 7), gt: 2, w: 'saw', a: 0.05, h: 0.4, d: 0.5, g: g * 0.3, dur: 2.5 });
        S.filt(b, 'lp', 900, 0.7); thump(S, b, 0, 55, 0.2, 1); S.noise(b, 0, { type: 'lp', f: 300, f2: 80, a: 0.05, h: 0.5, d: 0.5, g: 0.5, dur: 2.5 }); return b; },
    respawn(S) { const b = S.buf(2.2); [62, 66, 69, 74, 78].forEach((m, i) => S.tone(b, i * 0.12, { f: mtof(m), a: 0.25, h: 0.3, d: 0.4, g: 0.18, dur: 2 }));
        S.noise(b, 0, { type: 'hp', f: 5000, f2: 9000, a: 0.8, d: 0.4, g: 0.25, dur: 2.1 }); return b; },
    pickup(S) { const b = S.buf(0.25); const m = S.pick([79, 81, 84]); S.tone(b, 0, { f: mtof(m), w: 'tri', a: 0.002, d: 0.03, g: 0.6 }); S.tone(b, 0.05, { f: mtof(m + 7), w: 'tri', a: 0.002, d: 0.05, g: 0.6 }); return b; },
    craft(S) { const b = S.buf(0.7); for (let k = 0; k < 2; k++) { const f = S.r(700, 900); S.modal(b, k * 0.11, [[f, 1, 0.05], [f * 2.76, 0.5, 0.03]], { g: 0.4 }); S.noise(b, k * 0.11, { f: 2500, q: 1, d: 0.006, g: 0.6 }); }
        [84, 88, 91].forEach((m, i) => S.modal(b, 0.25 + i * 0.06, [[mtof(m), 1, 0.25], [mtof(m) * 2, 0.3, 0.12]], { g: 0.15 })); return b; },
    equip(S) { const b = S.buf(0.3); S.noise(b, 0, { f: 1800, f2: 900, q: 0.8, a: 0.02, d: 0.03, g: 0.6 }); const f = S.r(1800, 2400); S.modal(b, 0.04, [[f, 1, 0.05], [f * 2.7, 0.4, 0.03]], { g: 0.3 }); return b; },
    ui_click(S) { const b = S.buf(0.08); S.noise(b, 0, { f: 3500, q: 1.5, d: 0.002, g: 1 }); S.tone(b, 0, { f: 1900, a: 0.001, d: 0.008, g: 0.4 }); return b; },
    ui_open(S) { const b = S.buf(0.3); S.tone(b, 0, { f: mtof(74), w: 'tri', a: 0.004, d: 0.04, g: 0.5 }); S.tone(b, 0.06, { f: mtof(79), w: 'tri', a: 0.004, d: 0.06, g: 0.5 }); S.noise(b, 0, { f: 800, f2: 2500, q: 1, a: 0.05, d: 0.03, g: 0.25 }); return b; },
    ui_close(S) { const b = S.buf(0.3); S.tone(b, 0, { f: mtof(79), w: 'tri', a: 0.004, d: 0.04, g: 0.5 }); S.tone(b, 0.06, { f: mtof(72), w: 'tri', a: 0.004, d: 0.06, g: 0.5 }); S.noise(b, 0, { f: 2500, f2: 800, q: 1, a: 0.05, d: 0.03, g: 0.25 }); return b; },
    flare(S) { const b = S.buf(2.2); thump(S, b, 0, 50, 0.2, 1); S.noise(b, 0, { f: 600, f2: 4000, q: 0.7, a: 0.08, d: 0.25, g: 0.9 });
        [69, 76, 81, 85, 88].forEach((m, i) => S.tone(b, 0.05, { f: mtof(m), a: 0.03, h: 0.2, d: 0.35, g: 0.12 - i * 0.012, vib: [5 + i, 0.004], dur: 2 }));
        S.noise(b, 0.05, { type: 'hp', f: 6000, a: 0.05, d: 0.5, g: 0.3, dur: 2 }); return b; },
    land(S) { const b = S.buf(0.35); thump(S, b, 0, S.r(55, 70), 0.06, 1); S.noise(b, 0, { type: 'lp', f: 900, d: 0.04, g: 0.7 }); S.grains(0, 0.1, 6, (t) => S.noise(b, t, { f: S.r(500, 1500), q: 1, d: 0.01, g: 0.3 })); return b; },
    splash(S) { const b = S.buf(0.9); S.noise(b, 0, { f: 1500, f2: 700, q: 0.5, a: 0.005, d: 0.12, g: 1 }); S.noise(b, 0, { type: 'hp', f: 4000, d: 0.1, g: 0.4 });
        S.grains(0.03, 0.5, 9, (t) => { const f = S.r(500, 1400); S.tone(b, t, { f, f2: f * 1.8, gt: 0.03, a: 0.002, d: 0.025, g: 0.25 }); }, 1.4); return b; },
    glide_start(S) { const b = S.buf(0.6); S.noise(b, 0, { f: 1200, q: 1.5, d: 0.012, g: 1 }); S.noise(b, 0.01, { f: 400, f2: 2200, q: 0.6, a: 0.2, d: 0.12, g: 0.7, dur: 0.55 }); return b; },
    grapple_fire(S) { const b = S.buf(0.5); S.noise(b, 0, { type: 'hp', f: 2500, d: 0.005, g: 1 }); S.tone(b, 0, { f: 1800, f2: 500, gt: 0.3, w: 'saw', a: 0.003, h: 0.15, d: 0.08, g: 0.15 });
        S.noise(b, 0.01, { f: 3000, f2: 1200, q: 2, a: 0.01, h: 0.15, d: 0.06, g: 0.5 }); S.filt(b, 'lp', 6000); return b; },
    grapple_hit(S) { const b = S.buf(0.6); const f = S.r(900, 1200); S.modal(b, 0, [[f, 1, 0.08], [f * 2.76, 0.6, 0.05], [f * 5.4, 0.3, 0.03]], { g: 0.3 }); thump(S, b, 0, 95, 0.03, 0.8); S.noise(b, 0, { f: 2500, q: 1, d: 0.006, g: 0.6 }); return b; },
    // --- Gloom creatures: formant-filtered breath + wobbling tones (original, eerie)
    gloom_idle(S) { const b = S.buf(1.0), f = S.r(150, 210); S.tone(b, 0, { f, f2: f * S.r(0.7, 1.3), w: 'saw', a: 0.15, h: 0.2, d: 0.15, g: 0.35, vib: [S.r(6, 11), 0.06], dur: 0.9 });
        const n = S.buf(1.0); S.noise(n, 0, { type: 'none', a: 0.1, h: 0.3, d: 0.15, g: 0.4, dur: 0.9 }); for (let i = 0; i < b.length; i++) b[i] += n[i];
        const out = S.buf(1.0), f1 = new BQ(), f2 = new BQ(); const v0 = S.r(400, 700), v1 = S.r(700, 1100);
        for (let i = 0; i < b.length; i++) { if ((i & 31) === 0) { const u = i / b.length; f1.set('bp', v0 + (v1 - v0) * u, 6, S.sr); f2.set('bp', 2.4 * (v1 + (v0 - v1) * u), 7, S.sr); } out[i] = f1.p(b[i]) + 0.6 * f2.p(b[i]); }
        S.grains(0.1, 0.6, 5, (t) => S.noise(out, t, { f: S.r(2000, 3500), q: 4, d: 0.006, g: 0.12 })); return out; },
    gloom_attack(S) { const b = S.buf(0.5); S.noise(b, 0, { f: S.r(900, 1300), f2: 500, q: 1.2, a: 0.01, h: 0.15, d: 0.08, g: 1, am: [S.r(28, 40), 0.85] });
        S.tone(b, 0, { f: S.r(420, 520), f2: 180, w: 'saw', a: 0.01, h: 0.12, d: 0.08, g: 0.25, dur: 0.45 }); S.filt(b, 'lp', 3000); return b; },
    gloom_hurt(S) { const b = S.buf(0.35); const f = S.r(1000, 1400); S.tone(b, 0, { f, f2: f * 0.4, gt: 0.25, w: 'tri', a: 0.005, h: 0.08, d: 0.06, g: 0.6, vib: [32, 0.08] });
        S.noise(b, 0, { f: 2200, q: 2, d: 0.03, g: 0.4 }); return b; },
    gloom_die(S) { const b = S.buf(1.4); S.tone(b, 0, { f: 700, f2: 90, gt: 0.9, w: 'tri', a: 0.01, h: 0.4, d: 0.2, g: 0.4, vib: [18, 0.1], dur: 1.2 });
        S.noise(b, 0, { type: 'hp', f: 2500, f2: 7000, a: 0.05, h: 0.4, d: 0.25, g: 0.4, am: [45, 0.7], dur: 1.3 }); S.noise(b, 0, { f: 600, f2: 200, q: 2, a: 0.02, d: 0.3, g: 0.5 }); return b; },
    shade_idle(S) { const b = S.buf(2.0); const f = S.r(60, 75); S.tone(b, 0, { f, w: 'saw', a: 0.5, h: 0.6, d: 0.3, g: 0.3, vib: [0.8, 0.03], dur: 1.9 }); S.tone(b, 0, { f: f * 1.5 * 1.012, w: 'saw', a: 0.6, h: 0.5, d: 0.3, g: 0.2, dur: 1.9 });
        S.filt(b, 'lp', 500); S.noise(b, 0, { f: S.r(1800, 2600), f2: S.r(3500, 5000), q: 3, a: 0.4, h: 0.5, d: 0.3, g: 0.5, am: [S.r(3, 6), 0.8], dur: 1.9 });
        S.noise(b, 0.3, { f: S.r(1000, 1400), f2: 700, q: 5, a: 0.3, h: 0.3, d: 0.3, g: 0.4, dur: 1.5 }); return b; },
    shade_hurt(S) { const b = S.buf(0.7); S.tone(b, 0, { f: S.r(200, 250), f2: 70, gt: 0.5, w: 'saw', a: 0.01, h: 0.2, d: 0.12, g: 0.6, vib: [24, 0.07] }); S.drive(b, 3); S.filt(b, 'lp', 1400);
        S.noise(b, 0, { f: 1500, q: 2, a: 0.005, d: 0.08, g: 0.4 }); return b; },
    shade_die(S) { const b = S.buf(3.0); S.noise(b, 0, { f: 300, f2: 3000, q: 2, a: 1.0, h: 0, d: 0.05, g: 0.6, dur: 1.15 });
        for (const k of [1, 1.06, 1.5]) S.tone(b, 1.05, { f: 150 * k, f2: 35 * k, gt: 1.6, w: 'saw', a: 0.01, h: 0.4, d: 0.45, g: 0.25, dur: 1.9 });
        thump(S, b, 1.05, 45, 0.25, 1); S.noise(b, 1.05, { type: 'lp', f: 1200, f2: 150, a: 0.01, h: 0.3, d: 0.4, g: 0.6, dur: 1.9 }); S.filt(b, 'lp', 4000); return b; },
    shade_blink(S) { const b = S.buf(0.55); S.noise(b, 0, { f: 600, f2: 5000, q: 2.5, a: 0.3, d: 0.004, g: 0.9, dur: 0.33 });
        S.grains(0.3, 0.12, 6, (t) => S.tone(b, t, { f: S.r(200, 2000), w: 'sq', a: 0.001, d: 0.008, g: 0.15 })); thump(S, b, 0.3, 70, 0.05, 0.7); return b; },
    wisp_chime(S) { const b = S.buf(1.8); const notes = [81, 84, 86, 88, 91, 93]; const i = (S.rnd() * 4) | 0;
        for (const [k, t] of [[i, 0], [i + 2, S.r(0.12, 0.25)]]) { const f = mtof(notes[k]); S.modal(b, t, [[f, 1, 0.5], [f * 2, 0.3, 0.3], [f * 3.01, 0.12, 0.15]], { g: 0.2, a: 0.004 }); }
        return b; },
    wisp_catch(S) { const b = S.buf(1.4); [79, 83, 86, 91].forEach((m, i) => { const f = mtof(m); S.modal(b, i * 0.07, [[f, 1, 0.4], [f * 2, 0.3, 0.2]], { g: 0.18, a: 0.002 }); });
        S.noise(b, 0, { type: 'hp', f: 6000, a: 0.02, d: 0.25, g: 0.3 }); return b; },
    burn(S) { const b = S.buf(0.8); S.noise(b, 0, { type: 'hp', f: 3000, a: 0.03, h: 0.25, d: 0.12, g: 0.5 });
        S.grains(0, 0.6, 30, (t) => S.noise(b, t, { f: S.r(1500, 6000), q: 1.5, d: S.r(0.001, 0.004), g: S.r(0.3, 1) })); return b; },
    shrine_lit(S) { const b = S.buf(5.2); thump(S, b, 0, 45, 0.4, 0.7);
        [38, 50, 57, 62, 66, 69, 74].forEach((m, i) => S.tone(b, i * 0.03, { f: mtof(m), w: i < 2 ? 'tri' : 'sine', a: 0.6, h: 1.5, d: 0.9, g: 0.16, vib: [4 + i * 0.3, 0.002], dur: 5 }));
        [74, 78, 81, 86, 90, 93, 98].forEach((m, i) => { const f = mtof(m); S.modal(b, 0.15 + i * 0.11, [[f, 1, 0.8], [f * 2, 0.3, 0.4], [f * 3.01, 0.1, 0.2]], { g: 0.1, a: 0.003 }); });
        S.noise(b, 0.1, { type: 'hp', f: 6000, f2: 9000, a: 1.0, h: 0.8, d: 0.8, g: 0.25, dur: 5 }); return b; },
    victory(S) { const b = S.buf(6.5); const ch = [[50, 57, 62, 66, 69, 74], [55, 62, 67, 71, 74, 79], [57, 64, 69, 73, 76, 81]];
        ch.forEach((c, k) => c.forEach((m, i) => S.tone(b, k * 1.6, { f: mtof(m), w: i ? 'tri' : 'sine', a: 0.35, h: k === 2 ? 2 : 1.1, d: k === 2 ? 1 : 0.25, g: 0.1, dur: k === 2 ? 4.8 : 1.8 })));
        S.filt(b, 'lp', 3500); [74, 78, 81, 86, 90, 93, 98, 102].forEach((m, i) => { const f = mtof(m); S.modal(b, 3.2 + i * 0.09, [[f, 1, 0.7], [f * 2, 0.3, 0.3]], { g: 0.1, a: 0.003 }); });
        S.noise(b, 2.8, { type: 'hp', f: 7000, a: 0.6, h: 1, d: 0.8, g: 0.3, dur: 3.6 }); thump(S, b, 3.2, 45, 0.3, 0.8); return b; },
    heartbeat(S) { const b = S.buf(0.65); thump(S, b, 0, 55, 0.05, 1); thump(S, b, 0.2, 48, 0.07, 0.75); S.filt(b, 'lp', 250); return b; },
    toast(S) { const b = S.buf(1.0); [[81, 0], [88, 0.09]].forEach(([m, t]) => { const f = mtof(m); S.modal(b, t, [[f, 1, 0.3], [f * 2, 0.25, 0.12], [f * 3.01, 0.08, 0.06]], { g: 0.25, a: 0.002 }); }); return b; },
    deny(S) { const b = S.buf(0.35); for (const t of [0, 0.12]) S.tone(b, t, { f: 165, w: 'sq', a: 0.004, h: 0.06, d: 0.015, g: 0.3 }); S.filt(b, 'lp', 900); return b; },
    // v3-life: weather, creatures, doors, jars
    thunder(S) { const b = S.buf(4.2); S.noise(b, 0, { type: 'hp', f: 1800, a: 0.002, d: 0.03, g: 1.0 }); // the crack
        S.grains(0, 0.25, 14, (t) => S.noise(b, t, { f: S.r(600, 3000), q: 0.8, a: 0.001, d: S.r(0.01, 0.04), g: S.r(0.4, 1) }));
        S.noise(b, 0.02, { type: 'lp', f: 420, f2: 90, a: 0.05, h: 0.4, d: 0.9, g: 1.6, am: [S.r(3, 6), 0.55], dur: 4.1 }); // rolling rumble
        S.grains(0.2, 2.2, 9, (t) => S.noise(b, t, { type: 'lp', f: S.r(120, 260), a: 0.08, d: S.r(0.2, 0.5), g: S.r(0.4, 0.9) }), 1.5);
        thump(S, b, 0, 42, 0.5, 0.9); return b; },
    thunder_far(S) { const b = S.buf(5); S.noise(b, 0, { type: 'lp', f: 220, f2: 60, a: 0.5, h: 0.6, d: 1.0, g: 1.6, am: [S.r(1.5, 3), 0.6], dur: 4.9 });
        S.grains(0.3, 2.8, 7, (t) => S.noise(b, t, { type: 'lp', f: S.r(70, 160), a: 0.15, d: S.r(0.3, 0.7), g: S.r(0.5, 1) }), 1.3); S.filt(b, 'lp', 400); return b; },
    bird_chirp(S) { const b = S.buf(0.6); const f0 = S.r(2600, 3800), n = 2 + ((S.rnd() * 3) | 0);
        for (let k = 0; k < n; k++) { const t = k * S.r(0.07, 0.12), f = f0 * S.r(0.9, 1.15); S.tone(b, t, { f, f2: f * S.r(1.2, 1.6), gt: 0.04, a: 0.003, h: 0.02, d: 0.015, g: 0.5, vib: [S.r(30, 60), 0.03] }); }
        return b; },
    bird_flap(S) { const b = S.buf(0.9); S.grains(0, 0.6, 9, (t, k) => S.noise(b, t * 0.9 + k * 0.012, { f: S.r(500, 900), q: 0.7, a: 0.006, d: 0.025, g: S.r(0.5, 1) }), 1.1);
        S.noise(b, 0, { f: 1200, f2: 600, q: 0.5, a: 0.04, d: 0.15, g: 0.3 }); return b; },
    glimmer_call(S) { const b = S.buf(2.2); const f = S.r(520, 640);
        S.tone(b, 0, { f, f2: f * 1.5, gt: 0.5, a: 0.15, h: 0.4, d: 0.35, g: 0.25, vib: [5.5, 0.012], dur: 2 });
        S.tone(b, 0, { f: f * 2.01, f2: f * 3, gt: 0.5, a: 0.2, h: 0.3, d: 0.3, g: 0.07, dur: 2 });
        S.modal(b, 0.4, [[f * 3, 1, 0.6], [f * 4.5, 0.4, 0.4]], { g: 0.06, a: 0.01 }); S.filt(b, 'lp', 4500); return b; },
    glimmer_fade(S) { const b = S.buf(3.0); [86, 83, 79, 76, 74].forEach((m, i) => { const f = mtof(m); S.modal(b, i * 0.22, [[f, 1, 0.7], [f * 2, 0.25, 0.3]], { g: 0.14, a: 0.004 }); });
        S.noise(b, 0, { type: 'hp', f: 5000, f2: 2000, a: 0.3, h: 0.4, d: 0.6, g: 0.18, dur: 2.8 }); return b; },
    jar_catch(S) { const b = S.buf(1.2); const f = S.r(1300, 1500); S.modal(b, 0, [[f, 1, 0.15], [f * 2.4, 0.5, 0.1], [f * 4.1, 0.25, 0.06]], { g: 0.3 });
        [84, 88, 91, 96].forEach((m, i) => S.tone(b, 0.08 + i * 0.05, { f: mtof(m), a: 0.004, d: 0.12, g: 0.18 })); return b; },
    jar_place(S) { const b = S.buf(0.7); const f = S.r(900, 1100); S.modal(b, 0, [[f, 1, 0.1], [f * 2.6, 0.5, 0.06]], { g: 0.3 }); thump(S, b, 0, 110, 0.03, 0.5);
        S.tone(b, 0.1, { f: mtof(88), a: 0.004, d: 0.12, g: 0.12 }); return b; },
    door_open(S) { const b = S.buf(0.9); const f = S.r(380, 460); S.tone(b, 0, { f, f2: f * 1.35, gt: 0.35, w: 'saw', a: 0.05, h: 0.2, d: 0.08, g: 0.12, vib: [S.r(20, 30), 0.05] });
        S.filt(b, 'bp', 900, 1.2); S.noise(b, 0, { type: 'lp', f: 700, a: 0.01, d: 0.06, g: 0.5 }); thump(S, b, 0.32, 85, 0.05, 0.35); return b; },
    door_close(S) { const b = S.buf(0.7); S.noise(b, 0, { f: 600, f2: 300, q: 0.7, a: 0.06, d: 0.04, g: 0.3 }); thump(S, b, 0.12, 70, 0.07, 1);
        S.noise(b, 0.12, { type: 'lp', f: 1200, d: 0.03, g: 0.8 }); S.noise(b, 0.13, { f: 2400, q: 1.5, d: 0.008, g: 0.4 }); return b; },
};
Object.assign(R, E);

// Per-name playback/normalization settings: cat -> loudness target; range (blocks), ref distance, max concurrent, variations
const CAT = { step: 0.11, dig: 0.15, place: 0.15, break: 0.19, ui: 0.1, fx: 0.17, mob: 0.17, big: 0.2, beat: 0.2 };
const SFX = {};
function defSfx(name, cat, o = {}) {
    SFX[name] = { name, cat, target: CAT[cat] * (o.gain || 1), range: o.range ?? 40, ref: o.ref ?? 3, max: o.max ?? 6, vars: o.vars ?? 2,
        pj: o.pj ?? 0.04, vj: o.vj ?? 0.15, prio: o.prio ?? 1, gap: o.gap ?? 0.03, lastV: -1 };
}
for (const m of MATS) {
    const g = m === 'wool' ? 0.6 : 1;
    defSfx(`step_${m}`, 'step', { gain: g, range: 24, vars: 4, max: 8, pj: 0.07, vj: 0.25, prio: 0, gap: 0.06 });
    defSfx(`dig_${m}`, 'dig', { gain: g, range: 28, vars: 3, max: 6, pj: 0.06, gap: 0.05 });
    defSfx(`break_${m}`, 'break', { gain: g, range: 36, vars: 3, max: 5, pj: 0.05 });
    defSfx(`place_${m}`, 'place', { gain: g, range: 28, vars: 3, max: 5, pj: 0.05 });
}
defSfx('swing', 'fx', { gain: 0.7, range: 20, vars: 3, pj: 0.08 });
defSfx('hit', 'fx', { range: 32, vars: 3 });
defSfx('hurt', 'fx', { range: 32, prio: 2 });
defSfx('death', 'big', { range: 48, vars: 1, prio: 3 });
defSfx('respawn', 'fx', { range: 32, vars: 1, prio: 2 });
defSfx('pickup', 'ui', { range: 16, vars: 3, gap: 0.04 });
defSfx('craft', 'ui', { gain: 1.3, vars: 2 });
defSfx('equip', 'ui', { vars: 2 });
defSfx('ui_click', 'ui', { vars: 2, pj: 0.02, prio: 2 });
defSfx('ui_open', 'ui', { vars: 1, pj: 0.01, prio: 2 });
defSfx('ui_close', 'ui', { vars: 1, pj: 0.01, prio: 2 });
defSfx('flare', 'big', { range: 64, ref: 6, vars: 2, prio: 2 });
defSfx('land', 'fx', { range: 24, vars: 3 });
defSfx('splash', 'fx', { range: 32, vars: 3 });
defSfx('glide_start', 'fx', { range: 24, vars: 2 });
defSfx('grapple_fire', 'fx', { range: 40, vars: 2 });
defSfx('grapple_hit', 'fx', { range: 40, vars: 2 });
defSfx('gloom_idle', 'mob', { gain: 0.8, range: 28, vars: 4, max: 3, pj: 0.1, gap: 0.3 });
defSfx('gloom_attack', 'mob', { range: 32, vars: 3, max: 4, pj: 0.08, prio: 2 });
defSfx('gloom_hurt', 'mob', { range: 32, vars: 3, max: 4, pj: 0.08 });
defSfx('gloom_die', 'mob', { range: 40, vars: 2, max: 4 });
defSfx('shade_idle', 'mob', { gain: 0.9, range: 36, vars: 3, max: 2, gap: 0.5 });
defSfx('shade_hurt', 'mob', { range: 36, vars: 2, max: 3 });
defSfx('shade_die', 'big', { range: 48, vars: 1, max: 2 });
defSfx('shade_blink', 'mob', { range: 40, vars: 2, max: 3, prio: 2 });
defSfx('wisp_chime', 'mob', { gain: 0.7, range: 24, vars: 4, max: 3, pj: 0.0, gap: 0.2 });
defSfx('wisp_catch', 'fx', { range: 24, vars: 1, pj: 0.0 });
defSfx('burn', 'mob', { gain: 0.7, range: 24, vars: 3, max: 3, gap: 0.15 });
defSfx('shrine_lit', 'big', { gain: 1.1, range: 400, ref: 12, vars: 1, max: 1, pj: 0, prio: 4 });
defSfx('victory', 'big', { gain: 1.1, range: 1000, ref: 30, vars: 1, max: 1, pj: 0, prio: 4 });
defSfx('heartbeat', 'beat', { range: 16, vars: 1, max: 1, pj: 0.01, vj: 0.05, prio: 3, gap: 0.25 });
defSfx('toast', 'ui', { vars: 1, pj: 0, prio: 2 });
defSfx('deny', 'ui', { gain: 1.4, vars: 1, pj: 0.01, prio: 2 });
// v3-light: beacons, tides, nests and the new Gloom creatures
Object.assign(R, {
    beacon_lit(S) { const b = S.buf(3.2); thump(S, b, 0, 48, 0.25, 0.6); S.noise(b, 0, { f: 300, f2: 2400, q: 0.6, a: 0.35, h: 0.2, d: 0.3, g: 0.5 });
        [50, 57, 62, 66, 69].forEach((m, i) => S.tone(b, 0.05 + i * 0.05, { f: mtof(m), w: i ? 'sine' : 'tri', a: 0.3, h: 0.7, d: 0.6, g: 0.14, vib: [5, 0.002], dur: 3 }));
        [81, 86, 88].forEach((m, i) => { const f = mtof(m); S.modal(b, 0.35 + i * 0.12, [[f, 1, 0.6], [f * 2.01, 0.3, 0.3]], { g: 0.12, a: 0.003 }); }); return b; },
    beacon_fuel(S) { const b = S.buf(0.9); S.grains(0, 0.35, 14, (t) => S.noise(b, t, { f: S.r(1500, 4000), q: 2, d: 0.006, g: S.r(0.2, 0.6) }), 1.5);
        S.noise(b, 0, { type: 'lp', f: 500, f2: 1400, a: 0.05, d: 0.12, g: 0.5 }); const f = mtof(S.pick([76, 79, 81])); S.modal(b, 0.05, [[f, 1, 0.3], [f * 2, 0.3, 0.15]], { g: 0.18 }); return b; },
    beacon_out(S) { const b = S.buf(2.0); S.noise(b, 0, { type: 'hp', f: 2500, f2: 800, a: 0.02, h: 0.3, d: 0.25, g: 0.5 });
        [62, 57, 50].forEach((m, i) => S.tone(b, i * 0.18, { f: mtof(m), f2: mtof(m - 2), w: 'tri', a: 0.05, h: 0.2, d: 0.35, g: 0.18 })); S.filt(b, 'lp', 2200); return b; },
    snuff(S) { const b = S.buf(0.9); S.noise(b, 0, { f: 900, f2: 1800, q: 1.5, a: 0.03, d: 0.05, g: 0.6, am: [22, 0.8] }); S.noise(b, 0.12, { f: 1200, f2: 2200, q: 1.5, a: 0.03, d: 0.05, g: 0.5, am: [25, 0.8] });
        S.noise(b, 0.3, { type: 'hp', f: 3000, f2: 1200, a: 0.005, h: 0.08, d: 0.15, g: 0.7 }); S.tone(b, 0.3, { f: 300, f2: 140, w: 'tri', a: 0.004, d: 0.08, g: 0.15 }); return b; },
    leech_drain(S) { const b = S.buf(1.4); S.tone(b, 0, { f: S.r(520, 600), f2: 180, gt: 1.2, w: 'sine', a: 0.15, h: 0.4, d: 0.3, g: 0.3, vib: [9, 0.05], dur: 1.3 });
        S.noise(b, 0, { f: 1200, f2: 400, q: 3, a: 0.2, h: 0.4, d: 0.3, g: 0.35, am: [7, 0.7], dur: 1.3 }); return b; },
    tide_horn(S) { const b = S.buf(4.0); for (const [m, g] of [[38, 1], [45, 0.6], [50, 0.35]]) S.tone(b, 0, { f: mtof(m), f2: mtof(m - 1), gt: 3.5, w: 'saw', a: 0.6, h: 1.4, d: 0.7, g: g * 0.2, vib: [0.7, 0.004], dur: 3.9 });
        S.filt(b, 'lp', 700, 1.2); thump(S, b, 0, 42, 0.5, 0.5); return b; },
    nest_pulse(S) { const b = S.buf(0.9); thump(S, b, 0, 40, 0.15, 0.8); S.tone(b, 0, { f: 110, f2: 70, w: 'saw', a: 0.05, h: 0.1, d: 0.15, g: 0.15 }); S.filt(b, 'lp', 400); return b; },
    wraith_shriek(S) { const b = S.buf(1.1); const f = S.r(1500, 1900); S.tone(b, 0, { f, f2: f * 0.6, gt: 0.9, w: 'saw', a: 0.06, h: 0.2, d: 0.25, g: 0.25, vib: [S.r(20, 30), 0.03] });
        S.noise(b, 0, { f: 2500, f2: 1400, q: 4, a: 0.08, h: 0.2, d: 0.2, g: 0.4 }); S.filt(b, 'lp', 4500); return b; },
});
defSfx('beacon_lit', 'big', { gain: 0.9, range: 96, ref: 8, vars: 1, max: 2, pj: 0, prio: 3 });
defSfx('beacon_fuel', 'fx', { range: 24, vars: 2 });
defSfx('beacon_out', 'fx', { range: 64, ref: 6, vars: 1, prio: 2 });
defSfx('snuff', 'mob', { range: 32, vars: 2, max: 3 });
defSfx('leech_drain', 'mob', { range: 24, vars: 2, max: 2, gap: 0.3 });
defSfx('tide_horn', 'big', { gain: 1.0, range: 1000, ref: 30, vars: 1, max: 1, pj: 0, prio: 4 });
defSfx('nest_pulse', 'mob', { gain: 0.6, range: 32, vars: 2, max: 2, gap: 0.5 });
defSfx('wraith_shriek', 'mob', { range: 56, vars: 3, max: 3, gap: 0.3 });
// v3-light end
// v3-life
defSfx('thunder', 'big', { gain: 1.2, range: 2000, ref: 40, vars: 2, max: 2, pj: 0.06, prio: 3 });
defSfx('thunder_far', 'big', { gain: 0.9, range: 2000, ref: 40, vars: 2, max: 2, pj: 0.08, prio: 2 });
defSfx('bird_chirp', 'mob', { gain: 0.6, range: 32, vars: 4, max: 3, pj: 0.1, gap: 0.15 });
defSfx('bird_flap', 'mob', { gain: 0.8, range: 32, vars: 3, max: 3, pj: 0.08, gap: 0.1 });
defSfx('glimmer_call', 'mob', { gain: 0.7, range: 40, vars: 3, max: 2, pj: 0.06, gap: 0.5 });
defSfx('glimmer_fade', 'fx', { range: 40, vars: 1, max: 2, pj: 0 });
defSfx('jar_catch', 'fx', { range: 20, vars: 2, pj: 0.03 });
defSfx('jar_place', 'place', { range: 20, vars: 2, pj: 0.04 });
defSfx('door_open', 'fx', { gain: 0.8, range: 24, vars: 3, pj: 0.06 });
defSfx('door_close', 'fx', { gain: 0.9, range: 24, vars: 3, pj: 0.06 });

// ----------------------------------------------------------------------------------------------------------------
// Ambience loops (seamless: rendered L+X long, tail crossfaded into head) — stereo
// ----------------------------------------------------------------------------------------------------------------
const SR_SFX = 32000, SR_MUS = 24000;
const BIG_SFX = { shrine_lit: 1, victory: 1, death: 1, respawn: 1, shade_die: 1, flare: 1, thunder: 1, thunder_far: 1 }; // v3-life: thunder // rendered at SR_MUS, never synchronously
const LOOP_SR = { wind: 16000, glide: 22050, cave: 16000, magma: 16000, lowlumen: 16000, engine: 22050, airflow: 16000, rain: 22050, gale: 16000, burner: 22050 }; // v3-life: rain, gale; flyer: balloon burner
function seamless(S, sec, xf, fn) {
    const L = Math.ceil(sec * S.sr), X = Math.ceil(xf * S.sr), a = new Float32Array(L + X);
    fn(a, sec + xf); const out = new Float32Array(L);
    for (let i = 0; i < L; i++) {
        if (i < X) { const u = i / X; out[i] = a[i] * Math.sqrt(u) + a[L + i] * Math.sqrt(1 - u); } else out[i] = a[i];
    }
    return out;
}
// Slowly varying random curve (smooth), values ~[0,1]
function smoothCurve(S, n, steps) { const pts = []; for (let i = 0; i <= steps; i++) pts.push(S.rnd()); return (i) => { const x = i / n * steps, k = Math.min(steps - 1, x | 0), u = x - k, s = u * u * (3 - 2 * u); return pts[k] + (pts[k + 1] - pts[k]) * s; }; }
function noiseBed(S, b, opt) { // modulated filtered noise
    const n = b.length, gust = smoothCurve(S, n, opt.steps || 8), bq = new BQ(), bq2 = new BQ();
    for (let i = 0; i < n; i++) {
        const gv = gust(i);
        if ((i & 31) === 0) { const f = opt.f0 * Math.pow(opt.f1 / opt.f0, gv); bq.set(opt.type || 'bp', f, opt.q || 0.6, S.sr); bq2.set(opt.type || 'bp', f, opt.q || 0.6, S.sr); }
        b[i] += bq2.p(bq.p(S.rnd() * 2 - 1)) * opt.g * (opt.min + (1 - opt.min) * gv);
    }
}
const LOOPS = {
    wind: (S) => [0, 1].map(() => seamless(S, 10, 1.5, (b) => { noiseBed(S, b, { f0: 250, f1: 900, q: 0.5, g: 1, min: 0.15, steps: 7 }); noiseBed(S, b, { f0: 500, f1: 1300, q: 9, g: 0.25, min: 0, steps: 5 }); })),
    glide: (S) => [0, 1].map(() => seamless(S, 6, 1, (b, sec) => { noiseBed(S, b, { f0: 800, f1: 2600, q: 0.5, g: 1, min: 0.6, steps: 10 });
        for (let i = 0; i < b.length; i++) b[i] *= 1 - 0.25 * (0.5 + 0.5 * Math.sin(TAU * 14 * i / S.sr)); })),
    cave: (S) => [0, 1].map(() => seamless(S, 10, 1.5, (b, sec) => { noiseBed(S, b, { type: 'lp', f0: 120, f1: 260, q: 0.7, g: 0.8, min: 0.5, steps: 5 });
        noiseBed(S, b, { f0: 90, f1: 140, q: 6, g: 0.5, min: 0.3, steps: 4 }); noiseBed(S, b, { f0: 2500, f1: 4000, q: 0.7, g: 0.04, min: 0.3, steps: 4 });
        S.tone(b, 0, { f: 55, a: 1, h: sec, d: 1, g: 0.06, dur: sec }); })),
    magma: (S) => [0, 1].map(() => seamless(S, 8, 1, (b, sec) => { noiseBed(S, b, { type: 'lp', f0: 60, f1: 180, q: 1, g: 1.2, min: 0.4, steps: 8 });
        S.grains(0, sec - 0.2, 26, (t) => { const f = S.r(90, 260); S.tone(b, t, { f, f2: f * S.r(1.8, 3), gt: 0.05, a: 0.004, d: S.r(0.02, 0.05), g: S.r(0.15, 0.4) }); });
        S.grains(0, sec - 0.1, 60, (t) => S.noise(b, t, { f: S.r(2000, 5000), q: 1, d: 0.002, g: S.r(0.05, 0.2) })); })),
    lowlumen: (S) => [0, 1].map((ch) => seamless(S, 8, 1, (b, sec) => { noiseBed(S, b, { f0: 1200, f1: 3200, q: 4, g: 0.5, min: 0, steps: 9 });
        S.tone(b, 0, { f: 1661 + ch * 7, a: 1, h: sec, g: 0.025, dur: sec, vib: [0.3, 0.004] }); S.tone(b, 0, { f: 98 + ch * 0.7, w: 'tri', a: 1, h: sec, g: 0.12, dur: sec }); })),
    // Wright Flyer: 12 hp 4-cylinder, open exhaust ports (no muffler) at ~1020 rpm -> 34 firings/s, chain rattle,
    // two pusher props (2 blades, ~350 rpm) beating at ~11.7 Hz. Periodic over the loop so the crossfade stays in phase.
    engine: (S) => [0, 1].map((ch) => seamless(S, 3, 0.5, (b, sec) => {
        const fire = 34, n = Math.round((sec + 0.5) * fire);
        for (let k = 0; k < n; k++) {
            const t = k / fire + S.r(-0.0012, 0.0012), acc = [1, 0.82, 0.95, 0.76][k % 4];
            S.tone(b, t, { f: 88, f2: 46, gt: 0.03, a: 0.0015, d: 0.028, g: 0.6 * acc });
            S.noise(b, t, { type: 'bp', f: S.r(480, 760), q: 0.9, a: 0.0008, d: 0.016, g: 0.6 * acc });
            S.noise(b, t + 0.011, { type: 'hp', f: 3200, d: 0.0035, g: 0.1 });
        }
        S.grains(0, sec + 0.5, 260, (t) => S.noise(b, t, { f: S.r(2600, 5200), q: 4, d: 0.003, g: 0.05 }));
        const pw = new Float32Array(b.length), pb = 35 / sec;
        noiseBed(S, pw, { type: 'lp', f0: 170, f1: 330, q: 0.7, g: 0.9, min: 0.75, steps: 3 });
        for (let i = 0; i < b.length; i++) b[i] += pw[i] * (0.5 + 0.5 * Math.sin(TAU * pb * i / S.sr + ch * 1.3));
        let pk = 0; for (let i = 0; i < b.length; i++) pk = Math.max(pk, Math.abs(b[i]));
        if (pk > 0) for (let i = 0; i < b.length; i++) b[i] *= 0.9 / pk;
    })),
    // wind singing in the bracing wires
    airflow: (S) => [0, 1].map((ch) => seamless(S, 6, 1, (b, sec) => { noiseBed(S, b, { f0: 600, f1: 1800, q: 0.6, g: 0.9, min: 0.5, steps: 8 });
        S.tone(b, 0, { f: 520 + ch * 9, a: 1, h: sec, g: 0.03, dur: sec, vib: [0.4, 0.01] });
        S.tone(b, 0, { f: 784 + ch * 5, a: 1, h: sec, g: 0.018, dur: sec, vib: [0.27, 0.012] }); })),
    // v3-life: steady rain hiss + dense droplet ticks; storm gale (deep gusting wind)
    rain: (S) => [0, 1].map(() => seamless(S, 6, 1, (b, sec) => { noiseBed(S, b, { type: 'hp', f0: 1800, f1: 3200, q: 0.5, g: 0.6, min: 0.7, steps: 6 });
        noiseBed(S, b, { type: 'lp', f0: 500, f1: 900, q: 0.6, g: 0.4, min: 0.6, steps: 5 });
        S.grains(0, sec - 0.05, 700, (t) => S.noise(b, t, { f: S.r(2500, 7000), q: 2, d: S.r(0.0015, 0.004), g: S.r(0.1, 0.45) })); })),
    // Lantern Balloon burner: a propane roar (deep rumble + breathy hiss), flutter of the flame, crackle
    burner: (S) => [0, 1].map((ch) => seamless(S, 4, 0.8, (b, sec) => { noiseBed(S, b, { type: 'lp', f0: 140, f1: 320, q: 0.8, g: 1.3, min: 0.7, steps: 9 });
        noiseBed(S, b, { f0: 700, f1: 1500, q: 0.6, g: 0.55, min: 0.6, steps: 11 });
        for (let i = 0; i < b.length; i++) b[i] *= 1 - 0.18 * (0.5 + 0.5 * Math.sin(TAU * (9 + ch) * i / S.sr));
        S.grains(0, sec - 0.05, 120, (t) => S.noise(b, t, { f: S.r(1800, 4200), q: 2, d: S.r(0.002, 0.006), g: S.r(0.05, 0.18) })); })),
    gale: (S) => [0, 1].map(() => seamless(S, 10, 1.5, (b) => { noiseBed(S, b, { f0: 120, f1: 600, q: 0.5, g: 1.2, min: 0.1, steps: 9 });
        noiseBed(S, b, { f0: 350, f1: 900, q: 7, g: 0.3, min: 0, steps: 7 }); noiseBed(S, b, { type: 'lp', f0: 60, f1: 140, q: 0.7, g: 0.8, min: 0.3, steps: 6 }); })),
};
const LOOP_GAIN = { wind: 0.5, glide: 0.45, cave: 0.26, magma: 0.45, lowlumen: 0.3, engine: 0.6, airflow: 0.4, rain: 0.42, gale: 0.5, burner: 0.55 }; // v3-life: rain, gale; flyer: burner

// ----------------------------------------------------------------------------------------------------------------
// Music instruments (pitched samples at a few base notes; played via playbackRate)
// ----------------------------------------------------------------------------------------------------------------
function blepSaw(S, b, f, g, a, hold, rel, detune) { // polyBLEP saw with envelope
    const dt = f * detune / S.sr; let ph = S.rnd(); const n = b.length;
    for (let i = 0; i < n; i++) {
        let y = 2 * ph - 1;
        if (ph < dt) { const t = ph / dt; y -= t + t - t * t - 1; } else if (ph > 1 - dt) { const t = (ph - 1) / dt; y -= t * t + t + t + 1; }
        ph += dt; if (ph >= 1) ph -= 1;
        const t = i / S.sr; const e = t < a ? t / a : (t < a + hold ? 1 : Math.max(0, 1 - (t - a - hold) / rel));
        b[i] += y * g * e * e;
    }
}
const INSTS = {
    pad_warm: { sr: 16000, bases: [48, 60, 72], sec: 6.5, make(S, m) { const b = S.buf(6.5), f = mtof(m); for (const d of [-0.006, -0.002, 0.002, 0.006]) blepSaw(S, b, f, 0.25, 1.6, 2.4, 2.4, 1 + d);
        S.tone(b, 0, { f: f / 2, a: 1.6, h: 2.4, d: 0.8, g: 0.25, dur: 6.5 }); const bq = new BQ(), bq2 = new BQ();
        for (let i = 0; i < b.length; i++) { if ((i & 63) === 0) { const fc = Math.min(2600, f * (2.5 + 1.5 * Math.sin(TAU * 0.15 * i / S.sr))); bq.set('lp', fc, 0.7, S.sr); bq2.set('lp', fc, 0.7, S.sr); } b[i] = bq2.p(bq.p(b[i])); } return b; } },
    pad_cold: { sr: 16000, bases: [48, 60, 72], sec: 7, make(S, m) { const b = S.buf(7), f = mtof(m);
        for (const [k, g, d] of [[1, 0.5, 1], [1, 0.3, 1.004], [2, 0.12, 0.998], [3, 0.05, 1]]) S.tone(b, 0, { f: f * k * d, w: 'tri', a: 2.2, h: 2.2, d: 0.9, g, vib: [0.2 + k * 0.1, 0.0015], dur: 7 });
        S.noise(b, 0, { f: f * 4, q: 12, a: 2.2, h: 2.2, d: 0.9, g: 0.5, dur: 7 }); return b; } },
    pluck: { bases: [60, 72, 84], sec: 3, make(S, m) { const b = S.buf(3), f = mtof(m);
        for (let k = 1; k <= 8; k++) S.tone(b, 0, { f: f * k * (1 + 0.0008 * k * k), a: 0.002, d: 0.9 / Math.pow(k, 0.8), g: 0.5 / Math.pow(k, 1.4), dur: 3 });
        S.noise(b, 0, { f: f * 3, q: 1, d: 0.01, g: 0.2 }); return b; } },
    bell: { bases: [48, 60, 72, 84], sec: 4.5, make(S, m) { const b = S.buf(4.5), f = mtof(m);
        S.modal(b, 0, [[f, 1, 1.4], [f * 2.0, 0.45, 0.8], [f * 3.0, 0.2, 0.45], [f * 4.2, 0.12, 0.3], [f * 5.43, 0.07, 0.2], [f * 0.5, 0.15, 1.6]], { g: 0.5, a: 0.003 }); return b; } },
    bass: { sr: 16000, bases: [31, 43], sec: 7, make(S, m) { const b = S.buf(7), f = mtof(m); S.tone(b, 0, { f, a: 1.2, h: 3, d: 0.9, g: 0.7, dur: 7 }); S.tone(b, 0, { f: f * 2, a: 1.2, h: 3, d: 0.9, g: 0.25, dur: 7 });
        S.tone(b, 0, { f: f * 3, w: 'tri', a: 1.5, h: 2.5, d: 0.8, g: 0.08, dur: 7 }); return b; } },
    drip: { bases: [0, 0, 0, 0], sec: 0.4, make(S) { const b = S.buf(0.4), f = S.r(700, 1100); S.tone(b, 0, { f, f2: f * S.r(1.8, 2.6), gt: 0.03, a: 0.001, d: 0.035, g: 0.8 }); S.tone(b, 0.002, { f: f * 3.1, a: 0.001, d: 0.008, g: 0.2 }); return b; } },
    thump: { bases: [0], sec: 0.6, make(S) { const b = S.buf(0.6); thump(S, b, 0, 52, 0.12, 1); S.noise(b, 0, { type: 'lp', f: 900, d: 0.01, g: 0.3 }); return b; } },
    shimmer: { bases: [0], sec: 5, make(S) { const b = S.buf(5); S.noise(b, 0, { type: 'hp', f: 6000, f2: 9000, a: 2, h: 0.5, d: 0.7, g: 0.5, dur: 5 });
        S.grains(0.5, 3.5, 30, (t) => { const f = mtof(S.pick([86, 88, 91, 93, 95, 98, 100])); S.modal(b, t, [[f, 1, 0.3]], { g: S.r(0.03, 0.08), a: 0.005 }); }); return b; } },
    // seamless drones (loop sources inside music layers)
    drone_cave: { sr: 16000, loop: true, bases: [0], sec: 12, make(S) { return seamless(S, 12, 2, (b, sec) => {
        for (const [f, g, v] of [[55, 0.5, 0.15], [55.3, 0.4, 0.11], [82.4, 0.3, 0.07], [110.2, 0.12, 0.13], [164.8, 0.05, 0.09]]) S.tone(b, 0, { f, w: 'tri', a: 0.5, h: sec, g, vib: [v, 0.002], dur: sec });
        S.filt(b, 'lp', 700); noiseBed(S, b, { f0: 300, f1: 700, q: 5, g: 0.15, min: 0, steps: 6 }); }); } },
    drone_deep: { sr: 16000, loop: true, bases: [0], sec: 12, make(S) { return seamless(S, 12, 2, (b, sec) => {
        for (const [f, g] of [[36.7, 0.5], [38.9, 0.35], [73.4, 0.3], [77.8, 0.2], [110, 0.1]]) S.tone(b, 0, { f, w: 'saw', a: 0.5, h: sec, g, dur: sec });
        S.filt(b, 'lp', 260); S.filt(b, 'lp', 400); noiseBed(S, b, { type: 'lp', f0: 50, f1: 140, q: 1, g: 1.5, min: 0.1, steps: 6 }); }); } },
    tension: { sr: 22050, loop: true, bases: [0], sec: 4.8, make(S) { const b = S.buf(4.8), n = b.length; // tremolo string cluster: A4 Bb4 E5 Eb6 (integer tremolo cycles)
        for (const m of [69, 70, 76, 87]) for (const d of [0.997, 1.003]) blepSaw(S, b, mtof(m), 0.12, 0.01, 99, 1, d);
        S.filt(b, 'lp', 2400); S.filt(b, 'hp', 200); for (let i = 0; i < n; i++) b[i] *= 0.55 + 0.45 * Math.sin(TAU * 10 * i / S.sr);
        return seamlessFrom(b, S.sr, 0.2); } },
};
function seamlessFrom(b, sr, xf) { const X = Math.ceil(xf * sr), L = b.length - X, out = new Float32Array(L);
    for (let i = 0; i < L; i++) out[i] = i < X ? b[i] * Math.sqrt(i / X) + b[L + i] * Math.sqrt(1 - i / X) : b[i]; return out; }

// ----------------------------------------------------------------------------------------------------------------
// Bank: time-sliced rendering + loudness normalization
// ----------------------------------------------------------------------------------------------------------------
function loudness(d0, sr) { // max RMS over 30 ms windows (hop 10 ms) of a 150 Hz high-passed copy (rough perceptual weighting), and raw peak
    const bq = new BQ(); bq.set('hp', 150, 0.6, sr); const d = new Float32Array(d0.length); for (let i = 0; i < d.length; i++) d[i] = bq.p(d0[i]);
    const w = Math.max(1, (0.03 * sr) | 0), hop = Math.max(1, (0.01 * sr) | 0); let best = 0, peak = 0;
    for (let i = 0; i < d0.length; i++) { const a = Math.abs(d0[i]); if (a > peak) peak = a; }
    for (let s = 0; s + w <= d.length || s === 0; s += hop) { let acc = 0; const e = Math.min(d.length, s + w); for (let i = s; i < e; i++) acc += d[i] * d[i]; best = Math.max(best, Math.sqrt(acc / (e - s))); if (e >= d.length) break; }
    return { rms: best, peak };
}
function finishSfx(d, sr, target) {
    let end = d.length; while (end > 64 && Math.abs(d[end - 1]) < 2e-4) end--; // trim silent tail
    d = end < d.length ? d.slice(0, Math.min(d.length, end + 32)) : d;
    const fade = Math.min(d.length, 64); for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= i / fade;
    const L = loudness(d, sr); let g = L.rms > 0 ? target / L.rms : 1; if (L.peak * g > 0.89) g = 0.89 / L.peak;
    for (let i = 0; i < d.length; i++) d[i] *= g;
    return d;
}
function finishPeak(chs, peakTarget) { let p = 0; for (const d of chs) for (let i = 0; i < d.length; i++) p = Math.max(p, Math.abs(d[i]));
    const g = p > 0 ? peakTarget / p : 1; for (const d of chs) for (let i = 0; i < d.length; i++) d[i] *= g; return chs; }

// Pure render (no WebAudio): returns {sr, chans:[Float32Array...]}
// short, transient-rich sounds at 32 kHz; long tonal ones at 24 kHz (memory)
const sfxSr = (n) => (SFX[n].cat === 'ui' || (/^(step|dig|break|place)_/.test(n) && !/(metal|crystal)$/.test(n)) || n === 'hit' || n === 'swing' || n === 'land') ? SR_SFX : SR_MUS;
function renderSfx(name, v) { const sr = sfxSr(name), S = Syn(sr, hashStr(name) + v * 7919); S.v = v; return { sr, chans: [finishSfx(R[name](S), sr, SFX[name].target)] }; }
function renderLoop(name) { const sr = LOOP_SR[name] || SR_MUS, S = Syn(sr, hashStr(name)); return { sr, chans: finishPeak(LOOPS[name](S), 0.8) }; }
function renderInst(name, k) { const I = INSTS[name], sr = I.sr || SR_MUS, S = Syn(sr, hashStr(name) + k * 104729); return { sr, chans: finishPeak([I.make(S, I.bases[k])], 0.8) }; }
function renderJob(j) { return j[0] === 's' ? renderSfx(j[1], j[2]) : j[0] === 'l' ? renderLoop(j[1]) : renderInst(j[1], j[2]); }

class Bank {
    constructor() { this.sfx = {}; this.loops = {}; this.inst = {}; this.jobs = []; this.inflight = new Map(); this.worker = null; this.workerJobs = 0;
        this.bytes = 0; this.renderMs = 0; this.maxJobMs = 0; this.onReady = null; this.onDone = null; }
    toBuffer(r) {
        const n = r.chans.length, len = r.chans[0].length; let ab;
        try { ab = new AudioBuffer({ numberOfChannels: n, length: len, sampleRate: r.sr }); } catch (e) { ab = this.ctx.createBuffer(n, len, r.sr); }
        for (let c = 0; c < n; c++) ab.copyToChannel(r.chans[c], c);
        this.bytes += n * len * 4; return ab;
    }
    queueAll() {
        const J = this.jobs, names = Object.keys(SFX);
        const first = (n) => n.startsWith('ui_') || n.startsWith('step_') || n === 'pickup' || n === 'toast';
        for (const n of names) if (first(n)) J.push(['s', n, 0]);
        for (const n of names) if (!first(n)) J.push(['s', n, 0]);
        for (const n in LOOPS) J.push(['l', n]);
        for (const n in INSTS) INSTS[n].bases.forEach((_, k) => J.push(['i', n, k]));
        for (const n of names) for (let v = 1; v < SFX[n].vars; v++) J.push(['s', n, v]);
    }
    has(j) { return j[0] === 's' ? !!(this.sfx[j[1]] && this.sfx[j[1]][j[2]]) : j[0] === 'l' ? !!this.loops[j[1]] : !!(this.inst[j[1]] && this.inst[j[1]][j[2]]); }
    store(j, r) {
        if (this.has(j)) return; const ab = this.toBuffer(r);
        if (j[0] === 's') (this.sfx[j[1]] ||= [])[j[2]] = ab; else if (j[0] === 'l') this.loops[j[1]] = ab; else (this.inst[j[1]] ||= [])[j[2]] = ab;
        if (this.onReady) this.onReady(j);
        if (!this.jobs.length && !this.inflight.size && this.onDone) { const f = this.onDone; this.onDone = null; f(); }
    }
    run(j) { const t0 = performance.now(); this.store(j, renderJob(j)); const dt = performance.now() - t0; this.renderMs += dt; if (dt > this.maxJobMs) this.maxJobMs = dt; }
    // main-thread fallback: render until the time budget is spent
    step(budgetMs) { const t0 = performance.now(); while (this.jobs.length && performance.now() - t0 < budgetMs) this.run(this.jobs.shift()); return this.jobs.length; }
    // Web Worker path: keep a few jobs in flight so priorities can still change
    startWorker(url) {
        try { this.worker = new Worker(url); } catch (e) { this.worker = null; return false; }
        this.worker.onmessage = (e) => { const { key, job, sr, chans } = e.data; this.inflight.delete(key); this.workerJobs++; this.store(job, { sr, chans }); this.pump(); };
        this.worker.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); const w = this.worker; this.worker = null; if (w) w.terminate();
            for (const j of this.inflight.values()) this.jobs.unshift(j); this.inflight.clear(); if (this.onWorkerFail) this.onWorkerFail(); };
        this.pump(); return true;
    }
    pump() { while (this.worker && this.inflight.size < 3 && this.jobs.length) { const j = this.jobs.shift(); if (this.has(j)) continue; const key = j.join(':'); this.inflight.set(key, j); this.worker.postMessage({ key, job: j }); } }
    prioritize(pred) { const a = [], b = []; for (const j of this.jobs) (pred(j) ? a : b).push(j); this.jobs = a.concat(b); }
    take(pred) { for (let i = 0; i < this.jobs.length; i++) if (pred(this.jobs[i])) { this.run(this.jobs.splice(i, 1)[0]); return true; }
        for (const j of this.inflight.values()) if (pred(j)) { this.run(j); return true; } return false; }
    sfxBuf(name) { // random variant (avoid immediate repeat); render synchronously on demand if nothing ready
        let arr = this.sfx[name];
        if (!arr || !arr.length) { if (BIG_SFX[name]) { this.prioritize((j) => j[0] === 's' && j[1] === name); this.pump(); return null; }
            this.take((j) => j[0] === 's' && j[1] === name); arr = this.sfx[name]; if (!arr) return null; }
        const def = SFX[name], ready = arr.length; let v = (Math.random() * ready) | 0;
        if (ready > 1 && v === def.lastV) v = (v + 1) % ready; def.lastV = v; return arr[v] || arr.find(Boolean);
    }
    loopBuf(name) { if (!this.loops[name]) { this.prioritize((j) => j[0] === 'l' && j[1] === name); this.pump(); } return this.loops[name]; }
    instBuf(name, midi) { // closest ready base; returns [buffer, rate]
        const I = INSTS[name], arr = this.inst[name]; if (!arr) return null;
        if (midi == null) { const ready = arr.filter(Boolean); return ready.length ? [ready[(Math.random() * ready.length) | 0], 1] : null; }
        let best = -1, bd = 1e9; for (let k = 0; k < I.bases.length; k++) if (arr[k]) { const d = Math.abs(midi - I.bases[k]); if (d < bd) { bd = d; best = k; } }
        return best < 0 ? null : [arr[best], Math.pow(2, (midi - I.bases[best]) / 12)];
    }
}

// ----------------------------------------------------------------------------------------------------------------
// Music: scales, chords, generative composers
// ----------------------------------------------------------------------------------------------------------------
const IONIAN = [0, 2, 4, 5, 7, 9, 11], AEOLIAN = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10];
const degMidi = (root, scale, k) => root + scale[((k % 7) + 7) % 7] + 12 * Math.floor(k / 7);
function voice(root, scale, d, idx, lo, hi) { // chord tones (scale degree offsets idx from degree d) folded into [lo,hi]
    const out = idx.map((o) => { let m = degMidi(root, scale, d + o); while (m < lo) m += 12; while (m > hi) m -= 12; return m; });
    return [...new Set(out)].sort((a, b) => a - b);
}
const wpick = (arr) => arr[(Math.random() * arr.length) | 0];
const rr = (a, b) => a + (b - a) * Math.random();
function melodic(last, pool) { // stepwise-preferring choice from pool
    const near = pool.filter((m) => Math.abs(m - last) <= 5 && m !== last); return near.length && Math.random() < 0.8 ? wpick(near) : wpick(pool);
}
function rangePool(root, scale, lo, hi) { const p = []; for (let m = lo; m <= hi; m++) if (scale.includes(((m - root) % 12 + 12) % 12)) p.push(m); return p; }
const PENTA_MAJ = [0, 2, 4, 7, 9], PENTA_MIN = [0, 3, 5, 7, 10];

const COMPOSERS = {
    day: { insts: ['pad_warm', 'pluck', 'bass', 'bell'], init(s, t) { Object.assign(s, { root: 50, ch: 0, tc: t + 0.05, ta: t + 2, phrase: 0, last: 74, nb: t + 12 }); },
        run(L, s, t1) {
            const NEXT = { 0: [3, 5, 4, 1, 3], 5: [3, 1, 4], 3: [0, 4, 1, 5], 4: [0, 5, 3], 1: [4, 3] };
            while (s.tc < t1) { s.ch = wpick(NEXT[s.ch]); s.tones = voice(s.root, IONIAN, s.ch, [0, 2, 4, Math.random() < 0.5 ? 6 : 8], 55, 72);
                s.tones.forEach((m, i) => L.note('pad_warm', m, s.tc + i * 0.06, 0.075, { pan: (i - 1.5) * 0.35, dur: 8.6 }));
                L.note('bass', voice(s.root, IONIAN, s.ch, [0], 38, 49)[0], s.tc, 0.16, { dur: 8.4 }); s.tc += 8; }
            const pool = rangePool(s.root, PENTA_MAJ, 62, 86);
            while (s.ta < t1) { if (s.phrase <= 0) { s.phrase = 4 + ((Math.random() * 6) | 0); s.ta += rr(3, 8); continue; }
                s.last = melodic(s.last, s.tones && Math.random() < 0.4 ? s.tones.map((m) => m + 12) : pool);
                L.note('pluck', s.last, s.ta, rr(0.09, 0.14), { pan: rr(-0.5, 0.5), wet: true }); s.phrase--; s.ta += wpick([0.375, 0.75, 0.75, 0.75, 1.125, 1.5]); }
            while (s.nb < t1) { L.note('bell', wpick(pool) + 12, s.nb, 0.04, { pan: rr(-0.7, 0.7), wetOnly: true }); s.nb += rr(9, 18); }
        } },
    night: { insts: ['pad_cold', 'bell', 'bass'], init(s, t) { Object.assign(s, { root: 45, ch: 0, tc: t + 0.05, tb: t + 3, last: 76 }); },
        run(L, s, t1) {
            const NEXT = { 0: [5, 3, 6, 2], 5: [2, 6, 3], 3: [0, 4, 5], 4: [0, 5], 2: [5, 6, 3], 6: [0, 2] };
            while (s.tc < t1) { s.ch = wpick(NEXT[s.ch]); const tones = voice(s.root, AEOLIAN, s.ch, [0, 2, 4, 8], 52, 69);
                tones.forEach((m, i) => L.note('pad_cold', m, s.tc + i * 0.15, 0.11, { pan: (i - 1.5) * 0.4, dur: 12.5 }));
                L.note('bass', voice(s.root, AEOLIAN, s.ch, [0], 33, 44)[0], s.tc, 0.12, { dur: 12 }); s.tc += 12; }
            const pool = rangePool(s.root, PENTA_MIN, 69, 88);
            while (s.tb < t1) { s.last = melodic(s.last, pool); L.note('bell', s.last, s.tb, rr(0.05, 0.08), { pan: rr(-0.6, 0.6), wet: true });
                if (Math.random() < 0.3) L.note('bell', melodic(s.last, pool), s.tb + rr(0.4, 0.9), 0.04, { pan: rr(-0.6, 0.6), wetOnly: true });
                s.tb += rr(3, 7.5); }
        } },
    cave: { insts: ['drone_cave', 'drip', 'bell', 'pad_cold'], init(s, t, L) { L.loopInst('drone_cave', 0.2, t); Object.assign(s, { td: t + 1, tr: t + 4, tp: t + 10 }); },
        run(L, s, t1) {
            while (s.td < t1) { L.note('drip', null, s.td, rr(0.05, 0.13), { rate: rr(0.7, 1.4), pan: rr(-0.85, 0.85), wet: true }); s.td += Math.random() < 0.25 ? rr(0.15, 0.4) : rr(0.8, 4); }
            const pool = rangePool(45, PENTA_MIN, 45, 64);
            while (s.tr < t1) { L.note('bell', wpick(pool), s.tr, rr(0.06, 0.1), { pan: rr(-0.8, 0.8), wetOnly: true }); s.tr += rr(6, 14); }
            while (s.tp < t1) { const m = wpick([45, 48, 50, 52]); L.note('pad_cold', m, s.tp, 0.06, { dur: 9 }); L.note('pad_cold', m + 7, s.tp + 0.5, 0.04, { dur: 9 }); s.tp += rr(16, 26); }
        } },
    deep: { insts: ['drone_deep', 'bass', 'bell', 'pad_cold'], init(s, t, L) { L.loopInst('drone_deep', 0.12, t); Object.assign(s, { tb: t + 2, tr: t + 5, tp: t + 12 }); },
        run(L, s, t1) {
            while (s.tb < t1) { L.note('bass', wpick([26, 27, 31, 33]), s.tb, rr(0.13, 0.19), { dur: 6 }); s.tb += rr(6, 11); }
            while (s.tr < t1) { const m = wpick([40, 43, 46, 48, 52]); L.note('bell', m, s.tr, 0.08, { pan: rr(-0.7, 0.7), wetOnly: true });
                if (Math.random() < 0.5) L.note('bell', m + 6, s.tr + rr(0.8, 1.6), 0.05, { pan: rr(-0.7, 0.7), wetOnly: true }); s.tr += rr(8, 15); }
            while (s.tp < t1) { const m = wpick([38, 39, 41]); L.note('pad_cold', m + 12, s.tp, 0.05, { dur: 9 }); L.note('pad_cold', m + 13, s.tp + 1, 0.035, { dur: 8 }); s.tp += rr(18, 28); }
        } },
    danger: { insts: ['tension', 'thump', 'pluck'], init(s, t, L) { L.loopInst('tension', 0.07, t); Object.assign(s, { tt: t + 0.05, beat: 0, ts: t + 4.8 }); },
        run(L, s, t1) {
            const B = 0.6;
            while (s.tt < t1) { const acc = s.beat % 4 === 0; L.note('thump', null, s.tt, acc ? 0.42 : 0.28, { rate: acc ? 1 : 1.12 });
                if (s.beat % 8 === 3) L.note('thump', null, s.tt + B * 0.5, 0.18, { rate: 1.2 }); s.beat++; s.tt += B; }
            while (s.ts < t1) { for (const m of wpick([[45, 46], [45, 51], [40, 46]])) L.note('pluck', m, s.ts, 0.13, { pan: rr(-0.4, 0.4), wet: true }); s.ts += B * 8; }
        } },
    victory: { insts: ['pad_warm', 'bell', 'bass', 'shimmer', 'pluck'], init(s, t) { Object.assign(s, { root: 50, i: 0, tc: t + 0.05, ta: t + 0.05, tones: null }); },
        run(L, s, t1) {
            const PROG = [0, 4, 5, 3, 0, 3, 4, 0], D = 4;
            while (s.tc < t1) { const d = PROG[s.i % PROG.length]; s.tones = voice(s.root, IONIAN, d, [0, 2, 4, 7, 9], 57, 76);
                s.tones.forEach((m, i) => L.note('pad_warm', m, s.tc + i * 0.04, 0.07, { pan: (i - 2) * 0.3, dur: D + 0.6 }));
                L.note('bass', voice(s.root, IONIAN, d, [0], 38, 49)[0], s.tc, 0.2, { dur: D + 0.3 });
                if (s.i % 2 === 0) L.note('shimmer', null, s.tc, 0.12, { wet: true });
                s.chordAt = s.tc; s.i++; s.tc += D; }
            while (s.ta < t1) { if (s.tones) { const k = Math.round((s.ta - s.chordAt) / 0.25), tn = s.tones.map((m) => m + 12);
                const m = tn[k % tn.length] + 12 * Math.floor(k / tn.length) % 24; L.note(s.i > 8 && Math.random() < 0.5 ? 'pluck' : 'bell', Math.min(98, m), s.ta, 0.045, { pan: rr(-0.6, 0.6), wet: true }); }
                s.ta += 0.25; }
        } },
    menu: { insts: ['pad_cold', 'pad_warm', 'bell', 'shimmer', 'bass'], init(s, t) {
            const motif = []; let k = 4; for (let i = 0; i < 5; i++) { k += wpick([-2, -1, 1, 2, 3]); motif.push([k, wpick([0.5, 0.75, 1, 1])]); }
            Object.assign(s, { root: 50, i: 0, tc: t + 0.05, motif }); },
        run(L, s, t1) {
            const PROG = [0, 6, 3, 0, 5, 6, 3, 4], D = 7.5;
            while (s.tc < t1) { const d = PROG[s.i % PROG.length], tones = voice(s.root, DORIAN, d, [0, 2, 4, 8], 50, 69);
                tones.forEach((m, i) => { L.note('pad_cold', m, s.tc + i * 0.1, 0.095, { pan: (i - 1.5) * 0.4, dur: D + 1.2 }); if (i < 2) L.note('pad_warm', m + 12, s.tc + 0.5, 0.03, { dur: D }); });
                L.note('bass', voice(s.root, DORIAN, d, [0], 36, 47)[0], s.tc, 0.12, { dur: D + 0.5 });
                if (s.i % 2 === 1) { let t = s.tc + rr(1, 2); const shift = s.i % 4 === 3 ? d : 0;
                    for (const [k, len] of s.motif) { if (Math.random() < 0.85) L.note('bell', degMidi(s.root, DORIAN, k + shift + 7), t, rr(0.05, 0.08), { pan: rr(-0.4, 0.4), wet: true }); t += len * 1.2; } }
                if (s.i % 4 === 2) L.note('shimmer', null, s.tc + 2, 0.08, { wet: true });
                s.i++; s.tc += D; }
        } },
};
// v3-life: region contexts. Mossdeep = soft dorian plucks over the cave drone; Crystal Veins = glassy bell canons;
// Molten Root = low drones and slow brass-like swells; flying = wide warm pads with rising arpeggios.
Object.assign(COMPOSERS, {
    mossdeep: { insts: ['drone_cave', 'pluck', 'drip', 'pad_cold'], init(s, t, L) { L.loopInst('drone_cave', 0.12, t); Object.assign(s, { root: 50, tp: t + 1.5, phrase: 0, last: 69, tdr: t + 2, tpad: t + 6 }); },
        run(L, s, t1) {
            const pool = rangePool(s.root, DORIAN, 57, 81);
            while (s.tp < t1) { if (s.phrase <= 0) { s.phrase = 3 + ((Math.random() * 5) | 0); s.tp += rr(4, 9); continue; }
                s.last = melodic(s.last, pool); L.note('pluck', s.last, s.tp, rr(0.07, 0.12), { pan: rr(-0.7, 0.7), wet: true });
                if (Math.random() < 0.2) L.note('pluck', s.last - 12, s.tp, 0.06, { pan: rr(-0.3, 0.3) });
                s.phrase--; s.tp += wpick([0.5, 0.5, 1, 1, 1.5]); }
            while (s.tdr < t1) { L.note('drip', null, s.tdr, rr(0.04, 0.09), { rate: rr(0.8, 1.3), pan: rr(-0.9, 0.9), wetOnly: true }); s.tdr += rr(1.5, 6); }
            while (s.tpad < t1) { const m = wpick([50, 53, 55, 57]); L.note('pad_cold', m, s.tpad, 0.05, { dur: 10 }); L.note('pad_cold', m + 7, s.tpad + 0.4, 0.035, { dur: 10 }); s.tpad += rr(14, 22); }
        } },
    crystal: { insts: ['bell', 'shimmer', 'pad_cold'], init(s, t) { Object.assign(s, { root: 56, tb: t + 0.8, tc: t + 0.05, ts: t + 5, last: 80 }); },
        run(L, s, t1) {
            const pool = rangePool(s.root, [0, 2, 4, 6, 7, 11], 68, 96); // lydian-ish sparkle
            while (s.tb < t1) { s.last = melodic(s.last, pool); const v = rr(0.04, 0.07);
                L.note('bell', s.last, s.tb, v, { pan: rr(-0.8, 0.8), wet: true });
                L.note('bell', s.last + 12, s.tb + 0.75, v * 0.45, { pan: rr(-0.8, 0.8), wetOnly: true }); // canon echo an octave up
                s.tb += wpick([0.75, 1.5, 1.5, 2.25, 3]); }
            while (s.tc < t1) { const tones = voice(s.root, IONIAN, wpick([0, 3, 5]), [0, 4, 9], 56, 75);
                tones.forEach((m, i) => L.note('pad_cold', m, s.tc + i * 0.2, 0.05, { pan: (i - 1) * 0.5, dur: 11 })); s.tc += 10; }
            while (s.ts < t1) { L.note('shimmer', null, s.ts, 0.07, { wetOnly: true }); s.ts += rr(9, 16); }
        } },
    molten: { insts: ['drone_deep', 'bass', 'pad_warm', 'thump'], init(s, t, L) { L.loopInst('drone_deep', 0.16, t); Object.assign(s, { tb: t + 1, tsw: t + 4, tth: t + 7 }); },
        run(L, s, t1) {
            while (s.tb < t1) { L.note('bass', wpick([28, 31, 33, 35]), s.tb, rr(0.15, 0.22), { dur: 7 }); s.tb += rr(7, 10); }
            while (s.tsw < t1) { const m = wpick([40, 43, 45]); L.note('pad_warm', m, s.tsw, 0.05, { dur: 8 }); L.note('pad_warm', m + 6, s.tsw + 1.5, 0.03, { dur: 7 }); s.tsw += rr(12, 20); }
            while (s.tth < t1) { L.note('thump', null, s.tth, 0.14, { rate: 0.7, wet: true }); s.tth += rr(5, 12); }
        } },
    flying: { insts: ['pad_warm', 'bell', 'pluck', 'shimmer', 'bass'], init(s, t) { Object.assign(s, { root: 52, i: 0, tc: t + 0.05, ta: t + 1 }); },
        run(L, s, t1) {
            const PROG = [0, 4, 5, 3], D = 6;
            while (s.tc < t1) { const d = PROG[s.i % PROG.length]; s.tones = voice(s.root, IONIAN, d, [0, 2, 4, 6], 59, 79);
                s.tones.forEach((m, i) => L.note('pad_warm', m, s.tc + i * 0.05, 0.065, { pan: (i - 1.5) * 0.45, dur: D + 0.8 }));
                L.note('bass', voice(s.root, IONIAN, d, [0], 38, 49)[0], s.tc, 0.15, { dur: D + 0.4 });
                if (s.i % 2 === 0) L.note('shimmer', null, s.tc + 1, 0.08, { wetOnly: true });
                s.chordAt = s.tc; s.i++; s.tc += D; }
            while (s.ta < t1) { if (s.tones) { const tn = s.tones.map((m) => m + 12), k = Math.max(0, Math.round((s.ta - s.chordAt) / 0.375));
                    if (k < 10) L.note(k % 3 === 2 ? 'bell' : 'pluck', tn[k % tn.length] + 12 * (Math.floor(k / tn.length) % 2), s.ta, 0.06 + 0.005 * k, { pan: Math.sin(k) * 0.6, wet: true }); }
                s.ta += 0.375; }
        } },
});
const MUSIC_ALIAS = { cave: 'mossdeep', deep: 'molten' }; // v3-life: the old cave/deep states now play the region music
const MUSIC_STATES = ['menu', 'day', 'night', 'cave', 'deep', 'danger', 'victory', 'none', 'mossdeep', 'crystal', 'molten', 'flying'];

// ----------------------------------------------------------------------------------------------------------------
// Engine (bound to one AudioContext — realtime or offline)
// ----------------------------------------------------------------------------------------------------------------
const MAX_VOICES = 24, MAX_MUSIC_NOTES = 40, LOOKAHEAD = 1.0;
class Layer {
    constructor(eng, state) {
        const c = eng.ctx; this.eng = eng; this.state = state; this.comp = COMPOSERS[state]; this.s = {}; this.loops = []; this.alive = true;
        this.dry = c.createGain(); this.wet = c.createGain(); this.dry.gain.value = 0; this.wet.gain.value = 0;
        this.dry.connect(eng.musicBus); this.wet.connect(eng.musicVerb);
    }
    note(inst, midi, t, vol, o = {}) {
        const e = this.eng; if (e.musicNotes >= MAX_MUSIC_NOTES) return;
        const r = e.bank.instBuf(inst, midi); if (!r) return;
        const c = e.ctx, now = c.currentTime; if (t < now) t = now;
        const src = c.createBufferSource(); src.buffer = r[0]; src.playbackRate.value = r[1] * (o.rate || 1);
        const g = c.createGain(); g.gain.value = vol; src.connect(g); let out = g;
        if (o.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); g.connect(p); out = p; }
        if (!o.wetOnly) out.connect(this.dry);
        if (o.wet || o.wetOnly) out.connect(this.wet);
        src.start(t);
        if (o.dur) { g.gain.setValueAtTime(vol, t + o.dur); g.gain.setTargetAtTime(0, t + o.dur, 0.5); src.stop(t + o.dur + 3); }
        e.musicNotes++; src.onended = () => { e.musicNotes--; out.disconnect(); if (out !== g) g.disconnect(); };
    }
    loopInst(inst, vol, t) {
        const r = this.eng.bank.instBuf(inst, null);
        if (!r) { (this.pendingLoops ||= []).push([inst, vol]); return; } // started by Engine.onBankReady
        const c = this.eng.ctx, src = c.createBufferSource(), g = c.createGain();
        src.buffer = r[0]; src.loop = true; g.gain.value = vol; src.connect(g); g.connect(this.dry); g.connect(this.wet);
        src.start(Math.max(t, c.currentTime), Math.random() * r[0].duration); this.loops.push([src, g]);
    }
    fadeIn(t, sec) { for (const [n, v] of [[this.dry, 1], [this.wet, 1]]) { n.gain.setValueAtTime(n.gain.value, t); n.gain.linearRampToValueAtTime(v, t + sec); } }
    fadeOut(t, sec) {
        this.alive = false; for (const n of [this.dry, this.wet]) { n.gain.cancelScheduledValues(t); n.gain.setValueAtTime(n.gain.value, t); n.gain.linearRampToValueAtTime(0, t + sec); }
        for (const [src] of this.loops) { try { src.stop(t + sec + 0.05); } catch (e) { /* already stopped */ } }
        this.killAt = t + sec + 0.1;
    }
    dispose() { this.dry.disconnect(); this.wet.disconnect(); for (const [s, g] of this.loops) { s.disconnect(); g.disconnect(); } this.loops = []; }
    tick(until) { if (this.alive) this.comp.run(this, this.s, until); }
}

const SOFTCLIP = (() => { const n = 2049, k = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
    k[i] = Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18)); } return k; })();
class Engine {
    constructor(ctx, bank) {
        this.ctx = ctx; this.bank = bank; bank.ctx = ctx; bank.onReady = (j) => this.onBankReady(j); // last engine created gets the ready callbacks
        const c = ctx;
        this.out = c.createGain(); this.out.gain.value = 1;                // master volume (after limiter)
        this.comp = c.createDynamicsCompressor();                          // limiter-ish
        this.comp.threshold.value = -12; this.comp.knee.value = 6; this.comp.ratio.value = 12; this.comp.attack.value = 0.002; this.comp.release.value = 0.2;
        this.pre = c.createGain(); this.pre.gain.value = 0.35; // headroom: single sounds stay below the limiter knee
        this.clip = c.createWaveShaper(); this.clip.curve = SOFTCLIP; // safety: linear to 0.8, soft knee to < 1.0
        this.pre.connect(this.comp); this.comp.connect(this.clip); this.clip.connect(this.out); this.out.connect(c.destination);
        this.verb = c.createConvolver(); // impulse response is generated in a separate task (see setReverb) to keep init short
        this.verbRet = c.createGain(); this.verbRet.gain.value = 0.8;
        this.verb.connect(this.verbRet); this.verbRet.connect(this.pre);
        this.sfxBus = c.createGain(); this.sfxBus.connect(this.pre);
        this.sfxVerb = c.createGain(); this.sfxVerb.gain.value = 0.12; this.sfxBus.connect(this.sfxVerb); this.sfxVerb.connect(this.verb);
        this.musicBus = c.createGain(); this.musicBus.connect(this.pre);
        this.musicVerb = c.createGain(); this.musicVerb.gain.value = 1; this.musicVerb.connect(this.verb);
        this.musicSend = c.createGain(); this.musicSend.gain.value = 0.35; this.musicBus.connect(this.musicSend); this.musicSend.connect(this.verb);
        this.musicMaster = this.musicBus; // music volume applied on bus + verb send
        this.voices = []; this.lastPlay = {}; this.loops = {}; this.layers = []; this.bed = null; this.danger = null; this.bedState = 'none'; this.musicNotes = 0;
        this.lx = 0; this.ly = 0; this.lz = 0; this.lyaw = NaN; this.lpitch = NaN;
        this.vol = [1, 1, 1]; this.applyVolume(1, 1, 1, true);
    }
    setReverb() { const t = performance.now(); this.verb.buffer = this.makeIR(2.6); stats.irMs = performance.now() - t; }
    makeIR(sec) { // stereo decaying noise, progressively darker; 12 ms pre-delay
        const c = this.ctx, sr = c.sampleRate, n = Math.ceil(sec * sr), ir = c.createBuffer(2, n, sr), rnd = mulberry32(12345);
        const kd = Math.exp(-6.9 / (sec * sr)), pd = (0.012 * sr) | 0, ramp = (0.018 * sr) | 0;
        for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0, e = 1;
            for (let i = 0; i < n; i++) { const k = 0.2 + 0.75 * i / n; lp += (1 - k) * ((rnd() * 2 - 1) - lp); e *= kd;
                d[i] = i < pd ? 0 : lp * e * (i < pd + ramp ? (i - pd) / ramp : 1); } }
        let p = 0; for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) p += d[i] * d[i]; }
        const g = 1 / Math.sqrt(p / 2) * 0.5; for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) d[i] *= g; }
        return ir;
    }
    applyVolume(m, mu, s, instant) {
        const t = this.ctx.currentTime, set = (p, v) => instant ? (p.value = v) : p.setTargetAtTime(v, t, 0.05);
        set(this.out.gain, m); set(this.musicBus.gain, mu * 0.9); set(this.musicVerb.gain, mu * 0.9); set(this.sfxBus.gain, s);
    }
    // ---- SFX
    play(name, x, y, z, vol, pitch) {
        const def = SFX[name]; if (!def) return;
        const c = this.ctx, now = c.currentTime;
        vol = (typeof vol === 'number' && isFinite(vol)) ? Math.min(4, Math.max(0, vol)) : 1; if (vol <= 0.001) return;
        pitch = (typeof pitch === 'number' && isFinite(pitch) && pitch > 0) ? pitch : 1;
        const pos = typeof x === 'number' && isFinite(x) && isFinite(y) && isFinite(z);
        let dist = 0;
        if (pos) { const dx = x - this.lx, dy = y - this.ly, dz = z - this.lz; dist = Math.sqrt(dx * dx + dy * dy + dz * dz); if (dist > def.range) return; }
        // dedupe bursts of the same sound at the same spot
        const lp = this.lastPlay[name] || (this.lastPlay[name] = [-1, 0, 0, 0]);
        if (now - lp[0] < def.gap && (!pos || Math.abs(x - lp[1]) + Math.abs(y - lp[2]) + Math.abs(z - lp[3]) < 1.5)) return;
        // per-name cap -> steal oldest of this name; global cap -> steal oldest of lowest priority
        let same = 0, oldestSame = null;
        for (const v of this.voices) if (v.name === name && !v.dead) { same++; if (!oldestSame) oldestSame = v; }
        if (same >= def.max) this.kill(oldestSame);
        if (this.live() >= MAX_VOICES) {
            let vic = null; for (const v of this.voices) if (!v.dead && (!vic || v.prio < vic.prio)) vic = v;
            if (vic && vic.prio > def.prio) return; // everything playing is more important
            this.kill(vic);
        }
        const buf = this.bank.sfxBuf(name); if (!buf) return;
        lp[0] = now; if (pos) { lp[1] = x; lp[2] = y; lp[3] = z; }
        const src = c.createBufferSource(); src.buffer = buf;
        src.playbackRate.value = Math.min(4, Math.max(0.25, pitch * (1 + (Math.random() * 2 - 1) * def.pj)));
        const g = c.createGain(); g.gain.value = vol * (1 - Math.random() * def.vj); src.connect(g);
        const v = { name, src, g, nodes: [g], prio: def.prio, t: now, dead: false };
        if (pos) {
            let head = g;
            if (dist > 10) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(1200, 16000 * Math.exp(-(dist - 10) / 14)); g.connect(f); head = f; v.nodes.push(f); }
            const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = def.ref; p.rolloffFactor = 1; p.maxDistance = 10000;
            if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
            head.connect(p); p.connect(this.sfxBus); v.nodes.push(p);
        } else g.connect(this.sfxBus);
        src.onended = () => { v.dead = true; for (const n of v.nodes) n.disconnect(); const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); };
        src.start(now); this.voices.push(v);
    }
    live() { let n = 0; for (const v of this.voices) if (!v.dead) n++; return n; }
    kill(v) { if (!v || v.dead) return; v.dead = true; const t = this.ctx.currentTime; v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.012); try { v.src.stop(t + 0.06); } catch (e) { /* noop */ } }
    listener(x, y, z, yaw, pitch) {
        if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return;
        const L = this.ctx.listener;
        if (x !== this.lx || y !== this.ly || z !== this.lz) { this.lx = x; this.ly = y; this.lz = z;
            if (L.positionX) { L.positionX.value = x; L.positionY.value = y; L.positionZ.value = z; } else L.setPosition(x, y, z); }
        if (isFinite(yaw) && isFinite(pitch) && (yaw !== this.lyaw || pitch !== this.lpitch)) { this.lyaw = yaw; this.lpitch = pitch;
            const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
            const fx = -sy * cp, fy = sp, fz = -cy * cp, ux = sy * sp, uy = cp, uz = cy * sp;
            if (L.forwardX) { L.forwardX.value = fx; L.forwardY.value = fy; L.forwardZ.value = fz; L.upX.value = ux; L.upY.value = uy; L.upZ.value = uz; }
            else L.setOrientation(fx, fy, fz, ux, uy, uz); }
    }
    // ---- loops
    loop(name, vol) {
        if (!LOOPS[name]) return; vol = (typeof vol === 'number' && isFinite(vol)) ? Math.max(0, Math.min(1.5, vol)) : 0;
        let L = this.loops[name]; if (!L) L = this.loops[name] = { vol: 0, src: null, g: null };
        if (Math.abs(vol - L.vol) < 0.004 && (vol > 0) === !!L.src) return;
        L.vol = vol; const c = this.ctx, t = c.currentTime;
        if (vol > 0) {
            if (!L.src) { const buf = this.bank.loopBuf(name); if (!buf) { L.vol = 0; L.want = vol; return; } L.want = 0;
                L.src = c.createBufferSource(); L.src.buffer = buf; L.src.loop = true; L.g = c.createGain(); L.g.gain.value = 0;
                L.src.connect(L.g); L.g.connect(this.sfxBus); L.src.start(t, Math.random() * buf.duration); }
            L.g.gain.setTargetAtTime(vol * LOOP_GAIN[name], t, 0.25);
            if (name === 'glide') L.src.playbackRate.setTargetAtTime(0.8 + 0.4 * Math.min(1, vol), t, 0.2);
            if (name === 'engine') L.src.playbackRate.setTargetAtTime(this.engineRate || 1, t, 0.15);
            if (name === 'airflow') L.src.playbackRate.setTargetAtTime(0.75 + 0.5 * Math.min(1, vol), t, 0.3);
        } else if (L.src || L.want) { L.want = 0; if (!L.src) return;
            const { src, g } = L; g.gain.setTargetAtTime(0, t, 0.25); src.stop(t + 1.6); src.onended = () => { src.disconnect(); g.disconnect(); }; L.src = null; L.g = null;
        }
    }
    onBankReady(j) {
        if (j[0] === 'l') { const L = this.loops[j[1]]; if (L && L.want > 0) this.loop(j[1], L.want); }
        else if (j[0] === 'i') for (const ly of this.layers) if (ly.alive && ly.pendingLoops) {
            const p = ly.pendingLoops; ly.pendingLoops = null; for (const [inst, vol] of p) ly.loopInst(inst, vol, this.ctx.currentTime); }
    }
    // ---- music
    music(state, tension) {
        if (!MUSIC_STATES.includes(state)) return;
        const t = this.ctx.currentTime;
        if (state === 'danger') { this.tension(1); return; }
        // v3-life: tension is a continuous overlay (0..1) on top of the context bed
        this.tension(typeof tension === 'number' && isFinite(tension) ? tension : 0);
        state = MUSIC_ALIAS[state] || state;
        if (state === this.bedState) return;
        this.bedState = state;
        if (this.bed) { this.bed.fadeOut(t, 4); this.bed = null; }
        if (state !== 'none') this.bed = this.startLayer(state, t + 0.3, state === 'victory' ? 1.5 : 4);
        this.sfxVerb.gain.setTargetAtTime(state === 'cave' || state === 'deep' || state === 'mossdeep' || state === 'crystal' || state === 'molten' ? 0.32 : 0.12, t, 1);
    }
    tension(level) { // v3-life: danger layer gain follows the level; bed ducks a little under it
        level = Math.max(0, Math.min(1, level)); const t = this.ctx.currentTime; this.tensionLevel = level;
        if (level > 0.04) {
            if (!this.danger) { this.danger = this.startLayer('danger', t, 0.01); for (const n of [this.danger.dry, this.danger.wet]) { n.gain.cancelScheduledValues(t); n.gain.setValueAtTime(0, t); } }
            const g = 0.25 + 0.75 * level; for (const n of [this.danger.dry, this.danger.wet]) n.gain.setTargetAtTime(g, t, 1.2);
        } else if (this.danger) { this.danger.fadeOut(t, 3.5); this.danger = null; }
        if (this.bed && this.bed.alive && Math.abs(level - (this.bed.duck || 0)) > 0.02) { this.bed.duck = level;
            for (const n of [this.bed.dry, this.bed.wet]) { n.gain.cancelScheduledValues(t); n.gain.setValueAtTime(n.gain.value, t); n.gain.setTargetAtTime(1 - 0.45 * level, t, 1.5); } }
    }
    startLayer(state, t, fade) {
        const comp = COMPOSERS[state]; this.bank.prioritize((j) => j[0] === 'i' && comp.insts.includes(j[1]) && j[2] === 0);
        let dying = this.layers.filter((l) => !l.alive); while (dying.length > 2) { const l = dying.shift(); l.dispose(); this.layers.splice(this.layers.indexOf(l), 1); }
        const L = new Layer(this, state); comp.init(L.s, t, L); L.fadeIn(t, fade); this.layers.push(L); L.tick(this.ctx.currentTime + LOOKAHEAD); return L;
    }
    tick() { // music scheduler (call every ~100-250 ms; offline: once with a large horizon)
        const now = this.ctx.currentTime;
        for (let i = this.layers.length - 1; i >= 0; i--) { const L = this.layers[i];
            if (!L.alive && now > L.killAt) { L.dispose(); this.layers.splice(i, 1); continue; }
            L.tick(now + LOOKAHEAD); }
    }
}

// Web Worker entry: the same file renders jobs off the main thread
if (typeof document === 'undefined' && typeof importScripts === 'function') {
    self.onmessage = (e) => { const { key, job } = e.data; const r = renderJob(job); self.postMessage({ key, job, sr: r.sr, chans: r.chans }, r.chans.map((c) => c.buffer)); };
    return;
}
const SCRIPT_URL = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || null;

// ----------------------------------------------------------------------------------------------------------------
// Public API (window.STAudio)
// ----------------------------------------------------------------------------------------------------------------
let ctx = null, eng = null, bank = null, timer = 0, workScheduled = false;
const pending = { vol: [1, 1, 1], music: null, loops: {} };
const stats = { initMs: 0, firstReadyMs: 0, allReadyMs: 0, slices: 0, maxSliceMs: 0, t0: 0 };

function work(deadline) {
    workScheduled = false; if (!bank) return;
    const t0 = performance.now(); let budget = 8;
    if (deadline && deadline.timeRemaining) budget = Math.max(3, Math.min(10, deadline.timeRemaining() - 1));
    const left = bank.step(budget); const dt = performance.now() - t0; stats.slices++; if (dt > stats.maxSliceMs) stats.maxSliceMs = dt;
    if (left && !bank.worker) scheduleWork();
}
function scheduleWork() {
    if (workScheduled) return; workScheduled = true;
    if (G.requestIdleCallback) G.requestIdleCallback(work, { timeout: 120 }); else setTimeout(work, 16);
}

const API = {
    init() {
        try {
            if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
            const AC = G.AudioContext || G.webkitAudioContext; if (!AC) return;
            const t0 = performance.now(); stats.t0 = t0;
            ctx = new AC({ latencyHint: 'interactive' }); stats.ctxMs = performance.now() - t0;
            bank = new Bank(); bank.ctx = ctx; bank.queueAll();
            const te = performance.now(); eng = new Engine(ctx, bank); stats.engineMs = performance.now() - te;
            setTimeout(() => eng.setReverb(), 60); // separate task, after the context-creation task
            eng.applyVolume(pending.vol[0], pending.vol[1], pending.vol[2], true);
            bank.onDone = () => { stats.allReadyMs = performance.now() - stats.t0; };
            bank.onWorkerFail = () => scheduleWork();
            if (!(SCRIPT_URL && G.Worker && !API.noWorker && bank.startWorker(SCRIPT_URL))) scheduleWork();
            if (ctx.state === 'suspended') ctx.resume();
            timer = setInterval(() => { if (eng && ctx.state === 'running') eng.tick(); }, 120);
            if (pending.music) eng.music(pending.music, pending.tension || 0);
            for (const n in pending.loops) eng.loop(n, pending.loops[n]);
            stats.initMs = performance.now() - t0;
        } catch (e) { console.warn('STAudio.init failed', e); }
    },
    play(name, x, y, z, vol, pitch) {
        if (!eng || ctx.state !== 'running') return;
        try { eng.play(String(name), x, y, z, vol, pitch); } catch (e) { console.warn('STAudio.play', name, e); }
    },
    listener(x, y, z, yaw, pitch) { if (eng) eng.listener(+x, +y, +z, +yaw, +pitch); },
    music(state, tension) { // v3-life: optional tension 0..1 (danger overlay level)
        state = String(state); if (!MUSIC_STATES.includes(state)) return;
        tension = +tension || 0;
        API.musicLog.push([Math.round(performance.now()), state, tension]); if (API.musicLog.length > 100) API.musicLog.shift();
        if (state !== 'danger') { pending.music = state; pending.tension = tension; }
        if (!eng) return;
        try { eng.music(state, tension); } catch (e) { console.warn('STAudio.music', state, e); }
    },
    musicLog: [],
    loop(name, vol) {
        name = String(name); if (!LOOPS[name]) return;
        pending.loops[name] = +vol || 0;
        if (eng) try { eng.loop(name, +vol || 0); } catch (e) { console.warn('STAudio.loop', name, e); }
    },
    engineRate(r) {
        r = (typeof r === 'number' && isFinite(r)) ? Math.max(0.3, Math.min(2, r)) : 1;
        if (!eng) return; eng.engineRate = r;
        const L = eng.loops.engine; if (L && L.src) L.src.playbackRate.setTargetAtTime(r, ctx.currentTime, 0.15);
    },
    setVolume(master, music, sfx) {
        const cl = (v, d) => (typeof v === 'number' && isFinite(v)) ? Math.max(0, Math.min(1, v)) : d;
        pending.vol = [cl(master, pending.vol[0]), cl(music, pending.vol[1]), cl(sfx, pending.vol[2])];
        if (eng) eng.applyVolume(...pending.vol);
    },
    // ---- introspection / testing
    names: Object.keys(SFX), loopNames: Object.keys(LOOPS), musicStates: MUSIC_STATES,
    _stats() { return Object.assign({}, stats, bank ? { pending: bank.jobs.length, bytes: bank.bytes, renderMs: bank.renderMs, maxJobMs: bank.maxJobMs } : {},
        bank ? { worker: !!bank.worker, workerJobs: bank.workerJobs } : {},
        eng ? { voices: eng.live(), musicNotes: eng.musicNotes, layers: eng.layers.length, state: ctx.state, reduction: eng.comp.reduction } : {}); },
    _ctx() { return ctx; }, _engine() { return eng; },
    _renderAllNow() { if (bank) while (bank.jobs.length) bank.run(bank.jobs.shift()); },
    // Build an engine on another context (e.g. OfflineAudioContext) sharing the rendered bank
    _engineFor(c) { if (!bank) { bank = new Bank(); bank.queueAll(); } const keep = bank.onReady, kctx = bank.ctx, e = new Engine(c, bank);
        if (keep) { bank.onReady = keep; bank.ctx = kctx; } e.setReverb(); return e; },
    _synth: { renderSfx, renderLoop, renderInst, loudness, SFX, INSTS, LOOPS, SR_SFX, SR_MUS },
};
G.STAudio = API;
if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof document !== 'undefined') { // also unlock/resume on any user gesture
    const unlock = () => { API.init(); if (ctx && ctx.state === 'running') { for (const ev of ['pointerdown', 'keydown', 'touchstart']) document.removeEventListener(ev, unlock, true); } };
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) document.addEventListener(ev, unlock, true);
}
})();
