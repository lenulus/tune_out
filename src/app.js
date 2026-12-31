// ---------- App ----------
{
const $ = id => document.getElementById(id), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// Groups follow a Speech Intelligibility Index calculation (ANSI S3.5): how much
// more volume each sound needs than the best noise to hide a normal voice.
// Noise, fan and stream 0 to 2 dB, rain and wind 2 to 5, beach 7 to 8, fire 10 to 13, birds 20.
const LAYERS = [
  ["noise", "Noise", 0], ["fan", "Fan", 0], ["stream", "Stream", 0],
  ["rain", "Rain", 1], ["wind", "Wind", 1],
  ["beach", "Beach", 2], ["fire", "Fire", 2], ["birds", "Birds", 2],
];
const GROUPS = ["Best at hiding voices", "Good at hiding voices", "Mostly for atmosphere"];
const PRESETS = [
  { name: "Block voices", slope: 5, layers: { noise: 90, fan: 72, rain: 60 }, why: "Hides voices at a low volume." },
  { name: "Steady focus", slope: 3, layers: { noise: 90, rain: 50 }, why: "Softer noise with light rain, for when voices aren't the problem." },
  { name: "Break", slope: 5, layers: { beach: 88, birds: 62, wind: 55 }, why: "Nature sounds for a pause. Won't hide voices well." },
];
const DEEPEST = 10;            // steepest noise, in dB per octave
const COLORS = [
  { n: "White", at: 0, feel: "Bright hiss, like TV static", rank: "Poor at hiding voices.", voice: "Worst. Needs 7 to 10 dB more volume than the best color.", focus: "Studied the most. A small gain for people with ADHD, a small drop for people without.", ease: "Likely the harshest. In a lab test, listeners tolerated high-pitched noise least." },
  { n: "Pink", at: 3, feel: "Softer and even, like steady rain", rank: "Good at hiding voices.", voice: "Good. Needs 1 to 3 dB more.", focus: "The only color that clearly beat quiet on sustained attention in a 22-person test, with the others close behind.", ease: "In between." },
  { n: "Brown", at: 6, feel: "Deep rumble, like a distant waterfall", rank: "Best at hiding voices.", voice: "Best, within 1 dB, along with anything from here halfway to pink.", focus: "Beat quiet on memory and speed in that test, but not clearly on sustained attention.", ease: "Likely easier than pink. In a lab test, listeners preferred deeper noise." },
  { n: "Deep", at: 10, feel: "Very low rumble with almost no hiss", rank: "Fair at hiding voices.", voice: "Fair. Needs 4 to 8 dB more.", focus: "Not tested in any study we found.", ease: "Likely the easiest. Shaped like the noise people liked best of 11 in that lab test.", note: "Best on headphones, since laptop speakers can barely play it." },
];
const GUESS = 88;              // dB SPL at digital full scale: typical headphones, system volume around half
const MIN = 25, MAX = 90, KEY = "tuneout.v1";

// ----- Saved state. Anything missing or out of range falls back to a default. -----
const full = o => Object.fromEntries(LAYERS.map(([k]) => [k, o[k] || 0]));
const fresh = () => ({ layers: full(PRESETS[0].layers), slope: 5, vol: null, last: {}, pulse: 40, pulseOn: false, binOn: false, binVol: 60, beat: 40, carrier: 340, warm: 10, timer: 0, timerLeft: null, playing: false, preset: "Block voices", saved: [], cal: null, log: [] });
let canSave = true;
function load() {
  const s = fresh(); let r = null;
  try { r = JSON.parse(localStorage.getItem(KEY)); } catch { canSave = false; }
  if (!r || typeof r !== "object") return s;
  const num = (v, a, b, d) => typeof v === "number" && isFinite(v) ? clamp(v, a, b) : d;
  const mixOf = o => Object.fromEntries(LAYERS.map(([k]) => [k, num(o?.[k], 0, 100, 0)]));
  if (r.layers) s.layers = mixOf(r.layers);
  if (r.last) s.last = mixOf(r.last);
  s.slope = num(r.slope, 0, DEEPEST, s.slope); s.vol = num(r.vol, -90, 40, null);
  s.pulse = num(r.pulse, 0, 90, s.pulse); s.binVol = num(r.binVol, 0, 100, s.binVol); s.carrier = num(r.carrier, 150, 500, s.carrier);
  s.pulseOn = r.pulseOn === true; s.binOn = r.binOn === true; s.playing = r.playing === true;
  if ([6, 10, 16, 40].includes(r.beat)) s.beat = r.beat;
  if ([0, 5, 10, 20].includes(r.warm)) s.warm = r.warm;
  if ([0, 15, 25, 50, 90, 180].includes(r.timer)) s.timer = r.timer;
  s.timerLeft = s.timer ? num(r.timerLeft, 0, s.timer * 60, null) : null;
  s.preset = typeof r.preset === "string" ? r.preset.slice(0, 40) : "";
  if (Array.isArray(r.saved)) s.saved = r.saved.filter(m => m && typeof m.name === "string").slice(0, 24).map(m => ({ name: m.name.slice(0, 28), slope: num(m.slope, 0, DEEPEST, 5), layers: mixOf(m.layers) }));
  if (r.cal && typeof r.cal.k === "number") s.cal = { k: num(r.cal.k, 40, 150, GUESS), how: r.cal.how === "meter" ? "meter" : "ear" };
  if (Array.isArray(r.log)) s.log = r.log.filter(e => e && isFinite(e.at) && isFinite(e.secs)).slice(0, 60).map(e => ({ at: +e.at, end: +e.end || +e.at, secs: +e.secs, dose: num(e.dose, 0, 1e12, 0), name: String(e.name || "").slice(0, 40), slope: num(e.slope, 0, DEEPEST, 5), layers: mixOf(e.layers) }));
  return s;
}
const S = load();
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); canSave = true; } catch { canSave = false; } }

