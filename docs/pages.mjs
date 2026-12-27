import { startAccount, setupAuth, setupProfile } from "./account.mjs";

const url = new URL(location.href);
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js?accounts").catch(() => {
    const note = document.createElement("p");
    note.textContent = "Автономный режим недоступен. Проверьте подключение.";
    document.querySelector("main").append(note);
  });
}

if (url.pathname === "/" || url.pathname === "/index.html") {
  function handleRegistrationLink() {
    if (location.hash === "#register") location.replace("/register");
  }
  handleRegistrationLink();
  window.addEventListener("hashchange", handleRegistrationLink);
  if (["invite", "phone", "route"].some((key) => url.searchParams.has(key)) ||
    ["#route-setup", "#field-camera", "#field-report"].includes(url.hash)) {
    location.replace("/field" + url.search + url.hash);
  }
  const demo = document.getElementById("demo-video");
  demo.muted = true;
  demo.loop = true;
  if ("IntersectionObserver" in window) {
    let visible = false;
    let manualPause = false;
    function updatePlayback() {
      if (!visible || document.hidden) demo.pause();
      else if (!manualPause) demo.play().catch(() => {});
    }
    demo.addEventListener("pause", () => {
      if (visible && !document.hidden) manualPause = true;
    });
    demo.addEventListener("play", () => { manualPause = false; });
    document.addEventListener("visibilitychange", updatePlayback);
    new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .35;
      updatePlayback();
    }, { threshold: .35 }).observe(demo);
  } else {
    demo.play().catch(() => {});
  }
  await import("./vineyard-trace.mjs");
}

const session = await startAccount();
const invitation = url.searchParams.get("invite");
const suffix = invitation ? "?invite=" + encodeURIComponent(invitation) : "";
if (document.getElementById("auth-form")) {
  const destination = invitation ? "/field" + suffix : "/profile";
  if (session) location.replace(destination);
  else {
    for (const link of document.querySelectorAll('a[href="/login"], a[href="/register"]')) {
      link.href += suffix;
    }
    setupAuth(url.pathname === "/register", destination);
  }
}
if (url.pathname === "/profile") {
  if (session) await setupProfile(session);
  else location.replace("/login");
}
