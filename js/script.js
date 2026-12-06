/* =========================================================================
   TrackPro – Delivery Tracking System
   script.js : all application logic (vanilla JavaScript, no framework)
   -------------------------------------------------------------------------
   Sections
     1.  Storage keys, session & app state
     2.  Utility helpers (escaping, dates, toasts, modals, CSV)
     3.  Geo helpers (distance, paths, place names)
     4.  Geocoding & road routing (OpenStreetMap Nominatim + OSRM, free)
     5.  Live tracking engine (moves couriers, updates statuses)
     6.  Leaflet map helpers
     7.  Router / navigation
     8.  Dashboard
     9.  Book Delivery
     10. Track Package
     11. Package Management (CRUD)
     12. Delivery Routes
     13. Courier Management
     14. Delivery Timeline
     15. Notifications
     16. Reports & export
     17. Customer Feedback
     18. Top bar (theme, live toggle, bell, user menu)
     19. Init
   ========================================================================= */
"use strict";

/* =========================================================================
   1. STORAGE KEYS, SESSION & STATE
   ========================================================================= */
const KEYS = {
  data: "trackpro_data_v3",
  users: "trackpro_users",
  session: "trackpro_session",
  theme: "trackpro_theme",
  live: "trackpro_live",
  prefs: "trackpro_prefs"
};

const STATUS_COLORS = {
  "pending": "#64748B", "in-transit": "#3B82F6", "out-for-delivery": "#F59E0B",
  "delivered": "#10B981", "failed": "#EF4444"
};

// HOSTED = the online preview build (data in a cloud database instead of localStorage)
const HOSTED = !!window.TRACKPRO_HOSTED;

// Signed-in user { name, email, role } - set by Auth (js/auth.js) after login
let session = null;
const isAdmin = () => !!session && session.role === "Admin";
const ADMIN_PAGES = ["dashboard", "packages", "routes", "couriers", "timeline", "reports"];

// What the signed-in user may see: admins see everything, customers only their own
function visiblePackages() {
  if (!session) return [];
  return isAdmin() ? state.packages : state.packages.filter(p => p.owner_email === session.email);
}
function visibleNotifications() {
  if (!session) return [];
  return isAdmin() ? state.notifications : state.notifications.filter(n => n.owner_email === session.email);
}

// All app data in one object: { packages, couriers, routes, notifications, feedback, routeCache }
let state = emptyState(); // filled in init()

function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
function emptyState() { return { packages: [], couriers: [], routes: [], notifications: [], feedback: [], routeCache: {} }; }

function loadState() {
  try {
    const raw = localStorage.getItem(KEYS.data);
    if (raw) return JSON.parse(raw);
  } catch (err) { console.warn("Saved data was unreadable, loading demo data.", err); }
  return createSeedState();
}

// Builds a fresh copy of the demo data from data.js
function createSeedState() {
  const s = {
    packages: clone(SEED_PACKAGES),
    couriers: clone(SEED_COURIERS),
    routes: clone(SEED_ROUTES),
    notifications: clone(SEED_NOTIFICATIONS),
    feedback: clone(SEED_FEEDBACK),
    routeCache: {}
  };
  s.packages.forEach(p => preparePackageGeo(p, false));
  return s;
}

// Saves data. Local build: whole state to localStorage.
// Hosted build: only the documents that changed are written to the database.
function saveState() {
  if (HOSTED) { CloudStore.sync(); return; }
  try { localStorage.setItem(KEYS.data, JSON.stringify(state)); }
  catch (err) { console.error("Could not save data", err); }
}

/* ---------- Cloud database (hosted build only) ----------
   Each package / courier / route / notification / review is one document,
   e.g. "packages/3". Changes from other viewers arrive live via onSnapshot. */
const COLLECTIONS = ["packages", "couriers", "routes", "notifications", "feedback"];
const TRANSIENT = ["progress", "current_pos", "current_location", "last_update"]; // derived every second, never stored
const CloudStore = {
  db: null,
  written: new Map(),   // path -> JSON last written/received (avoids echo writes)
  queue: new Map(),     // path -> promise chain (one write at a time per document)
  ready: false,

  serialize(item) {
    const copy = { ...item };
    TRANSIENT.forEach(k => delete copy[k]);
    return copy;
  },

  write(path, data) {
    const prev = this.queue.get(path) || Promise.resolve();
    const next = prev.then(() => (data ? this.db.doc(path).set(data) : this.db.doc(path).delete()))
      .catch(err => {
        console.error("Database write failed", path, err);
        if (err && err.code === "quota_exceeded") toast("Database is full. Delete some old records.", "error");
        else if (err && err.code === "invalid_argument") toast("You have view-only access, changes are not saved.", "warning");
      });
    this.queue.set(path, next);
  },

  // Diff the in-memory state against what the database has, write only changes
  sync() {
    if (!this.db || !this.ready) return;
    if (state.notifications.length > 60) state.notifications.length = 60; // keep the store small
    const seen = new Set();
    COLLECTIONS.forEach(kind => state[kind].forEach(item => {
      const path = `${kind}/${item.id}`, json = JSON.stringify(this.serialize(item));
      seen.add(path);
      if (this.written.get(path) !== json) { this.written.set(path, json); this.write(path, JSON.parse(json)); }
    }));
    [...this.written.keys()].forEach(path => {
      if (!seen.has(path)) { this.written.delete(path); this.write(path, null); }
    });
  },

  async connect() {
    const status = $("#db-status");
    try { this.db = window.claude ? await window.claude.use("db") : null; } catch (e) { this.db = null; }
    if (!this.db) { status.textContent = "Offline copy - sign in to load the database"; return; }
    let pending = COLLECTIONS.length;
    const timer = setTimeout(() => { status.textContent = "Database not reachable yet..."; }, 10000);
    let redraw = null;
    COLLECTIONS.forEach(kind => {
      this.db.collection(kind).onSnapshot(snap => {
        state[kind] = snap.docs.map(d => {
          const data = clone(d.data());
          this.written.set(`${kind}/${d.id}`, JSON.stringify(data));
          const old = state[kind].find(x => String(x.id) === d.id);
          if (kind === "packages") preparePackageGeo(Object.assign(data, old ? { progress: old.progress } : {}));
          return data;
        });
        if (kind === "notifications") state.notifications.sort((a, b) => b.time.localeCompare(a.time) || b.id - a.id);
        if (!snap.metadata.fromCache && pending > 0 && !this[`_got_${kind}`]) { this[`_got_${kind}`] = true; pending--; }
        if (pending === 0) { clearTimeout(timer); this.ready = true; status.innerHTML = `<i class="fa-solid fa-database"></i> Cloud database · live sync`; }
        clearTimeout(redraw);
        redraw = setTimeout(refreshCurrentPage, 250);
      }, err => { clearTimeout(timer); status.textContent = "Database unavailable: " + err.code; });
    });
  }
};

/* =========================================================================
   2. UTILITY HELPERS
   ========================================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Escape user text before putting it into innerHTML (prevents broken HTML / XSS)
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const pad = n => String(n).padStart(2, "0");
function todayISO() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function nowTime() { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function addDaysISO(days) { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

function formatDate(iso) {
  if (!iso) return "-";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
function relativeDay(iso) {
  const diff = Math.round((new Date(iso + "T00:00:00") - new Date(todayISO() + "T00:00:00")) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return diff > 0 ? `In ${diff} days` : `${-diff} days ago`;
}
function formatDuration(minutes) {
  if (minutes < 1) return `${Math.max(1, Math.round(minutes * 60))} sec`;
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

const statusLabel = s => (STATUSES[s] ? STATUSES[s].label : s);
function statusBadge(status) {
  const info = STATUSES[status] || { label: status, icon: "fa-circle" };
  return `<span class="status-badge s-${esc(status)}"><i class="fa-solid ${info.icon}"></i> ${esc(info.label)}</span>`;
}
const shortName = name => String(name || "").split(",").slice(0, 2).join(",").trim();
const courierById = id => state.couriers.find(c => c.id === Number(id));
const routeById = id => state.routes.find(r => r.id === Number(id));
const packageById = id => state.packages.find(p => p.id === Number(id));
const packageByTracking = trk => state.packages.find(p => p.tracking_number.toLowerCase() === String(trk).trim().toLowerCase());
const nextId = list => list.reduce((max, item) => Math.max(max, item.id), 0) + 1;
const isActive = p => p.status === "in-transit" || p.status === "out-for-delivery";

/* ---------- Toast messages ---------- */
function toast(message, type = "info") {
  const icons = { info: "fa-circle-info", success: "fa-circle-check", error: "fa-circle-xmark", warning: "fa-triangle-exclamation" };
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<i class="fa-solid ${icons[type] || icons.info}"></i><span>${esc(message)}</span>`;
  $("#toast-stack").appendChild(el);
  setTimeout(() => el.classList.add("hide"), 3600);
  setTimeout(() => el.remove(), 4000);
}

/* ---------- Modals ---------- */
function openModal(id) { const m = document.getElementById(id); m.classList.add("open"); m.setAttribute("aria-hidden", "false"); }
function closeModal(id) { const m = document.getElementById(id); m.classList.remove("open"); m.setAttribute("aria-hidden", "true"); }
document.addEventListener("click", e => {
  if (e.target.closest("[data-close]")) closeModal(e.target.closest(".modal").id);
  else if (e.target.classList.contains("modal")) closeModal(e.target.id);
});
document.addEventListener("keydown", e => { if (e.key === "Escape") $$(".modal.open").forEach(m => closeModal(m.id)); });

// Promise-based confirm dialog (avoids blocking window.confirm)
function confirmDialog(title, text, okLabel = "Delete") {
  return new Promise(resolve => {
    $("#confirm-title").textContent = title;
    $("#confirm-text").textContent = text;
    const ok = $("#confirm-ok");
    ok.textContent = okLabel;
    openModal("confirm-modal");
    const modal = $("#confirm-modal");
    const finish = result => { ok.onclick = null; modal.removeEventListener("click", onCancel); closeModal("confirm-modal"); resolve(result); };
    const onCancel = e => { if (e.target.closest("[data-close]") || e.target === modal) finish(false); };
    ok.onclick = () => finish(true);
    modal.addEventListener("click", onCancel);
  });
}

/* ---------- CSV download ---------- */
async function downloadCSV(filename, rows) {
  const csv = rows.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  if (HOSTED) { // the hosted preview saves files through the platform's download prompt
    try {
      const dl = window.claude ? await window.claude.use("downloads") : null;
      if (!dl) throw new Error("unavailable");
      await dl.save({ filename, data: csv });
    } catch (err) {
      try { await navigator.clipboard.writeText(csv); toast("Download blocked here - CSV copied to clipboard instead", "warning"); }
      catch (e) { toast("Export is not available in this view", "error"); }
    }
    return;
  }
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

/* ---------- Small notification sound (Web Audio, no file needed) ---------- */
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = 880; gain.gain.value = 0.05;
    osc.start(); osc.stop(ctx.currentTime + 0.15);
  } catch (e) { /* audio not available */ }
}

/* =========================================================================
   3. GEO HELPERS
   ========================================================================= */
// Distance in km between two [lat, lng] points (Haversine formula)
function haversine(a, b) {
  const R = 6371, toRad = d => d * Math.PI / 180;
  const dLat = toRad(b[0] - a[0]), dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const ll = loc => [loc.lat, loc.lng];

// Straight line between two places, split into small steps so the marker moves smoothly
function straightPath(from, to, steps = 60) {
  const path = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    path.push([from.lat + (to.lat - from.lat) * t, from.lng + (to.lng - from.lng) * t]);
  }
  return path;
}
function pathLength(path) {
  let km = 0;
  for (let i = 1; i < path.length; i++) km += haversine(path[i - 1], path[i]);
  return km;
}
// Keep at most `max` points (smaller localStorage, faster drawing)
function downsample(path, max = 300) {
  if (path.length <= max) return path;
  const step = (path.length - 1) / (max - 1), out = [];
  for (let i = 0; i < max; i++) out.push(path[Math.round(i * step)]);
  return out;
}

// Cumulative distance table for a path (cached in memory only)
const cumCache = new WeakMap();
function cumulative(path) {
  if (cumCache.has(path)) return cumCache.get(path);
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + haversine(path[i - 1], path[i]));
  cumCache.set(path, cum);
  return cum;
}

// Point that is `fraction` (0..1) of the way along a path
function pointAt(path, fraction) {
  if (!path || path.length === 0) return null;
  if (fraction <= 0) return path[0];
  if (fraction >= 1) return path[path.length - 1];
  const cum = cumulative(path), target = cum[cum.length - 1] * fraction;
  let i = 1;
  while (i < cum.length && cum[i] < target) i++;
  const segLen = cum[i] - cum[i - 1] || 1, t = (target - cum[i - 1]) / segLen;
  const a = path[i - 1], b = path[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
// The part of the path already travelled (for the highlighted line)
function travelledPath(path, fraction) {
  if (fraction <= 0) return [path[0]];
  if (fraction >= 1) return path.slice();
  const cum = cumulative(path), target = cum[cum.length - 1] * fraction, out = [];
  for (let i = 0; i < path.length && cum[i] <= target; i++) out.push(path[i]);
  out.push(pointAt(path, fraction));
  return out;
}

// Nearest known town for a position -> { name, km }
function nearestPlace(pos) {
  let best = { name: "", km: Infinity };
  for (const [name, coords] of Object.entries(PLACES)) {
    const km = haversine(pos, coords);
    if (km < best.km) best = { name, km };
  }
  return best;
}

// How many on-screen minutes a trip takes in demo mode
function demoMinutes(km) {
  return Math.max(LIVE_SETTINGS.MIN_DEMO_MINUTES, km / LIVE_SETTINGS.DEMO_KM_PER_MIN);
}
// Real-world estimate in hours (average road speed)
const realHours = km => km / LIVE_SETTINGS.REAL_AVG_SPEED_KMH;

// Gives a package a path, distance and live position (straight line until road route loads)
function preparePackageGeo(p, keepPath = true) {
  if (!keepPath || !p.path) { p.path = straightPath(p.pickup, p.drop); p.road = false; }
  if (!p.road) p.distance_km = Math.round(pathLength(p.path) * 1.25 * 10) / 10; // roads are ~25% longer than a straight line
  p.demo_minutes = demoMinutes(p.distance_km);
  if (p.progress_base === undefined) { p.progress_base = p.progress || 0; p.base_time = Date.now(); }
  p.progress = liveProgress(p);
  p.current_pos = pointAt(p.path, p.progress);
  p.current_location = describeLocation(p);
}

// Human readable live location, e.g. "Near Nagpur" or "En route - 120 km to Delhi"
function describeLocation(p) {
  const drop = shortName(p.drop.name), pick = shortName(p.pickup.name);
  if (p.status === "pending") return `At pickup - ${pick}`;
  if (p.status === "delivered") return `Delivered - ${drop}`;
  if (p.status === "failed") return `Delivery attempted - ${drop}`;
  const pos = p.current_pos || pointAt(p.path, p.progress);
  const remaining = Math.max(0, p.distance_km * (1 - p.progress));
  if (remaining < 3) return `Arriving at ${drop}`;
  const near = nearestPlace(pos);
  if (near.km < 25) return `Near ${near.name} - ${Math.round(remaining)} km to go`;
  return `En route - ${Math.round(remaining)} km to ${drop}`;
}

/* =========================================================================
   4. GEOCODING & ROAD ROUTING (free OpenStreetMap services, no API key)
   ========================================================================= */
async function fetchJSON(url, timeoutMs = 9000) {
  if (HOSTED) throw new Error("Network services are not available in the hosted preview");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "Accept": "application/json" } });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally { clearTimeout(timer); }
}

// Search places by text -> [{ name, lat, lng }]. Falls back to the built-in list when offline.
async function geocode(query) {
  const q = query.trim();
  const local = Object.entries(PLACES)
    .filter(([name]) => name.toLowerCase().includes(q.toLowerCase()))
    .map(([name, c]) => ({ name: name + ", India", lat: c[0], lng: c[1] }));
  try {
    const data = await fetchJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`);
    const online = data.map(d => ({ name: d.display_name, lat: Number(d.lat), lng: Number(d.lon) }));
    return online.length ? online : local;
  } catch (err) {
    console.warn("Online geocoding unavailable, using built-in places.", err);
    return local;
  }
}