// ----- Loudness. Every layer has the same A-weighted level at 100. -----
let engine = null, busy = 0;
const K = () => S.cal?.k ?? GUESS, spread = () => !S.cal ? 12 : S.cal.how === "meter" ? 4 : 8;
const typicalPeak = { fan: -34 + 7, rain: -34 + 1, wind: -34 + 5, stream: -34 + 1, beach: -34 + 3, fire: -34 + 3, birds: -34 };
function mixLevel() {
  let a = 0, u = 0;
  for (const [k] of LAYERS) { const g = sliderGain(S.layers[k]) ** 2; a += g; u += g * pow(k === "noise" ? Math.max(noisePeak(S.slope), engine && sounding() ? engine.peak.noise ?? -99 : -99) : engine?.peak[k] ?? typicalPeak[k]); }
  if (S.binOn && !binDone) { const g = sliderGain(S.binVol) ** 2; a += g; u += g * pow(TARGET) / aWeight(S.carrier) ** 2; }
  return a ? { a: TARGET + toDb(a), u: toDb(u) } : { a: -Infinity, u: -Infinity };
}
let binDone = false;
const top = m => Math.min(CEILING - m.u, MAX - K() - m.a);          // loudest setting for this mix
function volNow() { const m = mixLevel(); return m.a === -Infinity ? S.vol : Math.min(S.vol, top(m)); }
function spl() { const m = mixLevel(); return m.a === -Infinity ? null : m.a + volNow() + K(); }
if (S.vol === null) S.vol = 45 - GUESS - mixLevel().a;

// ----- Audio -----
const wantTone = () => S.binOn && !binDone;
const layersBuilding = {}, slopeOf = {};
let playToken = 0, timerEnd = null, binEnd = null, silent = null, needClick = false, wasLive = -99;

function apply(secs = .12) {
  if (!engine) return;
  const e = engine;
  for (const [k] of LAYERS) { const L = e.layers[k]; if (L) e.ramp(L.gain.gain, sliderGain(S.layers[k]), secs); }
  e.ramp(e.vol.gain, amp(volNow()), secs);
  const d = S.pulseOn ? S.pulse / 100 : 0, even = 1 / Math.sqrt((1 - d / 2) ** 2 + d * d / 8);   // same power with or without the pulse
  e.ramp(e.pulse.gain, (1 - d / 2) * even, secs); e.ramp(e.depth.gain, d / 2 * even, secs);
  e.tones[0].frequency.setTargetAtTime(S.carrier - S.beat / 2, e.ctx.currentTime, .05);
  e.tones[1].frequency.setTargetAtTime(S.carrier + S.beat / 2, e.ctx.currentTime, .05);
  e.ramp(e.binGain.gain, wantTone() ? sliderGain(S.binVol) * amp(TARGET) * Math.SQRT2 / aWeight(S.carrier) : 0, secs);
}

// Builds whatever the mix needs, one layer at a time so the page stays responsive.
async function fill() {
  for (const [k] of LAYERS) {
    if (!engine || !S.layers[k] || layersBuilding[k]) continue;
    if (engine.layers[k]?.srcs && (k !== "noise" || slopeOf.noise === S.slope)) continue;
    layersBuilding[k] = true; busy++; paintState();
    await new Promise(r => setTimeout(r));
    const slope = S.slope;
    try { const buf = await engine.build(k, S); engine.start(k, buf); slopeOf[k] = slope; }
    catch (err) { S.layers[k] = 0; fault = `${LAYERS.find(l => l[0] === k)[1]} couldn't be loaded, so it was switched off.`; console.error(err); }
    layersBuilding[k] = false; busy--;
    paint(); apply(.3);
    if (k === "noise" && slope !== S.slope) return fill();
  }
  paintState();
}
let fault = "";

function begin(ctx) {
  engine = new Engine(ctx);
  ctx.onstatechange = () => { if (S.playing && ctx.state === "interrupted") paintState(); };
}
async function play({ ctx, fade = 1.2 } = {}) {
  const token = ++playToken; needClick = false; fault = "";
  S.playing = true;
  try {
    if (!engine) { try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {} begin(ctx || new AudioContext({ latencyHint: "playback" })); }
    const ready = engine.ctx.resume();
    if (!silent) { silent = new Audio(quietWav()); silent.loop = true; }
    silent.play().catch(() => {});
    save(); paint(); openSession();
    await ready;
    if (token !== playToken) return;
    armTimer(); armTone(); apply(.05);
    engine.ramp(engine.fade.gain, 1, fade);
    talk?.postMessage("playing");
    fill();
  } catch (err) { console.error(err); S.playing = false; fault = "Sound couldn't start in this browser."; save(); paint(); }
}
function pause({ keep = false } = {}) {
  const token = ++playToken; needClick = false;
  if (timerEnd !== null) S.timerLeft = Math.max(0, timerEnd - engine.ctx.currentTime);
  if (!keep) S.playing = false;
  held = keep;
  save(); silent?.pause();
  if (engine) { engine.ramp(engine.fade.gain, 0, .25); setTimeout(() => { if (token === playToken && !$("cal").open) engine.ctx.suspend(); }, 400); }
  paint();
}
let held = false;              // silenced here because another tab took over
const sounding = () => S.playing && !needClick && !held;
const toggle = () => sounding() ? pause() : (held = false, play());

