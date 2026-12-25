/* ==========================================================
   Tankbad — the idea, at work.
   A random fleet drives real west Hyderabad roads (roads.js). The phone offers
   the closest tanker of each size, like a ride app. Full ones come straight to
   Ozone Heights, empty ones go to a filling point first. All simulated.
   ========================================================== */
window.TankbadIdea = (() => {
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = n => Math.round(n).toLocaleString('en-IN');

let X = null;                       // things handed over by app.js
const GATE = [17.44304, 78.27659];  // Ozone Heights main gate
const EDGE_LNG = 78.3495;           // tankers turn back at Gachibowli
const STATION_AT = [['Kollur', 17.481, 78.262], ['Nallagandla', 17.473, 78.308], ['Gopanpally', 17.452, 78.318],
  ['Gachibowli', 17.438, 78.343], ['Kokapet', 17.405, 78.330], ['Mokila', 17.436, 78.236]];

/* ---------- flat metres around the gate: x east, y north ---------- */
const KY = 111320, KX = 111320 * Math.cos(GATE[0] * Math.PI / 180);
const toM = (lat, lng) => [(lng - GATE[1]) * KX, (lat - GATE[0]) * KY];
const toLL = p => [GATE[1] + p[0] / KX, GATE[0] + p[1] / KY];       // [lng, lat]
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/* ---------- road network ---------- */
let node = [], out = [], inn = [], roadLines = [], mainNodes = [], gateNode = 0, stations = [];
const KMH = [16, 26, 34, 50];
function buildRoads(R) {
  gateNode = R.gate;
  for (const [a, b, one, cls, flat] of R.e) {
    const pts = []; let la = 0, lo = 0;
    for (let i = 0; i < flat.length; i += 2) { la += flat[i]; lo += flat[i + 1]; pts.push(toM(R.o[0] + la / 1e5, R.o[1] + lo / 1e5)); }
    node[a] = pts[0]; node[b] = pts[pts.length - 1];
    let len = 0; for (let i = 1; i < pts.length; i++) len += gap(pts[i - 1], pts[i]);
    const t = len / (KMH[cls] / 3.6);
    (out[a] ||= []).push({ to: b, pts, len, t });
    (inn[b] ||= []).push({ to: a, len, t });
    if (!one) { (out[b] ||= []).push({ to: a, pts: [...pts].reverse(), len, t }); (inn[a] ||= []).push({ to: b, len, t }); }
    roadLines.push({ cls, pts });
    if (cls > 0) mainNodes.push(a, b);
  }
  mainNodes = [...new Set(mainNodes)];
  stations = STATION_AT.map(([name, la, lo]) => ({ name, n: nearestNode(toM(la, lo)) }));
  toGate = treeTo(gateNode); stations.forEach(s => s.tree = treeTo(s.n));
}
function nearestNode(p) { let b = 0, d = Infinity; for (const n of mainNodes) { const q = gap(node[n], p); if (q < d) { d = q; b = n; } } return b; }

// a small heap for the route finder
function hPop(h) {
  const top = h[0], last = h.pop();
  if (h.length) {
    h[0] = last; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++; if (h[i][0] <= h[c][0]) break; [h[i], h[c]] = [h[c], h[i]]; i = c; }
  }
  return top;
}
function hPush(h, v) { h.push(v); let i = h.length - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[i], h[p]] = [h[p], h[i]]; i = p; } }

// time and distance from every junction to one place, so the phone can quote tankers live
let toGate = null;
function treeTo(target) {
  const t = new Float64Array(node.length).fill(Infinity), d = new Float64Array(node.length), heap = [[0, target]];
  t[target] = 0;
  while (heap.length) {
    const [c, n] = hPop(heap);
    if (c > t[n]) continue;
    for (const e of inn[n] || []) if (c + e.t < t[e.to]) { t[e.to] = c + e.t; d[e.to] = d[n] + e.len; hPush(heap, [t[e.to], e.to]); }
  }
  return { t, d };
}

// quickest way by road
function way(from, to) {
  const T = new Float64Array(node.length).fill(Infinity), via = [], heap = [[0, from]];
  T[from] = 0;
  while (heap.length) {
    const [d, n] = hPop(heap);
    if (n === to) break;
    if (d > T[n]) continue;
    for (const e of out[n] || []) {
      const nd = d + e.t;
      if (nd < T[e.to]) { T[e.to] = nd; via[e.to] = { from: n, e }; hPush(heap, [nd, e.to]); }
    }
  }
  const steps = []; for (let n = to; n !== from; n = via[n].from) steps.unshift(via[n].e);
  const pts = [node[from]], stops = [{ i: 0, n: from }];
  let len = 0;
  for (const e of steps) { pts.push(...e.pts.slice(1)); stops.push({ i: pts.length - 1, n: e.to }); len += e.len; }
  return { pts, stops, len, t: T[to] };
}

/* ---------- the fleet ---------- */
let fleet = [], job = null, litresWanted = 10000;
function setPath(k, w) {
  k.pts = w.pts; k.stops = w.stops; k.s = 0; k.seg = 0;
  k.cum = [0]; for (let i = 1; i < w.pts.length; i++) k.cum.push(k.cum[i - 1] + gap(w.pts[i - 1], w.pts[i]));
  k.len = k.cum[k.cum.length - 1];
  k.pace = w.t / Math.max(1, k.len);                 // real seconds per metre, for the ETA
}
// change plans mid-road: carry on to the next junction, then turn
function reroute(k, to) {
  const stop = k.stops.find(s => s.i > k.seg) || k.stops[k.stops.length - 1];
  const w = way(stop.n, to), lead = [k.at, ...k.pts.slice(k.seg + 1, stop.i + 1)];
  const extra = lead.slice(1).reduce((a, p, i) => a + gap(lead[i], p), 0);
  return { pts: [...lead, ...w.pts.slice(1)], stops: w.stops.map(s => ({ n: s.n, i: s.i + lead.length - 1 })), len: w.len + extra, t: w.t + extra / 7 };
}
function randomTrip(k, from) {
  let to = from;
  for (let i = 0; i < 40 && (to === from || gap(node[to], node[from]) < 1500 || gap(node[to], node[from]) > 6500); i++) to = pick(mainNodes);
  return way(from, to);
}
function makeFleet() {
  const n = Math.floor(rnd(9, 12));
  fleet = Array.from({ length: n }, (_, i) => {
    const k = { id: i + 1, cap: i % 2 ? 20000 : 10000, level: 0, task: 'roam', speed: rnd(80, 130), angle: 0, wait: 0 };
    // one always starts by Gachibowli, the far end of the area
    const start = i === 0 ? pick(mainNodes.filter(m => node[m][0] > toM(0, 78.338)[0] && Math.abs(node[m][1]) < 2500)) : pick(mainNodes);
    setPath(k, randomTrip(k, start));
    k.s = rnd(0, k.len * .7);
    place(k); k.angle = k.want;
    return k;
  });
  // for each size, about half have water: every call can turn out either way
  for (const cap of [10000, 20000]) {
    const g = fleet.filter(k => k.cap === cap).sort(() => Math.random() - .5);
    const full = clamp(Math.round(g.length / 2 + rnd(-.8, .8)), 1, g.length - 1);
    g.slice(0, full).forEach(k => k.level = 1);
  }
  fleet.sort(() => Math.random() - .5).forEach((k, i) => k.id = i + 1);
}
function place(k) {
  while (k.seg > 0 && k.cum[k.seg] > k.s) k.seg--;
  while (k.seg < k.pts.length - 2 && k.cum[k.seg + 1] <= k.s) k.seg++;
  const a = k.pts[k.seg], b = k.pts[k.seg + 1] || a, d = (k.cum[k.seg + 1] ?? k.s) - k.cum[k.seg];
  const f = d > 0 ? clamp((k.s - k.cum[k.seg]) / d, 0, 1) : 0;
  k.at = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  if (gap(a, b) > .5) k.want = Math.atan2(b[1] - a[1], b[0] - a[0]);
}
const turn = (a, b, f) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d * f; };
const endNode = k => k.stops[k.stops.length - 1].n;
const closestStation = from => stations.map(s => ({ s, w: way(from, s.n) })).sort((a, b) => a.w.t - b.w.t)[0];

function stepTruck(k, dt) {
  if (k.wait > 0) {                                   // parked: filling, or a short stop
    k.wait -= dt;
    if (k.task === 'filling') k.level = clamp(1 - k.wait / k.waitFull, 0, 1);
    if (k.wait > 0) return;
    if (k.task === 'filling') { k.level = 1; k.task = 'roam'; }
    if (k !== job?.k) setPath(k, randomTrip(k, endNode(k)));
    return;
  }
  const ease = k === job?.k ? clamp(Math.min(k.s, k.len - k.s) / 260 + .22, .22, 1) : 1;
  k.s = Math.min(k.len, k.s + k.speed * ease * dt);
  place(k);
  k.angle = turn(k.angle, k.want, 1 - Math.exp(-dt * 7));
  if (k.s < k.len) return;
  if (k === job?.k) return jobArrived();
  if (k.task === 'refill') { k.task = 'filling'; k.wait = k.waitFull = rnd(5, 9); return; }
  if (k.level < .5 && k.task !== 'booked' && Math.random() < .3) { k.task = 'refill'; setPath(k, closestStation(endNode(k)).w); return; }
  k.wait = rnd(.5, 3);
}

