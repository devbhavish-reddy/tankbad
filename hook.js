/* ==========================================================
   Tankbad: the opening, told in four parts.
   0  the screen fills with water behind one giant line, and starts to drain
   1  the number falls from 120 to 20, and the water falls with it
   2  the last of the water becomes 15,200 lights (one for every tanker booked
      in Hyderabad on 30 May 2026) that run out onto the real roads (roads.js)
   3  one route lights up to one gate: the idea
   ========================================================== */
window.TankbadHook = (() => {
'use strict';

const N = 15200, FIELDS = 7;                         // x, y, size, r, g, b, a
const GATE = [17.44304, 78.27659], START = [17.4381, 78.3479];
const KY = 111.32, KX = 111.32 * Math.cos(GATE[0] * Math.PI / 180);          // km per degree
const AT = [0, 3.8, 10.8, 14.6], END = 60;            // when each part starts, in seconds
const FALL = [4.5, 9.7];                             // the number falls between these two moments
const FULL = .86;                                    // how high 120 stands; 20 is a sixth of it
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = v => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };

let box, cv, tag, draw, opts, wc, wx, num, cutLine, beats, segs;
let w = 0, h = 0, dpr = 1, small = false, city = false;
let edges = [], next = [], route = [], routeLen = 0;
const total = N + 900, buf = new Float32Array(total * FIELDS);
const on = new Uint16Array(N), pos = new Float32Array(N), pace = new Float32Array(N), seed = new Float32Array(N);
const nx = new Float32Array(N), ny = new Float32Array(N), sx = new Float32Array(N);
let t = 0, last = 0, raf = 0, seen = true, look = 0, lookTo = 0, clock = 0, beat = -1, level = 0, slosh = 0, shown = '';

/* ---------- roads, in km around the gate ---------- */
function build(R) {
  const node = [], adj = [];
  const STEP = .05;
  for (const [a, b, one, cls, flat] of R.e) {
    const p = []; let la = 0, lo = 0;
    for (let i = 0; i < flat.length; i += 2) { la += flat[i]; lo += flat[i + 1]; p.push([(R.o[1] + lo / 1e5 - GATE[1]) * KX, (R.o[0] + la / 1e5 - GATE[0]) * KY]); }
    let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (len < .004) len = .004;
    // the road cut into even steps, so finding a point on it is a lookup
    const n = Math.max(1, Math.ceil(len / STEP)), xy = new Float32Array((n + 2) * 2);
    let s = 0, k = 1;
    for (let i = 0; i <= n; i++) {
      const want = len * i / n; let d;
      while (k < p.length - 1 && s + (d = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1])) < want) { s += d; k++; }
      d = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]) || 1;
      const f = clamp((want - s) / d, 0, 1);
      xy[i * 2] = p[k - 1][0] + (p[k][0] - p[k - 1][0]) * f; xy[i * 2 + 1] = p[k - 1][1] + (p[k][1] - p[k - 1][1]) * f;
    }
    xy[(n + 1) * 2] = xy[n * 2]; xy[(n + 1) * 2 + 1] = xy[n * 2 + 1];
    node[a] = p[0]; node[b] = p[p.length - 1];
    const add = (from, to, rev) => { const id = edges.push({ n, len, cls, xy, rev, to }) - 1; (adj[from] ||= []).push(id); };
    add(a, b, false); if (!one) add(b, a, true);
  }
  next = adj;
  // spread the lights evenly by road length
  const sum = new Float64Array(edges.length); let tot = 0;
  edges.forEach((e, i) => { tot += e.len * (e.cls === 3 ? .8 : 1); sum[i] = tot; });
  for (let i = 0; i < N; i++) {
    const r = Math.random() * tot; let lo = 0, hi = edges.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m] < r) lo = m + 1; else hi = m; }
    on[i] = lo; pos[i] = Math.random(); pace[i] = .05 + Math.random() * .07;
  }
  // the one route that matters: Gachibowli side to the gate
  const near = (la, lo) => { let b = 0, d = 1e9; node.forEach((p, i) => { const q = Math.hypot(p[0] - (lo - GATE[1]) * KX, p[1] - (la - GATE[0]) * KY); if (adj[i] && q < d) { d = q; b = i; } }); return b; };
  const from = near(...START), to = R.gate, D = node.map(() => 1e9), via = [], open = new Set([from]); D[from] = 0;
  while (open.size) {
    let u = -1; for (const x of open) if (u < 0 || D[x] < D[u]) u = x;
    open.delete(u); if (u === to) break;
    for (const id of adj[u] || []) { const e = edges[id], d = D[u] + e.len; if (d < D[e.to]) { D[e.to] = d; via[e.to] = [u, id]; open.add(e.to); } }
  }
  const ids = []; for (let u = to; u !== from && via[u]; u = via[u][0]) ids.unshift(via[u][1]);
  for (const id of ids) { const e = edges[id]; for (let i = 0; i < e.n; i++) { const j = e.rev ? e.n - i : i; route.push([e.xy[j * 2], e.xy[j * 2 + 1]]); } }
  route.push([0, 0]);
  // even, close spacing so it reads as a line of light
  const raw = route; route = []; let carry = 0;
  const all = raw.reduce((a, p, i) => i ? a + Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1]) : 0, 0), gap = all / 780;
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1], b = raw[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (carry < d) { route.push([a[0] + (b[0] - a[0]) * carry / d, a[1] + (b[1] - a[1]) * carry / d]); carry += gap; }
    carry -= d;
  }
  routeLen = route.length;
}