// Coordinates -> address text
async function reverseGeocode(lat, lng) {
  try {
    const d = await fetchJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16`);
    if (d && d.display_name) return d.display_name;
  } catch (err) { /* offline - use nearest town */ }
  const near = nearestPlace([lat, lng]);
  return `${lat.toFixed(4)}, ${lng.toFixed(4)} (near ${near.name})`;
}

// Real road route between points via OSRM -> { path, km, minutes } or null
async function fetchRoadRoute(points) {
  const coords = points.map(p => `${p[1]},${p[0]}`).join(";");
  try {
    const data = await fetchJSON(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`);
    if (!data.routes || !data.routes.length) return null;
    const r = data.routes[0];
    return {
      path: downsample(r.geometry.coordinates.map(c => [c[1], c[0]]), 300),
      km: Math.round(r.distance / 100) / 10,
      minutes: r.duration / 60
    };
  } catch (err) {
    console.warn("Road routing unavailable, using straight line.", err);
    return null;
  }
}

// Swap a package's straight line for the real road route (keeps its progress)
const roadTried = new Set();
async function upgradeToRoad(p) {
  if (p.road || roadTried.has(p.id)) return;
  roadTried.add(p.id);
  const r = await fetchRoadRoute([ll(p.pickup), ll(p.drop)]);
  if (!r) return;
  p.progress = liveProgress(p);
  p.path = r.path;
  p.road = true;
  p.distance_km = r.km;
  p.demo_minutes = demoMinutes(r.km);
  rebase(p); // keep the same position, continue at the new speed
  p.current_pos = pointAt(p.path, p.progress);
  p.current_location = describeLocation(p);
  saveState();
  refreshMaps(true);
}

/* =========================================================================
   5. LIVE TRACKING ENGINE
   -------------------------------------------------------------------------
   A moving package stores only where it was (progress_base) and when
   (base_time). Its live position is calculated from the clock, so every
   open screen shows the same position without saving every second.
   Milestones automatically update the status, timeline and notifications:
     - passing a known town   -> timeline entry "Passed through ..."
     - 90% of the route       -> Out for Delivery
     - 100% of the route      -> Delivered
   A package can also follow a real device's GPS ("Share my GPS" button).
   ========================================================================= */
const liveEnabled = () => localStorage.getItem(KEYS.live) !== "off"; // only pauses screen updates
let gpsWatch = null; // { id, packageId, lastSave }

// 0..1 - how far along its route a package is right now
function liveProgress(p) {
  const base = p.progress_base || 0;
  if (!isActive(p) || p.mode === "gps") return base;
  const elapsed = Date.now() - (p.base_time || Date.now());
  return Math.min(1, base + elapsed / (p.demo_minutes * 60000));
}
// Remember the current position as the new starting point
function rebase(p) { p.progress_base = p.progress; p.base_time = Date.now(); }

// Adds a timeline entry to a package
function addEvent(p, status, location, description) {
  const id = state.packages.reduce((m, pk) => Math.max(m, ...pk.timeline.map(t => t.id), 0), 0) + 1;
  p.timeline.push({ id, package_id: p.id, status, date: todayISO(), time: nowTime(), location, description });
}

// Creates a (simulated) notification + optional pop-up
function notify(type, title, message, ownerEmail = null) {
  state.notifications.unshift({ id: nextId(state.notifications), type, title, message, time: `${todayISO()} ${nowTime()}`, read: false, owner_email: ownerEmail });
  const prefs = getPrefs();
  const forMe = session && (isAdmin() || ownerEmail === session.email);
  if (prefs.toast && forMe) toast(`${title}: ${message}`, type === "failed" ? "error" : type === "delivered" ? "success" : "info");
  if (prefs.sound && forMe) beep();
  updateBadges();
}

// Changes status and records it everywhere (timeline, notification, storage)
function setStatus(p, status, location, description) {
  const previous = p.status;
  p.progress = liveProgress(p);
  p.status = status;
  if (status === "in-transit" && previous === "pending") { p.progress = 0; p.dispatched_at = Date.now(); }
  if (status === "out-for-delivery") p.progress = Math.max(p.progress, LIVE_SETTINGS.OUT_FOR_DELIVERY_AT);
  if (status === "delivered") { p.progress = 1; p.delivered_on = todayISO(); }
  if (status === "pending") p.progress = 0;
  rebase(p);
  p.current_pos = pointAt(p.path, p.progress);
  p.current_location = describeLocation(p);
  addEvent(p, status, location || shortName(p.drop.name), description || STATUSES[status].desc);
  notify(status, statusLabel(status), `${p.tracking_number} - ${description || STATUSES[status].desc}`, p.owner_email || null);
  saveState();
  if (isActive(p)) upgradeToRoad(p);
}

// Start a pending package moving
function dispatchPackage(p) {
  if (p.status !== "pending") return;
  const courier = courierById(p.courier_id);
  setStatus(p, "in-transit", shortName(p.pickup.name), courier ? `Picked up by ${courier.name} and on the way` : "Picked up and on the way");
}

// Recalculates one package's live position and fires milestones. Returns true if its status changed.
function updatePackage(p) {
  if (!isActive(p)) return false;
  const statusBefore = p.status, before = p.progress || 0;
  p.progress = liveProgress(p);
  p.current_pos = p.mode === "gps" && p.gps_pos ? p.gps_pos : pointAt(p.path, p.progress);
  if (p.mode !== "gps") checkMilestones(p, before);
  p.current_location = p.mode === "gps" ? p.current_location : describeLocation(p);
  return statusBefore !== p.status;
}

function checkMilestones(p, before) {
  const pos = p.current_pos;
  // Passing through a town (not the pickup or drop town) - recorded once per town
  const near = nearestPlace(pos);
  const label = `Passed through ${near.name}`;
  if (near.km < 20 && haversine(pos, ll(p.pickup)) > 30 && haversine(pos, ll(p.drop)) > 30 &&
      !p.timeline.some(t => t.description === label)) {
    addEvent(p, p.status, near.name, label);
    saveState();
  }
  if (p.status === "in-transit" && p.progress >= LIVE_SETTINGS.OUT_FOR_DELIVERY_AT) {
    setStatus(p, "out-for-delivery", shortName(p.drop.name), "Arrived in the delivery area - out for delivery");
  }
  if (p.progress >= 1 && p.status !== "delivered") {
    setStatus(p, "delivered", shortName(p.drop.name), `Delivered to ${p.receiver}`);
  }
}

// Main 1-second loop
function tick() {
  if (document.hidden) return;
  let statusChanged = false;
  state.packages.forEach(p => { if (updatePackage(p)) statusChanged = true; });
  if (!liveEnabled()) return; // "Live" switch off: keep data correct, skip screen updates
  if (statusChanged) refreshCurrentPage();
  else updateLiveUI();
}

// Real GPS: the device running this page becomes the courier
function startGpsSharing(p) {
  if (!navigator.geolocation) { toast("Geolocation is not supported in this browser", "error"); return; }
  stopGpsSharing(true);
  if (p.status === "pending") dispatchPackage(p);
  p.mode = "gps";
  const totalKm = haversine(ll(p.pickup), ll(p.drop)) || 1;
  const id = navigator.geolocation.watchPosition(pos => {
    const here = [pos.coords.latitude, pos.coords.longitude];
    p.current_pos = here;
    p.progress = p.progress_base = Math.min(0.999, Math.max(p.progress_base || 0, 1 - haversine(here, ll(p.drop)) / totalKm));
    p.gps_pos = here;
    if (haversine(here, ll(p.drop)) < 0.15 && p.status !== "delivered") {
      stopGpsSharing(true);
      setStatus(p, "delivered", shortName(p.drop.name), `Delivered to ${p.receiver} (GPS confirmed)`);
      refreshCurrentPage();
      return;
    }
    p.current_location = `GPS: ${here[0].toFixed(5)}, ${here[1].toFixed(5)}`;
    if (!gpsWatch || Date.now() - gpsWatch.lastSave > 5000) { saveState(); if (gpsWatch) gpsWatch.lastSave = Date.now(); }
    updateLiveUI();
  }, err => {
    toast("Could not read GPS: " + err.message, "error");
    stopGpsSharing();
  }, { enableHighAccuracy: true, maximumAge: 2000 });
  gpsWatch = { id, packageId: p.id, lastSave: 0 };
  saveState();
  toast(`Sharing this device's GPS as the courier location for ${p.tracking_number}`, "success");
}
function stopGpsSharing(silent) {
  if (!gpsWatch) return;
  navigator.geolocation.clearWatch(gpsWatch.id);
  const p = packageById(gpsWatch.packageId);
  if (p) { p.mode = "sim"; p.progress = p.progress_base; rebase(p); saveState(); }
  gpsWatch = null;
  if (!silent) toast("GPS sharing stopped. Back to simulated movement.");
}

// Keep several open tabs in sync (e.g. admin tab + customer tracking tab)
window.addEventListener("storage", e => {
  if (e.key === KEYS.data && e.newValue && !HOSTED) {
    state = JSON.parse(e.newValue);
    state.packages.forEach(p => preparePackageGeo(p));
    refreshCurrentPage();
  }
});

/* =========================================================================
   6. LEAFLET MAP HELPERS
   ========================================================================= */
const maps = {};             // map instances by element id
const mapLayers = {};        // layer groups by element id
const hasLeaflet = () => typeof window.L !== "undefined";

function getMap(elId, center = [22.5, 79], zoom = 5) {
  const el = document.getElementById(elId);
  if (!el) return null;
  if (!hasLeaflet()) {
    el.innerHTML = `<div class="map-offline"><i class="fa-solid fa-map"></i><p>The map needs an internet connection (OpenStreetMap). Tracking still works below.</p></div>`;
    return null;
  }
  if (maps[elId] && maps[elId].getContainer() !== el) { maps[elId].remove(); delete maps[elId]; }
  if (!maps[elId]) {
    maps[elId] = L.map(el, { scrollWheelZoom: false }).setView(center, zoom);
    const addOutline = () => {
      if (maps[elId]._outline || typeof INDIA_GEOJSON === "undefined") return;
      maps[elId]._outline = L.geoJSON(INDIA_GEOJSON, { interactive: false, style: outlineStyle() })
        .addTo(maps[elId]).bringToBack();
      el.classList.add("outline-map");
    };
    if (HOSTED) addOutline(); // hosted preview cannot load map tiles from other sites
    else {
      let failed = 0;
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: "&copy; OpenStreetMap contributors"
      }).on("tileerror", () => { if (++failed === 4) addOutline(); }).addTo(maps[elId]);
    }
    mapLayers[elId] = L.layerGroup().addTo(maps[elId]);
    maps[elId].on("focus", () => maps[elId].scrollWheelZoom.enable());
  }
  setTimeout(() => maps[elId] && maps[elId].invalidateSize(), 60);
  return maps[elId];
}

