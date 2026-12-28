// PUENTE TEMPORAL ComidaCerca ⇄ Control Delivery
// Mientras ComidaCerca no tenga repartidores propios, cada pedido de la tienda llega también a la central de
// Control Delivery (CD) y los dos sistemas se mantienen con el mismo estado hasta la entrega.
//
// · No mezcla bases de datos: CD solo se toca por su API (con un usuario de central propio) y la relación
//   «pedido de ComidaCerca ↔ pedido de CD» vive en un archivo aparte (puente_enlaces.json).
// · Se avanza desde cualquiera de los dos lados: lo que cambie en uno (cocina, preparando, listo, en camino,
//   entregado, cancelado) se copia al otro. Si los dos cambian a la vez, gana el paso más avanzado.
// · El cliente ve en su seguimiento de ComidaCerca el estado, el repartidor de CD y dónde va.
//
// Configuración: ~/.comidacerca/puente.json (o la variable PUENTE_FILE)
//   { "activo": true, "cd_url": "https://qwertyresto.xyz/servidor", "usuario": "comidacerca", "clave": "…",
//     "cocinas": { "1": "norte", "2": "fuencarral", "3": "alcorcon" }, "desde": "2026-12-27 00:30:00" }
//   «cocinas»: id de cocina de ComidaCerca → id de cocina de CD (si falta, se emparejan por coordenadas).
//   «desde» (UTC): solo se mandan los pedidos creados a partir de esa hora.
// Para apagarlo: "activo": false (o borrar el archivo) y reiniciar el Node. Los pedidos ya enlazados se quedan como estén.
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");

const CFG_FILE = process.env.PUENTE_FILE || path.join(os.homedir(), ".comidacerca", "puente.json");
const LINKS_FILE = process.env.PUENTE_ENLACES || path.join(path.dirname(CFG_FILE), "puente_enlaces.json");
const EVERY_MS = 8000;          // repaso automático
const FRESH_MS = 4000;          // al mirar un pedido, como mucho así de viejo
const KEEP_MS = 3 * 864e5;      // los enlaces cerrados se guardan 3 días
const RETRY_NEW_MS = 2 * 3600e3; // pedidos sin enlazar: se reintenta mandarlos durante 2 h

// Estados equivalentes (ComidaCerca ↔ CD) y su orden
const CC2CD = { nuevo: "nuevo", en_cocina: "cocina", preparando: "preparando", listo: "listo", en_camino: "camino", entregado: "entregado", cancelado: "cancelado" };
const CD2CC = Object.fromEntries(Object.entries(CC2CD).map(([a, b]) => [b, a]));
const CC_FLOW = ["nuevo", "en_cocina", "preparando", "listo", "en_camino", "entregado"];
const STAMP = { en_cocina: "accepted_at", preparando: "preparing_at", listo: "ready_at", en_camino: "out_at", entregado: "delivered_at" };
const rank = st => (st === "cancelado" ? 9 : CC_FLOW.indexOf(st));
const closed = st => st === "entregado" || st === "cancelado";
const PAY = { efectivo: "contado", bizum: "bizum", tarjeta: "tarjeta" };

let db = null, onDelivered = null;
let cfg = null, links = {}, token = "", timer = null;
let running = null, lastSync = 0, lastError = "", lastOk = 0;
const trackCache = new Map();

function readJson(file, def) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return def; } }
function saveLinks() {
  const tmp = LINKS_FILE + ".tmp";
  fs.mkdirSync(path.dirname(LINKS_FILE), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(links, null, 1));
  fs.renameSync(tmp, LINKS_FILE);
}
const active = () => !!(cfg && cfg.activo && cfg.cd_url && cfg.usuario && cfg.clave);
const log = (...a) => console.log(new Date().toISOString(), "[puente]", ...a);
const fail = (msg, e) => { lastError = `${new Date().toISOString().slice(0, 19)} ${msg}: ${e && e.message || e}`; console.error("[puente]", msg, e && e.message || e); };

