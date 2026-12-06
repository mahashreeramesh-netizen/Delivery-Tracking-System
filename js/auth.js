/* =========================================================================
   TrackPro – auth.js : Login / Register / Logout
   -------------------------------------------------------------------------
   Two kinds of account:
     Admin    -> sees and manages every package, courier and route
     Customer -> sees only the deliveries booked for their email
   Passwords are never stored as plain text: they are hashed with PBKDF2
   (Web Crypto API) together with a random salt.
   Where accounts are kept:
     local build  -> localStorage key "trackpro_users"
     hosted build -> cloud database collection "accounts"
   This is a front-end demo of authentication, not production security.
   ========================================================================= */
"use strict";

const Auth = (() => {
  const USERS_KEY = "trackpro_users";
  const SESSION_KEY = "trackpro_session";
  const hosted = () => !!window.TRACKPRO_HOSTED;
  let onLogin = () => {};

  const $id = id => document.getElementById(id);
  const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  // Database document id for an email (only safe characters)
  const accountId = email => email.toLowerCase().replace(/[^a-z0-9_.@+-]/g, "_");

  /* ---------- Password hashing ---------- */
  function randomSalt() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  async function hashPassword(password, salt) {
    if (!window.crypto || !crypto.subtle) return "plain:" + password; // very old browsers only
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: enc.encode(salt), iterations: 100000, hash: "SHA-256" }, key, 256);
    return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, "0")).join("");
  }

  /* ---------- Account storage (localStorage or cloud database) ---------- */
  async function cloudDb() {
    const db = window.claude ? await window.claude.use("db") : null;
    if (!db) throw new Error("The database is not available. Please sign in to Claude and reload.");
    return db;
  }
  async function findAccount(email) {
    if (hosted()) {
      const snap = await (await cloudDb()).doc(`accounts/${accountId(email)}`).get();
      return snap.exists ? snap.data() : null;
    }
    const users = JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
    return users.find(u => u.email === email) || null;
  }
  async function saveAccount(account) {
    if (hosted()) { await (await cloudDb()).doc(`accounts/${accountId(account.email)}`).set(account); return; }
    const users = JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
    users.push(account);
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  }

  /* ---------- Session ---------- */
  function currentSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || "null"); }
    catch (e) { return null; }
  }
  function startSession(user, remember) {
    const session = { name: user.name, email: user.email, role: user.role || "Customer", since: Date.now() };
    try { (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(session)); } catch (e) { /* storage blocked */ }
    showAuth(false);
    onLogin(session);
  }
  function signOut() {
    try { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
    $id("login-form").reset();
    $id("login-error").textContent = "";
    document.querySelector('.auth-tabs [data-tab="login"]').click(); // always come back to "Sign in"
    showAuth(true);
  }
  function showAuth(show) {
    document.body.classList.toggle("signed-in", !show);
    if (show) setTimeout(() => $id("login-email").focus(), 50);
  }

  /* ---------- Login ---------- */
  async function login(email, password) {
    const demo = DEMO_USERS.find(u => u.email === email);
    if (demo) return demo.password === password ? demo : null;
    const account = await findAccount(email);
    if (!account) return null;
    const hash = await hashPassword(password, account.salt);
    return hash === account.hash ? account : null;
  }

  /* ---------- Register ---------- */
  async function register(name, email, password) {
    if (DEMO_USERS.some(u => u.email === email) || await findAccount(email)) {
      throw new Error("An account with this email already exists.");
    }
    const salt = randomSalt();
    const account = { name, email, role: "Customer", salt, hash: await hashPassword(password, salt), created_at: new Date().toISOString() };
    await saveAccount(account);
    return account;
  }

  /* ---------- Wire up the forms ---------- */
  function bind() {
    document.querySelectorAll(".auth-tabs .tab").forEach(tab => tab.addEventListener("click", () => {
      document.querySelectorAll(".auth-tabs .tab").forEach(t => t.classList.toggle("active", t === tab));
      $id("login-form").classList.toggle("hidden", tab.dataset.tab !== "login");
      $id("register-form").classList.toggle("hidden", tab.dataset.tab !== "register");
    }));

    document.querySelectorAll(".pw-toggle").forEach(btn => btn.addEventListener("click", () => {
      const input = btn.previousElementSibling;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.innerHTML = `<i class="fa-solid ${show ? "fa-eye-slash" : "fa-eye"}"></i>`;
    }));

    document.querySelectorAll("[data-demo]").forEach(btn => btn.addEventListener("click", () => {
      const u = DEMO_USERS.find(x => x.role === btn.dataset.demo);
      $id("login-email").value = u.email;
      $id("login-password").value = u.password;
    }));

    $id("login-form").addEventListener("submit", async e => {
      e.preventDefault();
      const email = $id("login-email").value.trim().toLowerCase();
      const password = $id("login-password").value;
      const error = $id("login-error");
      if (!isEmail(email)) { error.textContent = "Please enter a valid email address."; return; }
      if (!password) { error.textContent = "Please enter your password."; return; }
      const btn = e.submitter || $id("login-form").querySelector("[type=submit]");
      btn.disabled = true;
      try {
        const user = await login(email, password);
        if (!user) { error.textContent = "Email or password is incorrect."; return; }
        error.textContent = "";
        startSession(user, $id("remember").checked);
      } catch (err) {
        error.textContent = err.message || "Could not sign in. Please try again.";
      } finally { btn.disabled = false; }
    });

    $id("register-form").addEventListener("submit", async e => {
      e.preventDefault();
      const name = $id("reg-name").value.trim();
      const email = $id("reg-email").value.trim().toLowerCase();
      const password = $id("reg-password").value;
      const confirm = $id("reg-confirm").value;
      const error = $id("register-error");
      if (name.length < 2) { error.textContent = "Please enter your name."; return; }
      if (!isEmail(email)) { error.textContent = "Please enter a valid email address."; return; }
      if (password.length < 6) { error.textContent = "Password must be at least 6 characters."; return; }
      if (password !== confirm) { error.textContent = "Passwords do not match."; return; }
      const btn = e.submitter || $id("register-form").querySelector("[type=submit]");
      btn.disabled = true;
      try {
        const account = await register(name, email, password);
        error.textContent = "";
        $id("register-form").reset();
        startSession(account, true);
      } catch (err) {
        error.textContent = err.code === "invalid_argument"
          ? "You have view-only access to this app, so new accounts can't be saved."
          : (err.message || "Could not create the account.");
      } finally { btn.disabled = false; }
    });
  }

  // Called once by script.js. Shows the login screen or signs straight in.
  function init(loginCallback) {
    onLogin = loginCallback;
    bind();
    if (hosted()) $id("auth-storage-note").textContent = "Accounts are saved in the app's cloud database. Use a password you don't use anywhere else.";
    const session = currentSession();
    if (session) { showAuth(false); onLogin(session); }
    else showAuth(true);
  }

  return { init, signOut, currentSession };
})();
