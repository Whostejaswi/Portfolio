// ============================================================
// Journey — the home page: front door → quote hallway → cockpit
//
// Text lives in index.html, not here:
//   quotes   <figure data-quote …>   (add / edit / reorder freely)
//   windows  <a data-world …>        (one cockpit window each)
// All artwork comes from js/pastel.js. Three.js does the 3D.
// ============================================================
(function () {
  const P = window.Pastel, T = window.THREE;
  const body = document.body;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const quotes = $$("[data-quote]").map((el) => ({
    text: $("blockquote", el).textContent.trim(),
    by: $("figcaption", el).textContent.trim(),
    motif: el.dataset.quote, bg: el.dataset.bg,
  }));
  const links = $$("[data-world]");
  const tabs = $$("[data-tab]");
  const canvas = $("[data-stage]");
  const enterBtn = $("[data-enter]"), veil = $("[data-veil]");

  // ---------- no WebGL: show the same content as a plain page ----------
  function flat() {
    body.dataset.state = "flat";
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      P.mount($(".win-art", e.target), e.target.dataset.world);
    }), { rootMargin: "200px" });
    links.forEach((a) => io.observe(a));
  }

  let renderer;
  try {
    T.ColorManagement.enabled = false;
    renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    renderer.debug.checkShaderErrors = false;
    renderer.outputColorSpace = T.LinearSRGBColorSpace; // colours pass through exactly as drawn
  } catch (e) { flat(); return; }

  const scene = new T.Scene();
  scene.background = new T.Color("#061513");
  const cam = new T.PerspectiveCamera(45, 1, 0.05, 80);
  cam.rotation.order = "YXZ";
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // ---------- small helpers ----------
  const clamp = T.MathUtils.clamp, lerp = T.MathUtils.lerp, RAD = Math.PI / 180;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  function tween(ms, fn, e = ease) {
    return new Promise((done) => {
      const t0 = performance.now();
      const step = (now) => {
        const t = clamp((now - t0) / ms, 0, 1);
        fn(e(t));
        t < 1 ? requestAnimationFrame(step) : done();
      };
      requestAnimationFrame(step);
    });
  }
  async function cut(fn, color = "#061513") { // fade out, change, fade in
    veil.style.background = color;
    veil.classList.add("on");
    await wait(320);
    fn();
    await frame(); await frame();
    veil.classList.remove("on");
  }

  function paint(w, h, draw, seed = 1) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    P.reseed(seed);
    draw(c.getContext("2d", { willReadFrequently: true }), w, h); // kept in memory: much faster to hand to WebGL
    return c;
  }
  function tex(c, o = {}) {
    const t = new T.CanvasTexture(c);
    t.anisotropy = maxAniso;
    if (o.repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(...o.repeat); }
    if (o.offset) t.offset.set(...o.offset);
    return t;
  }
  const mat = (map, o = {}) => new T.MeshBasicMaterial({ map, ...o });
  const flatMat = (color, o = {}) => new T.MeshBasicMaterial({ color: color === "#000" ? color : P.tone(color), ...o });
  function add(parent, geo, material, x = 0, y = 0, z = 0, ry = 0, rx = 0) {
    const m = new T.Mesh(geo, material);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    parent.add(m);
    return m;
  }
  // ShapeGeometry's UVs are raw x/y; rescale them to a w×h box
  function shapeGeo(shape, x0, y0, w, h, seg = 24) {
    const g = new T.ShapeGeometry(shape, seg), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - x0) / w, (uv.getY(i) - y0) / h);
    return g;
  }
  function roundRect(target, w, h, r, cx = 0, cy = 0) {
    const x = cx - w / 2, y = cy - h / 2;
    target.moveTo(x + r, y);
    target.lineTo(x + w - r, y); target.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
    target.lineTo(x + w, y + h - r); target.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    target.lineTo(x + r, y + h); target.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    target.lineTo(x, y + r); target.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    return target;
  }
  const box = (w, h, z = 0) => new T.Shape([[-w / 2, z], [w / 2, z], [w / 2, z + h], [-w / 2, z + h]].map((p) => new T.Vector2(...p)));
  // a rounded frame (ring) with thickness
  function ringGeo(w, h, r, grow, depth) {
    const s = roundRect(new T.Shape(), w + grow * 2, h + grow * 2, r + grow);
    s.holes.push(roundRect(new T.Path(), w, h, r));
    return new T.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 20 });
  }
  function wrapText(ctx, text, width) {
    const out = [];
    let l = "";
    text.split(/\s+/).forEach((w) => {
      const n = l ? l + " " + w : w;
      if (ctx.measureText(n).width > width && l) { out.push(l); l = w; } else l = n;
    });
    out.push(l);
    return out;
  }

  // ---------- dimensions (metres, more or less) ----------
  const HALL = { w: 3.5, h: 3.6, len: 22.4, first: 4.3, gap: 2.2 };
  const DOOR = { w: 1.25, spring: 2.15 };                 // half width, height where the arch starts
  const CAB = { r: 5, step: 40 * RAD, h: 3.7, z: -22.4 - 4.07 };
  const WIN = { w: 2.96, h: 2.2, r: 0.56, y: 1.98 };
  const start = links.findIndex((a) => a.hasAttribute("data-start"));
  const mid = (links.length - 1) / 2;
  const yawOf = (i) => -(i - mid) * CAB.step;

  // ============================================================
  // 1. OUTSIDE — a small workshop at night that is not quite a house
  // ============================================================
  const outside = new T.Group(), leaves = [];

  function buildOutside() {
    scene.add(outside);
    const W = 24, H = 11, k = 150, X = (u) => (u + W / 2) * k, Y = (v) => (H - v) * k;
    const R = (x, y, w, h, r = 0) => P.rect(X(x), Y(y + h), w * k, h * k, r * k);
    const pts = (a) => a.map(([x, y]) => [X(x), Y(y)]);

    const art = paint(W * k, H * k, (c, w, h) => {
      P.sky(c, w, h, [[0, "#081236"], [0.3, "#122f6e"], [0.58, "#2a5f9e"], [0.75, "#3f83a8"], [1, "#3f83a8"]], { size: 2 });
      P.stars(c, w, h * 0.6, 520);
      P.planet(c, X(6.1), Y(6), 0.42 * k, "#ffb04d", "#f0527a", "#ffe19a");
      // the Ghats, behind
      P.fill(c, P.land(pts([[-12, 3.4], [-10, 4.3], [-8.4, 3.3], [-6, 3], [0, 3], [6, 3], [8.2, 3.7], [9.8, 4.5], [12, 3.3]]), w, h), "#24508a", { light: "#4c7fb0", size: 1.8, ink: 5 });
      P.palm(c, X(-8.6), Y(0.2), 3.4, 46);
      P.palm(c, X(8.9), Y(0.2), 3.1, -50);

      // fins: the first hint that this thing flies
      P.fill(c, P.poly(pts([[-6.7, 3.3], [-8.3, 0.9], [-8.3, 0], [-6.7, 0.6]])), "#d98a63", { size: 1.6, ink: 6 });
      P.fill(c, P.poly(pts([[6.7, 3.3], [8.3, 0.9], [8.3, 0], [6.7, 0.6]])), "#d98a63", { size: 1.6, ink: 6 });
      // dish + aerial on the roof
      P.line(c, P.poly(pts([[-5.2, 4], [-5.2, 4.9]]), false), P.INK, 10);
      P.fill(c, P.ellipse(X(-5.05), Y(5.05), 0.5 * k, 0.26 * k, -0.6), "#e2cd9a", { size: 1, ink: 5 });
      P.line(c, P.poly(pts([[-5.05, 5.05], [-4.6, 5.5]]), false), P.INK, 5);
      P.fill(c, P.circle(X(-4.6), Y(5.5), 11), "#d98a63", { size: 0.4, ink: 4 });
      P.line(c, P.poly(pts([[4.7, 4], [4.7, 5.4]]), false), P.INK, 7);
      [4.55, 4.85, 5.15].forEach((y, i) => P.line(c, P.poly(pts([[4.35 + i * 0.1, y], [5.05 - i * 0.1, y]]), false), P.INK, 5));
      P.glow(c, X(4.7), Y(5.45), 70, "#d98a63", 0.9);
      P.fill(c, P.circle(X(4.7), Y(5.45), 9), "#ffb09a", { size: 0.3, ink: 3 });

      // body
      P.malachite(c, X(-6.8), Y(4), 13.6 * k, 4 * k, { band: 10 }); P.line(c, R(-6.8, 0, 13.6, 4), P.INK, 7);
      P.fill(c, R(-7.05, 3.86, 14.1, 0.36, 0.08), "#c2a46a", { dir: 0, size: 1.2, ink: 6 });
      P.fill(c, R(-6.8, 0, 13.6, 0.55), "#0b2320", { dir: 0, size: 1.3, ink: 6 });
      for (let i = -6.6; i < 6.7; i += 0.33) if (Math.abs(i) > 1.75) { c.fillStyle = "#10263a"; c.globalAlpha = 0.65; c.beginPath(); c.arc(X(i), Y(3.72), 5, 0, 7); c.arc(X(i), Y(0.66), 5, 0, 7); c.fill(); c.globalAlpha = 1; }
      [-2.7, 2.7, -5.7, 5.7].forEach((x) => P.line(c, P.poly(pts([[x, 0.6], [x, 3.8]]), false), "#0b2320", 5));

      // two lit windows
      [-4.2, 4.2].forEach((x, side) => {
        P.glow(c, X(x), Y(2), 2 * k, "#ffc247", 0.55);
        P.fill(c, R(x - 0.96, 1.12, 1.92, 1.92, 0.42), "#e2cd9a", { size: 1, ink: 6 });
        const pane = R(x - 0.8, 1.28, 1.6, 1.6, 0.3);
        P.fill(c, pane, "#ffc95c", { size: 1.2, ink: 5, light: "#ffe9a8" });
        c.save(); c.clip(pane);
        if (side) { // telescope
          P.line(c, P.poly(pts([[x - 0.1, 1.95], [x - 0.35, 1.2]]), false), P.INK, 9);
          P.line(c, P.poly(pts([[x - 0.1, 1.95], [x + 0.2, 1.2]]), false), P.INK, 9);
          P.fill(c, P.poly(pts([[x - 0.6, 1.72], [x + 0.46, 2.4], [x + 0.58, 2.2], [x - 0.52, 1.6]])), "#17738a", { size: 0.7, ink: 5 });
        } else { // easel
          P.line(c, P.poly(pts([[x - 0.42, 1.2], [x, 2.75], [x + 0.42, 1.2]]), false), P.INK, 8);
          P.fill(c, R(x - 0.46, 1.68, 0.92, 0.7), "#fbfdf8", { size: 0.6, ink: 5 });
          P.fill(c, P.circle(X(x + 0.1), Y(2.1), 0.16 * k), "#f0527a", { size: 0.5, ink: 0 });
          P.fill(c, R(x - 0.42, 1.72, 0.84, 0.2), "#1f9d62", { size: 0.5, ink: 0 });
        }
        c.restore();
        P.line(c, pane, P.INK, 5);
        P.fill(c, R(x - 1.1, 0.96, 2.2, 0.18, 0.04), "#c2a46a", { size: 0.6, dir: 0, ink: 5 });
      });

      // string of LEDs from the aerial to the dish
      const wire = new Path2D(); const cols = ["#e2cd9a", "#d98a63", "#a8dcc4", "#e2cd9a"];
      [[-6.7, -2.3], [2.3, 6.7]].forEach(([a, b]) => { wire.moveTo(X(a), Y(3.6)); wire.quadraticCurveTo(X((a + b) / 2), Y(2.95), X(b), Y(3.6)); });
      P.line(c, wire, P.INK, 4);
      [[-6.7, -2.3], [2.3, 6.7]].forEach(([a, b]) => { for (let i = 1; i < 10; i++) { const t = i / 10, x = lerp(a, b, t), y = 3.6 - 4 * t * (1 - t) * 0.325; P.glow(c, X(x), Y(y - 0.1), 52, cols[i % 4], 0.9); P.fill(c, P.circle(X(x), Y(y - 0.1), 9), cols[i % 4], { size: 0.3, ink: 3 }); } });

      // arch stones around the door
      P.glow(c, X(0), Y(3.7), 2.4 * k, "#ffd977", 0.5);
      const N = 11, r0 = DOOR.w, r1 = DOOR.w + 0.36;
      for (let i = 0; i < N; i++) {
        const a = (Math.PI * i) / N, b = (Math.PI * (i + 1)) / N, q = (r, t) => [Math.cos(t) * r, DOOR.spring + Math.sin(t) * r];
        const key = i === 5;
        P.fill(c, P.poly(pts([q(r0, a), q(r1 + (key ? 0.12 : 0), a), q(r1 + (key ? 0.12 : 0), b), q(r0, b)])), key ? "#c2a46a" : i % 2 ? "#d6ccb2" : "#ece4d0", { size: 0.8, ink: 5 });
      }
      for (let i = 0; i < 5; i++) [-1, 1].forEach((f) => P.fill(c, R(f > 0 ? r0 : -r1, i * 0.43, 0.36, 0.43), i % 2 ? "#ece4d0" : "#d6ccb2", { size: 0.8, ink: 5 }));

      // keypad beside the door
      P.fill(c, R(1.95, 1.25, 0.46, 0.66, 0.06), "#10263a", { size: 0.6, ink: 5 });
      P.fill(c, R(2.01, 1.7, 0.34, 0.14, 0.02), "#a8dcc4", { size: 0.3, ink: 3 });
      for (let i = 0; i < 9; i++) P.fill(c, P.circle(X(2.07 + (i % 3) * 0.11), Y(1.6 - ((i / 3) | 0) * 0.11), 6), i === 4 ? "#d98a63" : "#ece4d0", { size: 0.2, ink: 0 });
      const cable = new Path2D(); cable.moveTo(X(2.18), Y(1.25)); cable.bezierCurveTo(X(2.1), Y(0.9), X(2.5), Y(0.9), X(2.4), Y(0.55)); P.line(c, cable, P.INK, 5);
    }, 5);

    const s = box(W, H);
    const arch = new T.Path();
    arch.moveTo(-DOOR.w, 0); arch.lineTo(DOOR.w, 0); arch.lineTo(DOOR.w, DOOR.spring);
    arch.absarc(0, DOOR.spring, DOOR.w, 0, Math.PI); arch.lineTo(-DOOR.w, 0);
    s.holes.push(arch);
    add(outside, shapeGeo(s, -W / 2, 0, W, H, 40), mat(tex(art)));

    // ground with a path to the door
    const ground = paint(1536, 1024, (c, w, h) => {
      P.fill(c, P.rect(0, 0, w, h), "#0b2320", { dir: 0.05, size: 1.6, vary: 0.05, ink: 0 });
      P.scatter(c, 1500, [0, 0, w, h], ["#2a7a68", "#4fb07a", "#0b2320"], { len: 18, width: 4 });
      P.fill(c, P.poly([[w * 0.44, 0], [w * 0.56, 0], [w * 0.62, h], [w * 0.38, h]]), "#e6cfa4", { dir: 0.03, size: 1.4, ink: 5 });
      for (let i = 0; i < 9; i++) { const y = i * 120 + 40, q = (0.06 + (0.06 * y) / h) * w - 8; P.line(c, P.poly([[w / 2 - q, y], [w / 2 + q, y + 5]], false), "#b78f6a", 5); }
    }, 8);
    add(outside, new T.PlaneGeometry(24, 11), mat(tex(ground)), 0, 0, 5.5, 0, -Math.PI / 2);

    // door leaves
    const leafArt = paint(512, 1392, (c, w, h) => {
      P.fill(c, P.rect(0, 0, w, h), "#9e4f34", { dir: 1.5, size: 1.5, vary: 0.05, ink: 0, light: "#b5603f" });
      const pr = (x, y, a, b) => { P.fill(c, P.rect(x, y, a, b, 14), "#8c432b", { dir: 1.5, size: 1.2, vary: 0.05, ink: 6 }); P.line(c, P.rect(x + 16, y + 16, a - 32, b - 32, 8), "#6a3020", 4); };
      pr(70, 980, 372, 330); pr(70, 720, 372, 210);
      P.glow(c, 285, 520, 210, "#ffe19a", 0.8);
      P.fill(c, P.circle(285, 520, 142), "#c2a46a", { size: 0.8, ink: 6 });
      P.fill(c, P.circle(285, 520, 106), "#ffe9a8", { size: 0.9, ink: 6 });
      P.line(c, P.poly([[179, 520], [391, 520]], false), P.INK, 5); P.line(c, P.poly([[285, 414], [285, 626]], false), P.INK, 5);
      for (let i = 0; i < 10; i++) { const a = i * 0.628; P.fill(c, P.circle(285 + Math.cos(a) * 124, 520 + Math.sin(a) * 124, 6), P.INK, { size: 0.2, ink: 0 }); }
      P.fill(c, P.rect(446, 700, 34, 170, 14), "#c2a46a", { size: 0.5, ink: 5 });
      P.line(c, P.rect(3, 3, w - 6, h - 6), P.INK, 9);
    }, 3);
    const leaf = new T.Shape(); // hinge at x=0, meets the other leaf at x=DOOR.w
    leaf.moveTo(0, 0); leaf.lineTo(DOOR.w, 0); leaf.lineTo(DOOR.w, DOOR.spring + DOOR.w);
    leaf.absarc(DOOR.w, DOOR.spring, DOOR.w, Math.PI / 2, Math.PI);
    leaf.lineTo(0, 0);
    const leafGeo = shapeGeo(leaf, 0, 0, DOOR.w, DOOR.spring + DOOR.w, 30);
    const leafMat = mat(tex(leafArt), { side: T.DoubleSide });
    const edge = new T.ExtrudeGeometry(leaf, { depth: 0.07, bevelEnabled: false, curveSegments: 20 });
    [-1, 1].forEach((f) => {
      const hinge = new T.Group();
      hinge.position.set(f * DOOR.w, 0, -0.1);
      const inner = new T.Group();
      inner.scale.x = -f;
      hinge.add(inner);
      add(inner, leafGeo, leafMat, 0, 0, 0.004);
      add(inner, edge, flatMat("#7c2d1a", { side: T.DoubleSide }), 0, 0, -0.07);
      hinge.userData.dir = -f;
      outside.add(hinge);
      leaves.push(hinge);
    });
    // arch thickness
    const jamb = new T.Shape(arch.getPoints(40));
    const jg = new T.ExtrudeGeometry(jamb, { depth: 0.3, bevelEnabled: false, curveSegments: 30 });
    add(outside, jg, [flatMat("#000", { visible: false }), flatMat("#0b2320", { side: T.BackSide })], 0, -0.012, -0.3);

    // foreground plants give the night some depth
    const plant = paint(1024, 1024, (c, w, h) => {
      for (let i = 0; i < 13; i++) {
        const a = -Math.PI * 0.92 + (i / 12) * Math.PI * 0.84, l = P.between(560, 860), bx = w / 2 + (i - 6) * 16;
        const ex = bx + Math.cos(a) * l * 0.62, ey = h - 10 + Math.sin(a) * l, mx = (bx + ex) / 2, my = (h + ey) / 2 - 60;
        const nx = -Math.sin(a) * 46, ny = Math.cos(a) * 46;
        P.fill(c, P.curve([[bx - 8, h + 10], [mx + nx, my + ny], [ex, ey], [mx - nx, my - ny], [bx + 8, h + 10]], true), ["#17694f", "#2f9a68", "#1f7a5c", "#48b35e"][i % 4], { dir: a, size: 1.1, ink: 5 });
        P.line(c, P.curve([[bx, h], [mx, my], [ex, ey]]), P.INK, 3);
      }
    }, 21);
    const pm = mat(tex(plant), { transparent: true, depthWrite: false });
    const pg = new T.PlaneGeometry(2.6, 2.6);
    [[-5.4, 3, 1], [5.5, 2.8, 1], [-2.75, 0.7, 0.5], [2.9, 0.7, 0.46]].forEach(([x, z, sc]) => { const m = add(outside, pg, pm, x, 1.22 * sc, z); m.scale.setScalar(sc); });
  }

  // ============================================================
  // 2. THE HALLWAY — starts as a house, ends as a ship
  // ============================================================
  const hall = new T.Group(), posters = [];

  const motifs = {
    // Jacquard punch cards, growing leaves
    loom(c, w, h) {
      P.fill(c, P.rect(w - 400, -20, 420, h + 40), "#1f7a5c", { size: 1.2, ink: 5 });
      for (let i = 0; i < 6; i++) for (let j = 0; j < 13; j++) if (P.rnd() > 0.35) P.fill(c, P.circle(w - 348 + i * 62, 40 + j * 64, 15), "#0f4b52", { size: 0.4, ink: 3 });
      const F = (x, y, r, col) => { for (let i = 0; i < 6; i++) { const a = i * 1.047; P.fill(c, P.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.8, r * 0.42, a), col, { size: 0.7, ink: 4 }); } P.fill(c, P.circle(x, y, r * 0.45), "#ffc247", { size: 0.4, ink: 4 }); };
      P.line(c, P.curve([[w - 190, h], [w - 250, h * 0.7], [w - 160, h * 0.45], [w - 230, h * 0.2]]), "#a8d86e", 12);
      F(w - 230, h * 0.2, 66, "#f59ac0"); F(w - 156, h * 0.5, 54, "#ff8a5c"); F(w - 262, h * 0.76, 60, "#f59ac0");
      return { x: 70, w: 590, color: "#10263a" };
    },
    // a Feynman diagram in chalk
    diagram(c, w, h) {
      P.scatter(c, 260, [0, 0, w, h], ["#3d8a78", "#1d5c50"], { len: 120, width: 14, dir: -0.3, alpha: 0.25 });
      const ch = (p, col = "#f6f3ea") => { c.save(); c.globalAlpha = 0.9; P.line(c, p, col, 8); c.restore(); };
      const y = h - 190, x = 250;
      ch(P.poly([[x - 170, y - 120], [x, y], [x - 170, y + 120]], false));
      ch(P.poly([[x + 480, y - 120], [x + 310, y], [x + 480, y + 120]], false));
      const wv = []; for (let i = 0; i <= 40; i++) wv.push([x + (310 * i) / 40, y + Math.sin(i * 0.95) * 26]);
      ch(P.curve(wv), "#ffc247");
      [[x, y], [x + 310, y]].forEach(([a, b]) => P.fill(c, P.circle(a, b, 14), "#ff6a3d", { size: 0.3, ink: 0 }));
      [[-85, -60, 0.6], [-85, 60, 2.5]].forEach(([a, b, r]) => ch(P.poly([[x + a - 16 * Math.cos(r - 0.6), y + b - 16 * Math.sin(r - 0.6) * 1.2], [x + a, y + b], [x + a - 16 * Math.cos(r + 0.6), y + b - 16 * Math.sin(r + 0.6) * 1.2]], false)));
      return { x: 80, w: w - 160, top: 80, color: "#f6f3ea" };
    },
    // an endless tape running to the horizon
    tape(c, w, h) {
      P.fill(c, P.land([[0, h * 0.72], [w * 0.4, h * 0.66], [w, h * 0.74]], w, h), "#1c3d86", { light: "#3f83c8", size: 1.2, ink: 5 });
      const n = 9;
      for (let i = n; i >= 0; i--) {
        const q = (t) => { const s = Math.pow(0.74, t); return [w * 0.82 - (w * 0.78) * s, h * 0.66 + h * 0.2 * s, 150 * s]; };
        const a = q(i), b = q(i + 1);
        P.fill(c, P.poly([[a[0], a[1] - a[2] / 2], [b[0], b[1] - b[2] / 2], [b[0], b[1] + b[2] / 2], [a[0], a[1] + a[2] / 2]]), i % 2 ? "#ffe9a8" : "#ffc247", { size: 0.8, ink: 5 });
        if (a[2] > 24) { c.fillStyle = P.INK; c.font = `700 ${a[2] * 0.6}px "Familjen Grotesk", sans-serif`; c.textAlign = "center"; c.fillText("10110010"[i % 8], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + a[2] * 0.2); c.textAlign = "left"; }
      }
      return { x: 80, w: w - 160, top: 76, color: "#10263a" };
    },
    // a neuron, after Cajal's own drawings
    neuron(c, w, h) {
      const cx = w - 250, cy = h * 0.48;
      const grow = (x, y, a, l, d) => {
        if (!d) return;
        const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l;
        P.line(c, P.curve([[x, y], [(x + ex) / 2 + P.between(-9, 9), (y + ey) / 2 + P.between(-9, 9)], [ex, ey]]), P.INK, d * 2.5);
        const n = d > 3 ? 2 : P.rnd() > 0.3 ? 2 : 1;
        for (let i = 0; i < n; i++) grow(ex, ey, a + P.between(0.2, 0.62) * (i ? 1 : -1), l * P.between(0.68, 0.9), d - 1);
      };
      for (let i = 0; i < 7; i++) grow(cx, cy, (i / 7) * 6.283 + 0.3, 92, 5);
      P.glow(c, cx, cy, 150, "#ffc247", 0.7);
      P.fill(c, P.curve([[cx - 52, cy + 10], [cx - 16, cy - 50], [cx + 46, cy - 22], [cx + 40, cy + 40], [cx - 10, cy + 50]], true), "#f0527a", { size: 0.7, ink: 6 });
      P.fill(c, P.circle(cx, cy, 16), "#ffe9a8", { size: 0.3, ink: 4 });
      return { x: 70, w: 560, color: "#10263a" };
    },
    // Kay's Dynabook, lying in the grass
    tablet(c, w, h) {
      P.fill(c, P.land([[0, h * 0.8], [w * 0.5, h * 0.74], [w, h * 0.8]], w, h), "#48b35e", { light: "#c3e26a", size: 1.2, ink: 5 });
      P.scatter(c, 260, [0, h * 0.82, w, h], ["#2f9a50", "#d7ee7c", "#fff"], { len: 26, width: 5 });
      c.save(); c.translate(w - 300, h * 0.72); c.rotate(-0.12);
      P.fill(c, P.rect(-170, -180, 340, 300, 24), "#f6f3ea", { size: 1, ink: 6 });
      P.fill(c, P.rect(-142, -154, 284, 168, 10), "#17738a", { size: 0.8, ink: 5 });
      P.fill(c, P.circle(60, -90, 30), "#ffc247", { size: 0.4, ink: 4 });
      P.fill(c, P.poly([[-120, 4], [-60, -80], [0, 4]]), "#ff6a3d", { size: 0.5, ink: 4 });
      for (let i = 0; i < 27; i++) P.fill(c, P.rect(-140 + (i % 9) * 32, 34 + ((i / 9) | 0) * 25, 24, 17, 4), "#9fcfd0", { size: 0.2, ink: 2.4 });
      c.restore();
      return { x: 70, w: 800, top: 76, color: "#f6f3ea" };
    },
    // an orbiter climbing away from Earth
    orbit(c, w, h) {
      P.stars(c, w, h, 150);
      const r = 900; const e = P.circle(w * 0.42, h * 0.78 + r, r); e.box = [0, h * 0.76, w, h];
      P.glow(c, w * 0.42, h * 0.85, 420, "#7cf0dc", 0.5);
      P.fill(c, e, "#2f7de0", { light: "#9be8dc", dir: 0.1, size: 1.2, ink: 5 });
      P.scatter(c, 46, [0, h * 0.9, w, h], ["#48b35e", "#fff"], { dir: 0.1, spread: 0.15, len: 110, width: 18, alpha: 0.8 });
      const p = P.curve([[60, h * 0.86], [w * 0.4, h * 0.66], [w * 0.68, h * 0.42], [w * 0.81, h * 0.3]]);
      c.save(); c.strokeStyle = "#ffc247"; c.lineWidth = 7; c.setLineDash([4, 22]); c.lineCap = "round"; c.stroke(p); c.restore();
      c.save(); c.translate(w * 0.84, h * 0.25); c.rotate(0.82); P.rocket(c, 0, 90, 1.15, "#f6f3ea", "#ff6a3d"); c.restore();
      return { x: 70, w: 690, top: 74, color: "#f6f3ea" };
    },
    // Hopper kept a clock that ran backwards
    clock(c, w, h) {
      const x = w - 262, y = h / 2, r = 198;
      P.fill(c, P.circle(x, y, r + 24), "#17738a", { size: 1, ink: 6 });
      P.fill(c, P.circle(x, y, r), "#f6f3ea", { size: 1, ink: 6, vary: 0.03 });
      c.fillStyle = P.INK; c.font = `700 46px "Familjen Grotesk", sans-serif`; c.textAlign = "center";
      for (let i = 1; i <= 12; i++) { const a = -Math.PI / 2 - (i / 12) * Math.PI * 2; c.fillText(String(i), x + Math.cos(a) * 156, y + Math.sin(a) * 156 + 16); }
      c.textAlign = "left";
      P.line(c, P.poly([[x, y], [x - 70, y - 66]], false), P.INK, 16); P.line(c, P.poly([[x, y], [x + 96, y - 84]], false), P.INK, 10);
      P.line(c, P.poly([[x, y], [x + 14, y + 130]], false), "#f0527a", 6); P.fill(c, P.circle(x, y, 15), "#ff6a3d", { size: 0.3, ink: 5 });
      return { x: 70, w: 560, color: "#10263a" };
    },
    // a month of days, most of them in flower
    days(c, w, h) {
      const cols = ["#ffc247", "#ff6a3d", "#f59ac0", "#9be8dc", "#f6f3ea"];
      for (let i = 0; i < 28; i++) {
        const x = 116 + (i % 14) * 68.5, y = h - 200 + ((i / 14) | 0) * 100;
        P.fill(c, P.rect(x - 28, y - 40, 56, 80, 8), "#7a2150", { size: 0.5, ink: 4 });
        if (P.rnd() > 0.22) { const q = cols[(P.rnd() * 5) | 0]; for (let k = 0; k < 5; k++) P.fill(c, P.circle(x + Math.cos(k * 1.257) * 13, y + Math.sin(k * 1.257) * 13, 9), q, { size: 0.25, ink: 2 }); P.fill(c, P.circle(x, y, 6), P.INK, { size: 0.2, ink: 0 }); }
      }
      return { x: 86, w: w - 172, top: 84, color: "#fff4e2" };
    },
  };

  // turns a colour drawing into a two-ink print: dark green where it's dark, parchment where it's light
  function etch(c, w, h) {
    const d = c.getImageData(0, 0, w, h), px = d.data, A = [6, 26, 22], B = [236, 228, 208];
    for (let i = 0; i < px.length; i += 4) {
      const l = Math.pow((px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255, 0.85);
      for (let k = 0; k < 3; k++) px[i + k] = A[k] + (B[k] - A[k]) * l;
    }
    c.putImageData(d, 0, 0);
  }

  function posterArt(q, i) {
    return paint(1120, 840, (c, w, h) => {
      P.fill(c, P.rect(0, 0, w, h), q.bg, { size: 1.9, vary: 0.035, ink: 0, dir: i % 2 ? 0.5 : -0.5 });
      const b = (motifs[q.motif] || motifs.days)(c, w, h);
      etch(c, w, h);
      let size = 88, lines, lh;
      do { size -= 2; c.font = `${size}px "IM Fell English", Georgia, serif`; lines = wrapText(c, q.text, b.w); lh = size * 1.08; }
      while (lines.length * lh > (b.top ? h * 0.46 : h * 0.68) && size > 34);
      const by = 33, total = lines.length * lh + 30 + by;
      let y = b.top ? b.top + size * 0.8 : (h - total) / 2 + size * 0.8;
      c.fillStyle = b.color === "#10263a" ? "#061513" : "#ece4d0";
      lines.forEach((l) => { c.fillText(l, b.x, y); y += lh; });
      c.font = `500 ${by}px "Familjen Grotesk", "Segoe UI", sans-serif`;
      wrapText(c, q.by, b.w).forEach((l, n) => c.fillText(l, b.x, y + 4 + n * 38));
    }, 60 + i);
  }

  function hullPlate(c, x, y, w, h, col) {
    P.fill(c, P.rect(x, y, w, h, 10), col, { dir: 1.5, size: 1.3, vary: 0.035, ink: 4 });
    c.fillStyle = P.INK; c.globalAlpha = 0.6;
    for (let i = x + 16; i < x + w - 8; i += 46) [y + 13, y + h - 13].forEach((q) => { c.beginPath(); c.arc(i, q, 3.4, 0, 7); c.fill(); });
    c.globalAlpha = 1;
  }

  function wallArt(seg) {
    const k = 276;
    return paint(2048, Math.round(HALL.h * k), (c, w, h) => {
      const y = (v) => h - v * k;
      const ship = () => {
        for (let i = 0; i < 5; i++) { const x = i * (w / 5), W = w / 5; hullPlate(c, x, y(3.4), W, 0.75 * k, "#1b4a43"); hullPlate(c, x, y(2.65), W, 1.75 * k, i % 2 ? "#123631" : "#163f39"); hullPlate(c, x, y(0.9), W, 0.9 * k, "#0b2320"); }
        [["#d98a63", 3.06], ["#c2a46a", 2.96], ["#06120f", 2.86]].forEach(([q, v]) => P.fill(c, P.rect(-10, y(v), w + 20, 13), q, { dir: 0, size: 0.6, ink: 3 }));
        for (let i = 0; i < 5; i++) P.fill(c, P.rect(i * (w / 5) + 190, y(3.12), 26, 88, 4), "#061513", { size: 0.4, ink: 4 });
        P.fill(c, P.rect(-10, y(0.94), w + 20, 18), "#e2cd9a", { dir: 0, size: 0.6, ink: 4 });
      };
      const home = (x1) => {
        const edge = [[-20, -20]]; for (let i = 0; i <= 12; i++) edge.push([x1 + (i % 2 ? 46 : -30) + P.between(-18, 18), (h * i) / 12]);
        edge.push([-20, h + 20]);
        const area = x1 > w ? P.rect(-20, -20, w + 40, h + 40) : P.poly(edge);
        c.save(); c.clip(area);
        for (let x = 0; x < w; x += w / 4) { // stone slabs in brass frames
          P.malachite(c, x, y(3.15), w / 4, 2.05 * k, { band: 6 });
          P.line(c, P.rect(x + 3, y(3.15), w / 4 - 6, 2.05 * k), "#c2a46a", 7);
        }
        P.fill(c, P.rect(-10, y(3.6), w + 20, 0.42 * k), "#8a7041", { dir: 0, size: 1.2, ink: 4 });
        P.fill(c, P.rect(-10, y(1.02), w + 20, 1.1 * k), "#0b2320", { dir: 1.5, size: 1.4, ink: 4 });
        for (let x = 20; x < w; x += 170) P.fill(c, P.rect(x, y(0.86), 140, 0.62 * k, 6), "#123631", { dir: 1.5, size: 1, ink: 4 });
        P.fill(c, P.rect(-10, y(1.08), w + 20, 24), "#c2a46a", { dir: 0, size: 0.6, ink: 4 });
        P.fill(c, P.rect(-10, y(0.14), w + 20, 44), "#061513", { dir: 0, size: 0.8, ink: 4 });
        c.restore();
        if (x1 <= w) P.line(c, P.poly(edge.slice(1, -1), false), P.INK, 5);
      };
      if (seg === 0) home(w * 2);
      if (seg === 1) { ship(); home(w * clamp(splitAt() / (HALL.len / 3) - 1, 0.1, 0.9)); }
      if (seg === 2) ship();
      const g = c.createLinearGradient(0, 0, 0, h); // soft corners
      g.addColorStop(0, "rgba(3,12,10,.5)"); g.addColorStop(0.16, "rgba(3,12,10,0)"); g.addColorStop(0.75, "rgba(3,12,10,0)"); g.addColorStop(1, "rgba(3,12,10,.5)");
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    }, 30 + seg);
  }

  // the house turns into a ship halfway between two posters
  const splitAt = () => HALL.first + HALL.gap * (Math.ceil(quotes.length / 2) - 0.5);

  async function buildHall() {
    const seg = HALL.len / 3, split = splitAt(), gw = new T.PlaneGeometry(seg, HALL.h);
    for (let i = 0; i < 3; i++) {
      const art = wallArt(i); await frame();
      const z = -(i + 0.5) * seg;
      add(hall, gw, mat(tex(art)), -HALL.w / 2, HALL.h / 2, z, Math.PI / 2);
      add(hall, gw, mat(tex(art, { repeat: [-1, 1], offset: [1, 0] })), HALL.w / 2, HALL.h / 2, z, -Math.PI / 2);
    }
    const floorA = paint(1024, 1024, (c, w) => { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) P.fill(c, P.rect(i * w / 4, j * w / 4, w / 4, w / 4), (i + j) % 2 ? "#061513" : "#cfc5ab", { dir: (i + j) % 2 ? 0.4 : -0.4, size: 1.2, vary: 0.04, ink: 4 }); }, 41);
    const floorB = paint(1024, 1024, (c, w) => {
      P.fill(c, P.rect(0, 0, w, w), "#0b2320", { dir: 1.5, size: 1.4, vary: 0.04, ink: 0 });
      for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) P.fill(c, P.rect(i * 128 + 16, j * 256 + 22, 96, 210, 30), "#061513", { dir: 1.5, size: 0.9, ink: 4 });
    }, 42);
    const ceilA = paint(1024, 1024, (c, w) => { P.fill(c, P.rect(0, 0, w, w), "#061513", { dir: 0, size: 1.5, vary: 0.04, ink: 0 }); for (let i = 0; i < 3; i++) P.fill(c, P.rect(-9, i * 341 + 120, w + 20, 88), "#8a7041", { dir: 0, size: 1.1, ink: 5 }); }, 43);
    const ceilB = paint(1024, 1024, (c, w) => {
      P.fill(c, P.rect(0, 0, w, w), "#123631", { dir: 1.5, size: 1.5, vary: 0.04, ink: 0 });
      P.fill(c, P.rect(w * 0.36, -9, w * 0.28, w + 20), "#061513", { dir: 1.5, size: 1, ink: 5 });
      P.fill(c, P.rect(w * 0.42, 60, w * 0.16, w - 120, 50), "#f3ead2", { dir: 1.5, size: 1, vary: 0.02, ink: 5 });
      [0.1, 0.17, 0.24, 0.76, 0.84].forEach((x, i) => P.fill(c, P.rect(w * x, -9, 36, w + 20), ["#d98a63", "#c2a46a", "#2a6358", "#a8dcc4", "#2a6358"][i], { dir: 1.5, size: 0.8, ink: 4 }));
    }, 44);
    const strip = (art, z0, z1, y, up) => {
      const l = z1 - z0;
      add(hall, new T.PlaneGeometry(HALL.w, l), mat(tex(art, { repeat: [1, l / HALL.w] })), 0, y, -(z0 + l / 2), 0, up ? -Math.PI / 2 : Math.PI / 2);
    };
    strip(floorA, 0, split, 0, true); strip(floorB, split, HALL.len, 0, true);
    strip(ceilA, 0, split, HALL.h, false); strip(ceilB, split, HALL.len, HALL.h, false);
    await frame();

    // bulkhead ribs: hull frames you step through
    const rib = new T.Shape(box(HALL.w + 0.02, HALL.h).getPoints());
    rib.holes.push(roundRect(new T.Path(), HALL.w - 0.5, HALL.h - 0.36, 0.5, 0, HALL.h / 2 - 0.02));
    const ribGeo = new T.ExtrudeGeometry(rib, { depth: 0.2, bevelEnabled: false, curveSegments: 14 });
    const ink = new T.Shape(box(HALL.w + 0.02, HALL.h).getPoints());
    ink.holes.push(roundRect(new T.Path(), HALL.w - 0.54, HALL.h - 0.4, 0.5, 0, HALL.h / 2 - 0.02));
    const inkGeo = new T.ExtrudeGeometry(ink, { depth: 0.02, bevelEnabled: false, curveSegments: 14 });
    [split, split + HALL.gap, split + HALL.gap * 3].forEach((z, i) => {
      add(hall, ribGeo, [flatMat(["#c2a46a", "#2a6358", "#d98a63"][i]), flatMat(["#8a7041", "#123631", "#a95c3e"][i])], 0, 0, -z - 0.2);
      add(hall, inkGeo, flatMat(P.INK), 0, 0, -z - 0.19); add(hall, inkGeo, flatMat(P.INK), 0, 0, -z - 0.04);
    });

    // lamps
    const halo = tex(paint(256, 256, (c) => P.glow(c, 128, 128, 128, "#ffe19a", 0.85)));
    const haloMat = new T.MeshBasicMaterial({ map: halo, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
    for (let z = 1.9; z < split - 0.5; z += 2.9) {
      add(hall, new T.CylinderGeometry(0.012, 0.012, 0.5, 6), flatMat(P.INK), 0, HALL.h - 0.25, -z);
      add(hall, new T.CylinderGeometry(0.09, 0.27, 0.2, 24, 1, true), flatMat("#8a7041", { side: T.DoubleSide }), 0, HALL.h - 0.58, -z);
      add(hall, new T.CylinderGeometry(0.1, 0.1, 0.04, 20), flatMat("#fff4cf"), 0, HALL.h - 0.67, -z);
      const g = add(hall, new T.PlaneGeometry(1.9, 1.9), haloMat, 0, HALL.h - 0.66, -z); g.userData.face = true;
    }

    // posters, alternating sides
    const frames = ["#c2a46a", "#8a7041", "#c2a46a", "#e2cd9a"];
    const poolGeo = new T.PlaneGeometry(3, 2.7), poolMat = new T.MeshBasicMaterial({ map: halo, transparent: true, opacity: 0.5, depthWrite: false, blending: T.AdditiveBlending });
    for (let i = 0; i < quotes.length; i++) {
      const side = i % 2 ? 1 : -1, z = -(HALL.first + i * HALL.gap), x = side * (HALL.w / 2);
      const g = new T.Group();
      g.position.set(x, 1.78, z); g.rotation.y = -side * Math.PI / 2;
      add(g, poolGeo, poolMat, 0, 0.3, 0.01);
      add(g, new T.BoxGeometry(1.97, 1.52, 0.05), flatMat(P.INK), 0, 0, 0.03);
      add(g, new T.BoxGeometry(1.92, 1.47, 0.09), flatMat(frames[i % 4]), 0, 0, 0.05);
      const art = add(g, new T.PlaneGeometry(1.76, 1.32), mat(tex(posterArt(quotes[i], i))), 0, 0, 0.098);
      add(g, new T.BoxGeometry(0.6, 0.05, 0.16), flatMat("#b08a4e"), 0, 0.83, 0.14);
      art.userData.poster = i;
      posters.push({ z, side, mesh: art });
      hall.add(g);
      await frame();
    }
    scene.add(hall);
  }

  // ============================================================
  // 3. THE COCKPIT — one window per section
  // ============================================================
  const cabin = new T.Group(), windows = [];

  // Each console screen shows something true about its section.
  const screens = {
    about(c, w, h, A, B) { // where home is
      c.beginPath(); for (let i = 0; i < 4; i++) { c.moveTo(250 + 46 * (i + 1), h / 2); c.arc(250, h / 2, 46 * (i + 1), 0, 7); } c.stroke();
      c.beginPath(); c.moveTo(60, h / 2); c.lineTo(440, h / 2); c.moveTo(250, 20); c.lineTo(250, h - 20); c.stroke();
      P.fill(c, P.circle(302, h / 2 - 48, 13), A, { size: 0.3, ink: 0 }); B("11.02° N", 520, 130); B("76.96° E", 520, 214); B("Coimbatore, India", 520, 284, 1);
    },
    skills(c, w, h, A, B) {
      const q = [[90, 250], [190, 110], [300, 210], [400, 80], [470, 240]];
      c.beginPath(); q.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.moveTo(...q[1]); c.lineTo(...q[3]); c.stroke();
      q.forEach((p, i) => P.fill(c, P.circle(...p, i === 3 ? 17 : 11), i === 3 ? A : "#a8dcc4", { size: 0.3, ink: 0 }));
      B("Python, C++, SQL", 540, 146); B("RAG, LangGraph, FastAPI", 540, 214, 1);
    },
    experience(c, w, h, A, B) { // signals from the car
      [["wheel speed", 78], ["IMU", 178], ["brake pressure", 278]].forEach(([t, y], r) => {
        c.beginPath(); for (let x = 60; x < 640; x += 4) { const v = r === 0 ? Math.sign(Math.sin(x * 0.07)) * 24 : r === 1 ? Math.sin(x * 0.05) * 16 + Math.sin(x * 0.19) * 12 : 26 - 52 * Math.pow(Math.abs(Math.sin(x * 0.011)), 6); x === 60 ? c.moveTo(x, y + v) : c.lineTo(x, y + v); }
        c.strokeStyle = ["#ffc247", "#a8dcc4", "#ece4d0"][r]; c.stroke(); B(t, 690, y + 12, 1);
      });
    },
    projects(c, w, h, A, B) { // six builds, three still going
      for (let i = 0; i < 6; i++) { const x = 70 + i * 96, done = i > 2; c.strokeRect(x, 70, 62, 200); c.fillStyle = done ? "#a8dcc4" : A; const f = done ? 188 : 110; c.fillRect(x + 6, 264 - f, 50, f); }
      B("6 builds", 700, 148); B("3 in progress", 700, 220, 1);
    },
    contact(c, w, h, A, B) {
      c.beginPath(); for (let x = 70; x < 620; x += 3) { const v = Math.sin(x * 0.09) * 92 * Math.exp(-Math.pow((x - 345) / 130, 2)); x === 70 ? c.moveTo(x, 172 + v) : c.lineTo(x, 172 + v); } c.stroke();
      B("channel open", 690, 148); B("say hello", 690, 220, 1);
    },
  };

  function consoleArt(name, i) {
    return paint(1440, 560, (c, w, h) => {
      P.fill(c, P.rect(0, 0, w, h), "#0b2320", { dir: 0, size: 1.5, vary: 0.04, ink: 0 });
      P.line(c, P.rect(4, 4, w - 8, h - 8), P.INK, 8);
      P.fill(c, P.rect(90, 46, 1260, 376, 46), "#8a7041", { size: 1, ink: 7 });
      P.fill(c, P.rect(116, 70, 1208, 328, 32), "#04100d", { size: 1.4, vary: 0.02, ink: 5 });
      c.save(); c.translate(116, 62); c.beginPath(); c.rect(8, 12, 1192, 320); c.clip();
      c.strokeStyle = "rgba(155,232,220,.13)"; c.lineWidth = 2; c.beginPath(); for (let x = 0; x < 1208; x += 54) { c.moveTo(x, 0); c.lineTo(x, 340); } for (let y = 20; y < 340; y += 54) { c.moveTo(0, y); c.lineTo(1208, y); } c.stroke();
      c.strokeStyle = "#a8dcc4"; c.lineWidth = 5; c.lineJoin = c.lineCap = "round";
      const B = (t, x, y, kind = 0) => { c.fillStyle = kind === 1 ? "#a8dcc4" : "#e2cd9a"; c.font = kind === 1 ? '500 46px "Familjen Grotesk", sans-serif' : `700 ${kind === 2 ? 48 : 76}px "Familjen Grotesk", sans-serif`; c.textAlign = kind === 2 ? "center" : "left"; c.fillText(t, x, y); c.textAlign = "left"; };
      screens[name](c, 1208, 344, "#d98a63", B);
      c.restore();
      for (let k = 0; k < 11; k++) { // knobs, switches, buttons
        const x = 150 + k * 114, y = 488, t = (k + i) % 4;
        if (t === 0) { P.fill(c, P.circle(x, y, 34), "#061513", { size: 0.6, ink: 6 }); const a = P.between(-2.6, -0.5); P.line(c, P.poly([[x, y], [x + Math.cos(a) * 27, y + Math.sin(a) * 27]], false), "#e2cd9a", 8); }
        if (t === 1) { P.fill(c, P.rect(x - 18, y - 34, 36, 68, 16), "#ece4d0", { size: 0.5, ink: 6 }); P.fill(c, P.circle(x, y + (P.rnd() > 0.5 ? 15 : -15), 13), "#10263a", { size: 0.3, ink: 0 }); }
        if (t === 2) P.fill(c, P.rect(x - 34, y - 25, 68, 50, 10), ["#c2a46a", "#d98a63", "#2a6358"][k % 3], { size: 0.5, ink: 6 });
        if (t === 3) { P.glow(c, x, y, 44, "#ffc247", 0.9); P.fill(c, P.circle(x, y, 15), "#e2cd9a", { size: 0.3, ink: 5 }); }
      }
    }, 80 + i);
  }

  // Looks *through* the glass: each layer sits further away, so the
  // view shifts as you move — without any geometry outside the ship.
  const glass = {
    vertexShader: "varying vec3 p; varying vec3 d; void main(){ vec3 c=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz; p=position; d=position-c; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `
      varying vec3 p; varying vec3 d;
      uniform sampler2D a0; uniform sampler2D a1; uniform sampler2D a2; uniform sampler2D a3;
      uniform vec2 size; uniform float t; uniform float lit; uniform vec2 look;
      vec4 at(sampler2D m, float depth, vec2 o){
        vec2 q = p.xy + d.xy / max(-d.z, .001) * depth + o * depth;
        return texture2D(m, clamp(.5 + q / (size * 1.1 * (1. + depth / 5.4)), .003, .997));
      }
      vec3 over(vec3 c, vec4 k){ return mix(c, k.rgb, k.a); }
      void main(){
        vec3 c = at(a0, 5., look).rgb;
        c = over(c, at(a1, 3.2, look + vec2(sin(t * .08) * .012, 0.)));
        c = over(c, at(a2, 1.6, look));
        c = over(c, at(a3, .55, look));
        vec2 e = abs(p.xy) / (size * .5);
        c *= 1. - .28 * smoothstep(.72, 1.05, max(e.x, e.y));
        float g = p.x * .5 + p.y - .62; // one soft reflection across the glass
        c += .05 * smoothstep(.0, .02, g) * smoothstep(.34, .32, g);
        gl_FragColor = vec4(mix(c * .62 + vec3(.01, .05, .04), c, lit), 1.);
      }`,
  };

  // a strip of console, narrower at the front than at the back
  function deskGeo(r0, y0, r1, y1) {
    const g = new T.PlaneGeometry(1, 1, 16, 6), p = g.attributes.position, k = Math.tan(CAB.step / 2);
    for (let i = 0; i < p.count; i++) { const u = p.getX(i), v = p.getY(i) + 0.5, r = lerp(r1, r0, v); p.setXYZ(i, u * 2 * r * k, lerp(y1, y0, v), CAB.r - r); }
    return g;
  }

  async function buildCabin() {
    cabin.position.set(0, 0, CAB.z);
    scene.add(cabin);
    const W = 2 * CAB.r * Math.tan(CAB.step / 2), H = CAB.h, k = 380;
    const plate = box(W, H); plate.holes.push(roundRect(new T.Path(), WIN.w, WIN.h, WIN.r, 0, WIN.y));
    const plateGeo = shapeGeo(plate, -W / 2, 0, W, H, 24);
    const hullArt = (n) => paint(Math.round(W * k), Math.round(H * k), (c, w, h) => {
      const y = (v) => h - v * k;
      P.malachite(c, 0, 0, w, h, { band: 8, cx: w / 2, cy: h * 0.53 });
      P.line(c, P.rect(w / 2 - 1.66 * k, y(WIN.y + 1.29), 3.32 * k, 2.58 * k, 0.74 * k), "#8a7041", 6);
      P.line(c, P.poly([[0, 0], [0, h]], false), P.INK, 12); P.line(c, P.poly([[w, 0], [w, h]], false), P.INK, 12);
      P.fill(c, P.rect(-9, -9, w + 20, 0.34 * k), "#8a7041", { dir: 0, size: 1.2, ink: 6 });
      for (let i = 0; i < 9; i++) P.fill(c, P.rect(70 + i * ((w - 140) / 9) + 14, 0.09 * k, 66, 0.14 * k, 10), i === (n * 2) % 9 ? "#d98a63" : i % 3 ? "#2a6358" : "#c2a46a", { size: 0.5, ink: 4 });
      c.fillStyle = P.INK; c.globalAlpha = 0.6; for (let v = 0.5; v < 3.2; v += 0.19) [26, w - 26].forEach((x) => { c.beginPath(); c.arc(x, y(v), 5, 0, 7); c.fill(); }); c.globalAlpha = 1;
    }, 70 + n);
    const hulls = [mat(tex(hullArt(1))), mat(tex(hullArt(2)))];
    const glassGeo = shapeGeo(roundRect(new T.Shape(), WIN.w, WIN.h, WIN.r), -WIN.w / 2, -WIN.h / 2, WIN.w, WIN.h);
    const rim = ringGeo(WIN.w, WIN.h, WIN.r, 0.12, 0.07), rimInk = ringGeo(WIN.w + 0.02, WIN.h + 0.02, WIN.r, 0.128, 0.05), inner = ringGeo(WIN.w - 0.03, WIN.h - 0.03, WIN.r, 0.02, 0.085);
    const reveal = new T.ExtrudeGeometry(roundRect(new T.Shape(), WIN.w, WIN.h, WIN.r), { depth: 0.2, bevelEnabled: false, curveSegments: 20 });
    const rimMat = [flatMat("#c2a46a"), flatMat("#8a7041")], inkMat = flatMat(P.INK);
    const ledge = deskGeo(CAB.r, 0.8, 4.5, 0.8), desk = deskGeo(4.5, 0.8, 3.8, 0.16), kick = deskGeo(3.8, 0.16, 3.95, 0);

    for (let n = 0; n < links.length; n++) {
      const i = (start + (n % 2 ? (n + 1) / 2 : -n / 2) + links.length) % links.length; // nearest first
      const name = links[i].dataset.world, a = yawOf(i), g = new T.Group();
      g.position.set(-Math.sin(a) * CAB.r, 0, -Math.cos(a) * CAB.r); g.rotation.y = a;
      cabin.add(g);
      add(g, plateGeo, hulls[i % 2]);
      const u = { size: { value: new T.Vector2(WIN.w, WIN.h) }, t: { value: 0 }, lit: { value: 0 }, look: { value: new T.Vector2() } };
      for (let l = 0; l < 4; l++) { const c = document.createElement("canvas"); c.width = 1024; c.height = 768; const x = tex(P.drawLayer(name, l, c)); x.wrapS = x.wrapT = T.ClampToEdgeWrapping; u["a" + l] = { value: x }; await frame(); }
      const pane = add(g, glassGeo, new T.ShaderMaterial({ ...glass, uniforms: u }), 0, WIN.y, -0.19);
      add(g, reveal, [flatMat("#000", { visible: false }), flatMat("#061513", { side: T.BackSide })], 0, WIN.y, -0.2);
      add(g, rimInk, inkMat, 0, WIN.y, 0); add(g, rim, rimMat, 0, WIN.y, 0.005); add(g, inner, inkMat, 0, WIN.y, 0);
      add(g, ledge, flatMat("#123631")); add(g, desk, mat(tex(consoleArt(name, i)))); add(g, kick, flatMat("#061513"));
      pane.userData.window = i;
      windows[i] = { group: g, pane, u, anchor: new T.Object3D() };
      windows[i].anchor.position.set(0, WIN.y, 0.1); g.add(windows[i].anchor);
      await frame();
    }

    // plain hull wherever the curve has no window (up to three either side of the middle)
    const blank = shapeGeo(box(W, H), -W / 2, 0, W, H);
    for (let i = -3; i <= 3; i++) {
      if (Math.abs(i) <= mid) continue;
      const a = -i * CAB.step;
      add(cabin, blank, hulls[0], -Math.sin(a) * CAB.r, 0, -Math.cos(a) * CAB.r, a);
    }

    // back wall with the hatch you came in through
    const bw = 2 * (CAB.r / Math.cos(CAB.step / 2)) * Math.sin(40 * RAD) + 0.1, back = box(bw, H);
    back.holes.push(roundRect(new T.Path(), 2.5, 2.9, 0.6, 0, 1.46));
    const hatch = ringGeo(2.5, 2.9, 0.6, 0.16, 0.16);
    add(cabin, shapeGeo(back, -bw / 2, 0, bw, H), hulls[0], 0, 0, 4.07, Math.PI);
    add(cabin, shapeGeo(back, -bw / 2, 0, bw, H), hulls[1], 0, 0, 4.09);
    add(cabin, hatch, [flatMat("#c2a46a"), flatMat("#8a7041")], 0, 1.46, 4.0);

    const top = paint(1024, 1024, (c, w) => {
      P.fill(c, P.circle(512, 512, 512), "#123631", { size: 1.8, vary: 0.03, ink: 0 });
      for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283 + 0.35; P.line(c, P.poly([[512 + Math.cos(a) * 180, 512 + Math.sin(a) * 180], [512 + Math.cos(a) * 520, 512 + Math.sin(a) * 520]], false), "#8a7041", 8); }
      P.fill(c, P.circle(512, 512, 180), "#061513", { ink: 8 }); P.fill(c, P.circle(512, 512, 130), "#fff4cf", { vary: 0.02, ink: 6 });
    }, 90);
    const floor = paint(1024, 1024, (c) => { P.fill(c, P.circle(512, 512, 512), "#0b2320", { size: 1.6, vary: 0.04, ink: 0 }); [480, 380, 280].forEach((r) => P.line(c, P.circle(512, 512, r), "#061513", 12)); }, 91);
    add(cabin, new T.CircleGeometry(5.5, 48), mat(tex(top)), 0, H, 0, 0, Math.PI / 2);
    add(cabin, new T.CircleGeometry(5.5, 48), mat(tex(floor)), 0, 0, 0, 0, -Math.PI / 2);

    // things a student leaves on a dashboard
    const pastels = paint(384, 512, (c) => {
      ["#f0527a", "#ffc247", "#2f7de0", "#48b35e", "#d98a63"].forEach((q, i) => { c.save(); c.translate(110 + i * 42, 300); c.rotate((i - 2) * 0.13); P.fill(c, P.rect(-18, -220 + (i % 2) * 46, 36, 270, 9), q, { size: 0.6, ink: 6 }); P.fill(c, P.rect(-18, -110 + (i % 2) * 20, 36, 170), "#f6f3ea", { size: 0.5, ink: 6 }); c.restore(); });
      P.fill(c, P.poly([[70, 260], [314, 260], [292, 504], [92, 504]]), "#2a6358", { size: 0.9, ink: 8 });
      P.line(c, P.curve([[88, 380], [140, 350], [192, 400], [244, 350], [300, 384]]), "#ffc247", 12);
    }, 95);
    const cactus = paint(384, 512, (c) => {
      P.fill(c, P.rect(142, 60, 100, 300, 50), "#2f9a68", { dir: 1.5, size: 0.9, ink: 8, light: "#8fd062" });
      P.fill(c, P.curve([[150, 250], [70, 240], [58, 150], [92, 140], [104, 200], [150, 206]], true), "#2f9a68", { size: 0.7, ink: 8 });
      P.fill(c, P.curve([[236, 210], [310, 200], [318, 110], [286, 104], [276, 160], [236, 166]], true), "#2f9a68", { size: 0.7, ink: 8 });
      P.scatter(c, 60, [150, 80, 234, 330], ["#f6f3ea"], { len: 12, width: 4, spread: 1.5 });
      P.fill(c, P.circle(192, 58, 28), "#ece4d0", { size: 0.4, ink: 7 });
      P.fill(c, P.poly([[96, 340], [288, 340], [264, 504], [120, 504]]), "#d98a63", { size: 0.9, ink: 8 });
    }, 96);
    [[pastels, start + 0.5], [cactus, start - 0.5], [pastels, start - 2.5], [cactus, start + 2.5]].forEach(([art, i], n) => {
      const a = yawOf(i), r = 4.72;
      add(cabin, new T.PlaneGeometry(0.42, 0.56), mat(tex(art), { transparent: true }), -Math.sin(a) * r, 0.8 + 0.27, -Math.cos(a) * r, a);
    });
  }

  // ============================================================
  // CAMERA + CONTROLS
  // ============================================================
  let state = "door", busy = false, ready = {}, idx = start < 0 ? 2 : start;
  const look = { yaw: 0, pitch: 0, yawT: 0, pitchT: 0 }; // where you're facing
  const walk = { s: 0, t: 0 };                          // 0 = just inside, 1 = the hatch
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  const view = { x: 0, y: 3.05, z: 9, fov: 42 };         // used while tweening between places
  const zAt = (s) => lerp(-1.1, -(HALL.len - 1.2), s), sAt = (z) => (z + 1.1) / (-(HALL.len - 1.2) + 1.1);

  // field of view that fits `width` metres at `dist`, never below `min`
  const fit = (width, dist, min) => Math.max(min, (2 * Math.atan(width / 2 / dist / cam.aspect)) / RAD);
  const doorFov = () => Math.min(66, fit(4.1, 9, 42));
  const cabinFov = () => Math.min(74, fit(3.5, 5.6, 36));

  function setState(s) {
    state = s;
    body.dataset.state = s;
    outside.visible = s === "door" || s === "opening" || (s === "hall");
    $("[data-stories]").inert = false;
    const hidden = { door: s !== "door", hall: s !== "hall", cockpit: s !== "cockpit" };
    $$("[data-for]").forEach((el) => { el.inert = hidden[el.dataset.for]; });
    if (s === "cockpit") mark();
  }

  function mark() {
    tabs.forEach((b, i) => (i === idx ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
    $$("[data-turn]").forEach((b) => (b.disabled = !links[idx + +b.dataset.turn])); // no window that way
    tabs[idx].scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" });
    try { history.replaceState(null, "", "#" + links[idx].dataset.world); } catch (e) { /* file:// in some browsers */ }
  }

  function face(i) {
    idx = clamp(i, 0, links.length - 1);
    look.yawT = yawOf(idx); look.pitchT = 0;
    if (still) { look.yaw = look.yawT; }
    mark();
  }

  async function openDoor() {
    if (busy || state !== "door") return;
    if (!ready.hall) { enterBtn.dataset.loading = ""; $("span", enterBtn).textContent = "Unlocking…"; await ready.hallP; }
    busy = true;
    const inside = { x: 0, y: 1.62, z: zAt(0), fov: 62 };
    if (still) {
      await cut(() => { leaves.forEach((l) => (l.rotation.y = l.userData.dir * 1.75)); Object.assign(view, inside); setState("hall"); }, "#123631");
    } else {
      setState("opening");
      const from = { ...view, fov: doorFov() }, swing = tween(2100, (t) => leaves.forEach((l) => (l.rotation.y = l.userData.dir * 1.75 * t)));
      await tween(3600, (t) => { const q = Math.pow(t, 1.25); ["x", "z", "fov"].forEach((k) => (view[k] = lerp(from[k], inside[k], q))); view.y = lerp(from.y, inside.y, Math.min(1, t * 1.5)); });
      await swing;
      setState("hall");
    }
    walk.s = walk.t = 0; look.yaw = look.yawT = look.pitch = look.pitchT = 0;
    busy = false;
    $("[data-hall-hint]").classList.add("show");
  }

  async function toCockpit(i = idx, direct = false) {
    if (busy) return;
    busy = true;
    idx = i;
    if (!ready.cabin) { veil.style.background = "#061513"; veil.classList.add("on"); await ready.cabinP; }
    const land = () => { look.yaw = look.yawT = yawOf(idx); look.pitch = look.pitchT = 0; setState("cockpit"); };
    if (still || direct || state === "door") await cut(land);
    else {
      const y0 = look.yaw, p0 = look.pitch, z0 = cam.position.z, x0 = cam.position.x, f0 = cam.fov;
      setState("boarding");
      idx = start; // you walk in facing the middle window
      const end = cockpitPos(0);
      const near = Math.round(y0 / (2 * Math.PI)) * 2 * Math.PI;
      await tween(2600 + 900 * clamp((z0 - CAB.z) / HALL.len, 0, 1), (t) => {
        look.yaw = look.yawT = lerp(y0, near, Math.min(1, t * 2)); look.pitch = look.pitchT = lerp(p0, 0, t);
        view.x = lerp(x0, 0, Math.min(1, t * 2)); view.y = lerp(1.62, end.y, t); view.z = lerp(z0, end.z, t); view.fov = lerp(f0, cabinFov(), t);
      });
      look.yaw = look.yawT = 0;
      land();
      if (i !== start) face(i);
    }
    busy = false;
  }

  function cockpitPos(yaw) { const b = cam.aspect < 0.8 ? 0.9 : 0.75; return { x: Math.sin(yaw) * b, y: 1.78, z: CAB.z + Math.cos(yaw) * b }; }

  async function toHall() {
    if (busy) return;
    busy = true;
    if (!ready.hall) { veil.style.background = "#061513"; veil.classList.add("on"); await ready.hallP; }
    await cut(() => {
      leaves.forEach((l) => (l.rotation.y = l.userData.dir * 1.75));
      walk.s = walk.t = 0; look.yaw = look.yawT = look.pitch = look.pitchT = 0;
      setState("hall");
      try { history.replaceState(null, "", location.pathname); } catch (e) { /* file:// */ }
    });
    busy = false;
  }

  // fly through the glass, then hand over to the real page
  async function visit(i) {
    const a = links[i];
    if (busy) return;
    if (a.dataset.world === "contact") { location.href = a.href; return; }
    busy = true;
    const go = () => { location.href = a.href; };
    veil.style.background = P.worlds[a.dataset.world].deep;
    if (still) { veil.classList.add("on"); await wait(300); return go(); }
    body.dataset.state = "diving";
    const yaw = yawOf(i), from = { ...cockpitPos(yaw), fov: cam.fov }, d = CAB.r - 0.55;
    const to = { x: -Math.sin(yaw) * d, y: WIN.y, z: CAB.z - Math.cos(yaw) * d };
    state = "diving"; look.yawT = yaw;
    setTimeout(() => veil.classList.add("on"), 620);
    await tween(1050, (t) => { ["x", "y", "z"].forEach((k) => (view[k] = lerp(from[k], to[k], t))); view.fov = lerp(from.fov, 60, t); }, (t) => t * t * t);
    go();
  }
  // coming back with the browser's back button restores a frozen page
  window.addEventListener("pageshow", (e) => { if (e.persisted) { busy = false; veil.classList.remove("on"); setState("cockpit"); } });

  // --- hallway: step from one quote to the next
  const nearest = () => { let b = 0; posters.forEach((p, i) => { if (Math.abs(p.z - zAt(walk.t)) < Math.abs(posters[b].z - zAt(walk.t))) b = i; }); return b; };
  let onQuote = -1;
  function readQuote(i) {
    if (i < 0) { onQuote = -1; look.yawT = 0; look.pitchT = 0; walk.t = 0; return; }
    if (i >= posters.length) { toCockpit(start); return; }
    onQuote = i;
    const p = posters[i], goal = p.side * -Math.PI / 2;
    walk.t = sAt(p.z);
    look.yawT = goal + Math.round((look.yaw - goal) / (2 * Math.PI)) * 2 * Math.PI;
    look.pitchT = 0;
    $("[data-hall-hint]").classList.remove("show");
    if (still) { look.yaw = look.yawT; walk.s = walk.t; }
  }
  const step = (d) => readQuote(onQuote < 0 ? (d > 0 ? (walk.t < 0.02 ? 0 : nearest()) : nearest() - 1) : onQuote + d);

  function advance(ds) {
    $("[data-hall-hint]").classList.remove("show");
    onQuote = -1;
    const t = walk.t + ds;
    walk.t = clamp(t, 0, 1);
    if (t > 1.015) toCockpit(start);
  }

  // --- pointer: drag to look, click to choose
  const ray = new T.Raycaster(), pt = new T.Vector2();
  function pick(e) {
    const b = canvas.getBoundingClientRect();
    pt.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(pt, cam);
    const set = state === "hall" ? posters.map((p) => p.mesh) : state === "cockpit" ? windows.map((w) => w.pane) : state === "door" ? leaves : [];
    const hit = ray.intersectObjects(set, true)[0];
    return hit && hit.object.userData;
  }
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => { if (busy) return; drag = { x: e.clientX, y: e.clientY, moved: 0, yaw: look.yawT, touch: e.pointerType === "touch" }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) { if (e.pointerType === "mouse") canvas.style.cursor = state === "door" ? (pick(e) ? "pointer" : "default") : pick(e) ? "pointer" : "grab"; return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    if (drag.moved < 6 || busy) return;
    canvas.style.cursor = "grabbing";
    const k = (cam.fov * cam.aspect * RAD) / innerWidth * (drag.touch ? 1.5 : 1.15);
    if (state === "hall") {
      onQuote = -1; look.yawT += dx * k * 1.3;
      if (drag.touch) advance(-dy * 0.0011); else look.pitchT = clamp(look.pitchT + dy * k * 0.7, -0.5, 0.5);
      $("[data-hall-hint]").classList.remove("show");
    }
    if (state === "cockpit") look.yawT = clamp(look.yawT + dx * k, yawOf(links.length - 1) - 0.25, yawOf(0) + 0.25);
  });
  const drop = (e) => {
    if (!drag) return;
    const d = drag; drag = null; canvas.style.cursor = "";
    if (state === "cockpit" && d.moved >= 6) {
      const moved = look.yawT - d.yaw; // a decent flick always changes window
      face(Math.abs(moved) > 0.12 ? Math.round(mid - look.yawT / CAB.step - Math.sign(moved) * 0.4) : idx);
      return;
    }
    if (d.moved >= 6 || e.type !== "pointerup") return;
    const u = pick(e);
    if (state === "door" && u) openDoor();
    if (state === "hall" && u) readQuote(u.poster);
    if (state === "cockpit" && u) u.window === idx ? visit(idx) : face(u.window);
  };
  canvas.addEventListener("pointerup", drop); canvas.addEventListener("pointercancel", drop);
  addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = (e.clientY / innerHeight) * 2 - 1; } }, { passive: true });

  let wheelLock = 0;
  addEventListener("wheel", (e) => {
    if (busy || $(".nav-overlay.open")) return;
    const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX, px = d * (e.deltaMode === 1 ? 32 : 1);
    if (state === "door" && px > 8) openDoor();
    else if (state === "hall") advance(clamp(px, -160, 160) * 0.00034);
    else if (state === "cockpit") { const now = performance.now(); if (Math.abs(px) > 12 && now > wheelLock) { wheelLock = now + 620; face(idx + Math.sign(px)); } }
  }, { passive: true });

  addEventListener("keydown", (e) => {
    if (busy || e.altKey || e.ctrlKey || e.metaKey || $(".nav-overlay.open")) return;
    if (e.key === "Enter" && state === "cockpit" && document.activeElement === body) { visit(idx); return; }
    const K = e.key, fwd = K === "ArrowUp" || K === "w", back = K === "ArrowDown" || K === "s", L = K === "ArrowLeft", R = K === "ArrowRight";
    if (!(fwd || back || L || R)) return;
    e.preventDefault();
    if (state === "door" && (fwd || R)) openDoor();
    else if (state === "hall") { if (fwd) advance(0.035); if (back) advance(-0.035); if (L) step(-1); if (R) step(1); }
    else if (state === "cockpit") { if (L) face(idx - 1); if (R) face(idx + 1); }
  });

  enterBtn.addEventListener("click", openDoor);
  $$("[data-skip]").forEach((b) => b.addEventListener("click", () => toCockpit(start, true)));
  $$("[data-step]").forEach((b) => b.addEventListener("click", () => step(+b.dataset.step)));
  $$("[data-turn]").forEach((b) => b.addEventListener("click", () => face(idx + +b.dataset.turn)));
  $$("[data-hall]").forEach((b) => b.addEventListener("click", toHall));
  tabs.forEach((b, i) => b.addEventListener("click", () => face(i)));
  links.forEach((a, i) => {
    a.addEventListener("click", (e) => { if (body.dataset.state === "flat" || e.metaKey || e.ctrlKey || e.shiftKey || a.dataset.world === "contact") return; e.preventDefault(); visit(i); });
  });

  // ---------- frame loop ----------
  const v = new T.Vector3(), bar = $("[data-progress]");
  let last = performance.now();
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
    renderer.setSize(innerWidth, innerHeight, false);
    cam.aspect = innerWidth / innerHeight;
  }
  addEventListener("resize", resize);

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const f = (r) => 1 - Math.exp(-r * dt), m = still ? 0 : 1;
    mouse.sx += (mouse.x - mouse.sx) * f(4); mouse.sy += (mouse.y - mouse.sy) * f(4);
    look.yaw += (look.yawT - look.yaw) * f(state === "cockpit" ? 5.5 : 5); look.pitch += (look.pitchT - look.pitch) * f(5);
    walk.s += (walk.t - walk.s) * f(3.4);
    let yaw = look.yaw, pitch = look.pitch;

    if (state === "door") {
      view.fov = doorFov(); Object.assign(view, { x: mouse.sx * 0.35 * m, y: 3.05 - mouse.sy * 0.12 * m, z: 9 });
      yaw = -mouse.sx * 0.012 * m; pitch = 0;
    } else if (state === "hall") {
      const s = Math.sin(look.yaw);
      view.x = 0.95 * s; view.y = 1.62; view.z = zAt(walk.s) + Math.sin(now * 0.0006) * 0.015 * m;
      view.fov = Math.min(84, fit(2.2, 2.65, lerp(62, 48, s * s)) * (cam.aspect < 1 ? lerp(0.92, 1, s * s) : 1));
      yaw -= mouse.sx * 0.09 * m; pitch -= mouse.sy * 0.04 * m;
      bar.style.transform = `scaleX(${walk.s.toFixed(4)})`;
    } else if (state === "cockpit") {
      Object.assign(view, cockpitPos(look.yaw)); view.fov = cabinFov();
      view.x += Math.cos(look.yaw) * mouse.sx * 0.1 * m; view.z -= Math.sin(look.yaw) * mouse.sx * 0.1 * m; view.y -= mouse.sy * 0.05 * m;
      yaw -= mouse.sx * 0.018 * m; pitch = cam.aspect < 0.8 ? -0.02 : -0.045;
    }
    cam.position.set(view.x, view.y, view.z); cam.rotation.set(pitch, yaw, 0);
    if (cam.fov !== view.fov || cam.userData.a !== cam.aspect) { cam.fov = view.fov; cam.userData.a = cam.aspect; cam.updateProjectionMatrix(); }

    const inHall = state === "hall" || state === "opening" || state === "boarding";
    hall.visible = inHall; cabin.visible = state !== "door";
    if (inHall) hall.children.forEach((c) => { if (c.userData.face) c.rotation.y = Math.atan2(view.x - c.position.x, view.z - c.position.z); });
    if (cabin.visible) {
      cam.updateMatrixWorld();
      windows.forEach((w, i) => {
        if (!w) return;
        const off = Math.abs(look.yaw - yawOf(i)) / CAB.step, on = clamp(1.25 - off * 1.4, 0, 1);
        w.u.t.value = m * now / 1000; w.u.lit.value = state === "cockpit" ? Math.max(0.3, on) : 1;
        w.u.look.value.set(mouse.sx * 0.02 * m, -mouse.sy * 0.012 * m);
        const a = links[i];
        if (state !== "cockpit") { a.style.visibility = "hidden"; return; }
        w.anchor.getWorldPosition(v).project(cam);
        const px = ((2 * Math.atan(WIN.w / 2 / 5.65)) / RAD / cam.fov) * innerHeight; // on-screen window width
        a.style.visibility = off < 0.9 ? "visible" : "hidden"; a.style.opacity = clamp(1.5 - off * 2.4, 0, 1);
        a.style.width = px * 0.86 + "px"; a.style.height = px * 0.665 + "px"; a.style.fontSize = px / 100 + "px";
        a.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px)`;
      });
    }
    renderer.render(scene, cam);
  }

  // ---------- start ----------
  async function boot() {
    // only posters and console screens contain lettering, so the door never waits for fonts
    const fonts = !(document.fonts && document.fonts.load) ? Promise.resolve() : Promise.race([Promise.all(['700 40px "Familjen Grotesk"', '500 40px "Familjen Grotesk"', '40px "IM Fell English"'].map((s) => document.fonts.load(s))), wait(2500)]).catch(() => {});
    resize();
    const goal = links.findIndex((a) => "#" + a.dataset.world === location.hash);
    const inside = goal >= 0 || location.hash === "#cockpit";
    if (inside) { body.dataset.state = "loading"; idx = goal >= 0 ? goal : start; veil.classList.add("on"); }
    let hallDone, cabinDone;
    ready.hallP = new Promise((r) => (hallDone = r)); ready.cabinP = new Promise((r) => (cabinDone = r));
    const A = async () => { await frame(); await wait(80); buildOutside(); /* let the still paint first */ await frame(); }, B = async () => { await fonts; await buildHall(); ready.hall = true; hallDone(); }, C = async () => { await fonts; await buildCabin(); ready.cabin = true; cabinDone(); };
    if (inside) {
      await C();
      look.yaw = look.yawT = yawOf(idx); setState("cockpit"); requestAnimationFrame(tick); await frame(); await frame(); veil.classList.remove("on"); body.classList.add("ready");
      await wait(900); await A(); outside.visible = false; await B();
    } else {
      await A(); setState("door"); requestAnimationFrame(tick); await frame(); await frame(); body.classList.add("ready");
      await B(); await C();
    }
  }
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); location.reload(); });
  boot().catch((err) => { console.error(err); flat(); body.classList.add("ready"); });
})();