// Colours of the offline India outline (follows light / dark mode)
function outlineStyle() {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  return dark ? { color: "#64748B", weight: 1, fillColor: "#273449", fillOpacity: 1 }
              : { color: "#C9A55C", weight: 1, fillColor: "#FFF7E0", fillOpacity: 1 };
}

// Fit a map to some points, after the container has its final size
function fitMap(map, points, options = {}) {
  if (!map || !points || !points.length) return;
  const go = () => { map.invalidateSize(); map.fitBounds(points, Object.assign({ padding: [40, 40] }, options)); };
  go();
  setTimeout(go, 120);
}

function pinIcon(kind) {
  const icon = { pickup: "fa-circle-dot", drop: "fa-location-dot", stop: "fa-circle" }[kind] || "fa-location-dot";
  return L.divIcon({ className: "", html: `<div class="pin pin-${kind}"><i class="fa-solid ${icon}"></i></div>`, iconSize: [30, 30], iconAnchor: [15, 28] });
}
function vehicleIcon(status, label) {
  return L.divIcon({
    className: "vehicle-wrap",
    html: `<div class="vehicle-marker" style="--c:${STATUS_COLORS[status] || "#F59E0B"}"><i class="fa-solid fa-truck-fast"></i>${label ? `<span>${esc(label)}</span>` : ""}</div>`,
    iconSize: [36, 36], iconAnchor: [18, 18]
  });
}

// Called by the live loop; each page decides what to refresh
function refreshMaps(full) {
  const page = currentPage();
  if (page === "dashboard") drawFleetMap(full);
  if (page === "track") updateTrackLive(full);
  if (page === "couriers") drawCouriersMap();
}

/* =========================================================================
   7. ROUTER / NAVIGATION (hash based single page app)
   ========================================================================= */
const PAGES = {
  "my-deliveries": { title: "My Deliveries",   sub: "Track everything you have booked, live",                 render: renderMyDeliveries },
  dashboard:     { title: "Dashboard",          sub: "Package overview, live fleet and delivery statistics", render: renderDashboard },
  book:          { title: "Book Delivery",      sub: "Create a delivery with live pickup & drop locations",   render: renderBook },
  track:         { title: "Track Package",      sub: "Real-time status, live map and delivery timeline",      render: renderTrack },
  packages:      { title: "Package Management", sub: "Create, edit, update and delete packages",              render: renderPackages },
  routes:        { title: "Delivery Routes",    sub: "View and manage delivery routes, assign couriers",      render: renderRoutes },
  couriers:      { title: "Courier Management", sub: "Manage couriers, assign deliveries, track location",    render: renderCouriers },
  timeline:      { title: "Delivery Timeline",  sub: "Step-by-step delivery progress with timestamps",        render: renderTimeline },
  notifications: { title: "Notifications",      sub: "Delivery status notifications (simulated)",             render: renderNotifications },
  reports:       { title: "Reports",            sub: "Delivery reports and performance analytics",           render: renderReports },
  feedback:      { title: "Customer Feedback",  sub: "Ratings and reviews from customers",                    render: renderFeedback }
};

function parseHash() {
  const [raw, ...rest] = location.hash.replace("#", "").split("/");
  const home = isAdmin() ? "dashboard" : "my-deliveries";
  let page = PAGES[raw] ? raw : home;
  if (!isAdmin() && ADMIN_PAGES.includes(page)) page = home;       // customers can't open admin pages
  if (isAdmin() && page === "my-deliveries") page = "dashboard";
  return { page, arg: decodeURIComponent(rest.join("/")) };
}
const currentPage = () => parseHash().page;

function showPage() {
  if (!session) return;
  const { page, arg } = parseHash();
  $$(".page").forEach(sec => sec.classList.toggle("active", sec.id === page));
  $$(".nav-links a").forEach(a => a.classList.toggle("active", a.dataset.page === page));
  $("#page-title").textContent = PAGES[page].title;
  $("#page-subtitle").textContent = PAGES[page].sub;
  document.title = `${PAGES[page].title} | TrackPro`;
  closeSidebar();
  PAGES[page].render(arg);
  animateEntrance($("#" + page));
  window.scrollTo({ top: 0 });
}
function refreshCurrentPage() {
  if (!session) return;
  const { page, arg } = parseHash();
  PAGES[page].render(arg);
  updateBadges();
}

/* ---------- Motion helpers ----------
   Entrance animations run when a page is opened, not on live refreshes,
   so the 1-second tick never makes the screen flicker. */
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function replayClass(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;            // restart the CSS animation
  el.classList.add(cls);
  el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
}

function stagger(nodes, cls, max = 14) {
  nodes.forEach((el, i) => {
    el.style.setProperty("--i", Math.min(i, max));
    replayClass(el, cls);
  });
}

// Counts a number up from 0 (keeps any suffix such as "%" or " km")
function countUp(el, duration = 900) {
  const m = el.textContent.trim().match(/^([\d,.]+)(.*)$/);
  if (!m) return;
  const target = parseFloat(m[1].replace(/,/g, ""));
  if (!isFinite(target) || target === 0) return;
  const decimals = (m[1].split(".")[1] || "").length;
  const suffix = m[2];
  const start = performance.now();
  const step = now => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = (target * eased).toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Bars and progress lines grow from zero to their real size
function growFrom(el, prop) {
  const finalValue = el.style[prop];
  if (!finalValue) return;
  el.style.transition = "none";
  el.style[prop] = "0";
  void el.offsetWidth;
  el.style.transition = "";
  requestAnimationFrame(() => { el.style[prop] = finalValue; });
}

function animateEntrance(section) {
  if (!section || reduceMotion()) return;
  stagger([...section.querySelectorAll(".stat-card, .cards-grid > .card, .md-card, .welcome, .report-card")], "anim-in");
  stagger([...section.querySelectorAll(".table tbody tr")].slice(0, 20), "anim-row");
  [...section.querySelectorAll(".timeline")].forEach(ol => [...ol.children].forEach((li, i) => li.style.setProperty("--i", Math.min(i, 12))));
  section.querySelectorAll(".stat-value, .count-up").forEach(el => countUp(el));
  section.querySelectorAll(".bar").forEach(el => growFrom(el, "height"));
  section.querySelectorAll(".hbar-fill, .mini-bar > div, .progress-fill").forEach(el => growFrom(el, "width"));
}

// Draws a route line from start to finish (book page)
function drawAnimated(line) {
  if (reduceMotion()) return line;
  const el = line.getElement && line.getElement();
  if (!el) return line;
  const len = el.getTotalLength ? el.getTotalLength() : 0;
  if (!len) return line;
  el.style.strokeDasharray = len;
  el.style.strokeDashoffset = len;
  el.getBoundingClientRect();
  el.style.transition = "stroke-dashoffset 1.4s ease";
  el.style.strokeDashoffset = "0";
  setTimeout(() => { el.style.strokeDasharray = ""; el.style.strokeDashoffset = ""; el.style.transition = ""; }, 1500);
  return line;
}

// Ripple on every button press
document.addEventListener("pointerdown", e => {
  const btn = e.target.closest(".btn");
  if (!btn || reduceMotion()) return;
  const r = btn.getBoundingClientRect();
  const size = Math.max(r.width, r.height);
  const dot = document.createElement("span");
  dot.className = "ripple";
  dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
  btn.appendChild(dot);
  dot.addEventListener("animationend", () => dot.remove());
});

/* ---------- Mobile sidebar (hamburger) ---------- */
function openSidebar() { $("#sidebar").classList.add("open"); $("#sidebar-overlay").classList.add("show"); }
function closeSidebar() { $("#sidebar").classList.remove("open"); $("#sidebar-overlay").classList.remove("show"); }

/* =========================================================================
   7b. MY DELIVERIES (customer accounts)
   ========================================================================= */
let mdFilter = "active";
function renderMyDeliveries() {
  $("#md-welcome").textContent = `Hi ${session.name.split(" ")[0]}, here are your deliveries`;
  $$("#md-tabs .tab").forEach(t => t.classList.toggle("active", t.dataset.filter === mdFilter));
  const mine = visiblePackages();
  const groups = {
    active: mine.filter(isActive),
    pending: mine.filter(p => p.status === "pending"),
    done: mine.filter(p => p.status === "delivered" || p.status === "failed"),
    all: mine
  };
  $$("#md-tabs .tab").forEach(t => { t.textContent = `${t.textContent.replace(/ \(\d+\)$/, "")} (${groups[t.dataset.filter].length})`; });
  const list = [...groups[mdFilter]].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  $("#md-list").innerHTML = list.map(p => `
    <article class="card md-card" data-md="${p.id}">
      <div class="md-top">
        <div><p class="muted small">Tracking number</p><h3 class="trk">${esc(p.tracking_number)}</h3></div>
        ${statusBadge(p.status)}
      </div>
      <div class="md-route">
        <div><small>From</small><b>${esc(shortName(p.pickup.name).split(",")[0])}</b></div>
        <i class="fa-solid fa-arrow-right-long"></i>
        <div class="right"><small>To</small><b>${esc(shortName(p.drop.name).split(",")[0])}</b></div>
      </div>
      <div class="progress-line"><div class="progress-fill${isActive(p) ? " moving" : ""}" style="width:${(p.progress * 100).toFixed(1)}%"></div></div>
      <div class="md-meta">
        <span><i class="fa-solid fa-location-crosshairs"></i> <strong class="md-loc">${esc(p.current_location)}</strong></span>
        <span class="md-pct">${Math.round(p.progress * 100)}%</span>
      </div>
      <div class="md-meta">
        <span>Receiver <strong>${esc(p.receiver)}</strong></span>
        <span>${p.status === "delivered" ? "Delivered" : "ETA"} <strong>${formatDate(p.delivered_on || p.estimated_delivery)}</strong></span>
      </div>
      <a class="btn btn-primary block" href="#track/${esc(p.tracking_number)}"><i class="fa-solid fa-map-location-dot"></i> ${isActive(p) ? "Track live" : "View details"}</a>
    </article>`).join("") || `
    <div class="empty-state card"><i class="fa-solid fa-box-open"></i><h3>Nothing here yet</h3>
      <p>${mdFilter === "active" ? "None of your deliveries are on the road right now." : "No deliveries in this list."}</p>
      <a class="btn btn-primary" href="#book"><i class="fa-solid fa-truck-ramp-box"></i> Book a delivery</a></div>`;
}

/* =========================================================================
   8. DASHBOARD
   ========================================================================= */
function countByStatus(list = state.packages) {
  const counts = { pending: 0, "in-transit": 0, "out-for-delivery": 0, delivered: 0, failed: 0 };
  list.forEach(p => { counts[p.status] = (counts[p.status] || 0) + 1; });
  return counts;
}

function statCard(label, value, icon, color, note = "") {
  return `<div class="stat-card" style="--c:${color}">
      <div class="stat-icon"><i class="fa-solid ${icon}"></i></div>
      <div><p class="stat-label">${label}</p><h3 class="stat-value">${value}</h3>${note ? `<small>${note}</small>` : ""}</div>
    </div>`;
}

function renderDashboard() {
  const counts = countByStatus();
  const total = state.packages.length;
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  $("#welcome-text").textContent = `${greet}, ${session ? session.name.split(" ")[0] : "there"}!`;
  $("#today-date").textContent = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });

  $("#stats-grid").innerHTML =
    statCard("Total packages", total, "fa-boxes-stacked", "#F59E0B") +
    statCard("Pending", counts.pending, STATUSES.pending.icon, STATUS_COLORS.pending) +
    statCard("In transit", counts["in-transit"], STATUSES["in-transit"].icon, STATUS_COLORS["in-transit"]) +
    statCard("Out for delivery", counts["out-for-delivery"], STATUSES["out-for-delivery"].icon, STATUS_COLORS["out-for-delivery"]) +
    statCard("Delivered", counts.delivered, STATUSES.delivered.icon, STATUS_COLORS.delivered) +
    statCard("Failed", counts.failed, STATUSES.failed.icon, STATUS_COLORS.failed);

  // Weekly chart: packages booked vs delivered on each of the last 7 days
  const days = [];
  for (let i = 6; i >= 0; i--) days.push(addDaysISO(-i));
  const booked = days.map(d => state.packages.filter(p => p.created_at === d).length);
  const delivered = days.map(d => state.packages.filter(p => p.timeline.some(t => t.status === "delivered" && t.date === d)).length);
  const max = Math.max(1, ...booked, ...delivered);
  $("#weekly-chart").innerHTML = days.map((d, i) => `
      <div class="bar-col" title="${formatDate(d)}: ${booked[i]} booked, ${delivered[i]} delivered">
        <div class="bars">
          <div class="bar booked" style="height:${(booked[i] / max) * 100}%"><span>${booked[i] || ""}</span></div>
          <div class="bar delivered" style="height:${(delivered[i] / max) * 100}%"><span>${delivered[i] || ""}</span></div>
        </div>
        <small>${new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short" })}</small>
      </div>`).join("") +
    `<div class="chart-legend"><span><i class="dot" style="background:var(--primary)"></i>Booked</span><span><i class="dot" style="background:#10B981"></i>Delivered</span></div>`;

  // Donut chart using CSS conic-gradient
  let start = 0;
  const slices = Object.keys(STATUSES).map(s => {
    const pct = total ? (counts[s] / total) * 100 : 0;
    const seg = `${STATUS_COLORS[s]} ${start}% ${start + pct}%`;
    start += pct;
    return seg;
  });
  $("#status-donut").innerHTML = `<div class="donut" style="background:conic-gradient(${slices.join(",")})"><div class="donut-hole"><strong>${total}</strong><small>packages</small></div></div>`;
  $("#status-legend").innerHTML = Object.keys(STATUSES).map(s =>
    `<li><i class="dot" style="background:${STATUS_COLORS[s]}"></i>${STATUSES[s].label}<strong>${counts[s]}</strong></li>`).join("");

  // Recent updates from every package timeline
  const events = state.packages.flatMap(p => p.timeline.map(t => ({ ...t, trk: p.tracking_number })))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time) || b.id - a.id).slice(0, 6);
  $("#recent-updates").innerHTML = events.map(e => `
      <li>
        <span class="activity-icon" style="--c:${STATUS_COLORS[e.status]}"><i class="fa-solid ${STATUSES[e.status].icon}"></i></span>
        <div><p><a href="#track/${esc(e.trk)}">${esc(e.trk)}</a> - ${esc(e.description)}</p><small>${esc(e.location)} &middot; ${formatDate(e.date)} ${esc(e.time)}</small></div>
      </li>`).join("") || `<li class="empty">No updates yet</li>`;

  // Recent packages table
  const recent = [...state.packages].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).slice(0, 5);
  $("#recent-packages").innerHTML = recent.map(p => `
      <tr><td><a href="#track/${esc(p.tracking_number)}">${esc(p.tracking_number)}</a></td>
      <td>${esc(p.receiver)}</td><td>${statusBadge(p.status)}</td><td>${formatDate(p.estimated_delivery)}</td></tr>`).join("");

  drawFleetMap(true);
}

