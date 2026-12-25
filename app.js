/* ==========================================================
   Tankbad — prototype logic (no backend; everything is simulated
   and saved in this browser's localStorage)
   ========================================================== */
(() => {
'use strict';

/* ---------------- edit these ---------------- */
const CONFIG = {
  founderName: 'Bhavish Reddy Maddela',   // ← founder card beside the Charminar photo
  founderRole: 'Founder',
  founderAge: 16,                       // update this on your birthday; it changes everywhere
  founderLinkedIn: 'https://www.linkedin.com/in/bhavish-reddy-maddela-683812313/',
  founderPhoto: 'photos/founder.jpg',
  ozonePhotos: ['photos/ozone-heights.png', 'photos/ozone-heights.jpg'],
  sameDayFee: 300,                     // extra per round delivered today
};

const SIZES = [
  { id: '10k', litres: 10000, name: 'Standard', price: 1450, note: 'The everyday society refill', w: 84 },
  { id: '20k', litres: 20000, name: 'Bada tanker', price: 2600, note: 'Fills a big sump in one go', w: 112 },
];

// First community — located from OpenStreetMap (Rajapushpa Lifestyle City, Tellapur)
const SEED = [
  { id: 'ozone-heights', name: 'Ozone Heights', area: 'Tellapur', lat: 17.44299, lng: 78.27683, landmark: 'Rajapushpa Lifestyle City',
    type: 'Gated community', seed: true },
];

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const litres = n => n.toLocaleString('en-IN') + ' L';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3400);
}

/* ---------------- map pin ---------------- */
const pinIcon = (cls = '', ring = false) => window.L && L.divIcon({
  className: 'pin ' + cls,
  html: `<svg viewBox="0 0 28 36"><path d="M14 1S2 15 2 23a12 12 0 0 0 24 0C26 15 14 1 14 1Z"/><circle cx="14" cy="23" r="4.5"/></svg>${ring ? '<span class="ring"></span>' : ''}`,
  iconSize: cls.includes('flag') ? [36, 46] : [28, 36],
  iconAnchor: cls.includes('flag') ? [18, 45] : [14, 35],
  popupAnchor: [0, -34],
});