/* ---------- the giant lines: every line is set as wide as the screen ---------- */
function fit() {
  const st = getComputedStyle(box.querySelector('.hook-type')), room = box.querySelector('.hook-stage');
  const W = room.clientWidth - parseFloat(getComputedStyle(room).paddingLeft) * 2, H = room.clientHeight, gap = Math.max(9, W * .024);
  const m = document.createElement('canvas').getContext('2d'); m.font = `800 100px ${st.fontFamily}`;
  if ('letterSpacing' in m) m.letterSpacing = '-4px';
  for (const el of box.querySelectorAll('.hook-type')) {
    const lines = [...el.children].filter(e => getComputedStyle(e).display !== 'none');
    const s = lines.map(e => W / (m.measureText(e.textContent.toUpperCase()).width - 4) * 100 * .985);
    const k = Math.min(1, (H - 44 - gap * (lines.length - 1)) / s.reduce((a, v) => a + v * .74, 0));
    lines.forEach((e, i) => { e.style.fontSize = (s[i] * k).toFixed(1) + 'px'; e.style.marginTop = i ? gap.toFixed(1) + 'px' : 0; });
  }
  num.parentNode.style.fontSize = Math.min(W / (opts.reduce ? 4.9 : 1.78), (H - (small ? 150 : 130)) / .74, 640).toFixed(1) + 'px';
}

/* ---------- the water ---------- */
function water(dt) {
  // where the surface should be right now
  const n = 120 - 100 * smooth((t - FALL[0]) / (FALL[1] - FALL[0]));
  let want = t < AT[2] ? FULL * n / 120 : FULL / 6 * (1 - smooth((t - AT[2]) / 3));
  if (t < AT[1]) want += .05 * (1 - smooth((t - 1.3) / 3));
  const was = level;
  level = opts.reduce ? want : level + (want - level) * Math.min(1, dt * 4.2);
  if (dt) slosh += (Math.min(1, Math.abs(level - was) / dt * 1.5) - slosh) * Math.min(1, dt * 2.6);
  const txt = opts.reduce ? '120 → 20' : String(Math.round(n)); if (txt !== shown) { num.textContent = shown = txt; }
  cutLine.classList.toggle('on', opts.reduce || n < 62);

  opts.paintWater(wx, w, h, wc.width / w, level, slosh, opts.reduce ? 0 : clock);
}

/* ---------- drawing: soft points of light ---------- */
function painter() {
  const gl = cv.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) {
    const c = cv.getContext('2d');
    return n => {
      c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height);
      for (let i = 0; i < n; i++) {
        const o = i * FIELDS; if (buf[o + 6] < .04) continue;
        c.fillStyle = `rgba(${buf[o + 3] * 255 | 0},${buf[o + 4] * 255 | 0},${buf[o + 5] * 255 | 0},${buf[o + 6].toFixed(2)})`;
        const s = buf[o + 2] * .55; c.fillRect(buf[o] - s / 2, buf[o + 1] - s / 2, s, s);
      }
    };
  }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec3 a;attribute vec4 c;uniform vec2 r;uniform vec2 g;varying vec4 v;void main(){v=vec4(c.rgb,c.a*g.y);gl_Position=vec4(a.x/r.x*2.-1.,1.-a.y/r.y*2.,0.,1.);gl_PointSize=a.z*g.x;}'));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec4 v;void main(){float d=length(gl_PointCoord-.5)*2.;float k=smoothstep(1.,.15,d);gl_FragColor=vec4(v.rgb*v.a*k,1.);}'));
  gl.linkProgram(p); gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  const A = gl.getAttribLocation(p, 'a'), C = gl.getAttribLocation(p, 'c'), R = gl.getUniformLocation(p, 'r'), G = gl.getUniformLocation(p, 'g');
  gl.enableVertexAttribArray(A); gl.vertexAttribPointer(A, 3, gl.FLOAT, false, FIELDS * 4, 0);
  gl.enableVertexAttribArray(C); gl.vertexAttribPointer(C, 4, gl.FLOAT, false, FIELDS * 4, 12);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 1);
  return n => {
    gl.viewport(0, 0, cv.width, cv.height); gl.uniform2f(R, cv.width, cv.height); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bufferData(gl.ARRAY_BUFFER, buf.subarray(0, n * FIELDS), gl.DYNAMIC_DRAW);
    gl.uniform2f(G, 5, .09); gl.drawArrays(gl.POINTS, 0, n);           // the glow
    gl.uniform2f(G, 1, 1); gl.drawArrays(gl.POINTS, 0, n);              // the light itself
  };
}