// Live fleet map: every moving package with its truck marker
let fleetKey = "";
function drawFleetMap(full) {
  const active = state.packages.filter(isActive);
  $("#fleet-count").textContent = `${active.length} vehicle${active.length === 1 ? "" : "s"} on the road`;
  const map = getMap("fleet-map");
  if (!map) return;
  const key = active.map(p => p.id + p.status + (p.road ? "r" : "s")).join("|");
  const layer = mapLayers["fleet-map"];
  if (full || key !== fleetKey) {
    fleetKey = key;
    layer.clearLayers();
    const bounds = [];
    active.forEach(p => {
      L.polyline(p.path, { color: STATUS_COLORS[p.status], weight: 3, opacity: 0.35, dashArray: "6 6" }).addTo(layer);
      const m = L.marker(p.current_pos, { icon: vehicleIcon(p.status, p.tracking_number.slice(-3)) })
        .bindTooltip(`${p.tracking_number} - ${statusLabel(p.status)}<br>${esc(p.current_location)}`)
        .on("click", () => { location.hash = `#track/${p.tracking_number}`; })
        .addTo(layer);
      m.pkgId = p.id;
      bounds.push(...[ll(p.pickup), ll(p.drop)]);
    });
    fitMap(map, bounds, { padding: [30, 30], maxZoom: 9 });
  } else {
    layer.eachLayer(l => {
      if (l.pkgId) {
        const p = packageById(l.pkgId);
        l.setLatLng(p.current_pos);
        l.setTooltipContent(`${p.tracking_number} - ${statusLabel(p.status)}<br>${esc(p.current_location)}`);
      }
    });
  }
}

/* =========================================================================
   9. BOOK DELIVERY – pick real locations, preview the road route, dispatch
   ========================================================================= */
const booking = { pickup: null, drop: null, route: null };
let bookInitialised = false;

function fillCourierSelect(sel, selected, includeNone = true) {
  sel.innerHTML = (includeNone ? `<option value="">- Not assigned -</option>` : "") +
    state.couriers.map(c => `<option value="${c.id}" ${Number(selected) === c.id ? "selected" : ""}>${esc(c.name)} (${esc(c.vehicle_type)}${c.status !== "active" ? ", " + c.status : ""})</option>`).join("");
}
function fillRouteSelect(sel, selected) {
  sel.innerHTML = `<option value="">- No fixed route -</option>` +
    state.routes.map(r => `<option value="${r.id}" ${Number(selected) === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("");
}

function renderBook() {
  fillCourierSelect($("#book-courier"), $("#book-courier").value || (state.couriers.find(c => c.status === "active") || {}).id);
  fillRouteSelect($("#book-route"), $("#book-route").value);
  const map = getMap("book-map");
  if (map && !bookInitialised) {
    bookInitialised = true;
    // Click on the map: first sets pickup, then drop
    map.on("click", async e => {
      const which = !booking.pickup ? "pickup" : "drop";
      const name = await reverseGeocode(e.latlng.lat, e.latlng.lng);
      setBookingPoint(which, { name, lat: e.latlng.lat, lng: e.latlng.lng });
    });
  }
  drawBookingPreview();
}

function setBookingPoint(which, loc) {
  booking[which] = loc;
  $(`#${which}-input`).value = shortName(loc.name);
  $(`#${which}-picked`).innerHTML = `<i class="fa-solid fa-check"></i> ${esc(loc.name)}`;
  $(`#${which}-picked`).classList.add("ok");
  $(`#${which}-results`).innerHTML = "";
  booking.route = null;
  drawBookingPreview(true);
}

async function searchLocation(which) {
  const input = $(`#${which}-input`), list = $(`#${which}-results`);
  if (input.value.trim().length < 2) { toast("Type at least 2 letters of the place", "warning"); return; }
  list.innerHTML = `<li class="muted"><i class="fa-solid fa-spinner fa-spin"></i> Searching...</li>`;
  const results = await geocode(input.value);
  if (!results.length) { list.innerHTML = `<li class="muted">No places found. Try a city or area name.</li>`; return; }
  list.innerHTML = results.map((r, i) => `<li><button type="button" data-i="${i}"><i class="fa-solid fa-location-dot"></i> ${esc(r.name)}</button></li>`).join("");
  list.onclick = e => {
    const btn = e.target.closest("button[data-i]");
    if (btn) setBookingPoint(which, results[Number(btn.dataset.i)]);
  };
}

async function drawBookingPreview(fetchRoad) {
  const map = maps["book-map"];
  const quote = $("#book-quote");
  if (!booking.pickup || !booking.drop) {
    quote.innerHTML = `<p class="muted"><i class="fa-solid fa-circle-info"></i> Choose a pickup and a drop location to see the route, distance and estimated delivery time.</p>`;
    $("#book-route-status").textContent = "";
  }
  if (map) {
    const layer = mapLayers["book-map"];
    layer.clearLayers();
    if (booking.pickup) L.marker(ll(booking.pickup), { icon: pinIcon("pickup") }).bindTooltip("Pickup").addTo(layer);
    if (booking.drop) L.marker(ll(booking.drop), { icon: pinIcon("drop") }).bindTooltip("Drop").addTo(layer);
  }
  if (!booking.pickup || !booking.drop) {
    if (map && (booking.pickup || booking.drop)) map.setView(ll(booking.pickup || booking.drop), 11);
    return;
  }
  if (fetchRoad && !booking.route) {
    $("#book-route-status").innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Finding road route...`;
    const road = await fetchRoadRoute([ll(booking.pickup), ll(booking.drop)]);
    const straight = straightPath(booking.pickup, booking.drop);
    booking.route = road ? { ...road, road: true }
      : { path: straight, km: Math.round(pathLength(straight) * 1.25 * 10) / 10, road: false };
  }
  if (!booking.route) return;
  const r = booking.route;
  $("#book-route-status").textContent = r.road ? "Road route (OSRM)" : "Approximate route (offline)";
  if (map) {
    drawAnimated(L.polyline(r.path, { color: "#F59E0B", weight: 5, opacity: 0.85 }).addTo(mapLayers["book-map"]));
    fitMap(map, r.path, { padding: [30, 30] });
  }
  const hours = r.minutes ? r.minutes / 60 : realHours(r.km);
  const days = Math.max(1, Math.ceil(hours / 10));
  quote.innerHTML = `
    <div class="quote-grid">
      <div><small>Distance</small><strong>${r.km.toLocaleString("en-IN")} km</strong></div>
      <div><small>Drive time</small><strong>${formatDuration(hours * 60)}</strong></div>
      <div><small>Estimated delivery</small><strong>${formatDate(addDaysISO(days))}</strong></div>
      <div><small>Live demo duration</small><strong>${formatDuration(demoMinutes(r.km))}</strong></div>
    </div>`;
}

async function submitBooking(e) {
  e.preventDefault();
  if (!booking.pickup || !booking.drop) { toast("Please set both pickup and drop locations", "warning"); return; }
  if (haversine(ll(booking.pickup), ll(booking.drop)) < 0.2) { toast("Pickup and drop are the same place", "warning"); return; }
  const btn = $("#book-submit");
  btn.disabled = true;
  if (!booking.route) await drawBookingPreview(true);
  const r = booking.route;
  const year = new Date().getFullYear();
  const maxNum = state.packages.reduce((m, p) => Math.max(m, Number(p.tracking_number.split("-").pop()) || 0), 0);
  const hours = r.minutes ? r.minutes / 60 : realHours(r.km);
  const p = {
    id: nextId(state.packages),
    tracking_number: `TRK-${year}-${String(maxNum + 1).padStart(3, "0")}`,
    sender: $("#book-sender").value.trim(),
    receiver: $("#book-receiver").value.trim(),
    receiver_phone: $("#book-phone").value.trim(),
    pickup: booking.pickup, drop: booking.drop,
    weight: Number($("#book-weight").value) || 1,
    status: "pending", progress: 0,
    path: r.path, road: r.road, distance_km: r.km,
    estimated_delivery: addDaysISO(Math.max(1, Math.ceil(hours / 10))),
    courier_id: isAdmin()
      ? ($("#book-courier").value ? Number($("#book-courier").value) : null)
      : (state.couriers.find(c => c.status === "active") || {}).id || null, // customers get the first free courier
    route_id: isAdmin() && $("#book-route").value ? Number($("#book-route").value) : null,
    owner_email: isAdmin() ? ($("#book-owner").value.trim().toLowerCase() || null) : session.email,
    created_at: todayISO(),
    timeline: [], mode: "sim"
  };
  preparePackageGeo(p);
  if (p.road) roadTried.add(p.id);
  state.packages.push(p);
  addEvent(p, "pending", shortName(p.pickup.name), `Order received from ${p.sender}`);
  notify("pending", "New booking", `${p.tracking_number} booked for ${p.receiver}`, p.owner_email);
  if ($("#book-dispatch").checked) dispatchPackage(p);
  saveState();
  // Reset the form for the next booking
  $("#book-form").reset();
  booking.pickup = booking.drop = booking.route = null;
  ["pickup", "drop"].forEach(w => { $(`#${w}-picked`).textContent = "Not set"; $(`#${w}-picked`).classList.remove("ok"); });
  btn.disabled = false;
  toast(`Delivery booked: ${p.tracking_number}`, "success");
  location.hash = `#track/${p.tracking_number}`;
}

/* =========================================================================
   10. TRACK PACKAGE – live map, progress, ETA, timeline
   ========================================================================= */
let trackedId = null;      // package currently shown on the Track page
let trackedStatus = null;  // status when it was rendered (to detect changes)
let trackLayers = null;    // { done, vehicle }

function renderTrack(arg) {
  // Sample chips: active packages first
  const samples = [...visiblePackages()].sort((a, b) => isActive(b) - isActive(a)).slice(0, 6);
  $("#track-samples").innerHTML = `<span class="muted small">Try:</span>` + samples.map(p =>
    `<button class="chip" data-trk="${esc(p.tracking_number)}">${isActive(p) ? '<i class="fa-solid fa-circle live-ico"></i>' : ""}${esc(p.tracking_number)}</button>`).join("");

  const result = $("#track-result");
  if (!arg) {
    trackedId = null;
    result.innerHTML = `<div class="empty-state card"><i class="fa-solid fa-box-open"></i><h3>Enter a tracking number</h3><p>Moving packages are marked with a red dot. You can also book a new delivery and watch it live.</p><a class="btn btn-primary" href="#book"><i class="fa-solid fa-truck-ramp-box"></i> Book a delivery</a></div>`;
    return;
  }
  $("#track-input").value = arg;
  const found = packageByTracking(arg);
  const p = found && visiblePackages().includes(found) ? found : null; // customers only see their own
  if (!p) {
    trackedId = null;
    result.innerHTML = `<div class="empty-state card error"><i class="fa-solid fa-circle-exclamation"></i><h3>No package found</h3><p>We couldn't find "<strong>${esc(arg)}</strong>". Please check the tracking number and try again.</p></div>`;
    return;
  }
  trackedId = p.id;
  trackedStatus = p.status;
  const courier = courierById(p.courier_id);

  // Progress steps
  const steps = p.status === "failed" ? ["pending", "in-transit", "out-for-delivery", "failed"] : STATUS_FLOW;
  const currentIndex = steps.indexOf(p.status);
  const stepper = steps.map((s, i) => `
      <div class="step ${i < currentIndex ? "done" : ""} ${i === currentIndex ? "current cur-" + s : ""}">
        <span class="step-dot"><i class="fa-solid ${STATUSES[s].icon}"></i></span>
        <p>${STATUSES[s].label}</p>
        <small>${(p.timeline.filter(t => t.status === s).slice(-1)[0] || {}).time || ""}</small>
      </div>`).join("");

  const isGps = gpsWatch && gpsWatch.packageId === p.id;
  result.innerHTML = `
    <div class="card track-card">
      <div class="track-top">
        <div>
          <p class="muted small">Tracking number</p>
          <h2 class="trk">${esc(p.tracking_number)} ${isActive(p) ? `<span class="live-pill"><i class="fa-solid fa-circle"></i> LIVE</span>` : ""}</h2>
          <p class="muted">${esc(p.sender)} <i class="fa-solid fa-arrow-right-long"></i> ${esc(p.receiver)} &middot; ${p.weight} kg</p>
        </div>
        <div class="track-status">${statusBadge(p.status)}<p class="muted small">${STATUSES[p.status].desc}</p></div>
      </div>
      <div class="stepper ${p.status === "failed" ? "failed" : ""}">${stepper}</div>
      <div class="progress-line"><div class="progress-fill${isActive(p) ? " moving" : ""}" id="trk-progress-bar" style="width:${(p.progress * 100).toFixed(1)}%"></div></div>
    </div>

    <div class="grid-track">
      <div class="card no-pad map-card">
        <div class="map-box tall" id="track-map"></div>
      </div>
      <div class="card live-panel">
        <h3><i class="fa-solid fa-satellite-dish"></i> Live status</h3>
        <ul class="info-list">
          <li><span><i class="fa-solid fa-location-crosshairs"></i> Current location</span><strong id="trk-location">${esc(p.current_location)}</strong></li>
          <li><span><i class="fa-solid fa-percent"></i> Journey completed</span><strong id="trk-percent">${Math.round(p.progress * 100)}%</strong></li>
          <li><span><i class="fa-solid fa-road"></i> Distance left</span><strong id="trk-remaining">-</strong></li>
          <li><span><i class="fa-solid fa-stopwatch"></i> Live ETA (demo speed)</span><strong id="trk-eta">-</strong></li>
          <li><span><i class="fa-solid fa-clock"></i> Real-world drive time left</span><strong id="trk-real">-</strong></li>
          <li><span><i class="fa-solid fa-calendar-check"></i> Estimated delivery</span><strong>${formatDate(p.estimated_delivery)} <small class="muted">(${relativeDay(p.estimated_delivery)})</small></strong></li>
          <li><span><i class="fa-solid fa-circle-dot"></i> Pickup</span><strong title="${esc(p.pickup.name)}">${esc(shortName(p.pickup.name))}</strong></li>
          <li><span><i class="fa-solid fa-location-dot"></i> Drop</span><strong title="${esc(p.drop.name)}">${esc(shortName(p.drop.name))}</strong></li>
          <li><span><i class="fa-solid fa-motorcycle"></i> Courier</span><strong>${courier ? `${esc(courier.name)} <small class="muted">${esc(courier.vehicle)}</small>` : "Not assigned"}</strong></li>
        </ul>
        <div class="btn-row">
          ${p.status === "pending" ? `<button class="btn btn-primary admin-only" data-act="dispatch"><i class="fa-solid fa-play"></i> Dispatch now</button>` : ""}
          ${isActive(p) || p.status === "pending" ? `<button class="btn btn-outline local-only admin-only" data-act="gps"><i class="fa-solid fa-location-arrow"></i> ${isGps ? "Stop sharing GPS" : "Share my GPS as courier"}</button>` : ""}
          <button class="btn btn-outline" data-act="copy"><i class="fa-solid fa-link"></i> Copy tracking link</button>
          ${courier ? `<a class="btn btn-outline" href="tel:${esc(courier.contact)}"><i class="fa-solid fa-phone"></i> Call courier</a>` : ""}
        </div>
        <p class="hint"><i class="fa-solid fa-circle-info"></i> ${p.mode === "gps" ? "Following a real device's GPS." : "Demo mode: the courier moves along the real road route at accelerated speed."}</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3><i class="fa-solid fa-timeline"></i> Delivery timeline</h3><a class="link-btn" href="#timeline">Open timeline page</a></div>
      ${timelineHTML(p)}
    </div>`;

  // Buttons in the live panel
  result.querySelectorAll("[data-act]").forEach(btn => btn.addEventListener("click", () => {
    const act = btn.dataset.act;
    if (act === "dispatch") { dispatchPackage(p); refreshCurrentPage(); }
    if (act === "gps") { (gpsWatch && gpsWatch.packageId === p.id) ? stopGpsSharing() : startGpsSharing(p); refreshCurrentPage(); }
    if (act === "copy") {
      const link = `${location.origin}${location.pathname}#track/${p.tracking_number}`;
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast("Tracking link copied", "success"))
        .catch(() => toast(link));
    }
  }));

  drawTrackMap(p);
  updateTrackLive();
  upgradeToRoad(p);
}

function drawTrackMap(p) {
  const map = getMap("track-map");
  trackLayers = null;
  if (!map) return;
  const layer = mapLayers["track-map"];
  layer.clearLayers();
  L.polyline(p.path, { color: "#94A3B8", weight: 5, opacity: 0.7, dashArray: "8 8" }).addTo(layer);
  const done = L.polyline(travelledPath(p.path, p.progress), { color: "#F59E0B", weight: 6 }).addTo(layer);
  L.marker(ll(p.pickup), { icon: pinIcon("pickup") }).bindPopup(`<strong>Pickup</strong><br>${esc(p.pickup.name)}`).addTo(layer);
  L.marker(ll(p.drop), { icon: pinIcon("drop") }).bindPopup(`<strong>Drop</strong><br>${esc(p.drop.name)}`).addTo(layer);
  const vehicle = L.marker(p.current_pos, { icon: vehicleIcon(p.status), zIndexOffset: 1000 }).addTo(layer);
  trackLayers = { done, vehicle, pathRef: p.path };
  fitMap(map, p.path);
}

// Updates numbers + marker without rebuilding the page (runs every second)
function updateTrackLive(full) {
  if (currentPage() !== "track" || !trackedId) return;
  const p = packageById(trackedId);
  if (!p) return;
  if (p.status !== trackedStatus) { renderTrack(p.tracking_number); return; }
  if (full || (trackLayers && trackLayers.pathRef !== p.path)) drawTrackMap(p); // road route arrived
  const remainingKm = Math.max(0, p.distance_km * (1 - p.progress));
  const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  setText("trk-location", p.current_location);
  setText("trk-percent", `${Math.round(p.progress * 100)}%`);
  setText("trk-remaining", `${remainingKm.toFixed(1)} km of ${p.distance_km} km`);
  setText("trk-eta", isActive(p) ? (p.mode === "gps" ? "Following GPS" : formatDuration(p.demo_minutes * (1 - p.progress))) : p.status === "pending" ? "Starts after dispatch" : "-");
  setText("trk-real", isActive(p) || p.status === "pending" ? formatDuration(realHours(remainingKm) * 60) : "-");
  const bar = document.getElementById("trk-progress-bar");
  if (bar) bar.style.width = `${(p.progress * 100).toFixed(1)}%`;
  if (trackLayers) {
    trackLayers.vehicle.setLatLng(p.current_pos);
    trackLayers.done.setLatLngs(travelledPath(p.path, p.progress));
  }
}

// Shared timeline markup (Track page + Timeline page)
function timelineHTML(p) {
  const items = [...p.timeline].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time) || b.id - a.id);
  return `<ol class="timeline">${items.map((t, i) => `
      <li class="${i === 0 ? "latest" : ""}" style="--c:${STATUS_COLORS[t.status]}">
        <span class="tl-dot"><i class="fa-solid ${STATUSES[t.status].icon}"></i></span>
        <div class="tl-body">
          <div class="tl-head"><strong>${esc(t.description)}</strong>${statusBadge(t.status)}</div>
          <small><i class="fa-solid fa-location-dot"></i> ${esc(t.location)} &nbsp; <i class="fa-regular fa-clock"></i> ${formatDate(t.date)}, ${esc(t.time)}</small>
        </div>
      </li>`).join("")}</ol>`;
}

