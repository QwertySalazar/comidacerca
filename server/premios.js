// Premios: tarjeta de fidelidad (N pedidos valorados con 5 estrellas = regalo) e «invita a un amigo».
// Los premios son cupones personales de un solo uso (coupons.customer_id), que solo puede usar su dueño.
"use strict";
const crypto = require("crypto");
const { q, one } = require("./db");

const SCHEMA = [
  `ALTER TABLE coupons ADD COLUMN customer_id INT NULL`,
  `ALTER TABLE coupons ADD COLUMN label VARCHAR(80) NOT NULL DEFAULT ''`,
  `ALTER TABLE coupons ADD COLUMN origin VARCHAR(12) NOT NULL DEFAULT ''`,
  `ALTER TABLE coupons ADD INDEX customer_id (customer_id)`,
  `ALTER TABLE customers ADD COLUMN ref_code VARCHAR(12) NULL UNIQUE`,
  `ALTER TABLE customers ADD COLUMN referred_by INT NULL`,
  `ALTER TABLE customers ADD COLUMN ref_rewarded TINYINT NOT NULL DEFAULT 0`,
  `ALTER TABLE customers ADD COLUMN loyalty_given INT NOT NULL DEFAULT 0`
];
// Valores iniciales (se cambian en el panel, Ofertas y cupones → Premios)
const DEFAULTS = {
  fid_on: "1", fid_n: "10", fid_valor: "12.25", fid_txt: "Hamburguesa gratis",
  ref_on: "1", ref_amigo: "3", ref_amigo_min: "15", ref_valor: "3.95", ref_txt: "Ración de patatas gratis", ref_max_mes: "20",
  premio_dias: "60"
};
const KEYS = Object.keys(DEFAULTS);

async function init() {
  for (const s of SCHEMA) { try { await q(s); } catch (e) { if (!["ER_DUP_FIELDNAME", "ER_DUP_KEYNAME"].includes(e.code)) throw e; } }
  for (const [k, v] of Object.entries(DEFAULTS)) await q("INSERT IGNORE INTO settings (k, v) VALUES (?, ?)", [k, v]);
}
async function cfg() {
  const r = await q(`SELECT k, v FROM settings WHERE k IN (${KEYS.map(() => "?").join(",")})`, KEYS);
  const s = { ...DEFAULTS }; r.forEach(x => (s[x.k] = x.v));
  return {
    fid: { on: s.fid_on === "1", n: Math.max(1, parseInt(s.fid_n) || 10), valor: +s.fid_valor || 0, txt: s.fid_txt },
    ref: { on: s.ref_on === "1", amigo: +s.ref_amigo || 0, min: +s.ref_amigo_min || 0, valor: +s.ref_valor || 0, txt: s.ref_txt, max_mes: parseInt(s.ref_max_mes) || 20 },
    dias: Math.max(1, parseInt(s.premio_dias) || 60)
  };
}
const ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O ni 1/I para que no se confundan
const rnd = n => Array.from(crypto.randomBytes(n), b => ALPH[b % ALPH.length]).join("");

// Cupón personal de un solo uso
async function issue(customerId, value, label, origin, min, days) {
  for (let i = 0; i < 5; i++) {
    const code = (origin === "fidelidad" ? "PREMIO-" : origin === "amigo" ? "AMIGO-" : origin === "regalo" ? "REGALO-" : "BIENVENIDA-") + rnd(5);
    try {
      await q("INSERT INTO coupons (code, kind, value, min, max_uses, uses, expires, active, customer_id, label, origin) VALUES (?, 'fijo', ?, ?, 1, 0, CURDATE() + INTERVAL ? DAY, 1, ?, ?, ?)",
        [code, value, min || 0, days, customerId, String(label).slice(0, 80), origin]);
      return code;
    } catch (e) { if (e.code !== "ER_DUP_ENTRY") throw e; }
  }
  throw new Error("No se pudo crear el cupón");
}

