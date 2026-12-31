// ---------- Scene ----------
// A dusk landscape that shows the mix: each sound has its own feature.
// Nothing blinks, and it holds still while paused.
class Scene {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext("2d"); this.t = 40; this.lv = {}; this.goal = {}; this.moving = false;
    this.calm = matchMedia("(prefers-reduced-motion: reduce)");
    this.drops = Array.from({ length: 260 }, () => [Math.random() * 1.2, Math.random(), .6 + Math.random() * .8]);
    this.stars = Array.from({ length: 46 }, () => [Math.random(), Math.random() ** 1.6 * .42, .5 + Math.random()]);
    this.birds = Array.from({ length: 9 }, (_, i) => [i * .043 + Math.random() * .02, .17 + Math.abs(i - 3) * .021 + Math.random() * .015, Math.random() * 6]);
    this.seen = new ResizeObserver(() => this.size()); this.seen.observe(canvas);
  }
  size() {
    const d = Math.min(2, devicePixelRatio || 1), w = this.c.clientWidth, h = this.c.clientHeight;
    if (!w || !h) return;
    this.c.width = w * d; this.c.height = h * d; this.w = w; this.h = h; this.d = d;
    this.back = document.createElement("canvas"); this.back.width = w * d; this.back.height = h * d;
    const g = this.back.getContext("2d"); g.scale(d, d); this.sky(g); this.draw();
  }
  set(levels) { this.goal = levels; if (!this.moving || this.calm.matches) { this.lv = { ...levels }; this.draw(); } }
  run(on) { this.moving = on; if (on && !this.loop && !this.calm.matches) { this.last = performance.now(); this.loop = requestAnimationFrame(t => this.tick(t)); } }
  tick(now) {
    this.loop = 0;
    if (!this.moving) return;
    const gap = document.body.classList.contains("idle") ? 80 : 40;
    if (now - this.last >= gap) {
      const dt = Math.min(.2, (now - this.last) / 1000); this.last = now; this.t += dt;
      for (const k in this.goal) this.lv[k] = (this.lv[k] || 0) + (this.goal[k] - (this.lv[k] || 0)) * Math.min(1, dt * 3);
      this.draw();
    }
    this.loop = requestAnimationFrame(t => this.tick(t));
  }
  ridge(g, base, amps, phase, fill, bottom) {
    const { w, h } = this; g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) { const u = x / Math.max(w, 700) * 6.283; let y = base * h; amps.forEach((a, i) => y -= a * h * Math.sin(u * (i * 1.7 + .8) + phase * (i + 1))); g.lineTo(x, y); }
    g.lineTo(w, h); g.closePath();
    const f = g.createLinearGradient(0, base * h - .12 * h, 0, h); f.addColorStop(0, fill); f.addColorStop(1, bottom); g.fillStyle = f; g.fill();
  }
  sky(g) {
    const { w, h } = this, s = g.createLinearGradient(0, 0, 0, h * .74);
    [[0, "#163f49"], [.38, "#2f6a70"], [.68, "#8a9f95"], [.86, "#edb79b"], [1, "#ffc7a3"]].forEach(([p, c]) => s.addColorStop(p, c));
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    g.fillStyle = "#edf6f2";
    for (const [x, y, r] of this.stars) { g.globalAlpha = .55 * (1 - y / .45); g.beginPath(); g.arc(x * w, y * h, r, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    this.moon = [w * .79, h * .23, Math.min(30, h * .075)];
    const [mx, my, mr] = this.moon, glow = g.createRadialGradient(mx, my, mr * .8, mx, my, mr * 5);
    [[0, "48"], [.25, "26"], [.55, "0c"], [1, "00"]].forEach(([p, a]) => glow.addColorStop(p, "#fff1de" + a)); g.fillStyle = glow; g.fillRect(mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
    g.fillStyle = "#fff0dc"; g.beginPath(); g.arc(mx, my, mr, 0, 7); g.fill();
    this.ridge(g, .60, [.05, .03, .012], 1.1, "#8fa79c", "#6f938e");
    this.ridge(g, .66, [.045, .028, .014], 3.2, "#55868a", "#3f7077");
  }
  draw() {
    const { g, w, h, d, t } = this; if (!w) return;
    const L = k => this.lv[k] || 0, wind = L("wind"), sway = Math.sin(t * .9) * wind + Math.sin(t * .37) * wind * .6;
    g.setTransform(d, 0, 0, d, 0, 0); g.drawImage(this.back, 0, 0, w, h);

    // Binaural: two offset halos. Pulse: a dotted ring.
    const [mx, my, mr] = this.moon;
    if (L("binaural") > .02) { g.strokeStyle = "#fff0dc"; g.lineWidth = 1.2; for (const s of [-1, 1]) for (let i = 1; i < 5; i++) { g.globalAlpha = L("binaural") * .5 / i ** .5; g.beginPath(); g.arc(mx + s * mr * .35, my, mr * (1 + i * .42), 0, 7); g.stroke(); } }
    if (L("pulse") > .02) { g.globalAlpha = .3 + L("pulse") * .6; g.fillStyle = "#ffc7a3"; for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283 + t * .04; g.beginPath(); g.arc(mx + Math.cos(a) * mr * 1.75, my + Math.sin(a) * mr * 1.75, 2.1, 0, 7); g.fill(); } }
    g.globalAlpha = 1;

    // Noise: mist between the hills, tinted by its color.
    if (L("noise") > .01) {
      const k = L("tint"), mix = (a, b, x) => a.map((v, i) => Math.round(v + (b[i] - v) * x)), c = k < .35 ? mix([240, 248, 246], [244, 199, 184], k / .35) : k < .7 ? mix([244, 199, 184], [168, 120, 92], k / .35 - 1) : mix([168, 120, 92], [122, 96, 118], (k - .7) / .3);
      for (let i = 0; i < 4; i++) {
        const x = w * ((i * .31 + .1 + Math.sin(t * .035 + i * 2) * .07) % 1.1), y = h * (.6 + i * .035), rx = w * .42, ry = h * .1;
        g.save(); g.translate(x, y); g.scale(rx, ry); const m = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        m.addColorStop(0, `rgba(${c},${.62 * L("noise")})`); m.addColorStop(1, `rgba(${c},0)`); g.fillStyle = m; g.fillRect(-1, -1, 2, 2); g.restore();
      }
    }

    // Middle hill, with a windmill for the fan.
    this.ridge(g, .76, [.05, .024, .01], 5.3, "#2c5f67", "#1c4951");
    const fx = w * .63, fy = h * .735, fh = h * .2;
    g.fillStyle = "#dfe9e2"; g.beginPath(); g.moveTo(fx - 3.4, fy); g.lineTo(fx - 1.4, fy - fh); g.lineTo(fx + 1.4, fy - fh); g.lineTo(fx + 3.4, fy); g.fill();
    this.spin = (this.spin || .5) + (this.moving && !this.calm.matches ? L("fan") * .055 : 0);
    g.save(); g.translate(fx, fy - fh); g.rotate(this.spin);
    for (let i = 0; i < 3; i++) { g.rotate(2.0944); g.beginPath(); g.moveTo(-2, 0); g.quadraticCurveTo(-4.5, -fh * .22, 0, -fh * .62); g.quadraticCurveTo(2.4, -fh * .3, 2, 0); g.fill(); }
    g.beginPath(); g.arc(0, 0, 3.4, 0, 7); g.fill(); g.restore();

    // Birds.
    if (L("birds") > .01) {
      g.strokeStyle = "#12363d"; g.lineWidth = 2; g.lineCap = "round";
      this.birds.slice(0, Math.ceil(L("birds") * 9)).forEach(([x, y, p]) => { const X = ((x + .2 + t * .007) % 1.15 - .05) * w, Y = (y + Math.sin(t * .4 + p) * .008) * h, f = 3 + 3.4 * Math.sin(t * 5 + p), s = 9; g.beginPath(); g.moveTo(X - s, Y - f); g.quadraticCurveTo(X - s * .4, Y - f * .7 - 1, X, Y); g.quadraticCurveTo(X + s * .4, Y - f * .7 - 1, X + s, Y - f); g.stroke(); });
    }

    // Sea on the right.
    const sy = h * .845, sea = g.createLinearGradient(0, sy, 0, h); sea.addColorStop(0, "#d9a992"); sea.addColorStop(.3, "#6f9c98"); sea.addColorStop(1, "#2a636b");
    g.fillStyle = sea; g.fillRect(w * .34, sy, w * .66, h - sy);
    g.lineCap = "round";
    for (let i = 0; i < 26; i++) { const k = i / 26, y = sy + 3 + k * (h - sy), x = w * (.4 + ((i * .377 + Math.sin(t * .12 + i) * .012) % .6)), len = (10 + k * 46) * (.7 + .3 * Math.sin(t * .5 + i * 1.7)); g.globalAlpha = .16 + .5 * L("beach") * (.4 + .6 * k); g.strokeStyle = "#f6e3d3"; g.lineWidth = 1 + k * 1.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y); g.stroke(); }
    if (L("beach") > .01) for (let i = 0; i < 3; i++) { const k = ((t * .07 + i / 3) % 1), y = sy + 6 + k * (h - sy) * .95; g.globalAlpha = L("beach") * Math.sin(k * 3.1416) * .85; g.strokeStyle = "#fff6ec"; g.lineWidth = 1.5 + k * 3.5; g.beginPath(); for (let x = w * .36; x <= w + 10; x += 14) g.lineTo(x, y + Math.sin(x * .017 + i * 2 + t * .3) * (2 + 4 * k)); g.stroke(); }
    g.globalAlpha = 1;

    // Stream from the hill into the sea.
    const path = new Path2D(`M${w * .43} ${h * .765}C${w * .46} ${h * .79} ${w * .395} ${h * .815} ${w * .435} ${h * .85}S${w * .40} ${h * .93} ${w * .47} ${h * 1.02}`);
    g.lineWidth = 9; g.strokeStyle = "#7fb3b0"; g.globalAlpha = .35 + .5 * L("stream"); g.stroke(path);
    if (L("stream") > .01) { g.lineWidth = 2.4; g.strokeStyle = "#f3fbf8"; g.globalAlpha = .9 * L("stream"); g.setLineDash([12, 17, 5, 13]); g.lineDashOffset = -t * 26; g.stroke(path); g.setLineDash([]); }
    g.globalAlpha = 1;

    // Near bank with trees and the campfire.
    g.fillStyle = "#0f2f35"; g.beginPath(); g.moveTo(0, h * .82); g.bezierCurveTo(w * .14, h * .79, w * .28, h * .85, w * .39, h * .93); g.quadraticCurveTo(w * .44, h * .97, w * .47, h); g.lineTo(0, h); g.fill();
    g.beginPath(); g.moveTo(w, h * .9); g.bezierCurveTo(w * .93, h * .9, w * .88, h * .96, w * .8, h); g.lineTo(w, h); g.fill();
    const tree = (x, y, s) => {
      const lean = sway * s * .028; g.fillStyle = "#0b262b"; g.fillRect(x - s * .025, y - s * .12, s * .05, s * .14);
      for (let i = 0; i < 4; i++) { const b = y - s * (.08 + i * .21), k = 1 - i * .2, o = lean * (i + 1); g.beginPath(); g.moveTo(x + o * 1.3, b - s * .34); g.quadraticCurveTo(x + s * .05 * k + o, b - s * .1, x + s * .23 * k + o * .7, b); g.quadraticCurveTo(x + o * .6, b + s * .045, x - s * .23 * k + o * .7, b); g.quadraticCurveTo(x - s * .05 * k + o, b - s * .1, x + o * 1.3, b - s * .34); g.fill(); }
    };
    [[.945, .93, .5], [.985, .95, .66], [.90, .955, .36], [.30, .875, .3], [.335, .9, .4]].forEach(([x, y, s]) => tree(x * w, y * h, s * h));

    const cx = w * .245, cy = h * .87, F = L("fire"), fs = h * .13;
    if (F > .01) {
      const b = .85 + .1 * Math.sin(t * 1.7) + .05 * Math.sin(t * 2.9);
      for (const [rx, ry, y, a] of [[3.1, .95, 0, .42], [1.25, 1.25, -.35, .5]]) {   // light on the ground, then around the flame
        g.save(); g.translate(cx, cy + y * fs); g.scale(rx * fs, ry * fs); const gl = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        [[0, 1], [.3, .56], [.6, .2], [1, 0]].forEach(([p, v]) => gl.addColorStop(p, `rgba(255,161,105,${a * v * F * b})`)); g.fillStyle = gl; g.fillRect(-1, -1, 2, 2); g.restore();
      }
      [["#ff8a5c", 1, 0], ["#ffb777", .68, 1.3], ["#ffe9c2", .36, 2.6]].forEach(([c, k, p]) => { const H = fs * k * (.45 + .6 * F) * (1 + .1 * Math.sin(t * 3.1 + p)), W = fs * .36 * k, o = Math.sin(t * 2.3 + p) * W * .22 + sway * 2; g.fillStyle = c; g.beginPath(); g.moveTo(cx, cy + 1); g.bezierCurveTo(cx - W * 1.5, cy - H * .16, cx - W * .5, cy - H * .55, cx + o, cy - H); g.bezierCurveTo(cx + W * .55, cy - H * .6, cx + W * 1.5, cy - H * .16, cx, cy + 1); g.fill(); });
    }
    g.strokeStyle = "#5b3a2c"; g.lineWidth = Math.max(4, h * .013); g.beginPath(); g.moveTo(cx - fs * .36, cy + 4); g.lineTo(cx + fs * .3, cy - 3); g.moveTo(cx + fs * .36, cy + 4); g.lineTo(cx - fs * .3, cy - 3); g.stroke();

    // Rain over everything.
    if (L("rain") > .01) {
      const slant = 3 + wind * 13; g.strokeStyle = "#e6f3f1"; g.lineWidth = 1.1; g.globalAlpha = .2 + .34 * L("rain"); g.beginPath();
      for (const [x, y, s] of this.drops.slice(0, Math.ceil(260 * L("rain")))) { const k = (y + t * .85 * s) % 1, X = (x * w - k * slant * 9) , Y = k * h * 1.05, len = 9 + 7 * s; g.moveTo(X, Y); g.lineTo(X - slant * .55, Y + len); }
      g.stroke(); g.globalAlpha = 1;
    }
  }
}
