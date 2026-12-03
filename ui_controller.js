import {
  collection, query, where, orderBy, onSnapshot, getDocs
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { PAYMENT_RULES } from "./config.js";
import {
  ensureCaptainCode,
  isWithinTopupShift,
  enforceCashOnlyForPassenger,
  requestWhatsAppTopup,
  approveTopupRequest,
  rejectTopupRequest,
  adminDeleteUserDoc,
  watchDriverWallet,
  startTripGpsTracker
} from "./app_core_logic.js";
import { attachInteractiveSheet } from "./sheet_motion.js";

export function initSheetMotion(sheetEl, toggleBtnEl, mapWrapEl) {
  return attachInteractiveSheet(sheetEl, toggleBtnEl, mapWrapEl);
}

export async function mountDriverWalletUI(db, containerEl, driverUser, onNotify) {
  if (!containerEl || !driverUser?.uid) return () => {};

  const captainCode = await ensureCaptainCode(db, driverUser);
  const inShift = isWithinTopupShift();

  containerEl.innerHTML = `
    <div class="status" style="display:grid;gap:10px;">
      <div class="row" style="align-items:center;">
        <div>
          <small>رقم معرّف الكابتن</small>
          <div><code id="ayCapCode">${captainCode || "..."}</code></div>
        </div>
        <span class="status ${inShift ? "ok" : "err"}" style="padding:4px 10px;font-size:12px;" id="ayShiftBadge">
          ${inShift ? "دوام الشحن متاح (8 ص – 12 لـ)" : "خارج دوام الشحن (8 ص – 12 لـ)"}
        </span>
      </div>

      <div>
        <small>الرصيد الحالي</small>
        <div id="ayBalanceText" style="font-size:17px;font-weight:800;">0 ل.س جديدة (0 ل.س قديمة)</div>
      </div>

      <label>
        <span>قيمة الشحن بالليرة الجديدة (الحد الأدنى ${PAYMENT_RULES.minTopupNew} = ${PAYMENT_RULES.minTopupOld.toLocaleString("en-US")} قديمة)</span>
        <input id="ayTopupAmount" type="number" min="${PAYMENT_RULES.minTopupNew}" step="10" value="${PAYMENT_RULES.minTopupNew}" />
      </label>

      <button id="aySendTopupBtn" class="btn" ${inShift ? "" : "disabled"}>
        طلب شحن عبر واتساب
      </button>
    </div>
  `;

  const unsubWallet = watchDriverWallet(db, driverUser.uid, (w) => {
    const balEl = containerEl.querySelector("#ayBalanceText");
    const codeEl = containerEl.querySelector("#ayCapCode");
    if (codeEl && w.captainCode) codeEl.textContent = w.captainCode;
    if (balEl) {
      balEl.textContent = `${w.balanceNew.toLocaleString("en-US")} ل.س جديدة (${w.balanceOld.toLocaleString("en-US")} ل.س قديمة)`;
    }
    if (w.justAddedNew > 0) {
      onNotify?.(`تمت إضافة ${w.justAddedNew.toLocaleString("en-US")} ل.س جديدة إلى رصيدك بنجاح!`, "ok");
    }
  });

  const btn = containerEl.querySelector("#aySendTopupBtn");
  const input = containerEl.querySelector("#ayTopupAmount");

  const onClick = async () => {
    if (!isWithinTopupShift()) {
      btn.disabled = true;
      onNotify?.("الشحن متاح فقط من الساعة 8:00 صباحاً حتى 12:00 ليلاً.", "bad");
      return;
    }
    btn.disabled = true;
    try {
      const amountNew = Number(input?.value || 0);
      const res = await requestWhatsAppTopup(db, { ...driverUser, captainCode }, { amountNew });
      onNotify?.(`تم تسجيل الطلب (${res.topupId}). سيتم فتح واتساب لإتمام التأكيد.`, "ok");
      window.open(res.waUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      onNotify?.(err.message || "تعذر إرسال طلب الشحن.", "bad");
    } finally {
      btn.disabled = !isWithinTopupShift();
    }
  };

  btn?.addEventListener("click", onClick);

  const shiftTimer = setInterval(() => {
    const nowInShift = isWithinTopupShift();
    const badge = containerEl.querySelector("#ayShiftBadge");
    if (badge) {
      badge.className = `status ${nowInShift ? "ok" : "err"}`;
      badge.textContent = nowInShift ? "دوام الشحن متاح (8 ص – 12 لـ)" : "خارج دوام الشحن (8 ص – 12 لـ)";
    }
    if (btn) btn.disabled = !nowInShift;
  }, 60000);

  return () => {
    unsubWallet();
    clearInterval(shiftTimer);
    btn?.removeEventListener("click", onClick);
  };
}

export function renderPassengerCashBadge(targetEl) {
  if (!targetEl) return;
  const info = enforceCashOnlyForPassenger();
  targetEl.innerHTML = `<div class="status ok">طريقة الدفع: <strong>${info.label}</strong></div>`;
}

export function mountAdminPanelUI(db, topupsContainerEl, usersContainerEl, onNotify) {
  const unsubs = [];

  if (topupsContainerEl) {
    const qTopups = query(
      collection(db, "topups"),
      where("status", "==", "pending"),
      orderBy("createdAt", "desc")
    );

    const unsubTopups = onSnapshot(qTopups, (snap) => {
      if (snap.empty) {
        topupsContainerEl.innerHTML = `<div class="status"><small>لا توجد طلبات شحن معلقة حالياً.</small></div>`;
        return;
      }

      topupsContainerEl.innerHTML = snap.docs.map((d) => {
        const item = d.data();
        const amtNew = Number(item.amountNew || 0);
        const amtOld = Number(item.amountOld || amtNew * 100);
        return `
          <div class="status" style="display:grid;gap:8px;" data-topup-id="${d.id}">
            <div class="row" style="align-items:center;">
              <strong>${item.driverName || "كابتن"}</strong>
              <code>${item.driverCode || "-"}</code>
            </div>
            <div>الهاتف: <span dir="ltr">${item.driverPhone || "-"}</span></div>
            <div>القيمة: <strong>${amtNew.toLocaleString("en-US")}</strong> جديدة (${amtOld.toLocaleString("en-US")} قديمة)</div>
            <div class="row">
              <button class="btn go sm" data-approve="${d.id}">موافقة وإضافة الرصيد</button>
              <button class="btn ghost sm" data-reject="${d.id}">رفض</button>
            </div>
          </div>
        `;
      }).join("");
    });

    const handleTopupClick = async (e) => {
      const approveId = e.target.closest("[data-approve]")?.dataset.approve;
      const rejectId = e.target.closest("[data-reject]")?.dataset.reject;
      if (!approveId && !rejectId) return;

      const targetBtn = e.target.closest("button");
      targetBtn.disabled = true;
      try {
        if (approveId) {
          await approveTopupRequest(db, approveId);
          onNotify?.("تمت الموافقة وإضافة الرصيد للكابتن بنجاح.", "ok");
        } else if (rejectId) {
          await rejectTopupRequest(db, rejectId);
          onNotify?.("تم رفض طلب الشحن.", "ok");
        }
      } catch (err) {
        onNotify?.(err.message || "حدث خطأ أثناء معالجة الطلب.", "bad");
        targetBtn.disabled = false;
      }
    };

    topupsContainerEl.addEventListener("click", handleTopupClick);
    unsubs.push(() => {
      unsubTopups();
      topupsContainerEl.removeEventListener("click", handleTopupClick);
    });
  }

  if (usersContainerEl) {
    const loadUsers = async () => {
      const snap = await getDocs(collection(db, "users"));
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      usersContainerEl.innerHTML = rows.map((u) => `
        <div class="person" data-uid="${u.id}">
          <div class="avatar">${(u.name || "م")[0]}</div>
          <div>
            <strong>${u.name || "مستخدم"}</strong>
            <small>
              ${u.role === "driver" ? `كابتن (${u.captainCode || "بلا معرّف"})` : "راكب"} ·
              الرصيد: ${Number(u.balance || 0).toLocaleString("en-US")}
            </small>
          </div>
          <button class="btn danger sm" data-delete-user="${u.id}" data-user-name="${u.name || ""}">
            حذف الحساب
          </button>
        </div>
      `).join("");
    };

    loadUsers();

    const handleUserClick = async (e) => {
      const delBtn = e.target.closest("[data-delete-user]");
      if (!delBtn) return;
      const uid = delBtn.dataset.deleteUser;
      const name = delBtn.dataset.userName || uid;
      const ok = window.confirm(`هل أنت متأكد من حذف حساب "${name}" نهائياً من قاعدة البيانات؟`);
      if (!ok) return;

      delBtn.disabled = true;
      try {
        await adminDeleteUserDoc(db, uid);
        onNotify?.(`تم حذف حساب "${name}".`, "ok");
        await loadUsers();
      } catch (err) {
        onNotify?.(err.message || "تعذر حذف الحساب.", "bad");
        delBtn.disabled = false;
      }
    };

    usersContainerEl.addEventListener("click", handleUserClick);
    unsubs.push(() => usersContainerEl.removeEventListener("click", handleUserClick));
  }

  return () => unsubs.forEach((fn) => fn());
}

export function bindTripGpsStatus(db, orderId, statusEl, onGpsState) {
  return startTripGpsTracker(db, orderId, (state) => {
    if (statusEl) {
      statusEl.textContent = state.ok
        ? `GPS نشط · المسافة: ${state.tripKm} كم (دقة ±${Math.round(state.accuracy || 0)}م)`
        : state.reason;
    }
    onGpsState?.(state);
  });
}
