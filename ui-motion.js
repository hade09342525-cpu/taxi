/* ==========================================================================
   على يمين | ALA YAMIN — إضافات حركة وتفاعل للواجهة عبر JS (ui-motion.js)
   يعمل كطبقة بصرية مستقلة ولا يغيّر أي إعدادات أو بيانات أو منطق برمجي
   ========================================================================== */

(function () {
  const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced) return;

  function markMotionReady() {
    document.documentElement.classList.add("ay-motion-ready");
  }

  function spawnRipple(e) {
    const target = e.target.closest(".btn, button, .vcard, .rcard");
    if (!target || target.disabled) return;

    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const ripple = document.createElement("span");
    ripple.className = "ay-ripple";
    const size = Math.max(rect.width, rect.height) * 0.45;
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;

    const clientX = e.clientX ?? (e.touches && e.touches[0]?.clientX) ?? (rect.left + rect.width / 2);
    const clientY = e.clientY ?? (e.touches && e.touches[0]?.clientY) ?? (rect.top + rect.height / 2);
    ripple.style.left = `${clientX - rect.left}px`;
    ripple.style.top = `${clientY - rect.top}px`;

    target.appendChild(ripple);
    setTimeout(() => ripple.remove(), 560);
  }

  function animateNewNodes(rootNode) {
    if (!rootNode || rootNode.nodeType !== 1) return;
    const targets = rootNode.matches?.(".panel > *, .kpi, .panelc, .topup, .topreq")
      ? [rootNode]
      : [...(rootNode.querySelectorAll?.(".panel > *, .kpi, .panelc") || [])];

    targets.forEach((el, idx) => {
      el.style.animation = "none";
      el.offsetHeight; // reflow
      el.style.animation = `ayFadeUp 300ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(idx * 30, 180)}ms both`;
    });
  }

  function observeDynamicPanels() {
    const watchedIds = ["panel", "auth", "admin", "drawer"];
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "childList" && m.addedNodes.length) {
          animateNewNodes(m.target);
        }
      }
    });

    watchedIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        observer.observe(el, { childList: true, subtree: false });
      }
    });
  }

  function init() {
    markMotionReady();
    document.addEventListener("pointerdown", spawnRipple, { passive: true });
    observeDynamicPanels();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