// Media keys and headset buttons need an audio element to attach to.
function quietWav() {
  const n = 80000, v = new DataView(new ArrayBuffer(44 + n)), str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([v], { type: "audio/wav" }));
}
try {
  navigator.mediaSession.setActionHandler("play", () => { if (!sounding()) { held = false; play(); } });
  navigator.mediaSession.setActionHandler("pause", () => { if (sounding()) pause(); });
} catch {}

// Timers run on the audio clock, so they stop while paused and stay exact in background tabs.
function armTimer() {
  const g = engine.timer.gain, t = engine.ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(1, t); timerEnd = null;
  if (!S.timer) { S.timerLeft = null; return; }
  if (!S.timerLeft) S.timerLeft = S.timer * 60;
  timerEnd = t + S.timerLeft;
  const from = Math.max(t, timerEnd - 20); g.setValueAtTime(1, from); g.linearRampToValueAtTime(0, timerEnd);
}
function armTone() {
  const g = engine.binEnv.gain, t = engine.ctx.currentTime;
  if (!wantTone() || !S.warm) { g.cancelScheduledValues(t); g.setValueAtTime(1, t); binEnd = null; return; }
  if (binEnd !== null) return;
  g.cancelScheduledValues(t); g.setValueAtTime(1, t); binEnd = t + S.warm * 60;
  g.setValueAtTime(1, binEnd - 15); g.linearRampToValueAtTime(0, binEnd);
}

// ----- Sessions -----
let clock = null, sinceSave = 0;
function openSession() {
  const now = Date.now(), e = S.log[0];
  if (!e || now - e.end > 15 * 60e3 || new Date(e.at).toDateString() !== new Date(now).toDateString())
    S.log.unshift({ at: now, end: now, secs: 0, dose: 0, name: "", slope: S.slope, layers: { ...S.layers } });
  S.log.length = Math.min(S.log.length, 60); clock = engine?.ctx.currentTime ?? 0;
}
function tick() {
  if (!engine || !sounding()) return;
  const t = engine.ctx.currentTime, dt = clock === null ? 0 : t - clock; clock = t;
  const e = S.log[0], l = spl();
  if (e && dt > 0) { e.secs += dt; e.end = Date.now(); if (l !== null && S.cal) e.dose += dt * pow(l - 80); e.name = S.preset || "Custom mix"; e.slope = S.slope; e.layers = { ...S.layers }; }
  if (binEnd !== null && t >= binEnd) { binEnd = null; binDone = true; apply(.05); paint(); }
  if (timerEnd !== null) {
    S.timerLeft = Math.max(0, timerEnd - t);
    if (t >= timerEnd) { timerEnd = null; S.timerLeft = null; pause(); fault = "Timer finished."; paintState(); return; }
  }
  if ((sinceSave += dt) > 5) { sinceSave = 0; save(); paintLog(); }
  paintState();
}
setInterval(tick, 500);
addEventListener("pagehide", save);

// Only one tab plays at a time.
let talk = null, other = false;
try {
  talk = new BroadcastChannel(KEY);
  talk.onmessage = ({ data }) => {
    if (data === "playing" && sounding()) pause({ keep: true });
    if (data === "anyone?" && sounding()) talk.postMessage("me");
    if (data === "me") other = true;
  };
} catch {}

