import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  collection,
  query,
  where,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  FIREBASE_CONFIG,
  ADMIN_EMAILS,
  SUPPORT_WHATSAPP,
  SUPPORT_DISPLAY,
  DEFAULT_CONFIG,
  DEFAULT_CENTER
} from "./config.js";

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  user: null,
  profile: null,
  isAdmin: false,
  currency: localStorage.getItem("ay_curr") || "new", // new | old
  theme: localStorage.getItem("ay_theme") || "auto",
  config: { ...DEFAULT_CONFIG },
  authMode: "login", // login | signup
  signupRole: "customer",
  signupVehicle: "car",
  stage: "pickup", // pickup | dest | confirm
  pickup: null,
  pickupName: "نقطة الانطلاق المحددة على الخريطة",
  dest: null,
  destName: "",
  km: 0,
  routeCoords: [],
  vehicleType: "car",
  promo: null,
  activeOrder: null,
  searchingOrders: [],
  driverOrders: [],
  driverPayments: [],
  adminTab: "overview",
  adminUsers: [],
  adminOrders: [],
  adminTopups: [],
  mapEngine: null,
  mapObj: null,
  markers: {},
  unsubs: []
};

/* ---------- أدوات مساعدة وحسابات التسعير والعمولة ---------- */
function toast(msg, bad = false) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.className = "show" + (bad ? " bad" : "");
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = ""; }, 3400);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function isValidEmail(raw) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(raw || "").trim());
}

function cleanPhone(raw) {
  const cleaned = String(raw || "").replace(/[^0-9+]/g, "").trim();
  const digits = cleaned.replace(/[^0-9]/g, "");
  return digits.length >= 8 ? cleaned : "";
}

function fmtMoney(amountNew) {
  const n = Math.round(Number(amountNew) || 0);
  if (state.currency === "old") {
    const oldVal = n * (Number(state.config.oldLiraMultiplier) || 100);
    return `${oldVal.toLocaleString("ar-SY")} ل.س (قديمة)`;
  }
  return `${n.toLocaleString("ar-SY")} ل.س (جديدة)`;
}

function getKmRateNew(vType) {
  return vType === "motor"
    ? Number(state.config.motorPerKmNew ?? 30)
    : Number(state.config.carPerKmNew ?? 80);
}

function getBaseFareNew(vType) {
  return vType === "motor"
    ? Number(state.config.motorBaseNew ?? 30)
    : Number(state.config.carBaseNew ?? 80);
}

function calcFare(km, vType) {
  const base = getBaseFareNew(vType);
  const perKm = getKmRateNew(vType);
  return Math.max(base, Math.round(base + km * perKm));
}

function calcExtraFareNew(extraKm, vType) {
  const safeKm = Math.max(0, Number(extraKm) || 0);
  return Math.round(safeKm * getKmRateNew(vType));
}

function calcOrderFinalFareNew(order) {
  const baseNet = Math.max(0, (Number(order.fareNew) || 0) - (Number(order.discountNew) || 0));
  const extraFare = Math.max(0, Number(order.extraFareNew) || 0);
  return baseNet + extraFare;
}

function calcCommissionNew(order) {
  const finalFare = calcOrderFinalFareNew(order);
  const pct = Number(order.commissionPct ?? state.config.commissionPct ?? 5);
  return Math.round(finalFare * (pct / 100));
}

function haversineKm(a, b) {
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return Math.max(0.4, +(R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)) * 1.25).toFixed(1));
}

function applyTheme(t) {
  state.theme = t;
  localStorage.setItem("ay_theme", t);
  if (t === "light" || t === "dark") {
    document.documentElement.dataset.theme = t;
    document.documentElement.style.colorScheme = t;
  } else {
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "light dark";
  }
}

function clearSubs() {
  state.unsubs.forEach(fn => { try { fn(); } catch {} });
  state.unsubs = [];
}

function hideSplash() {
  const sp = $("#splash");
  if (!sp) return;
  try { localStorage.setItem("alaYaminWelcomeSeen", "1"); } catch {}
  sp.classList.add("out");
  setTimeout(() => sp.remove(), 480);
}

/* ---------- إدارة الخريطة (MapLibre مع بديل Leaflet التلقائي) ---------- */
function initMap() {
  if (state.mapObj) return;
  const container = $("#map");
  if (!container) return;

  try {
    if (window.maplibregl) {
      const map = new maplibregl.Map({
        container: "map",
        style: "https://tiles.openfreemap.org/styles/liberty",
        center: [DEFAULT_CENTER.lng, DEFAULT_CENTER.lat],
        zoom: 14,
        attributionControl: false
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-left");
      map.on("movestart", () => $("#cpin")?.classList.add("lift"));
      map.on("moveend", () => {
        $("#cpin")?.classList.remove("lift");
        onMapCenterMoved();
      });
      state.mapEngine = "maplibre";
      state.mapObj = map;
      locateMe(true);
      return;
    }
  } catch (e) {
    console.warn("MapLibre fallback to Leaflet:", e);
  }

  if (window.L) {
    const map = L.map("map", { zoomControl: true }).setView([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], 14);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap"
    }).addTo(map);
    map.on("movestart", () => $("#cpin")?.classList.add("lift"));
    map.on("moveend", () => {
      $("#cpin")?.classList.remove("lift");
      onMapCenterMoved();
    });
    state.mapEngine = "leaflet";
    state.mapObj = map;
    locateMe(true);
  } else {
    container.innerHTML = `<div class="map-fail"><b>تعذّر تحميل الخريطة</b><span>تحقق من اتصال الإنترنت ثم أعد المحاولة</span><button class="btn" onclick="location.reload()">إعادة المحاولة</button></div>`;
  }
}

function getMapCenter() {
  if (!state.mapObj) return { ...DEFAULT_CENTER };
  const c = state.mapObj.getCenter();
  return { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) };
}

function flyTo(pt, zoom = 15) {
  if (!state.mapObj || !pt) return;
  if (state.mapEngine === "maplibre") {
    state.mapObj.flyTo({ center: [pt.lng, pt.lat], zoom });
  } else {
    state.mapObj.setView([pt.lat, pt.lng], zoom);
  }
}

