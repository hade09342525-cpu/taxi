import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, onAuthStateChanged, signOut }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, addDoc, deleteDoc, collection, query, where, onSnapshot, updateDoc, runTransaction, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { firebaseConfig, ADMIN_EMAILS, SUPPORT } from './config.js';

const configured = !firebaseConfig.apiKey.startsWith("YOUR");
let auth, db;
if (configured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}
const isAdminEmail = e => ADMIN_EMAILS.some(a => a.toLowerCase() === (e || '').toLowerCase());
const waLink = text => `https://wa.me/${SUPPORT.whatsapp}?text=${encodeURIComponent(text || '')}`;

/* ---------- التسعير ---------- */
const VEHICLES = {
  car:   { label: 'سيارة',       perKm: 250 },  // 25000 قديمة للكيلو
  motor: { label: 'دراجة نارية', perKm: 75 }    // 7500 قديمة للكيلو
};
const fareNew = (km, type) => Math.round(VEHICLES[type].perKm * km / 5) * 5;

/* ---------- الأيقونات ---------- */
const ic = {
  tag:'<path d="M20 12l-8 8-9-9V3h8z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  bolt:'<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  map:'<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  phone:'<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  locate:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  eye:'<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
  power:'<path d="M18.4 6.6a9 9 0 1 1-12.8 0M12 2v10"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
  wallet:'<path d="M20 7H5a2 2 0 0 1 0-4h13v4zM3 5v14a2 2 0 0 0 2 2h15V7M16 14h2"/>'
};
const svg = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ic[n]}</svg>`;
const logo = (s = 30) => `<svg class="logo" style="width:${s}px;height:${s}px" viewBox="0 0 32 32" aria-hidden="true"><use href="#logo"/></svg>`;

const GLYPH = {
  car: '<rect x="6" y="15" width="20" height="8" rx="3"/><path d="M9.5 15.5l1.6-4.3h9.8l1.6 4.3z"/><circle class="w" cx="11" cy="23.2" r="2.3"/><circle class="w" cx="21" cy="23.2" r="2.3"/>',
  motor: '<circle class="w2" cx="9" cy="22" r="4"/><circle class="w2" cx="23" cy="22" r="4"/><path class="ln" d="M9 22l5-8h6l3 8M14 14l-2-3h-3M20 14l1-3h3"/>'
};
const vIcon = t => `<svg class="vi" viewBox="0 0 32 32" aria-hidden="true">${GLYPH[t] || GLYPH.car}</svg>`;
const driverSvg = t => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="44" height="44"><style>.w{fill:#F2B705;stroke:#14313A;stroke-width:1.8}.w2{fill:none;stroke:#14313A;stroke-width:2}.ln{fill:none;stroke:#14313A;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}</style><circle cx="16" cy="16" r="15" fill="#F2B705" stroke="#fff" stroke-width="2"/><g fill="#14313A" transform="translate(3.2,3.4) scale(.8)">${GLYPH[t] || GLYPH.car}</g></svg>`;

/* ---------- الحالة ---------- */
const ACTIVE = ['searching', 'accepted', 'ontrip'];
const STATUS_AR = { searching: 'بالانتظار', accepted: 'الكابتن بالطريق', ontrip: 'بالرحلة', done: 'مكتملة', cancelled: 'ملغاة' };
/* ---------- تفضيلات المستخدم (محفوظة على جهازه) ---------- */
const APP_VERSION = '1.2.0';
const PREF = {
  get(k, d) { try { const v = localStorage.getItem('ay_' + k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('ay_' + k, v); } catch (e) {} }
};
function applyTheme(t) {
  const r = document.documentElement;
  if (t === 'light' || t === 'dark') { r.dataset.theme = t; r.style.colorScheme = t; }
  else { delete r.dataset.theme; r.style.colorScheme = ''; }
}
applyTheme(PREF.get('theme', 'auto'));

const S = {
  booting: true, currency: PREF.get('cur', 'new') === 'old' ? 'old' : 'new', user: null, profile: null, signingUp: false,
  authMode: 'login', authRole: 'customer', authVehicle: 'car', vehicle: 'car', err: '', showPw: false,
  pickup: null, dest: null, pickupName: '', destName: '', km: null, route: null, routeSteps: [], centerName: '', paymentMethod: 'cash',
  nav: { enabled: false, route: [], steps: [], stepIndex: 0, lastRouteAt: 0, lastOrigin: null, lastTargetStatus: null, currentLoc: null, summary: '', instruction: 'اضغط بدء الملاحة لتفعيل التوجيه الصوتي.' },
  q: '', results: [], shownFare: undefined,
  orders: [], myOrder: null, open: [], skipped: new Set(), dismissed: null,
  available: false, busy: false, confirmCancel: false, audio: null,
  config: { commissionPct: 5, offerText: '', topupNumber: '' }, payments: [], topups: [], payLoaded: false, ordLoaded: false, promo: null, offerHidden: false,
  driverPage: 'home', walletRange: 'today',
  adm: { users: [], orders: [], payments: [], promos: [], topups: [] }, adminTab: 'home', payFor: null, promoType: 'percent', form: {}
};
let unsubs = [], openUnsub = null, prevOpen = new Set(), lastStatus = {}, paintKey = '';
let M = null, watchId = null, lastSent = 0;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => (S.currency === 'new' ? n : n * 100).toLocaleString('en-US') + ' ل.س';
const ms = o => o.createdAt?.toMillis?.() ?? Date.now();
const latest = list => [...list].sort((a, b) => ms(b) - ms(a))[0] || null;
const wide = () => innerWidth >= 820;
const initial = n => esc((n || '?').trim().charAt(0));
const firstName = n => (n || '').trim().split(/\s+/)[0];
const fmtDate = o => new Date(ms(o)).toLocaleString('ar', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const sum = (list, f) => list.reduce((s, x) => s + (f(x) || 0), 0);
const num = v => Number(String(v ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,٬،\s]/g, '')) || 0;
const commOf = x => Math.round((x.fareNew || 0) * (x.commissionPct ?? S.config.commissionPct ?? 5) / 100);

/* الرصيد المسبق = كل الشحنات - عمولات الرحلات المكتملة */
const balanceNew = () => sum(S.payments, p => p.amountNew) - sum(S.orders.filter(x => x.status === 'done'), commOf);
const hasCredit = () => S.payLoaded && S.ordLoaded && balanceNew() > 0;
const canWork = () => openAllowed() && hasCredit();

function haversine(a, b) {
  const R = 6371, r = x => x * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// نطاق جغرافي احتياطي لسوريا؛ نتائج البحث نفسها تُفلتر أيضاً برمز الدولة sy.
function inSyriaBounds(p) { return !!p && p.lat >= 32.0 && p.lat <= 37.6 && p.lng >= 35.4 && p.lng <= 42.6; }
function speakArabic(text) {
  if (!S.nav.enabled || !('speechSynthesis' in window) || !text) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'ar'; u.rate = 0.96; u.pitch = 1; speechSynthesis.speak(u); } catch (e) {}
}
function maneuverText(step) {
  const m = step?.maneuver || {}, road = step?.name ? ` باتجاه ${step.name}` : '';
  const mod = m.modifier || '';
  const words = { straight: 'تابع مستقيماً', slight_left: 'ميل قليلاً إلى اليسار', left: 'انعطف يساراً', sharp_left: 'انعطف يساراً بشدة', slight_right: 'ميل قليلاً إلى اليمين', right: 'انعطف يميناً', sharp_right: 'انعطف يميناً بشدة', uturn: 'قم بالدوران للخلف' };
  if (m.type === 'arrive') return 'وصلت إلى وجهتك.';
  if (m.type === 'depart') return 'ابدأ السير.' + road;
  if (m.type === 'roundabout' || m.type === 'rotary') return `ادخل الدوار${m.exit ? ` وخذ المخرج ${m.exit}` : ''}${road}`;
  return (words[mod] || 'تابع الطريق') + road + (Number(step?.distance) > 80 ? ` بعد ${Math.round(step.distance)} متر` : ' الآن');
}
function simplify(pts, max) {
  if (pts.length <= max) return pts;
  const out = [];
  for (let i = 0; i < max; i++) out.push(pts[Math.round(i * (pts.length - 1) / (max - 1))]);
  return out;
}

/* ---------- تنبيهات وصوت وإشعارات الهاتف ---------- */
let toastT;
function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toastT); toastT = setTimeout(() => t.className = '', 3800);
}
function beep() {
  try {
    const c = S.audio, o = c.createOscillator(), g = c.createGain();
    o.connect(g); g.connect(c.destination); o.frequency.value = 880;
    g.gain.setValueAtTime(.001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(.25, c.currentTime + .03);
    g.gain.exponentialRampToValueAtTime(.001, c.currentTime + .6);
    o.start(); o.stop(c.currentTime + .6);
  } catch (e) {}
  navigator.vibrate?.([200, 100, 200]);
}
async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try { await navigator.serviceWorker.register('sw.js'); } catch (e) { console.warn('SW:', e.message); }
}
async function notify(title, body, tag = 'taxi') {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  const opt = { body, icon: 'icon-192.png', badge: 'icon-192.png', tag, renotify: true, vibrate: [200, 100, 200], lang: 'ar', dir: 'rtl' };
  try { const reg = await navigator.serviceWorker.ready; await reg.showNotification(title, opt); }
  catch (e) { try { new Notification(title, opt); } catch (e2) {} }
}
async function askNotif() {
  if (!('Notification' in window)) { toast('المتصفح ما بيدعم الإشعارات', true); return; }
  const r = await Notification.requestPermission();
  toast(r === 'granted' ? 'تمام، رح نبلّغك أول بأول' : 'ما انفعلت الإشعارات. فعّلها من إعدادات المتصفح.', r !== 'granted');
  render();
}

/* =====================================================================
   الخريطة: محوّل موحّد. MapLibre (OpenFreeMap) إذا اشتغل، وإلا Leaflet (OpenStreetMap)
   ===================================================================== */
const START = { lat: 33.5138, lng: 36.2765 };
const pinHtml = c => `<div class="pin" style="background:${c};color:${c}"></div>`;

