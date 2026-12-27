// Contraseñas (scrypt), sesiones y permisos
"use strict";
const crypto = require("crypto");
const { q, one } = require("./db");

const PERMS = {
  pedidos: "Central: gestionar pedidos, cocinas y repartidores",
  cocina: "Pantalla de cocina (marcar Preparando y Listo)",
  reparto: "Repartir (ver sus pedidos asignados)",
  carta: "Carta: marcas, platos y categorías",
  cocinas: "Cocinas y zonas de reparto",
  ofertas: "Ofertas y cupones",
  clientes: "Clientes: ver perfiles, pedidos y hacer regalos",
  informes: "Ver ventas e informes",
  usuarios: "Usuarios y permisos",
  ajustes: "Ajustes de la tienda"
};
const ALL = Object.keys(PERMS);
const SESSION_DAYS = 14;

function hash(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("hex")}$${h.toString("hex")}`;
}
function verify(pw, stored) {
  const [alg, s, h] = String(stored || "").split("$");
  if (alg !== "scrypt" || !s || !h) return false;
  const got = crypto.scryptSync(String(pw), Buffer.from(s, "hex"), 64, { N: 16384, r: 8, p: 1 });
  const exp = Buffer.from(h, "hex");
  return exp.length === got.length && crypto.timingSafeEqual(exp, got);
}
const sha = t => crypto.createHash("sha256").update(t).digest("hex");

function permsOf(u) {
  if (!u) return [];
  if (u.is_owner) return ALL.slice();
  let p = []; try { p = JSON.parse(u.perms || "[]"); } catch (e) {}
  return p.filter(x => ALL.includes(x));
}
function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role, kitchen_id: u.kitchen_id, phone: u.phone, active: !!u.active,
    is_owner: !!u.is_owner, perms: permsOf(u), last_login: u.last_login, created_at: u.created_at };
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  await q("INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? DAY)", [sha(token), userId, SESSION_DAYS]);
  return token;
}
async function userFromToken(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const u = await one(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > UTC_TIMESTAMP() AND u.active = 1`, [sha(token)]);
  return u;
}
async function endSession(token) { if (token) await q("DELETE FROM sessions WHERE token_hash = ?", [sha(token)]); }

// Límite de intentos de acceso: 8 fallos en 15 min por IP + usuario
const fails = new Map();
function tooMany(key) { const f = fails.get(key); if (!f) return false; if (Date.now() - f.t > 15 * 60000) { fails.delete(key); return false; } return f.n >= 8; }
function fail(key) { const f = fails.get(key) || { n: 0, t: Date.now() }; f.n++; fails.set(key, f); }
function ok(key) { fails.delete(key); }

module.exports = { PERMS, ALL, hash, verify, permsOf, publicUser, createSession, userFromToken, endSession, tooMany, fail, ok };