// Código para invitar (letras del nombre + 4 al azar), se crea la primera vez que hace falta
async function refCode(cu) {
  if (cu.ref_code) return cu.ref_code;
  const base = String(cu.name || "").normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 5) || "AMIGO";
  for (let i = 0; i < 6; i++) {
    const code = base + rnd(4);
    const r = await q("UPDATE customers SET ref_code = ? WHERE id = ? AND ref_code IS NULL", [code, cu.id]).catch(e => { if (e.code === "ER_DUP_ENTRY") return null; throw e; });
    if (r && r.affectedRows) return code;
    if (r) { const x = await one("SELECT ref_code FROM customers WHERE id = ?", [cu.id]); if (x && x.ref_code) return x.ref_code; }
  }
  throw new Error("No se pudo crear el código de invitación");
}
const cleanRef = v => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);

// Datos públicos de un código de invitación (para el aviso «Ana te regala 3 €»)
async function refInfo(code) {
  const c = await cfg(); code = cleanRef(code);
  if (!c.ref.on || !code) return null;
  const cu = await one("SELECT name FROM customers WHERE ref_code = ? AND active = 1", [code]);
  return cu ? { nombre: cu.name.split(" ")[0], regalo: c.ref.amigo, min: c.ref.min } : null;
}

// Cuenta nueva que llega con un código de invitación: se apunta quién le invitó y recibe su regalo
async function onSignup(customerId, ref) {
  const c = await cfg(); ref = cleanRef(ref);
  if (!c.ref.on || !ref) return null;
  const inv = await one("SELECT id, name, phone FROM customers WHERE ref_code = ? AND active = 1", [ref]);
  const me = await one("SELECT * FROM customers WHERE id = ?", [customerId]);
  if (!inv || !me || inv.id === me.id || me.referred_by) return null;
  if (inv.phone && me.phone && inv.phone === me.phone) return null;
  await q("UPDATE customers SET referred_by = ? WHERE id = ? AND referred_by IS NULL", [inv.id, me.id]);
  if (c.ref.amigo > 0) return issue(me.id, c.ref.amigo, `Regalo de ${inv.name.split(" ")[0]}`, "bienvenida", c.ref.min, c.dias);
  return null;
}

// Pedido entregado: si es el primero de un amigo invitado, quien le invitó gana su premio
const digits = s => String(s || "").replace(/\D/g, "").slice(-9);
async function onDelivered(orderId) {
  const c = await cfg(); if (!c.ref.on) return;
  const o = await one("SELECT id, customer_id, phone FROM orders WHERE id = ? AND status = 'entregado'", [orderId]);
  if (!o || !o.customer_id) return;
  const me = await one("SELECT * FROM customers WHERE id = ?", [o.customer_id]);
  if (!me || !me.referred_by || me.ref_rewarded) return;
  const inv = await one("SELECT * FROM customers WHERE id = ? AND active = 1", [me.referred_by]);
  if (!inv) return;
  // Contra trampas: el teléfono del pedido no puede ser el de quien invita (ni uno que haya usado en sus pedidos)
  const ph = digits(o.phone);
  const invPhones = new Set([digits(inv.phone), ...(await q("SELECT DISTINCT phone FROM orders WHERE customer_id = ?", [inv.id])).map(x => digits(x.phone))].filter(Boolean));
  const mark = await q("UPDATE customers SET ref_rewarded = 1 WHERE id = ? AND ref_rewarded = 0", [me.id]);
  if (!mark.affectedRows || invPhones.has(ph)) return;
  const month = await one("SELECT COUNT(*) n FROM coupons WHERE customer_id = ? AND origin = 'amigo' AND expires > CURDATE() + INTERVAL ? DAY - INTERVAL 30 DAY", [inv.id, c.dias]);
  if (month.n >= c.ref.max_mes) return;
  if (c.ref.valor > 0) await issue(inv.id, c.ref.valor, `${c.ref.txt} · ${me.name.split(" ")[0]} hizo su pedido`, "amigo", 0, c.dias);
}