function leafletAdapter(el) {
  const map = L.map(el, { zoomControl: false }).setView([START.lat, START.lng], 13);
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  const TILES = [
    { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', opt: { attribution: '© OpenStreetMap' } },
    { url: 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', opt: { subdomains: 'abc', attribution: '© OpenStreetMap' } },
    { url: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png', opt: { attribution: '© OpenStreetMap' } },
    { url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', opt: { subdomains: 'abcd', attribution: '© OpenStreetMap © CARTO' } }
  ];
  let idx = -1, tl = null, errs = 0;
  const nextTiles = () => {
    if (tl) map.removeLayer(tl);
    idx++;
    if (idx >= TILES.length) { toast('الخريطة ما عم تتحمّل. تأكد من الإنترنت أو جرّب شبكة تانية.', true); return; }
    errs = 0;
    const layer = tl = L.tileLayer(TILES[idx].url, { maxZoom: 19, ...TILES[idx].opt }).addTo(map);
    layer.on('tileerror', () => { if (layer === tl && ++errs === 4) nextTiles(); });
    layer.on('tileload', () => { if (layer === tl) errs = 0; });
  };
  nextTiles();
  const layers = L.layerGroup().addTo(map);
  let drv = null;
  return {
    kind: 'leaflet',
    clear: () => layers.clearLayers(),
    marker: (p, c) => L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', html: pinHtml(c), iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(layers),
    line: (pts, dashed) => {
      L.polyline(pts, { color: '#fff', weight: 9, opacity: .95 }).addTo(layers);
      L.polyline(pts, { color: '#14313A', weight: 5, dashArray: dashed ? '8 8' : null }).addTo(layers);
    },
    driver: (loc, t) => {
      if (drv) drv.setLatLng([loc.lat, loc.lng]);
      else drv = L.marker([loc.lat, loc.lng], { icon: L.divIcon({ className: '', html: driverSvg(t), iconSize: [44, 44], iconAnchor: [22, 22] }), zIndexOffset: 1000 }).addTo(map);
    },
    noDriver: () => { if (drv) { map.removeLayer(drv); drv = null; } },
    fit: pts => map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 16 }),
    center: () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; },
    setCenter: (lat, lng, z) => map.setView([lat, lng], z || map.getZoom()),
    onMove: fn => { map.on('movestart', () => fn('start')); map.on('moveend', () => fn('end')); },
    resize: () => map.invalidateSize(),
    destroy: () => { map.remove(); el.innerHTML = ''; }
  };
}

/* ===== إصلاح الحروف العربية المقطّعة =====
   MapLibre يرسم النص بدون ربط الحروف ولا اتجاه RTL إلا إذا حمّلنا إضافة mapbox-gl-rtl-text.
   من غيرها بتظهر "جرمانا" هيك: ج ر م ا ن ا. إذا فشل تحميل الإضافة منرجع تلقائياً لخريطة Leaflet. */
const RTL_PLUGINS = [
  'https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js',
  'https://cdn.jsdelivr.net/npm/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js',
  'https://cdn.jsdelivr.net/npm/@mapbox/mapbox-gl-rtl-text@0.2.3/dist/mapbox-gl-rtl-text.js'
];
let rtlReady = null;
const rtlLoaded = () => { try { return maplibregl.getRTLTextPluginStatus() === 'loaded'; } catch (e) { return false; } };
function ensureRtl() {
  if (rtlReady) return rtlReady;
  rtlReady = (async () => {
    if (!window.maplibregl) throw new Error('lib');
    if (rtlLoaded()) return;
    let last;
    for (const url of RTL_PLUGINS) {
      try {
        await Promise.race([
          maplibregl.setRTLTextPlugin(url, false),
          new Promise((_, no) => setTimeout(() => no(new Error('rtl-timeout')), 8000))
        ]);
        return;
      } catch (e) { last = e; if (rtlLoaded()) return; }
    }
    throw last || new Error('rtl');
  })();
  return rtlReady;
}
/* أسماء الأماكن بالعربي أولاً، وبدون تباعد بين الأحرف (التباعد بيفكّ اتصال الحروف العربية) */
function arabicLabels(map) {
  try {
    (map.getStyle().layers || []).forEach(l => {
      if (l.type !== 'symbol' || !l.layout) return;
      const tf = l.layout['text-field'];
      if (tf && JSON.stringify(tf).includes('name'))
        map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ar'], ['get', 'name'], ['get', 'name:latin']]);
      if (tf) map.setLayoutProperty(l.id, 'text-letter-spacing', 0);
    });
  } catch (e) { console.warn('arabicLabels:', e && e.message); }
}

/* خريطة متجهة حلوة ومجانية بالكامل: OpenFreeMap (بدون مفتاح وبدون بطاقة) */
function maplibreAdapter(el) {
  return ensureRtl().then(() => new Promise((resolve, reject) => {
    if (!window.maplibregl) return reject(new Error('lib'));
    let map, loaded = false, tileErrs = 0, tilesOK = false, markers = [], pending = null, drv = null, drvAnim = 0;
    try {
      map = new maplibregl.Map({
        container: el, style: 'https://tiles.openfreemap.org/styles/liberty',
        center: [START.lng, START.lat], zoom: 13, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false
      });
    } catch (e) { return reject(e); }
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left');
    const timer = setTimeout(() => { if (!loaded) { try { map.remove(); } catch (e) {} reject(new Error('timeout')); } }, 10000);

    const drawLine = (pts, dashed) => {
      const data = { type: 'Feature', geometry: { type: 'LineString', coordinates: pts.map(([a, b]) => [b, a]) } };
      if (map.getSource('route')) map.getSource('route').setData(data);
      else {
        map.addSource('route', { type: 'geojson', data });
        map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 10, 'line-opacity': .95 } });
        map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#14313A', 'line-width': 5 } });
      }
      map.setPaintProperty('route-line', 'line-dasharray', dashed ? [1.6, 1.6] : [1, 0]);
      map.setLayoutProperty('route-casing', 'visibility', 'visible');
      map.setLayoutProperty('route-line', 'visibility', 'visible');
    };
    const adapter = {
      kind: 'maplibre',
      clear: () => {
        markers.forEach(m => m.remove()); markers = []; pending = null;
        if (loaded && map.getLayer('route-line')) { map.setLayoutProperty('route-casing', 'visibility', 'none'); map.setLayoutProperty('route-line', 'visibility', 'none'); }
      },
      marker: (p, c) => {
        const e = document.createElement('div'); e.innerHTML = pinHtml(c);
        markers.push(new maplibregl.Marker({ element: e.firstChild }).setLngLat([p.lng, p.lat]).addTo(map));
      },
      line: (pts, dashed) => { if (!loaded) pending = [pts, dashed]; else drawLine(pts, dashed); },
      driver: (loc, t) => {
        if (!drv) {
          const e = document.createElement('div'); e.className = 'drvmk'; e.innerHTML = driverSvg(t);
          drv = { m: new maplibregl.Marker({ element: e }).setLngLat([loc.lng, loc.lat]).addTo(map), p: { lat: loc.lat, lng: loc.lng } };
          return;
        }
        const from = { ...drv.p }, t0 = performance.now();
        cancelAnimationFrame(drvAnim);
        const step = now => {
          const k = Math.min(1, (now - t0) / 900);
          drv.p = { lat: from.lat + (loc.lat - from.lat) * k, lng: from.lng + (loc.lng - from.lng) * k };
          drv.m.setLngLat([drv.p.lng, drv.p.lat]);
          if (k < 1) drvAnim = requestAnimationFrame(step);
        };
        drvAnim = requestAnimationFrame(step);
      },
      noDriver: () => { if (drv) { cancelAnimationFrame(drvAnim); drv.m.remove(); drv = null; } },
      fit: pts => { const b = new maplibregl.LngLatBounds(); pts.forEach(([a, c]) => b.extend([c, a])); map.fitBounds(b, { padding: 60, maxZoom: 16, duration: 700 }); },
      center: () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; },
      setCenter: (lat, lng, z) => map.easeTo({ center: [lng, lat], zoom: z || map.getZoom(), duration: 800 }),
      onMove: fn => { map.on('movestart', () => fn('start')); map.on('moveend', () => fn('end')); },
      resize: () => map.resize(),
      destroy: () => { try { map.remove(); } catch (e) {} el.innerHTML = ''; }
    };
    map.on('data', e => { if (e.dataType === 'source' && e.tile) tilesOK = true; });
    map.on('error', e => {
      if (!loaded) { clearTimeout(timer); try { map.remove(); } catch (x) {} reject(e.error || new Error('style')); return; }
      if (!tilesOK && ++tileErrs >= 6) fallbackToLeaflet();
    });
    map.once('load', () => {
      loaded = true; clearTimeout(timer);
      arabicLabels(map);
      if (pending) { drawLine(...pending); pending = null; }
      resolve(adapter);
    });
  }));
}

function bindMove() { if (M && !M.moveBound) { M.moveBound = true; M.onMove(onMapMove); } }

function fallbackToLeaflet() {
  if (M && M.kind === 'leaflet') return;
  if (M) M.destroy();
  M = leafletAdapter($('#map'));
  bindMove();
  paintKey = ''; paint(true); updateMapInset();
}

async function initMap() {
  const host = $('#map');
  try { M = await maplibreAdapter(host); }
  catch (e) {
    console.warn('MapLibre:', e && e.message); host.innerHTML = '';
    try { M = leafletAdapter(host); }
    catch (e2) {
      console.warn('Leaflet:', e2 && e2.message);
      host.innerHTML = '<div class="map-fail"><b>الخريطة ما اشتغلت</b><span>تأكد من الإنترنت وجرّب مرة تانية.</span><button class="btn" onclick="location.reload()">حدّث الصفحة</button></div>';
      toast('تعذّر تحميل الخريطة. تأكد من الإنترنت.', true);
      return;
    }
  }
  bindMove();
  updateMapInset(); paint(true); render();
}

/* الخريطة بتاخد المساحة الظاهرة فقط (فوق اللوحة) حتى يكون الدبوس بالمنتصف الفعلي */
let lastBottom = -1;
let sheetCollapsed = false;
function updateSheetToggle() {
  const sheet = $('#sheet'), btn = $('#sheetToggle');
  if (!sheet || !btn) return;
  const collapsed = sheetCollapsed && !wide();
  sheet.classList.toggle('collapsed', collapsed);
  btn.setAttribute('aria-expanded', String(!collapsed));
  btn.textContent = collapsed ? 'إظهار التفاصيل' : 'إخفاء التفاصيل';
}
function updateMapInset() {
  const wrap = $('#mapwrap'), sheet = $('#sheet');
  let b = 0;
  if (S.profile && !sheet.hidden && !wide()) {
    updateSheetToggle();
    b = Math.round(sheet.getBoundingClientRect().height);
  }
  if (b !== lastBottom) { wrap.style.bottom = b + 'px'; lastBottom = b; requestAnimationFrame(() => M?.resize()); }
}

/* ---------- رسم الخريطة من الحالة ---------- */
function paint(forceFit) {
  if (!M) return;
  const o = visibleOrder();
  const p = o ? o.pickup : S.pickup, d = o ? o.dest : S.dest;
  const storedRoute = o ? (o.route ? o.route.map(x => [x.lat, x.lng]) : null) : S.route;
  const driverMode = S.profile?.role === 'driver' && o && o.driverId === S.user?.uid && ['accepted','ontrip'].includes(o.status);
  const route = driverMode && S.nav.enabled && S.nav.route.length ? S.nav.route : storedRoute;
  M.clear();
  if (p) M.marker(p, '#1F7A5C');
  if (d) M.marker(d, '#D6452F');
  if (driverMode && S.nav.currentLoc) M.driver(S.nav.currentLoc, S.profile?.vehicle);
  else if (o && S.profile?.role === 'customer' && o.driverLoc && ['accepted', 'ontrip'].includes(o.status)) M.driver(o.driverLoc, o.driverVehicle);
  else M.noDriver();
  if (driverMode && S.nav.enabled && route?.length) M.line(route, false);
  else if (p && d) M.line(route || [[p.lat, p.lng], [d.lat, d.lng]], !route);
  const key = (o ? o.id : 'sel') + '|' + (p ? 1 : 0) + (d ? 1 : 0) + '|' + (driverMode && S.nav.enabled ? 'nav' : 'route');
  if ((forceFit || key !== paintKey) && route?.length) M.fit(route);
  else if ((forceFit || key !== paintKey) && p && d) M.fit([[p.lat,p.lng],[d.lat,d.lng]]);
  paintKey = key;
}

/* ---------- اختيار المكان بتحريك الخريطة ---------- */
let moveTimer;
function onMapMove(phase) {
  $('#cpin').classList.toggle('lift', phase === 'start');
  if (phase === 'end' && selecting()) { clearTimeout(moveTimer); moveTimer = setTimeout(updateCenterName, 700); }
}
async function updateCenterName() {
  if (!M || !selecting()) return;
  S.centerName = await placeName(M.center());
  const el = $('#cname'); if (el) el.textContent = S.centerName;
}

const geoCache = new Map();
async function placeName(p) {
  const k = p.lat.toFixed(4) + ',' + p.lng.toFixed(4);
  if (geoCache.has(k)) return geoCache.get(k);
  let name = 'نقطة على الخريطة';
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=ar&lat=${p.lat}&lon=${p.lng}`);
    const data = await r.json();
    const a = data.address || {};
    if (a.country_code !== 'sy' || !inSyriaBounds(p)) return 'موقع خارج نطاق الخدمة في سوريا';
    name = [a.road || a.pedestrian || a.neighbourhood, a.suburb || a.city_district || a.city || a.town].filter(Boolean).join('، ') || name;
  } catch (e) { name = 'تعذر التحقق من الموقع داخل سوريا'; }
  geoCache.set(k, name);
  return name;
}

let searchTimer, searchSeq = 0;
function onSearchInput(v) {
  S.q = v; clearTimeout(searchTimer); const mySeq = ++searchSeq;
  if (v.trim().length < 3) { if (S.results.length) { S.results = []; render(); } return; }
  searchTimer = setTimeout(async () => {
    try {
      const c = M ? M.center() : START;
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=7&addressdetails=1&accept-language=ar&countrycodes=sy&viewbox=35.4,37.6,42.6,32.0&bounded=1&q=${encodeURIComponent(v)}`);
      if (!r.ok) throw new Error('search-http');
      const j = await r.json();
      if (mySeq !== searchSeq) return;
      S.results = j.filter(x => x.address?.country_code === 'sy' && inSyriaBounds({lat:+x.lat,lng:+x.lon})).map(x => ({ name: x.display_name.split(/[,،]\s*/).slice(0, 3).join('، '), lat: +x.lat, lng: +x.lon }));
      if (!S.results.length) toast('ما لقينا هالمكان. جرّب اسم تاني.', true);
    } catch (e) { toast('البحث ما اشتغل. تأكد من الإنترنت.', true); }
    render();
  }, 650);
}

async function computeRoute() {
  const a = S.pickup, b = S.dest;
  if (!inSyriaBounds(a) || !inSyriaBounds(b)) { S.km = null; S.route = null; toast('على يمين شغّال ضمن سوريا بس، اختار نقطتين جوّاتها.', true); render(); return; }
  S.km = null; S.route = null; S.routeSteps = []; render();
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson&steps=true&alternatives=false`;
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('routing-http');
    const j = await r.json();
    const best = j.routes?.[0];
    if (j.code !== 'Ok' || !best || !Array.isArray(best.geometry?.coordinates) || best.geometry.coordinates.length < 2) throw new Error('no-route');
    const coords = best.geometry.coordinates.map(c => [c[1], c[0]]);
    if (!coords.every(([lat,lng]) => inSyriaBounds({lat,lng}))) throw new Error('route-outside');
    S.km = best.distance / 1000;
    S.route = coords;
    S.routeSteps = (best.legs || []).flatMap(l => l.steps || []);
  } catch (e) {
    console.warn('Route calculation failed:', e);
    S.km = null; S.route = null; S.routeSteps = [];
    toast('ما قدرنا نحسب الطريق هلق، وما بدنا نعطيك أجرة تخمين. جرّب بعد شوي.', true);
  }
  if (S.dest !== b) return;
  paint(true); render();
}

async function refreshDriverRoute(loc, force = false) {
  const o = S.myOrder;
  if (!S.nav.enabled || !o || !['accepted','ontrip'].includes(o.status) || !inSyriaBounds(loc)) return;
  const target = o.status === 'accepted' ? o.pickup : o.dest;
  const now = Date.now();
  const moved = !S.nav.lastOrigin || haversine(S.nav.lastOrigin, loc) >= 0.06;
  const targetChanged = S.nav.lastTargetStatus !== o.status;
  if (!force && !targetChanged && (!moved || now - S.nav.lastRouteAt < 18000)) return;
  S.nav.lastRouteAt = now; S.nav.lastOrigin = {lat:loc.lat,lng:loc.lng}; S.nav.lastTargetStatus = o.status;
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${loc.lng},${loc.lat};${target.lng},${target.lat}?overview=full&geometries=geojson&steps=true&alternatives=false`;
    const r = await fetch(url, {headers:{Accept:'application/json'}});
    if (!r.ok) throw new Error('routing-http');
    const j = await r.json(), best = j.routes?.[0];
    if (j.code !== 'Ok' || !best) throw new Error('no-route');
    S.nav.route = best.geometry.coordinates.map(c => [c[1],c[0]]);
    S.nav.summary = `${(best.distance / 1000).toFixed(1)} كم تقريباً · ${Math.max(1,Math.round(best.duration / 60))} دقيقة حسب بيانات الطريق`;
    S.nav.steps = (best.legs || []).flatMap(l => l.steps || []);
    S.nav.stepIndex = 0;
    S.nav.instruction = maneuverText(S.nav.steps[0]);
    speakArabic(S.nav.instruction);
    paint(true); render();
  } catch (e) {
    console.warn('Driver navigation route failed:', e);
    S.nav.instruction = 'تعذر تحديث المسار. تابع بحذر وأعد المحاولة عند توفر الاتصال.';
    render();
  }
}