// ----- Volume panel -----
const pos = db => clamp((db - MIN) / (MAX - MIN), 0, 1) * 100;
const SHAPES = {
  up: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" fill="#8fd6c4"/></svg>',
  same: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="none" stroke="#b3cdc9" stroke-width="2"/></svg>',
  down: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 0l7 7-7 7-7-7z" fill="#ffa184"/></svg>',
};
const LIMIT = '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="4" width="6" height="14" rx="2" fill="#ffa184"/></svg>';
const WORD = { up: "better", same: "no clear difference", down: "worse" };
// Average scores as printed in the study: quiet office, 45 dB, 65 dB. The page
// shows the change from the quiet office; "up" and "down" mark clear differences.
const TESTS = [
  { n: "Sustained attention", what: "Score at pressing a key only for a red star, 320 shapes", v: [93.12, 95.23, 93.29], is: ["up", "same"], unit: "%", by: " pts" },
  { n: "Working memory", what: "Score at spotting a letter that matches the one two back", v: [64.26, 64.71, 66.38], is: ["same", "up"], unit: "%", by: " pts" },
  { n: "Creative word puzzles", what: "Share solved, finding the word that links three others", v: [50.77, 65.13, 54.28], is: ["up", "same"], unit: "%", by: " pts" },
  { n: "Typing mistakes", what: "Errors copying a 300-word passage, lower is better", v: [7.33, 7.38, 10.77], is: ["same", "down"], unit: "", by: "" },
  { n: "Stress", what: "Change in skin conductance from rest, in microsiemens, lower is calmer", v: [0.13, -0.20, 0.22], is: ["same", "same"], unit: "", by: " µS", d: 2, sign: true },
];
const signed = (x, d) => (x < 0 ? "\u2212" : "+") + (Math.round(Math.abs(x) * 10 ** d + 1e-6) / 10 ** d).toFixed(d);
const dot = (db, shape, text, spoken) => `<span class="pt" data-db="${db}" style="left:${pos(db)}%">${shape}<span aria-hidden="true">${text}</span><span class="vh">${spoken}</span></span>`;
$("ticks").innerHTML = [30, 45, 65, 80].map(v => `<span style="left:${pos(v)}%">${v}${v === 80 ? " dB" : ""}</span>`).join("");
$("rows").innerHTML = `<div class="guide">${[45, 65, 80].map(v => `<i style="left:${pos(v)}%"></i>`).join("")}<i class="me" id="now"></i></div>` +
  TESTS.map(t => `<div class="row" title="${t.what}"><b>${t.n}</b>${[45, 65].map((db, i) => { const c = signed(t.v[i + 1] - t.v[0], t.d || 1) + t.by; return dot(db, SHAPES[t.is[i]], c, `at ${db} decibels: ${c} from a quiet office, ${WORD[t.is[i]]}.`); }).join("")}</div>`).join("") +
  `<div class="row apart"><b>Hearing limit, weekly</b>${dot(80, LIMIT, "40 h", "at 80 decibels: 40 hours a week.")}</div>`;
$("key").innerHTML = Object.entries(SHAPES).map(([k, s]) => `<span>${s}${WORD[k][0].toUpperCase() + WORD[k].slice(1)}</span>`).join("");
$("scores").innerHTML = TESTS.map(t => `<tr><th scope="row">${t.n}<small>${t.what}</small></th>${t.v.map(v => `<td>${t.sign ? signed(v, 2) : v.toFixed(2)}${t.unit}</td>`).join("")}</tr>`).join("");

function verdict(l) {
  if (l < 38) return "Quieter than anything the study tested. That's fine if the voices are already gone.";
  if (l < 51) return "Near 45 dB. Attention and creative puzzles beat a quiet office here, and stress was lower than at 65 dB. Raise it only until voices blur, then stop.";
  if (l < 60) return "Between the two tested levels, so this one is a guess. Come down if the voices stay blurred.";
  if (l < 70) return "Near 65 dB. Working memory was slightly better than in a quiet office, but typing mistakes went up and stress was higher than at 45 dB.";
  if (l < 80) return "Louder than the study tested. In other experiments, noise from 70 dB up raised heart rate and stress. Turn it down when you can.";
  const h = 40 / 2 ** ((l - 80) / 3);
  return `Loud enough to wear on your hearing. Keep it under about ${h < 10 ? h.toFixed(h < 2 ? 1 : 0) : Math.round(h)} hours a week, or turn it down.`;
}

function paintVolume() {
  const m = mixLevel(), l = spl(), off = l === null, r = off ? 0 : Math.round(l), w = spread(), v = $("vol");
  v.disabled = off;
  if (!off) v.value = r;
  $("level").textContent = off ? "Silent" : S.cal ? `About ${r} dB` : `${r - w} to ${r + w} dB`;
  $("sure").textContent = off ? "" : S.cal ? (S.cal.how === "meter" ? "matched by meter" : "matched by ear") + ", for one computer volume" : "a guess, for typical headphones at half volume";
  const capped = !off && S.vol > top(m) + .01 && r < MAX;
  const text = off ? "Every sound is at zero. Pick a preset or raise a slider." : (S.cal ? "" : "If the middle of that guess is right: ") + (S.cal ? verdict(l) : verdict(l)[0].toLowerCase() + verdict(l).slice(1)) + (capped ? " This is as loud as the page goes. For more, use your computer's volume and set up the scale again." : "");
  if ($("say").textContent !== text) $("say").textContent = text;
  v.setAttribute("aria-valuetext", off ? "Silent" : `${S.cal ? "About" : "Roughly"} ${r} decibels`);
  $("now").hidden = $("band").hidden = off;
  $("now").style.left = pos(r) + "%"; $("band").style.left = pos(r - w) + "%"; $("band").style.width = pos(r + w) - pos(r - w) + "%";
  document.querySelectorAll(".pt").forEach(p => p.classList.toggle("near", !off && Math.abs(p.dataset.db - l) <= 6));
  $("calOpen").textContent = S.cal ? "Redo scale setup" : "Set up the scale";
}
setInterval(() => {
  const el = $("live");
  if (!engine || !sounding() || document.hidden) { if (wasLive !== -99) { el.style.width = 0; wasLive = -99; } return; }
  wasLive = engine.live() + K(); el.style.width = pos(wasLive) + "%";
}, 120);

