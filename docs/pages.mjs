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
  await import("./vineyard-trace.mjs");
  const { initDemo } = await import("./route-workspace.mjs");
  initDemo();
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
