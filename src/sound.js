// ---------- Sound ----------
// Every layer is a looping buffer set to the same A-weighted level, so the
// loudness of any mix can be worked out exactly from the slider positions.
const TARGET = -34;            // dBFS(A) of one layer with its slider at 100
const CEILING = -14;           // loudest unweighted mix level, leaves room for peaks
const N1 = 2 ** 19, N2 = 2 ** 20;
const toDb = x => 10 * Math.log10(x), amp = db => 10 ** (db / 20), pow = db => 10 ** (db / 10);
const sliderGain = v => v <= 0 ? 0 : amp((v - 100) * 0.36);

function aWeight(f) {          // linear gain, IEC 61672 curve
  const q = f * f;
  return 1.2589 * (12194 ** 2 * q * q) / ((q + 424.36) * Math.sqrt((q + 11599.29) * (q + 544496.41)) * (q + 12194 ** 2));
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  for (let len = 2; len <= n; len *= 2) {
    const half = len / 2, step = n / len;
    for (let i = 0; i < n; i += len) for (let k = 0, t = 0; k < half; k++, t += step) {
      const a = i + k, b = a + half, xr = re[b] * cos[t] - im[b] * sin[t], xi = re[b] * sin[t] + im[b] * cos[t];
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}

// Random-phase noise with any spectrum. Built in the frequency domain, so it
// repeats without a seam, and one transform gives two independent ears.
function shaped(n, rate, shape) {
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let k = 1; k < n; k++) {
    if (k === n / 2) continue;
    const m = shape(Math.min(k, n - k) * rate / n), ph = Math.random() * 2 * Math.PI;
    re[k] = m * Math.cos(ph); im[k] = m * Math.sin(ph);
  }
  fft(re, im);
  const out = [Float32Array.from(re), Float32Array.from(im)];
  let p = 0;
  for (const c of out) for (let i = 0; i < n; i++) p += c[i] * c[i];
  const g = 1 / Math.sqrt(p / (2 * n));
  for (const c of out) for (let i = 0; i < n; i++) c[i] *= g;
  return out;
}

const hp = (f, f0, o = 2) => 1 / Math.sqrt(1 + (f0 / f) ** (2 * o));
const lp = (f, f0, o = 2) => 1 / Math.sqrt(1 + (f / f0) ** (2 * o));
const tilt = (f, db) => (f / 1000) ** (db / 6.0206);
const rnd = (a, b) => a + Math.random() * (b - a), logRnd = (a, b) => a * (b / a) ** Math.random();

// Adds a short decaying ping, wrapping round the loop point.
function ping(out, at, f, rise, tau, level, pan) {
  const n = out[0].length, rate = ping.rate, len = Math.min(n, Math.ceil(tau * 6 * rate));
  const l = level * Math.cos(pan * Math.PI / 2), r = level * Math.sin(pan * Math.PI / 2);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / rate, v = Math.sin(ph) * Math.exp(-t / tau) * Math.min(1, i / 24);
    ph += 2 * Math.PI * f * (1 + rise * t) / rate;
    const j = (at + i) % n;
    out[0][j] += v * l; out[1][j] += v * r;
  }
}

// Colored noise. Below brown the bass cutoff rises from 35 to 50 Hz, which
// leaves about 3 dB more room for volume.
const noiseShape = slope => { const cut = 35 + 5 * Math.max(0, slope - 7); return f => tilt(f, -slope) * hp(f, cut, 3) * lp(f, 17000, 5); };
const noisePeaks = {};
function noisePeak(slope) {    // unweighted level at slider 100, known before the noise is built
  if (!(slope in noisePeaks)) {
    const m = noiseShape(slope); let u = 0, a = 0;
    for (let f = 10; f < 22000; f *= 1.01) { const p = m(f) ** 2 * f; u += p; a += p * aWeight(f) ** 2; }
    noisePeaks[slope] = TARGET + toDb(u / a);
  }
  return noisePeaks[slope];
}