// ----- Mix panel -----
// The color only counts when the mix has noise in it.
const same = p => (!p.layers.noise || Math.abs(p.slope - S.slope) < .01) && LAYERS.every(([k]) => (p.layers[k] || 0) === S.layers[k]);
$("layers").innerHTML = GROUPS.map((g, i) => `<div class="group"><p class="small">${g}</p>${LAYERS.filter(l => l[2] === i).map(([k, n]) =>
  `<div class="lay"><button type="button" id="on-${k}" data-on="${k}">${n}</button><input type="range" id="l-${k}" data-l="${k}" min="0" max="100" aria-label="${n} level"><output id="o-${k}" for="l-${k}"></output></div>` +
  (k === "noise" ? `<div class="color" id="color"><div class="lay"><label for="slope">Color</label><input type="range" class="tint" id="slope" min="0" max="${DEEPEST}" step="0.5"><span><button type="button" class="info" id="colorsOpen" aria-label="Compare the colors">?</button></span></div><div class="marks">${COLORS.map((c, i) => `<button type="button" data-c="${i}" aria-describedby="cd${i}" style="left:calc(10px + ${c.at / DEEPEST} * (100% - 20px))">${c.n}</button><span class="vh" id="cd${i}">${c.feel}. ${c.rank}</span>`).join("")}</div>
    <div class="tip" id="tip" aria-hidden="true" hidden></div></div>
    <div class="match" id="match" hidden><p id="matchSay" role="status"></p><button type="button" class="btn" id="matchGo"></button></div><span class="vh" id="matchDone" role="status"></span>` : "")).join("")}</div>`).join("");

$("cols").innerHTML = COLORS.map(c => `<dl><div class="cn">${c.n}</div><div><dt>Sounds like</dt><dd>${c.feel}</dd></div><div><dt>Hiding voices</dt><dd>${c.voice}</dd></div><div><dt>Focus research</dt><dd>${c.focus}</dd></div><div><dt>Comfort</dt><dd>${c.ease}</dd></div></dl>`).join("");
const colorName = s => s < 1 ? "White" : s < 2 ? "Between white and pink" : s < 4 ? "Pink" : s < 5.5 ? "Between pink and brown" : s < 6.6 ? "Brown" : s < 9.4 ? "Between brown and deep" : "Deep";
const COLOR_SAY = {
  "Between white and pink": "Weaker than pink at hiding voices.",
  "Between pink and brown": "Among the best at hiding voices, with or without headphones.",
  "Between brown and deep": "More rumble, less hiss. Halfway is close to the noise used in several office experiments. Good at hiding voices near Brown, fair near Deep.",
};
function paintColor() {
  const on = S.layers.noise > 0, n = colorName(S.slope), c = COLORS.find(c => c.n === n);
  $("slope").disabled = !on; $("slope").setAttribute("aria-valuetext", n);
  document.querySelectorAll("[data-c]").forEach(b => { b.disabled = !on; b.setAttribute("aria-pressed", on && COLORS[b.dataset.c].n === n); });
  if (tipFor === "slope") showTip("slope");
}
// Describes a color while the pointer or keyboard is on it, or while it is being dragged.
let tipFor = null, tipWait = 0;
function showTip(what) {
  const on = S.layers.noise > 0, c = what === "slope" ? COLORS.find(c => c.n === colorName(S.slope)) : COLORS[what], at = what === "help" ? DEEPEST : what === "slope" ? S.slope : c.at;
  tipFor = what;
  $("tip").innerHTML = what === "help" ? "Compare the colors" : !on ? "Turn on Noise to choose its color." : c ? `<b>${c.n}.</b> ${c.feel}. ${c.rank}${c.note ? ` ${c.note}` : ""}` : `<b>${colorName(S.slope)}.</b> ${COLOR_SAY[colorName(S.slope)]}`;
  $("tip").style.setProperty("--x", at / DEEPEST); $("tip").hidden = false;
}
function hideTip() { clearTimeout(tipWait); tipFor = null; $("tip").hidden = true; }
const tipTarget = t => t.closest("[data-c]")?.dataset.c ?? (t.closest("#colorsOpen") ? "help" : "slope");
$("color").addEventListener("pointerover", e => { if (e.pointerType !== "mouse") return; clearTimeout(tipWait); const w = tipTarget(e.target); if (tipFor !== null) showTip(w); else tipWait = setTimeout(showTip, 250, w); });
$("color").addEventListener("pointerleave", hideTip);
$("color").addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) showTip(tipTarget(e.target)); });
$("color").addEventListener("focusout", hideTip);
$("color").addEventListener("input", () => { clearTimeout(tipWait); showTip("slope"); });
$("color").addEventListener("change", () => { if (!$("color").matches(":hover")) tipWait = setTimeout(hideTip, 1500); });