function advanceNavigation(loc) {
  if (!S.nav.enabled || !S.nav.steps.length) return;
  const i = S.nav.stepIndex, step = S.nav.steps[i];
  const at = step?.maneuver?.location;
  if (!at) return;
  const d = haversine(loc, {lat:at[1],lng:at[0]});
  if (d < 0.035 && i < S.nav.steps.length - 1) {
    S.nav.stepIndex++;
    S.nav.instruction = maneuverText(S.nav.steps[S.nav.stepIndex]);
    speakArabic(S.nav.instruction);
  }
}

function clearSelection() {
  S.pickup = S.dest = S.km = S.route = null; S.routeSteps = []; S.paymentMethod = 'cash'; S.pickupName = S.destName = S.centerName = ''; S.promo = null; S.pcText = '';
  paintKey = ''; paint();
}

/* ---------- الخصم ---------- */
function discountOf(base) {
  const p = S.promo; if (!p) return 0;
  const d = p.type === 'percent' ? Math.round(base * p.value / 100 / 5) * 5 : p.value;
  return Math.min(base, Math.max(0, d));
}
const finalFare = type => { const b = fareNew(S.km, type); return b - discountOf(b); };

/* ---------- أي طلب نعرض الحين؟ ---------- */
function visibleOrder() {
  const o = S.myOrder;
  if (o && ACTIVE.includes(o.status)) return o;
  if (o && o.status === 'done' && o.id !== S.dismissed && Date.now() - (o.doneAt || ms(o)) < 30 * 60 * 1000) return o;
  if (S.profile?.role === 'driver' && S.available) return S.open.find(x => !S.skipped.has(x.id)) || null;
  return null;
}
const selecting = () => S.profile?.role === 'customer' && !visibleOrder() && !(S.pickup && S.dest);

function syncMap() {
  if (S.profile?.role === 'customer' && S.pickup && visibleOrder()) { S.pickup = S.dest = S.km = S.route = null; S.promo = null; }
  paint();
}

/* ---------- تتبع الكابتن ---------- */
function syncTracking() {
  const o = S.myOrder;
  const want = S.profile?.role === 'driver' && o && ['accepted', 'ontrip'].includes(o.status) && o.driverId === S.user?.uid;
  if (want) {
    if (watchId == null && navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(pos => {
        const now = Date.now();
        if (now - lastSent < 4000 || !S.myOrder) return;
        const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!inSyriaBounds(loc)) return;
        lastSent = now;
        S.nav.currentLoc = loc;
        updateDoc(orderRef(S.myOrder.id), { driverLoc: { lat: loc.lat, lng: loc.lng, t: now } }).catch(() => {});
        if (S.nav.enabled) { advanceNavigation(loc); refreshDriverRoute(loc); M?.setCenter(loc.lat, loc.lng, 16); paint(); }
      }, () => toast('فعّل الموقع ليشوفك الراكب على الخريطة.', true), { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 });
    }
  } else {
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (S.nav.enabled) { S.nav.enabled = false; S.nav.route = []; S.nav.steps = []; if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  }
}
function etaText(o) {
  if (!o.driverLoc) return '';
  const km = haversine(o.driverLoc, o.status === 'accepted' ? o.pickup : o.dest) * 1.3;
  const min = Math.max(1, Math.round(km / 25 * 60));
  return o.status === 'accepted' ? `الكابتن يوصلك خلال ~${min} دقيقة` : `باقي ~${min} دقيقة للوصول`;
}

/* ---------- Firebase: المستمعات ---------- */
function onErr(e) { console.error(e); S.err = 'في مشكلة بالاتصال، تأكد من النت وجرّب تاني.'; S.busy = false; render(); }

function stopListeners() {
  unsubs.forEach(u => u()); unsubs = [];
  if (openUnsub) { openUnsub(); openUnsub = null; }
  S.orders = []; S.myOrder = null; S.open = []; S.payments = []; S.topups = []; S.payLoaded = S.ordLoaded = false; lastTop = {}; paintKey = ''; prevOpen = new Set(); lastStatus = {};
  S.adm = { users: [], orders: [], payments: [], promos: [], topups: [] };
  if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  S.nav.enabled = false; S.nav.route = []; S.nav.steps = []; S.nav.currentLoc = null; S.nav.summary = ''; S.nav.lastTargetStatus = null; if ('speechSynthesis' in window) speechSynthesis.cancel();
}

let lastTop = {};
const statusMsg = { accepted: 'الكابتن قبل طلبك وهو جاييك', ontrip: 'بدأت الرحلة. الله يسلمك!', done: 'وصلت بالسلامة' };
const openAllowed = () => S.profile?.role === 'driver' && S.profile.approved === true && !S.profile.disabled;

function enforceCredit() {
  if (S.profile?.role !== 'driver') return;
  if (S.payLoaded && S.ordLoaded && S.available && !hasCredit()) {
    S.available = false;
    toast('خلص رصيدك. اشحن رصيدك لتكمل استقبال الطلبات.', true);
    notify('رصيدك خلص', 'اشحن رصيدك عبر سيرياتيل كاش لتستقبل طلبات.', 'credit');
  }
  syncOpenListener();
}

function syncOpenListener() {
  if (canWork() && !openUnsub) {
    openUnsub = onSnapshot(query(collection(db, 'orders'), where('status', '==', 'searching'), where('vehicleType', '==', S.profile.vehicle)), snap => {
      S.open = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(a) - ms(b));
      const fresh = S.open.filter(o => !prevOpen.has(o.id) && !S.skipped.has(o.id));
      if (S.available && fresh.length && !(S.myOrder && ACTIVE.includes(S.myOrder.status))) {
        beep(); toast('وصلك طلب جديد'); notify('طلب جديد', 'وصلك طلب جديد من راكب. افتح التطبيق لتقبله.', 'new-order');
      }
      prevOpen = new Set(S.open.map(o => o.id));
      syncMap(); render();
    }, onErr);
  } else if (!canWork() && openUnsub) { openUnsub(); openUnsub = null; S.open = []; }
}

function startListeners() {
  stopListeners();
  unsubs.push(onSnapshot(doc(db, 'config', 'app'), snap => {
    S.config = { commissionPct: 5, offerText: '', topupNumber: '', ...(snap.data() || {}) };
    render();
  }, () => {}));
  const role = S.profile.role;
  if (role === 'admin') return startAdminListeners();
  const field = role === 'customer' ? 'customerId' : 'driverId';
  unsubs.push(onSnapshot(query(collection(db, 'orders'), where(field, '==', S.user.uid)), snap => {
    S.orders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    S.myOrder = latest(S.orders);
    const o = S.myOrder;
    if (o && role === 'customer' && lastStatus[o.id] && lastStatus[o.id] !== o.status && statusMsg[o.status]) {
      toast(statusMsg[o.status]); notify('على يمين | ALA YAMIN', statusMsg[o.status], 'status');
    }
    S.orders.forEach(x => lastStatus[x.id] = x.status);
    if (role === 'driver') { S.ordLoaded = true; enforceCredit(); }
    syncTracking(); syncMap(); render();
  }, onErr));
  if (role === 'driver') {
    unsubs.push(onSnapshot(query(collection(db, 'payments'), where('driverId', '==', S.user.uid)), snap => {
      S.payments = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b) - ms(a));
      S.payLoaded = true; enforceCredit(); render();
    }, onErr));
    unsubs.push(onSnapshot(query(collection(db, 'topups'), where('driverId', '==', S.user.uid)), snap => {
      S.topups = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b) - ms(a));
      S.topups.forEach(t => {
        if (lastTop[t.id] === 'pending' && t.status === 'approved') { toast('تم شحن رصيدك'); notify('تم شحن رصيدك', 'صار فيك تستقبل الطلبات.', 'topup'); }
        if (lastTop[t.id] === 'pending' && t.status === 'rejected') toast('انرفض طلب الشحن. تواصل مع الدعم على واتساب ' + SUPPORT.display, true);
        lastTop[t.id] = t.status;
      });
      render();
    }, onErr));
    unsubs.push(onSnapshot(doc(db, 'users', S.user.uid), snap => {
      const d = snap.data(); if (!d) return;
      const wasApproved = S.profile.approved === true;
      S.profile = { ...S.profile, ...d };
      if (!wasApproved && d.approved === true) { toast('تم اعتماد حسابك! فعّل الاستقبال وابدأ.'); notify('تم اعتماد حسابك', 'تقدر تبدأ باستقبال الطلبات الحين.', 'approved'); }
      if (d.disabled) S.available = false;
      syncOpenListener(); syncMap(); render();
    }, onErr));
    syncOpenListener();
  }
}

function startAdminListeners() {
  const key = { users: 'users', orders: 'orders', payments: 'payments', promos: 'promos', topups: 'topups' };
  Object.keys(key).forEach(k => {
    unsubs.push(onSnapshot(collection(db, k), snap => {
      S.adm[k] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      render();
    }, onErr));
  });
}

/* ---------- تسجيل الدخول ---------- */
const authMsg = c => ({
  'auth/email-already-in-use': 'هالإيميل مسجّل عنا من قبل، جرّب سجّل دخولك.',
  'auth/invalid-credential': 'الإيميل أو كلمة السر مو مضبوطين، دقّق وجرّب تاني.',
  'auth/invalid-email': 'شكل الإيميل مو مزبوط، دقّق عليه.',
  'auth/weak-password': 'كلمة السر خفيفة، خليها 6 أحرف على الأقل.',
  'auth/missing-password': 'اكتب كلمة السر.',
  'auth/too-many-requests': 'محاولات كتيرة، خُد نفس واستنى شوي وجرّب تاني.'
}[c] || 'ما زبطت معنا هالمرة، جرّب تاني.');

function finishLogin(user, data) {
  S.user = user; S.profile = { ...data };
  if (isAdminEmail(user.email)) S.profile.role = 'admin';
  startListeners();
}

async function submitAuth() {
  const email = $('#em').value.trim(), pass = $('#pw').value;
  S.err = '';
  try {
    if (S.authMode === 'signup') {
      const name = $('#nm').value.trim(), phone = $('#ph').value.trim();
      const isDriver = S.authRole === 'driver';
      if (isDriver ? !/^\S+\s+\S+/.test(name) : name.length < 2) { S.err = isDriver ? 'اكتب الاسم الكامل (الاسم والكنية).' : 'اكتب اسمك لنعرف شو نناديك.'; render(); return; }
      if (!/^\+?[0-9\s-]{8,15}$/.test(phone)) { S.err = 'رقم الهاتف مو مزبوط، دقّق عليه.'; render(); return; }
      const profile = { name, phone, role: S.authRole };
      if (isDriver) {
        profile.vehicle = S.authVehicle; profile.approved = false; profile.disabled = false;
        if (S.authVehicle === 'car') {
          const carModel = $('#cm').value.trim(), plate = $('#pl').value.trim();
          if (!carModel || !plate) { S.err = 'اكتب نوع السيارة ورقم اللوحة.'; render(); return; }
          profile.carModel = carModel; profile.plate = plate;
        }
      }
      S.signingUp = true; S.busy = true; render();
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await setDoc(doc(db, 'users', cred.user.uid), profile);
      S.signingUp = false;
      finishLogin(cred.user, profile);
      toast('يا أهلا! صرت من عيلة على يمين'); navigator.vibrate?.([30, 40, 30]);
    } else {
      S.busy = true; render();
      await signInWithEmailAndPassword(auth, email, pass);
    }
  } catch (e) { S.signingUp = false; S.err = authMsg(e.code); }
  S.busy = false; render();
}

async function act(fn) {
  if (S.busy) return;
  S.busy = true; S.err = ''; render();
  try { await fn(); } catch (e) {
    console.error(e);
    S.err = (e && e.message) === 'taken' ? 'سبقك كابتن تاني على هالطلب، الجاي أقرب إن شاء الله.'
      : String((e && e.message) || '').startsWith('msg:') ? e.message.slice(4) : 'ما زبطت معنا هالمرة، جرّب تاني.';
    toast(S.err, true);
  }
  S.busy = false; render();
}

const orderRef = id => doc(db, 'orders', id);