const make = {
  noise: (rate, s) => shaped(N1, rate, noiseShape(s.slope)),

  fan(rate) {
    const n = N2, out = shaped(n, rate, f => tilt(f, -5) * hp(f, 45, 3) * lp(f, 2600, 1) * (1 + 0.7 * Math.exp(-(Math.log2(f / 260) ** 2) * 2)));
    const turns = Math.round(104 * n / rate), slow = Math.round(0.35 * n / rate);
    for (let i = 0; i < n; i++) {
      const p = 2 * Math.PI * i / n, w = 1 + 0.05 * Math.sin(slow * p);
      const hum = 0.16 * Math.sin(turns * p) + 0.07 * Math.sin(2 * turns * p + 1) + 0.03 * Math.sin(3 * turns * p + 2);
      out[0][i] = out[0][i] * w + hum; out[1][i] = out[1][i] * w + hum;
    }
    return out;
  },

  rain(rate) {
    const n = N1, secs = n / rate, out = shaped(n, rate, f => tilt(f, -2.2) * hp(f, 260, 1.5) * lp(f, 9500, 1.5));
    for (let i = 0; i < 150 * secs; i++) ping(out, Math.random() * n | 0, logRnd(1500, 7500), 0, rnd(0.001, 0.005), 0.5 + 4.5 * Math.random() ** 4, Math.random());
    for (let i = 0; i < 14 * secs; i++) ping(out, Math.random() * n | 0, logRnd(320, 950), 1.5, rnd(0.010, 0.026), 0.5 + 2 * Math.random() ** 3, Math.random());
    return out;
  },

  wind(rate) {
    const n = N2, src = shaped(n, rate, f => tilt(f, -2) * hp(f, 60, 2) * lp(f, 6000, 2)), out = [new Float32Array(n), new Float32Array(n)];
    const swell = [[1, .5], [2, .34], [3, .3], [5, .2], [8, .1]].map(([c, a]) => [c, a, rnd(0, 6.28)]);
    for (let ch = 0; ch < 2; ch++) {
      let low = 0, band = 0, g = 0, cut = 0;
      for (let i = -9600; i < n; i++) {          // run in first so the loop point is settled
        const j = (i + n) % n;
        if (i % 32 === 0) {
          g = 0;
          for (const [c, a, ph] of swell) g += a * Math.sin(2 * Math.PI * c * j / n + ph + ch * .35);
          cut = 2 * Math.sin(Math.PI * 380 * 2 ** (g * .85) / rate);
        }
        low += cut * band;
        band += cut * (src[ch][j] - low - .75 * band);
        if (i >= 0) out[ch][i] = (band + .35 * low) * (.62 + .38 * Math.tanh(g));
      }
    }
    return out;
  },

  stream(rate) {
    const n = N1, secs = n / rate, out = shaped(n, rate, f => tilt(f, -4) * hp(f, 300, 1.5) * lp(f, 5200, 1.5));
    for (const c of out) for (let i = 0; i < n; i++) c[i] *= .55;
    for (let i = 0; i < 420 * secs; i++) {
      const f = logRnd(380, 2600);
      ping(out, Math.random() * n | 0, f, rnd(1, 9), Math.min(.035, 9 / f) * rnd(.6, 1.4), .15 + 1.5 * Math.random() ** 5, rnd(.12, .88));
    }
    return out;
  },

  beach: (rate, s, ctx) => recording("beach", ctx, 4),
  fire: (rate, s, ctx) => recording("fire", ctx, 1.5),
  birds: (rate, s, ctx) => recording("birds", ctx, 3),
};

// Decode a bundled recording and blend its end into its start.
async function recording(name, ctx, fade) {
  const raw = atob(document.getElementById("rec-" + name).textContent.trim()), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const buf = await ctx.decodeAudioData(bytes.buffer), cut = Math.round(.08 * buf.sampleRate), f = Math.round(fade * buf.sampleRate);
  return [0, 1].map(ch => {
    const x = buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1)).subarray(cut, buf.length - cut), n = x.length - f, y = x.slice(0, n);
    for (let i = 0; i < f; i++) { const t = i / f * Math.PI / 2; y[i] = x[i] * Math.sin(t) + x[n + i] * Math.cos(t); }
    return y;
  });
}

// Mean A-weighted and plain power per ear, from windows spread over the loop.
function measure([l, r], rate) {
  const w = 2 ** 15, count = Math.min(120, Math.max(8, Math.floor(l.length / w))), re = new Float64Array(w), im = new Float64Array(w);
  let a = 0, u = 0;
  for (let c = 0; c < count; c++) {
    const at = Math.floor((l.length - w) * c / (count - 1));
    for (let i = 0; i < w; i++) { const h = .5 - .5 * Math.cos(2 * Math.PI * i / w); re[i] = l[at + i] * h; im[i] = r[at + i] * h; }
    fft(re, im);
    for (let k = 1; k < w; k++) {
      const p = re[k] * re[k] + im[k] * im[k], g = aWeight(Math.min(k, w - k) * rate / w);
      a += p * g * g; u += p;
    }
  }
  const scale = 1 / (2 * count * w * w * .375);
  return { a: toDb(a * scale), u: toDb(u * scale) };
}