// ---------- API de Control Delivery
async function login() {
  const r = await fetch(cfg.cd_url.replace(/\/$/, "") + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user: cfg.usuario, password: cfg.clave }), signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) throw new Error("No se pudo entrar en Control Delivery: " + (j.error || r.status));
  if (j.mustChange) throw new Error("El usuario del puente en Control Delivery tiene que cambiar la clave");
  token = j.token;
}
async function cd(method, p, body, retry = true) {
  if (!token) await login();
  const r = await fetch(cfg.cd_url.replace(/\/$/, "") + p, {
    method, headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12000)
  });
  if (r.status === 401 && retry) { token = ""; return cd(method, p, body, false); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) { const e = new Error(j.error || "HTTP " + r.status); e.status = r.status; e.order = j.order; throw e; }
  return j;
}

// ---------- Cocinas: ComidaCerca (número) ↔ CD (texto)
let cdKitchens = null;
async function kitchenMap() {
  const fixed = cfg.cocinas || {};
  if (Object.keys(fixed).length) return fixed;
  if (!cdKitchens) cdKitchens = (await cd("GET", "/api/kitchens")).kitchens || [];
  const mine = await db.q("SELECT id, lat, lon FROM kitchens");
  const out = {};
  mine.forEach(k => {
    const near = cdKitchens.filter(c => c.lat != null && k.lat != null).map(c => ({ c, d: Math.hypot(c.lat - k.lat, (c.lon - k.lon) * 0.76) })).sort((a, b) => a.d - b.d)[0];
    if (near && near.d < 0.003) out[k.id] = near.c.id; // ~300 m
  });
  return out;
}
const toCdKitchen = (map, ccId) => (ccId != null && map[ccId]) || null;
const toCcKitchen = (map, cdId) => { const e = Object.entries(map).find(([, v]) => v === cdId); return e ? parseInt(e[0]) : null; };

// ---------- Mandar un pedido nuevo a CD
function cdBody(o) {
  let lines = []; try { lines = JSON.parse(o.items || "[]"); } catch (e) {}
  const items = lines.map(l => {
    const opts = (l.opts || []).map(x => x.n).filter(Boolean);
    return `${l.q}x ${l.n}${opts.length ? " (" + opts.join(", ") + ")" : ""}${l.note ? " — " + l.note : ""}`.slice(0, 80);
  }).slice(0, 40);
  const brands = [...new Set(lines.map(l => l.brand).filter(Boolean))].join(" + ");
  const payTxt = { efectivo: "Efectivo", tarjeta: "Tarjeta (datáfono)", bizum: "Bizum" }[o.pay_method] || o.pay_method;
  const note = [
    `ComidaCerca #${1000 + o.id}`, o.customer ? "Cliente: " + o.customer : "",
    o.when_txt && o.when_txt !== "ya" ? "Para las " + o.when_txt : "",
    `Cobrar ${Number(o.total).toFixed(2).replace(".", ",")} € · ${payTxt}${o.change_for ? " (cambio de " + o.change_for + ")" : ""}`,
    o.notes || ""
  ].filter(Boolean).join(" · ");
  const b = {
    ref: "ComidaCerca", channel: "web", orderNo: "CC" + (1000 + o.id), total: Number(o.total), restaurant: brands.slice(0, 60),
    payMethod: PAY[o.pay_method] || "", paid: 0, phone: o.phone || "", phoneKind: "cliente",
    address: (o.address + (o.floor ? ", " + o.floor : "")).slice(0, 200), cp: o.cp || "", items, note: note.slice(0, 300)
  };
  // El ticket completo de la tienda: la cocina de CD lo imprime igual que el panel de ComidaCerca
  const at = o.created_at instanceof Date ? o.created_at.toISOString() : String(o.created_at || "");
  b.extTicket = {
    v: 1, code: "#" + (1000 + o.id), at, brands, when: o.when_txt || "ya", customer: (o.customer || "").slice(0, 80), phone: o.phone || "",
    address: o.address || "", floor: o.floor || "", cp: o.cp || "", muni: o.muni || "", notes: (o.notes || "").slice(0, 300),
    items: lines.slice(0, 40).map(l => ({ q: l.q, n: String(l.n || "").slice(0, 80), opts: (l.opts || []).map(x => String(x.n || "").slice(0, 60)).filter(Boolean), note: String(l.note || "").slice(0, 140), t: Number(l.t) || 0 })),
    subtotal: Number(o.subtotal) || 0, delivery: Number(o.delivery) || 0, service: Number(o.service) || 0, discount: Number(o.discount) || 0,
    coupon: o.coupon || "", tip: Number(o.tip) || 0, total: Number(o.total) || 0, pay: payTxt || "", change: o.change_for || ""
  };
  if (JSON.stringify(b.extTicket).length > 7800) b.extTicket.items = b.extTicket.items.map(l => ({ ...l, note: "", opts: l.opts.slice(0, 3) }));
  // Solo con punto fiable (portal, calle o GPS del cliente). Con el centro del CP, CD lo sitúa por su cuenta
  if (o.geo_ok >= 1 && o.lat != null && o.lon != null) { b.lat = o.lat; b.lon = o.lon; }
  return b;
}
async function pushNew(ccId) {
  if (links[ccId]) return links[ccId];
  const o = await db.one("SELECT * FROM orders WHERE id = ?", [ccId]);
  if (!o || closed(o.status)) return null;
  const r = await cd("POST", "/api/orders", cdBody(o));
  const cdo = r.order;
  const L = links[ccId] = { cd: String(cdo.id), cc_st: o.status, cd_st: cdo.state, cc_k: o.kitchen_id, cd_k: cdo.kitchenId || null, driver: "", track: "", at: Date.now() };
  try { L.track = (await cd("GET", "/api/track/link?id=" + cdo.id)).token || ""; } catch (e) { fail("enlace de seguimiento", e); }
  saveLinks();
  log(`#${1000 + ccId} → CD #${cdo.id}`);
  return L;
}