/* ---------- the city ---------- */
const COL = [[.20, .50, .80], [.28, .68, .98], [.50, .88, 1], [.72, .86, 1]];      // lanes, streets, main roads, highways
const view = { cx: 0, cy: 0, k: 1, c: 1, s: 0 };
const P = [0, 0, 0];                                  // projected x, y, nearness
function project(x, y, up) {
  x -= small ? 3.1 : 1.1; y -= .3;
  const X = x * view.c - y * view.s, Y = x * view.s + y * view.c;
  const near = 15 / Math.max(4, 15 + Y * view.sinT);
  P[0] = view.cx + X * view.k * near; P[1] = view.cy - (Y * view.cosT + (up || 0) * view.sinT) * view.k * near; P[2] = near;
}
function render(dt) {
  look += (lookTo - look) * Math.min(1, dt * 2.5);
  const since = t - AT[2], settle = smooth(since / 3.6);
  const ang = -.36 + Math.sin(clock * .07) * .2 + look * .16 + (1 - settle) * 1.1;
  const tilt = .25 + settle * .74;                    // the camera leans in as the city forms
  view.c = Math.cos(ang); view.s = Math.sin(ang); view.sinT = Math.sin(tilt); view.cosT = Math.cos(tilt);
  view.cx = w * (small ? .5 : .71); view.cy = h * (small ? .70 : .55); view.k = (small ? w / 9.5 : Math.max(w / 16, h / 9.5)) * (1.5 - .5 * settle);
  const px = dpr * (small ? 2.3 : 3.1), intro = since < 3.8;
  for (let i = 0; i < N; i++) {
    let e = edges[on[i]];
    pos[i] += pace[i] * (1 + e.cls * .5) * dt / e.len;
    if (pos[i] >= 1) {                                // at the junction, take any road out
      const o = next[e.to]; let id = o ? o[Math.floor(Math.random() * o.length)] : on[i];
      on[i] = id; pos[i] = 0; e = edges[id];
    }
    const f = (e.rev ? 1 - pos[i] : pos[i]) * e.n, a = f | 0, g = f - a, xy = e.xy;
    project(xy[a * 2] + (xy[a * 2 + 2] - xy[a * 2]) * g, xy[a * 2 + 1] + (xy[a * 2 + 3] - xy[a * 2 + 1]) * g);
    let x = P[0], y = P[1], s = px * P[2] * (e.cls === 3 ? 1.1 : 1), c = COL[e.cls], r = c[0], G = c[1], b = c[2];
    let al = clamp(P[2] * 1.1 - .1, .2, 1) * (.6 + seed[i] * .4) * (e.cls === 3 ? .42 : .85) * (small ? .72 : 1);
    if (intro) {
      // the last of the water lifts off as light and finds the roads
      const go = smooth((since - .5 - (nx[i] / w) * .4 - seed[i] * 1.1) / 1.8), hold = 1 - go;
      const x0 = nx[i] + Math.sin(clock * 1.4 + seed[i] * 6.3) * 7, y0 = h * (1 - FULL / 6 * ny[i]);
      x = x0 + (x - x0) * go; y = y0 + (y - y0) * go - Math.sin(go * Math.PI) * h * .12 * sx[i];
      r = .55 * hold + r * go; G = .90 * hold + G * go; b = hold + b * go;
      al = .55 * seed[i] * clamp(since * 1.6, 0, 1) * hold + al * go;
    }
    const o = i * FIELDS; buf[o] = x * dpr; buf[o + 1] = y * dpr; buf[o + 2] = Math.max(1.4, s); buf[o + 3] = r; buf[o + 4] = G; buf[o + 5] = b; buf[o + 6] = al;
  }
  // one tanker, one gate
  let n = N; const show = smooth((t - AT[3] + .2) / 1.2);
  tag.style.opacity = show;
  if (show > 0) {
    const head = opts.reduce ? routeLen : ((clock * .16) % 1.25) * routeLen;
    for (let i = 0; i < routeLen; i++, n++) {
      project(route[i][0], route[i][1]);
      const back = head - i, glow = back >= 0 ? Math.exp(-back / 90) : 0, o = n * FIELDS;
      buf[o] = P[0] * dpr; buf[o + 1] = P[1] * dpr; buf[o + 2] = px * P[2] * (1.15 + glow * 1.5);
      buf[o + 3] = .37 + glow * .63; buf[o + 4] = .88 + glow * .12; buf[o + 5] = 1; buf[o + 6] = show * (.34 + glow * .66);
    }
    for (let i = 0; i < 90; i++, n++) {
      project(0, 0, i / 90 * 1.5); const o = n * FIELDS, k = 1 - i / 90;
      buf[o] = P[0] * dpr; buf[o + 1] = P[1] * dpr; buf[o + 2] = dpr * (3 + k * 5); buf[o + 3] = .6; buf[o + 4] = .93; buf[o + 5] = 1; buf[o + 6] = show * k * .5;
    }
    project(0, 0, 1.55); tag.style.transform = `translate(${P[0].toFixed(1)}px,${P[1].toFixed(1)}px) translate(-50%,-100%)`;
  }
  draw(n);
}