const actions = {
  install: async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    try { await deferredInstall.userChoice; } catch (e) {}
    deferredInstall = null; S.canInstall = false; renderAuth();
  },
  login: submitAuth,
  forgot: async () => {
    const email = ($('#em')?.value || '').trim();
    S.err = ''; S.info = '';
    if (!email) { S.err = 'اكتب إيميلك بخانة الإيميل أولاً، وبعدها اضغط "نسيت كلمة السر".'; renderAuth(); return; }
    try {
      S.busy = true; renderAuth();
      await sendPasswordResetEmail(auth, email);
      S.info = 'انبعت رابط تغيير كلمة السر لإيميلك. شيك على الوارد وعلى السبام.';
    } catch (e) {
      S.err = { 'auth/invalid-email': 'شكل الإيميل مو مزبوط، دقّق عليه.', 'auth/missing-email': 'اكتب إيميلك أولاً.', 'auth/too-many-requests': 'محاولات كتيرة، خُد نفس واستنى شوي وجرّب تاني.' }[e.code] || 'ما قدرنا نبعت الرابط. جرّب مرة تانية.';
    }
    S.busy = false; renderAuth();
  },
  confirm: async () => {
    if (!M) return;
    const c = M.center();
    if (!inSyriaBounds(c)) { toast('اختيار المواقع متاح داخل سوريا فقط.', true); return; }
    const verifiedName = await placeName(c);
    if (verifiedName === 'موقع خارج نطاق الخدمة في سوريا' || verifiedName === 'تعذر التحقق من الموقع داخل سوريا') { toast('هذا الموقع خارج سوريا. اختر نقطة داخل سوريا.', true); return; }
    if (!S.pickup) {
      S.pickup = c; S.pickupName = verifiedName || S.centerName || '';
    } else if (!S.dest) {
      if (haversine(S.pickup, c) < 0.05) { toast('الوجهة قريبة كتير من الانطلاق، حرّك الخريطة شوي.', true); return; }
      S.dest = c; S.destName = verifiedName || S.centerName || '';
      computeRoute();
    }
    S.centerName = ''; paint(); render(); updateCenterName();
  },
  res: i => {
    const r = S.results[i]; if (!r || !M) return;
    S.results = []; S.q = ''; M.setCenter(r.lat, r.lng, 17); render();
  },
  applyPromo: () => act(async () => {
    const code = (S.pcText || ($('#pc') || {}).value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) return;
    const snap = await getDoc(doc(db, 'promos', code));
    const p = snap.exists() ? snap.data() : null;
    if (!p || !p.active) throw new Error('msg:الكود غير صحيح أو متوقف.');
    if (p.expiresAt && p.expiresAt < Date.now()) throw new Error('msg:انتهت صلاحية هالكود.');
    if (S.orders.some(o => o.promoCode === code && o.status !== 'cancelled')) throw new Error('msg:استخدمت هالكود من قبل.');
    S.promo = { code, type: p.type, value: Number(p.value) || 0 }; S.pcText = '';
    toast('تم تطبيق الخصم');
  }),
  removePromo: () => { S.promo = null; render(); },
  order: () => act(async () => {
    const [pn, dn] = [S.pickupName || await placeName(S.pickup), S.destName || await placeName(S.dest)];
    const route = simplify(S.route || [], 60).map(([lat, lng]) => ({ lat: +lat.toFixed(5), lng: +lng.toFixed(5) }));
    const base = fareNew(S.km, S.vehicle), disc = discountOf(base);
    await addDoc(collection(db, 'orders'), {
      customerId: S.user.uid, customerName: S.profile.name, customerPhone: S.profile.phone,
      pickup: S.pickup, dest: S.dest, pickupName: pn, destName: dn, route,
      km: S.km, vehicleType: S.vehicle, paymentMethod: S.paymentMethod || 'cash', paymentStatus: 'unpaid', fareNew: base - disc, discountNew: disc, promoCode: S.promo ? S.promo.code : null,
      status: 'searching', createdAt: serverTimestamp()
    });
    S.promo = null;
  }),
  cancel: () => { S.confirmCancel = true; render(); },
  cancelno: () => { S.confirmCancel = false; render(); },
  cancelyes: () => { S.confirmCancel = false; act(() => updateDoc(orderRef(S.myOrder.id), { status: 'cancelled' })); },
  accept: () => act(async () => {
    if (!hasCredit()) throw new Error('msg:رصيدك ما بيكفي. اشحن رصيدك أولاً.');
    const id = visibleOrder().id;
    await runTransaction(db, async tx => {
      const snap = await tx.get(orderRef(id));
      if (!snap.exists() || snap.data().status !== 'searching') throw new Error('taken');
      tx.update(orderRef(id), {
        status: 'accepted', driverId: S.user.uid,
        driverFirstName: firstName(S.profile.name), commissionPct: S.config.commissionPct ?? 5,
        driverVehicle: S.profile.vehicle || 'car', driverCar: S.profile.carModel || '', driverPlate: S.profile.plate || ''
      });
    });
  }),
  topup: () => act(async () => {
    const amt = Math.round(num(S.form.tpamt) / (S.currency === 'old' ? 100 : 1));
    const ref = (S.form.tpref || '').trim();
    if (!(amt > 0)) throw new Error('msg:اكتب مبلغ صحيح.');
    if (ref.length < 4) throw new Error('msg:اكتب رقم عملية التحويل.');
    await addDoc(collection(db, 'topups'), { driverId: S.user.uid, driverName: S.profile.name, amountNew: amt, ref, status: 'pending', createdAt: serverTimestamp() });
    S.form.tpamt = S.form.tpref = ''; toast('انرسل طلب الشحن. الإدارة رح تتأكد منه.');
  }),
  reject: () => { S.skipped.add(visibleOrder().id); syncMap(); render(); },
  navToggle: () => {
    if (!S.myOrder || !['accepted','ontrip'].includes(S.myOrder.status)) return;
    S.nav.enabled = !S.nav.enabled;
    if (S.nav.enabled) {
      if (!navigator.geolocation) { S.nav.enabled = false; toast('المتصفح لا يدعم تحديد الموقع.', true); return; }
      if (!S.nav.currentLoc) { navigator.geolocation.getCurrentPosition(pos => { S.nav.currentLoc = {lat:pos.coords.latitude,lng:pos.coords.longitude}; refreshDriverRoute(S.nav.currentLoc,true); paint(true); render(); }, () => { S.nav.enabled = false; toast('اسمح للموقع من إعدادات المتصفح أولاً.', true); render(); }, {enableHighAccuracy:true,timeout:12000}); }
      else refreshDriverRoute(S.nav.currentLoc,true);
      toast('تم تفعيل الملاحة الصوتية');
    } else { if ('speechSynthesis' in window) speechSynthesis.cancel(); S.nav.instruction = 'تم إيقاف الملاحة الصوتية.'; S.nav.route = []; S.nav.steps = []; paint(true); }
    render();
  },
  navRecenter: () => { if (S.nav.currentLoc && M) M.setCenter(S.nav.currentLoc.lat,S.nav.currentLoc.lng,17); else actions.locate(); },
  start: () => act(() => updateDoc(orderRef(S.myOrder.id), { status: 'ontrip' })),
  end: () => act(async () => { await updateDoc(orderRef(S.myOrder.id), { status: 'done', doneAt: Date.now() }); S.nav.enabled = false; if ('speechSynthesis' in window) speechSynthesis.cancel(); }),
  rate: n => act(() => updateDoc(orderRef(S.myOrder.id), { rating: n })),
  dismiss: () => { S.dismissed = S.myOrder.id; syncMap(); render(); },
  reset: () => { clearSelection(); render(); },
  hideOffer: () => { S.offerHidden = true; render(); },
  wallet: () => { S.driverPage = 'wallet'; render(); },
  home: () => { S.driverPage = 'home'; render(); },
  locate: () => {
    if (!navigator.geolocation) { toast('المتصفح ما بيدعم تحديد الموقع', true); return; }
    navigator.geolocation.getCurrentPosition(pos => {
      if (M) M.setCenter(pos.coords.latitude, pos.coords.longitude, 16);
    }, () => toast('ما قدرنا نحدد موقعك. فعّل الموقع من إعدادات المتصفح.', true), { enableHighAccuracy: true, timeout: 10000 });
  },
  avail: () => {
    if (!openAllowed()) { toast('حسابك لسا ما انعتمد من الإدارة.', true); return; }
    if (!S.available && !hasCredit()) { toast('رصيدك صفر. اشحن رصيدك أولاً لتستقبل الطلبات.', true); S.driverPage = 'wallet'; render(); return; }
    S.available = !S.available;
    if (S.available && !S.audio) { try { S.audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
    prevOpen = new Set(S.open.map(o => o.id));
    syncMap(); render();
  }
};

/* ---------- الواجهة: قطع صغيرة ---------- */
const errBox = () => S.err ? `<div class="status err" role="alert">${esc(S.err)}</div>` : '';

function fareBox(km, type, opt = {}) {
  const v = VEHICLES[type] || VEHICLES.car, base = fareNew(km, type || 'car'), disc = opt.discount || 0, total = base - disc;
  return `<div class="fare">
    <div><span>نوع المشوار</span><span>${v.label}</span></div>
    <div><span>المسافة</span><span>${km.toFixed(1)} كم</span></div>
    <div><span>سعر الكيلومتر</span><span>${money(v.perKm)}</span></div>
    ${disc ? `<div class="disc"><span>خصم ${esc(opt.code || '')}</span><span>- ${money(disc)}</span></div>` : ''}
    <div class="total"><span>الأجرة التقريبية</span><span data-fare="${total}">${money(total)}</span></div>
  </div>`;
}
const orderFare = o => fareBox(o.km, o.vehicleType, { discount: o.discountNew || 0, code: o.promoCode });

function tripCard(from, to) {
  return `<div class="trip">
    <div class="pt"><b class="d g"></b><div><small>الانطلاق</small><p>${esc(from || 'نقطة على الخريطة')}</p></div></div>
    <div class="vl"></div>
    <div class="pt"><b class="d r"></b><div><small>الوجهة</small><p>${esc(to || 'نقطة على الخريطة')}</p></div></div>
  </div>`;
}

function stepper(status) {
  const idx = { searching: 0, accepted: 1, ontrip: 2, done: 3 }[status];
  const labels = ['بحث عن كابتن', 'الكابتن بالطريق', 'بالرحلة', 'وصلت'];
  return `<ol class="steps" aria-label="مراحل الرحلة">${labels.map((l, i) =>
    `<li class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"><i></i><span>${l}</span></li>`).join('')}</ol>`;
}

const person = (name, role, phone) => `<div class="person">
  <div class="avatar">${initial(name)}</div>
  <div>${esc(name)}<small>${role}</small></div>
  <a class="call" href="tel:${esc(phone)}" aria-label="اتصال بـ ${esc(name)}">${svg('phone')}</a></div>`;

function driverCard(o) {
  const motor = o.driverVehicle === 'motor';
  return `<div class="person">
    <div class="avatar">${initial(o.driverFirstName)}</div>
    <div>${esc(o.driverFirstName)}<small>${motor ? VEHICLES.motor.label : esc(o.driverCar || VEHICLES.car.label)}</small></div>
    ${motor ? '' : `<div class="plate" aria-label="رقم اللوحة">${esc(o.driverPlate)}</div>`}
  </div>`;
}

/* مشاركة الرحلة مع شخص موثوق عبر واتساب (ميزة أمان، بدون خادم) */
function shareBtn(o) {
  const car = o.driverVehicle === 'motor' ? VEHICLES.motor.label : [o.driverCar || VEHICLES.car.label, o.driverPlate].filter(Boolean).join(' - ');
  const lines = ['رحلتي مع «على يمين»', `الكابتن: ${o.driverFirstName || ''}`, `المركبة: ${car}`,
    `من: ${o.pickupName || ''}`, `إلى: ${o.destName || ''}`];
  if (o.pickup && typeof o.pickup.lat === 'number')
    lines.push(`نقطة الانطلاق: https://www.openstreetmap.org/?mlat=${o.pickup.lat}&mlon=${o.pickup.lng}#map=17/${o.pickup.lat}/${o.pickup.lng}`);
  return `<a class="btn ghost" href="https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}" target="_blank" rel="noopener">شارك رحلتي مع شخص</a>`;
}

const radar = t => `<div class="radar" aria-hidden="true"><i></i><i></i><i></i><div class="core">${vIcon(t)}</div></div>`;

const stars = o => `<div class="stars" role="group" aria-label="قيّم الكابتن">${[1, 2, 3, 4, 5].map(n =>
  `<button data-rate="${n}" class="${(o.rating || 0) >= n ? 'on' : ''}" aria-label="${n} من 5">★</button>`).join('')}</div>`;

const searchBox = () => `<div class="search">${svg('search')}<input id="q" value="${esc(S.q)}" placeholder="ابحث عن مكان أو شارع" autocomplete="off" enterkeyhint="search"></div>
  ${S.results.length ? `<div class="results">${S.results.map((r, i) => `<button data-res="${i}">${esc(r.name)}</button>`).join('')}</div>` : ''}`;

/* ---------- الواجهة: الشاشات ---------- */
function authView() {
  const su = S.authMode === 'signup', drv = S.authRole === 'driver';
  const P = {
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 7l9 6 9-6"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="3"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    phone: ic.phone,
    car: '<path d="M5 16l1.6-5a2 2 0 0 1 1.9-1.4h7a2 2 0 0 1 1.9 1.4L19 16"/><rect x="3" y="16" width="18" height="4" rx="2"/>',
    plate: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 12h2M11 12h2M15 12h2"/>',
    pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="M12 14.2V21M3.4 10.5l6.4 1.2M20.6 10.5l-6.4 1.2"/>'
  };
  const lead = k => `<svg class="lead" viewBox="0 0 24 24" aria-hidden="true">${P[k]}</svg>`;
  const fld = (label, k, input, tail = '') => `<label>${label}<span class="ifield${tail ? ' has-tail' : ''}">${lead(k)}${input}${tail}</span></label>`;
  const form = !configured
    ? `<h2>باقي ربط Firebase</h2>
       <p class="hint">افتح الملف وبدّل القيم داخل <code>firebaseConfig</code> بإعدادات مشروعك من Firebase، ثم افتح الصفحة من جديد.</p>`
    : `<h2>${su ? 'انضم لعيلة على يمين' : 'يا أهلا وسهلا'}</h2>
    <p class="hint">${su ? 'ثواني وبتصير معنا. اختار مين إنت:' : 'سجّل دخولك وخلينا نمشي.'}</p>
    ${su ? `<div class="rcards" role="group" aria-label="نوع الحساب">
      <button type="button" class="rcard" data-role="customer" aria-pressed="${!drv}"><span class="rc-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${P.pin}</svg></span><b>راكب</b><small>بدي مشوار، وين ما كان</small></button>
      <button type="button" class="rcard" data-role="driver" aria-pressed="${drv}"><span class="rc-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${P.wheel}</svg></span><b>كابتن</b><small>بدي أستقبل طلبات وأكسب</small></button></div>
      ${drv ? `<div class="roles" role="group" aria-label="نوع المركبة">
        <button type="button" data-authveh="car" aria-pressed="${S.authVehicle === 'car'}">سيارة</button>
        <button type="button" data-authveh="motor" aria-pressed="${S.authVehicle === 'motor'}">دراجة نارية</button></div>` : ''}
      ${fld(drv ? 'الاسم الكامل' : 'الاسم', 'user', `<input id="nm" autocomplete="name" maxlength="60" placeholder="${drv ? 'الاسم والكنية' : 'شو بنناديك؟'}">`)}
      ${fld('رقم الهاتف', 'phone', '<input id="ph" inputmode="tel" dir="ltr" autocomplete="tel" maxlength="16" placeholder="+963 9xx xxx xxx">')}
      ${drv && S.authVehicle === 'car' ? fld('نوع السيارة', 'car', '<input id="cm" autocomplete="off" maxlength="40" placeholder="مثال: كيا ريو 2015">')
        + fld('رقم اللوحة', 'plate', '<input id="pl" autocomplete="off" maxlength="20" placeholder="رقم اللوحة">') : ''}
      ${drv ? '<p class="note">الإدارة بتراجع حسابك أول، وبعدها بتصير تستقبل الطلبات.</p>' : ''}` : ''}
    ${fld('الإيميل', 'mail', '<input id="em" type="email" dir="ltr" autocomplete="email" placeholder="name@example.com">')}
    ${fld('كلمة السر', 'lock', `<input id="pw" type="${S.showPw ? 'text' : 'password'}" dir="ltr" autocomplete="${su ? 'new-password' : 'current-password'}" placeholder="${su ? '6 أحرف على الأقل' : 'كلمة السر'}">`,
      `<button type="button" class="iconbtn eye${S.showPw ? ' on' : ''}" id="eye" aria-label="إظهار أو إخفاء كلمة السر">${svg('eye')}</button>`)}
    ${su ? '<div class="pwm" id="pwm" data-s="0" aria-hidden="true"><i></i><i></i><i></i><i></i><span id="pwt"></span></div>' : ''}
    ${!su ? '<button type="button" class="btn link" data-act="forgot" style="justify-self:start;padding:0">نسيت كلمة السر؟</button>' : ''}
    ${errBox()}${S.info ? `<div class="status ok" role="status">${esc(S.info)}</div>` : ''}
    <button class="btn" data-act="login" ${S.busy ? 'disabled' : ''}>${S.busy ? 'ثانية بس...' : su ? (drv ? 'سجّلني ككابتن' : 'يلا، أنشئ حسابي') : 'دخول'}</button>
    <button class="btn link" id="swap">${su ? 'عندي حساب؟ سجّل دخولك' : 'جديد معنا؟ أنشئ حسابك'}</button>
    ${S.canInstall ? '<button type="button" class="btn ghost" data-act="install">ثبّت التطبيق على موبايلك</button>' : ''}
    ${su ? '<p class="legal">بإنشاء الحساب أنت بتوافق على <a href="terms.html" target="_blank" rel="noopener">الشروط والأحكام</a> و<a href="privacy.html" target="_blank" rel="noopener">سياسة الخصوصية</a>.</p>' : ''}
    <p class="legal"><a href="terms.html" target="_blank" rel="noopener">الشروط</a> · <a href="privacy.html" target="_blank" rel="noopener">الخصوصية</a> · <a href="${waLink('مرحباً، بدي مساعدة بتطبيق على يمين')}" target="_blank" rel="noopener">الدعم عبر واتساب</a></p>`;
  return `<div class="hero">
      <div class="brand">${logo(40)}على يمين</div>
      <h1>مشوارك <em>بنقرة وحدة</em></h1>
      <ul>
        <li>${svg('tag')}السعر قدامك قبل ما تطلب، ولا مفاجآت بالطريق</li>
        <li>${svg('bolt')}طلبك بيوصل لأقرب كابتن بلمح البصر</li>
        <li>${svg('map')}شوف كابتنك عالخريطة، خطوة بخطوة</li>
      </ul>
      <div class="road" aria-hidden="true">${logo(34)}</div>
    </div>
    <div class="authcard"><div class="body ${authAnimNext ? 'enter' : ''}">${form}</div></div>`;
}

function customerView() {
  const o = visibleOrder();
  if (o && o.status === 'done')
    return `${stepper('done')}<h2>وصلت بالسلامة</h2>
      <div class="status ok">الحمد لله عالسلامة! الأجرة: <b>${money(o.fareNew)}</b></div>
      ${o.driverFirstName ? driverCard(o) : ''}
      <div><h3 style="text-align:center;margin-bottom:6px">${o.rating ? 'شكراً على تقييمك' : 'كيف كان المشوار؟'}</h3>${stars(o)}</div>
      ${tripCard(o.pickupName, o.destName)}
      <button class="btn" data-act="dismiss">مشوار جديد</button>`;
  if (o) {
    const msg = { searching: 'عم ندوّر لك على أقرب كابتن...', accepted: 'الكابتن قبل طلبك وهو جاييك.', ontrip: 'الرحلة شغالة. الله يسلمك!' }[o.status];
    const eta = etaText(o);
    return `${stepper(o.status)}${o.status === 'searching' ? radar(o.vehicleType) : ''}
      <div class="status ${o.status === 'searching' ? '' : 'ok'}">${msg}${eta ? `<br><span class="eta">${eta}</span>` : ''}</div>
      ${o.driverFirstName ? driverCard(o) : ''}
      ${tripCard(o.pickupName, o.destName)}${orderFare(o)}${errBox()}
      ${o.status !== 'searching' && o.driverFirstName ? shareBtn(o) : ''}
      ${o.status === 'searching' ? (S.confirmCancel
        ? `<div class="row"><button class="btn danger" data-act="cancelyes" ${S.busy ? 'disabled' : ''}>نعم، ألغي</button><button class="btn ghost" data-act="cancelno">رجوع</button></div>`
        : `<button class="btn ghost" data-act="cancel">إلغاء الطلب</button>`) : ''}`;
  }

  if (S.pickup && S.dest) {
    const cards = `<div class="vcards">${Object.entries(VEHICLES).map(([k, v]) =>
      `<button class="vcard" data-veh="${k}" aria-pressed="${S.vehicle === k}">${vIcon(k)}<b>${v.label}</b><small>${money(v.perKm)} / كم</small>${S.km != null ? `<span class="est">≈ ${money(finalFare(k))}</span>` : ''}</button>`).join('')}</div>`;
    const paymentRow = `<div class="payment-choice"><h3>طريقة دفع الأجرة</h3><div class="roles"><button type="button" data-payment="cash" aria-pressed="${S.paymentMethod === 'cash'}">نقداً للكابتن<small>متاح الآن</small></button><button type="button" data-payment="online" aria-pressed="${S.paymentMethod === 'online'}" disabled>دفع إلكتروني<small>بانتظار تفعيل بوابة الدفع</small></button></div><p class="hint">الدفع الإلكتروني لن يُفعّل قبل ربط مزود دفع معتمد وتأكيد العملية من الخادم.</p></div>`;
    const promoRow = S.promo
      ? `<div class="status ok promo"><span>كود <b>${esc(S.promo.code)}</b> مطبّق</span><button class="btn link" data-act="removePromo">إزالة</button></div>`
      : `<div class="row promo"><input id="pc" value="${esc(S.pcText || '')}" placeholder="عندك كود خصم؟" autocomplete="off" dir="ltr"><button class="btn ghost" data-act="applyPromo" ${S.busy ? 'disabled' : ''}>تطبيق</button></div>`;
    return `<h2>اختار نوع المشوار</h2>
      ${tripCard(S.pickupName || 'عم نحدد العنوان...', S.destName || 'عم نحدد العنوان...')}
      ${cards}
      ${paymentRow}
      ${S.km == null ? '<p class="hint">عم نحسب الطريق...</p>' : promoRow + fareBox(S.km, S.vehicle, { discount: discountOf(fareNew(S.km, S.vehicle)), code: S.promo && S.promo.code })}${errBox()}
      <div class="row">
        <button class="btn" data-act="order" ${S.km == null || S.busy ? 'disabled' : ''}>${S.busy ? 'ثانية بس...' : 'اطلب ' + VEHICLES[S.vehicle].label}</button>
        <button class="btn ghost" data-act="reset">إعادة التحديد</button>
      </div>`;
  }

  const isP = !S.pickup;
  const hist = S.orders.filter(x => x.status === 'done').sort((a, b) => ms(b) - ms(a)).slice(0, 3);
  const offer = isP && S.config.offerText && !S.offerHidden
    ? `<div class="offer"><div><b>عرض</b><p>${esc(S.config.offerText)}</p></div><button data-act="hideOffer" aria-label="إخفاء">✕</button></div>` : '';
  return `<h2>${isP ? `وين رايح يا ${esc(firstName(S.profile.name))}؟` : 'وين بدك توصل؟'}</h2>
    ${offer}
    ${searchBox()}
    ${!isP ? `<div class="status ok">الانطلاق: ${esc(S.pickupName || 'تم التحديد')}</div>` : ''}
    <div class="cname ${isP ? '' : 'dest'}"><span class="dot"></span><span id="cname">${esc(S.centerName || 'حرّك الخريطة لاختيار المكان')}</span></div>
    <p class="hint">${isP ? 'حرّك الخريطة لحد ما الدبوس يصير على نقطة الانطلاق.' : 'الحين حرّك الخريطة لحد ما الدبوس يصير على الوجهة.'}</p>${errBox()}
    <div class="row">
      <button class="btn" data-act="confirm">${isP ? 'تأكيد الانطلاق' : 'تأكيد الوجهة'}</button>
      ${isP ? `<button class="btn ghost" data-act="locate">${svg('locate')}موقعي</button>` : `<button class="btn ghost" data-act="reset">رجوع</button>`}
    </div>
    ${isP && hist.length ? `<h3>آخر رحلاتك</h3><div class="hist">${hist.map(h =>
      `<div><span>${esc(h.destName || 'رحلة')}<br><small>${new Date(ms(h)).toLocaleDateString('ar', { day: 'numeric', month: 'short' })}</small></span><b>${money(h.fareNew)}</b></div>`).join('')}</div>` : ''}`;
}

function balanceCard() {
  if (!(S.payLoaded && S.ordLoaded)) return '';
  const bal = balanceNew(), ok = bal > 0;
  return `<div class="wallet ${ok ? '' : 'low'}"><small>رصيدك المسبق</small><b>${money(bal)}</b>
    <span>${ok ? `عمولة ${S.config.commissionPct ?? 5}% بتنخصم من رصيدك بعد كل رحلة.` : 'رصيدك صفر. اشحن رصيدك لتقدر تستقبل الطلبات.'}</span></div>`;
}

function topupCard() {
  const tn = { pending: 'قيد التأكيد', approved: 'تم الشحن', rejected: 'مرفوض' };
  return `<div class="topup"><h3>شحن الرصيد عبر سيرياتيل كاش</h3>
    <ol class="hint"><li>حوّل المبلغ على رقم سيرياتيل كاش: <b dir="ltr">${esc(S.config.topupNumber || 'الإدارة لسا ما حددت الرقم')}</b></li>
      <li>اكتب المبلغ ورقم عملية التحويل هون.</li><li>الإدارة بتتأكد وبيتشحن رصيدك.</li></ol>
    <label>المبلغ (${S.currency === 'new' ? 'ليرة جديدة' : 'ليرة قديمة'}) <input id="tpamt" data-f="tpamt" inputmode="numeric" value="${esc(S.form.tpamt || '')}"></label>
    <label>رقم عملية التحويل <input id="tpref" data-f="tpref" inputmode="numeric" dir="ltr" value="${esc(S.form.tpref || '')}"></label>
    <button class="btn" data-act="topup" ${S.busy ? 'disabled' : ''}>إرسال طلب الشحن</button>
    ${S.topups.length ? `<h3>طلباتك</h3><div class="hist">${S.topups.slice(0, 6).map(t =>
      `<div><span>${fmtDate(t)}<br><small>${tn[t.status] || ''}</small></span><b>${money(t.amountNew)}</b></div>`).join('')}</div>` : ''}</div>`;
}

function walletView() {
  const pct = S.config.commissionPct ?? 5;
  const done = S.orders.filter(x => x.status === 'done');
  const sod = new Date(); sod.setHours(0, 0, 0, 0);
  const start = S.walletRange === 'today' ? sod.getTime() : S.walletRange === 'week' ? Date.now() - 7 * 864e5 : 0;
  const list = done.filter(x => ms(x) >= start).sort((a, b) => ms(b) - ms(a));
  const gross = sum(list, x => x.fareNew), com = sum(list, commOf);
  const rng = [['today', 'اليوم'], ['week', '7 أيام'], ['all', 'الكل']];
  return `<h2>المحفظة</h2>
    ${balanceCard()}${topupCard()}
    <div class="ranges" role="group" aria-label="الفترة">${rng.map(([k, l]) => `<button data-range="${k}" aria-pressed="${S.walletRange === k}">${l}</button>`).join('')}</div>
    <div class="stats">
      <div class="stat"><small>رحلات</small><b>${list.length}</b></div>
      <div class="stat"><small>الإيرادات</small><b>${money(gross)}</b></div>
      <div class="stat"><small>صافي ربحك</small><b>${money(gross - com)}</b></div></div>
    <h3>الرحلات</h3>
    ${list.length ? `<div class="hist">${list.slice(0, 30).map(x =>
      `<div><span>${esc(x.destName || 'رحلة')}<br><small>${fmtDate(x)}</small></span><span style="text-align:end"><b>${money(x.fareNew)}</b><br><small>صافي ${money(x.fareNew - commOf(x))}</small></span></div>`).join('')}</div>`
      : '<p class="hint">ما في رحلات بهالفترة.</p>'}
    ${S.payments.length ? `<h3>شحنات رصيدك</h3><div class="hist">${S.payments.slice(0, 10).map(p =>
      `<div><span>${fmtDate(p)}</span><b>${money(p.amountNew)}</b></div>`).join('')}</div>` : ''}
    <button class="btn ghost" data-act="home">رجوع</button>`;
}

function navigationCard(o) {
  const target = o.status === 'accepted' ? 'نقطة انطلاق الراكب' : 'وجهة الراكب';
  return `<div class="topup nav-card"><h3>الملاحة الصوتية — ${target}</h3><div class="status ${S.nav.enabled ? 'ok' : ''}">${esc(S.nav.instruction)}${S.nav.summary ? `<br><small>${esc(S.nav.summary)}</small>` : ''}</div><div class="row"><button class="btn" data-act="navToggle">${S.nav.enabled ? 'إيقاف الملاحة الصوتية' : 'ابدأ الملاحة الصوتية'}</button><button class="btn ghost" data-act="navRecenter">موقعي</button></div><p class="hint">تحتاج الملاحة إلى إذن الموقع واتصال بالإنترنت. تعليمات الصوت تعتمد على توفر بيانات الطريق.</p></div>`;
}

function driverView() {
  const o = visibleOrder(), p = S.profile;
  const today = new Date().toDateString();
  const dn = S.orders.filter(x => x.status === 'done' && new Date(ms(x)).toDateString() === today);
  const rs = S.orders.filter(x => x.rating);
  const avg = rs.length ? (sum(rs, x => x.rating) / rs.length).toFixed(1) : '—';
  const statsBox = `<div class="stats">
    <div class="stat"><small>رحلات اليوم</small><b>${dn.length}</b></div>
    <div class="stat"><small>أرباح اليوم</small><b>${money(sum(dn, x => x.fareNew))}</b></div>
    <div class="stat"><small>تقييمك</small><b>${avg} ★</b></div></div>`;
  const mine = o && o.driverId === S.user.uid;

  if (mine && o.status === 'done')
    return `${stepper('done')}<div class="status ok">انتهت الرحلة. الأجرة: <b>${money(o.fareNew)}</b></div>${tripCard(o.pickupName, o.destName)}
      <button class="btn" data-act="dismiss">تمام</button>`;
  if (mine && o.status === 'accepted')
    return `${stepper('accepted')}<div class="status ok">قبلت الطلب. روح لنقطة الانطلاق (الخضراء).</div>
      ${person(o.customerName, 'الراكب', o.customerPhone)}${tripCard(o.pickupName, o.destName)}${navigationCard(o)}${orderFare(o)}${errBox()}
      <button class="btn" data-act="start" ${S.busy ? 'disabled' : ''}>بدء الرحلة</button>`;
  if (mine && o.status === 'ontrip')
    return `${stepper('ontrip')}<div class="status ok">الرحلة شغالة. توجه للوجهة (الحمرا).</div>
      ${tripCard(o.pickupName, o.destName)}${navigationCard(o)}${errBox()}
      <button class="btn" data-act="end" ${S.busy ? 'disabled' : ''}>إنهاء الرحلة</button>`;
  if (o)
    return `<h2>طلب جديد من ${esc(firstName(o.customerName))}</h2>${tripCard(o.pickupName, o.destName)}${orderFare(o)}${errBox()}
      <div class="row"><button class="btn go" data-act="accept" ${S.busy ? 'disabled' : ''}>قبول</button>
      <button class="btn ghost" data-act="reject">رفض</button></div>`;
  if (S.driverPage === 'wallet') return walletView();

  const block = p.disabled ? `<div class="status err">حسابك موقوف حالياً. <a href="${waLink('مرحباً، حسابي موقوف وبدي أستفسر')}" target="_blank" rel="noopener">تواصل مع الدعم عبر واتساب</a>.</div>`
    : p.approved !== true ? '<div class="status">حسابك قيد المراجعة. الإدارة بتراجع بياناتك وبيوصلك إشعار لما ينعتمد.</div>' : '';
  const known = S.payLoaded && S.ordLoaded;
  const noCredit = openAllowed() && known && !hasCredit() && !S.available;
  const toggle = openAllowed() && known
    ? (noCredit
      ? `<div class="status err">رصيدك صفر. اشحن رصيدك لتقدر تستقبل الطلبات.</div><button class="btn" data-act="wallet">شحن الرصيد عبر سيرياتيل كاش</button>`
      : `<button class="btn ${S.available ? 'ghost' : ''}" data-act="avail">${svg('power')}${S.available ? 'أنا متاح (اضغط للإيقاف)' : 'ابدأ استقبال الطلبات'}</button>`) : '';
  return `<h2>أهلين ${esc(firstName(p.name))}</h2>${statsBox}${openAllowed() ? balanceCard() : ''}${block}${toggle}${errBox()}
    ${canWork() ? (S.available ? '<div class="status">هدوء حالياً. أول ما يجي طلب منبلغك.</div>'
      : '<p class="hint">فعّل الاستقبال لتوصلك طلبات الركاب.</p>') : ''}
    <button class="btn ghost" data-act="wallet">${svg('wallet')}المحفظة وسجل الأرباح</button>`;
}

/* ---------- لوحة الإدارة ---------- */
function driverStats(u) {
  const mine = S.adm.orders.filter(o => o.driverId === u.id && o.status === 'done');
  const paid = sum(S.adm.payments.filter(p => p.driverId === u.id), p => p.amountNew);
  const rs = mine.filter(o => o.rating);
  return { trips: mine.length, earn: sum(mine, o => o.fareNew), owed: sum(mine, commOf) - paid, bal: paid - sum(mine, commOf),
           rating: rs.length ? (sum(rs, o => o.rating) / rs.length).toFixed(1) : '—' };
}
const kpi = (l, v, i = 0) => `<div class="kpi" style="animation-delay:${i * .05}s"><small>${l}</small><b>${v}</b></div>`;

function admHome() {
  const today = new Date().toDateString();
  const orders = S.adm.orders, users = S.adm.users;
  const doneToday = orders.filter(x => x.status === 'done' && new Date(ms(x)).toDateString() === today);
  const drivers = users.filter(u => u.role === 'driver');
  const pending = drivers.filter(u => !u.approved).length;
  const days = [...Array(7)].map((_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const n = orders.filter(x => x.status === 'done' && new Date(ms(x)).toDateString() === d.toDateString()).length;
    return { n, label: d.toLocaleDateString('ar', { weekday: 'short' }) };
  });
  const mx = Math.max(1, ...days.map(d => d.n));
  const rated = orders.filter(o => o.rating);
  return `${pending ? `<div class="status" style="margin-top:4px">${pending} كابتن بانتظار الموافقة. <button class="btn link" data-a="tab" data-id="drivers">راجعهم</button></div>` : ''}
    <div class="cards" style="margin-top:6px">
      ${kpi('طلبات اليوم', orders.filter(x => new Date(ms(x)).toDateString() === today).length, 0)}
      ${kpi('رحلات مكتملة اليوم', doneToday.length, 1)}
      ${kpi('إيراد اليوم', money(sum(doneToday, x => x.fareNew)), 2)}
      ${kpi('عمولة اليوم', money(sum(doneToday, commOf)), 3)}
      ${kpi('الكباتن المعتمدين', drivers.filter(u => u.approved && !u.disabled).length, 4)}
      ${kpi('الركاب', users.filter(u => u.role === 'customer').length, 5)}
      ${kpi('متوسط التقييم', rated.length ? (sum(rated, o => o.rating) / rated.length).toFixed(1) + ' ★' : '—', 6)}
      ${kpi('رحلات مكتملة (الكل)', orders.filter(x => x.status === 'done').length, 7)}
    </div>
    <div class="panelc"><h3>الرحلات المكتملة آخر 7 أيام</h3>
      <div class="bars">${days.map(d => `<div class="bar"><b style="font-size:12px">${d.n}</b><i style="height:${Math.round(d.n / mx * 100)}%"></i><small>${d.label}</small></div>`).join('')}</div></div>`;
}

function admTopups() {
  const pend = S.adm.topups.filter(t => t.status === 'pending').sort((a, b) => ms(a) - ms(b));
  if (!pend.length) return '';
  return `<div class="panelc" style="border:1.5px solid var(--taxi)"><h3>طلبات شحن بانتظار التأكيد (${pend.length})</h3>${pend.map(t =>
    `<div class="topreq"><div><b>${esc(t.driverName)}</b><small>${money(t.amountNew)} · عملية <span dir="ltr">${esc(t.ref)}</span><br>${fmtDate(t)}</small></div>
      <div class="row" style="flex:none"><button class="btn sm go" data-a="tpok" data-id="${t.id}">تأكيد</button><button class="btn sm danger" data-a="tpno" data-id="${t.id}">رفض</button></div></div>`).join('')}
    <p class="hint">تأكد من وصول المبلغ على رقم سيرياتيل كاش قبل التأكيد.</p></div>`;
}

function admDrivers() {
  const drivers = S.adm.users.filter(u => u.role === 'driver').sort((a, b) => (a.approved ? 1 : 0) - (b.approved ? 1 : 0));
  if (!drivers.length) return '<div class="panelc"><p class="hint">ما في كباتن مسجّلين لسا.</p></div>';
  return admTopups() + drivers.map(u => {
    const st = driverStats(u);
    const tag = u.disabled ? '<span class="tag bad">موقوف</span>' : u.approved ? '<span class="tag ok">معتمد</span>' : '<span class="tag warn">بانتظار الموافقة</span>';
    const motor = u.vehicle === 'motor';
    return `<div class="panelc">
      <div class="drvtop"><div class="avatar">${initial(u.name)}</div><div><b>${esc(u.name)}</b><small>${esc(u.phone)}</small></div>${tag}</div>
      <div class="kv">
        <div><span>المركبة</span><b>${motor ? VEHICLES.motor.label : VEHICLES.car.label}</b></div>
        ${motor ? '' : `<div><span>نوع السيارة</span><b>${esc(u.carModel)}</b></div><div><span>رقم اللوحة</span><b>${esc(u.plate)}</b></div>`}
      </div>
      <div class="stats">
        <div class="stat"><small>رحلات</small><b>${st.trips}</b></div>
        <div class="stat"><small>إيراداته</small><b>${money(st.earn)}</b></div>
        <div class="stat"><small>رصيده</small><b>${money(st.bal)}</b></div></div>
      <div class="kv"><div><span>التقييم</span><b>${st.rating} ★</b></div></div>
      <div class="row">
        <button class="btn sm ${u.approved ? 'ghost' : 'go'}" data-a="approve" data-id="${u.id}">${u.approved ? 'إلغاء الاعتماد' : 'اعتماد'}</button>
        <button class="btn sm ${u.disabled ? 'go' : 'danger'}" data-a="suspend" data-id="${u.id}">${u.disabled ? 'إعادة التفعيل' : 'إيقاف'}</button>
        <button class="btn sm ghost" data-a="payopen" data-id="${u.id}">شحن رصيد</button>
        <a class="btn sm ghost" href="tel:${esc(u.phone)}">اتصال</a>
      </div>
      ${S.payFor === u.id ? `<div class="row"><input id="payamt" inputmode="numeric" placeholder="المبلغ بالليرة الجديدة" value="${esc(S.form.payamt || '')}">
        <button class="btn sm" style="flex:none" data-a="paysave" data-id="${u.id}">حفظ</button></div>` : ''}
    </div>`;
  }).join('');
}

function admOrders() {
  const users = Object.fromEntries(S.adm.users.map(u => [u.id, u]));
  const list = [...S.adm.orders].sort((a, b) => ms(b) - ms(a)).slice(0, 40);
  if (!list.length) return '<div class="panelc"><p class="hint">ما في طلبات لسا.</p></div>';
  return `<div class="panelc"><div class="tbl">
    <div class="r"><span>الوقت</span><span>الراكب / الكابتن</span><span>الحالة</span><span>الأجرة</span></div>
    ${list.map(o => {
      const d = users[o.driverId];
      const tg = o.status === 'done' ? 'ok' : o.status === 'cancelled' ? 'bad' : 'warn';
      return `<div class="r"><span>${fmtDate(o)}<small>${VEHICLES[o.vehicleType]?.label || ''}</small></span>
        <span>${esc(o.customerName)}<small>${d ? esc(d.name) : '—'}</small></span>
        <span><span class="tag ${tg}">${STATUS_AR[o.status] || o.status}</span></span>
        <span><b>${money(o.fareNew || 0)}</b>${o.promoCode ? `<small>${esc(o.promoCode)}</small>` : ''}</span></div>`;
    }).join('')}</div></div>`;
}

function admPromos() {
  const f = S.form;
  const list = [...S.adm.promos].sort((a, b) => ms(b) - ms(a));
  return `<div class="panelc"><h3>كود خصم جديد</h3>
      <div class="roles" role="group" aria-label="نوع الخصم">
        <button data-a="ptype" data-id="percent" aria-pressed="${S.promoType === 'percent'}">نسبة %</button>
        <button data-a="ptype" data-id="fixed" aria-pressed="${S.promoType === 'fixed'}">مبلغ ثابت</button></div>
      <div class="grid2">
        <label>الكود <input id="pcode" dir="ltr" placeholder="WELCOME" value="${esc(f.pcode || '')}"></label>
        <label>${S.promoType === 'percent' ? 'النسبة (1 - 100)' : 'المبلغ (ليرة جديدة)'} <input id="pval" inputmode="numeric" value="${esc(f.pval || '')}"></label></div>
      <label>صلاحية بالأيام (اتركها فاضية لبدون انتهاء) <input id="pdays" inputmode="numeric" value="${esc(f.pdays || '')}"></label>
      <button class="btn" data-a="pcreate">إنشاء الكود</button></div>
    <div class="panelc"><h3>الأكواد الحالية</h3>
      ${list.length ? list.map(p => `<div class="promorow">
        <div><code>${esc(p.id)}</code> <span class="tag ${p.active ? 'ok' : 'bad'}">${p.active ? 'فعّال' : 'متوقف'}</span>
          <small style="display:block;color:var(--muted)">${p.type === 'percent' ? p.value + '%' : money(p.value)}${p.expiresAt ? ' · ينتهي ' + new Date(p.expiresAt).toLocaleDateString('ar') : ''}</small></div>
        <div class="row" style="flex:none"><button class="btn sm ghost" data-a="ptoggle" data-id="${esc(p.id)}">${p.active ? 'إيقاف' : 'تفعيل'}</button>
        <button class="btn sm danger" data-a="pdel" data-id="${esc(p.id)}">حذف</button></div></div>`).join('') : '<p class="hint">ما في أكواد لسا.</p>'}</div>`;
}

function admSettings() {
  const f = S.form;
  return `<div class="panelc"><h3>إعدادات المنصة</h3>
      <label>نسبة عمولة المنصة % من كل رحلة <input id="commission" inputmode="decimal" value="${esc(f.commission ?? S.config.commissionPct)}"></label>
      <label>رقم سيرياتيل كاش لاستلام الشحن <input id="topup" inputmode="tel" dir="ltr" value="${esc(f.topup ?? S.config.topupNumber ?? '')}"></label>
      <label>نص العرض (بيظهر للركاب، اتركه فاضي لإخفائه) <textarea id="offer">${esc(f.offer ?? S.config.offerText)}</textarea></label>
      <button class="btn" data-a="savecfg">حفظ الإعدادات</button>
      <p class="hint">العمولة بتنخصم من رصيد الكابتن المسبق بعد كل رحلة. تغييرها بيأثر على الرحلات الجديدة بس.</p></div>
    <div class="panelc"><h3>حسابك</h3><div class="kv"><div><span>الإيميل</span><b dir="ltr">${esc(S.user.email)}</b></div></div></div>`;
}

function adminHtml() {
  const tabs = [['home', 'نظرة عامة'], ['drivers', 'الكباتن'], ['orders', 'الطلبات'], ['promos', 'العروض'], ['settings', 'الإعدادات']];
  const pending = S.adm.users.filter(u => u.role === 'driver' && !u.approved).length + S.adm.topups.filter(t => t.status === 'pending').length;
  const body = { home: admHome, drivers: admDrivers, orders: admOrders, promos: admPromos, settings: admSettings }[S.adminTab]();
  return `<div class="admhead"><div class="brand">${logo(30)}لوحة الإدارة</div>
      <div class="row" style="flex:none;gap:8px;align-items:center">
        <div class="seg"><button data-a="cur" data-id="new" aria-pressed="${S.currency === 'new'}">جديدة</button><button data-a="cur" data-id="old" aria-pressed="${S.currency === 'old'}">قديمة</button></div>
        <button class="out" data-a="logout">خروج</button></div></div>
    <div class="adm"><div class="tabs2" role="tablist">${tabs.map(([k, l]) =>
      `<button data-a="tab" data-id="${k}" aria-pressed="${S.adminTab === k}">${l}${k === 'drivers' && pending ? `<b>${pending}</b>` : ''}</button>`).join('')}</div>
    ${body}</div>`;
}

const adminActions = {
  tab: id => { S.adminTab = id; render(); },
  cur: id => setCurrency(id),
  logout: () => logoutNow(),
  approve: id => act(() => updateDoc(doc(db, 'users', id), { approved: !S.adm.users.find(u => u.id === id)?.approved })),
  suspend: id => act(() => updateDoc(doc(db, 'users', id), { disabled: !S.adm.users.find(u => u.id === id)?.disabled })),
  payopen: id => { S.payFor = S.payFor === id ? null : id; render(); },
  paysave: id => act(async () => {
    const amt = Math.round(num(S.form.payamt));
    if (!(amt > 0)) throw new Error('msg:اكتب مبلغ صحيح.');
    await addDoc(collection(db, 'payments'), { driverId: id, amountNew: amt, via: 'manual', createdAt: serverTimestamp(), by: S.user.uid });
    S.form.payamt = ''; S.payFor = null; toast('تم شحن الرصيد');
  }),
  tpok: id => act(async () => {
    const t = S.adm.topups.find(x => x.id === id); if (!t || t.status !== 'pending') return;
    const payRef = doc(collection(db, 'payments')), topRef = doc(db, 'topups', id);
    await runTransaction(db, async tx => {
      const cur = await tx.get(topRef);
      if (!cur.exists() || cur.data().status !== 'pending') throw new Error('msg:الطلب انعالج من قبل.');
      tx.set(payRef, { driverId: t.driverId, amountNew: t.amountNew, via: 'syriatel', ref: t.ref, topupId: id, createdAt: serverTimestamp(), by: S.user.uid });
      tx.update(topRef, { status: 'approved', paymentId: payRef.id, decidedAt: serverTimestamp() });
    });
    toast('تم شحن رصيد ' + t.driverName);
  }),
  tpno: id => act(() => updateDoc(doc(db, 'topups', id), { status: 'rejected', decidedAt: serverTimestamp() })),
  ptype: id => { S.promoType = id; render(); },
  pcreate: () => act(async () => {
    const code = (S.form.pcode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const val = Number(S.form.pval), days = Number(S.form.pdays);
    if (!code) throw new Error('msg:اكتب الكود (أحرف إنجليزية وأرقام).');
    if (!(val > 0) || (S.promoType === 'percent' && val > 100)) throw new Error('msg:القيمة مكتوبة غلط.');
    await setDoc(doc(db, 'promos', code), {
      code, type: S.promoType, value: val, active: true,
      expiresAt: days > 0 ? Date.now() + days * 864e5 : null, createdAt: serverTimestamp()
    });
    S.form.pcode = S.form.pval = S.form.pdays = ''; toast('تم إنشاء الكود');
  }),
  ptoggle: id => act(() => updateDoc(doc(db, 'promos', id), { active: !S.adm.promos.find(p => p.id === id)?.active })),
  pdel: id => { if (confirm('حذف الكود ' + id + '؟')) act(() => deleteDoc(doc(db, 'promos', id))); },
  savecfg: () => act(async () => {
    const pct = Number(S.form.commission ?? S.config.commissionPct);
    if (!(pct >= 0 && pct <= 100)) throw new Error('msg:النسبة لازم تكون بين 0 و 100.');
    await setDoc(doc(db, 'config', 'app'), { commissionPct: pct, offerText: (S.form.offer ?? S.config.offerText ?? '').trim(), topupNumber: (S.form.topup ?? S.config.topupNumber ?? '').trim() }, { merge: true });
    S.form.commission = undefined; S.form.offer = undefined; S.form.topup = undefined; toast('تم حفظ الإعدادات');
  })
};

$('#admin').addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const fn = adminActions[b.dataset.a]; if (fn) fn(b.dataset.id, b);
});
$('#admin').addEventListener('input', e => { if (e.target.id) S.form[e.target.id] = e.target.value; });