/* ---------------- the Tankbad map: midnight city, glowing water, amber highways ---------------- */
const MAP = {
  land: '#0D2239', built: '#11293F', green: '#123A3C', water: '#1C8FD6', shore: '#7FE0FF',
  building: '#193A5A', minor: '#22466A', mid: '#33638F', main: '#5A8FBD', highway: '#FFB938', highwayEdge: '#6B4A12',
  rail: '#3A5D80', label: '#E8F4FF', labelDim: '#9DBAD3', halo: '#0A1A2C',
};
function tankbadStyle() {
  const src = { source: 'tb', type: 'line' };
  const cls = (...c) => ['match', ['get', 'class'], c, true, false];
  const w = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
  const name = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  const text = (color, width = 1.4) => ({ 'text-color': color, 'text-halo-color': MAP.halo, 'text-halo-width': width });
  const road = (id, classes, color, width, extra = {}) => ({ id, ...src, 'source-layer': 'transportation', filter: cls(...classes), layout: round, paint: { 'line-color': color, 'line-width': width }, ...extra });
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { tb: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': MAP.land } },
      { id: 'built', type: 'fill', source: 'tb', 'source-layer': 'landuse', filter: cls('residential', 'commercial', 'industrial', 'retail'), paint: { 'fill-color': MAP.built } },
      { id: 'green', type: 'fill', source: 'tb', 'source-layer': 'landcover', filter: cls('wood', 'grass'), paint: { 'fill-color': MAP.green, 'fill-opacity': .75 } },
      { id: 'park', type: 'fill', source: 'tb', 'source-layer': 'park', paint: { 'fill-color': MAP.green, 'fill-opacity': .8 } },
      { id: 'shore-glow', ...src, 'source-layer': 'water', paint: { 'line-color': MAP.shore, 'line-width': w(9, 3, 14, 12), 'line-blur': w(9, 3, 14, 12), 'line-opacity': .45 } },
      { id: 'water', type: 'fill', source: 'tb', 'source-layer': 'water', paint: { 'fill-color': MAP.water } },
      { id: 'stream', ...src, 'source-layer': 'waterway', layout: round, paint: { 'line-color': MAP.water, 'line-width': w(9, .6, 14, 2.4) } },
      { id: 'building', type: 'fill', source: 'tb', 'source-layer': 'building', minzoom: 13, paint: { 'fill-color': MAP.building } },
      { id: 'rail', ...src, 'source-layer': 'transportation', filter: cls('rail', 'transit'), paint: { 'line-color': MAP.rail, 'line-width': 1.2, 'line-dasharray': [4, 3] } },
      road('road-minor', ['minor', 'service', 'track'], MAP.minor, w(11, .3, 14, 2, 17, 9), { minzoom: 11 }),
      road('road-mid', ['secondary', 'tertiary'], MAP.mid, w(9, .5, 14, 3.6, 17, 14)),
      road('road-main', ['primary'], MAP.main, w(8, .7, 14, 4.6, 17, 17)),
      road('highway-edge', ['motorway', 'trunk'], MAP.highwayEdge, w(7, 2, 14, 9, 17, 24)),
      road('highway', ['motorway', 'trunk'], MAP.highway, w(7, .9, 14, 4.6, 17, 15)),
      { id: 'road-name', type: 'symbol', source: 'tb', 'source-layer': 'transportation_name', minzoom: 13, filter: cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary'),
        layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: text(MAP.labelDim) },
      { id: 'water-name', type: 'symbol', source: 'tb', 'source-layer': 'water_name', layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-max-width': 7 }, paint: { 'text-color': '#EAFBFF', 'text-halo-color': '#1573B0', 'text-halo-width': 1.4 } },
      { id: 'place-small', type: 'symbol', source: 'tb', 'source-layer': 'place', minzoom: 11, filter: cls('suburb', 'village', 'neighbourhood', 'quarter'),
        layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': w(11, 11, 15, 14), 'text-max-width': 8, 'text-padding': 8 }, paint: text(MAP.labelDim) },
      { id: 'place-big', type: 'symbol', source: 'tb', 'source-layer': 'place', filter: cls('city', 'town'),
        layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': ['match', ['get', 'class'], 'city', 18, 13], 'text-max-width': 8 }, paint: text(MAP.label, 1.8) },
    ],
  };
}
// the drawing library is only fetched when a map is first needed, so the home page stays light
let glReady;
function loadGL() {
  const script = u => new Promise((ok, no) => { const s = document.createElement('script'); s.src = u; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  return glReady ||= (async () => {
    const c = document.createElement('canvas');
    if (!(c.getContext('webgl2') || c.getContext('webgl'))) throw new Error('no WebGL');
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css'; document.head.appendChild(l);
    await script('https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js');
    await script('https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.0.22/leaflet-maplibre-gl.js');
  })();
}
function addBase(m) {
  loadGL().then(() => {
    L.maplibreGL({ style: tankbadStyle(), interactive: false }).addTo(m);
    m.attributionControl.addAttribution('<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
  }).catch(() => {                                         // very old phones: plain map, tinted to match
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'osm-night',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
  });
}

/* ==========================================================
   ROUTER + water wipe
   ========================================================== */
const VIEWS = ['story', 'idea', 'drive', 'join'];
let current = null;
function route() {
  const h = (location.hash || '#story').slice(1).replace(/^book$/, 'idea');   // old #book links still work
  show(VIEWS.includes(h) ? h : 'story');
}
function show(v) {
  if (v === current) return;
  const swap = () => {
    $$('.view').forEach(s => { s.hidden = s.dataset.view !== v; });
    $$('[data-tab]').forEach(a => a.setAttribute('aria-current', a.dataset.tab === v ? 'page' : 'false'));
    document.body.dataset.view = v;
    window.scrollTo({ top: 0, behavior: 'instant' });
    current = v;
    if (v === 'story') initHook();
    if (v === 'story' && spotMap) setTimeout(() => spotMap.invalidateSize(), 80);
    if (v === 'idea') initIdea();
    if (v === 'join') initCalls();
  };
  if (current === null) return swap();
  if (reduce) {                                   // reduced motion: a quiet cross-fade only
    const w = $('#wipe'); w.className = 'wipe fade in';
    setTimeout(() => { swap(); w.className = 'wipe fade'; }, 160);
    return;
  }
  if (wipeBusy) { wipeNext = v; return; }         // queue the latest tab if clicked mid-animation
  tankerWipe(v, swap);
}

/* Tab transition: a Tankbad tanker drives in from the left pulling a black curtain,
   the next tab is swapped in behind it, then the tanker drives off to the right. */
const TAB_LABEL = { story: 'Home', idea: 'Demonstration of the idea', drive: 'Drive with us', join: 'Communities' };
let wipeBusy = false, wipeNext = null;
function tankerWipe(v, swap) {
  const w = $('#wipe');
  wipeBusy = true;
  $('#wipeLabel').textContent = TAB_LABEL[v] || '';
  w.className = 'wipe run';
  void w.offsetWidth;                             // restart from the left edge
  w.classList.add('in');
  setTimeout(() => {
    swap();
    w.classList.remove('in'); w.classList.add('out');
    setTimeout(() => {
      w.className = 'wipe';
      wipeBusy = false;
      if (wipeNext && wipeNext !== current) { const n = wipeNext; wipeNext = null; show(n); } else wipeNext = null;
    }, 620);
  }, 640);
}
addEventListener('hashchange', route);

// in-page section links (e.g. "Meet the founder") glide instead of jumping
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]'); if (!a) return;
  const id = a.getAttribute('href').slice(1);
  if (!id || VIEWS.includes(id)) return;
  const el = document.getElementById(id);
  if (!el || el.closest('.view')?.hidden) return;
  e.preventDefault();
  const top = el.getBoundingClientRect().top + scrollY - (parseInt(getComputedStyle(document.documentElement).getPropertyValue('--top')) || 64);
  window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
});

/* ==========================================================
   01 — THE IDEA
   ========================================================== */
function initStory() {
  // pricing rows (ride-app style fare cards)
  const truck = '<svg viewBox="0 0 188 82"><use href="#truck" width="188" height="82"/></svg>';
  $('#priceGrid').innerHTML = SIZES.map(s => `
    <div class="fare">${truck}<div><h3>${litres(s.litres)}</h3><p>${esc(s.note)}</p></div><b>${inr(s.price)}</b></div>`).join('') + `
    <div class="fare"><span class="f-ic"><svg viewBox="0 0 64 64"><circle cx="32" cy="34" r="22" fill="#fff"/><path d="M32 20v15l9 6" fill="none" stroke="#000" stroke-width="4.5" stroke-linecap="round"/></svg></span>
      <div><h3>Same-day</h3><p>Extra per round</p></div><b>+${inr(CONFIG.sameDayFee)}</b></div>`;

  $$('[data-founder-name]').forEach(e => e.textContent = CONFIG.founderName);
  $$('[data-founder-age]').forEach(e => e.textContent = CONFIG.founderAge);
  $$('[data-founder-role]').forEach(e => e.textContent = CONFIG.founderRole);
  $$('[data-founder-initials]').forEach(e => e.textContent = CONFIG.founderName.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase());
  if (/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(CONFIG.founderLinkedIn))
    $$('[data-founder-linkedin]').forEach(el => { el.href = CONFIG.founderLinkedIn; el.hidden = false; });
  // founder photo: save it as photos/founder.jpg and it replaces the monogram
  const probe = new Image();
  probe.onload = () => $$('[data-founder-photo]').forEach(img => {
    img.src = CONFIG.founderPhoto; img.hidden = false; img.closest('figure,.f-avatar')?.classList.add('has-photo');
  });
  probe.src = CONFIG.founderPhoto;
  // Ozone Heights photo: use the first file that exists
  (function tryOzone(list) {
    if (!list.length) return;
    const pr = new Image();
    pr.onload = () => $$('[data-ozone-photo]').forEach(img => {
      img.src = list[0]; img.hidden = false; img.closest('.spot-map')?.classList.add('has-photo');
    });
    pr.onerror = () => tryOzone(list.slice(1));
    pr.src = list[0];
  })(CONFIG.ozonePhotos);
  initFilm(); initLine();

  // load the Ozone Heights map only when it scrolls near
  const el = $('#spotMap');
  if (el && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { initSpotMap(); io.disconnect(); } }, { rootMargin: '300px' });
    io.observe(el);
  } else initSpotMap();
}
let spotMap;
function initSpotMap() {
  if (spotMap || !window.L || !$('#spotMap')) { if (spotMap) setTimeout(() => spotMap.invalidateSize(), 60); return; }
  const c = SEED[0];
  spotMap = L.map('spotMap', { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false })
    .setView([c.lat + .0025, c.lng], 14);
  addBase(spotMap);
  L.circle([c.lat, c.lng], { radius: 900, color: '#5FE0FF', weight: 1.5, opacity: .8, fillColor: '#5FE0FF', fillOpacity: .12, interactive: false }).addTo(spotMap);
  L.marker([c.lat, c.lng], { icon: pinIcon('flag', true) }).bindTooltip('Ozone Heights', { className: 'tip', direction: 'top', offset: [0, -44], permanent: true }).addTo(spotMap);
}

