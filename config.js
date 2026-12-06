/* ===================================================================
   إعدادات على يمين — عدّل هون فقط
   =================================================================== */

/* إعدادات مشروع Firebase (من Project settings > Your apps) */
export const firebaseConfig = {
  apiKey: "AIzaSyALXMeCKV8SEqrVIBReR0FU5TaCYot-_MQ",
  authDomain: "taxi-d0149.firebaseapp.com",
  projectId: "taxi-d0149",
  appId: "1:804355615226:web:040ecd9bf1bcfdd64b5c43"
};

/* إيميل المدير (لازم يكون نفس الإيميل بملف firestore.rules) */
export const ADMIN_EMAILS = ["hade.com.1265@gmail.com"];

/* رقم الدعم على واتساب (بالصيغة الدولية بدون + ولا أصفار) */
export const SUPPORT = { whatsapp: "963992466124", display: "0992466124" };

/* قواعد الدفع والشحن */
export const PAYMENT_RULES = {
  passengerPaymentMethod: "cash",  // الراكب بيدفع نقداً للكابتن فقط
  minTopupNew: 250,                // أقل شحن: 250 ليرة جديدة = 25,000 قديمة
  shiftStartHour: 8,               // بداية دوام الشحن 08:00 صباحاً
  shiftEndHour: 24,                // نهاية الدوام 12:00 ليلاً
  timeZone: "Asia/Damascus"        // (UTC+3). إذا غيّرت الدوام لازم تعدّل كمان firestore.rules
};
