// ---------- Hiding voices ----------
// How loud a mix must be to hide a voice: the Speech Intelligibility Index,
// ANSI S3.5-1997, third-octave method, for normal hearing. "Hidden" means an
// index of 0.2, where only the odd word gets through.
const VOICE = {
  f: [160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000],
  weight: [.0083, .0095, .015, .0289, .044, .0578, .0653, .0711, .0818, .0844, .0882, .0898, .0868, .0844, .0771, .0527, .0364, .0185],
  speech: [32.41, 34.48, 34.75, 33.98, 34.59, 34.27, 32.06, 28.3, 25.01, 23, 20.15, 17.32, 13.18, 11.55, 9.33, 5.31, 2.59, 1.13],   // normal voice, 1 m
  hearing: [.6, -1.7, -3.9, -6.1, -8.2, -9.7, -10.8, -11.9, -12.5, -13.5, -15.4, -17.7, -21.2, -24.2, -25.9, -23.6, -15.8, -7.1],
  far: 12,                     // dB lost on the way from a colleague's desk
  // Assumed dB blocked at 160, 250, 500, 1000, 2000, 4000 and 8000 Hz:
  // speakers, open headphones, closed headphones, noise-canceling headphones.
  blocked: [[0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 4, 9, 12, 12], [3, 5, 9, 16, 24, 28, 28], [18, 20, 20, 18, 26, 30, 30]],
};
// Spectrum of each sound at those frequencies when its level is 0 dB(A), measured from the sounds themselves.
const SPECTRUM = {
  fan: [-19, -19, -19, -21, -25, -28, -31, -33, -35, -36, -39, -41, -43, -46, -49, -52, -56, -59],
  stream: [-31, -30, -29, -29, -29, -30, -31, -32, -34, -35, -36, -38, -39, -41, -43, -46, -49, -53],
  rain: [-36, -35, -34, -34, -34, -34, -35, -35, -36, -37, -37, -38, -39, -40, -41, -42, -43, -45],
  wind: [-27, -26, -24, -24, -24, -25, -27, -30, -34, -37, -40, -43, -46, -49, -52, -56, -60, -66],
  beach: [-36, -34, -32, -32, -32, -32, -32, -33, -33, -35, -37, -38, -40, -41, -42, -43, -46, -49],
  fire: [-28, -33, -36, -38, -43, -43, -42, -47, -49, -47, -46, -44, -44, -44, -43, -42, -41, -38],
  birds: [-62, -60, -56, -52, -50, -50, -51, -52, -53, -53, -42, -39, -33, -35, -43, -56, -45, -48],
};
const HEARD = VOICE.blocked.map(b => VOICE.f.map((f, i) => {
  const at = [160, 250, 500, 1000, 2000, 4000, 8000]; let j = 0; while (j < 5 && f > at[j + 1]) j++;
  return VOICE.speech[i] - VOICE.far - (b[j] + (b[j + 1] - b[j]) * Math.log2(f / at[j]) / Math.log2(at[j + 1] / at[j]));
}));

function understood(speech, noise) {   // 0 = nothing gets through, 1 = every word
  const { f, weight, hearing } = VOICE, B = [], C = []; let sum = 0;
  for (let i = 0; i < 18; i++) {
    B[i] = Math.max(noise[i], speech[i] - 24); C[i] = -80 + .6 * (B[i] + 10 * Math.log10(f[i]) - 6.353);
    let z = pow(noise[i]);
    for (let k = 0; k < i; k++) z += pow(B[k] + 3.32 * C[k] * Math.log10(.89 * f[i] / f[k]));
    const masked = Math.max(i ? toDb(z) : B[0], hearing[i]);
    sum += weight[i] * clamp01(1 - (speech[i] - VOICE.speech[i] - 10) / 160) * clamp01((speech[i] - masked + 15) / 30);
  }
  return sum;
}
const clamp01 = x => Math.min(1, Math.max(0, x));

// Quietest dB(A) at which this mix hides a voice, averaged over the four ways of listening.
function hidingLevel(layers, slope) {
  const mix = new Array(18).fill(0); let total = 0;
  for (const k in layers) {
    const g = sliderGain(layers[k]) ** 2; if (!g) continue; total += g;
    let s = SPECTRUM[k]?.map(pow);
    if (!s) { const m = noiseShape(slope); let a = 0; for (let f = 10; f < 22000; f *= 1.01) a += (m(f) * aWeight(f)) ** 2 * f * .00995; s = VOICE.f.map(f => m(f) ** 2 / a); }
    s.forEach((p, i) => { mix[i] += g * p; });
  }
  const shape = mix.map(p => toDb(p / total));
  return HEARD.reduce((sum, speech) => {
    let lo = -20, hi = 110;
    for (let n = 0; n < 24; n++) { const m = (lo + hi) / 2; if (understood(speech, shape.map(x => x + m)) > .2) lo = m; else hi = m; }
    return sum + hi / 4;
  }, 0);
}