/* ---------------- the water: three waves and a bright edge, shared by the opening and the calls question ---------------- */
function paintWater(c, w, h, q, level, slosh, time) {
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  if (level < .003) return;
  c.setTransform(q, 0, 0, q, 0, 0);
  const small = w <= 860, top = h * (1 - level), calm = Math.min(1, level * 4.5), amp = ((small ? 5 : 9) + slosh * (small ? 16 : 34)) * calm;
  const wave = (x, k) => top + k * Math.min(13, h * .014) * calm + Math.sin(x * .0062 + time * (1.1 + k * .25) + k * 2) * amp + Math.sin(x * .0131 - time * (1.6 - k * .2) + k) * amp * .45;
  const line = k => { for (let x = 0; x <= w + 12; x += 12) x ? c.lineTo(x, wave(x, k)) : c.moveTo(0, wave(0, k)); };
  const body = c.createLinearGradient(0, top, 0, Math.max(h, top + h * .5)); body.addColorStop(0, '#1C8FD6'); body.addColorStop(.45, '#0C5C9C'); body.addColorStop(1, '#052A4E');
  [['#5FE0FF', .38], ['#2FA8E0', .6], [body, 1]].forEach(([col, a], k) => {
    c.globalAlpha = a * Math.min(1, level * 25); c.fillStyle = col; c.beginPath(); line(k); c.lineTo(w + 12, h + 2); c.lineTo(0, h + 2); c.closePath(); c.fill();
  });
  c.globalAlpha = .75 * calm; c.strokeStyle = '#C8F4FF'; c.lineWidth = small ? 1.5 : 2; c.beginPath(); line(2); c.stroke();
  c.globalAlpha = 1;
}