/* ---------- what the phone offers: the closest tanker of each size ---------- */
const FILL_MIN = { 10000: 8, 20000: 15 };
const nextStop = k => k.stops.find(s => s.i > k.seg) || k.stops[k.stops.length - 1];
const leadOf = (k, stop) => Math.max(0, k.cum[stop.i] - k.s);
const driveTime = k => { const s = nextStop(k); return leadOf(k, s) / 7 + toGate.t[s.n]; };
function quote(k) {                                   // road and minutes to the gate, with the stop for water if it needs one
  const s = nextStop(k), lead = leadOf(k, s), n = s.n;
  if (k.level > .5) return { km: (lead + toGate.d[n]) / 1000, min: Math.ceil((lead / 7 + toGate.t[n]) / 60), full: true };
  const o = stations.map(f => ({ d: f.tree.d[n] + toGate.d[f.n], t: f.tree.t[n] + toGate.t[f.n] })).sort((a, b) => a.t - b.t)[0];
  return { km: (lead + o.d) / 1000, min: Math.ceil((lead / 7 + o.t) / 60 + FILL_MIN[k.cap]), full: false };
}
const CAPS = [10000, 20000];
let offer = {}, ready = {}, landAt = {}, swapAt = {}, chose = false;
function closest(cap) {
  const all = fleet.filter(k => k.cap === cap), free = all.filter(k => k.task !== 'filling');
  return (free.length ? free : all).map(k => ({ k, t: driveTime(k) })).sort((a, b) => a.t - b.t)[0].k;
}
const around = cap => Math.max(1, fleet.filter(k => k.cap === cap && k.task !== 'filling' && gap(k.at, [0, 0]) < 6500).length);
function openPicker(wait = 0) {
  const t = performance.now() + (X.reduce ? 0 : wait), order = Math.random() < .5 ? CAPS : [...CAPS].reverse();
  offer = {}; ready = {}; chose = false;
  order.forEach((cap, i) => { landAt[cap] = X.reduce ? 0 : t + (i ? rnd(1500, 2100) : rnd(800, 1200)); toys[cap].park(-16); });
  phone();
}
function tickOffers(now) {
  for (const cap of CAPS) {
    if (!ready[cap]) { if (now >= landAt[cap]) land(cap, now); continue; }
    const cur = offer[cap], best = closest(cap);
    if (best !== cur && (cur.task === 'filling' || (now - swapAt[cap] > 6000 && driveTime(best) < driveTime(cur) - 60))) {
      offer[cap] = best; swapAt[cap] = now;             // another one is closer now: this one drives off, that one drives in
      toys[cap].swap(best.level > .5 ? 1 : .05); bump(cap);
    }
  }
}
function land(cap, now) {
  const k = offer[cap] = closest(cap); ready[cap] = true; swapAt[cap] = now;
  toys[cap].arrive(k.level > .5 ? 1 : .05); bump(cap);
  if (CAPS.every(c => ready[c]) && !chose) litresWanted = quote(offer[10000]).min <= quote(offer[20000]).min ? 10000 : 20000;
  paintPicker();
}

/* ---------- one booking, one round ---------- */
const legSpeed = len => len / clamp(len / 230, 8, 24);
function book() {
  if (!CAPS.every(c => ready[c])) return;
  // the few closest tankers of this size; the closest one that is free takes the booking
  const near = fleet.filter(k => k.cap === litresWanted && k.task !== 'filling').map(k => ({ k, t: driveTime(k) })).sort((a, b) => a.t - b.t).slice(0, pick([3, 3, 4, 4]));
  const list = near.length ? near : [{ k: offer[litresWanted] }], r = Math.random();
  const win = Math.min(list.length - 1, r < .6 ? 0 : r < .9 ? 1 : 2), want = list[win].k;
  want.task = 'booked'; want.wait = 0;
  job = { phase: 'calling', litres: litresWanted, want, look: { list: list.map(x => ({ k: x.k, miss: Math.random() < .35 ? 1 : 0, st: '' })), win, at: 0, stage: 'look', a: rnd(0, 6.28), t: 0, next: 0 } };
  toys[job.litres].park(-16);
  phone(); say('Looking for tankers near <em>Ozone Heights</em>…');
  look('city');
}
/* looking around: the radar turns, tankers show up as it passes them, then the closest free one says yes */
const turnOf = p => Math.atan2(-p[1], p[0]);
function stepLook(dt) {
  const L = job.look, spin = dt * (3.1 + Math.sin(L.t * 2.3) * .9);
  L.t += dt;
  if (L.stage === 'look') {
    for (const x of L.list) {
      if (x.st || L.t < .55) continue;
      const d = (((turnOf(x.k.at) - L.a) % 6.2832) + 6.2832) % 6.2832;
      if (d < spin && !x.miss--) { x.st = 'here'; x.at = L.t; x.k.ping = performance.now(); addFound(x); }
    }
    L.a += spin;
    if (!L.next && L.list.every(x => x.st)) L.next = L.t + rnd(.5, 1);
    if (L.next && L.t > L.next) { L.stage = 'ask'; L.next = 0; }
    return;
  }
  L.a += spin;
  if (L.stage === 'ask') {
    const x = L.list[L.at];
    if (!L.next) { L.next = L.t + rnd(.6, 1.2); x.st = 'ask'; paintFound(L.at ? null : 'Checking who’s free'); return; }
    if (L.t < L.next) return;
    L.next = 0;
    if (L.at < L.win) { x.st = 'busy'; paintFound(`Tanker ${x.k.id} is busy, trying the next one`); L.at++; return; }
    x.st = 'yes'; L.stage = 'yes'; L.next = L.t + 1.9; job.yes = true;
    const q = quote(x.k), y = toys[job.litres];
    $('#fdT').textContent = `Tanker ${x.k.id} ${pick(['is coming', 'said yes', 'is on it'])}`;
    paintFound(q.full ? `Full of water, ${q.min} min away` : `Fills up first, ${q.min} min away`);
    $('#phBody').classList.add('yes'); y.arrive(q.full ? 1 : .05); burst();
    say(`<em>Tanker ${x.k.id}</em> is taking the trip.`);
    return;
  }
  if (L.t > L.next) dispatch();
}
function addFound(x) {
  const e = document.createElement('span'); e.dataset.id = x.k.id; e.innerHTML = `<b>${x.k.id}</b><small>${(gap(x.k.at, [0, 0]) / 1000).toFixed(1)} km</small>`;
  $('#fdList').appendChild(e);
  const n = job.look.list.filter(y => y.st).length; paintFound(`${n} tanker${n > 1 ? 's' : ''} nearby`);
}
function paintFound(txt) {
  if (txt) $('#fdS').textContent = txt;
  for (const x of job.look.list) { const e = $(`#fdList [data-id="${x.k.id}"]`); if (e) e.className = x.st; }
}
// the radar on the phone, with the real tankers where they really are
function drawScan() {
  const cv = $('#phBody .scan'), L = job?.look; if (!cv || !L) return;
  const q = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (!w) return;
  if (cv.width !== Math.round(w * q)) { cv.width = Math.round(w * q); cv.height = Math.round(h * q); }
  const c = cv.getContext('2d'), sq = clamp(h / w, .42, .8), R = Math.min(w / 2, h / 2 / sq) * 1.02;
  c.setTransform(q, 0, 0, q, 0, 0); c.clearRect(0, 0, w, h); c.translate(w / 2, h / 2); c.scale(1, sq);
  c.lineWidth = 1.2;
  for (const f of [.34, .67, 1]) { c.beginPath(); c.arc(0, 0, R * f, 0, 7); c.strokeStyle = `rgba(95,224,255,${.34 - f * .16})`; c.stroke(); }
  if (!X.reduce) {
    const g = c.createConicGradient(L.a, 0, 0); g.addColorStop(0, 'rgba(95,224,255,0)'); g.addColorStop(.72, 'rgba(95,224,255,0)'); g.addColorStop(1, 'rgba(95,224,255,.62)');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, 7); c.fill();
    c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(L.a) * R, Math.sin(L.a) * R); c.strokeStyle = '#BFF3FF'; c.lineWidth = 2; c.stroke();
    for (const o of [0, .5]) { const f = (L.t * .55 + o) % 1; c.beginPath(); c.arc(0, 0, R * f, 0, 7); c.strokeStyle = `rgba(95,224,255,${.5 * (1 - f)})`; c.lineWidth = 2; c.stroke(); }
  }
  for (const x of L.list) {
    if (!x.st) continue;
    const a = turnOf(x.k.at), d = R * (.4 + .5 * Math.min(1, gap(x.k.at, [0, 0]) / 8500)), age = X.reduce ? 9 : L.t - x.at;
    const z = age < .5 ? 1 + 1.1 * Math.exp(-age * 7) * Math.cos(age * 15) - Math.exp(-age * 16) : 1, on = x.st === 'ask' || x.st === 'yes';
    c.save(); c.translate(Math.cos(a) * d, Math.sin(a) * d); c.scale(1, 1 / sq);
    if (age < .9) { c.beginPath(); c.arc(0, 0, 10 + age * 40, 0, 7); c.strokeStyle = `rgba(255,255,255,${.8 - age * .88})`; c.lineWidth = 2; c.stroke(); }
    if (on) { c.beginPath(); c.arc(0, 0, 21 + Math.sin(L.t * 9) * 2, 0, 7); c.fillStyle = 'rgba(255,255,255,.2)'; c.fill(); }
    c.globalAlpha = x.st === 'busy' ? .3 : 1; c.rotate(-x.k.angle); c.scale(z, z);
    const big = x.k.cap > 1e4 ? 4 : 0;                // a little tanker seen from above
    c.fillStyle = '#0A1522'; c.beginPath(); c.roundRect(-14 - big, -7.5, 29 + big, 15, 4); c.fill();
    c.fillStyle = x.k.level > .5 ? '#5FE0FF' : '#FFB938'; c.beginPath(); c.roundRect(-12.5 - big, -6, 17 + big, 12, 5); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.roundRect(6, -6, 8, 12, 2.5); c.fill(); c.fillStyle = '#16283A'; c.fillRect(10.5, -4.5, 2, 9);
    c.restore();
  }
}
function dispatch() {
  const k = job.k = job.want;
  k.wait = 0; k.home = null;
  job.refill = k.level < .5;
  if (job.refill) {
    // the filling point that adds the least driving on the way to the gate
    const o = stations.map(s => ({ s, a: reroute(k, s.n), b: way(s.n, gateNode) })).sort((p, q) => (p.a.t + p.b.t) - (q.a.t + q.b.t))[0];
    job.station = o.s; job.next = o.b;
    startLeg('toFill', o.a);
  } else startLeg('toGate', reroute(k, gateNode));
}
function startLeg(phase, w) {
  const k = job.k;
  job.phase = phase; k.task = 'job';
  setPath(k, w); k.speed = legSpeed(k.len);
  drawRoute(true); look('follow'); phone();
  if (phase === 'toFill') say(`Tanker ${k.id} is <em class="amb">empty</em>. It’s going to the <em class="amb">filling point</em> near ${job.station.name} first.`);
  else say(job.refill ? `Full again. Now bring the water to <em>Ozone Heights</em>.` : `Tanker ${k.id} has <em>water</em>. It’s coming straight to <em>Ozone Heights</em>.`);
}
function jobArrived() {
  if (job.phase === 'toFill') { job.phase = 'filling'; job.t = job.T = job.litres > 10000 ? 6 : 4.5; say(`Taking on <em>${num(job.litres)} litres</em> near ${job.station.name}.`); phone(); }
  else if (job.phase === 'toGate') { job.phase = 'pouring'; job.t = job.T = job.litres > 10000 ? 6.5 : 5; say('At the gate. Water is going into the <em>sump</em>.'); phone(); }
}
function stepJob(dt) {
  if (job?.phase === 'calling') return stepLook(dt);
  if (!job || job.t === undefined) return;
  job.t -= dt;
  const f = clamp(1 - job.t / (job.T || 1), 0, 1);
  if (job.phase === 'filling') job.k.level = f;
  if (job.phase === 'pouring') job.k.level = 1 - f;
  if (job.t > 0) return;
  delete job.t;
  if (job.phase === 'filling') { job.k.level = 1; startLeg('toGate', job.next); }
  else if (job.phase === 'pouring') {
    const k = job.k, st = closestStation(gateNode);
    k.level = 0; k.task = 'refill'; k.speed = rnd(100, 130); setPath(k, st.w);
    job = { phase: 'done', litres: job.litres, id: k.id, station: st.s };
    drawRoute(true); phone(); toys[job.litres].hop(true); burst(); banner('Round complete');
    say(`Tanker ${k.id} is <em class="amb">empty</em> again, so it’s heading back to fill up near ${st.s.name}.`);
    look('city');
  }
}
function hangUp() {
  if (job?.phase === 'calling') job.want.task = 'roam';
  if (job?.k) { job.k.task = 'roam'; job.k.speed = rnd(80, 130); job.k.wait = 0; if (job.phase === 'filling' || job.phase === 'pouring') { job.k.level = 1; setPath(job.k, randomTrip(job.k, endNode(job.k))); } }
  job = null; drawRoute(true); openPicker(); look('city'); say(IDLE);
}
function left() {                                     // what the phone shows: road left, minutes left
  const k = job.k; if (!k) return null;
  let m = job.phase === 'pouring' ? 0 : k.len - k.s, t = m * k.pace;
  if (job.phase === 'toFill' || job.phase === 'filling') {
    m += job.next.len; t += job.next.t + FILL_MIN[job.litres] * 60 * (job.phase === 'filling' ? clamp(job.t / job.T, 0, 1) : 1);
  }
  return { km: m / 1000, min: Math.ceil(t / 60) };
}