/* =========================================================================
   11. PACKAGE MANAGEMENT (CRUD)
   ========================================================================= */
function filteredPackages() {
  const q = $("#pkg-search").value.trim().toLowerCase();
  const status = $("#pkg-filter").value;
  const sort = $("#pkg-sort").value;
  let list = state.packages.filter(p =>
    (status === "all" || p.status === status) &&
    [p.tracking_number, p.sender, p.receiver, p.pickup.name, p.drop.name, p.current_location, p.owner_email || ""].join(" ").toLowerCase().includes(q));
  if (sort === "newest") list.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  if (sort === "oldest") list.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  if (sort === "eta") list.sort((a, b) => a.estimated_delivery.localeCompare(b.estimated_delivery));
  return list;
}

function renderPackages() {
  const filter = $("#pkg-filter");
  if (filter.options.length === 1) filter.innerHTML += Object.keys(STATUSES).map(s => `<option value="${s}">${STATUSES[s].label}</option>`).join("");
  const list = filteredPackages();
  $("#pkg-table").innerHTML = list.map(p => {
    const c = courierById(p.courier_id);
    return `<tr>
      <td><a href="#track/${esc(p.tracking_number)}" class="trk-link">${esc(p.tracking_number)}</a></td>
      <td>${esc(p.sender)}</td>
      <td>${esc(p.receiver)}<br><small class="muted nowrap">${esc(p.receiver_phone || "")}</small></td>
      <td>${esc(shortName(p.pickup.name).split(",")[0])} <i class="fa-solid fa-arrow-right muted"></i> ${esc(shortName(p.drop.name).split(",")[0])}<br><small class="muted">${p.distance_km} km</small></td>
      <td>${statusBadge(p.status)}</td>
      <td class="live-cell" data-loc="${p.id}">${esc(p.current_location)}</td>
      <td class="nowrap">${formatDate(p.estimated_delivery)}</td>
      <td>${c ? esc(c.name) : '<span class="muted">-</span>'}</td>
      <td>${p.owner_email ? `<small>${esc(p.owner_email)}</small>` : '<span class="muted">-</span>'}</td>
      <td class="right actions">
        ${p.status === "pending" ? `<button class="icon-btn sm" title="Dispatch (start live tracking)" data-dispatch="${p.id}"><i class="fa-solid fa-play"></i></button>` : ""}
        <button class="icon-btn sm" title="Update status" data-status="${p.id}"><i class="fa-solid fa-arrows-rotate"></i></button>
        <button class="icon-btn sm" title="Edit" data-edit="${p.id}"><i class="fa-solid fa-pen"></i></button>
        <button class="icon-btn sm danger" title="Delete" data-delete="${p.id}"><i class="fa-solid fa-trash"></i></button>
      </td></tr>`;
  }).join("") || `<tr><td colspan="10" class="empty">No packages match your search.</td></tr>`;
  $("#pkg-count").textContent = `Showing ${list.length} of ${state.packages.length} packages`;
}

function openPackageEditor(id) {
  const p = packageById(id);
  if (!p) return;
  $("#pkg-modal-title").textContent = `Edit package ${p.tracking_number}`;
  $("#pkg-id").value = p.id;
  $("#pkg-tracking").value = p.tracking_number;
  $("#pkg-weight").value = p.weight;
  $("#pkg-sender").value = p.sender;
  $("#pkg-receiver").value = p.receiver;
  $("#pkg-phone").value = p.receiver_phone || "";
  $("#pkg-status").innerHTML = Object.keys(STATUSES).map(s => `<option value="${s}" ${s === p.status ? "selected" : ""}>${STATUSES[s].label}</option>`).join("");
  $("#pkg-pickup").value = p.pickup.name;
  $("#pkg-drop").value = p.drop.name;
  $("#pkg-eta").value = p.estimated_delivery;
  fillCourierSelect($("#pkg-courier"), p.courier_id);
  fillRouteSelect($("#pkg-route"), p.route_id);
  $("#pkg-owner").value = p.owner_email || "";
  openModal("pkg-modal");
}

function savePackage(e) {
  e.preventDefault();
  const p = packageById($("#pkg-id").value);
  if (!p) return;
  p.sender = $("#pkg-sender").value.trim();
  p.receiver = $("#pkg-receiver").value.trim();
  p.receiver_phone = $("#pkg-phone").value.trim();
  p.weight = Number($("#pkg-weight").value) || p.weight;
  p.estimated_delivery = $("#pkg-eta").value || p.estimated_delivery;
  p.courier_id = $("#pkg-courier").value ? Number($("#pkg-courier").value) : null;
  p.route_id = $("#pkg-route").value ? Number($("#pkg-route").value) : null;
  p.owner_email = $("#pkg-owner").value.trim().toLowerCase() || null;
  const newStatus = $("#pkg-status").value;
  if (newStatus !== p.status) setStatus(p, newStatus, null, `Status changed to ${statusLabel(newStatus)} by admin`);
  saveState();
  closeModal("pkg-modal");
  toast(`${p.tracking_number} updated`, "success");
  refreshCurrentPage();
}