/* ==========================================================
   THE OPENING (hook.js) and the "why" that lights up as you read
   ========================================================== */
const addScript = u => new Promise((ok, no) => { const s = document.createElement('script'); s.src = u; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
let roadsReady; const loadRoads = () => roadsReady ||= addScript('roads.js?v=1');
let hookLoad;
function initHook() {
  if (hookLoad) { hookLoad.then(() => TankbadHook.resume()).catch(() => {}); return; }
  const roads = loadRoads(); roads.catch(() => {});
  hookLoad = addScript('hook.js?v=10').then(() => TankbadHook.start({ reduce, roads, paintWater, isOn: () => current === 'story' }));
  hookLoad.catch(() => $('#hook').classList.remove('intro', 'live'));           // the words never depend on the lights
}
function initWhy() {
  const p = $('#whyBig'); if (!p || reduce) return;
  p.innerHTML = p.textContent.trim().split(/\s+/).map(w => `<span>${esc(w)}</span>`).join(' ');
  const words = $$('span', p);
  const tick = () => {
    if (current !== 'story') return;
    const r = p.getBoundingClientRect(), f = (innerHeight * .88 - r.top) / (r.height + innerHeight * .3);
    words.forEach((w, i) => w.classList.toggle('lit', i / words.length < f));
  };
  addEventListener('scroll', tick, { passive: true }); addEventListener('resize', tick); tick();
}

/* ==========================================================
   DRIVE WITH US + sharing: one tap copies a ready message
   ========================================================== */
const MESSAGE = {
  drive: () => `వాటర్ ట్యాంకర్ ఉందా? మాతో కలిసి నడపండి.
మీరు నీళ్ళు తీసుకెళ్తే, డబ్బులు నేరుగా మీకే ఇస్తారు.
మొదటి డ్రైవర్ల కోసం చూస్తున్నాం.

Have a water tanker? Drive with us.
You bring the water. They pay you directly.
We’re looking for our first drivers.
${CONFIG.founderName}, ${CONFIG.founderRole}, Tankbad`,
  calls: () => `${callsAsked > 1 ? `My last water tanker took ${callsAsked >= 30 ? '30+' : callsAsked} calls. It should take one.` : 'Getting a water tanker should take one call.'}
A ${CONFIG.founderAge}-year-old in Hyderabad is fixing it with Tankbad, starting at Ozone Heights. How many calls did yours take?`,
  idea: () => `Tankbad: the escape from endless calls for water.
A ${CONFIG.founderAge}-year-old in Hyderabad built this before the Manjira cut and the summer hit. Book a tanker in the demo and watch it come.`,
};
function shareText(kind) {
  const live = /^https?:$/.test(location.protocol) && !/^(localhost|127\.|\[)/.test(location.host);      // no link until the site is online
  return MESSAGE[kind]() + (live ? `\n${location.origin}${location.pathname}#${{ drive: 'drive', calls: 'join' }[kind] || 'story'}` : '');
}
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch {}
  const t = document.createElement('textarea'); t.value = s; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch {}
  t.remove(); return ok;
}
function initShare() {
  $('#driveMsg').textContent = shareText('drive');
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-share]'); if (!b) return;
    const ok = await copyText(shareText(b.dataset.share)), te = b.dataset.share === 'drive';
    toast(ok ? (te ? 'కాపీ అయింది. ఇప్పుడు WhatsApp‌లో పంపండి. Copied. Now send it on WhatsApp.' : 'Copied. Now paste it in a message and send it.') : 'Couldn’t copy. Please try once more.');
    if (!ok) return;
    b.classList.add('copied'); setTimeout(() => b.classList.remove('copied'), 2600);
  });
}

