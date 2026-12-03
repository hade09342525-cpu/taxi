import {
  doc, collection, addDoc, updateDoc, deleteDoc, getDoc,
  serverTimestamp, increment, query, where, orderBy, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { SUPPORT, PAYMENT_RULES } from "./config.js";

export function generateCaptainCode(uid = "") {
  const suffix = String(uid || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-4)
    .toUpperCase()
    .padStart(4, "X");
  const rand = Math.floor(10 + Math.random() * 89);
  return `CAP-${rand}${suffix}`;
}

export async function ensureCaptainCode(db, userDoc) {
  if (!userDoc || userDoc.role !== "driver") return null;
  if (userDoc.captainCode) return userDoc.captainCode;

  const code = generateCaptainCode(userDoc.uid);
  await updateDoc(doc(db, "users", userDoc.uid), { captainCode: code });
  return code;
}

export function isWithinTopupShift(now = new Date()) {
  try {
    const hourStr = new Intl.DateTimeFormat("en-GB", {
      timeZone: PAYMENT_RULES.timeZone,
      hour: "2-digit",
      hour12: false
    }).format(now);
    const hour = Number(hourStr);
    return hour >= PAYMENT_RULES.shiftStartHour && hour < PAYMENT_RULES.shiftEndHour;
  } catch (_) {
    const h = now.getHours();
    return h >= PAYMENT_RULES.shiftStartHour && h < PAYMENT_RULES.shiftEndHour;
  }
}

export function enforceCashOnlyForPassenger() {
  return {
    method: "cash",
    label: "نقداً فقط (Cash)",
    allowedMethods: ["cash"]
  };
}

export async function requestWhatsAppTopup(db, driverUser, { amountNew, ref = "" }) {
  if (!isWithinTopupShift()) {
    throw new Error("الشحن المباشر عبر واتساب متاح فقط من الساعة 8:00 صباحاً حتى 12:00 ليلاً.");
  }

  const cleanAmount = Number(amountNew);
  if (!driverUser?.uid) throw new Error("يجب تسجيل الدخول أولاً.");
  if (!Number.isFinite(cleanAmount) || cleanAmount < PAYMENT_RULES.minTopupNew) {
    throw new Error(`أقل قيمة للشحن هي ${PAYMENT_RULES.minTopupNew} ليرة جديدة (${PAYMENT_RULES.minTopupOld.toLocaleString("en-US")} ليرة قديمة).`);
  }

  const captainCode = driverUser.captainCode || await ensureCaptainCode(db, driverUser);
  const amountOld = cleanAmount * 100;

  const topupDoc = await addDoc(collection(db, "topups"), {
    driverId: driverUser.uid,
    driverCode: captainCode,
    driverName: driverUser.name || "كابتن",
    driverPhone: driverUser.phone || "",
    amountNew: cleanAmount,
    amountOld,
    ref: String(ref || "واتساب مباشر").trim(),
    method: "whatsapp_cash",
    status: "pending",
    createdAt: serverTimestamp()
  });

  const msgLines = [
    "مرحباً شركة على يمين، طلب شحن نقاط للكابتن:",
    `• رقم معرّف الكابتن: ${captainCode}`,
    `• الاسم: ${driverUser.name || "كابتن"}`,
    `• الهاتف: ${driverUser.phone || "-"}`,
    `• القيمة المطلوبة: ${cleanAmount} ليرة جديدة (${amountOld.toLocaleString("en-US")} ليرة قديمة)`,
    `• رقم الطلب: ${topupDoc.id}`
  ];
  const waUrl = `https://wa.me/${SUPPORT.whatsapp}?text=${encodeURIComponent(msgLines.join("\n"))}`;

  return { topupId: topupDoc.id, captainCode, waUrl };
}

export async function approveTopupRequest(db, topupId) {
  const tRef = doc(db, "topups", topupId);
  const snap = await getDoc(tRef);
  if (!snap.exists()) throw new Error("طلب الشحن غير موجود.");

  const data = snap.data();
  if (data.status !== "pending") throw new Error("تمت معالجة هذا الطلب مسبقاً.");

  const amount = Number(data.amountNew || 0);
  const driverId = data.driverId;

  await updateDoc(doc(db, "users", driverId), {
    balance: increment(amount)
  });

  await addDoc(collection(db, "payments"), {
    driverId,
    driverCode: data.driverCode || "",
    topupId,
    amountNew: amount,
    amountOld: amount * 100,
    method: data.method || "whatsapp_cash",
    createdAt: serverTimestamp()
  });

  await updateDoc(tRef, {
    status: "approved",
    approvedAt: serverTimestamp()
  });
}

export async function rejectTopupRequest(db, topupId) {
  await updateDoc(doc(db, "topups", topupId), {
    status: "rejected",
    handledAt: serverTimestamp()
  });
}

export async function adminDeleteUserDoc(db, targetUid) {
  if (!targetUid) throw new Error("معرّف المستخدم مطلوب.");
  await deleteDoc(doc(db, "users", targetUid));
}

export function watchDriverWallet(db, driverUid, onUpdate) {
  let prevBalance = null;
  return onSnapshot(doc(db, "users", driverUid), (snap) => {
    if (!snap.exists()) return;
    const data = snap.data();
    const curBalance = Number(data.balance || 0);
    const added = prevBalance !== null && curBalance > prevBalance ? curBalance - prevBalance : 0;
    prevBalance = curBalance;
    onUpdate({
      captainCode: data.captainCode || "",
      balanceNew: curBalance,
      balanceOld: curBalance * 100,
      justAddedNew: added
    });
  });
}

export function startTripGpsTracker(db, orderId, onStateChange) {
  if (!("geolocation" in navigator)) {
    onStateChange?.({ ok: false, reason: "المتصفح لا يدعم GPS." });
    return () => {};
  }

  let lastPoint = null;
  let totalKm = 0;

  const haversineKm = (a, b) => {
    const R = 6371;
    const toRad = d => (d * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const s1 = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(s1), Math.sqrt(1 - s1));
  };

  const watchId = navigator.geolocation.watchPosition(
    async (pos) => {
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      if (accuracy && accuracy > 80) {
        onStateChange?.({ ok: false, reason: "دقة GPS ضعيفة، يرجى التحرك لمكان مفتوح.", accuracy });
        return;
      }

      const cur = { lat, lng };
      if (lastPoint) {
        const segKm = haversineKm(lastPoint, cur);
        if (segKm >= 0.015 && segKm <= 2) {
          totalKm += segKm;
        }
      }
      lastPoint = cur;

      onStateChange?.({ ok: true, lat, lng, accuracy, tripKm: Number(totalKm.toFixed(2)) });

      try {
        await updateDoc(doc(db, "orders", orderId), {
          driverLoc: cur,
          tripKm: Number(totalKm.toFixed(2))
        });
      } catch (_) {}
    },
    (err) => {
      onStateChange?.({ ok: false, reason: "يرجى تفعيل GPS والسماح بإذن الموقع لاستمرار العداد.", code: err.code });
    },
    { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
  );

  return () => navigator.geolocation.clearWatch(watchId);
}