// After a color change: what volume would hide voices as well as before?
// `anchor` is the last mix and level the person chose; other changes clear it.
let anchor = null, fading = 0;
const LOUDEST_ADVICE = 70;     // never suggest going above this
function matchPlan() {
  if (!anchor || !S.layers.noise) return null;
  const now = spl(), want = anchor.margin + hidingLevel(S.layers, S.slope), limit = Math.max(now, Math.min(LOUDEST_ADVICE, now - volNow() + top(mixLevel())));
  return { now, want, need: Math.round(want - now), give: Math.round(Math.min(want, limit) - now) };
}
function paintMatch() {
  if (fading) return;
  const p = matchPlan(), n = colorName(S.slope).startsWith("Between") ? "This color" : colorName(S.slope), dB = x => `${Math.abs(x)} dB`;
  let say = "", go = "";
  if (!p || Math.abs(p.want - p.now) < 1.5) ;
  else if (p.need < 0) { say = `${n} hides voices as well with ${dB(p.need)} less.`; go = `Turn down ${dB(p.need)}`; }
  else {
    const short = p.give < p.need;
    say = `${n} needs ${dB(p.need)} more to hide voices as well.`
      + (!short ? "" : p.want > LOUDEST_ADVICE ? ` That would go past ${LOUDEST_ADVICE} dB, so a color nearer Brown is a better choice.` : ` The page can add ${p.give > 0 ? `only ${dB(p.give)}` : "no more"}. For the rest, use your computer's volume and set up the scale again.`)
      + (!short && p.want > 65 && p.now <= 65 ? " That's above 65 dB, where typing mistakes went up." : "");
    if (p.give > 0) go = `Turn up ${dB(p.give)}`;
  }
  $("match").hidden = !say; $("matchGo").hidden = !go;
  put($("matchSay"), say); if (go) put($("matchGo"), go);
}
const forgetMatch = () => { anchor = null; };
function paintPresets() {
  $("presets").innerHTML = [...PRESETS, ...S.saved].map((p, i) => `<span class="chip${same(p) ? " at" : ""}"><button type="button" data-p="${i}" aria-pressed="${same(p)}">${esc(p.name)}</button>${i >= PRESETS.length ? `<button type="button" class="x" data-x="${i - PRESETS.length}" aria-label="Delete ${esc(p.name)}">✕</button>` : ""}</span>`).join("");
}
function paint() {
  const hit = [...PRESETS, ...S.saved].find(same); S.preset = hit ? hit.name : "";
  for (const [k] of LAYERS) { const v = S.layers[k], i = $("l-" + k); i.value = v; i.style.setProperty("--p", v + "%"); $("o-" + k).textContent = v || "off"; $("on-" + k).setAttribute("aria-pressed", v > 0); }
  $("slope").value = S.slope;
  paintColor(); paintMatch(); put($("why"), PRESETS.find(p => p.name === S.preset)?.why || (S.preset ? "One of your saved mixes." : "Your own mix. Name it below to keep it."));
  $("pulse").value = S.pulse; $("pulse").style.setProperty("--p", S.pulse / .9 + "%"); $("pulseO").textContent = S.pulseOn ? S.pulse + "%" : "off"; $("pulseOn").setAttribute("aria-pressed", S.pulseOn);
  $("binVol").value = S.binVol; $("binVol").style.setProperty("--p", S.binVol + "%"); $("binVolO").textContent = S.binOn ? S.binVol : "off"; $("binOn").setAttribute("aria-pressed", S.binOn);
  $("beat").value = S.beat; $("carrier").value = S.carrier; $("carrier").style.setProperty("--p", (S.carrier - 150) / 3.5 + "%"); $("carrierO").textContent = S.carrier + " Hz"; $("warm").value = S.warm; $("timer").value = S.timer;
  paintPresets(); paintVolume(); paintState(); paintLog();
  scene.set({ ...Object.fromEntries(LAYERS.map(([k]) => [k, S.layers[k] / 100])), tint: S.slope / DEEPEST, binaural: wantTone() ? .3 + S.binVol / 143 : 0, pulse: S.pulseOn ? S.pulse / 90 : 0 });
}
const mmss = s => s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
function put(el, text) { if (el.textContent !== text) el.textContent = text; }
function paintState() {
  const on = sounding(), name = S.preset || "Custom mix", left = on && S.timerLeft !== null ? `${mmss(S.timerLeft)} left` : "";
  document.body.classList.toggle("on", on); scene.run(on);
  $("play").setAttribute("aria-label", on ? "Pause" : needClick ? "Resume" : "Play");
  document.querySelector(".status").setAttribute("aria-live", left ? "off" : "polite");
  put($("state"), on ? (busy ? "Getting sounds ready" : "Playing") : needClick ? "Press play to resume" : held ? "Playing in another tab" : "Paused");
  put($("sub"), fault || [name, left].filter(Boolean).join(", ") + (needClick ? ". Your browser waits for a click before sound." : ""));
  put($("binSay"), !S.binOn ? "" : binDone ? "Warm-up finished. Turn tones off and on to run it again." : on && binEnd !== null ? `Tones fade out in ${mmss(Math.max(0, binEnd - engine.ctx.currentTime))}.` : S.warm ? "The warm-up starts when you press play." : "");
  try { navigator.mediaSession.metadata ||= new MediaMetadata({ title: "Tune out" }); navigator.mediaSession.playbackState = on ? "playing" : "paused"; } catch {}
}
const span = s => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
function paintLog() {
  const real = S.log.filter(e => e.secs >= 60), wk = S.log.filter(e => Date.now() - e.end < 7 * 864e5), secs = wk.reduce((a, e) => a + e.secs, 0), used = wk.reduce((a, e) => a + e.dose, 0) / 144000 * 100;
  put($("week"), !canSave ? "This browser is blocking storage, so nothing will be remembered after you close the page." : !real.length ? "Sessions longer than a minute will be listed here, so you can pick up an earlier mix." :
    `${span(secs)} in the past 7 days.` + (S.cal ? ` That used ${used < 1 ? "less than 1" : Math.round(used)}% of the WHO weekly sound limit.` : ""));
  const html = real.slice(0, 5).map(e => `<li><span><b>${esc(e.name || "Custom mix")}</b><br><small>${new Date(e.at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</small></span><span>${span(e.secs)}</span><button type="button" class="btn" data-log="${S.log.indexOf(e)}" aria-label="Use the mix from ${esc(e.name)}">Use mix</button></li>`).join("");
  if ($("log").dataset.h !== html) { $("log").dataset.h = html; $("log").innerHTML = html; }
}

