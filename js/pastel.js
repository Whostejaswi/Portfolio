// ============================================================
// Pastel — a tiny oil-pastel drawing kit + the worlds
// seen through the cockpit windows.
//
// Everything is drawn in code (no image files), so the same world
// can be a 3D cockpit window on the home page and a wide banner
// on its own section page.
//
// Pastel.worlds[name].layers = [sky, far, mid, near]
// each layer is (ctx, w, h) => void, and is transparent except sky.
// ============================================================
window.Pastel = (function () {
  const INK = "#06120f";

  // ---------- seeded random, so drawings never change between visits ----------
  let seed = 1;
  function reseed(n) { seed = n >>> 0 || 1; }
  function rnd() {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const between = (a, b) => a + (b - a) * rnd();

  // ---------- colour ----------
  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mix(a, b, t) {
    const A = rgb(a), B = rgb(b);
    return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }
  // Calms every colour in the drawings. 0 = as written, 1 = grey.
  const CALM = 0.2, toned = {};
  function tone(hex) {
    if (toned[hex]) return toned[hex];
    const c = rgb(hex), l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    return (toned[hex] = "#" + c.map((v) => Math.round((v + (l - v) * CALM) * 0.97).toString(16).padStart(2, "0")).join(""));
  }
  function jitter(hex, amt) {
    const l = between(-amt, amt);
    const c = rgb(hex).map((v) => Math.max(0, Math.min(255, v + l * 255 + between(-amt, amt) * 90)) | 0);
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }
  function ramp(stops, t) {
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        const a = stops[i - 1], b = stops[i];
        return mix(a[1], b[1], (t - a[0]) / (b[0] - a[0] || 1));
      }
    }
    return stops[stops.length - 1][1];
  }

  // ---------- paths ----------
  function poly(pts, close = true) {
    const p = new Path2D();
    pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    if (close) p.closePath();
    p.box = bounds(pts);
    return p;
  }
  // smooth curve through points
  function curve(pts, close = false) {
    const p = new Path2D();
    const g = (i) => (close ? pts[(i + pts.length) % pts.length] : pts[Math.max(0, Math.min(pts.length - 1, i))]);
    p.moveTo(...pts[0]);
    const n = close ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
      p.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]);
    }
    if (close) p.closePath();
    p.box = bounds(pts);
    return p;
  }
  // a land mass: smooth top edge, flat to the bottom
  function land(pts, w, h) {
    const p = curve([[-40, pts[0][1]], ...pts, [w + 40, pts[pts.length - 1][1]]]);
    p.lineTo(w + 40, h + 40);
    p.lineTo(-40, h + 40);
    p.closePath();
    p.box = [-40, Math.min(...pts.map((q) => q[1])) - 10, w + 40, h + 40];
    return p;
  }
  function circle(x, y, r) {
    const p = new Path2D();
    p.arc(x, y, r, 0, Math.PI * 2);
    p.box = [x - r, y - r, x + r, y + r];
    return p;
  }
  function ellipse(x, y, rx, ry, rot = 0) {
    const p = new Path2D();
    p.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    const m = Math.max(rx, ry);
    p.box = [x - m, y - m, x + m, y + m];
    return p;
  }
  function rect(x, y, w, h, r = 0) {
    const p = new Path2D();
    if (r && p.roundRect) p.roundRect(x, y, w, h, r);
    else p.rect(x, y, w, h);
    p.box = [x, y, x + w, y + h];
    return p;
  }
  function bounds(pts) {
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }

  // ---------- the pastel stick ----------
  // fills a path with one colour, then scrubs hundreds of slightly
  // different strokes over it, then inks the edge.
  function fill(ctx, path, color, o = {}) {
    const { dir = -0.5, vary = 0.07, density = 1, size = 1, ink = 2.4, inkColor = INK, light = null } = o;
    color = tone(color);
    const glaze = light && tone(light);
    const [x0, y0, x1, y1] = path.box;
    const w = x1 - x0, h = y1 - y0;
    ctx.save();
    ctx.clip(path);
    ctx.fillStyle = color;
    ctx.fillRect(x0, y0, w, h);
    const len = 46 * size, lw = 4.5 * size;
    const n = Math.min(2600, ((w * h) / (len * lw)) * 1.5 * density);
    ctx.lineCap = "round";
    for (let i = 0; i < n; i++) {
      const x = x0 + rnd() * w, y = y0 + rnd() * h;
      const a = dir + between(-0.22, 0.22), l = len * between(0.4, 1.3);
      const dx = Math.cos(a) * l * 0.5, dy = Math.sin(a) * l * 0.5;
      // "light": strokes drift to this colour toward the top of the shape
      const base = glaze ? mix(color, glaze, Math.max(0, 1 - (y - y0) / (h * 0.8)) * 0.75) : color;
      ctx.strokeStyle = jitter(base, vary);
      ctx.globalAlpha = between(0.25, 0.6);
      ctx.lineWidth = lw * between(0.4, 1.3);
      ctx.beginPath();
      ctx.moveTo(x - dx, y - dy);
      ctx.quadraticCurveTo(x + between(-4, 4), y + between(-4, 4), x + dx, y + dy);
      ctx.stroke();
    }
    ctx.restore();
    if (ink) line(ctx, path, inkColor, ink);
  }

  function line(ctx, path, color = INK, width = 2.4) {
    ctx.save();
    ctx.strokeStyle = tone(color);
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.lineWidth = width * 0.72;
    ctx.globalAlpha = 0.9;
    ctx.stroke(path);
    ctx.translate(0.9, -0.7);
    ctx.globalAlpha = 0.3;
    ctx.stroke(path);
    ctx.restore();
  }

  // full-bleed gradient made of long horizontal strokes
  function sky(ctx, w, h, stops, o = {}) {
    const { dir = 0.02, vary = 0.035, size = 1 } = o;
    stops = stops.map(([t, c]) => [t, tone(c)]);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    stops.forEach(([t, c]) => g.addColorStop(t, c));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.lineCap = "round";
    const n = Math.min(4200, (w * h) / 260);
    for (let i = 0; i < n; i++) {
      const y = rnd() * h, x = rnd() * w;
      const t = Math.max(0, Math.min(1, y / h + between(-0.05, 0.05)));
      ctx.strokeStyle = jitter(ramp(stops, t), vary);
      ctx.globalAlpha = between(0.2, 0.5);
      ctx.lineWidth = between(3, 10) * size;
      const l = between(40, 150) * size, a = dir + between(-0.09, 0.09);
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(a) * l * 0.5, y - Math.sin(a) * l * 0.5);
      ctx.lineTo(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // loose coloured strokes — grass, spray, dust, highlights
  function scatter(ctx, n, box, colors, o = {}) {
    const { len = 14, width = 3, dir = -1.4, spread = 0.4, alpha = 0.85 } = o;
    ctx.save();
    ctx.lineCap = "round";
    for (let i = 0; i < n; i++) {
      const x = between(box[0], box[2]), y = between(box[1], box[3]);
      const a = dir + between(-spread, spread), l = len * between(0.5, 1.3);
      ctx.strokeStyle = tone(colors[(rnd() * colors.length) | 0]);
      ctx.globalAlpha = alpha * between(0.5, 1);
      ctx.lineWidth = width * between(0.6, 1.3);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
    ctx.restore();
  }

  function glow(ctx, x, y, r, color, a = 0.7) {
    const c = rgb(tone(color)).join(",");
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${c},${a})`);
    g.addColorStop(0.4, `rgba(${c},${a * 0.35})`);
    g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function stars(ctx, w, h, n, colors = ["#ffffff", "#ffe2a8", "#bfe9ff"]) {
    for (let i = 0; i < n; i++) {
      const x = rnd() * w, y = rnd() * h, r = between(0.8, 2.6);
      const c = colors[(rnd() * colors.length) | 0];
      if (rnd() > 0.86) glow(ctx, x, y, r * 8, c, 0.5);
      ctx.fillStyle = c;
      ctx.globalAlpha = between(0.55, 1);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  function cloud(ctx, x, y, s, color, shade) {
    const pts = [[-95, 12], [-70, -14], [-38, -18], [-12, -44], [26, -38], [44, -14], [78, -16], [100, 10], [60, 20], [0, 22], [-60, 20]];
    fill(ctx, curve(pts.map(([a, b]) => [x + a * s, y + b * s]), true), color, { ink: 0, dir: 0.05, vary: 0.05 });
    scatter(ctx, 26 * s, [x - 70 * s, y + 4 * s, x + 60 * s, y + 18 * s], [shade], { dir: 0.02, spread: 0.1, len: 40 * s, width: 4, alpha: 0.5 });
  }

  // ---------- reusable things in the landscapes ----------
  function palm(ctx, x, y, s, lean) {
    const top = [x + lean * s, y - 210 * s];
    const trunk = curve([[x - 8 * s, y], [x + lean * 0.25 * s - 6 * s, y - 110 * s], [top[0] - 4 * s, top[1]], [top[0] + 4 * s, top[1]], [x + lean * 0.25 * s + 8 * s, y - 108 * s], [x + 11 * s, y]], true);
    fill(ctx, trunk, "#8a5a44", { dir: 0.1, size: 0.5, ink: 2 });
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * 1.06 + (i / (n - 1)) * Math.PI * 1.12, l = between(88, 112) * s;
      const ex = top[0] + Math.cos(a) * l, ey = top[1] + Math.sin(a) * l * 0.62 + 34 * s;
      const mx = top[0] + Math.cos(a) * l * 0.55, my = top[1] + Math.sin(a) * l * 0.72 - 10 * s;
      fill(ctx, curve([[top[0], top[1]], [mx, my - 9 * s], [ex, ey], [mx - 2 * s, my + 13 * s]], true), i % 2 ? "#1f7a5c" : "#2f9a68", { dir: a, size: 0.5, ink: 1.8 });
    }
    [[-7, 4], [6, 6], [0, 11]].forEach(([a, b]) => fill(ctx, circle(top[0] + a * s, top[1] + b * s, 7 * s), "#ef8b3a", { size: 0.3, ink: 1.6 }));
  }

  function rocket(ctx, x, y, s, body, trim, scaffold) {
    const b = (a) => a.map(([p, q]) => [x + p * s, y + q * s]);
    fill(ctx, poly(b([[-24, -34], [-46, 2], [-24, -6]])), trim, { size: 0.5, ink: 2 });
    fill(ctx, poly(b([[24, -34], [46, 2], [24, -6]])), trim, { size: 0.5, ink: 2 });
    fill(ctx, curve(b([[-25, -6], [-27, -80], [-18, -142], [0, -178], [18, -142], [27, -80], [25, -6]]), true), body, { size: 0.6, dir: 1.5, ink: 2.4 });
    fill(ctx, curve(b([[-20, -134], [0, -178], [20, -134], [0, -128]]), true), trim, { size: 0.5, ink: 2 });
    fill(ctx, circle(x, y - 96 * s, 11 * s), "#9be0e6", { size: 0.4, ink: 2.2 });
    line(ctx, poly(b([[-26, -48], [26, -48]]), false), INK, 2);
    if (scaffold) {
      const p = new Path2D();
      for (let i = 0; i <= 5; i++) {
        p.moveTo(x - 50 * s, y - i * 36 * s); p.lineTo(x + 50 * s, y - i * 36 * s);
        if (i < 5) { p.moveTo(x - 50 * s, y - i * 36 * s); p.lineTo(x + 50 * s, y - (i + 1) * 36 * s); }
      }
      [-50, 0, 50].forEach((q) => { p.moveTo(x + q * s, y + 4 * s); p.lineTo(x + q * s, y - 184 * s); });
      line(ctx, p, "#ffd25e", 3.4 * Math.max(0.7, s));
    }
  }

  function crane(ctx, x, y, s, flip) {
    const f = flip ? -1 : 1, p = new Path2D(), H = 270 * s, a = 170 * s * f;
    for (let i = 0; i < 9; i++) {
      const q = y - (H / 9) * i, r = q - H / 9;
      p.moveTo(x - 9 * s, q); p.lineTo(x + 9 * s, r); p.lineTo(x - 9 * s, r);
    }
    p.moveTo(x - 9 * s, y); p.lineTo(x - 9 * s, y - H); p.moveTo(x + 9 * s, y); p.lineTo(x + 9 * s, y - H);
    p.moveTo(x - a * 0.4, y - H); p.lineTo(x + a, y - H);
    p.moveTo(x - a * 0.4, y - H - 13 * s); p.lineTo(x + a, y - H);
    p.moveTo(x, y - H); p.lineTo(x, y - H - 44 * s); p.lineTo(x + a * 0.8, y - H); p.moveTo(x, y - H - 44 * s); p.lineTo(x - a * 0.4, y - H);
    p.moveTo(x + a * 0.74, y - H); p.lineTo(x + a * 0.74, y - H + 74 * s);
    line(ctx, p, INK, 3);
    fill(ctx, rect(x - a * 0.4 - 12 * s, y - H, 26 * s, 22 * s), "#ffc247", { size: 0.4, ink: 2 });
    fill(ctx, rect(x + a * 0.74 - 14 * s, y - H + 74 * s, 28 * s, 20 * s), "#f2f7f2", { size: 0.4, ink: 2 });
  }

  function dish(ctx, x, y, s, rot) {
    const leg = poly([[x - 26 * s, y], [x - 7 * s, y - 62 * s], [x + 7 * s, y - 62 * s], [x + 26 * s, y]]);
    fill(ctx, leg, "#c9dde4", { size: 0.5, ink: 2 });
    ctx.save();
    ctx.translate(x, y - 78 * s);
    ctx.rotate(rot);
    const bowl = new Path2D();
    bowl.ellipse(0, 0, 66 * s, 30 * s, 0, 0, Math.PI);
    bowl.closePath();
    bowl.box = [-66 * s, 0, 66 * s, 30 * s];
    fill(ctx, bowl, "#eaf4f2", { size: 0.5, ink: 2.4 });
    fill(ctx, ellipse(0, 0, 66 * s, 13 * s), "#a9c9d6", { size: 0.5, ink: 2.4 });
    line(ctx, poly([[-34 * s, 2], [0, -46 * s], [34 * s, 2]], false), INK, 2.2);
    fill(ctx, circle(0, -48 * s, 6 * s), "#ff6a3d", { size: 0.3, ink: 2 });
    ctx.restore();
  }

  function crescent(x, y, r) {
    const p = new Path2D();
    p.arc(x, y, r + 2, -0.95, 2.2);
    p.arc(x - r * 0.36, y - r * 0.28, r * 1.02, 2.05, -0.75, true);
    return p;
  }
  function planet(ctx, x, y, r, a, b, ring) {
    const half = (from, to) => {
      ctx.save(); ctx.lineWidth = r * 0.16; ctx.strokeStyle = ring; ctx.beginPath();
      ctx.ellipse(x, y, r * 1.75, r * 0.42, -0.35, Math.PI * from, Math.PI * to); ctx.stroke(); ctx.restore();
    };
    if (ring) half(0.98, 2.02);
    fill(ctx, circle(x, y, r), a, { dir: -0.35, ink: 3 });
    ctx.save(); ctx.clip(circle(x, y, r));
    for (let i = -2; i < 4; i++) scatter(ctx, r * 0.5, [x - r, y + i * r * 0.36 - r * 0.07, x + r, y + i * r * 0.36 + r * 0.07], [b], { dir: -0.35, spread: 0.06, len: r * 0.4, width: r * 0.045, alpha: 0.75 });
    ctx.fillStyle = "rgba(10,22,52,.36)"; ctx.fill(crescent(x, y, r)); ctx.restore();
    line(ctx, circle(x, y, r), INK, 3);
    if (ring) half(0.02, 0.98);
  }

  function racer(c, x, y, s, rot) {
    c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s);
    const wheel = (a, b, r) => { fill(c, circle(a, b, r), "#1b2733", { size: 0.3, ink: 2.4 }); fill(c, circle(a, b, r * 0.42), "#ffc247", { size: 0.2, ink: 1.6 }); };
    wheel(-74, 2, 17); wheel(78, 2, 16);
    fill(c, rect(-118, -50, 12, 40, 2), "#17738a", { size: 0.3 }); fill(c, rect(-128, -58, 40, 10, 3), "#ff6a3d", { size: 0.3 });
    fill(c, curve([[-112, -6], [-96, -32], [-46, -42], [-20, -28], [40, -24], [110, -8], [122, 4], [40, 10], [-60, 10]], true), "#f0527a", { size: 0.5, dir: 0.1, ink: 3 });
    fill(c, curve([[-44, -40], [-34, -56], [-12, -52], [-8, -32], [-24, -27]], true), "#1b2733", { size: 0.3 });
    fill(c, circle(-20, -46, 13), "#ffe19a", { size: 0.3 }); fill(c, rect(-17, -50, 14, 8, 3), "#17738a", { size: 0.2, ink: 1.4 });
    fill(c, rect(106, 2, 34, 8, 3), "#17738a", { size: 0.3 });
    wheel(-64, 14, 22); wheel(86, 13, 20); c.restore();
    scatter(c, 26, [x - 240 * s, y - 14 * s, x - 130 * s, y + 46 * s], ["#ffe6ae", "#f8ad5c"], { dir: 0, spread: 0.2, len: 42 * s, width: 6 * s, alpha: 0.6 });
  }

  // malachite: concentric bands of green, the way the stone looks when cut
  function malachite(ctx, x, y, w, h, o = {}) {
    const { cols = ["#0e2a26", "#123631", "#16403a", "#103129", "#1b4a43"], band = 8, cx = x + w * between(0.2, 0.8), cy = y + h * between(0.3, 1.1) } = o;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = cols[0]; ctx.fillRect(x, y, w, h);
    const R = Math.hypot(w, h) * 1.1;
    for (let r = R, i = 0; r > 4; r -= band * between(0.5, 1.6), i++) {
      ctx.beginPath();
      for (let a = 0; a <= 6.3; a += 0.05) {
        const q = r * (1 + 0.05 * Math.sin(a * 3 + r * 0.02) + 0.03 * Math.sin(a * 7 + r * 0.05));
        ctx.lineTo(cx + Math.cos(a) * q * 1.4, cy + Math.sin(a) * q);
      }
      ctx.fillStyle = cols[(i * 7 + (r | 0)) % cols.length];
      ctx.fill();
    }
    ctx.restore();
  }

  // evenly spaced ridge line: f(i) gives the height (0–1) at step i
  const ridge = (w, h, n, f) => Array.from({ length: n + 1 }, (_, i) => [(w * i) / n, h * f(i)]);

  // ---------- the worlds ----------
  const worlds = {
    // Coimbatore: Western Ghats, coconut palms, water to swim in
    about: {
      accent: "#f0527a", deep: "#17407e",
      layers: [
        (c, w, h) => {
          sky(c, w, h, [[0, "#1d4f9e"], [0.34, "#4f86cf"], [0.52, "#f49db0"], [0.66, "#ffc08a"], [1, "#ffd9a0"]]);
          glow(c, w * 0.62, h * 0.58, h * 0.5, "#fff0b8", 0.75);
          fill(c, circle(w * 0.62, h * 0.57, h * 0.085), "#fff3c4", { ink: 0 });
        },
        (c, w, h) => {
          cloud(c, w * 0.2, h * 0.4, h / 720, "#ffd5d2", "#e88aa4");
          cloud(c, w * 0.84, h * 0.33, h / 900, "#f6cfe0", "#c889b8");
          fill(c, land(ridge(w, h, 12, (i) => 0.6 - 0.12 * Math.abs(Math.sin(i * 1.9 + 0.5)) - (i < 4 ? 0.06 : 0)), w, h), "#5f76b8", { dir: 0.8, light: "#a5a7dc" });
        },
        (c, w, h) => {
          fill(c, land(ridge(w, h, 8, (i) => 0.7 - 0.07 * Math.sin(i * 1.4)), w, h), "#2c8f78", { dir: 0.5, light: "#7cc57f" });
          scatter(c, w / 5, [0, h * 0.72, w, h * 0.8], ["#1f7a5c", "#a8d86e", "#4fb07a"], { len: 16 });
          fill(c, land([[0, h * 0.82], [w * 0.5, h * 0.79], [w, h * 0.81]], w, h), "#21a5b5", { dir: 0.02, vary: 0.09 });
          scatter(c, w / 9, [0, h * 0.83, w, h * 0.98], ["#a8f0e6", "#ffffff", "#0f7f9a"], { dir: 0, spread: 0.05, len: 46, width: 4, alpha: 0.6 });
        },
        (c, w, h) => {
          const s = h / 560, m = w * 0.5;
          fill(c, curve([[-60, h * 0.86], [m - h * 0.52, h * 0.85], [m - h * 0.3, h * 0.96], [m - h * 0.34, h * 1.1], [-60, h * 1.1]], true), "#3aa860", { light: "#9bd862" });
          fill(c, curve([[w + 60, h * 0.84], [m + h * 0.56, h * 0.86], [m + h * 0.4, h * 0.97], [m + h * 0.5, h * 1.1], [w + 60, h * 1.1]], true), "#2f9560", { light: "#8fd062" });
          palm(c, m - h * 0.6, h * 0.92, s * 1.02, 46);
          palm(c, m - h * 0.46, h * 0.95, s * 0.68, -18);
          palm(c, m + h * 0.6, h * 0.91, s * 0.9, -44);
        },
      ],
    },

    // a yard of six rockets: three still in scaffolding, like the projects
    projects: {
      accent: "#ff6a3d", deep: "#6d1f4d",
      layers: [
        (c, w, h) => {
          sky(c, w, h, [[0, "#7a2150"], [0.3, "#c93a5a"], [0.56, "#ff7d50"], [0.76, "#ffc268"], [1, "#ffe09a"]]);
          glow(c, w * 0.5, h * 0.72, h * 0.62, "#ffe79a", 0.7);
        },
        (c, w, h) => {
          planet(c, w * 0.5 - h * 0.5, h * 0.2, h * 0.075, "#ffb37a", "#e0526a");
          cloud(c, w * 0.5 + h * 0.5, h * 0.36, h / 900, "#ffa37c", "#d84c62");
          fill(c, land(ridge(w, h, 14, (i) => 0.7 - 0.05 * Math.abs(Math.sin(i * 2.3))), w, h), "#b23f64", { light: "#f2835f" });
        },
        (c, w, h) => {
          crane(c, w * 0.5 - h * 0.36, h * 0.8, h / 700, false);
          crane(c, w * 0.5 + h * 0.42, h * 0.8, h / 740, true);
          fill(c, land([[0, h * 0.78], [w * 0.3, h * 0.765], [w * 0.7, h * 0.775], [w, h * 0.76]], w, h), "#3d4f86", { light: "#8a6aa0", dir: 0.1 });
          rocket(c, w * 0.5 - h * 0.34, h * 0.82, h / 800, "#f6f3ea", "#f0527a");
          rocket(c, w * 0.5 + h * 0.36, h * 0.82, h / 780, "#9be0d0", "#17738a");
        },
        (c, w, h) => {
          fill(c, land([[0, h * 0.88], [w * 0.35, h * 0.9], [w * 0.65, h * 0.885], [w, h * 0.9]], w, h), "#1f3866", { light: "#4d629c", dir: 0.06 });
          rocket(c, w * 0.5 - h * 0.53, h * 0.95, h / 620, "#ffd25e", "#ff6a3d", true);
          rocket(c, w * 0.5 - h * 0.19, h * 0.95, h / 600, "#f6f3ea", "#ff6a3d");
          rocket(c, w * 0.5 + h * 0.19, h * 0.95, h / 600, "#9be0d0", "#1c4a8a", true);
          rocket(c, w * 0.5 + h * 0.54, h * 0.95, h / 620, "#f59ac0", "#b93468", true);
        },
      ],
    },

    // an observatory: skills as a constellation still being joined up
    skills: {
      accent: "#2f7de0", deep: "#12204f",
      layers: [
        (c, w, h) => {
          sky(c, w, h, [[0, "#0e1a47"], [0.4, "#1c3d86"], [0.68, "#2683a6"], [0.85, "#6fd0bd"], [1, "#c7ecc4"]], { dir: -0.25 });
          stars(c, w, h * 0.62, w / 9);
        },
        (c, w, h) => {
          const P = [[-0.62, 0.17], [-0.42, 0.3], [-0.5, 0.48], [-0.2, 0.46], [0.18, 0.5], [0.42, 0.42], [0.6, 0.27], [0.46, 0.13]].map(([a, b]) => [w * 0.5 + a * h, h * b]);
          const p = new Path2D();
          [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [1, 3]].forEach(([a, b]) => { p.moveTo(...P[a]); p.lineTo(...P[b]); });
          c.save(); c.setLineDash([9, 9]); c.strokeStyle = "#d5f0ff"; c.globalAlpha = 0.75; c.lineWidth = 2.4; c.stroke(p); c.restore();
          P.forEach(([x, y], i) => { glow(c, x, y, 38, i % 3 ? "#bfe9ff" : "#ffd977", 0.9); c.fillStyle = "#fff"; c.beginPath(); c.arc(x, y, 5.5, 0, 7); c.fill(); });
          fill(c, land(ridge(w, h, 10, (i) => 0.72 - 0.08 * Math.abs(Math.sin(i * 1.3 + 1))), w, h), "#2b5f93", { light: "#5fb3b8", dir: 0.7 });
        },
        (c, w, h) => {
          fill(c, land([[0, h * 0.78], [w * 0.25, h * 0.73], [w * 0.5, h * 0.8], [w * 0.78, h * 0.74], [w, h * 0.8]], w, h), "#1d4a78", { light: "#3f8fa6", dir: 0.4 });
          dish(c, w * 0.5 - h * 0.3, h * 0.77, h / 760, -0.5);
          dish(c, w * 0.5 + h * 0.05, h * 0.82, h / 900, -0.35);
          dish(c, w * 0.5 + h * 0.36, h * 0.77, h / 680, -0.6);
        },
        (c, w, h) => {
          fill(c, land([[0, h * 0.86], [w * 0.3, h * 0.92], [w * 0.6, h * 0.93], [w, h * 0.86]], w, h), "#12305c", { light: "#25608a", dir: 0.3 });
          scatter(c, w / 4, [0, h * 0.92, w, h], ["#3f8fa6", "#1d4a78", "#8fd8c0"], { len: 20 });
          const x = w * 0.5 - h * 0.6, y = h * 0.9, r = h * 0.1, t = y - 62;
          const dome = new Path2D(); dome.arc(x, t, r, Math.PI, 0); dome.closePath(); dome.box = [x - r, t - r, x + r, t];
          fill(c, rect(x - r * 0.92, t, r * 1.84, 74), "#f2f7f2", { size: 0.6 });
          fill(c, dome, "#ff8a5c", { size: 0.6 });
          fill(c, poly([[x + 4, t - r], [x + 22, t - r * 0.94], [x + 30, t - 4], [x + 8, t - 4]]), "#12204f", { size: 0.4 });
          fill(c, rect(x - 11, y - 34, 22, 46, 4), "#ffd977", { size: 0.3 });
        },
      ],
    },

    // a race circuit in the dunes: Formula Student
    experience: {
      accent: "#e0951a", deep: "#0f4f63",
      layers: [
        (c, w, h) => {
          sky(c, w, h, [[0, "#0f5a78"], [0.32, "#2c94a8"], [0.55, "#9fd6bd"], [0.7, "#ffe19a"], [1, "#ffc865"]]);
          glow(c, w * 0.5 - h * 0.42, h * 0.5, h * 0.4, "#fff3c0", 0.8);
          fill(c, circle(w * 0.5 - h * 0.42, h * 0.5, h * 0.065), "#fffbe2", { ink: 0 });
        },
        (c, w, h) => {
          cloud(c, w * 0.5 + h * 0.5, h * 0.36, h / 800, "#e8f4da", "#8fc8bc");
          fill(c, land([[0, h * 0.62], [w * 0.2, h * 0.54], [w * 0.4, h * 0.64], [w * 0.66, h * 0.55], [w * 0.85, h * 0.62], [w, h * 0.57]], w, h), "#e79a4c", { light: "#ffcf78", dir: 0.3 });
        },
        (c, w, h) => {
          fill(c, land([[0, h * 0.7], [w * 0.3, h * 0.73], [w * 0.6, h * 0.66], [w, h * 0.72]], w, h), "#d8693c", { light: "#f8ad5c", dir: -0.2 });
          const x = w * 0.5 + h * 0.4, y = h * 0.71; // start gantry
          line(c, poly([[x - 70, y], [x - 70, y - 88], [x + 70, y - 88], [x + 70, y]], false), INK, 6);
          for (let i = 0; i < 10; i++) for (let j = 0; j < 2; j++) fill(c, rect(x - 70 + i * 14, y - 98 + j * 12, 14, 12), (i + j) % 2 ? "#f6f3ea" : INK, { size: 0.3, ink: 0 });
          line(c, rect(x - 70, y - 98, 140, 24), INK, 2);
        },
        (c, w, h) => {
          const m = w * 0.5;
          const L = (o) => [[m + h * 1.3, h * (0.74 + o * 0.5)], [m + h * 0.5, h * (0.755 + o * 0.8)], [m + h * 0.02, h * (0.83 + o)], [m - h * 0.6, h * (0.9 + o * 1.5)], [m - h * 1.5, h * (0.94 + o * 1.9)]];
          fill(c, land([[0, h * 0.86], [m, h * 0.8], [w, h * 0.73]], w, h), "#c4552f", { light: "#ee9450", dir: -0.25 });
          fill(c, curve([...L(0), ...L(0.115).reverse()], true), "#3b4a5c", { dir: -0.18, vary: 0.04 });
          const kerb = (o) => { const p = curve(L(o)); c.save(); c.lineWidth = 11; c.strokeStyle = "#f6f3ea"; c.stroke(p); c.setLineDash([24, 24]); c.strokeStyle = "#e23a3a"; c.stroke(p); c.restore(); };
          kerb(0); kerb(0.117);
          racer(c, m - h * 0.24, h * 0.9, h / 620, -0.13);
        },
      ],
    },

    // open space, and a satellite waiting for a message
    contact: {
      accent: "#17a08c", deep: "#0a1738",
      layers: [
        (c, w, h) => {
          sky(c, w, h, [[0, "#081230"], [0.45, "#10295c"], [0.8, "#145a74"], [1, "#1f8a86"]], { dir: -0.4, vary: 0.03 });
          stars(c, w, h, w / 6);
        },
        (c, w, h) => {
          planet(c, w * 0.5 + h * 0.52, h * 0.3, h * 0.12, "#ffb04d", "#f0527a", "#ffe19a");
          planet(c, w * 0.5 - h * 0.6, h * 0.16, h * 0.045, "#9be0d0", "#17738a");
        },
        (c, w, h) => {
          const x = w * 0.5 - h * 0.4, y = h * 0.64, s = h / 620;
          c.save(); c.translate(x, y); c.rotate(-0.42); c.scale(s, s);
          [-1, 1].forEach((f) => {
            const u0 = f > 0 ? 52 : -142, g = new Path2D();
            line(c, poly([[f * 30, 0], [f * 52, 0]], false), INK, 5);
            fill(c, rect(u0, -26, 90, 52), "#2f7de0", { size: 0.5 });
            for (let i = 1; i < 4; i++) { g.moveTo(u0 + i * 22.5, -26); g.lineTo(u0 + i * 22.5, 26); }
            g.moveTo(u0, 0); g.lineTo(u0 + 90, 0);
            line(c, g, "#bfe0ff", 1.8);
          });
          fill(c, rect(-30, -36, 60, 72, 8), "#ffc247", { size: 0.5 });
          fill(c, circle(0, -4, 13), INK, { size: 0.3 });
          line(c, poly([[0, -36], [0, -70]], false), INK, 4);
          fill(c, circle(0, -74, 7), "#ff6a3d", { size: 0.3 });
          c.restore();
          c.save(); c.strokeStyle = "#ffd977"; c.lineWidth = 4; c.lineCap = "round";
          [44, 72, 100].forEach((r, i) => { c.globalAlpha = 0.9 - i * 0.26; c.beginPath(); c.arc(x - 34 * s, y - 70 * s, r * s, -1.9, -0.9); c.stroke(); });
          c.restore();
        },
        (c, w, h) => {
          const r = w * 0.9, p = circle(w * 0.5, h * 0.84 + r, r);
          p.box = [0, h * 0.82, w, h];
          glow(c, w * 0.5, h * 0.95, h * 0.5, "#7cf0dc", 0.35);
          fill(c, p, "#1f9d8c", { light: "#8fe8c0", dir: 0.1 });
          scatter(c, w / 8, [0, h * 0.92, w, h], ["#d7ee7c", "#17738a", "#ffffff"], { dir: 0.08, spread: 0.15, len: 60, width: 7, alpha: 0.5 });
        },
      ],
    },
  };

  const names = Object.keys(worlds);
  function drawLayer(name, i, canvas) {
    reseed(names.indexOf(name) * 97 + i * 13 + 7);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    worlds[name].layers[i](ctx, canvas.width, canvas.height);
    return canvas;
  }

  // Stacks the four layers inside an element (used by section pages
  // and by the no-WebGL fallback), with a little pointer parallax.
  function mount(host, name) {
    const box = host.getBoundingClientRect();
    const scale = Math.min(1.5, window.devicePixelRatio || 1);
    const h = Math.max(320, Math.round(box.height * scale)), w = Math.max(320, Math.round(box.width * scale));
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const layers = worlds[name].layers.map((_, i) => {
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      drawLayer(name, i, c);
      host.appendChild(c);
      return c;
    });
    if (still) return;
    let tx = 0, ty = 0, x = 0, y = 0, running = false;
    const step = () => {
      x += (tx - x) * 0.08; y += (ty - y) * 0.08;
      layers.forEach((c, i) => { c.style.transform = `translate3d(${x * i * -9}px, ${y * i * 7}px, 0) scale(1.07)`; });
      running = Math.abs(tx - x) + Math.abs(ty - y) > 0.002;
      if (running) requestAnimationFrame(step);
    };
    const go = () => { if (!running) { running = true; requestAnimationFrame(step); } };
    window.addEventListener("pointermove", (e) => { tx = (e.clientX / innerWidth) * 2 - 1; go(); }, { passive: true });
    window.addEventListener("scroll", () => { ty = Math.min(2.4, scrollY / 240); go(); }, { passive: true });
  }

  return { INK, tone, malachite, reseed, rnd, between, mix, poly, curve, land, circle, ellipse, rect, fill, line, sky, scatter, glow, stars, cloud, palm, planet, rocket, worlds, drawLayer, mount };
})();
