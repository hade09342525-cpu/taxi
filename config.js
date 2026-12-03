/* ===================================================================
   إعدادات على يمين — عدّل هون فقط
   =================================================================== */

export const firebaseConfig = {
  apiKey: "AIzaSyALXMeCKV8SEqrVIBReR0FU5TaCYot-_MQ",
  authDomain: "taxi-d0149.firebaseapp.com",
  projectId: "taxi-d0149",
  appId: "1:804355615226:web:040ecd9bf1bcfdd64b5c43"
};

export const ADMIN_EMAILS = ["hade.com.1265@gmail.com"];
export const SUPPORT = { whatsapp: "963992466124", display: "0992466124" };

export const PAYMENT_RULES = {
  passengerPaymentMethod: "cash", // الدفع للراكب نقداً فقط
  minTopupNew: 250,               // أقل شحن 250 ليرة جديدة = 25,000 ليرة قديمة
  minTopupOld: 25000,
  shiftStartHour: 8,              // بداية الدوام 08:00 صباحاً
  shiftEndHour: 24,               // نهاية الدوام 12:00 ليلاً
  timeZone: "Asia/Damascus"
};