/* ---------- الرسم ---------- */
function swapHtml(el, html) {
  if (el._last === html) return false;
  const ae = document.activeElement;
  const keep = ae && el.contains(ae) && ae.id ? { id: ae.id, v: ae.value, s: ae.selectionStart, e: ae.selectionEnd } : null;
  const st = el.scrollTop;
  el.innerHTML = html; el._last = html; el.scrollTop = st;
  if (keep) {
    const n = document.getElementById(keep.id);
    if (n) { n.focus(); if (keep.v !== undefined) n.value = keep.v; try { n.setSelectionRange(keep.s, keep.e); } catch (e) {} }
  }
  return true;
}

let authAnimNext = true;
function renderAuth() {
  const saved = {};
  ['nm', 'ph', 'em', 'pw', 'cm', 'pl'].forEach(id => { const el = document.getElementById(id); if (el) saved[id] = el.value; });
  const a = $('#auth');
  a.innerHTML = authView();
  authAnimNext = false;
  Object.entries(saved).forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v; });
  a.querySelectorAll('[data-act]').forEach(b => b.onclick = () => actions[b.dataset.act]());
  a.querySelectorAll('[data-role]').forEach(b => b.onclick = () => { S.authRole = b.dataset.role; renderAuth(); });
  a.querySelectorAll('[data-authveh]').forEach(b => b.onclick = () => { S.authVehicle = b.dataset.authveh; renderAuth(); });
  const swap = $('#swap'); if (swap) swap.onclick = () => { S.authMode = S.authMode === 'login' ? 'signup' : 'login'; S.err = ''; S.info = ''; authAnimNext = true; renderAuth(); };
  const eye = $('#eye'); if (eye) eye.onclick = () => { S.showPw = !S.showPw; $('#pw').type = S.showPw ? 'text' : 'password'; eye.classList.toggle('on', S.showPw); };
  const ph = $('#ph');
  if (ph) ph.oninput = () => { ph.value = ph.value.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^0-9+\s-]/g, ''); };
  const pw = $('#pw'), pm = $('#pwm');
  if (pw && pm) {
    const upd = () => {
      const x = pw.value; let s = 0;
      if (x.length >= 6) s++; if (x.length >= 9) s++;
      if (/[A-Za-z]/.test(x) && /\d/.test(x)) s++;
      if (/[^A-Za-z0-9]/.test(x) || x.length >= 12) s++;
      if (!x) s = 0;
      pm.dataset.s = s; $('#pwt').textContent = ['', 'ضعيفة', 'مقبولة', 'منيحة', 'قوية'][s];
    };
    pw.oninput = upd; upd();
  }
  a.querySelectorAll('input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') actions.login(); });
}