async function deletePackage(id) {
  const p = packageById(id);
  if (!p) return;
  if (!(await confirmDialog("Delete package?", `${p.tracking_number} for ${p.receiver} will be removed permanently.`))) return;
  state.packages = state.packages.filter(x => x.id !== p.id);
  saveState();
  toast(`${p.tracking_number} deleted`, "success");
  refreshCurrentPage();
}

function openStatusModal(id) {
  const p = packageById(id);
  $("#status-pkg-id").value = p.id;
  $("#status-modal-trk").textContent = p.tracking_number;
  $("#status-new").innerHTML = Object.keys(STATUSES).map(s => `<option value="${s}" ${s === p.status ? "selected" : ""}>${STATUSES[s].label}</option>`).join("");
  $("#status-location").value = p.current_location.replace(/^.* - /, "") || shortName(p.drop.name);
  $("#status-note").value = "";
  openModal("status-modal");
}

function saveStatusUpdate(e) {
  e.preventDefault();
  const p = packageById($("#status-pkg-id").value);
  const status = $("#status-new").value;
  const desc = $("#status-note").value.trim() || STATUSES[status].desc;
  if (status === p.status) addEvent(p, status, $("#status-location").value.trim(), desc);
  else setStatus(p, status, $("#status-location").value.trim(), desc);
  saveState();
  closeModal("status-modal");
  toast(`${p.tracking_number}: ${statusLabel(status)}`, "success");
  refreshCurrentPage();
}

/* =========================================================================
   12. DELIVERY ROUTES
   ========================================================================= */
const ROUTE_COLORS = ["#F59E0B", "#3B82F6", "#10B981", "#8B5CF6", "#EF4444", "#EC4899", "#14B8A6", "#F97316"];
const routeColor = r => ROUTE_COLORS[(r.id - 1) % ROUTE_COLORS.length];

// Road path for a route (cached in state.routeCache), falls back to straight lines
async function routePath(r) {
  const key = r.stops.join(">");
  if (state.routeCache[key]) return state.routeCache[key];
  const pts = r.stops.map(s => PLACES[s]).filter(Boolean);
  if (pts.length < 2) return { path: pts, km: 0, road: false };
  const road = await fetchRoadRoute(pts);
  const result = road ? { path: road.path, km: road.km, road: true }
    : { path: pts, km: Math.round(pathLength(pts) * 1.25), road: false };
  if (road) { state.routeCache[key] = result; saveState(); }
  return result;
}