// ---------- Copiar estados
// CD → ComidaCerca: se escribe directo en la base de ComidaCerca (la suya)
async function applyToCc(ccId, cc, cdo, map) {
  const target = CD2CC[cdo.state];
  const kid = toCcKitchen(map, cdo.kitchenId);
  const sets = [], p = [];
  if (kid && kid !== cc.kitchen_id) { sets.push("kitchen_id = ?"); p.push(kid); }
  if (target && target !== cc.status) {
    sets.push("status = ?"); p.push(target);
    if (target === "cancelado") {
      sets.push("cancelled_at = COALESCE(cancelled_at, UTC_TIMESTAMP())", "cancel_reason = ?");
      p.push(String(cdo.cancelReason || "Cancelado por la central").slice(0, 200));
    } else {
      const i = CC_FLOW.indexOf(target);
      CC_FLOW.slice(1, i + 1).forEach(st => sets.push(`${STAMP[st]} = COALESCE(${STAMP[st]}, UTC_TIMESTAMP())`));
      CC_FLOW.slice(i + 1).forEach(st => sets.push(`${STAMP[st]} = NULL`)); // corrección hacia atrás
      if (cc.status === "cancelado") sets.push("cancelled_at = NULL", "cancel_reason = NULL");
    }
  }
  if (!sets.length) return;
  p.push(ccId);
  await db.q(`UPDATE orders SET ${sets.join(", ")} WHERE id = ?`, p);
  if (target === "entregado" && cc.status !== "entregado" && onDelivered) onDelivered(ccId).catch(e => console.error("premio amigo:", e.message));
  log(`#${1000 + ccId} ← CD #${cdo.id}: ${cc.status} → ${target}`);
}