// ----- Input -----
function changed(secs) { fault = ""; paint(); apply(secs); save(); if (sounding()) fill(); }
function useMix(p) {           // keeps the loudness you had
  forgetMatch(); const l = spl(); S.layers = full(p.layers); if (p.layers.noise) S.slope = p.slope;
  const a = mixLevel().a; if (a !== -Infinity) S.vol = (l ?? 45) - K() - a;
  changed(.5);
}
function setLevel(db) { const m = mixLevel(); if (m.a === -Infinity) return; forgetMatch(); S.vol = Math.min(clamp(db, MIN, MAX) - K() - m.a, top(m) + .5); paintVolume(); paintMatch(); apply(); save(); }

$("play").onclick = toggle;
$("vol").oninput = e => setLevel(+e.target.value);
$("layers").addEventListener("input", e => {
  const k = e.target.dataset.l;
  if (k) { forgetMatch(); S.layers[k] = +e.target.value; if (S.layers[k]) S.last[k] = S.layers[k]; changed(); }
  else if (e.target.id === "slope") setColor(+e.target.value);
});
let slopeWait = 0;
function setColor(v) {
  if (v === S.slope) return;
  if (fading) endFade(); put($("matchDone"), ""); anchor ||= { margin: spl() - hidingLevel(S.layers, S.slope) };
  S.slope = v; paint(); save(); clearTimeout(slopeWait); slopeWait = setTimeout(() => sounding() && fill(), 160);
}
$("matchGo").onclick = e => {
  const p = matchPlan(); if (!p || fading) return;
  // Hold the space briefly, so a double click can't land on the slider that moves up.
  $("match").classList.add("done"); fading = setTimeout(endFade, 600);
  setLevel(p.now + p.give); put($("matchDone"), `Volume turned ${p.give > 0 ? "up" : "down"} ${Math.abs(p.give)} dB.`);
  if (!e.detail) $("slope").focus();   // pressed from the keyboard: the button is gone, so keep a place on the page
};
function endFade() { clearTimeout(fading); fading = 0; $("match").classList.remove("done"); paintMatch(); }
$("colorsOpen").onclick = () => { hideTip(); $("colors").showModal(); };
$("colorsClose").onclick = () => $("colors").close();
$("colors").addEventListener("click", e => { if (e.target === $("colors")) $("colors").close(); });
$("layers").addEventListener("click", e => { const c = e.target.closest("[data-c]"); if (c) setColor(COLORS[c.dataset.c].at); });
$("layers").addEventListener("click", e => { const k = e.target.closest("[data-on]")?.dataset.on; if (!k) return; forgetMatch(); if (S.layers[k]) { S.last[k] = S.layers[k]; S.layers[k] = 0; } else S.layers[k] = S.last[k] || 60; changed(.4); });
$("presets").addEventListener("click", e => {
  const p = e.target.closest("[data-p]"), x = e.target.closest("[data-x]");
  if (p) { const i = +p.dataset.p; useMix([...PRESETS, ...S.saved][i]); document.querySelector(`[data-p="${i}"]`)?.focus(); }
  if (x) { S.saved.splice(+x.dataset.x, 1); paint(); save(); $("saveName").focus(); }
});
$("saveForm").onsubmit = e => {
  e.preventDefault(); const n = $("saveName").value.trim().slice(0, 28);
  if (!n) { put($("edited"), "Type a name first."); $("saveName").focus(); return; }
  if (PRESETS.some(p => p.name.toLowerCase() === n.toLowerCase())) { put($("edited"), "That name is taken by a built-in preset."); return; }
  S.saved = S.saved.filter(m => m.name !== n); S.saved.push({ name: n, slope: S.slope, layers: { ...S.layers } }); S.saved = S.saved.slice(-24);
  $("saveName").value = ""; put($("edited"), `Saved "${n}".`); paint(); save();
};
$("log").addEventListener("click", e => { const b = e.target.closest("[data-log]"); if (b) useMix(S.log[+b.dataset.log]); });
$("timer").onchange = e => { S.timer = +e.target.value; S.timerLeft = null; if (sounding() && engine) armTimer(); fault = ""; paintState(); save(); };
$("pulseOn").onclick = () => { S.pulseOn = !S.pulseOn; changed(.3); };
$("pulse").oninput = e => { S.pulse = +e.target.value; S.pulseOn = S.pulse > 0; changed(); };
const toneReset = () => { binDone = false; binEnd = null; if (engine && sounding()) armTone(); };
$("binOn").onclick = () => { S.binOn = !S.binOn; toneReset(); changed(.6); };
$("binVol").oninput = e => { S.binVol = +e.target.value; if (!S.binOn && S.binVol) { S.binOn = true; toneReset(); } changed(); };
$("beat").onchange = e => { S.beat = +e.target.value; changed(); };
$("carrier").oninput = e => { S.carrier = +e.target.value; changed(); };
$("warm").onchange = e => { S.warm = +e.target.value; toneReset(); changed(); };
$("forget").onclick = e => {
  if (e.target.dataset.sure !== "1") { e.target.dataset.sure = "1"; e.target.textContent = "Press again to clear mixes, sessions and setup"; setTimeout(() => { e.target.dataset.sure = ""; e.target.textContent = "Clear saved data"; }, 5000); return; }
  if (sounding()) pause();
  forgetMatch(); Object.assign(S, fresh()); S.vol = 45 - GUESS - mixLevel().a; binDone = false; try { localStorage.removeItem(KEY); } catch {}
  e.target.dataset.sure = ""; e.target.textContent = "Clear saved data"; paint(); apply();
};