async function renderRoutes() {
  $("#routes-grid").innerHTML = state.routes.map(r => {
    const c = courierById(r.assigned_courier);
    const pkgCount = state.packages.filter(p => p.route_id === r.id && p.status !== "delivered").length;
    const cached = state.routeCache[r.stops.join(">")];
    return `<div class="route-card card" style="--c:${routeColor(r)}">
      <div class="route-head">
        <h4><i class="fa-solid fa-route"></i> ${esc(r.name)}</h4>
        <span class="pill pill-${esc(r.status)}">${esc(r.status)}</span>
      </div>
      <div class="stops">${r.stops.map(s => `<span class="stop">${esc(s)}</span>`).join('<i class="fa-solid fa-chevron-right"></i>')}</div>
      <div class="route-meta">
        <span><i class="fa-solid fa-road"></i> ${cached ? cached.km + " km" : r.stops.length + " stops"}</span>
        <span><i class="fa-solid fa-box"></i> ${pkgCount} open package${pkgCount === 1 ? "" : "s"}</span>
      </div>
      <div class="route-foot">
        <label class="inline-label"><i class="fa-solid fa-motorcycle"></i>
          <select data-assign-route="${r.id}">${`<option value="">Unassigned</option>` + state.couriers.map(x => `<option value="${x.id}" ${c && c.id === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
        </label>
        <div>
          <button class="icon-btn sm" title="Show on map" data-focus-route="${r.id}"><i class="fa-solid fa-eye"></i></button>
          <button class="icon-btn sm" title="Edit" data-edit-route="${r.id}"><i class="fa-solid fa-pen"></i></button>
          <button class="icon-btn sm danger" title="Delete" data-delete-route="${r.id}"><i class="fa-solid fa-trash"></i></button>
        </div>
      </div>
    </div>`;
  }).join("") || `<div class="empty-state card"><p>No routes yet. Add your first route.</p></div>`;

  $("#routes-legend").innerHTML = state.routes.map(r => `<li><i class="dot" style="background:${routeColor(r)}"></i>${esc(r.name.split(" - ")[0])}</li>`).join("");

  const map = getMap("routes-map");
  if (!map) return;
  const layer = mapLayers["routes-map"];
  layer.clearLayers();
  const all = [];
  for (const r of state.routes) {
    const res = await routePath(r);
    if (currentPage() !== "routes") return; // user navigated away while loading
    if (res.path.length) {
      const line = L.polyline(res.path, { color: routeColor(r), weight: 5, opacity: 0.8, dashArray: r.status === "planned" ? "8 8" : null })
        .bindTooltip(esc(r.name)).addTo(layer);
      line.routeId = r.id;
      all.push(...res.path);
    }
    r.stops.forEach((s, i) => {
      if (PLACES[s]) L.circleMarker(PLACES[s], { radius: 6, color: "#fff", weight: 2, fillColor: routeColor(r), fillOpacity: 1 })
        .bindTooltip(`${i + 1}. ${esc(s)}`).addTo(layer);
    });
  }
  fitMap(map, all, { padding: [20, 20] });
}

let editingStops = [];
function openRouteEditor(id) {
  const r = routeById(id);
  $("#route-modal-title").textContent = r ? "Edit route" : "Add route";
  $("#route-id").value = r ? r.id : "";
  $("#route-name").value = r ? r.name : "";
  $("#route-status").value = r ? r.status : "planned";
  fillCourierSelect($("#route-courier"), r ? r.assigned_courier : "");
  editingStops = r ? [...r.stops] : [];
  drawStopChips();
  openModal("route-modal");
}
function drawStopChips() {
  $("#route-stops").innerHTML = Object.keys(PLACES).sort().map(name => {
    const idx = editingStops.indexOf(name);
    return `<button type="button" class="chip ${idx >= 0 ? "selected" : ""}" data-stop="${esc(name)}">${idx >= 0 ? `<b>${idx + 1}</b> ` : ""}${esc(name)}</button>`;
  }).join("");
  $("#route-stops-order").textContent = editingStops.length ? editingStops.join(" → ") : "No stops selected";
}
function saveRoute(e) {
  e.preventDefault();
  if (editingStops.length < 2) { toast("Select at least 2 stops", "warning"); return; }
  const id = Number($("#route-id").value);
  const data = {
    name: $("#route-name").value.trim(),
    stops: [...editingStops],
    assigned_courier: $("#route-courier").value ? Number($("#route-courier").value) : null,
    status: $("#route-status").value
  };
  if (id) Object.assign(routeById(id), data);
  else state.routes.push({ id: nextId(state.routes), ...data });
  syncCourierRoute(id || state.routes[state.routes.length - 1].id, data.assigned_courier);
  saveState();
  closeModal("route-modal");
  toast(`Route "${data.name}" saved`, "success");
  renderRoutes();
}
// Keep route.assigned_courier and courier.assigned_route consistent
function syncCourierRoute(routeId, courierId) {
  state.couriers.forEach(c => { if (c.assigned_route === routeId && c.id !== courierId) c.assigned_route = null; });
  const r = routeById(routeId);
  if (r) r.assigned_courier = courierId;
  const c = courierById(courierId);
  if (c) {
    state.routes.forEach(x => { if (x.id !== routeId && x.assigned_courier === c.id) x.assigned_courier = null; });
    c.assigned_route = routeId;
  }
}
async function deleteRoute(id) {
  const r = routeById(id);
  if (!(await confirmDialog("Delete route?", `"${r.name}" will be removed. Packages on it keep their data.`))) return;
  state.routes = state.routes.filter(x => x.id !== r.id);
  state.couriers.forEach(c => { if (c.assigned_route === r.id) c.assigned_route = null; });
  state.packages.forEach(p => { if (p.route_id === r.id) p.route_id = null; });
  saveState();
  toast("Route deleted", "success");
  renderRoutes();
}

/* =========================================================================
   13. COURIER MANAGEMENT
   ========================================================================= */
// Courier position: follows their moving package, otherwise their base city
function courierPosition(c) {
  const active = state.packages.find(p => p.courier_id === c.id && isActive(p));
  if (active) return { pos: active.current_pos, text: active.current_location, pkg: active };
  const base = PLACES[c.base] || [22.5, 79];
  return { pos: base, text: `At base - ${c.base}`, pkg: null };
}

function renderCouriers() {
  const q = $("#courier-search").value.trim().toLowerCase();
  const f = $("#courier-filter").value;
  const list = state.couriers.filter(c => (f === "all" || c.status === f) &&
    [c.name, c.vehicle, c.contact, c.base].join(" ").toLowerCase().includes(q));
  const assignable = state.packages.filter(p => p.status === "pending");
  $("#couriers-grid").innerHTML = list.map(c => {
    const mine = state.packages.filter(p => p.courier_id === c.id);
    const active = mine.filter(isActive).length, delivered = mine.filter(p => p.status === "delivered").length;
    const where = courierPosition(c);
    const r = routeById(c.assigned_route);
    return `<div class="courier-card card">
      <div class="courier-top">
        <span class="avatar lg">${esc(c.name.split(" ").map(n => n[0]).join("").slice(0, 2))}</span>
        <div><h4>${esc(c.name)}</h4><span class="pill pill-${esc(c.status)}">${esc(c.status.replace("-", " "))}</span></div>
        <span class="rating"><i class="fa-solid fa-star"></i> ${Number(c.rating).toFixed(1)}</span>
      </div>
      <ul class="info-list compact">
        <li><span><i class="fa-solid fa-phone"></i> Contact</span><strong>${esc(c.contact)}</strong></li>
        <li><span><i class="fa-solid fa-truck"></i> Vehicle</span><strong>${esc(c.vehicle)} (${esc(c.vehicle_type)})</strong></li>
        <li><span><i class="fa-solid fa-route"></i> Route</span><strong>${r ? esc(r.name.split(" - ")[0]) : "None"}</strong></li>
        <li><span><i class="fa-solid fa-location-crosshairs"></i> Location</span><strong data-courier-loc="${c.id}">${esc(where.text)}</strong></li>
        <li><span><i class="fa-solid fa-box"></i> Deliveries</span><strong>${active} active &middot; ${delivered} delivered</strong></li>
      </ul>
      <div class="courier-assign">
        <select data-assign-pkg="${c.id}" aria-label="Assign a pending package">
          <option value="">Assign a pending package...</option>
          ${assignable.map(p => `<option value="${p.id}">${esc(p.tracking_number)} - ${esc(shortName(p.drop.name).split(",")[0])}</option>`).join("")}
        </select>
      </div>
      <div class="btn-row">
        <button class="btn btn-outline sm" data-locate="${c.id}"><i class="fa-solid fa-location-crosshairs"></i> Locate</button>
        <button class="icon-btn sm" title="Edit" data-edit-courier="${c.id}"><i class="fa-solid fa-pen"></i></button>
        <button class="icon-btn sm danger" title="Delete" data-delete-courier="${c.id}"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>`;
  }).join("") || `<div class="empty-state card"><p>No couriers found.</p></div>`;
  drawCouriersMap(true);
}

const courierMarkers = {};
function drawCouriersMap(full) {
  // Update location text on cards every tick
  state.couriers.forEach(c => {
    const el = document.querySelector(`[data-courier-loc="${c.id}"]`);
    if (el) el.textContent = courierPosition(c).text;
  });
  const map = getMap("couriers-map");
  if (!map) return;
  const layer = mapLayers["couriers-map"];
  if (full) {
    layer.clearLayers();
    state.couriers.forEach(c => {
      const w = courierPosition(c);
      courierMarkers[c.id] = L.marker(w.pos, { icon: vehicleIcon(w.pkg ? w.pkg.status : "pending", c.name.split(" ")[0]) })
        .bindPopup(`<strong>${esc(c.name)}</strong><br>${esc(c.vehicle)}<br>${esc(w.text)}`).addTo(layer);
    });
    const pts = state.couriers.map(c => courierPosition(c).pos);
    fitMap(map, pts, { padding: [30, 30], maxZoom: 8 });
  } else {
    state.couriers.forEach(c => {
      const m = courierMarkers[c.id];
      if (m) { const w = courierPosition(c); m.setLatLng(w.pos); m.setPopupContent(`<strong>${esc(c.name)}</strong><br>${esc(c.vehicle)}<br>${esc(w.text)}`); }
    });
  }
}

function openCourierEditor(id) {
  const c = courierById(id);
  $("#courier-modal-title").textContent = c ? "Edit courier" : "Add courier";
  $("#courier-id").value = c ? c.id : "";
  $("#courier-name").value = c ? c.name : "";
  $("#courier-contact").value = c ? c.contact : "";
  $("#courier-vehicle").value = c ? c.vehicle : "";
  $("#courier-vtype").value = c ? c.vehicle_type : "Bike";
  $("#courier-location").innerHTML = Object.keys(PLACES).sort().map(n => `<option ${c && c.base === n ? "selected" : ""}>${n}</option>`).join("");
  fillRouteSelect($("#courier-route"), c ? c.assigned_route : "");
  $("#courier-status").value = c ? c.status : "active";
  $("#courier-rating").value = c ? c.rating : 4.5;
  openModal("courier-modal");
}
function saveCourier(e) {
  e.preventDefault();
  const id = Number($("#courier-id").value);
  const data = {
    name: $("#courier-name").value.trim(),
    contact: $("#courier-contact").value.trim(),
    vehicle: $("#courier-vehicle").value.trim().toUpperCase(),
    vehicle_type: $("#courier-vtype").value,
    base: $("#courier-location").value,
    status: $("#courier-status").value,
    rating: Math.min(5, Math.max(1, Number($("#courier-rating").value) || 4.5))
  };
  const routeId = $("#courier-route").value ? Number($("#courier-route").value) : null;
  let courier;
  if (id) { courier = courierById(id); Object.assign(courier, data); }
  else { courier = { id: nextId(state.couriers), assigned_route: null, ...data }; state.couriers.push(courier); }
  if (routeId) syncCourierRoute(routeId, courier.id);
  else { state.routes.forEach(r => { if (r.assigned_courier === courier.id) r.assigned_courier = null; }); courier.assigned_route = null; }
  saveState();
  closeModal("courier-modal");
  toast(`Courier ${data.name} saved`, "success");
  renderCouriers();
}
async function deleteCourier(id) {
  const c = courierById(id);
  if (!(await confirmDialog("Delete courier?", `${c.name} will be removed and unassigned from packages and routes.`))) return;
  state.couriers = state.couriers.filter(x => x.id !== c.id);
  state.packages.forEach(p => { if (p.courier_id === c.id) p.courier_id = null; });
  state.routes.forEach(r => { if (r.assigned_courier === c.id) r.assigned_courier = null; });
  saveState();
  toast("Courier deleted", "success");
  renderCouriers();
}

/* =========================================================================
   14. DELIVERY TIMELINE
   ========================================================================= */
function renderTimeline() {
  const sel = $("#timeline-select");
  const current = Number(sel.value) || (state.packages.find(isActive) || state.packages[0] || {}).id;
  sel.innerHTML = state.packages.map(p => `<option value="${p.id}" ${p.id === current ? "selected" : ""}>${esc(p.tracking_number)} - ${esc(p.receiver)}</option>`).join("");
  $("#tl-status").innerHTML = Object.keys(STATUSES).map(s => `<option value="${s}">${STATUSES[s].label}</option>`).join("");
  const p = packageById(sel.value);
  if (!p) { $("#timeline-view").innerHTML = `<p class="empty">No packages yet.</p>`; $("#timeline-summary").innerHTML = ""; return; }
  $("#tl-status").value = p.status;
  $("#timeline-summary").innerHTML = `
    <div class="tl-summary">
      <div><small>Status</small>${statusBadge(p.status)}</div>
      <div><small>Route</small><strong>${esc(shortName(p.pickup.name).split(",")[0])} → ${esc(shortName(p.drop.name).split(",")[0])}</strong></div>
      <div><small>Updates</small><strong>${p.timeline.length}</strong></div>
      <div><small>ETA</small><strong>${formatDate(p.estimated_delivery)}</strong></div>
      <a class="btn btn-outline sm" href="#track/${esc(p.tracking_number)}"><i class="fa-solid fa-map-location-dot"></i> Live map</a>
    </div>`;
  $("#timeline-view").innerHTML = timelineHTML(p);
}

function addTimelineUpdate(e) {
  e.preventDefault();
  const p = packageById($("#timeline-select").value);
  const status = $("#tl-status").value, loc = $("#tl-location").value.trim();
  const desc = $("#tl-desc").value.trim() || STATUSES[status].desc;
  if (status === p.status) {
    addEvent(p, status, loc, desc);
    notify(status, "Update", `${p.tracking_number} - ${desc}`, p.owner_email || null);
    saveState();
  } else setStatus(p, status, loc, desc);
  $("#timeline-form").reset();
  toast("Timeline updated and customer notified", "success");
  renderTimeline();
}

/* =========================================================================
   15. NOTIFICATIONS (simulated)
   ========================================================================= */
let notifFilter = "all";
function getPrefs() { return Object.assign({ toast: true, sound: false }, JSON.parse(localStorage.getItem(KEYS.prefs) || "{}")); }

let lastUnread = null;
function updateBadges() {
  const unread = visibleNotifications().filter(n => !n.read).length;
  if (lastUnread !== null && unread > lastUnread) {
    replayClass($("#bell-btn i"), "bell-ring");
    replayClass($("#bell-badge"), "badge-pop");
  }
  lastUnread = unread;
  [$("#bell-badge"), $("#nav-notif-badge")].forEach(b => { b.textContent = unread; b.style.display = unread ? "" : "none"; });
  $("#bell-list").innerHTML = visibleNotifications().slice(0, 5).map(n => notifItem(n, true)).join("") || `<li class="empty">You're all caught up</li>`;
}

function notifItem(n, compact) {
  const status = STATUSES[n.type] ? n.type : "in-transit";
  return `<li class="notif ${n.read ? "" : "unread"}" data-notif="${n.id}">
      <span class="activity-icon" style="--c:${STATUS_COLORS[status]}"><i class="fa-solid ${STATUSES[status].icon}"></i></span>
      <div class="notif-body"><strong>${esc(n.title)}</strong><p>${esc(n.message)}</p><small>${esc(n.time)}</small></div>
      ${compact ? "" : `<button class="icon-btn sm" title="Delete" data-del-notif="${n.id}"><i class="fa-solid fa-xmark"></i></button>`}
    </li>`;
}

function renderNotifications() {
  $$("#notif-tabs .tab").forEach(t => t.classList.toggle("active", t.dataset.filter === notifFilter));
  const list = visibleNotifications().filter(n => notifFilter === "all" || (notifFilter === "unread" ? !n.read : n.type === notifFilter));
  $("#notif-list").innerHTML = list.map(n => notifItem(n, false)).join("") || `<li class="empty">No notifications here.</li>`;
  const sel = $("#notif-package"), keep = sel.value;
  sel.innerHTML = visiblePackages().map(p => `<option value="${p.id}">${esc(p.tracking_number)} - ${esc(p.receiver)}</option>`).join("");
  if (keep) sel.value = keep;
  const prefs = getPrefs();
  $$("#notif-prefs input").forEach(i => { i.checked = !!prefs[i.dataset.pref]; });
  updateBadges();
}

function sendManualNotification(e) {
  e.preventDefault();
  const p = packageById($("#notif-package").value);
  const channel = $("#notif-channel").value;
  const msg = $("#notif-message").value.trim() ||
    `Hi ${p.receiver}, your package ${p.tracking_number} is ${statusLabel(p.status).toLowerCase()}. Current location: ${p.current_location}.`;
  notify(p.status, `${channel} sent to ${p.receiver}`, msg, p.owner_email || null);
  saveState();
  $("#notif-message").value = "";
  renderNotifications();
}

/* =========================================================================
   16. REPORTS & EXPORT
   ========================================================================= */
function reportPackages() {
  const from = $("#rep-from").value, to = $("#rep-to").value;
  return state.packages.filter(p => (!from || p.created_at >= from) && (!to || p.created_at <= to));
}

function hbars(el, rows) {
  const max = Math.max(1, ...rows.map(r => r.value));
  el.innerHTML = rows.map(r => `
    <div class="hbar"><span class="hbar-label">${esc(r.label)}</span>
      <div class="hbar-track"><div class="hbar-fill" style="width:${(r.value / max) * 100}%;background:${r.color || "var(--primary)"}"></div></div>
      <strong>${r.value}</strong></div>`).join("") || `<p class="empty">No data for this period.</p>`;
}

function renderReports() {
  const list = reportPackages();
  const counts = countByStatus(list);
  const closed = counts.delivered + counts.failed;
  const success = closed ? Math.round((counts.delivered / closed) * 100) : 0;
  // Average delivery time = first event to delivered event (days)
  const durations = list.filter(p => p.status === "delivered").map(p => {
    const first = p.timeline[0], last = p.timeline.filter(t => t.status === "delivered").slice(-1)[0];
    return first && last ? (new Date(`${last.date}T${last.time}`) - new Date(`${first.date}T${first.time}`)) / 3600000 : null;
  }).filter(v => v !== null);
  const avgHours = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
  const onTime = list.filter(p => p.status === "delivered").filter(p => {
    const d = p.timeline.filter(t => t.status === "delivered").slice(-1)[0];
    return d && d.date <= p.estimated_delivery;
  }).length;
  const onTimeRate = counts.delivered ? Math.round((onTime / counts.delivered) * 100) : 0;
  const avgRating = state.feedback.length ? (state.feedback.reduce((a, f) => a + f.rating, 0) / state.feedback.length).toFixed(1) : "-";
  const totalKm = Math.round(list.reduce((a, p) => a + (p.distance_km || 0), 0));

  const from = $("#rep-from").value, to = $("#rep-to").value;
  $("#rep-period").textContent = `Period: ${from ? formatDate(from) : "All time"} - ${to ? formatDate(to) : "Today"} · Generated ${new Date().toLocaleString("en-IN")}`;

  $("#rep-kpis").innerHTML =
    statCard("Packages", list.length, "fa-boxes-stacked", "#F59E0B", `${totalKm.toLocaleString("en-IN")} km total`) +
    statCard("Success rate", success + "%", "fa-bullseye", "#10B981", `${counts.delivered} delivered / ${counts.failed} failed`) +
    statCard("On-time delivery", onTimeRate + "%", "fa-calendar-check", "#3B82F6", "Delivered on/before ETA") +
    statCard("Avg. delivery time", avgHours ? formatDuration(avgHours * 60) : "-", "fa-stopwatch", "#8B5CF6", "Order to doorstep") +
    statCard("Active now", counts["in-transit"] + counts["out-for-delivery"], "fa-truck-fast", "#F97316", "Moving live") +
    statCard("Customer rating", avgRating, "fa-star", "#EAB308", `${state.feedback.length} reviews`);

  hbars($("#rep-status-chart"), Object.keys(STATUSES).map(s => ({ label: STATUSES[s].label, value: counts[s], color: STATUS_COLORS[s] })));
  const byCity = {};
  list.forEach(p => { const c = shortName(p.drop.name).split(",")[0]; byCity[c] = (byCity[c] || 0) + 1; });
  hbars($("#rep-city-chart"), Object.entries(byCity).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ label, value })));

  $("#rep-courier-table").innerHTML = state.couriers.map(c => {
    const mine = list.filter(p => p.courier_id === c.id);
    const d = mine.filter(p => p.status === "delivered").length, f = mine.filter(p => p.status === "failed").length;
    const prog = mine.filter(p => isActive(p) || p.status === "pending").length;
    const rate = d + f ? Math.round((d / (d + f)) * 100) : null;
    return `<tr><td><strong>${esc(c.name)}</strong></td><td>${esc(c.vehicle_type)}</td><td>${mine.length}</td><td>${d}</td><td>${f}</td><td>${prog}</td>
      <td>${rate === null ? "-" : `<div class="mini-bar"><div style="width:${rate}%"></div></div> ${rate}%`}</td>
      <td><i class="fa-solid fa-star star"></i> ${Number(c.rating).toFixed(1)}</td></tr>`;
  }).join("");
}

function exportPackagesCSV(list, filename) {
  const rows = [["Tracking Number", "Sender", "Receiver", "Phone", "Pickup", "Drop", "Distance (km)", "Status", "Current Location", "Progress %", "Estimated Delivery", "Courier", "Created"]];
  list.forEach(p => rows.push([p.tracking_number, p.sender, p.receiver, p.receiver_phone, p.pickup.name, p.drop.name, p.distance_km,
    statusLabel(p.status), p.current_location, Math.round(p.progress * 100), p.estimated_delivery, (courierById(p.courier_id) || {}).name || "", p.created_at]));
  downloadCSV(filename, rows);
  toast(`Exported ${list.length} packages`, "success");
}

/* =========================================================================
   17. CUSTOMER FEEDBACK
   ========================================================================= */
let fbRating = 0;
function paintStars(v) { $$("#fb-stars button").forEach(b => b.classList.toggle("on", Number(b.dataset.v) <= v)); }

function renderFeedback() {
  const delivered = visiblePackages().filter(p => p.status === "delivered");
  $("#fb-package").innerHTML = delivered.length
    ? delivered.map(p => `<option value="${esc(p.tracking_number)}">${esc(p.tracking_number)} - ${esc(p.receiver)}</option>`).join("")
    : `<option value="">No delivered packages yet</option>`;
  paintStars(fbRating);
  const avg = state.feedback.length ? state.feedback.reduce((a, f) => a + f.rating, 0) / state.feedback.length : 0;
  $("#fb-summary").innerHTML = state.feedback.length ? `<i class="fa-solid fa-star star"></i> ${avg.toFixed(1)} / 5 &middot; ${state.feedback.length} reviews` : "";
  $("#fb-list").innerHTML = [...state.feedback].reverse().map(f => `
    <li>
      <div class="fb-head"><span class="avatar">${esc(f.name[0] || "?")}</span><div><strong>${esc(f.name)}</strong><small>${esc(f.tracking_number)} &middot; ${formatDate(f.date)}</small></div>
      <span class="stars">${"<i class='fa-solid fa-star'></i>".repeat(f.rating)}${"<i class='fa-regular fa-star'></i>".repeat(5 - f.rating)}</span></div>
      <p>${esc(f.comment)}</p>
    </li>`).join("") || `<li class="empty">No feedback yet.</li>`;
}