// ComidaCerca → CD: por la API de CD, como lo haría su central
async function applyToCd(ccId, cc, cdo, map) {
  const id = cdo.id, from = CD2CC[cdo.state] || "nuevo", to = cc.status;
  let r = null;
  // Cocina: al mandarlo a cocina en ComidaCerca (o cambiarla después) se elige la misma en CD
  const wantK = toCdKitchen(map, cc.kitchen_id);
  if (to !== "nuevo" && to !== "cancelado" && wantK && wantK !== cdo.kitchenId && ["nuevo", "cocina", "preparando"].includes(cdo.state)) {
    r = await cd("POST", "/api/orders/assign", { id, kitchenId: wantK, confirmKitchenChange: true, actor: "central" });
    cdo = r.order;
  }
  const now = CD2CC[cdo.state] || from;
  if (to !== now && to !== "nuevo") {
    const reason = to === "cancelado" ? "ComidaCerca: " + (cc.cancel_reason || "cancelado") : "Cambiado desde ComidaCerca";
    let body = { id, state: CC2CD[to], actor: "central" };
    if (to === "cancelado") body.reason = reason;
    else if (rank(to) < rank(now) || now === "cancelado") body = { ...body, correct: true, reason };
    else if (to === "entregado" && !cdo.driverId) body = { ...body, pickup: "externo", pickupName: "ComidaCerca" };
    r = await cd("POST", "/api/orders/state", body);
    cdo = r.order;
  }
  if (r) log(`#${1000 + ccId} → CD #${id}: ${from} → ${CD2CC[cdo.state]}`);
  return cdo;
}

async function syncOne(ccId, L, cc, cdo, map) {
  const ccMoved = cc.status !== L.cc_st || (cc.status !== "nuevo" && cc.kitchen_id !== L.cc_k);
  const cdMoved = cdo.state !== L.cd_st || cdo.kitchenId !== L.cd_k;
  L.driver = cdo.driverName || "";
  if (ccMoved || cdMoved) {
    try {
      const ccNorm = rank(cc.status), cdNorm = rank(CD2CC[cdo.state]);
      if (cdMoved && !(ccMoved && ccNorm > cdNorm)) await applyToCc(ccId, cc, cdo, map);
      else if (ccMoved) cdo = await applyToCd(ccId, cc, cdo, map);
      delete L.err;
    } catch (e) {
      L.err = e.message; fail(`#${1000 + ccId} (CD #${L.cd})`, e);
      if (e.order) cdo = e.order;
    }
    const fresh = await db.one("SELECT status, kitchen_id FROM orders WHERE id = ?", [ccId]);
    if (fresh) { L.cc_st = fresh.status; L.cc_k = fresh.kitchen_id; }
  }
  L.cd_st = cdo.state; L.cd_k = cdo.kitchenId || null;
  if (closed(L.cc_st) && closed(L.cd_st) && !L.done) L.done = Date.now();
}

async function syncAll() {
  if (!active()) return;
  if (running) return running;
  running = (async () => {
    try {
      // Pedidos nuevos de la tienda aún sin mandar (p. ej. si CD no respondía)
      const since = new Date(Math.max(Date.parse((cfg.desde || "").replace(" ", "T") + "Z") || 0, Date.now() - RETRY_NEW_MS)).toISOString().slice(0, 19).replace("T", " ");
      const pend = await db.q("SELECT id FROM orders WHERE created_at >= ? AND status NOT IN ('entregado','cancelado') ORDER BY id", [since]);
      for (const { id } of pend) if (!links[id]) { try { await pushNew(id); } catch (e) { fail(`mandar #${1000 + id}`, e); } }

      const open = Object.entries(links).filter(([, L]) => !L.done);
      if (open.length) {
        const map = await kitchenMap();
        const list = (await cd("GET", "/api/orders")).orders || [];
        const byId = new Map(list.map(o => [String(o.id), o]));
        const ids = open.map(([k]) => parseInt(k));
        const rows = await db.q(`SELECT id, status, kitchen_id, cancel_reason FROM orders WHERE id IN (${ids.map(() => "?").join(",")})`, ids);
        const ccById = new Map(rows.map(r => [String(r.id), r]));
        for (const [k, L] of open) {
          const cc = ccById.get(k), cdo = byId.get(L.cd);
          if (!cc) { L.done = Date.now(); continue; }                     // borrado en ComidaCerca
          if (!cdo) { if (Date.now() - L.at > 864e5) L.done = Date.now(); continue; } // ya no sale en CD (cerrado hace más de 24 h)
          await syncOne(parseInt(k), L, cc, cdo, map);
        }
      }
      for (const [k, L] of Object.entries(links)) if (L.done && Date.now() - L.done > KEEP_MS) delete links[k];
      saveLinks();
      lastOk = Date.now();
    } catch (e) { fail("repaso", e); }
    finally { lastSync = Date.now(); running = null; }
  })();
  return running;
}
// Espera al repaso como mucho ms (para no dejar colgado al que mira)
function syncSoon(ms = 3000) {
  if (!active()) return Promise.resolve();
  const p = Date.now() - lastSync < FRESH_MS && !running ? Promise.resolve() : syncAll();
  return Promise.race([p, new Promise(ok => setTimeout(ok, ms))]);
}

