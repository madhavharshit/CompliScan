(() => {
"use strict";
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const SESSION_KEY = "compliscan.session";
const DEST = { officer: "/inspect", supervisor: "/supervise" };

let role = "officer";

function setRole(next) {
  role = next;
  $$(".role-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.role === role);
    b.setAttribute("aria-pressed", String(b.dataset.role === role));
  });
  $("#role-tabs").classList.toggle("sup", role === "supervisor");
  const isSup = role === "supervisor";
  const cloud = document.body.hasAttribute("data-cloud");
  const password = isSup || cloud;
  $("#li-id-label").textContent = isSup ? "Supervisor ID" : "Officer ID";
  $("#li-secret-label").textContent = password ? "Password" : "Full name";
  const secret = $("#li-secret");
  secret.type = password ? "password" : "text";
  secret.placeholder = password ? "Enter your password" : "Enter your full name";
  secret.autocomplete = password ? "current-password" : "name";
  secret.value = "";
  $("#reveal").hidden = !password;
  $("#reveal").setAttribute("aria-label", "Show password");
  $("#signin-btn").textContent = isSup ? "Sign in as Supervisor" : "Sign in as Officer";
  $("#login-hint").textContent = isSup
    ? "Use your assigned supervisor ID. Contact your administrator if you need a new password."
    : cloud
    ? "Use the ID assigned by your supervisor. Ask them to check your account or reset your password."
    : "Use the officer ID and full name your supervisor registered.";
  hideError();
}

function showError(msg) {
  const el = $("#form-error");
  el.textContent = msg;
  el.classList.remove("hidden");
}
function hideError() { $("#form-error").classList.add("hidden"); }

async function tryResume() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { /* ignore */ }
  if (!saved || !saved.token) return;
  try {
    const res = await fetch("/api/auth/me", { headers: { Authorization: "Bearer " + saved.token } });
    if (res.status === 401 || res.status === 403) {
      clearSavedSession(saved.token);
      return;
    }
    if (!res.ok) return;
    const me = await res.json();
    // Don't auto-redirect — let the user choose. Show a continue banner.
    if (JSON.parse(localStorage.getItem(SESSION_KEY) || "null")?.token !== saved.token) return;
    const hint = $("#resume");
    hint.hidden = false;
    const dest = DEST[me.role] || "/login";
    const label = me.role === "supervisor" ? "Supervisor" : "Officer";
    hint.innerHTML = '<b id="resume-name"></b> · ' + label + '<br><a id="resume-continue">Continue session</a> · <button type="button" id="resume-signout">Sign out</button>';
    $("#resume-continue").href = dest;
    $("#resume-name").textContent = me.name;
    $("#resume-signout").addEventListener("click", async () => {
      try {
        const reply = await fetch("/api/auth/logout", { method: "POST", headers: { Authorization: "Bearer " + saved.token } });
        if (!reply.ok && reply.status !== 401) throw new Error();
        clearSavedSession(saved.token);
        location.reload();
      } catch { showError("Sign out failed. Please retry."); }
    });
  } catch { /* A temporary connection failure does not expire a session. */ }
}

function clearSavedSession(token) {
  if (JSON.parse(localStorage.getItem(SESSION_KEY) || "null")?.token === token) {
    localStorage.removeItem(SESSION_KEY);
  }
}

function boot() {
  setRole(new URLSearchParams(location.search).get("role") === "supervisor" ? "supervisor" : "officer");
  $$(".role-btn").forEach(b => b.addEventListener("click", () => {
    if (role !== b.dataset.role) setRole(b.dataset.role);
  }));
  $("#reveal").addEventListener("click", () => {
    const field = $("#li-secret");
    const visible = field.type === "password";
    field.type = visible ? "text" : "password";
    $("#reveal").setAttribute("aria-label", visible ? "Hide password" : "Show password");
  });
  $("#landing-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideError();
    const btn = $("#signin-btn");
    if (btn.disabled) return;
    const label = btn.textContent;
    const controls = $$(".role-btn, #signin-btn, #reveal");
    controls.forEach(control => { control.disabled = true; });
    btn.textContent = "Signing in…";
    if (!$("#reveal").hidden) {
      $("#li-secret").type = "password";
      $("#reveal").setAttribute("aria-label", "Show password");
    }
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          id: $("#li-id").value.trim(),
          secret: $("#li-secret").value,
        }),
      });
      if (!res.ok) {
        if ([401, 403].includes(res.status)) showError($("#reveal").hidden ? "Check your officer ID and full name." : "Check your role, ID and password, then try again.");
        else if (res.status === 429) showError("Too many attempts. Wait a moment before trying again.");
        else showError("Sign-in is unavailable. Please try again shortly.");
        return;
      }
      const data = await res.json();
      if (!data.token || data.role !== role) throw new Error("Unexpected response");
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        token: data.token, role: data.role, id: data.id, name: data.name, dept: data.dept || null,
      }));
      location.href = DEST[data.role] || "/login";
    } catch (err) {
      showError("Could not sign in. Check your connection and try again.");
    } finally {
      controls.forEach(control => { control.disabled = false; });
      btn.textContent = label;
    }
  });
  tryResume();
}

document.addEventListener("DOMContentLoaded", boot);
})();