/* ---------- phone ---------- */
const IDLE = 'Every tanker you see is moving. <em>Full</em> ones come straight to the gate. <em class="amb">Empty</em> ones fill up first. Choose one on the phone.';
const state = k => k.task === 'filling' || (k === job?.k && job.phase === 'filling') ? 'Filling' : k.level > .5 ? 'Full' : 'Empty';
const toyCanvas = l => `<canvas class="toy" data-toy="${l}" aria-hidden="true"></canvas>`;
const DROP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6c3.7 4.5 6.6 8 6.6 11.8a6.6 6.6 0 0 1-13.2 0C5.4 10.600 8.300 7.100 12 2.600Z"/></svg>';

// digits that roll to the next number, like a fuel pump
function roll(el, txt) {
  if (!el || el.dataset.v === txt) return;
  const old = el.dataset.v, shape = s => s.replace(/\d/g, '0'); el.dataset.v = txt;
  if (X.reduce) { el.textContent = txt; return; }
  const y = d => `translateY(-${d * 10}%)`;
  if (old === undefined || shape(old) !== shape(txt)) {
    el.classList.add('odo');
    el.innerHTML = [...txt].map(ch => /\d/.test(ch) ? `<span class="od"><i style="transform:${y(+ch)}">0\n1\n2\n3\n4\n5\n6\n7\n8\n9</i></span>` : ch).join('');
  } else { const d = txt.match(/\d/g); el.querySelectorAll('.od i').forEach((e, i) => e.style.transform = y(+d[i])); }
}
const card = cap => $(`#phBody .pk[data-l="${cap}"]`);
function bump(cap) { const e = card(cap); if (!e) return; e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); }
function burst() {                                     // a splash of water drops
  if (X.reduce) return;
  const b = document.createElement('div'); b.className = 'ph-drops'; b.setAttribute('aria-hidden', 'true');
  b.innerHTML = Array.from({ length: 18 }, (_, i) => { const a = -Math.PI * (.08 + .84 * i / 17) + rnd(-.1, .1), r = rnd(70, 150); return `<i style="--x:${(Math.cos(a) * r).toFixed()}px;--y:${(Math.sin(a) * r).toFixed()}px;--s:${rnd(.5, 1.25).toFixed(2)};--d:${rnd(0, .12).toFixed(2)}s">${DROP}</i>`; }).join('');
  ($('#phBody .pa-scene') || $('#phBody')).appendChild(b); setTimeout(() => b.remove(), 1500);
}

