// ============================================================
// Tejaswi Krishnaraj — portfolio v3 — shared script
// ============================================================

// ===================== NAV =====================
function initNav() {
  const openBtn = document.querySelector("[data-menu-open]");
  const closeBtn = document.querySelector("[data-menu-close]");
  const overlay = document.querySelector(".nav-overlay");
  if (!openBtn || !overlay) return;

  const set = (on) => {
    overlay.classList.toggle("open", on);
    openBtn.setAttribute("aria-expanded", String(on));
    document.querySelectorAll("main, .site-footer, .site-header").forEach((el) => (el.inert = on));
    (on ? closeBtn : openBtn).focus({ preventScroll: true });
  };
  openBtn.addEventListener("click", () => set(true));
  closeBtn.addEventListener("click", () => set(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && overlay.classList.contains("open")) set(false);
  });
}

// ===================== WINDOWS: pastel worlds behind the page titles =====================
function initWindows() {
  if (typeof Pastel === "undefined") return;
  const io = new IntersectionObserver((seen) => {
    seen.forEach((e) => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      Pastel.mount(e.target, e.target.dataset.world);
    });
  }, { rootMargin: "300px" });
  document.querySelectorAll(".port-art[data-world]").forEach((el) => io.observe(el));
}

// ===================== SKILLS PAGE: ACCORDION =====================
function initAccordions() {
  document.querySelectorAll("[data-accordion-trigger]").forEach((btn) => {
    const item = btn.closest("[data-accordion]");
    btn.setAttribute("aria-expanded", String(item.classList.contains("open")));
    btn.addEventListener("click", () => {
      btn.setAttribute("aria-expanded", String(item.classList.toggle("open")));
    });
  });
}

// ===================== BOOTSTRAP =====================
document.addEventListener("DOMContentLoaded", () => {
  initNav();
  initWindows();
  initAccordions();
});
