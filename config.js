// على يمين | ALA YAMIN — إعدادات التطبيق المحدّثة
export const FIREBASE_CONFIG = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

export const ADMIN_EMAILS = ["hade.com.1265@gmail.com"];

export const SUPPORT_WHATSAPP = "963992466124";
export const SUPPORT_DISPLAY = "0992466124";

// الأسعار بالليرة الجديدة (مع معامل التحويل إلى الليرة القديمة = 100)
// السيارة: 80 ل.س جديدة/كم = 8,000 ل.س قديمة/كم
// الدراجة النارية (الموتورات): 30 ل.س جديدة/كم = 3,000 ل.س قديمة/كم
export const DEFAULT_CONFIG = {
  commissionPct: 5,
  carBaseNew: 80,
  carPerKmNew: 80,
  motorBaseNew: 30,
  motorPerKmNew: 30,
  oldLiraMultiplier: 100,
  topupPhone: "0992466124",
  offerBanner: "مشوارك بأمان.. ووقتك أغلى | خصومات وعروض مستمرة داخل سوريا"
};

export const DEFAULT_CENTER = { lat: 33.5138, lng: 36.2765 }; // دمشق