function bindPanel(p) {
  p.querySelectorAll('[data-act]').forEach(b => b.onclick = () => actions[b.dataset.act]());
  p.querySelectorAll('[data-veh]').forEach(b => b.onclick = () => { S.vehicle = b.dataset.veh; render(); });
  p.querySelectorAll('[data-payment]').forEach(b => b.onclick = () => { if (b.dataset.payment === 'cash') { S.paymentMethod = 'cash'; render(); } });
  p.querySelectorAll('[data-res]').forEach(b => b.onclick = () => actions.res(Number(b.dataset.res)));
  p.querySelectorAll('[data-rate]').forEach(b => b.onclick = () => actions.rate(Number(b.dataset.rate)));
  p.querySelectorAll('[data-range]').forEach(b => b.onclick = () => { S.walletRange = b.dataset.range; render(); });
  const q = p.querySelector('#q'); if (q) q.oninput = () => onSearchInput(q.value);
  p.querySelectorAll('[data-f]').forEach(i => i.oninput = () => { S.form[i.dataset.f] = i.value; });
  const pc = p.querySelector('#pc'); if (pc) pc.oninput = () => { S.pcText = pc.value; };
}

function animateFare() {
  const el = document.querySelector('#panel [data-fare]');
  if (!el) { S.shownFare = undefined; return; }
  const to = Number(el.dataset.fare), from = S.shownFare;
  S.shownFare = to;
  if (from === undefined || from === to) return;
  const t0 = performance.now();
  const step = t => {
    const k = Math.min(1, (t - t0) / 450), e = 1 - Math.pow(1 - k, 3);
    el.textContent = money(Math.round(from + (to - from) * e));
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function viewKey() {
  const o = visibleOrder();
  return [S.profile.role, o ? o.id + o.status : '', S.pickup ? 1 : 0, S.dest ? 1 : 0, S.km != null ? 1 : 0, S.available ? 1 : 0, S.confirmCancel ? 1 : 0, S.driverPage].join('|');
}

let lastKey = '';
function render() {
  const sp = $('#splash');
  if (!S.booting && !sp.classList.contains('out')) { try { localStorage.setItem('alaYaminWelcomeSeen','1'); } catch(e) {} sp.classList.add('out'); setTimeout(() => sp.hidden = true, 500); }
  const inApp = !!S.profile && !S.booting;
  const isAdm = inApp && S.profile.role === 'admin';
  $('#auth').hidden = inApp || S.booting;
  $('#admin').hidden = !isAdm;
  $('#topbar').hidden = !inApp || isAdm;
  $('#sheet').hidden = !inApp || isAdm;
  if (!inApp) { closeDrawer(); $('#cpin').hidden = true; if (!S.booting) renderAuth(); updateMapInset(); return; }
  if (isAdm) { closeDrawer(); $('#cpin').hidden = true; swapHtml($('#admin'), adminHtml()); updateMapInset(); return; }

  const bell = $('#bell');
  bell.hidden = !('Notification' in window) || Notification.permission !== 'default';
  if (!bell.innerHTML) bell.innerHTML = svg('bell');

  const sel = selecting(), cp = $('#cpin');
  cp.hidden = !sel; cp.dataset.stage = S.pickup ? 'dest' : 'pickup';

  const p = $('#panel');
  const html = S.profile.role === 'customer' ? customerView() : driverView();
  if (swapHtml(p, html)) {
    bindPanel(p);
    const key = viewKey();
    p.classList.remove('enter');
    if (key !== lastKey) { void p.offsetWidth; p.classList.add('enter'); lastKey = key; }
  }
  animateFare();
  updateMapInset();
  if (drawerOpen) renderDrawer(true);
  if (sel && !S.centerName && M) { clearTimeout(moveTimer); moveTimer = setTimeout(updateCenterName, 350); }
}

async function logoutNow() {
  stopListeners(); clearSelection();
  S.nav.enabled = false; if ('speechSynthesis' in window) speechSynthesis.cancel(); S.profile = S.user = null; S.available = false; S.dismissed = null; S.skipped.clear(); S.err = '';
  S.q = ''; S.results = []; S.driverPage = 'home'; S.adminTab = 'home'; S.promo = null; S.form = {};
  $('#panel')._last = ''; $('#admin')._last = '';
  await signOut(auth); render();
}

function setCurrency(c) { S.currency = c === 'old' ? 'old' : 'new'; PREF.set('cur', S.currency); render(); }

/* =====================================================================
   القائمة الجانبية
   ===================================================================== */
const dI = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const DP = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-3"/><path d="M21 9h-5a2.5 2.5 0 0 0 0 5h5z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  coins: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9.2a2.6 2.6 0 0 0-2.5-1.4c-1.4 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2a2.6 2.6 0 0 1-2.5-1.4M12 6.2v1.2M12 16.6v1.2"/>',
  vib: '<rect x="8" y="3" width="8" height="18" rx="2"/><path d="M4 8v8M20 8v8"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 20.5l1.7-5.4A8.4 8.4 0 1 1 21 11.5z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.6l6.8-4M8.6 13.4l6.8 4"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  dl: '<path d="M12 3v12M7 11l5 5 5-5M5 21h14"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  chev: '<path d="M15 6l-6 6 6 6"/>',
  back: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>'
};
let drawerOpen = false, drawerView = 'menu', drawerTouchX = null;

const themeNow = () => { const t = PREF.get('theme', 'auto'); return t === 'light' || t === 'dark' ? t : 'auto'; };
const notifState = () => ('Notification' in window ? Notification.permission : 'na');

function drawerMenuHtml() {
  const p = S.profile, drv = p.role === 'driver';
  let n = 0; const st = () => `style="--i:${n++}"`;
  const chev = `<span class="dr-chev">${dI(DP.chev)}</span>`;
  const item = (ic, label, attrs, trail = '', cls = '') =>
    `<button class="dr-item ${cls}" type="button" ${attrs} ${st()}><span class="dr-ic">${dI(ic)}</span><span class="dr-tx">${label}</span>${trail}</button>`;
  const link = (ic, label, href) =>
    `<a class="dr-item" href="${href}" target="_blank" rel="noopener" ${st()}><span class="dr-ic">${dI(ic)}</span><span class="dr-tx">${label}</span>${chev}</a>`;
  const opt = (ic, label, seg) => `<div class="dr-opt" ${st()}><div class="r1"><span class="dr-ic">${dI(ic)}</span>${label}</div>${seg}</div>`;
  const seg = (m, cur, opts) => `<div class="dr-seg" role="group">${opts.map(([v, l]) => `<button type="button" data-m="${m}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
  const bal = drv && S.payLoaded && S.ordLoaded ? balanceNew() : null;
  const ns = notifState();
  const nTrail = ns === 'granted' ? '<span class="dr-pill ok">شغّالة</span>' : ns === 'denied' ? '<span class="dr-pill">مقفلة</span>' : ns === 'na' ? '<span class="dr-pill">غير مدعومة</span>' : '<span class="dr-pill act">فعّلها</span>';
  const haptic = PREF.get('haptic', '1') === '1';

  return `<div class="dr-head">
      <button class="dr-close" type="button" data-m="close" aria-label="إغلاق القائمة">${dI(DP.close)}</button>
      <div class="dr-who"><div class="dr-av">${initial(p.name)}</div><div class="dr-nm"><b>${esc(p.name)}</b><small>${drv ? 'كابتن' : 'راكب'}</small></div></div>
      ${bal !== null ? `<div class="dr-bal"><span>رصيدك</span><b><bdi>${money(bal)}</bdi></b></div>` : ''}
      <i class="dr-strip" aria-hidden="true"></i>
    </div>
    <div class="dr-scroll">
      <div class="dr-sec">القائمة</div>
      ${item(DP.home, 'الخريطة', 'data-m="home"')}
      ${drv ? item(DP.wallet, 'شحن الرصيد', 'data-m="wallet"', bal !== null ? `<span class="dr-pill ${bal > 0 ? 'ok' : ''}"><bdi>${money(bal)}</bdi></span>` : chev, 'hl') : ''}
      <div class="dr-sec">على زوقك</div>
      ${opt(DP.moon, 'المظهر', seg('theme', themeNow(), [['auto', 'تلقائي'], ['light', 'فاتح'], ['dark', 'داكن']]))}
      ${opt(DP.coins, 'عرض الأسعار', seg('cur', S.currency, [['new', 'ليرة جديدة'], ['old', 'ليرة قديمة']]))}
      <button class="dr-item" type="button" data-m="haptic" role="switch" aria-checked="${haptic}" ${st()}><span class="dr-ic">${dI(DP.vib)}</span><span class="dr-tx">اهتزاز عند اللمس</span><span class="dr-sw"></span></button>
      ${item(DP.bell, 'الإشعارات', 'data-m="notif"', nTrail)}
      <div class="dr-sec">عن التطبيق</div>
      ${item(DP.info, 'من نحن', 'data-m="about"', chev)}
      ${item(DP.share, 'شارك التطبيق مع أصحابك', 'data-m="share"', chev)}
      ${link(DP.chat, 'الدعم عبر واتساب', waLink('مرحباً، بدي مساعدة بتطبيق على يمين'))}
      ${link(DP.doc, 'الشروط والأحكام', 'terms.html')}
      ${link(DP.shield, 'سياسة الخصوصية', 'privacy.html')}
      ${S.canInstall ? item(DP.dl, 'ثبّت التطبيق على موبايلك', 'data-m="install"', chev) : ''}
    </div>
    <div class="dr-foot">
      <button class="dr-logout" type="button" data-m="logout">${dI(DP.out)}تسجيل الخروج</button>
      <small>على يمين · الإصدار ${APP_VERSION}</small>
    </div>`;
}

function drawerAboutHtml() {
  const pts = ['السعر قدامك قبل ما تطلب، ولا مفاجآت بالطريق.', 'بتتابع كابتنك عالخريطة لحظة بلحظة.', 'الكباتن بيمرّوا على مراجعة الإدارة قبل ما يستقبلوا طلبات.', 'بتشارك مشوارك مع حدا بتثق فيه بضغطة وحدة.'];
  return `<div class="dr-head dr-head-sm">
      <button class="dr-close dr-back" type="button" data-m="back" aria-label="رجوع">${dI(DP.back)}</button>
      <div class="dr-title">من نحن</div>
      <i class="dr-strip" aria-hidden="true"></i>
    </div>
    <div class="dr-scroll"><div class="dr-about">
      <img src="logo.webp" alt="شعار على يمين">
      <h3>على يمين</h3>
      <p>تطبيق سوري بيوصّلك بأقرب كابتن بنقرة وحدة. غرضنا مشوار مرتّب وأجرة واضحة وراحة بال، لا أكتر ولا أقل.</p>
      <ul>${pts.map(t => `<li>${dI(DP.check)}<span>${t}</span></li>`).join('')}</ul>
      <a class="dr-cta" href="${waLink('مرحباً، بدي أتواصل معكم بخصوص تطبيق على يمين')}" target="_blank" rel="noopener">${dI(DP.chat)}تواصل معنا على واتساب</a>
    </div></div>
    <div class="dr-foot"><small>على يمين · الإصدار ${APP_VERSION}</small></div>`;
}

function renderDrawer(still) {
  const d = $('#drawer');
  if (!S.profile) { d.innerHTML = ''; return; }
  const sc = d.querySelector('.dr-scroll'), top = sc ? sc.scrollTop : 0;
  const fo = document.activeElement && d.contains(document.activeElement) ? document.activeElement : null;
  const key = fo && fo.dataset.m ? fo.dataset.m + '|' + (fo.dataset.v || '') : '';
  d.classList.toggle('still', !!still);
  d.innerHTML = drawerView === 'about' ? drawerAboutHtml() : drawerMenuHtml();
  const sc2 = d.querySelector('.dr-scroll'); if (sc2) sc2.scrollTop = top;
  if (key) { const [m, v] = key.split('|'); d.querySelector(`[data-m="${m}"]${v ? `[data-v="${v}"]` : ''}`)?.focus({ preventScroll: true }); }
}

function openDrawer() {
  if (!S.profile || drawerOpen) return;
  drawerOpen = true; drawerView = 'menu';
  renderDrawer(false);
  $('#drawer').classList.add('open'); $('#drawerBack').classList.add('open');
  $('#drawer').setAttribute('aria-hidden', 'false'); $('#menuBtn').setAttribute('aria-expanded', 'true');
  ['topbar', 'mapwrap', 'sheet'].forEach(id => { const el = document.getElementById(id); if (el) el.inert = true; });
  try { history.pushState({ drawer: 1 }, ''); } catch (e) {}
  setTimeout(() => $('#drawer .dr-close')?.focus({ preventScroll: true }), 60);
}
function closeDrawer(fromPop) {
  if (!drawerOpen) return;
  drawerOpen = false;
  $('#drawer').classList.remove('open'); $('#drawerBack').classList.remove('open');
  $('#drawer').setAttribute('aria-hidden', 'true'); $('#menuBtn').setAttribute('aria-expanded', 'false');
  ['topbar', 'mapwrap', 'sheet'].forEach(id => { const el = document.getElementById(id); if (el) el.inert = false; });
  if (!fromPop && history.state && history.state.drawer) { try { history.back(); } catch (e) {} }
  if (S.profile) $('#menuBtn').focus({ preventScroll: true });
}
async function shareApp() {
  const url = location.href.split('#')[0].split('?')[0].replace(/index\.html$/, '');
  const text = 'جرّب «على يمين»: اطلب مشوارك بنقرة وحدة وشوف السعر قبل ما تطلب.';
  try {
    if (navigator.share) await navigator.share({ title: 'على يمين', text, url });
    else window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank', 'noopener');
  } catch (e) { /* المستخدم ألغى المشاركة */ }
}

const drawerActions = {
  close: () => closeDrawer(),
  home: () => { S.driverPage = 'home'; closeDrawer(); render(); },
  wallet: () => { S.driverPage = 'wallet'; sheetCollapsed = false; updateSheetToggle(); lastBottom = -1; closeDrawer(); render(); },
  about: () => { drawerView = 'about'; renderDrawer(false); $('#drawer .dr-back')?.focus({ preventScroll: true }); },
  back: () => { drawerView = 'menu'; renderDrawer(false); $('#drawer .dr-close')?.focus({ preventScroll: true }); },
  theme: v => { PREF.set('theme', v); applyTheme(v); renderDrawer(true); },
  cur: v => { setCurrency(v); },
  haptic: () => { const on = PREF.get('haptic', '1') !== '1'; PREF.set('haptic', on ? '1' : '0'); if (on) navigator.vibrate?.(15); renderDrawer(true); },
  notif: async () => { if (notifState() === 'granted') { toast('الإشعارات شغّالة'); return; } await askNotif(); renderDrawer(true); },
  share: () => shareApp(),
  install: async () => { await actions.install(); renderDrawer(true); },
  logout: () => { closeDrawer(); logoutNow(); }
};
$('#drawer').addEventListener('click', e => {
  const el = e.target.closest('[data-m]'); if (!el) return;
  drawerActions[el.dataset.m]?.(el.dataset.v, el);
});
$('#drawerBack').addEventListener('click', () => closeDrawer());
addEventListener('popstate', () => { if (drawerOpen) closeDrawer(true); });
document.addEventListener('keydown', e => {
  if (!drawerOpen) return;
  if (e.key === 'Escape') { closeDrawer(); return; }
  if (e.key !== 'Tab') return;
  const f = [...$('#drawer').querySelectorAll('button:not([disabled]),a[href]')]; if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
$('#drawer').addEventListener('touchstart', e => { drawerTouchX = e.touches[0].clientX; }, { passive: true });
$('#drawer').addEventListener('touchmove', e => {
  if (drawerTouchX == null) return;
  if (e.touches[0].clientX - drawerTouchX > 70) { drawerTouchX = null; closeDrawer(); }   // سحب لليمين = إغلاق
}, { passive: true });
$('#drawer').addEventListener('touchend', () => { drawerTouchX = null; }, { passive: true });

$('#bell').onclick = askNotif;
$('#menuBtn').onclick = () => (drawerOpen ? closeDrawer() : openDrawer());
$('#sheetToggle').onclick = () => { sheetCollapsed = !sheetCollapsed; updateSheetToggle(); lastBottom = -1; updateMapInset(); };

new ResizeObserver(() => requestAnimationFrame(updateMapInset)).observe($('#sheet'));
addEventListener('resize', () => { if (wide()) sheetCollapsed = false; updateSheetToggle(); lastBottom = -1; updateMapInset(); M?.resize(); });

if (configured) {
  onAuthStateChanged(auth, async user => {
    if (S.signingUp) return;
    if (!user) { S.user = S.profile = null; S.booting = false; render(); return; }
    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      if (snap.exists()) finishLogin(user, snap.data());
      else if (isAdminEmail(user.email)) finishLogin(user, { name: 'المدير', phone: '', role: 'customer' });
      else { S.err = 'ما لقينا بيانات هالحساب. تواصل مع الدعم على واتساب ' + SUPPORT.display + '.'; await signOut(auth); }
    } catch (e) { onErr(e); }
    S.booting = false; render();
  });
} else { S.booting = false; }
/* ---------- لمسات تفاعلية: تموّج الأزرار + اهتزاز خفيف + تثبيت التطبيق ---------- */
document.addEventListener('pointerdown', e => {
  const b = e.target.closest && e.target.closest('.btn:not(:disabled), .rcard, .vcard');
  if (!b) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height);
  const s = document.createElement('span'); s.className = 'ripple';
  s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  b.appendChild(s); setTimeout(() => s.remove(), 600);
  if (PREF.get('haptic', '1') === '1') navigator.vibrate?.(8);
}, { passive: true });
let deferredInstall = null;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferredInstall = e; S.canInstall = true;
  const au = document.getElementById('auth'); if (au && !au.hidden) renderAuth();
});
addEventListener('appinstalled', () => {
  deferredInstall = null; S.canInstall = false; toast('انثبّت التطبيق. بتلاقيه عشاشتك');
  const au = document.getElementById('auth'); if (au && !au.hidden) renderAuth();
});
addEventListener('online', () => toast('رجع النت، كمّل مشوارك'));
addEventListener('offline', () => toast('النت قطع عنّا، تأكد من الاتصال', true));
registerSW();
render();
initMap();