function submitFeedback(e) {
  e.preventDefault();
  const trk = $("#fb-package").value;
  if (!trk) { toast("Only delivered packages can be reviewed", "warning"); return; }
  if (!fbRating) { toast("Please choose a star rating", "warning"); return; }
  const p = packageByTracking(trk);
  state.feedback.push({ id: nextId(state.feedback), tracking_number: trk, name: p.receiver, rating: fbRating, comment: $("#fb-comment").value.trim(), date: todayISO() });
  saveState();
  fbRating = 0;
  $("#feedback-form").reset();
  toast("Thank you for your feedback!", "success");
  renderFeedback();
}

/* =========================================================================
   18. TOP BAR – theme, live toggle, bell, user menu
   ========================================================================= */
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  $("#theme-toggle i").className = theme === "dark" ? "fa-solid fa-sun" : "fa-solid fa-moon";
  Object.values(maps).forEach(m => m._outline && m._outline.setStyle(outlineStyle()));
}

function toggleDropdown(menuId) {
  const menu = document.getElementById(menuId);
  const open = !menu.classList.contains("open");
  $$(".dropdown-menu").forEach(m => m.classList.remove("open"));
  if (open) menu.classList.add("open");
}

/* =========================================================================
   19. INIT – wire up all events
   ========================================================================= */
function bindEvents() {
  // Navigation
  window.addEventListener("hashchange", showPage);
  $("#hamburger").addEventListener("click", openSidebar);
  $("#sidebar-overlay").addEventListener("click", closeSidebar);

  // Quick track forms (top bar + dashboard + track page)
  const goTrack = value => { if (value.trim()) location.hash = `#track/${value.trim().toUpperCase()}`; };
  $("#top-search").addEventListener("submit", e => { e.preventDefault(); goTrack($("#top-search-input").value); $("#top-search-input").value = ""; });
  $("#dash-track-form").addEventListener("submit", e => { e.preventDefault(); goTrack($("#dash-track-input").value); });
  $("#track-form").addEventListener("submit", e => { e.preventDefault(); goTrack($("#track-input").value); });
  $("#track-samples").addEventListener("click", e => { const b = e.target.closest("[data-trk]"); if (b) goTrack(b.dataset.trk); });

  // My deliveries tabs
  $("#md-tabs").addEventListener("click", e => { const t = e.target.closest(".tab"); if (t) { mdFilter = t.dataset.filter; renderMyDeliveries(); } });

  // Book delivery
  $$("[data-geo]").forEach(b => b.addEventListener("click", () => searchLocation(b.dataset.geo)));
  ["pickup", "drop"].forEach(w => $(`#${w}-input`).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); searchLocation(w); } }));
  $("#pickup-gps").addEventListener("click", () => {
    if (!navigator.geolocation) { toast("Geolocation not supported", "error"); return; }
    toast("Getting your location...");
    navigator.geolocation.getCurrentPosition(async pos => {
      const { latitude: lat, longitude: lng } = pos.coords;
      setBookingPoint("pickup", { name: await reverseGeocode(lat, lng), lat, lng });
    }, err => toast("Location permission denied: " + err.message, "error"), { enableHighAccuracy: true, timeout: 10000 });
  });
  $("#book-form").addEventListener("submit", submitBooking);

  // Packages
  ["#pkg-search", "#pkg-filter", "#pkg-sort"].forEach(s => $(s).addEventListener("input", renderPackages));
  $("#pkg-add").addEventListener("click", () => { location.hash = "#book"; });
  $("#pkg-export").addEventListener("click", () => exportPackagesCSV(filteredPackages(), `trackpro-packages-${todayISO()}.csv`));
  $("#pkg-table").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.edit) openPackageEditor(b.dataset.edit);
    if (b.dataset.delete) deletePackage(b.dataset.delete);
    if (b.dataset.status) openStatusModal(b.dataset.status);
    if (b.dataset.dispatch) { dispatchPackage(packageById(b.dataset.dispatch)); renderPackages(); }
  });
  $("#pkg-form").addEventListener("submit", savePackage);
  $("#status-form").addEventListener("submit", saveStatusUpdate);

  // Routes
  $("#route-add").addEventListener("click", () => openRouteEditor(null));
  $("#route-form").addEventListener("submit", saveRoute);
  $("#route-stops").addEventListener("click", e => {
    const chip = e.target.closest("[data-stop]");
    if (!chip) return;
    const name = chip.dataset.stop, i = editingStops.indexOf(name);
    i >= 0 ? editingStops.splice(i, 1) : editingStops.push(name);
    drawStopChips();
  });
  $("#routes-grid").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.editRoute) openRouteEditor(Number(b.dataset.editRoute));
    if (b.dataset.deleteRoute) deleteRoute(Number(b.dataset.deleteRoute));
    if (b.dataset.focusRoute && maps["routes-map"]) {
      mapLayers["routes-map"].eachLayer(l => { if (l.routeId === Number(b.dataset.focusRoute)) { maps["routes-map"].fitBounds(l.getBounds(), { padding: [30, 30] }); l.openTooltip(); } });
      $("#routes-map").scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });
  $("#routes-grid").addEventListener("change", e => {
    const sel = e.target.closest("[data-assign-route]");
    if (!sel) return;
    syncCourierRoute(Number(sel.dataset.assignRoute), sel.value ? Number(sel.value) : null);
    saveState();
    toast("Courier assigned to route", "success");
  });

  // Couriers
  ["#courier-search", "#courier-filter"].forEach(s => $(s).addEventListener("input", renderCouriers));
  $("#courier-add").addEventListener("click", () => openCourierEditor(null));
  $("#courier-form").addEventListener("submit", saveCourier);
  $("#couriers-grid").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.editCourier) openCourierEditor(Number(b.dataset.editCourier));
    if (b.dataset.deleteCourier) deleteCourier(Number(b.dataset.deleteCourier));
    if (b.dataset.locate && maps["couriers-map"]) {
      const m = courierMarkers[b.dataset.locate];
      if (m) { maps["couriers-map"].setView(m.getLatLng(), 10); m.openPopup(); $("#couriers-map").scrollIntoView({ behavior: "smooth", block: "center" }); }
    }
  });
  $("#couriers-grid").addEventListener("change", e => {
    const sel = e.target.closest("[data-assign-pkg]");
    if (!sel || !sel.value) return;
    const p = packageById(sel.value), c = courierById(sel.dataset.assignPkg);
    p.courier_id = c.id;
    addEvent(p, p.status, shortName(p.pickup.name), `Assigned to courier ${c.name}`);
    saveState();
    toast(`${p.tracking_number} assigned to ${c.name}`, "success");
    renderCouriers();
  });

  // Timeline
  $("#timeline-select").addEventListener("change", renderTimeline);
  $("#timeline-form").addEventListener("submit", addTimelineUpdate);

  // Notifications
  $("#notif-tabs").addEventListener("click", e => { const t = e.target.closest(".tab"); if (t) { notifFilter = t.dataset.filter; renderNotifications(); } });
  $("#notif-mark-all").addEventListener("click", () => { visibleNotifications().forEach(n => { n.read = true; }); saveState(); renderNotifications(); });
  $("#notif-clear").addEventListener("click", async () => {
    if (await confirmDialog("Clear all notifications?", "This removes every notification you can see.", "Clear")) {
      const mine = new Set(visibleNotifications());
      state.notifications = state.notifications.filter(n => !mine.has(n)); saveState(); renderNotifications();
    }
  });
  $("#notif-list").addEventListener("click", e => {
    const del = e.target.closest("[data-del-notif]");
    if (del) { state.notifications = state.notifications.filter(n => n.id !== Number(del.dataset.delNotif)); saveState(); renderNotifications(); return; }
    const item = e.target.closest("[data-notif]");
    if (item) { const n = state.notifications.find(x => x.id === Number(item.dataset.notif)); n.read = true; saveState(); renderNotifications(); }
  });
  $("#notif-form").addEventListener("submit", sendManualNotification);
  $("#notif-prefs").addEventListener("change", e => {
    const prefs = getPrefs();
    prefs[e.target.dataset.pref] = e.target.checked;
    localStorage.setItem(KEYS.prefs, JSON.stringify(prefs));
  });

  // Reports
  ["#rep-from", "#rep-to"].forEach(s => $(s).addEventListener("change", renderReports));
  $("#rep-reset").addEventListener("click", () => { $("#rep-from").value = ""; $("#rep-to").value = ""; renderReports(); });
  $("#rep-csv").addEventListener("click", () => exportPackagesCSV(reportPackages(), `trackpro-report-${todayISO()}.csv`));
  $("#rep-pdf").addEventListener("click", () => window.print()); // print stylesheet -> "Save as PDF"

  // Feedback
  $("#fb-stars").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { fbRating = Number(b.dataset.v); paintStars(fbRating); } });
  $("#feedback-form").addEventListener("submit", submitFeedback);

  // Top bar
  $("#theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    localStorage.setItem(KEYS.theme, next);
    applyTheme(next);
  });
  $("#live-toggle").addEventListener("change", e => {
    localStorage.setItem(KEYS.live, e.target.checked ? "on" : "off");
    toast(e.target.checked ? "Live map updates on" : "Live map updates paused (deliveries keep moving)", e.target.checked ? "success" : "warning");
    if (e.target.checked) refreshCurrentPage();
  });
  $("#bell-btn").addEventListener("click", e => { e.stopPropagation(); toggleDropdown("bell-menu"); });
  $("#user-btn").addEventListener("click", e => { e.stopPropagation(); toggleDropdown("user-menu"); });
  $("#bell-mark-read").addEventListener("click", () => { visibleNotifications().forEach(n => { n.read = true; }); saveState(); updateBadges(); if (currentPage() === "notifications") renderNotifications(); });
  document.addEventListener("click", e => { if (!e.target.closest(".dropdown")) $$(".dropdown-menu").forEach(m => m.classList.remove("open")); });
  $("#logout-btn").addEventListener("click", () => {
    stopGpsSharing(true);
    $$(".dropdown-menu").forEach(m => m.classList.remove("open"));
    session = null;
    document.body.classList.remove("role-customer");
    Auth.signOut();
    history.replaceState(null, "", location.pathname);
    toast("You have been signed out");
  });
  $("#reset-data-btn").addEventListener("click", async () => {
    if (!(await confirmDialog("Reset demo data?", "All packages, couriers, routes and notifications go back to the original sample data.", "Reset"))) return;
    stopGpsSharing(true);
    state = createSeedState();
    saveState();
    roadTried.clear();
    toast("Demo data restored", "success");
    refreshCurrentPage();
    state.packages.filter(isActive).forEach(upgradeToRoad);
  });
}

function updateLiveUI() {
  if (!session) return;
  refreshMaps(false);
  if (currentPage() === "my-deliveries") {
    $$("#md-list [data-md]").forEach(card => {
      const p = packageById(card.dataset.md);
      if (!p) return;
      card.querySelector(".md-loc").textContent = p.current_location;
      card.querySelector(".progress-fill").style.width = `${(p.progress * 100).toFixed(1)}%`;
      card.querySelector(".md-pct").textContent = `${Math.round(p.progress * 100)}%`;
    });
  }
  if (currentPage() === "packages") {
    $$("#pkg-table [data-loc]").forEach(td => { const p = packageById(td.dataset.loc); if (p) td.textContent = p.current_location; });
  }
}

// Runs after a successful login (or when a saved session is found)
function onSignedIn(user) {
  session = user;
  document.body.classList.toggle("role-customer", !isAdmin());
  $("#user-name").textContent = session.name.split(" ")[0];
  $("#user-avatar").textContent = session.name[0].toUpperCase();
  $("#user-menu-name").textContent = session.name;
  $("#user-menu-email").textContent = `${session.email} · ${isAdmin() ? "Admin" : "Customer"}`;
  showPage();
  updateBadges();
}

function init() {
  applyTheme(localStorage.getItem(KEYS.theme) || "light");
  $("#live-toggle").checked = liveEnabled();
  $("#year").textContent = new Date().getFullYear();
  if (!HOSTED) state = loadState();
  // Older saved data without coordinates -> start fresh
  if (!HOSTED && !state.packages.every(p => p.pickup && p.drop && p.path)) state = createSeedState();
  state.routeCache = state.routeCache || {};
  if (HOSTED) {
    document.body.classList.add("hosted");
    ["pickup", "drop"].forEach(w => { $(`#${w}-input`).placeholder = "Type a city, e.g. Chennai, Pune, Kochi"; });
    CloudStore.connect();
  }
  bindEvents();
  state.packages.forEach(p => preparePackageGeo(p));
  tick();      // catch up on time that passed while the app was closed
  saveState();
  setInterval(tick, 1000);
  Auth.init(onSignedIn); // shows the login screen, or signs straight in with a saved session
  document.body.classList.add("auth-ready");
  // Load real road routes for packages that are moving right now
  if (!HOSTED) state.packages.filter(isActive).forEach((p, i) => setTimeout(() => upgradeToRoad(p), i * 400));
}

document.addEventListener("DOMContentLoaded", init);