function locateMe(silent = false) {
  if (!navigator.geolocation) {
    if (!silent) toast("المتصفح لا يدعم تحديد الموقع", true);
    return;
  }
  navigator.geolocation.getCurrentPosition(
    pos => {
      const pt = { lat: +pos.coords.latitude.toFixed(6), lng: +pos.coords.longitude.toFixed(6) };
      flyTo(pt, 15);
      if (!state.pickup) {
        state.pickup = pt;
        reverseGeocode(pt, name => { state.pickupName = name; renderCustomerSheet(); });
      }
      if (!silent) toast("تم تحديد موقعك الحالي");
    },
    () => { if (!silent) toast("تعذّر الوصول لموقعك، حرّك الخريطة يدوياً", true); },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

let geoTimer = null;
function reverseGeocode(pt, cb) {
  clearTimeout(geoTimer);
  geoTimer = setTimeout(async () => {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${pt.lat}&lon=${pt.lng}&accept-language=ar`);
      const data = await res.json();
      const label = data?.name || data?.address?.road || data?.address?.suburb || data?.display_name?.split(",").slice(0, 2).join("، ") || `${pt.lat}, ${pt.lng}`;
      cb(label);
    } catch {
      cb(`${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`);
    }
  }, 450);
}

async function searchPlaces(q) {
  if (!q || q.trim().length < 2) return [];
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q + " سوريا")}&limit=5&accept-language=ar`);
    return await res.json();
  } catch {
    return [];
  }
}

async function computeRoute(a, b) {
  try {
    const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`);
    const data = await res.json();
    const route = data?.routes?.[0];
    if (route) {
      state.km = Math.max(0.5, +(route.distance / 1000).toFixed(1));
      const coords = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
      const step = Math.max(1, Math.floor(coords.length / 60));
      state.routeCoords = coords.filter((_, idx) => idx % step === 0).slice(0, 75);
      drawRouteOnMap(coords);
      return;
    }
  } catch {}
  state.km = haversineKm(a, b);
  state.routeCoords = [a, b];
  drawRouteOnMap([a, b]);
}

function drawRouteOnMap(coords) {
  if (!state.mapObj) return;
  if (state.mapEngine === "maplibre") {
    const geojson = {
      type: "Feature",
      geometry: { type: "LineString", coordinates: coords.map(p => [p.lng, p.lat]) }
    };
    if (state.mapObj.getSource("ay-route")) {
      state.mapObj.getSource("ay-route").setData(geojson);
    } else if (state.mapObj.isStyleLoaded()) {
      state.mapObj.addSource("ay-route", { type: "geojson", data: geojson });
      state.mapObj.addLayer({
        id: "ay-route-line",
        type: "line",
        source: "ay-route",
        paint: { "line-color": "#D6452F", "line-width": 5 }
      });
    }
  } else if (state.mapEngine === "leaflet") {
    if (state.markers.routeLine) state.markers.routeLine.remove();
    state.markers.routeLine = L.polyline(coords.map(p => [p.lat, p.lng]), { color: "#D6452F", weight: 5 }).addTo(state.mapObj);
  }
}

function onMapCenterMoved() {
  if (state.profile?.role !== "customer" || state.activeOrder) return;
  const c = getMapCenter();
  if (state.stage === "pickup") {
    state.pickup = c;
    reverseGeocode(c, name => { state.pickupName = name; renderCustomerSheet(); });
  } else if (state.stage === "dest") {
    state.dest = c;
    reverseGeocode(c, name => { state.destName = name; renderCustomerSheet(); });
  }
}

/* ---------- شاشة الدخول وإنشاء الحساب (إيميل حقيقي + رقم هاتف) ---------- */
function pwScore(pw) {
  let s = 0;
  if (pw.length >= 6) s++;
  if (pw.length >= 8) s++;
  if (/[0-9]/.test(pw) && /[a-zA-Z؀-ۿ]/.test(pw)) s++;
  if (/[^a-zA-Z0-9؀-ۿ]/.test(pw) || pw.length >= 11) s++;
  return s;
}

function renderAuth() {
  const root = $("#auth");
  root.hidden = false;
  $("#topbar").hidden = true;
  $("#sheet").hidden = true;
  $("#admin").hidden = true;

  const isSignup = state.authMode === "signup";
  const isDriver = state.signupRole === "driver";

  root.innerHTML = `
    <section class="hero">
      <div class="brand">
        <svg class="logo" viewBox="0 0 32 32"><use href="#logo"/></svg>
        <span>على يمين | ALA YAMIN</span>
      </div>
      <h1>مشوارك بأمان.. <em>ووقتك أغلى</em></h1>
      <ul>
        <li><svg class="i" viewBox="0 0 24 24"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>تسعيرة واضحة: سيارة 8,000 ل.س/كم وموتور 3,000 ل.س/كم (قديمة)</li>
        <li><svg class="i" viewBox="0 0 24 24"><path d="M12 21s-6-4.35-6-10a6 6 0 1 1 12 0c0 5.65-6 10-6 10z"/><circle cx="12" cy="11" r="2"/></svg>عداد مسافة إضافي لتمديد الوجهة ("تقريب أكثر") بزيادة تلقائية للأجرة</li>
        <li><svg class="i" viewBox="0 0 24 24"><path d="M9 12l2 2 4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/></svg>تسجيل كامل بالبريد الإلكتروني ورقم الهاتف معاً</li>
      </ul>
      <div class="road"><svg class="logo" viewBox="0 0 32 32"><use href="#logo"/></svg></div>
    </section>

    <section class="authcard">
      <form class="body enter" id="authForm" novalidate>
        <div class="seg" role="tablist" aria-label="طريقة الدخول">
          <button type="button" id="tabLogin" aria-pressed="${!isSignup}">تسجيل الدخول</button>
          <button type="button" id="tabSignup" aria-pressed="${isSignup}">إنشاء حساب جديد</button>
        </div>

        <h2>${isSignup ? "إنشاء حساب في على يمين" : "أهلاً بعودتك"}</h2>
        <p class="hint">${isSignup ? "أدخل البريد الإلكتروني ورقم الهاتف واختر نوع حسابك" : "سجّل دخولك بالبريد الإلكتروني وكلمة المرور"}</p>

        ${isSignup ? `
          <div class="rcards" role="group" aria-label="نوع الحساب">
            <button type="button" class="rcard" data-role="customer" aria-pressed="${!isDriver}">
              <span class="rc-ic"><svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>
              <b>راكب</b>
              <small>اطلب تاكسي أو دراجة بسهولة</small>
            </button>
            <button type="button" class="rcard" data-role="driver" aria-pressed="${isDriver}">
              <span class="rc-ic"><svg viewBox="0 0 24 24"><path d="M5 17h14M6 12l2-5h8l2 5"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/></svg></span>
              <b>كابتن</b>
              <small>استقبل طلبات وحقّق دخلك</small>
            </button>
          </div>

          <label>الاسم الكامل
            <span class="ifield">
              <svg class="lead" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
              <input id="fName" type="text" required minlength="2" maxlength="60" placeholder="مثال: أحمد المحمد" autocomplete="name">
            </span>
          </label>
        ` : ""}

        <label>البريد الإلكتروني
          <span class="ifield">
            <svg class="lead" viewBox="0 0 24 24"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
            <input id="fEmail" type="email" required placeholder="example@domain.com" autocomplete="email">
          </span>
        </label>

        ${isSignup ? `
          <label>رقم الهاتف (الموبايل)
            <span class="ifield">
              <svg class="lead" viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
              <input id="fPhone" type="tel" inputmode="tel" required minlength="8" maxlength="20" placeholder="09XXXXXXXX" autocomplete="tel">
            </span>
          </label>
        ` : ""}

        <label>كلمة المرور
          <span class="ifield has-tail">
            <svg class="lead" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            <input id="fPass" type="password" required minlength="6" placeholder="6 أحرف أو أرقام على الأقل" autocomplete="${isSignup ? "new-password" : "current-password"}">
            <button type="button" class="iconbtn eye" id="toggleEye" aria-label="إظهار كلمة المرور">
              <svg class="i" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
          </span>
        </label>

        ${isSignup ? `
          <div class="pwm" id="pwMeter" data-s="0"><i></i><i></i><i></i><i></i><span>ضعيفة</span></div>
        ` : ""}

        ${isSignup && isDriver ? `
          <div class="roles" role="group" aria-label="نوع المركبة">
            <button type="button" data-veh="car" aria-pressed="${state.signupVehicle === "car"}">سيارة تاكسي<small>80 ل.س جديدة/كم</small></button>
            <button type="button" data-veh="motor" aria-pressed="${state.signupVehicle === "motor"}">دراجة نارية<small>30 ل.س جديدة/كم</small></button>
          </div>
          ${state.signupVehicle === "car" ? `
            <div class="grid2">
              <label>نوع السيارة
                <input id="fCarModel" type="text" required maxlength="40" placeholder="مثال: كيا ريو">
              </label>
              <label>رقم اللوحة
                <input id="fPlate" type="text" required maxlength="20" placeholder="مثال: 123456 دمشق">
              </label>
            </div>
          ` : ""}
          <p class="note">حساب الكابتن يحتاج موافقة الإدارة قبل استقبال الطلبات، ويتم خصم عمولة 5% تلقائياً عند إنهاء الرحلة.</p>
        ` : ""}

        <div class="status err" id="authErr" hidden></div>

        <button type="submit" class="btn" id="authSubmit">${isSignup ? "إنشاء الحساب والمتابعة" : "دخول للتطبيق"}</button>

        <p class="legal">بالمتابعة أنت توافق على <a href="terms.html">الشروط والأحكام</a> و <a href="privacy.html">سياسة الخصوصية</a> · <a href="https://wa.me/${SUPPORT_WHATSAPP}" target="_blank" rel="noopener">دعم واتساب</a></p>
      </form>
    </section>
  `;

  $("#tabLogin").onclick = () => { state.authMode = "login"; renderAuth(); };
  $("#tabSignup").onclick = () => { state.authMode = "signup"; renderAuth(); };

  $$(".rcard", root).forEach(btn => {
    btn.onclick = () => { state.signupRole = btn.dataset.role; renderAuth(); };
  });
  $$("[data-veh]", root).forEach(btn => {
    btn.onclick = () => { state.signupVehicle = btn.dataset.veh; renderAuth(); };
  });

  $("#toggleEye").onclick = () => {
    const inp = $("#fPass");
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    $("#toggleEye").classList.toggle("on", show);
  };

  if (isSignup) {
    $("#fPass").oninput = e => {
      const s = pwScore(e.target.value);
      const labels = ["ضعيفة", "مقبولة", "جيدة", "قوية", "ممتازة"];
      const m = $("#pwMeter");
      m.dataset.s = String(s);
      m.querySelector("span").textContent = labels[s] || "ضعيفة";
    };
  }

  $("#authForm").onsubmit = handleAuthSubmit;
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const errEl = $("#authErr");
  const btn = $("#authSubmit");
  errEl.hidden = true;

  const email = ($("#fEmail")?.value || "").trim().toLowerCase();
  const pass = $("#fPass")?.value || "";

  if (!isValidEmail(email)) {
    errEl.textContent = "يرجى إدخال بريد إلكتروني صحيح (مثال: name@example.com).";
    errEl.hidden = false;
    return;
  }
  if (pass.length < 6) {
    errEl.textContent = "كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل.";
    errEl.hidden = false;
    return;
  }

  btn.disabled = true;
  try {
    if (state.authMode === "login") {
      await signInWithEmailAndPassword(auth, email, pass);
      toast("تم تسجيل الدخول بنجاح");
    } else {
      const name = ($("#fName")?.value || "").trim();
      const phone = cleanPhone($("#fPhone")?.value || "");
      if (name.length < 2) throw new Error("يرجى كتابة الاسم الكامل.");
      if (!phone) throw new Error("يرجى إدخال رقم هاتف صحيح (8 أرقام على الأقل).");

      const payload = { name, email, phone, role: state.signupRole };
      if (state.signupRole === "driver") {
        payload.vehicle = state.signupVehicle;
        payload.approved = false;
        payload.disabled = false;
        payload.walletNew = 0;
        if (state.signupVehicle === "car") {
          const carModel = ($("#fCarModel")?.value || "").trim();
          const plate = ($("#fPlate")?.value || "").trim();
          if (!carModel || !plate) throw new Error("يرجى إدخال نوع السيارة ورقم اللوحة.");
          payload.carModel = carModel;
          payload.plate = plate;
        }
      }

      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await setDoc(doc(db, "users", cred.user.uid), payload);
      toast("تم إنشاء حسابك بالبريد الإلكتروني ورقم الهاتف بنجاح!");
    }
  } catch (err) {
    const code = err?.code || "";
    const mapMsg = {
      "auth/invalid-credential": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
      "auth/user-not-found": "لا يوجد حساب مسجّل بهذا البريد الإلكتروني.",
      "auth/wrong-password": "كلمة المرور غير صحيحة.",
      "auth/email-already-in-use": "هذا البريد الإلكتروني مسجّل مسبقاً، جرّب تسجيل الدخول.",
      "auth/invalid-email": "صيغة البريد الإلكتروني غير صحيحة.",
      "auth/network-request-failed": "تعذّر الاتصال بالشبكة، تحقق من الإنترنت."
    };
    errEl.textContent = mapMsg[code] || err.message || "حدث خطأ غير متوقع.";
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

/* ---------- القائمة الجانبية (Drawer) ---------- */
function setupDrawer() {
  const drawer = $("#drawer");
  const back = $("#drawerBack");
  const btn = $("#menuBtn");
  if (!drawer || !btn) return;

  const open = () => {
    renderDrawer();
    drawer.classList.add("open");
    back.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    btn.setAttribute("aria-expanded", "true");
  };
  const close = () => {
    drawer.classList.remove("open");
    back.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    btn.setAttribute("aria-expanded", "false");
  };
  btn.onclick = open;
  back.onclick = close;
  drawer._close = close;
}

function renderDrawer() {
  const drawer = $("#drawer");
  const p = state.profile || {};
  const initial = (p.name || "ع").trim()[0];
  const roleLabel = state.isAdmin ? "مدير النظام" : (p.role === "driver" ? "كابتن" : "راكب");

  drawer.innerHTML = `
    <div class="dr-head">
      <button class="dr-close" id="drClose" type="button" aria-label="إغلاق">
        <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
      <div class="dr-who">
        <div class="dr-av">${esc(initial)}</div>
        <div class="dr-nm">
          <b>${esc(p.name || "مستخدم على يمين")}</b>
          <small>${roleLabel}</small>
        </div>
      </div>
      <div class="dr-strip"></div>
    </div>

    <div class="dr-scroll">
      <div class="dr-sec">العملة والمظهر</div>
      <div class="dr-opt">
        <div class="r1"><span>عملة عرض الأجرة</span></div>
        <div class="dr-seg">
          <button type="button" data-curr="new" aria-pressed="${state.currency === "new"}">ليرة جديدة</button>
          <button type="button" data-curr="old" aria-pressed="${state.currency === "old"}">ليرة قديمة</button>
        </div>
      </div>
      <div class="dr-opt">
        <div class="r1"><span>مظهر التطبيق</span></div>
        <div class="dr-seg">
          <button type="button" data-th="auto" aria-pressed="${state.theme === "auto"}">تلقائي</button>
          <button type="button" data-th="light" aria-pressed="${state.theme === "light"}">نهاري</button>
          <button type="button" data-th="dark" aria-pressed="${state.theme === "dark"}">ليلي</button>
        </div>
      </div>

      <div class="dr-sec">روابط ومساعدة</div>
      <a class="dr-item hl" href="https://wa.me/${SUPPORT_WHATSAPP}" target="_blank" rel="noopener">
        <span class="dr-ic"><svg viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg></span>
        <span class="dr-tx">الدعم الفني (واتساب ${SUPPORT_DISPLAY})</span>
      </a>
      <a class="dr-item" href="terms.html">
        <span class="dr-ic"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg></span>
        <span class="dr-tx">الشروط والأحكام</span>
      </a>
      <a class="dr-item" href="privacy.html">
        <span class="dr-ic"><svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span>
        <span class="dr-tx">سياسة الخصوصية</span>
      </a>
    </div>

    <div class="dr-foot">
      <button class="dr-logout" id="drLogout" type="button">
        <svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>
        تسجيل الخروج
      </button>
      <small>على يمين © 2026 — سوريا</small>
    </div>
  `;

  $("#drClose").onclick = drawer._close;
  $$("[data-curr]", drawer).forEach(b => {
    b.onclick = () => {
      state.currency = b.dataset.curr;
      localStorage.setItem("ay_curr", state.currency);
      renderDrawer();
      refreshActiveView();
    };
  });
  $$("[data-th]", drawer).forEach(b => {
    b.onclick = () => {
      applyTheme(b.dataset.th);
      renderDrawer();
    };
  });
  $("#drLogout").onclick = async () => {
    drawer._close();
    await signOut(auth);
  };
}

/* ---------- واجهة الراكب + عداد الكيلومتر الإضافي ("تقريب أكثر") ---------- */
function renderCustomerSheet() {
  const panel = $("#panel");
  const cpin = $("#cpin");
  if (!panel) return;

  if (state.activeOrder) {
    cpin.hidden = true;
    renderActiveOrderForCustomer(panel, state.activeOrder);
    return;
  }

  cpin.hidden = false;
  cpin.dataset.stage = state.stage === "dest" ? "dest" : "pickup";

  const fare = calcFare(state.km || 1, state.vehicleType);
  const disc = state.promo ? Math.round(fare * (state.promo.pct / 100)) : 0;
  const total = Math.max(0, fare - disc);

  panel.innerHTML = `
    ${state.config.offerBanner ? `
      <div class="offer">
        <div><b>عرض خاص</b><p>${esc(state.config.offerBanner)}</p></div>
      </div>
    ` : ""}

    <div class="row">
      <button type="button" class="btn sm ${state.stage === "pickup" ? "" : "ghost"}" id="btnPickStage">1. نقطة الانطلاق</button>
      <button type="button" class="btn sm ${state.stage === "dest" ? "" : "ghost"}" id="btnDestStage">2. الوجهة</button>
      <button type="button" class="btn sm ghost" id="btnMyLoc" title="موقعي الحالي">موقعي</button>
    </div>

    <div class="search">
      <svg class="i" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
      <input id="placeSearch" type="search" placeholder="${state.stage === "pickup" ? "ابحث عن حي أو شارع للانطلاق..." : "ابحث عن وجهتك..."}">
    </div>
    <div class="results" id="searchResults" hidden></div>

    <div class="trip">
      <div class="pt"><span class="d g"></span><div><small>الانطلاق</small><p>${esc(state.pickupName || "حرّك الخريطة لتحديد الانطلاق")}</p></div></div>
      <div class="vl"></div>
      <div class="pt"><span class="d r"></span><div><small>الوجهة</small><p>${esc(state.destName || "اختر الوجهة من الخريطة أو البحث")}</p></div></div>
    </div>

    <div class="vcards">
      <button type="button" class="vcard" data-v="car" aria-pressed="${state.vehicleType === "car"}">
        <b>سيارة تاكسي</b>
        <small>${fmtMoney(getKmRateNew("car"))} / كم</small>
        <span class="est">${fmtMoney(calcFare(state.km || 1, "car"))}</span>
      </button>
      <button type="button" class="vcard" data-v="motor" aria-pressed="${state.vehicleType === "motor"}">
        <b>دراجة نارية</b>
        <small>${fmtMoney(getKmRateNew("motor"))} / كم</small>
        <span class="est">${fmtMoney(calcFare(state.km || 1, "motor"))}</span>
      </button>
    </div>

    ${state.dest ? `
      <div class="row promo">
        <input id="promoInput" type="text" placeholder="كود خصم (اختياري)" value="${esc(state.promo?.code || "")}">
        <button type="button" class="btn ghost sm" id="applyPromoBtn">تطبيق</button>
      </div>

      <div class="fare">
        <div><span>المسافة التقديرية</span><b>${state.km} كم</b></div>
        <div><span>الأجرة الأساسية</span><span>${fmtMoney(fare)}</span></div>
        ${disc > 0 ? `<div class="disc"><span>الخصم (${state.promo.pct}%)</span><span>- ${fmtMoney(disc)}</span></div>` : ""}
        <div class="total"><span>المجموع (نقداً)</span><span>${fmtMoney(total)}</span></div>
      </div>

      <button type="button" class="btn go" id="confirmOrderBtn">تأكيد وطلب الكابتن الآن</button>
    ` : `
      <button type="button" class="btn" id="setPinBtn">${state.stage === "pickup" ? "تثبيت نقطة الانطلاق والانتقال للوجهة" : "تثبيت الوجهة وحساب الأجرة"}</button>
    `}
  `;

  $("#btnPickStage").onclick = () => { state.stage = "pickup"; renderCustomerSheet(); };
  $("#btnDestStage").onclick = () => { state.stage = "dest"; renderCustomerSheet(); };
  $("#btnMyLoc").onclick = () => locateMe(false);

  $$(".vcard", panel).forEach(b => {
    b.onclick = () => { state.vehicleType = b.dataset.v; renderCustomerSheet(); };
  });

  if ($("#setPinBtn")) {
    $("#setPinBtn").onclick = async () => {
      const c = getMapCenter();
      if (state.stage === "pickup") {
        state.pickup = c;
        reverseGeocode(c, name => { state.pickupName = name; renderCustomerSheet(); });
        state.stage = "dest";
        renderCustomerSheet();
      } else {
        state.dest = c;
        reverseGeocode(c, name => { state.destName = name; renderCustomerSheet(); });
        if (!state.pickup) state.pickup = { ...DEFAULT_CENTER };
        await computeRoute(state.pickup, state.dest);
        state.stage = "confirm";
        renderCustomerSheet();
      }
    };
  }

  let sTimer = null;
  $("#placeSearch").oninput = e => {
    clearTimeout(sTimer);
    const val = e.target.value;
    sTimer = setTimeout(async () => {
      const box = $("#searchResults");
      const items = await searchPlaces(val);
      if (!items.length) { box.hidden = true; return; }
      box.hidden = false;
      box.innerHTML = items.map((it, idx) => `<button type="button" data-idx="${idx}">${esc(it.display_name)}</button>`).join("");
      $$("button", box).forEach(btn => {
        btn.onclick = async () => {
          const item = items[Number(btn.dataset.idx)];
          const pt = { lat: +Number(item.lat).toFixed(6), lng: +Number(item.lon).toFixed(6) };
          const shortName = item.display_name.split(",").slice(0, 2).join("، ");
          flyTo(pt, 15);
          if (state.stage === "pickup") {
            state.pickup = pt;
            state.pickupName = shortName;
            state.stage = "dest";
          } else {
            state.dest = pt;
            state.destName = shortName;
            if (!state.pickup) state.pickup = getMapCenter();
            await computeRoute(state.pickup, state.dest);
            state.stage = "confirm";
          }
          renderCustomerSheet();
        };
      });
    }, 450);
  };

  if ($("#applyPromoBtn")) {
    $("#applyPromoBtn").onclick = async () => {
      const code = ($("#promoInput").value || "").trim().toUpperCase();
      if (!code) return;
      try {
        const snap = await getDoc(doc(db, "promos", code));
        if (!snap.exists() || snap.data().active === false) {
          toast("كود الخصم غير صالح أو منتهي", true);
          return;
        }
        state.promo = { code, pct: Number(snap.data().pct) || 10 };
        toast(`تم تفعيل خصم ${state.promo.pct}%`);
        renderCustomerSheet();
      } catch {
        toast("تعذّر التحقق من الكود", true);
      }
    };
  }

  if ($("#confirmOrderBtn")) {
    $("#confirmOrderBtn").onclick = createCustomerOrder;
  }
}

async function createCustomerOrder() {
  const btn = $("#confirmOrderBtn");
  if (!btn || !state.pickup || !state.dest) return;
  btn.disabled = true;

  const fareNew = calcFare(state.km, state.vehicleType);
  const discountNew = state.promo ? Math.round(fareNew * (state.promo.pct / 100)) : 0;

  try {
    await addDoc(collection(db, "orders"), {
      customerId: state.user.uid,
      customerName: state.profile.name,
      customerPhone: state.profile.phone,
      pickup: state.pickup,
      dest: state.dest,
      pickupName: state.pickupName || "نقطة الانطلاق",
      destName: state.destName || "الوجهة",
      route: state.routeCoords.slice(0, 80),
      km: Number(state.km),
      extraKm: 0,
      extraFareNew: 0,
      vehicleType: state.vehicleType,
      paymentMethod: "cash",
      paymentStatus: "unpaid",
      fareNew,
      discountNew,
      promoCode: state.promo ? state.promo.code : null,
      status: "searching",
      createdAt: serverTimestamp()
    });
    toast("تم إرسال طلبك! جاري البحث عن أقرب كابتن...");
  } catch (err) {
    console.error(err);
    toast("تعذّر إرسال الطلب، تحقق من بياناتك والاتصال", true);
  } finally {
    btn.disabled = false;
  }
}

async function addExtraKilometersToOrder(order, addKmStep) {
  const step = Math.max(0.5, Number(addKmStep) || 1);
  const currentExtraKm = Number(order.extraKm) || 0;
  const nextExtraKm = +(currentExtraKm + step).toFixed(1);
  if (nextExtraKm > 200) {
    toast("تم الوصول للحد الأقصى للمسافة الإضافية", true);
    return;
  }
  const nextExtraFareNew = calcExtraFareNew(nextExtraKm, order.vehicleType);
  const baseDest = order.dest || state.dest || DEFAULT_CENTER;
  const nextDest = {
    lat: +(Number(baseDest.lat) + 0.004 * step).toFixed(6),
    lng: +(Number(baseDest.lng) + 0.004 * step).toFixed(6)
  };
  const nextDestName = `${order.destName || "الوجهة"} (+${nextExtraKm} كم تقريب إضافي)`;

  try {
    await updateDoc(doc(db, "orders", order.id), {
      extraKm: nextExtraKm,
      extraFareNew: nextExtraFareNew,
      dest: nextDest,
      destName: nextDestName
    });
    toast(`تم إضافة ${step} كم ("تقريب أكثر") وتحديث الأجرة تلقائياً`);
  } catch (err) {
    console.error(err);
    toast("تعذّر تحديث عداد المسافة الإضافية", true);
  }
}

function renderActiveOrderForCustomer(panel, o) {
  const extraKm = Number(o.extraKm) || 0;
  const extraFareNew = Number(o.extraFareNew) || 0;
  const finalFareNew = calcOrderFinalFareNew(o);

  if (o.status === "searching") {
    panel.innerHTML = `
      <div class="radar"><i></i><i></i><i></i><div class="core">تاكسي</div></div>
      <h2 style="text-align:center">جاري البحث عن كابتن قريب...</h2>
      <p class="hint" style="text-align:center">الأجرة التقديرية: <b>${fmtMoney(finalFareNew)}</b> (${o.km} كم)</p>
      <div class="trip">
        <div class="pt"><span class="d g"></span><div><small>من</small><p>${esc(o.pickupName)}</p></div></div>
        <div class="vl"></div>
        <div class="pt"><span class="d r"></span><div><small>إلى</small><p>${esc(o.destName)}</p></div></div>
      </div>
      <button type="button" class="btn danger" id="cancelOrderBtn">إلغاء الطلب</button>
    `;
    $("#cancelOrderBtn").onclick = async () => {
      await updateDoc(doc(db, "orders", o.id), { status: "cancelled" });
      toast("تم إلغاء الطلب");
    };
    return;
  }

  if (o.status === "accepted" || o.status === "ontrip") {
    panel.innerHTML = `
      <ul class="steps">
        <li class="done"><i></i><span>تم القبول</span></li>
        <li class="${o.status === "ontrip" ? "done" : "cur"}"><i></i><span>الوصول / بالطريق</span></li>
        <li class="${o.status === "ontrip" ? "cur" : ""}"><i></i><span>الرحلة جارية</span></li>
      </ul>
      <div class="person">
        <div class="avatar">${esc((o.driverFirstName || "ك")[0])}</div>
        <div>
          <b>الكابتن ${esc(o.driverFirstName || "")}</b>
          <small>${esc(o.driverCar || (o.driverVehicle === "motor" ? "دراجة نارية" : "سيارة تاكسي"))}</small>
        </div>
        ${o.driverPlate ? `<span class="plate">${esc(o.driverPlate)}</span>` : ""}
      </div>

      <div class="topup">
        <b>عداد المسافة الإضافية ("تقريب أكثر")</b>
        <small class="hint">إذا وصلت وأحببت أن يقرّبك الكابتن أكثر، أضف كيلومترات وسيزيد السعر تلقائياً (${fmtMoney(getKmRateNew(o.vehicleType))} / كم):</small>
        <div class="row">
          <button type="button" class="btn ghost sm" id="addExtra1Km">+ 1 كم</button>
          <button type="button" class="btn ghost sm" id="addExtra2Km">+ 2 كم</button>
        </div>
      </div>

      <div class="fare">
        <div><span>المسافة الأساسية</span><b>${o.km} كم</b></div>
        <div><span>مسافة إضافية ("تقريب")</span><b>+${extraKm} كم</b></div>
        ${extraFareNew > 0 ? `<div><span>أجرة المسافة الإضافية</span><span>+ ${fmtMoney(extraFareNew)}</span></div>` : ""}
        <div class="total"><span>المجموع الحالي (نقداً)</span><span>${fmtMoney(finalFareNew)}</span></div>
      </div>
      ${o.status === "accepted" ? `<button type="button" class="btn danger" id="cancelOrderBtn">إلغاء الطلب</button>` : ""}
    `;
    $("#addExtra1Km").onclick = () => addExtraKilometersToOrder(o, 1);
    $("#addExtra2Km").onclick = () => addExtraKilometersToOrder(o, 2);
    if ($("#cancelOrderBtn")) {
      $("#cancelOrderBtn").onclick = async () => {
        await updateDoc(doc(db, "orders", o.id), { status: "cancelled" });
        toast("تم إلغاء الطلب");
      };
    }
    return;
  }

  if (o.status === "done") {
    panel.innerHTML = `
      <h2 style="text-align:center">الحمد لله على السلامة!</h2>
      <p class="hint" style="text-align:center">المسافة الإجمالية: <b>${+(Number(o.km || 0) + extraKm).toFixed(1)} كم</b> · المبلغ النهائي نقداً: <b>${fmtMoney(finalFareNew)}</b></p>
      <div class="stars" id="rateStars">
        ${[1, 2, 3, 4, 5].map(n => `<button type="button" data-r="${n}">★</button>`).join("")}
      </div>
      <button type="button" class="btn" id="finishDoneBtn">إغلاق وبدء مشوار جديد</button>
    `;
    $$("#rateStars button").forEach(b => {
      b.onclick = async () => {
        const rating = Number(b.dataset.r);
        $$("#rateStars button").forEach((x, idx) => x.classList.toggle("on", idx < rating));
        await updateDoc(doc(db, "orders", o.id), { rating });
        toast("شكراً لتقييمك!");
      };
    });
    $("#finishDoneBtn").onclick = () => {
      state.activeOrder = null;
      state.dest = null;
      state.destName = "";
      state.promo = null;
      state.stage = "pickup";
      renderCustomerSheet();
    };
  }
}

/* ---------- واجهة الكابتن + خصم عمولة 5% تلقائياً عند انتهاء الرحلة ---------- */
function calcDriverWallet() {
  const charged = state.driverPayments.reduce((s, p) => s + (Number(p.amountNew) || 0), 0);
  const commissions = state.driverOrders
    .filter(o => o.status === "done")
    .reduce((s, o) => s + calcCommissionNew(o), 0);
  return charged - commissions;
}

async function completeDriverTripWithCommission(trip) {
  const commissionNew = calcCommissionNew(trip);
  await updateDoc(doc(db, "orders", trip.id), {
    status: "done",
    doneAt: Date.now(),
    commissionDeductedNew: commissionNew
  });

  try {
    const currentWallet = calcDriverWallet() - commissionNew;
    await updateDoc(doc(db, "users", state.user.uid), {
      walletNew: currentWallet
    });
  } catch (e) {
    console.warn("Wallet sync note:", e);
  }
}

function renderDriverSheet() {
  const panel = $("#panel");
  $("#cpin").hidden = true;
  const p = state.profile;

  if (p.disabled) {
    panel.innerHTML = `
      <div class="status err">تم إيقاف حسابك من قبل الإدارة. تواصل مع الدعم الفني للاستفسار.</div>
      <a class="btn" href="https://wa.me/${SUPPORT_WHATSAPP}" target="_blank" rel="noopener">تواصل عبر واتساب</a>
    `;
    return;
  }

  if (!p.approved) {
    panel.innerHTML = `
      <div class="status"><b>حسابك قيد المراجعة والتفعيل</b><br>بانتظار موافقة إدارة «على يمين» لتتمكن من استقبال الطلبات.</div>
      <a class="btn go" href="https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent("مرحباً، سجلت ككابتن في على يمين وأرغب بتفعيل حسابي: " + p.name + " - " + p.phone)}" target="_blank" rel="noopener">تسريع التفعيل عبر واتساب</a>
    `;
    return;
  }

  const activeTrip = state.driverOrders.find(o => o.status === "accepted" || o.status === "ontrip");
  if (activeTrip) {
    const finalFareNew = calcOrderFinalFareNew(activeTrip);
    const estCommNew = calcCommissionNew(activeTrip);
    const extraKm = Number(activeTrip.extraKm) || 0;

    panel.innerHTML = `
      <h2>لديك رحلة نشطة الآن</h2>
      <div class="person">
        <div class="avatar">${esc((activeTrip.customerName || "ز")[0])}</div>
        <div><b>${esc(activeTrip.customerName)}</b><small>${esc(activeTrip.customerPhone)}</small></div>
        <a class="call" href="tel:${esc(activeTrip.customerPhone)}" aria-label="اتصال بالراكب">📞</a>
      </div>
      <div class="trip">
        <div class="pt"><span class="d g"></span><div><small>نقطة الانطلاق</small><p>${esc(activeTrip.pickupName)}</p></div></div>
        <div class="vl"></div>
        <div class="pt"><span class="d r"></span><div><small>الوجهة</small><p>${esc(activeTrip.destName)}</p></div></div>
      </div>
      <div class="fare">
        <div><span>المسافة الأساسية + الإضافية</span><b>${activeTrip.km} كم (+${extraKm} كم)</b></div>
        <div><span>عمولة المنصة (${activeTrip.commissionPct ?? state.config.commissionPct ?? 5}%) عند الإنهاء</span><span>${fmtMoney(estCommNew)}</span></div>
        <div class="total"><span>التحصيل نقداً</span><span>${fmtMoney(finalFareNew)}</span></div>
      </div>
      ${activeTrip.status === "accepted" ? `
        <button type="button" class="btn" id="startTripBtn">الراكب صعد — بدء الرحلة</button>
      ` : `
        <button type="button" class="btn go" id="endTripBtn">إنهاء الرحلة وخصم العمولة تلقائياً</button>
      `}
    `;
    if ($("#startTripBtn")) {
      $("#startTripBtn").onclick = async () => {
        await updateDoc(doc(db, "orders", activeTrip.id), { status: "ontrip" });
        toast("بدأت الرحلة — قيادة آمنة!");
      };
    }
    if ($("#endTripBtn")) {
      $("#endTripBtn").onclick = async () => {
        const btn = $("#endTripBtn");
        btn.disabled = true;
        try {
          await completeDriverTripWithCommission(activeTrip);
          toast(`تم إنهاء الرحلة وخصم العمولة (${fmtMoney(estCommNew)}) تلقائياً`);
        } catch {
          toast("تعذّر إنهاء الرحلة، حاول مرة أخرى", true);
          btn.disabled = false;
        }
      };
    }
    return;
  }

  const wallet = calcDriverWallet();
  const matchingOrders = state.searchingOrders.filter(o => o.vehicleType === p.vehicle);

  panel.innerHTML = `
    <div class="wallet ${wallet <= 0 ? "low" : ""}">
      <small>رصيد محفظتك المتاح للعمولات</small>
      <b>${fmtMoney(wallet)}</b>
      <span>نسبة عمولة المنصة التلقائية: ${state.config.commissionPct ?? 5}%</span>
    </div>

    ${wallet <= 0 ? `
      <div class="status err">رصيدك نفد! اشحن محفظتك لتتمكن من قبول الطلبات الجديدة.</div>
    ` : `
      <h3>الطلبات المتاحة (${matchingOrders.length})</h3>
      ${matchingOrders.length ? matchingOrders.map(o => {
        const net = calcOrderFinalFareNew(o);
        return `
          <div class="topup">
            <div><b>${esc(o.pickupName)} ← ${esc(o.destName)}</b><small>${o.km} كم · الأجرة: ${fmtMoney(net)}</small></div>
            <button type="button" class="btn go sm" data-accept="${o.id}">قبول الطلب</button>
          </div>
        `;
      }).join("") : `<p class="hint">لا توجد طلبات متاحة حالياً لنوع مركبتك. ابقَ متصلاً...</p>`}
    `}

    <details class="topup">
      <summary style="cursor:pointer;font-weight:700">طلب شحن رصيد المحفظة</summary>
      <p class="hint">حوّل المبلغ إلى الرقم المعتمد: <b>${esc(state.config.topupPhone || SUPPORT_DISPLAY)}</b> ثم أدخل رقم العملية:</p>
      <input id="topupAmt" type="number" min="1" placeholder="المبلغ بالليرة الجديدة">
      <input id="topupRef" type="text" placeholder="رقم الحوالة / المرجع">
      <button type="button" class="btn sm" id="sendTopupBtn">إرسال طلب الشحن</button>
    </details>
  `;

  $$("[data-accept]", panel).forEach(btn => {
    btn.onclick = async () => {
      const oid = btn.dataset.accept;
      btn.disabled = true;
      try {
        await updateDoc(doc(db, "orders", oid), {
          status: "accepted",
          driverId: state.user.uid,
          driverFirstName: p.name.split(" ")[0],
          commissionPct: Number(state.config.commissionPct ?? 5),
          driverVehicle: p.vehicle,
          driverCar: p.carModel || null,
          driverPlate: p.plate || null
        });
        toast("تم قبول الطلب! توجه لنقطة الانطلاق");
      } catch {
        toast("سبقك كابتن آخر أو تعذّر قبول الطلب", true);
      } finally {
        btn.disabled = false;
      }
    };
  });

  $("#sendTopupBtn").onclick = async () => {
    const amt = Number($("#topupAmt").value);
    const ref = ($("#topupRef").value || "").trim();
    if (!amt || amt <= 0 || ref.length < 4) {
      toast("أدخل مبلغاً صحيحاً ورقم عملية (4 أحرف على الأقل)", true);
      return;
    }
    try {
      await addDoc(collection(db, "topups"), {
        driverId: state.user.uid,
        driverName: p.name,
        amountNew: amt,
        ref,
        status: "pending",
        createdAt: serverTimestamp()
      });
      toast("تم إرسال طلب الشحن للإدارة بنجاح");
      $("#topupAmt").value = "";
      $("#topupRef").value = "";
    } catch {
      toast("تعذّر إرسال طلب الشحن", true);
    }
  };
}

/* ---------- لوحة الإدارة ---------- */
function renderAdmin() {
  $("#auth").hidden = true;
  $("#topbar").hidden = true;
  $("#sheet").hidden = true;
  const root = $("#admin");
  root.hidden = false;

  const pendingDrivers = state.adminUsers.filter(u => u.role === "driver" && !u.approved);
  const pendingTopups = state.adminTopups.filter(t => t.status === "pending");

  root.innerHTML = `
    <header class="admhead">
      <div class="brand"><b>إدارة على يمين</b></div>
      <button class="out" id="admLogout">خروج</button>
    </header>
    <main class="adm">
      <div class="tabs2">
        <button data-tab="overview" aria-pressed="${state.adminTab === "overview"}">ملخص عام</button>
        <button data-tab="drivers" aria-pressed="${state.adminTab === "drivers"}">الكباتن ${pendingDrivers.length ? `<b>${pendingDrivers.length}</b>` : ""}</button>
        <button data-tab="topups" aria-pressed="${state.adminTab === "topups"}">طلبات الشحن ${pendingTopups.length ? `<b>${pendingTopups.length}</b>` : ""}</button>
        <button data-tab="settings" aria-pressed="${state.adminTab === "settings"}">الأسعار والعمولة</button>
      </div>

      ${state.adminTab === "overview" ? `
        <div class="cards">
          <div class="kpi"><small>إجمالي المستخدمين</small><b>${state.adminUsers.length}</b></div>
          <div class="kpi"><small>الكباتن</small><b>${state.adminUsers.filter(u => u.role === "driver").length}</b></div>
          <div class="kpi"><small>إجمالي الطلبات</small><b>${state.adminOrders.length}</b></div>
          <div class="kpi"><small>رحلات منتهية</small><b>${state.adminOrders.filter(o => o.status === "done").length}</b></div>
        </div>
      ` : ""}

      ${state.adminTab === "drivers" ? `
        <div class="panelc">
          <h2>إدارة الكباتن</h2>
          ${state.adminUsers.filter(u => u.role === "driver").map(d => `
            <div class="drvtop">
              <div class="avatar">${esc((d.name || "ك")[0])}</div>
              <div>
                <b>${esc(d.name)}</b>
                <small>${esc(d.email || "")} · ${esc(d.phone)} · ${d.vehicle === "motor" ? "دراجة" : `سيارة (${esc(d.carModel || "-")} - ${esc(d.plate || "-")})`}</small>
              </div>
              <span class="tag ${d.disabled ? "bad" : (d.approved ? "ok" : "warn")}">${d.disabled ? "موقوف" : (d.approved ? "مفعّل" : "بانتظار الموافقة")}</span>
              ${!d.approved ? `<button class="btn go sm" data-approve="${d.id}">تفعيل</button>` : ""}
              <button class="btn ghost sm" data-toggle-dis="${d.id}" data-cur="${d.disabled ? "1" : "0"}">${d.disabled ? "رفع الإيقاف" : "إيقاف"}</button>
            </div>
          `).join("") || `<p class="hint">لا يوجد كباتن مسجلون بعد.</p>`}
        </div>
      ` : ""}

      ${state.adminTab === "topups" ? `
        <div class="panelc">
          <h2>طلبات شحن الرصيد</h2>
          ${state.adminTopups.map(t => `
            <div class="topreq">
              <div>
                <b>${esc(t.driverName)} — ${Number(t.amountNew).toLocaleString("ar-SY")} ل.س (جديدة)</b>
                <small>المرجع: ${esc(t.ref)} · الحالة: ${t.status === "approved" ? "مقبول" : t.status === "rejected" ? "مرفوض" : "معلّق"}</small>
              </div>
              ${t.status === "pending" ? `
                <div class="row">
                  <button class="btn go sm" data-top-ok="${t.id}" data-drv="${t.driverId}" data-amt="${t.amountNew}">اعتماد وشحن</button>
                  <button class="btn danger sm" data-top-no="${t.id}">رفض</button>
                </div>
              ` : ""}
            </div>
          `).join("") || `<p class="hint">لا توجد طلبات شحن حالياً.</p>`}
        </div>
      ` : ""}

      ${state.adminTab === "settings" ? `
        <form class="panelc" id="cfgForm">
          <h2>إعدادات التسعير والعمولة</h2>
          <p class="hint">ملاحظة: الأرقام بالليرة الجديدة (1 ل.س جديدة = ${state.config.oldLiraMultiplier || 100} ل.س قديمة). السيارة: 80 جديدة/كم (8,000 قديمة) · الموتورات: 30 جديدة/كم (3,000 قديمة).</p>
          <label>نسبة عمولة المنصة (%)<input id="cComm" type="number" min="0" max="50" step="0.5" value="${state.config.commissionPct}"></label>
          <div class="grid2">
            <label>فتح عداد السيارة (جديدة)<input id="cCarBase" type="number" min="0" value="${state.config.carBaseNew}"></label>
            <label>سعر كم السيارة (جديدة — الافتراضي 80)<input id="cCarKm" type="number" min="1" value="${state.config.carPerKmNew}"></label>
          </div>
          <div class="grid2">
            <label>فتح عداد الدراجة (جديدة)<input id="cMotBase" type="number" min="0" value="${state.config.motorBaseNew}"></label>
            <label>سعر كم الدراجة (جديدة — الافتراضي 30)<input id="cMotKm" type="number" min="1" value="${state.config.motorPerKmNew}"></label>
          </div>
          <label>رقم تحويل شحن الرصيد<input id="cPhone" type="text" value="${esc(state.config.topupPhone)}"></label>
          <label>نص العرض الترويجي<input id="cOffer" type="text" value="${esc(state.config.offerBanner)}"></label>
          <button type="submit" class="btn">حفظ الإعدادات</button>
        </form>
      ` : ""}
    </main>
  `;

  $("#admLogout").onclick = () => signOut(auth);
  $$("[data-tab]", root).forEach(b => { b.onclick = () => { state.adminTab = b.dataset.tab; renderAdmin(); }; });

  $$("[data-approve]", root).forEach(b => {
    b.onclick = async () => {
      await updateDoc(doc(db, "users", b.dataset.approve), { approved: true, disabled: false });
      toast("تم تفعيل حساب الكابتن");
    };
  });

  $$("[data-toggle-dis]", root).forEach(b => {
    b.onclick = async () => {
      const next = b.dataset.cur !== "1";
      await updateDoc(doc(db, "users", b.dataset.toggleDis), { disabled: next });
      toast(next ? "تم إيقاف الحساب" : "تم إعادة تفعيل الحساب");
    };
  });

  $$("[data-top-ok]", root).forEach(b => {
    b.onclick = async () => {
      await updateDoc(doc(db, "topups", b.dataset.topOk), { status: "approved" });
      await addDoc(collection(db, "payments"), {
        driverId: b.dataset.drv,
        amountNew: Number(b.dataset.amt),
        createdAt: serverTimestamp()
      });
      toast("تم اعتماد الشحن وإضافة الرصيد للمحفظة");
    };
  });

  $$("[data-top-no]", root).forEach(b => {
    b.onclick = async () => {
      await updateDoc(doc(db, "topups", b.dataset.topNo), { status: "rejected" });
      toast("تم رفض طلب الشحن");
    };
  });

  if ($("#cfgForm")) {
    $("#cfgForm").onsubmit = async e => {
      e.preventDefault();
      await setDoc(doc(db, "config", "app"), {
        commissionPct: Number($("#cComm").value) ?? 5,
        carBaseNew: Number($("#cCarBase").value) ?? 80,
        carPerKmNew: Number($("#cCarKm").value) ?? 80,
        motorBaseNew: Number($("#cMotBase").value) ?? 30,
        motorPerKmNew: Number($("#cMotKm").value) ?? 30,
        topupPhone: $("#cPhone").value.trim(),
        offerBanner: $("#cOffer").value.trim()
      }, { merge: true });
      toast("تم حفظ الإعدادات بنجاح");
    };
  }
}

function refreshActiveView() {
  if (state.isAdmin) renderAdmin();
  else if (state.profile?.role === "driver") renderDriverSheet();
  else if (state.profile?.role === "customer") renderCustomerSheet();
}

/* ---------- التشغيل والمزامنة اللحظية ---------- */
function setupSheetToggle() {
  const sheet = $("#sheet");
  const btn = $("#sheetToggle");
  if (!sheet || !btn) return;
  btn.onclick = () => {
    const col = sheet.classList.toggle("collapsed");
    btn.setAttribute("aria-expanded", String(!col));
    btn.textContent = col ? "إظهار التفاصيل" : "إخفاء التفاصيل";
  };
}

function subscribeConfig() {
  return onSnapshot(doc(db, "config", "app"), snap => {
    if (snap.exists()) state.config = { ...DEFAULT_CONFIG, ...snap.data() };
    refreshActiveView();
  });
}

onAuthStateChanged(auth, async user => {
  clearSubs();
  state.user = user;
  state.profile = null;
  state.isAdmin = false;

  if (!user) {
    renderAuth();
    hideSplash();
    return;
  }

  state.unsubs.push(subscribeConfig());

  if (user.email && ADMIN_EMAILS.includes(user.email.toLowerCase())) {
    state.isAdmin = true;
    state.unsubs.push(
      onSnapshot(collection(db, "users"), s => { state.adminUsers = s.docs.map(d => ({ id: d.id, ...d.data() })); renderAdmin(); }),
      onSnapshot(collection(db, "orders"), s => { state.adminOrders = s.docs.map(d => ({ id: d.id, ...d.data() })); renderAdmin(); }),
      onSnapshot(collection(db, "topups"), s => { state.adminTopups = s.docs.map(d => ({ id: d.id, ...d.data() })); renderAdmin(); })
    );
    renderAdmin();
    hideSplash();
    return;
  }

  const uSnap = await getDoc(doc(db, "users", user.uid));
  if (!uSnap.exists()) {
    toast("لم يتم العثور على ملف المستخدم، يرجى إنشاء حساب", true);
    await signOut(auth);
    hideSplash();
    return;
  }

  state.profile = uSnap.data();
  $("#auth").hidden = true;
  $("#admin").hidden = true;
  $("#topbar").hidden = false;
  $("#sheet").hidden = false;

  initMap();
  setupDrawer();
  setupSheetToggle();

  if (state.profile.role === "customer") {
    const qOrders = query(
      collection(db, "orders"),
      where("customerId", "==", user.uid),
      where("status", "in", ["searching", "accepted", "ontrip", "done"])
    );
    state.unsubs.push(onSnapshot(qOrders, snap => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      state.activeOrder = list.find(o => o.status !== "done") || list.find(o => !o.rating) || null;
      renderCustomerSheet();
    }));
    renderCustomerSheet();
  } else if (state.profile.role === "driver") {
    state.unsubs.push(
      onSnapshot(query(collection(db, "orders"), where("status", "==", "searching")), snap => {
        state.searchingOrders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        renderDriverSheet();
      }),
      onSnapshot(query(collection(db, "orders"), where("driverId", "==", user.uid)), snap => {
        state.driverOrders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        renderDriverSheet();
      }),
      onSnapshot(query(collection(db, "payments"), where("driverId", "==", user.uid)), snap => {
        state.driverPayments = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        renderDriverSheet();
      })
    );
    renderDriverSheet();
  }

  hideSplash();
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
