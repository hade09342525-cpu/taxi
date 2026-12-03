/**
 * تحكم متفاعل للوحة السفلية على الموبايل:
 * - تبديل بين النصف (50dvh)، التوسيع (72dvh)، والطي (58px)
 * - سحب باللمس للأعلى والأسفل مع تحديث متغير --sheet-h للخريطة حتى لا تحجبها اللوحة
 */
export function attachInteractiveSheet(sheetEl, toggleBtnEl, mapWrapEl = null) {
  if (!sheetEl) return () => {};

  const setMapInset = () => {
    if (!mapWrapEl) return;
    if (window.innerWidth >= 820) {
      mapWrapEl.style.removeProperty("--sheet-h");
      return;
    }
    if (sheetEl.classList.contains("collapsed")) {
      mapWrapEl.style.setProperty("--sheet-h", "58px");
    } else if (sheetEl.classList.contains("expanded")) {
      mapWrapEl.style.setProperty("--sheet-h", "72dvh");
    } else {
      mapWrapEl.style.setProperty("--sheet-h", "50dvh");
    }
  };

  setMapInset();

  const onToggleClick = () => {
    if (sheetEl.classList.contains("collapsed")) {
      sheetEl.classList.remove("collapsed");
      sheetEl.classList.remove("expanded");
    } else if (!sheetEl.classList.contains("expanded")) {
      sheetEl.classList.add("expanded");
    } else {
      sheetEl.classList.remove("expanded");
      sheetEl.classList.add("collapsed");
    }
    setMapInset();
  };

  toggleBtnEl?.addEventListener("click", onToggleClick);

  let startY = 0;
  let dragging = false;

  const onTouchStart = (e) => {
    if (!e.touches || !e.touches.length) return;
    startY = e.touches[0].clientY;
    dragging = true;
  };

  const onTouchMove = (e) => {
    if (!dragging || !e.touches || !e.touches.length) return;
    const dy = e.touches[0].clientY - startY;
    if (Math.abs(dy) < 12) return;
    sheetEl.style.transform = `translateY(${Math.max(-60, Math.min(80, dy * 0.35))}px)`;
  };

  const onTouchEnd = (e) => {
    if (!dragging) return;
    dragging = false;
    sheetEl.style.transform = "";
    const endY = e.changedTouches?.[0]?.clientY ?? startY;
    const deltaY = endY - startY;

    if (deltaY < -36) {
      // سحب للأعلى: فتح من مطوي إلى 50% أو من 50% إلى 72%
      if (sheetEl.classList.contains("collapsed")) {
        sheetEl.classList.remove("collapsed");
      } else {
        sheetEl.classList.add("expanded");
      }
    } else if (deltaY > 36) {
      // سحب للأسفل: نزول من 72% إلى 50% أو من 50% إلى مطوي
      if (sheetEl.classList.contains("expanded")) {
        sheetEl.classList.remove("expanded");
      } else {
        sheetEl.classList.add("collapsed");
      }
    }
    setMapInset();
  };

  toggleBtnEl?.addEventListener("touchstart", onTouchStart, { passive: true });
  toggleBtnEl?.addEventListener("touchmove", onTouchMove, { passive: true });
  toggleBtnEl?.addEventListener("touchend", onTouchEnd, { passive: true });
  window.addEventListener("resize", setMapInset);

  return () => {
    toggleBtnEl?.removeEventListener("click", onToggleClick);
    toggleBtnEl?.removeEventListener("touchstart", onTouchStart);
    toggleBtnEl?.removeEventListener("touchmove", onTouchMove);
    toggleBtnEl?.removeEventListener("touchend", onTouchEnd);
    window.removeEventListener("resize", setMapInset);
  };
}