/* ==========================================================
   THE DEMONSTRATION (idea.js + roads.js, fetched when the tab is first opened)
   ========================================================== */
let ideaLoad;
function initIdea() {
  if (ideaLoad) { ideaLoad.then(() => TankbadIdea.resume()).catch(() => {}); return; }
  ideaLoad = Promise.all([loadRoads(), addScript('idea.js?v=12')]).then(() => TankbadIdea.start({
    loadGL, style: tankbadStyle, reduce, photo: CONFIG.ozonePhotos[0], isOn: () => current === 'idea',
    price: l => inr(SIZES.find(s => s.litres === l).price),
  }));
  ideaLoad.catch(() => { ideaLoad = null; toast('The map could not load. Check your connection and open this tab again.'); });
}

/* ==========================================================
   COMMUNITIES: Ozone Heights first, and one question.
   Drag the number; every call takes water away. "Make it one call" brings it back.
   ========================================================== */
let callsAsked = 0, callsWake = null;                 // the number the visitor picked, and how to wake the drawing
function initCalls() {
  if (callsWake) { callsWake(); return; }
  const box = $('#calls'), cv = $('canvas', box), c = cv.getContext('2d'), inp = $('#callsIn'), num = $('#callsNum'), unit = $('#callsUnit'), say = $('#callsSay'), fix = $('#callsFix'), demo = $('#callsDemo');
  const MAX = 30, WORDS = [
    [1, () => 'One call. That’s how water should work.'],
    [5, n => `You could’ve booked ${n} autos by now.`],
    [11, () => 'That’s not booking. That’s chasing.'],
    [20, () => 'Half your morning gone. Still no water.'],
    [29, () => 'At this point, you work for the tanker.'],
    [MAX, () => '30 calls for one tanker. Hyderabad, this is serious.'],
  ];
  let w = 0, h = 0, q = 1, raf = 0, seen = false, last = 0, time = 0, slosh = 0, n = 1, level = 0, shown = 0, glide = null, touched = false, fixed = false;
  const size = () => { w = box.clientWidth; h = box.clientHeight; q = Math.min(1.5, devicePixelRatio || 1); cv.width = Math.round(w * q); cv.height = Math.round(h * q); };
  const want = () => .86 - .78 * (n - 1) / (MAX - 1);
  const words = () => {
    const v = Math.round(n); if (v === shown && !glide) return;
    shown = v; num.textContent = v >= MAX ? MAX + '+' : v; unit.textContent = v === 1 ? 'call' : 'calls'; num.parentNode.classList.toggle('max', v >= MAX);
    say.textContent = fixed && v === 1 ? 'One call. That’s Tankbad.' : WORDS.find(x => v <= x[0])[1](v);
    inp.value = v; inp.style.setProperty('--p', (v - 1) / (MAX - 1)); inp.setAttribute('aria-valuetext', `${v} ${v === 1 ? 'call' : 'calls'}. ${say.textContent}`);
    fix.hidden = v === 1; demo.hidden = v !== 1;
  };
  const go = (to, secs) => { if (reduce) { n = to; glide = null; shown = 0; words(); wake(); } else glide = { from: n, to, secs, t: 0 }; };
  const pick = v => { touched = true; fixed = false; glide = null; n = Math.max(1, Math.min(MAX, v)); if (Math.round(n) > 1) callsAsked = Math.round(n); words(); wake(); };
  const frame = now => {
    if (!seen || current !== 'join') { raf = 0; return; }
    raf = reduce ? 0 : requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; time += dt;
    if (glide) { glide.t += dt / glide.secs; const f = Math.min(1, glide.t), e = f * f * (3 - 2 * f); n = glide.from + (glide.to - glide.from) * e; if (f === 1) { glide = null; shown = 0; } words(); }
    const was = level; level = reduce ? want() : level + (want() - level) * Math.min(1, dt * 3.4);
    if (dt) slosh += (Math.min(1, Math.abs(level - was) / dt * 1.2) - slosh) * Math.min(1, dt * 2.6);
    paintWater(c, w, h, q, level, slosh, reduce ? 0 : time);
  };
  const wake = () => { if (!w || box.clientWidth !== w || box.clientHeight !== h) size(); if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  inp.addEventListener('input', () => pick(+inp.value));
  fix.addEventListener('click', () => { touched = fixed = true; const keys = document.activeElement === fix; go(1, 1.1); if (keys) { demo.hidden = false; demo.focus({ preventScroll: true }); } });
  // drag anywhere on the water, not only on the handle
  let grab = null;
  box.addEventListener('pointerdown', e => { if (!e.target.closest('a,button,input')) grab = { x: e.clientX, y: e.clientY, n, id: e.pointerId, on: false }; });
  box.addEventListener('pointermove', e => {
    if (!grab || e.pointerId !== grab.id) return;
    const dx = e.clientX - grab.x;
    if (!grab.on) { if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - grab.y)) return; grab.on = true; grab.n = n; grab.x = e.clientX; box.setPointerCapture(e.pointerId); return; }
    pick(grab.n + dx / inp.clientWidth * (MAX - 1));
  });
  for (const ev of ['pointerup', 'pointercancel']) box.addEventListener(ev, () => { grab = null; });
  addEventListener('resize', () => { if (current === 'join') wake(); });
  let first = true;
  new IntersectionObserver(es => {
    seen = es[0].isIntersecting; if (!seen) return;
    wake(); if (es[0].intersectionRatio > .45 && first) { first = false; if (!touched) go(12, 2.4); }           // move once on its own, so people see it can move
  }, { threshold: [0, .5] }).observe(box);
  callsWake = wake; words();
}