addEventListener("keydown", e => {
  if (e.key === "Escape") hideTip();
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
  const el = e.target, typing = el.matches("input[type=text],input[type=number],select"), slider = el.matches("input[type=range]");
  if (e.code === "Space" && !typing && !el.matches("button,a,summary")) { e.preventDefault(); if (!e.repeat) toggle(); }
  else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !typing && !slider) { e.preventDefault(); setLevel(Math.round(spl() ?? 45) + (e.key === "ArrowUp" ? 1 : -1)); }
  else if ("123".includes(e.key) && !typing) useMix(PRESETS[e.key - 1]);
});

// Controls step back after 25 quiet seconds of listening.
let idle = 0;
const wake = () => { document.body.classList.remove("idle"); clearTimeout(idle); idle = setTimeout(() => { if (sounding() && !$("cal").open) document.body.classList.add("idle"); }, 25000); };
for (const x of ["pointermove", "pointerdown", "keydown", "wheel", "focusin", "touchstart"]) addEventListener(x, wake, { passive: true });

// ----- Scale setup -----
let ref = null, how = "ear";
const KNOWN = -40;             // test sound level for the meter method, dBFS(A)
function method(m) {
  how = m; $("earPart").hidden = m !== "ear"; $("meterPart").hidden = m === "ear";
  for (const [id, on] of [["byEar", m === "ear"], ["byMeter", m !== "ear"]]) { $(id).classList.toggle("at", on); $(id).firstChild.setAttribute("aria-pressed", on); }
  calLevel();
}
function calLevel() { if (ref) engine.ramp(ref.g.gain, amp((how === "ear" ? +$("calVol").value : KNOWN) - TARGET), .1); $("calVol").style.setProperty("--p", (+$("calVol").value + 62) / .42 + "%"); }
$("calOpen").onclick = async () => {
  $("calErr").hidden = true; $("calReset").hidden = !S.cal; $("calRead").value = ""; $("calVol").value = clamp(Math.round(60 - K()) - 10, -62, -20);
  $("cal").showModal(); method("ear");
  if (!engine) begin(new AudioContext({ latencyHint: "playback" }));
  const e = engine; e.ctx.resume(); e.ramp(e.fade.gain, 0, .2);
  await new Promise(r => setTimeout(r, 30));
  const keepPeak = e.peak.noise, buf = await e.build("noise", { slope: 5 }); if (keepPeak !== undefined) e.peak.noise = keepPeak; else delete e.peak.noise;
  if (!$("cal").open) return;
  const s = e.ctx.createBufferSource(), g = e.ctx.createGain(); s.buffer = buf; s.loop = true; g.gain.value = 0; s.connect(g).connect(e.out); s.start(); ref = { s, g }; calLevel();
};
$("calVol").oninput = calLevel;
$("byEar").onclick = () => method("ear"); $("byMeter").onclick = () => { method("meter"); $("calRead").focus(); };
$("calCancel").onclick = () => $("cal").close();
$("calReset").onclick = () => { S.cal = null; $("cal").close(); };
$("calSave").onclick = () => {
  let k;
  if (how === "ear") k = 60 - $("calVol").value;
  else { const v = parseFloat($("calRead").value); if (!(v >= 20 && v <= 110)) { $("calErr").textContent = "Enter a reading between 20 and 110 dB(A)."; $("calErr").hidden = false; $("calRead").focus(); return; } k = v - KNOWN; }
  S.cal = { k, how }; $("cal").close();
};
$("cal").addEventListener("close", () => {
  if (ref) { const { s, g } = ref; engine.ramp(g.gain, 0, .15); setTimeout(() => { s.stop(); g.disconnect(); }, 300); ref = null; }
  if (sounding()) engine.ramp(engine.fade.gain, 1, .8); else if (engine) setTimeout(() => { if (!sounding() && !$("cal").open) engine.ctx.suspend(); }, 350);
  forgetMatch(); save(); paint(); apply();
});

// ----- Start -----
const scene = new Scene($("view"));
paint(); wake();
// Paused last time: stay silent. Playing last time: fade back in if the browser
// allows it, otherwise wait for a click on play.
if (S.playing) (async () => {
  needClick = true; paintState();
  talk?.postMessage("anyone?");
  let ctx = null; try { ctx = new AudioContext({ latencyHint: "playback" }); } catch {}
  await new Promise(r => setTimeout(r, 350));
  if (other || !needClick || !S.playing || ctx?.state !== "running") { ctx?.close(); if (other && needClick) { needClick = false; held = true; paint(); } return; }
  play({ ctx, fade: 3 });
})();
window.tuneOut = { S, get engine() { return engine; }, spl, mixLevel, volNow };
}