/* ---------- telling the story ---------- */
function scene(dt) {
  clock += dt;
  let b = 3; while (b && t < AT[b]) b--;
  if (b !== beat) {
    beat = b; box.dataset.beat = b; box.classList.toggle('intro', b < 3);
    beats.forEach((e, i) => { e.classList.toggle('on', i === b); e.classList.toggle('gone', i < b); });
    if (opts.reduce && city && b >= 2) { const real = t; t = END; render(0); t = real; tag.style.opacity = b === 3 ? 1 : 0; }
  }
  segs.forEach((e, i) => { const to = AT[i + 1] || AT[3] + .6; e.style.setProperty('--p', opts.reduce ? +(b >= i) : clamp((t - AT[i]) / (to - AT[i]), 0, 1).toFixed(3)); });
  water(dt);
  if (city && !opts.reduce) { if (t >= AT[2]) render(dt); else { tag.style.opacity = 0; draw(0); } }
}
function size() {
  const r = box.getBoundingClientRect(); if (!r.width) return;
  w = r.width; h = r.height; small = w <= 860; dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const q = Math.min(1.5, dpr); wc.width = Math.round(w * q); wc.height = Math.round(h * q);
  for (let i = 0; i < N; i++) nx[i] = sx[i] * w;
  fit();
}
function frame(now) {
  if (!seen || !opts.isOn()) { raf = 0; return; }
  raf = requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
  if (t < END && !(t >= AT[2] - .05 && !city)) t += dt;           // wait at the door if the map is still loading
  scene(dt);
}
function resume() {
  if (!wx) return;
  size(); if (opts.reduce) beat = -1;
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
}
function jump(i) { t = AT[i]; }

async function start(o) {
  opts = o; box = document.querySelector('#hook'); [cv, wc] = box.querySelectorAll('canvas'); wx = wc.getContext('2d'); tag = box.querySelector('.hook-gate');
  num = box.querySelector('#hookNum'); cutLine = box.querySelector('.num-cut'); beats = [...box.querySelectorAll('[data-b]')]; segs = [...box.querySelectorAll('.hook-segs button')];
  try { await Promise.race([document.fonts.load('800 100px "Inter Tight"', 'HYDERABAD 120'), new Promise(r => setTimeout(r, 900))]); } catch {}
  for (let i = 0; i < N; i++) { sx[i] = Math.random(); ny[i] = Math.random(); seed[i] = Math.random(); }
  if (!box.classList.contains('intro')) t = END;                  // came from another tab: go straight to the idea
  box.classList.add('live');
  addEventListener('resize', () => { if (opts.isOn()) { size(); if (opts.reduce) beat = -1; } });
  box.addEventListener('pointermove', e => { lookTo = e.clientX / innerWidth - .5; });
  box.addEventListener('click', e => { if (!e.target.closest('a,button') && beat < 3) jump(beat + 1); });       // tap to move the story on
  segs.forEach((b, i) => b.addEventListener('click', () => jump(i)));
  new IntersectionObserver(es => { seen = es[0].isIntersecting; if (seen) resume(); else { t = END; scene(0); } }, { rootMargin: '-90px 0px 0px 0px' }).observe(box);
  document.fonts.ready.then(() => { if (w) fit(); });
  resume();
  await o.roads;
  build(window.TANKBAD_ROADS); draw = painter(); city = true; beat = -1;
}
return { start, resume, peek: () => ({ t, beat, level, w, h, routeLen, edges: edges.length, running: !!raf }) };
})();