// Some layers play two copies at slightly different speeds, which takes a very
// long time to line up again, so no repeat stands out.
const SECOND = { noise: .87, rain: .91, wind: .83, stream: .9, fire: .93 };

class Engine {
  constructor(ctx) {
    this.ctx = ctx; this.layers = {}; this.peak = {};
    const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.mix = g(1); this.pulse = g(1); this.vol = g(0); this.timer = g(1); this.fade = g(0); this.out = g(1);
    this.mix.connect(this.pulse).connect(this.vol).connect(this.timer).connect(this.fade).connect(this.out);

    // Straight line up to 0.8, then bends gently, so stray peaks never crackle.
    const clip = ctx.createWaveShaper(), m = 4097, curve = new Float32Array(m);
    for (let i = 0; i < m; i++) { const x = (i / (m - 1) * 2 - 1), s = Math.abs(x); curve[i] = Math.sign(x) * (s < .8 ? s : .8 + .18 * Math.tanh((s - .8) / .18)); }
    clip.curve = curve;
    this.out.connect(clip).connect(ctx.destination);
    const split = ctx.createChannelSplitter(2);
    clip.connect(split);
    this.ears = [0, 1].map(i => { const a = ctx.createAnalyser(); a.fftSize = 8192; a.smoothingTimeConstant = 0; split.connect(a, i); return a; });
    this.bins = new Float32Array(4096);
    this.weights = Float32Array.from({ length: 4096 }, (_, k) => k ? aWeight(k * ctx.sampleRate / 8192) ** 2 : 0);

    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = 16;
    this.depth = g(0); this.lfo.connect(this.depth).connect(this.pulse.gain); this.lfo.start();

    this.binGain = g(0); this.binEnv = g(1);
    const join = ctx.createChannelMerger(2);
    this.tones = [0, 1].map(i => { const o = ctx.createOscillator(); o.connect(join, 0, i); o.start(); return o; });
    join.connect(this.binGain).connect(this.binEnv).connect(this.vol);
  }

  ramp(param, to, secs = .12) {
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t); param.setValueAtTime(param.value, t); param.linearRampToValueAtTime(to, t + secs);
  }

  async build(name, s) {
    const rate = this.ctx.sampleRate, ch = await make[name](rate, s, this.ctx), m = measure(ch, rate), b = SECOND[name];
    if (b) { const n = measure(ch, rate * b); m.a = toDb((pow(m.a) + pow(n.a)) / 2); }   // the slower copy sits lower in pitch
    const g = amp(TARGET - m.a);
    const buf = this.ctx.createBuffer(2, ch[0].length, rate);
    ch.forEach((c, i) => { for (let k = 0; k < c.length; k++) c[k] *= g; buf.copyToChannel(c, i); });
    this.peak[name] = m.u - m.a + TARGET;
    return buf;
  }

  start(name, buf) {
    const second = SECOND[name];
    const L = this.layers[name] ||= { gain: this.ctx.createGain() };
    if (!L.set) { L.gain.gain.value = 0; L.gain.connect(this.mix); L.set = true; }
    const env = this.ctx.createGain(), t = this.ctx.currentTime, srcs = (second ? [1, second] : [1]).map((rate, i) => {
      const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
      s.connect(env); s.start(0, i ? buf.duration * .47 : Math.random() * buf.duration * .4); return s;
    });
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(second ? Math.SQRT1_2 : 1, t + .5);
    env.connect(L.gain);
    if (L.env) { const old = L; const { env: e, srcs: o } = old; this.ramp(e.gain, 0, .5); setTimeout(() => { o.forEach(x => { try { x.stop(); } catch {} }); e.disconnect(); }, 900); }
    L.env = env; L.srcs = srcs;
  }

  // Current output, dBFS(A) per ear. 0.3046 is the mean square of the
  // analyser's Blackman window, summed over half the spectrum and both ears.
  live() {
    let p = 0;
    for (const a of this.ears) { a.getFloatFrequencyData(this.bins); for (let k = 1; k < 4096; k++) p += 10 ** (this.bins[k] / 10) * this.weights[k]; }
    this.power = (this.power || 0) * .7 + p / .3046 * .3;
    return toDb(this.power + 1e-12);
  }
}