/* ---------------- cinematic film: pinned photo scenes driven by scroll ---------------- */
function initFilm() {
  const sec = $('#film'); if (!sec) return;
  const phs = $$('.film-ph', sec), lines = $$('.film-line', sec), dots = $$('.film-dots i', sec), bar = $('#filmBar');
  const n = phs.length;
  const tick = () => {
    if (current !== 'story') return;
    const r = sec.getBoundingClientRect(), span = sec.offsetHeight - innerHeight;
    const p = Math.max(0, Math.min(1, -r.top / Math.max(1, span)));
    const seg = Math.min(n - 1, Math.floor(p * n)), local = p * n - seg;   // which scene, how far through it
    phs.forEach((im, i) => {
      im.classList.toggle('on', i === seg);
      // slow Ken Burns push on the active photo, settled on the others
      im.style.transform = i === seg && !reduce ? `scale(${(1.14 - local * 0.1).toFixed(4)})` : 'scale(1.04)';
    });
    lines.forEach((l, i) => l.classList.toggle('on', i === seg));
    dots.forEach((d, i) => d.classList.toggle('on', i <= seg));
    bar.style.width = (p * 100).toFixed(1) + '%';
  };
  addEventListener('scroll', () => requestAnimationFrame(tick), { passive: true });
  addEventListener('resize', tick);
  tick();
}