// ---------- Lo que usa el servidor de ComidaCerca
function init(deps) {
  db = deps.db; onDelivered = deps.onDelivered;
  cfg = readJson(CFG_FILE, null);
  links = readJson(LINKS_FILE, {});
  if (timer) clearInterval(timer);
  if (!active()) { log("apagado (sin " + CFG_FILE + " o activo=false)"); return; }
  timer = setInterval(() => syncAll().catch(() => {}), EVERY_MS);
  if (timer.unref) timer.unref();
  log("activo con", cfg.cd_url);
  syncAll().catch(() => {});
}
// Pedido recién hecho en la tienda: a CD al momento
function onCreated(ccId) {
  if (!active()) return;
  pushNew(ccId).catch(e => fail(`mandar #${1000 + ccId}`, e));
}
// Cambio hecho en el panel de ComidaCerca (estado o cocina): a CD al momento
function onLocalChange() { if (active()) setTimeout(() => syncAll().catch(() => {}), 50); }
// Repartidor de CD (para las pantallas de ComidaCerca)
function riderOf(ccId) { const L = links[ccId]; return L && L.driver ? L.driver : null; }
const isLinked = ccId => !!links[ccId];

// Seguimiento del cliente: estado al día + repartidor de CD y dónde va
async function decorate(ccId, out) {
  if (!active() || !links[ccId]) return out;
  await syncSoon();
  const L = links[ccId];
  const fresh = await db.one("SELECT status, accepted_at, preparing_at, ready_at, out_at, delivered_at, cancelled_at, cancel_reason FROM orders WHERE id = ?", [ccId]);
  if (fresh) Object.assign(out, fresh);
  if (L.driver && !out.rider) out.rider = L.driver.trim().split(/\s+/)[0];
  if (out.status === "en_camino" && L.track) {
    let t = trackCache.get(L.track);
    if (!t || Date.now() - t.at > FRESH_MS) {
      try {
        const r = await fetch(cfg.cd_url.replace(/\/$/, "") + "/api/track?t=" + encodeURIComponent(L.track), { signal: AbortSignal.timeout(5000) });
        t = { at: Date.now(), j: await r.json() };
        trackCache.set(L.track, t);
      } catch (e) { t = null; }
    }
    const d = t && t.j && t.j.driver;
    if (d && typeof d.lat === "number") out.rider_pos = { lat: d.lat, lon: d.lon, age: Math.max(0, Math.round((Date.now() - (d.at || Date.now())) / 1000)) };
    if (t && t.j && t.j.etaMin) out.eta_min = t.j.etaMin;
  }
  return out;
}

function status() {
  return { activo: active(), enlaces: Object.keys(links).length, abiertos: Object.values(links).filter(L => !L.done).length, ultimo_ok: lastOk ? new Date(lastOk).toISOString() : null, error: lastError || null };
}

module.exports = { init, onCreated, onLocalChange, riderOf, isLinked, decorate, syncSoon, syncAll, status, CFG_FILE, LINKS_FILE, _cdBody: cdBody };