// Valoración: cada N pedidos con 5 estrellas, un premio
async function onRated(token) {
  const c = await cfg();
  const o = await one("SELECT customer_id FROM orders WHERE token = ?", [token]);
  if (!o || !o.customer_id || !c.fid.on) return null;
  const n5 = (await one("SELECT COUNT(*) n FROM orders WHERE customer_id = ? AND status = 'entregado' AND rating = 5", [o.customer_id])).n;
  const earned = Math.floor(n5 / c.fid.n);
  let nuevo = false;
  const cu = await one("SELECT loyalty_given FROM customers WHERE id = ?", [o.customer_id]);
  for (let g = cu.loyalty_given; g < earned; g++) {
    const r = await q("UPDATE customers SET loyalty_given = loyalty_given + 1 WHERE id = ? AND loyalty_given = ?", [o.customer_id, g]);
    if (!r.affectedRows) break;
    await issue(o.customer_id, c.fid.valor, c.fid.txt, "fidelidad", 0, c.dias); nuevo = true;
  }
  return { nuevo, llevas: n5 % c.fid.n, n: c.fid.n, txt: c.fid.txt };
}

// Lo que ve el cliente en «Tu cuenta»
async function status(cu) {
  const c = await cfg();
  const [n5, cups, amigos] = await Promise.all([
    one("SELECT COUNT(*) n FROM orders WHERE customer_id = ? AND status = 'entregado' AND rating = 5", [cu.id]),
    q("SELECT code, label, value, min, expires, origin FROM coupons WHERE customer_id = ? AND active = 1 AND uses < COALESCE(max_uses, 1) AND (expires IS NULL OR expires >= CURDATE()) ORDER BY expires", [cu.id]),
    one("SELECT COUNT(*) n, SUM(ref_rewarded) ok FROM customers WHERE referred_by = ?", [cu.id])
  ]);
  return {
    fid: c.fid.on ? { n: c.fid.n, llevas: n5.n % c.fid.n, txt: c.fid.txt, valor: c.fid.valor } : null,
    ref: c.ref.on ? { code: await refCode(cu), amigo: c.ref.amigo, min: c.ref.min, valor: c.ref.valor, txt: c.ref.txt, invitados: amigos.n, pidieron: +amigos.ok || 0 } : null,
    cupones: cups.map(x => ({ code: x.code, txt: x.label, value: +x.value, min: +x.min, expires: x.expires, origin: x.origin }))
  };
}

// Cupón personal: solo su dueño; el regalo de bienvenida, solo en el primer pedido
// Devuelve el motivo si no vale, o null
async function checkPersonal(c, cli) {
  if (!c.customer_id) return null;
  if (!cli || cli.id !== c.customer_id) return "Este cupón es personal: entra con tu cuenta para usarlo";
  if (c.origin === "bienvenida") {
    const prev = await one("SELECT COUNT(*) n FROM orders WHERE customer_id = ? AND status <> 'cancelado'", [cli.id]);
    if (prev.n) return "Este regalo es para tu primer pedido";
  }
  return null;
}

// Panel: ajustes y números
async function adminGet() {
  const r = await q(`SELECT k, v FROM settings WHERE k IN (${KEYS.map(() => "?").join(",")})`, KEYS);
  const s = { ...DEFAULTS }; r.forEach(x => (s[x.k] = x.v));
  const st = await q("SELECT origin, COUNT(*) n, SUM(uses > 0) usados FROM coupons WHERE customer_id IS NOT NULL GROUP BY origin");
  const cl = await one("SELECT COUNT(*) n, SUM(referred_by IS NOT NULL) inv, SUM(ref_rewarded) ok FROM customers");
  return { ...s, _stats: { clientes: cl.n, invitados: +cl.inv || 0, amigos_pidieron: +cl.ok || 0, cupones: st } };
}

module.exports = { init, cfg, KEYS, DEFAULTS, issue, refInfo, onSignup, onDelivered, onRated, status, checkPersonal, adminGet };