/* ---------------- the Tankbad line: route through Hyderabad that fills as you scroll ---------------- */
function initLine() {
  const body = $('.hline-body'); if (!body) return;
  const fill = $('#hlineFill'), truck = $('#hlineTruck'), stops = $$('.stop', body);
  const track = $('.hline-track', body);
  let lastH = 0, lastDrip = 0;
  // water drops shaken loose from the tanker while it moves
  const drip = (y, dir) => {
    if (reduce) return;
    const d = document.createElement('i');
    d.className = 'drip';
    d.style.top = (y + (dir > 0 ? -6 : 30)) + 'px';
    d.style.setProperty('--dx', ((Math.random() - .5) * 70).toFixed(0) + 'px');
    d.style.setProperty('--s', (.6 + Math.random() * .7).toFixed(2));
    track.appendChild(d);
    setTimeout(() => d.remove(), 1100);
  };
  const tick = () => {
    if (current !== 'story') return;
    const r = body.getBoundingClientRect();
    const focus = innerHeight * 0.55;                                     // the line "arrives" at mid-screen
    const h = Math.max(0, Math.min(r.height, focus - r.top));
    fill.style.height = h + 'px';
    truck.style.transform = `translate(-50%, ${h.toFixed(1)}px)`;
    const moving = h > 0 && h < r.height;
    truck.classList.toggle('moving', moving);
    const now = performance.now();
    if (moving && Math.abs(h - lastH) > 2 && now - lastDrip > 55) {
      lastDrip = now; drip(h, h - lastH);
      if (Math.abs(h - lastH) > 24) drip(h, h - lastH);                   // fast scroll: more spray
    }
    lastH = h;
    stops.forEach(s => {
      const dot = s.querySelector('.stop-dot').getBoundingClientRect();
      const passed = dot.top + dot.height / 2 - r.top <= h;
      if (passed && !s.classList.contains('passed')) {                    // splash once when the tanker reaches a stop
        s.classList.remove('splash'); void s.offsetWidth; s.classList.add('splash');
      }
      s.classList.toggle('passed', passed);
    });
  };
  addEventListener('scroll', () => requestAnimationFrame(tick), { passive: true });
  addEventListener('resize', tick);
  tick();
}

/* ---------------- motion: reveal, ripple ---------------- */
function initMotion() {
  const els = $$('[data-reveal]');
  if (reduce || !('IntersectionObserver' in window)) els.forEach(e => e.classList.add('in'));
  else {
    const io = new IntersectionObserver(es => es.forEach(en => {
      if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
    }), { rootMargin: '0px 0px -10% 0px', threshold: .06 });
    els.forEach(e => io.observe(e));
  }

  document.addEventListener('pointerdown', e => {
    const b = e.target.closest('.btn'); if (!b || reduce) return;
    const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height);
    const i = document.createElement('span');
    i.className = 'rip';
    i.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    b.appendChild(i); setTimeout(() => i.remove(), 700);
  });
}

/* ---------------- boot ---------------- */
initStory();
initMotion();
initShare();
route();
initWhy();
})();
