// Keep each open dashboard bound to the account that loaded it.
window.InspectionSession = (() => {
  "use strict";
  const key = "compliscan.session";
  const destinations = { admin: "/supervise", officer: "/inspect", supervisor: "/supervise" };
  const readToken = () => {
    try { return JSON.parse(localStorage.getItem(key))?.token || ""; }
    catch { return ""; }
  };
  const token = readToken();
  let role;
  let leaving = false;

  function signIn() {
    if (leaving) return;
    leaving = true;
    if (readToken() === token && token) localStorage.removeItem(key);
    location.replace("/login");
  }

  function headers() {
    if (readToken() !== token || leaving) throw new Error("Session changed");
    return token ? { Authorization: "Bearer " + token } : {};
  }

  function checkAccount() {
    if (!leaving && token !== readToken()) {
      leaving = true;
      location.replace("/login");
    }
  }
  window.addEventListener("storage", checkAccount);
  window.addEventListener("pageshow", checkAccount);

  async function open(expectedRole) {
    role = expectedRole;
    if (!token) return signIn();

    const status = document.querySelector(".session-status");
    let hi = false;
    try { hi = localStorage.getItem("compliscan.login-language") === "hi"; } catch { /* English */ }
    const choose = (en, hindi) => hi ? hindi : en;
    const screen = document.querySelector(".session-screen");
    screen.lang = hi ? "hi" : "en";
    const controller = new AbortController();
    const slow = setTimeout(() => {
      status.textContent = choose("Connecting to the service. This may take a minute.", "सेवा से जुड़ रहे हैं। इसमें एक मिनट लग सकता है।");
    }, 4000);
    const timeout = setTimeout(() => controller.abort(), 80000);
    try {
      const response = await fetch("/api/auth/me", {
        headers: headers(), cache: "no-store", signal: controller.signal,
      });
      if (response.status === 401) return signIn();
      if (!response.ok) throw new Error("Session unavailable");
      const user = await response.json();
      if (!Object.hasOwn(destinations, user?.role) || !user.id || !user.name) throw new Error("Invalid profile");
      if (readToken() !== token) return checkAccount();
      if (user.role !== "admin" && user.role !== role) {
        location.replace(destinations[user.role]);
        return;
      }
      status.textContent = role === "officer"
        ? choose("Preparing your inspection desk…", "निरीक्षण डेस्क तैयार हो रहा है…")
        : choose("Preparing your dashboard…", "डैशबोर्ड तैयार हो रहा है…");
      return user;
    } catch {
      screen.classList.add("interrupted");
      status.textContent = choose("We couldn’t check your session. Check your connection and try again.",
        "सत्र की जाँच नहीं हो सकी। कनेक्शन जाँचकर फिर कोशिश करें।");
      const retry = screen.querySelector("button");
      const login = screen.querySelector("a");
      retry.textContent = choose("Try again", "फिर कोशिश करें");
      retry.onclick = () => location.reload();
      login.textContent = choose("Back to sign in", "साइन इन पर वापस जाएँ");
      login.href = "/login?role=" + role;
      retry.hidden = login.hidden = false;
      retry.focus();
    } finally {
      clearTimeout(timeout);
      clearTimeout(slow);
    }
  }

  return { open, headers, signIn };
})();