function phone() {
  const box = $('#phBody'), had = box.contains(document.activeElement);
  const p = job?.phase || 'idle';
  box.dataset.phase = p; box.classList.remove('yes'); box.scrollTop = 0;
  box.closest('.stage').classList.toggle('busy', !!job?.k || p === 'done');
  if (p === 'idle') box.innerHTML = `
    <h3 id="pkH" tabindex="-1">Choose your tanker</h3>
    <div class="pk-list" role="radiogroup" aria-labelledby="pkH">${CAPS.map(l => `
      <button type="button" role="radio" class="pk wait" data-l="${l}" aria-checked="false" aria-label="${num(l)} litres, finding a tanker">
        <span class="pk-toy">${toyCanvas(l)}<em class="pk-fast">Fastest</em></span>
        <span class="pk-a"><b>${num(l)} L</b><small class="pk-id"></small><small class="pk-st"></small></span>
        <span class="pk-b"><b class="pk-price"></b><small class="pk-min"></small><small class="pk-km"></small></span>
      </button>`).join('')}</div>
    <button type="button" class="pa-call wait" data-act="book" disabled><span>Finding tankers near you</span></button>
    <p class="pa-note">Planned prices. No real tanker is sent.</p>`;
  else if (p === 'calling') box.innerHTML = `
    <div class="pa-scene fd"><canvas class="scan" aria-hidden="true"></canvas><img src="${X.photo}" alt="">${toyCanvas(job.litres)}</div>
    <h3 id="fdT" tabindex="-1">Looking for tankers nearby</h3><p class="pa-sub" id="fdS">${num(job.litres)} L for Ozone Heights</p>
    <div class="fd-list" id="fdList"></div>
    <button type="button" class="pa-cancel" data-act="hang">Cancel</button>`;
  else if (p === 'done') box.innerHTML = `
    <div class="pa-scene">${toyCanvas(job.litres)}</div>
    <h3 tabindex="-1">Sump filled</h3>
    <div class="pa-pay"><span>Pay the driver<small>Planned price</small></span><b>${X.price(job.litres)}</b></div>
    <div class="rt" role="group" aria-label="Rate Tanker ${job.id}"><span id="rtSay" role="status">Rate Tanker ${job.id}</span><div>${[1, 2, 3, 4, 5].map(n => `<button type="button" data-rate="${n}" aria-label="${n} out of 5">${DROP}</button>`).join('')}</div></div>
    <button type="button" class="pa-call" data-act="again"><span>Book another</span></button>`;
  else {
    const steps = [...(job.refill ? [['toFill', 'Drive to the filling point'], ['filling', `Fill ${num(job.litres)} L`]] : []), ['toGate', 'Drive to Ozone Heights'], ['pouring', 'Fill the sump']];
    const at = steps.findIndex(s => s[0] === p);
    box.innerHTML = `
      <div class="pa-who"><div class="pa-scene">${toyCanvas(job.litres)}</div><div><h3 tabindex="-1">Tanker ${job.k.id}</h3><p id="paState"></p></div></div>
      <div class="pa-nums"><div><small>Arrives in</small><b id="paEta"></b></div><div><small>Still to go</small><b id="paKm"></b></div></div>
      <div class="pa-lvl"><small>${p === 'pouring' ? 'Water in the sump' : 'Water in the tanker'}</small><b id="paL"></b><div><i id="paBar"></i></div></div>
      <ol class="pa-steps">${steps.map((s, i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}"${i === at ? ' aria-current="step"' : ''}>${s[1]}</li>`).join('')}</ol>
      ${p === 'pouring' ? '' : '<button type="button" class="pa-cancel" data-act="hang">Cancel this tanker</button>'}`;
  }
  if (had) (box.querySelector('h3[tabindex]') || box.querySelector('[data-act]'))?.focus({ preventScroll: true });
  if (p === 'idle') paintPicker();
  tickPhone();
}

// the two buttons: numbers spin while a tanker is being found, then keep moving with it
function paintPicker() {
  const all = CAPS.every(c => ready[c]), q = {};
  for (const cap of CAPS) {
    const e = card(cap); if (!e) return;
    const on = all && cap === litresWanted;
    e.classList.toggle('wait', !ready[cap]); e.setAttribute('aria-checked', on); e.tabIndex = on || (!all && cap === CAPS[0]) ? 0 : -1;
    toys[cap].go = on || !ready[cap] ? 6 : 0;
    const set = (n, km, min) => { roll($('.pk-id', e), `${n} nearby`); roll($('.pk-km', e), km); roll($('.pk-min', e), min); };
    if (!ready[cap]) { set(Math.floor(rnd(1, 9)), `${rnd(2, 9.9).toFixed(1)} km`, `${Math.floor(rnd(10, 60))} min`); continue; }
    const k = offer[cap]; q[cap] = quote(k);
    const { km, min, full } = q[cap], st = full ? 'Full' : 'Fills up first', price = X.price(cap);
    const n = around(cap); set(n, `${km.toFixed(1)} km`, `${min} min`);
    const s = $('.pk-st', e); if (s.textContent !== st) { s.textContent = st; s.className = `pk-st ${full ? 'full' : 'empty'}`; }
    if (!$('.pk-price', e).textContent) $('.pk-price', e).textContent = price;
    const say = `${num(cap)} litres, ${n} nearby, the closest ${full ? 'is full' : 'fills up first'}, about ${min} minutes, planned price ${price}`;
    if (e.getAttribute('aria-label') !== say) e.setAttribute('aria-label', say);
    toys[cap].want = full ? 1 : .05;
  }
  if (!all) return;
  const fast = q[10000].min <= q[20000].min ? 10000 : 20000;
  CAPS.forEach(c => card(c).classList.toggle('fast', c === fast && q[10000].min !== q[20000].min));
  const b = $('#phBody .pa-call'), t = `Book ${num(litresWanted)} L`;
  b.disabled = false; b.classList.remove('wait');
  if (b.dataset.t !== t) { b.dataset.t = t; b.innerHTML = `<span>${t}</span><svg aria-hidden="true"><use href="#arrow"/></svg>`; }
}
function choose(cap, focus) {
  if (!CAPS.every(c => ready[c])) { chose = true; litresWanted = cap; toys[cap].hop(); return; }
  chose = true; litresWanted = cap; toys[cap].hop(true); bump(cap); paintPicker();
  if (focus) card(cap).focus({ preventScroll: true });
}
function rate(n) {
  $('#phBody .rt').querySelectorAll('button').forEach((b, i) => { b.classList.remove('on'); if (i < n) { void b.offsetWidth; b.style.setProperty('--d', i * .06 + 's'); b.classList.add('on'); } b.setAttribute('aria-pressed', i + 1 === n); });
  $('#rtSay').textContent = n > 3 ? 'Thank you!' : 'Thanks, noted.'; toys[job.litres].hop(n > 3);
}
function tickPhone() {
  const p = job?.phase || 'idle';
  if (p !== 'idle' && job.k) {
    const l = left(), lv = p === 'pouring' ? 1 - job.k.level : job.k.level;
    roll($('#paEta'), p === 'pouring' ? 'Here' : l.min + ' min');
    roll($('#paKm'), l.km.toFixed(1) + ' km');
    $('#paL').textContent = num(lv * job.litres / 100) === '0' ? '0 L' : num(Math.round(lv * job.litres / 100) * 100) + ' L';
    $('#paBar').style.width = (lv * 100).toFixed(1) + '%';
    $('#paState').textContent = { toFill: 'Empty, filling up first', filling: 'Filling up', toGate: 'On the way with water', pouring: 'At your gate' }[p];
  }
  const t = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: false }); if ($('#phTime').textContent !== t) $('#phTime').textContent = t;
}

/* ---------- toy tankers: the one you choose, in your hand ---------- */
class Toy {
  constructor(cap) { Object.assign(this, { cap, x: -16, v: 0, to: -16, level: 0, want: 0, next: null, turn: 0, turnTo: 0, z: 0, vz: 0, tilt: 0, vt: 0, wheel: 0, road: 0, run: 0, go: 0, flow: 0, t: rnd(0, 9) }); }
  park(x) { this.x = this.to = x; this.v = 0; this.level = 0; this.next = null; this.flow = 0; }
  arrive(level) { if (this.x < -8) this.x = -11; this.to = 0; this.want = level; this.next = null; if (X.reduce) { this.x = 0; this.level = level; } }
  swap(level) { if (X.reduce) { this.level = this.want = level; return; } this.next = level; this.to = 15; }
  hop(spin) { if (X.reduce) return; this.vz = 7.5; this.vt += .9; if (spin) this.turnTo += Math.PI * 2; }
  step(dt) {
    const run0 = this.run, far = this.next !== null, a = far ? 26 : (this.to - this.x) * 15 - this.v * 6;
    this.t += dt; this.v += a * dt; this.x += this.v * dt;
    if (far && this.x > 13) { this.x = -13; this.v = 9; this.to = 0; this.level = this.want = this.next; this.next = null; }
    this.run += (this.go - this.run) * (1 - Math.exp(-dt * 2.4));
    this.wheel += (this.v + this.run) * dt / .62; this.road = (this.road + this.run * dt) % 2.4;
    this.turn += (this.turnTo - this.turn) * (1 - Math.exp(-dt * 6));
    this.vz -= 34 * dt; this.z += this.vz * dt; if (this.z < 0) { this.z = 0; this.vz = this.vz < -2 ? -this.vz * .38 : 0; }
    // water leans back when it speeds up, forward when it brakes, then settles
    this.vt += (-this.tilt * 46 - this.vt * 2.6 - (a + (this.run - run0) / Math.max(dt, .001)) * .07) * dt; this.tilt = clamp(this.tilt + this.vt * dt, -.3, .3);
    this.level += (this.want - this.level) * (1 - Math.exp(-dt * 3));
  }
}
const toys = { 10000: new Toy(10000), 20000: new Toy(20000) };
// height of the water at one point along the tank, from -1 (empty) to 1 (full)
const waterAt = (y, u) => { const e = 1 - Math.pow(Math.abs(y.level * 2 - 1), 6); return clamp(-1 + 2 * y.level * .93 + e * (y.tilt * u * 1.5 + (.02 + Math.min(.06, y.run * .006)) * Math.sin(u * 5 - y.t * 6) + .015 * Math.sin(u * 11 + y.t * 9)), -.985, .9); };

let studio = null;
const loadThree = () => loadThree.p ||= window.THREE ? Promise.resolve(window.THREE) : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://unpkg.com/three@0.160.0/build/three.min.js'; s.onload = () => ok(window.THREE); s.onerror = no; document.head.appendChild(s); });
function badge() {                                     // the Tankbad app icon, painted on the tank
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d');
  c.fillStyle = '#000'; c.beginPath(); c.roundRect(4, 4, 248, 248, 56); c.fill();
  c.translate(128, 128); c.scale(2.95, 2.95); c.translate(-21.25, -31); c.fillStyle = '#fff';
  document.querySelectorAll('#tCharminar path').forEach(p => c.fill(new Path2D(p.getAttribute('d')), p.getAttribute('fill-rule') || 'nonzero'));
  return cv;
}
function toyModel(T, big, tex) {
  const g = new T.Group(), mat = (c, o = {}) => new T.MeshPhongMaterial({ color: c, shininess: 70, specular: '#666', ...o });
  const white = mat('#FFFFFF'), dark = mat('#0E1318'), glassy = mat('#16283A', { shininess: 140, specular: '#9FC6E0' }), chrome = mat('#A9B7C3', { specular: '#fff' }), aqua = mat('#38C6EE'), hoop = mat('#A9B7C3', { specular: '#fff', side: T.DoubleSide });
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
  const box = (x, y, z) => new T.BoxGeometry(x, y, z);
  const L = big ? 6.4 : 3.9, R = big ? 1.45 : 1.28, tx = -1.35, cx = tx + L / 2 + .3, tz = 1.02 + R;
  const s = new T.Shape(); s.moveTo(.2, 0); s.lineTo(2.1, 0); s.quadraticCurveTo(2.4, 0, 2.4, .3); s.lineTo(2.36, 1.15); s.lineTo(1.98, 2.3); s.quadraticCurveTo(1.86, 2.62, 1.5, 2.62); s.lineTo(.3, 2.62); s.quadraticCurveTo(0, 2.62, 0, 2.32); s.lineTo(0, .2); s.quadraticCurveTo(0, 0, .2, 0);
  add(new T.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: true, bevelSize: .1, bevelThickness: .1, bevelSegments: 4, curveSegments: 8 }), white, cx, 1.1, .72, Math.PI / 2);
  add(box(.07, 2, .98), glassy, cx + 2.27, 0, 2.55, 0, -.32);
  for (const y of [-1.21, 1.21]) { add(box(1.15, .05, .8), glassy, cx + 1.18, y, 2.6); add(box(2.1, .05, .16), aqua, cx + 1.2, y, 1.72); }
  add(box(.24, 2.45, .36), dark, cx + 2.42, 0, .84);
  const lamp = new T.MeshBasicMaterial({ color: '#FFFFFF' }), lg = new T.CylinderGeometry(.21, .21, .1, 20);
  for (const y of [-.8, .8]) { add(new T.CylinderGeometry(.29, .29, .08, 20), dark, cx + 2.5, y, 1.36, 0, 0, Math.PI / 2); add(lg, lamp, cx + 2.55, y, 1.36, 0, 0, Math.PI / 2); }
  add(box(L + 3, 1.3, .34), dark, 0, 0, .86);
  // tank: white ends, clear middle, water inside
  const tank = new T.Group(); tank.position.set(tx, 0, tz); g.add(tank);
  const ring = (r, l, m, x, open = m.transparent) => { const o = new T.Mesh(new T.CylinderGeometry(r, r, l, 40, 1, open), m); o.rotation.z = Math.PI / 2; o.position.x = x; tank.add(o); return o; };
  for (const e of [-1, 1]) { ring(R + .05, .34, white, e * (L / 2 - .1)); const c = new T.Mesh(new T.SphereGeometry(R + .05, 32, 16), white); c.scale.x = .26; c.position.x = e * (L / 2 + .06); tank.add(c); }
  for (let i = 1, n = big ? 4 : 2; i < n; i++) ring(R + .03, .12, hoop, -L / 2 + L * i / n, true);
  const W = L - .4, r = R * .94, NX = 28, NA = 18, bp = new Float32Array((NX + 1) * (NA + 1) * 3), bn = new Float32Array(bp.length), tp = new Float32Array((NX + 1) * 6), tn = new Float32Array(tp.length), bi = [], ti = [];
  for (let i = 0; i < NX; i++) { for (let j = 0; j < NA; j++) { const a = i * (NA + 1) + j, b = a + NA + 1; bi.push(a, b, a + 1, b, b + 1, a + 1); } const a = i * 2; ti.push(a, a + 2, a + 1, a + 2, a + 3, a + 1); }
  const geo = (p, n, i) => { const q = new T.BufferGeometry(); q.setAttribute('position', new T.BufferAttribute(p, 3)); q.setAttribute('normal', new T.BufferAttribute(n, 3)); q.setIndex(i); return q; };
  const wet = new T.Mesh(geo(bp, bn, bi), mat('#1FB2E6', { side: T.DoubleSide, emissive: '#0A6E98', shininess: 120 })), top = new T.Mesh(geo(tp, tn, ti), mat('#8FEBFF', { side: T.DoubleSide, emissive: '#2FA9CC' }));
  wet.frustumCulled = top.frustumCulled = false; tank.add(wet, top);
  const glass = ring(R, W, new T.MeshPhongMaterial({ color: '#CDEFFB', transparent: true, opacity: .24, shininess: 160, specular: '#fff', side: T.DoubleSide, depthWrite: false }), 0); glass.renderOrder = 2;
  const gl = new T.Mesh(new T.CylinderGeometry(R + .015, R + .015, W * .94, 8, 1, true, 0, .2), new T.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .75, side: T.DoubleSide, depthWrite: false })); gl.rotation.set(0, 0, Math.PI / 2); gl.renderOrder = 3; tank.add(gl);
  // app icon on both sides of the tank
  for (const e of [-1, 1]) {
    const p = [], uv = [], ix = [], q = R + .035, h = .62, w = h * q;
    for (let i = 0; i <= 10; i++) { const a = -h + 2 * h * i / 10; for (const u of [0, 1]) { p.push((u - .5) * 2 * w * -e, e * q * Math.cos(a), q * Math.sin(a)); uv.push(u, i / 10); } if (i < 10) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    const d = new T.BufferGeometry(); d.setAttribute('position', new T.Float32BufferAttribute(p, 3)); d.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); d.setIndex(ix);
    const m = new T.Mesh(d, new T.MeshBasicMaterial({ map: tex, transparent: true })); m.renderOrder = 4; tank.add(m);
  }
  add(new T.CylinderGeometry(.4, .4, .3, 24), chrome, tx, 0, tz + R + .08, Math.PI / 2);
  // wheels
  const wheels = [], wg = new T.CylinderGeometry(.64, .64, .5, 28), hg = new T.CylinderGeometry(.33, .33, .54, 20), nut = box(.5, .58, .1);
  for (const x of big ? [cx + 1.25, tx - .1, tx - 1.55] : [cx + 1.25, tx - .75]) for (const y of [-1.02, 1.02]) { const w = new T.Group(); w.position.set(x, y, .64); w.add(new T.Mesh(wg, dark), new T.Mesh(hg, white), new T.Mesh(nut, chrome)); g.add(w); wheels.push(w); }
  const jet = add(new T.CylinderGeometry(.17, .22, 5, 14), mat('#5FD8F8', { emissive: '#1B9CC6', transparent: true, opacity: .9 }), tx, 0, tz + R + 2.4, Math.PI / 2);
  g.userData.set = y => {
    for (let i = 0; i <= NX; i++) {
      const u = i / NX * 2 - 1, z = waterAt(y, u) * r, a = Math.asin(z / r), x = u * W / 2, hw = Math.cos(a) * r;
      for (let j = 0; j <= NA; j++) { const th = Math.PI - a + j / NA * (Math.PI + 2 * a), o = (i * (NA + 1) + j) * 3, cs = Math.cos(th), sn = Math.sin(th); bp[o] = x; bp[o + 1] = cs * r; bp[o + 2] = sn * r; bn[o + 1] = cs; bn[o + 2] = sn; }
      const o = i * 6; tp[o] = tp[o + 3] = x; tp[o + 1] = -hw; tp[o + 4] = hw; tp[o + 2] = tp[o + 5] = z; tn[o + 2] = tn[o + 5] = 1;
    }
    for (const m of [wet, top]) { m.geometry.attributes.position.needsUpdate = m.geometry.attributes.normal.needsUpdate = true; m.visible = y.level > .01; }
    wheels.forEach(w => w.rotation.y = y.wheel); jet.visible = y.flow > 0; jet.scale.x = jet.scale.z = 1 + .15 * Math.sin(y.t * 22);
  };
  return g;
}
async function openStudio() {                          // one small 3D stage draws both toys, then copies them onto the phone
  const T = await loadThree(), W = 640, H = 320;
  const cv = document.createElement('canvas'), gl = new T.WebGLRenderer({ canvas: cv, alpha: true, antialias: true });
  gl.setPixelRatio(1); gl.setSize(W, H, false); gl.setScissorTest(true);
  const scene = new T.Scene(), eye = new T.PerspectiveCamera(20, 2, 1, 120), tex = new T.CanvasTexture(badge()); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  scene.add(new T.HemisphereLight('#FFFFFF', '#9FB4C4', 2.3));
  const sun = new T.DirectionalLight('#FFFFFF', 2.2); sun.position.set(3, -6, 9); scene.add(sun);
  const model = { 10000: toyModel(T, false, tex), 20000: toyModel(T, true, tex) }; scene.add(model[10000], model[20000]);
  const sc = document.createElement('canvas'); sc.width = sc.height = 64; const c = sc.getContext('2d'), gr = c.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(8,24,40,.5)'); gr.addColorStop(.55, 'rgba(8,24,40,.3)'); gr.addColorStop(1, 'rgba(8,24,40,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
  const shade = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: new T.CanvasTexture(sc), transparent: true, depthWrite: false })); shade.position.z = .01; scene.add(shade);
  const dashes = Array.from({ length: 12 }, () => { const m = new T.Mesh(new T.BoxGeometry(1.2, .2, .02), new T.MeshBasicMaterial({ color: '#A9BAC8' })); scene.add(m); return m; });
  studio = { cv, draw(y, out) {
    const w = Math.min(W, out.width), h = Math.min(H, out.height), as = w / h, tan = Math.tan(eye.fov * Math.PI / 360);
    for (const cap of CAPS) model[cap].visible = cap === y.cap;
    const m = model[y.cap]; m.position.set(y.x, 0, y.z); m.rotation.set(0, y.tilt * -.12, y.turn); m.userData.set(y);
    shade.position.x = y.x; shade.scale.set((y.cap > 1e4 ? 13 : 10.5) - y.z, 5 - y.z * .6, 1); shade.rotation.z = y.turn;
    dashes.forEach((d, i) => d.position.set((i - 5) * 2.4 - y.road, -2.7, 0));
    const dist = Math.max(2.85 / tan, 5.8 / (tan * as)), az = .5 + (X.reduce ? 0 : Math.sin(y.t * .7) * .07), el = .23;
    eye.aspect = as; eye.updateProjectionMatrix(); eye.up.set(0, 0, 1);
    eye.position.set(Math.sin(az) * Math.cos(el) * dist, -Math.cos(az) * Math.cos(el) * dist, Math.sin(el) * dist + 2.2); eye.lookAt(0, 0, 2.2);
    gl.setViewport(0, 0, w, h); gl.setScissor(0, 0, w, h); gl.clear(); gl.render(scene, eye);
    const o = out.getContext('2d'); o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, w, h); o.drawImage(cv, 0, H - h, w, h, 0, 0, w, h);
  } };
  cv.addEventListener('webglcontextlost', () => studio = null);
}
function flatToy(y, out) {                             // same toy from the side, for devices without 3D
  const c = out.getContext('2d'), k = Math.min(out.width / 11.4, out.height / 5.4), L = y.cap > 1e4 ? 6.4 : 3.9, R = y.cap > 1e4 ? 1.35 : 1.2, x0 = -L / 2 - 1.35, x1 = x0 + L, cz = 1.05 + R;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, out.width, out.height); c.setTransform(k, 0, 0, -k, out.width / 2 + y.x * k, out.height * .86 - y.z * k);
  c.fillStyle = '#0E1318'; c.fillRect(x0, .7, L + 2.9, .35);
  c.save(); c.beginPath(); c.roundRect(x0, cz - R, L, R * 2, R * .8); c.fillStyle = '#E3F4FA'; c.fill(); c.clip();
  c.beginPath(); c.moveTo(x0, 0); for (let i = 0; i <= 24; i++) c.lineTo(x0 + L * i / 24, cz + waterAt(y, i / 12 - 1) * R); c.lineTo(x1, 0); c.fillStyle = '#2FB9EA'; c.fill(); c.restore();
  c.lineWidth = .1; c.strokeStyle = '#A9B7C3'; c.beginPath(); c.roundRect(x0, cz - R, L, R * 2, R * .8); c.stroke();
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x1 + .3, .8); c.lineTo(x1 + 2.7, .8); c.lineTo(x1 + 2.6, 2); c.lineTo(x1 + 2.1, 3.3); c.lineTo(x1 + .3, 3.3); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = '#16283A'; c.beginPath(); c.moveTo(x1 + .9, 2.1); c.lineTo(x1 + 2.4, 2.1); c.lineTo(x1 + 1.95, 3); c.lineTo(x1 + .9, 3); c.fill();
  for (const x of [x1 + 1.6, x0 + 1, ...(L > 5 ? [x0 + 2.4] : [])]) { c.fillStyle = '#0E1318'; c.beginPath(); c.arc(x, .62, .62, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(x, .62, .28, 0, 7); c.fill(); }
}
function drawToys(dt) {
  const p = job?.phase || 'idle';
  if (p !== 'idle') {
    const y = toys[job.litres], lv = job.k ? job.k.level : p === 'done' ? 0 : (job.want.level > .5 ? 1 : .05);
    y.want = lv; if (job.k && (p === 'filling' || p === 'pouring')) y.level = lv;
    y.go = p === 'toFill' || p === 'toGate' ? 11 : p === 'calling' ? 5 : 0; y.flow = p === 'filling' ? 1 : 0;
    if (y.next === null) y.to = p === 'calling' && !job.yes ? -16 : 0;
  }
  for (const cv of document.querySelectorAll('#phBody .toy')) {
    const y = toys[cv.dataset.toy], q = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * q), h = Math.round(cv.clientHeight * q);
    if (!w || !h) continue;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (X.reduce) { y.x = y.to; y.level = y.want; } else y.step(dt);
    if (studio) studio.draw(y, cv); else flatToy(y, cv);
  }
}
function say(html) { $('#ideaSay').innerHTML = html; }
function banner(t) {
  const b = $('#ideaBanner'); b.textContent = t; b.classList.add('on');
  setTimeout(() => b.classList.remove('on'), 2600);
}

/* ---------- camera ---------- */
let map = null, ozPin = null, cam = null, mode = 'city', touched = false;
const small = () => innerWidth <= 860;
function look(m) { mode = m; paintCamBtn(); }
function paintCamBtn() {
  const b = $('#ideaCam'); if (!b) return;
  b.hidden = !map || X.reduce || (!job?.k && mode === 'city');
  b.textContent = mode === 'follow' ? 'Show whole area' : job?.k ? 'Follow the tanker' : 'Show whole area';
}
function goal() {
  if (mode === 'follow' && job?.k && !X.reduce) {
    const k = job.k, c = toLL(k.at);
    // face where the road goes next, not every kink in it
    let i = k.seg; while (i < k.pts.length - 1 && k.cum[i] < k.s + 420) i++;
    const a = k.pts[i], h = gap(a, k.at) > 60 ? Math.atan2(a[0] - k.at[0], a[1] - k.at[1]) * 180 / Math.PI : cam.bearing;
    const parked = job.phase === 'filling' || job.phase === 'pouring';
    return { lng: c[0], lat: c[1], zoom: (small() ? 15.7 : 16.3) + (parked ? .5 : 0), pitch: 60, bearing: parked ? cam.bearing + 6 : h, r: 2.4, rz: 1.3, rb: .8 };
  }
  const w = map.getContainer().clientWidth - (small() ? 0 : 420), h = map.getContainer().clientHeight - (small() ? 405 : 0);
  return { lng: 78.299, lat: 17.4465, zoom: clamp(Math.log2(Math.min(w / 720, h / 560)) + 12.1, 10.7, 13), pitch: 48, bearing: -14, r: 1.7, rz: 1.5, rb: 1.5 };
}
function moveCam(dt) {
  if (!map || mode === 'free') return;
  const g = goal(), snap = X.reduce || !cam.live;
  const f = r => snap ? 1 : 1 - Math.exp(-dt * r);
  const db = ((g.bearing - cam.bearing + 540) % 360) - 180;
  if (!snap && mode === 'city' && Math.abs(g.zoom - cam.zoom) < .002 && Math.abs(g.lng - cam.lng) < 2e-6 && Math.abs(db) < .02) return;
  cam.lng += (g.lng - cam.lng) * f(g.r); cam.lat += (g.lat - cam.lat) * f(g.r);
  cam.zoom += (g.zoom - cam.zoom) * f(g.rz); cam.pitch += (g.pitch - cam.pitch) * f(g.rz); cam.bearing += db * f(g.rb);
  cam.live = true;
  map.jumpTo({ center: [cam.lng, cam.lat], zoom: cam.zoom, pitch: cam.pitch, bearing: cam.bearing });
}

/* ---------- tilted city map ---------- */
const lineData = pts => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map(toLL) } });
function style3d() {
  const s = X.style(), i = s.layers.findIndex(l => l.id === 'building');
  const [b] = s.layers.splice(i, 1);
  const at = s.layers.findIndex(l => l.id === 'road-name');
  s.sources.route = { type: 'geojson', data: lineData([[0, 0], [0, 0]]) };
  s.sources.edge = { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[EDGE_LNG, 17.385], [EDGE_LNG, 17.53]] } } };
  const wide = ['interpolate', ['exponential', 1.5], ['zoom'], 11, 4, 14, 8, 17, 22];
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  s.layers.splice(at, 0,
    { id: 'edge', type: 'line', source: 'edge', paint: { 'line-color': '#E8F4FF', 'line-width': 1.5, 'line-opacity': .5, 'line-dasharray': [3, 4] } },
    { id: 'route-glow', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#5FE0FF', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 14, 17, 48], 'line-opacity': .2, 'line-blur': 8 } },
    { id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#5FE0FF', 'line-width': wide } },
    { ...b, id: 'building', type: 'fill-extrusion', minzoom: 13, paint: {
      'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, '#1B3E60', 30, '#2A5C88', 90, '#4384B5'],
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, ['*', 1.3, ['coalesce', ['get', 'render_height'], 8]]],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': .88 } });
  return s;
}
let lastRoute = 0;
function drawRoute(now) {
  const t = performance.now(); if (!now && t - lastRoute < 120) return; lastRoute = t;
  const src = map?.getSource?.('route'); if (!src) return;
  const k = job?.k, on = k && (job.phase === 'toFill' || job.phase === 'toGate');
  src.setData(lineData(on ? [k.at, ...k.pts.slice(k.seg + 1)] : [[0, 0], [0, 0]]));
  const c = job?.phase === 'toFill' ? '#FFB938' : '#5FE0FF';
  if (now) { map.setPaintProperty('route', 'line-color', c); map.setPaintProperty('route-glow', 'line-color', c); }
}
const chip = (cls, html) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; return e; };
async function startMap() {
  await X.loadGL();
  const ml = window.maplibregl;
  cam = { lng: GATE[1], lat: GATE[0], zoom: 15, pitch: 60, bearing: 40, live: !X.reduce };       // opens at the gate, then pulls back over the city
  map = new ml.Map({ container: 'ideaMap', style: style3d(), center: [cam.lng, cam.lat], zoom: cam.zoom, pitch: cam.pitch, bearing: cam.bearing, antialias: true,
    minZoom: 10, maxZoom: 17.5, maxPitch: 65, scrollZoom: false, attributionControl: false, fadeDuration: 100 });
  map.addControl(new ml.AttributionControl({ compact: small() }), small() ? 'top-right' : 'bottom-left');
  map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
  const pad = () => map.setPadding(small() ? { top: 105, left: 0, right: 0, bottom: 362 } : { top: 0, left: 0, bottom: 0, right: 400 });
  let wide = innerWidth; pad(); map.on('resize', () => { pad(); if (innerWidth !== wide) { wide = innerWidth; cam.live = false; } });
  for (const ev of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart']) map.on(ev, e => { if (e.originalEvent) look('free'); });
  // zoom buttons move the map themselves, so let go of the camera first
  map.getContainer().querySelectorAll('.maplibregl-ctrl-group button').forEach(b => b.addEventListener('click', () => look('free'), true));

  ozPin = new ml.Marker({ element: chip('oz-pin', `<span class="oz-ring"></span><img src="${X.photo}" alt=""><b>Ozone Heights</b>`), anchor: 'bottom', offset: [0, -14] }).setLngLat([GATE[1], GATE[0]]).addTo(map);
  stations.forEach(s => new ml.Marker({ element: chip('fill-pin', '<div class="depot"></div><b>Filling point</b>'), anchor: 'center' }).setLngLat(toLL(node[s.n])).addTo(map));
  new ml.Marker({ element: chip('edge-pin', 'Gachibowli<span>: tankers turn back here</span>'), anchor: 'right', offset: [-8, 0] }).setLngLat([EDGE_LNG, 17.4285]).addTo(map);
  fleet.forEach(k => { k.tag = chip('tk-tag', ''); k.mark = new ml.Marker({ element: k.tag, anchor: 'bottom', offset: [0, -16] }).setLngLat(toLL(k.at)).addTo(map); });
  if (small()) map.once('load', () => { const a = document.querySelector('.stage .maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open'); });
  map.once('style.load', () => { drawRoute(true); addTrucks3d().catch(() => {}); });
}
function tags() {
  ozPin?.setOffset([0, -14 - clamp((map.getZoom() - 14) * 60, 0, small() ? 62 : 118)]);     // rises so the tanker stays visible at the gate
  for (const k of fleet) {
    if (!k.mark) continue;
    const mine = k === job?.k, t = state(k), ping = performance.now() - k.ping < 1300, sel = job ? k === job.want && !job.k && job.yes : ready[litresWanted] && k === offer[litresWanted];
    k.mark.setLngLat(toLL(k.at));
    const near = mine && mode !== 'city' && three;                  // lift the tag clear of the big tanker
    if (mine || k.up) { k.up = near; k.mark.setOffset([0, near ? -(small() ? 66 : 92) : -16]); }
    const key = t + mine + (mine && job.phase) + sel + ping;
    if (key !== k.key) { k.key = key; k.tag.className = `maplibregl-marker maplibregl-marker-anchor-bottom tk-tag ${t.toLowerCase()}${mine ? ' mine' : ''}${sel ? ' sel' : ping ? ' ping' : ''}${mine && job.phase === 'pouring' ? ' off' : ''}`; k.tag.innerHTML = `<b>${k.id}</b> ${t}`; }
  }
}

/* ---------- the tankers themselves, in 3D ---------- */
let three = null;
function truckModel(T) {
  const g = new T.Group(), mat = (c, o = {}) => new T.MeshLambertMaterial({ color: c, ...o });
  const steel = mat('#EDF3F8'), dark = mat('#10161D'), cabM = mat('#F7FAFC'), glass = mat('#17324A', { emissive: '#0B2238' }), chrome = mat('#93A7B8');
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
  const box = (x, y, z) => new T.BoxGeometry(x, y, z);
  // rounded cab, drawn from the side and pulled across
  const side = new T.Shape();
  side.moveTo(0, 0); side.lineTo(2.15, 0); side.quadraticCurveTo(2.3, 0, 2.3, .2); side.lineTo(2.26, 1.15); side.lineTo(1.88, 2.3); side.quadraticCurveTo(1.8, 2.5, 1.55, 2.5); side.lineTo(.15, 2.5); side.quadraticCurveTo(0, 2.5, 0, 2.35);
  const cabG = new T.ExtrudeGeometry(side, { depth: 2.3, bevelEnabled: true, bevelSize: .07, bevelThickness: .07, bevelSegments: 2, curveSegments: 6 });
  add(cabG, cabM, 2.35, 1.15, .75, Math.PI / 2);
  add(box(.06, 2.1, .95), glass, 4.5, 0, 2.52, 0, -.32);
  for (const y of [-1.24, 1.24]) add(box(1.05, .05, .75), glass, 3.55, y, 2.5);
  add(box(.16, 2.35, .3), dark, 4.72, 0, .82); add(box(.05, 1.5, .42), dark, 4.71, 0, 1.4);
  // chassis, tank, end caps, bands
  add(box(8.9, 1.05, .32), dark, .05, 0, .78);
  const R = 1.22, tank = new T.Group(); tank.position.set(-1.2, 0, 2.3); tank.scale.set(1, 1, .95); g.add(tank);
  const cyl = (r, l, m, x) => { const o = new T.Mesh(new T.CylinderGeometry(r, r, l, 32), m); o.rotation.z = Math.PI / 2; o.position.x = x; tank.add(o); return o; };
  cyl(R, 5.7, steel, 0);
  for (const s of [-1, 1]) { const c = new T.Mesh(new T.SphereGeometry(R, 28, 14), steel); c.scale.x = .3; c.position.x = s * 2.85; tank.add(c); }
  const band = mat('#5FE0FF', { emissive: '#0B5F7A' }); cyl(R + .025, 1.5, band, 0);
  for (const x of [-2.5, -1.25, 1.25, 2.5]) cyl(R + .035, .09, chrome, x);
  add(new T.CylinderGeometry(.34, .34, .22, 18), chrome, -1.2, 0, 3.52, Math.PI / 2);
  add(box(4.6, .34, .05), chrome, -1.2, 0, 3.5);
  // wheels
  const wg = new T.CylinderGeometry(.56, .56, .42, 22), hub = new T.CylinderGeometry(.24, .24, .44, 14);
  for (const x of [3.3, -2.35, -3.6]) for (const y of [-1.02, 1.02]) { add(wg, dark, x, y, .56); add(hub, chrome, x, y, .56); }
  // lights, and a soft beam on the road ahead
  const lamp = new T.MeshBasicMaterial({ color: '#FFF3CF' }), tail = new T.MeshBasicMaterial({ color: '#FF3B30' });
  for (const y of [-.85, .85]) { add(box(.08, .42, .24), lamp, 4.8, y, 1); add(box(.06, .3, .2), tail, -4.42, y, .95); }
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d');
  const gr = c.createRadialGradient(0, 32, 2, 0, 32, 62); gr.addColorStop(0, 'rgba(255,238,190,.85)'); gr.addColorStop(1, 'rgba(255,238,190,0)');
  c.fillStyle = gr; c.beginPath(); c.moveTo(0, 26); c.lineTo(64, 2); c.lineTo(64, 62); c.lineTo(0, 38); c.fill();
  const beam = new T.Mesh(new T.PlaneGeometry(9, 6), new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), transparent: true, depthWrite: false }));
  beam.position.set(9.2, 0, .08); g.add(beam);
  const shade = new T.Mesh(new T.CircleGeometry(1, 28), new T.MeshBasicMaterial({ color: '#02070D', transparent: true, opacity: .42, depthWrite: false }));
  shade.scale.set(5.6, 2, 1); shade.position.z = .03; g.add(shade);
  g.userData.band = band;
  return g;
}
async function addTrucks3d() {
  const T = await loadThree(), o = window.maplibregl.MercatorCoordinate.fromLngLat([GATE[1], GATE[0]], 0), u = o.meterInMercatorCoordinateUnits();
  const scene = new T.Scene(), eye = new T.Camera();
  scene.add(new T.HemisphereLight('#DCEEFF', '#1B3A5C', 2.1));
  const sun = new T.DirectionalLight('#FFF1D6', 2.6); sun.position.set(-.5, -.7, 1); scene.add(sun);
  fleet.forEach(k => { k.mesh = truckModel(T); scene.add(k.mesh); });
  // the arrow over your tanker, and a tall ring of light where it's going
  const arrow = new T.Mesh(new T.ConeGeometry(.9, 1.7, 4), new T.MeshLambertMaterial({ color: '#5FE0FF', emissive: '#1590B5' })); arrow.rotation.x = -Math.PI / 2; scene.add(arrow);
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 64; const c = cv.getContext('2d'), gr = c.createLinearGradient(0, 64, 0, 0);
  gr.addColorStop(0, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 4, 64);
  const ring = new T.Mesh(new T.CylinderGeometry(1, 1, 1, 40, 1, true), new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), transparent: true, side: T.DoubleSide, depthWrite: false })); ring.rotation.x = Math.PI / 2; scene.add(ring);
  const waves = [0, .5].map(at => { const m = new T.Mesh(new T.RingGeometry(.955, 1, 96), new T.MeshBasicMaterial({ color: '#5FE0FF', transparent: true, side: T.DoubleSide, depthWrite: false })); m.userData.at = at; m.visible = false; m.position.z = 4; scene.add(m); return m; });
  const base = new T.Matrix4().makeTranslation(o.x, o.y, 0).scale(new T.Vector3(u, -u, u));
  let gl3;
  map.addLayer({ id: 'tankers', type: 'custom', renderingMode: '3d',
    onAdd(m, gl) { gl3 = new T.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true }); gl3.autoClear = false; },
    render(gl, m) {
      const z = map.getZoom(), mpp = 40075016 * Math.cos(GATE[0] * Math.PI / 180) / (512 * 2 ** z);
      const size = (small() ? .85 : 1) * (z < 13 ? 40 : 40 + (z - 13) * 31) * mpp / 9;      // stays readable from far away
      const now = performance.now() / 1000, mine = job?.k;
      for (const k of fleet) {
        const s = size * (k === mine ? 1.15 : 1);
        k.mesh.position.set(k.at[0], k.at[1], 0); k.mesh.rotation.z = k.angle; k.mesh.scale.setScalar(s);
        const full = k.level > .5; if (k.mesh.userData.full !== full) { k.mesh.userData.full = full; const b = k.mesh.userData.band; b.color.set(full ? '#5FE0FF' : '#FFB938'); b.emissive.set(full ? '#0B5F7A' : '#6B4300'); }
      }
      arrow.visible = !!mine && mode !== 'city';
      if (mine) { arrow.position.set(mine.at[0], mine.at[1], size * (5.4 + Math.sin(now * 3) * .25)); arrow.scale.setScalar(size * .7); arrow.rotation.y = now * 1.6; }
      const to = job?.phase === 'toFill' || job?.phase === 'filling' ? node[job.station.n] : [0, 0], pour = job?.phase === 'pouring' || job?.phase === 'filling';
      ring.position.set(to[0], to[1], size * 2.5); ring.scale.set(size * 6, size * 5, size * 6);
      ring.material.color.set(to[0] || to[1] ? '#FFB938' : '#5FE0FF'); ring.material.opacity = pour ? .75 + .25 * Math.sin(now * 4) : .7;
      const L = job?.phase === 'calling' && !job.yes && !X.reduce && job.look;
      waves.forEach(m => { m.visible = !!L; if (!L) return; const f = (L.t * .55 + m.userData.at) % 1; m.scale.setScalar(Math.max(1, f * 9500)); m.material.opacity = .75 * (1 - f); });
      eye.projectionMatrix.fromArray(m.defaultProjectionData?.mainMatrix ?? m).multiply(base);
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      gl3.resetState(); gl3.clearDepth(); gl3.render(scene, eye);
    } });
  three = gl3;
}

/* ---------- corner radar (and the whole map, if 3D isn't available) ---------- */
let paths = null, big = null;
function radar(cv, full) {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (!w) return;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  paths ||= [0, 1, 2, 3].map(c => { const p = new Path2D(); roadLines.filter(r => r.cls === c).forEach(r => r.pts.forEach((q, i) => i ? p.lineTo(q[0], -q[1]) : p.moveTo(q[0], -q[1]))); return p; });
  const c = cv.getContext('2d'), k = !full && job?.k, at = k ? k.at : [900, 500];
  const scale = k ? w / 3400 : full ? Math.min(w - (small() ? 0 : 400), h - (small() ? 352 : 0)) / 14500 : w / 15500;
  const rot = k && !X.reduce ? -(cam?.bearing || 0) * Math.PI / 180 : 0;
  const ox = full && !small() ? w / 2 - 200 : w / 2, oy = full && small() ? h / 2 - 176 : k ? h * .62 : h / 2;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = full ? '#0D2239' : '#0A1A2C'; c.fillRect(0, 0, w, h);
  c.translate(ox, oy); c.rotate(rot); c.scale(scale, scale); c.translate(-at[0], at[1]);
  c.lineCap = c.lineJoin = 'round';
  ['#22466A', '#33638F', '#5A8FBD', '#FFB938'].forEach((col, i) => { c.strokeStyle = col; c.lineWidth = [1, 1.4, 2, 2.6][i] * (k ? 1.5 : 1) / scale; c.stroke(paths[i]); });
  if (job?.k && (job.phase === 'toFill' || job.phase === 'toGate')) {
    c.beginPath(); c.moveTo(job.k.at[0], -job.k.at[1]); job.k.pts.slice(job.k.seg + 1).forEach(p => c.lineTo(p[0], -p[1]));
    c.strokeStyle = job.phase === 'toFill' ? '#FFD98A' : '#5FE0FF'; c.lineWidth = 5 / scale; c.stroke();
  }
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const dot = (p, r, col, txt, stick) => {
    const x = (p[0] - at[0]) * scale, y = -(p[1] - at[1]) * scale;
    let px = ox + x * cs - y * sn, py = oy + x * sn + y * cs;
    if (stick) { px = clamp(px, r + 3, w - r - 3); py = clamp(py, r + 3, h - r - 3); }        // targets stay on the rim
    c.beginPath(); c.arc(px, py, r, 0, 7); c.fillStyle = col; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#06101B'; c.stroke();
    if (txt) { c.font = '600 12px Inter, sans-serif'; c.fillStyle = '#fff'; c.fillText(txt, px + r + 5, py + 4); }
  };
  stations.forEach(s => dot(node[s.n], 3.5, '#276EF1', full && 'Filling point', job?.station === s));
  fleet.forEach(t => t !== job?.k && dot(t.at, 4, t.level > .5 ? '#5FE0FF' : '#FFB938', full && `${t.id} ${state(t)}`));
  if (job?.phase === 'calling' && !job.yes && !X.reduce) { const f = (job.look.t * .55) % 1; c.beginPath(); c.arc(ox + (0 - at[0]) * scale, oy + at[1] * scale, f * 9500 * scale, 0, 7); c.strokeStyle = `rgba(95,224,255,${1 - f})`; c.lineWidth = 2; c.stroke(); }
  dot([0, 0], 6.5, '#fff', full && 'Ozone Heights', true);
  if (job?.k) dot(job.k.at, 7, job.k.level > .5 ? '#5FE0FF' : '#FFB938', full && `Tanker ${job.k.id}`);
}

/* ---------- run ---------- */
let raf = 0, last = 0, slow = 0, quick = 0, pickAt = 0;
function frame(now) {
  if (!X.isOn()) { raf = 0; return; }                 // stops when you leave the tab
  raf = requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
  fleet.forEach(k => { if (!(k === job?.k && (job.phase === 'filling' || job.phase === 'pouring'))) stepTruck(k, dt); });
  stepJob(dt); moveCam(dt); tags(); drawRoute();
  if (map && three) map.triggerRepaint();
  if (now - quick > 50) { quick = now; if (big) radar(big, true); else radar($('#ideaRadar')); if (job?.k) tickPhone(); }
  if (!job && now - pickAt > (CAPS.every(c => ready[c]) ? 1000 : 110)) { pickAt = now; tickOffers(now); paintPicker(); }
  if (now - slow > 1000) { slow = now; if (!job) tickPhone(); }
  drawToys(dt); drawScan();
}
function resume() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } map?.resize(); }

function start(opts) {
  X = opts;
  buildRoads(window.TANKBAD_ROADS);
  makeFleet();
  const near = CAPS.map(closest).sort(() => Math.random() - .5);         // the first two on offer always differ: one full, one empty
  near[0].level = 1; near[1].level = 0;
  $('#phBody').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.l) choose(+b.dataset.l);
    if (b.dataset.rate) rate(+b.dataset.rate);
    if (b.dataset.act === 'book') book();
    if (b.dataset.act === 'hang') hangUp();
    if (b.dataset.act === 'again') { job = null; look('city'); say(IDLE); openPicker(); }
  });
  $('#phBody').addEventListener('keydown', e => {
    const b = e.target.closest('.pk'); if (!b || !/^Arrow/.test(e.key)) return;
    e.preventDefault(); choose(+b.dataset.l === CAPS[0] ? CAPS[1] : CAPS[0], true);
  });
  $('#ideaCam').addEventListener('click', () => look(mode === 'follow' || !job?.k ? 'city' : 'follow'));
  openPicker(1500); say(IDLE);
  openStudio().catch(() => {});                       // no 3D: the flat toy is drawn instead
  const sp = $('#phSplash');
  requestAnimationFrame(() => { $('#ideaPhone').classList.add('up'); if (X.reduce) sp.remove(); else { sp.classList.add('go'); setTimeout(() => sp.classList.add('away'), 1750); setTimeout(() => sp.remove(), 2500); } });
  startMap().catch(() => {                            // no 3D on this device: draw the same thing flat
    big = document.createElement('canvas'); big.className = 'idea-flat'; $('#ideaMap').replaceChildren(big); $('#ideaRadar').hidden = true; map = null;
  });
  resume();
}
return { start, resume, peek: () => ({ fleet, job, offer, ready, toys, studio: !!studio, quote, stations, map, node, gateNode, way, EDGE_LNG, toLL, mode, three: !!three, big: !!big }) };
})();
