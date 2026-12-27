// Cuentas de clientes: entrar o registrarse con un código de 6 cifras por correo o SMS (sin contraseña).
// Frena bots: código obligatorio, campo trampa, tiempo mínimo en el formulario y límites por destino, por IP y por día.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const { spawn } = require("child_process");
const { q, one } = require("./db");

const CODE_MIN = 10;          // minutos que vale un código
const MAX_TRIES = 5;          // intentos por código
const SESSION_DAYS = 90;
const SENDMAIL = process.env.SENDMAIL || "/usr/sbin/sendmail";
const MAIL_FROM = process.env.MAIL_FROM || "";                  // ej. ComidaCerca <no-reply@tudominio>
const TW = { sid: process.env.TWILIO_SID, token: process.env.TWILIO_TOKEN, from: process.env.TWILIO_FROM };
const SMS_DAY_MAX = parseInt(process.env.SMS_DAILY_MAX) || 150; // tope de SMS al día (para no disparar el gasto)
const DEV = process.env.DEV_CODES === "1";                      // solo pruebas locales: el código sale en la consola

class E extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const bad = m => new E(400, m);
const sha = t => crypto.createHash("sha256").update(t).digest("hex");

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS customers (id INT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(160) NULL UNIQUE, phone VARCHAR(20) NULL UNIQUE,
    name VARCHAR(80) NOT NULL DEFAULT '', active TINYINT NOT NULL DEFAULT 1, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, last_login DATETIME NULL)`,
  `CREATE TABLE IF NOT EXISTS customer_sessions (token_hash CHAR(64) PRIMARY KEY, customer_id INT NOT NULL, expires DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(customer_id))`,
  `CREATE TABLE IF NOT EXISTS verify_codes (id INT AUTO_INCREMENT PRIMARY KEY, dest VARCHAR(160) NOT NULL, via VARCHAR(5) NOT NULL,
    code_hash CHAR(64) NOT NULL, tries TINYINT NOT NULL DEFAULT 0, used TINYINT NOT NULL DEFAULT 0, sent TINYINT NOT NULL DEFAULT 1,
    ip VARCHAR(45), expires DATETIME NOT NULL, created_at DATETIME NOT NULL, INDEX(dest), INDEX(ip), INDEX(created_at))`,
  `ALTER TABLE orders ADD COLUMN customer_id INT NULL`,
  `ALTER TABLE customer_sessions ADD COLUMN verified TINYINT NOT NULL DEFAULT 1`,
  `ALTER TABLE orders ADD INDEX customer_id (customer_id)`
];
async function init() {
  for (const s of SCHEMA) { try { await q(s); } catch (e) { if (!["ER_DUP_FIELDNAME", "ER_DUP_KEYNAME"].includes(e.code)) throw e; } }
  await q("DELETE FROM customer_sessions WHERE expires < UTC_TIMESTAMP()");
  await q("DELETE FROM verify_codes WHERE created_at < UTC_TIMESTAMP() - INTERVAL 3 DAY");
}

const canEmail = () => DEV || (!!MAIL_FROM && fs.existsSync(SENDMAIL));
const canSms = () => DEV || !!(TW.sid && TW.token && TW.from);
const channels = () => ({ email: canEmail(), sms: canSms() });

// ---------- Normalizar destino
function normDest(via, v) {
  v = String(v || "").trim();
  if (via === "email") {
    v = v.toLowerCase();
    if (v.length > 160 || !/^[^\s@<>()",;:]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(v)) throw bad("Revisa el correo");
    return v;
  }
  if (via === "sms") {
    // Solo móviles de España (+34 6xx / 7xx): evita que usen la web para mandar SMS caros a otros países
    let d = v.replace(/[\s().-]/g, "");
    if (d.startsWith("+34")) d = d.slice(3); else if (d.startsWith("0034")) d = d.slice(4); else if (/^34\d{9}$/.test(d)) d = d.slice(2);
    if (!/^[67]\d{8}$/.test(d)) throw bad("Escribe un móvil de España (9 números, empieza por 6 o 7)");
    return "+34" + d;
  }
  throw bad("Elige correo o móvil");
}
const mask = (via, d) => via === "email" ? d.replace(/^(.)(.*)(@.*)$/, (m, a, b, c) => a + "•".repeat(Math.min(6, b.length)) + c) : d.slice(0, 3) + " ••• ••• " + d.slice(-3);

// ---------- Envío
function sendMail(to, code) {
  return new Promise((ok, ko) => {
    const subj = "=?UTF-8?B?" + Buffer.from(`${code} es tu código de ComidaCerca`).toString("base64") + "?=";
    const html = `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;padding:24px;color:#1d1a17">
<p style="font-size:20px;font-weight:bold;color:#e8452c;margin:0 0 16px">ComidaCerca</p>
<p>Tu código para entrar es:</p>
<p style="font-size:34px;font-weight:bold;letter-spacing:8px;margin:12px 0">${code}</p>
<p style="color:#6b625a">Caduca en ${CODE_MIN} minutos. Si no lo has pedido tú, ignora este correo.</p></div>`;
    const text = `Tu código de ComidaCerca es ${code}\nCaduca en ${CODE_MIN} minutos. Si no lo has pedido tú, ignora este correo.`;
    const b = "cc" + crypto.randomBytes(8).toString("hex");
    const msg = [`From: ${MAIL_FROM}`, `To: ${to}`, `Subject: ${subj}`, "MIME-Version: 1.0", `Content-Type: multipart/alternative; boundary="${b}"`, "",
      `--${b}`, "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", Buffer.from(text).toString("base64"),
      `--${b}`, "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "", Buffer.from(html).toString("base64"), `--${b}--`, ""].join("\r\n");
    const fromAddr = (MAIL_FROM.match(/<([^>]+)>/) || [, MAIL_FROM])[1];
    const p = spawn(SENDMAIL, ["-t", "-i", "-f", fromAddr]);
    let err = ""; p.stderr.on("data", d => (err += d));
    p.on("error", ko);
    p.on("close", c => c === 0 ? ok() : ko(new Error("sendmail " + c + " " + err.slice(0, 200))));
    p.stdin.end(msg);
  });
}
async function sendSms(to, code) {
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TW.sid}/Messages.json`, {
    method: "POST", signal: AbortSignal.timeout(10000),
    headers: { Authorization: "Basic " + Buffer.from(TW.sid + ":" + TW.token).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, From: TW.from, Body: `${code} es tu código de ComidaCerca. Caduca en ${CODE_MIN} min. No lo compartas.` })
  });
  if (!r.ok) throw new Error("twilio " + r.status + " " + (await r.text()).slice(0, 200));
}

// ---------- Pedir código
async function requestCode(b, ip) {
  const via = b.via === "sms" ? "sms" : "email";
  if (!channels()[via]) throw bad(via === "sms" ? "De momento no podemos enviar SMS. Usa tu correo." : "De momento no podemos enviar correos. Usa tu móvil.");
  const dest = normDest(via, b.dest);
  const acc = await one("SELECT id, active FROM customers WHERE " + (via === "email" ? "email" : "phone") + " = ?", [dest]);
  if (acc && !acc.active) throw new E(403, "Esta cuenta está desactivada. Llámanos si necesitas ayuda.");
  const out = { ok: true, via, masked: mask(via, dest), nuevo: !acc, wait: 60 };
  // Bot: rellenó el campo oculto o mandó el formulario en menos de 2 s (o sin el tiempo). Se le responde igual, pero no se envía nada.
  if (b.web || !(+b.ms >= 2000)) return out;
  const [last, perDest, perIp, smsDay] = await Promise.all([
    one("SELECT TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP()) age FROM verify_codes WHERE dest = ? ORDER BY id DESC LIMIT 1", [dest]),
    one("SELECT COUNT(*) n FROM verify_codes WHERE dest = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR", [dest]),
    one("SELECT SUM(created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR) h, COUNT(*) d FROM verify_codes WHERE ip = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY", [ip]),
    via === "sms" ? one("SELECT COUNT(*) n FROM verify_codes WHERE via = 'sms' AND sent = 1 AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY") : { n: 0 }
  ]);
  if (last && last.age < 60) throw new E(429, `Espera ${60 - last.age} s para pedir otro código`);
  if (perDest.n >= 5) throw new E(429, "Has pedido muchos códigos. Prueba dentro de una hora.");
  if (+perIp.h >= 8 || perIp.d >= 25) throw new E(429, "Demasiados códigos desde esta conexión. Prueba más tarde.");
  if (via === "sms" && smsDay.n >= SMS_DAY_MAX) throw new E(429, "Ahora no podemos enviar SMS. Usa tu correo.");
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  const r = await q("INSERT INTO verify_codes (dest, via, code_hash, ip, expires, created_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, UTC_TIMESTAMP())", [dest, via, sha(dest + ":" + code), ip, CODE_MIN]);
  try {
    if (DEV) console.log(`[DEV] código para ${dest}: ${code}`);
    else if (via === "email") await sendMail(dest, code); else await sendSms(dest, code);
  } catch (e) {
    console.error(new Date().toISOString(), "envío de código:", e.message);
    await q("UPDATE verify_codes SET sent = 0, used = 1 WHERE id = ?", [r.insertId]);
    throw new E(502, via === "sms" ? "No hemos podido enviar el SMS. Revisa el número o usa tu correo." : "No hemos podido enviar el correo. Revísalo o usa tu móvil.");
  }
  return out;
}

// ---------- Comprobar código y abrir sesión
async function verifyCode(b, ip) {
  const via = b.via === "sms" ? "sms" : "email";
  const dest = normDest(via, b.dest);
  const code = String(b.code || "").replace(/\D/g, "");
  if (code.length !== 6) throw bad("El código tiene 6 números");
  const c = await one("SELECT * FROM verify_codes WHERE dest = ? AND used = 0 AND expires > UTC_TIMESTAMP() ORDER BY id DESC LIMIT 1", [dest]);
  if (!c) throw bad("El código ha caducado. Pide uno nuevo.");
  if (c.tries >= MAX_TRIES) throw new E(429, "Demasiados intentos. Pide un código nuevo.");
  const good = crypto.timingSafeEqual(Buffer.from(c.code_hash, "hex"), Buffer.from(sha(dest + ":" + code), "hex"));
  if (!good) {
    await q("UPDATE verify_codes SET tries = tries + 1 WHERE id = ?", [c.id]);
    const left = MAX_TRIES - c.tries - 1;
    throw bad(left > 0 ? `Código incorrecto. Te quedan ${left} intento${left > 1 ? "s" : ""}.` : "Código incorrecto. Pide uno nuevo.");
  }
  const col = via === "email" ? "email" : "phone";
  let cu = await one(`SELECT * FROM customers WHERE ${col} = ?`, [dest]);
  if (cu && !cu.active) throw new E(403, "Esta cuenta está desactivada.");
  const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!cu && name.length < 2) throw bad("Escribe tu nombre"); // el código sigue valiendo
  const used = await q("UPDATE verify_codes SET used = 1 WHERE id = ? AND used = 0", [c.id]);
  if (!used.affectedRows) throw bad("El código ya se ha usado. Pide uno nuevo.");
  const isNew = !cu;
  if (!cu) {
    try { await q(`INSERT INTO customers (${col}, name, created_at) VALUES (?, ?, UTC_TIMESTAMP())`, [dest, name]); } catch (e) { if (e.code !== "ER_DUP_ENTRY") throw e; }
    cu = await one(`SELECT * FROM customers WHERE ${col} = ?`, [dest]);
  }
  await q("UPDATE customers SET last_login = UTC_TIMESTAMP() WHERE id = ?", [cu.id]);
  return { token: await newSession(cu.id, 1), cliente: pub(cu), nuevo: !!isNew, id: cu.id };
}
async function newSession(cid, verified) {
  const token = crypto.randomBytes(32).toString("hex");
  await q("INSERT INTO customer_sessions (token_hash, customer_id, expires, verified, created_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? DAY, ?, UTC_TIMESTAMP())", [sha(token), cid, SESSION_DAYS, verified]);
  return token;
}

// ---------- Registro rápido (temporal, sin código): nombre + móvil o correo.
// Sigue frenando bots (campo trampa, tiempo mínimo y límite por IP). Como no se comprueba el destino,
// esa sesión solo ve los pedidos que haga a partir de ese momento, no el historial anterior de la cuenta.
const quickIp = new Map();
async function quick(b, ip) {
  if (b.web || !(+b.ms >= 2000)) throw bad("Inténtalo de nuevo en unos segundos");
  const l = (quickIp.get(ip) || []).filter(t => Date.now() - t < 3600000);
  if (l.length >= 10) throw new E(429, "Demasiados registros desde esta conexión. Prueba más tarde.");
  const via = b.via === "sms" ? "sms" : "email", dest = normDest(via, b.dest), col = via === "email" ? "email" : "phone";
  const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (name.length < 2) throw bad("Escribe tu nombre");
  let cu = await one(`SELECT * FROM customers WHERE ${col} = ?`, [dest]);
  if (cu && !cu.active) throw new E(403, "Esta cuenta está desactivada.");
  const nuevo = !cu;
  if (!cu) {
    try { await q(`INSERT INTO customers (${col}, name, created_at) VALUES (?, ?, UTC_TIMESTAMP())`, [dest, name]); } catch (e) { if (e.code !== "ER_DUP_ENTRY") throw e; }
    cu = await one(`SELECT * FROM customers WHERE ${col} = ?`, [dest]);
  }
  await q("UPDATE customers SET last_login = UTC_TIMESTAMP() WHERE id = ?", [cu.id]);
  l.push(Date.now()); quickIp.set(ip, l);
  return { token: await newSession(cu.id, 0), cliente: pub(cu), nuevo, id: cu.id };
}

const pub = c => ({ nombre: c.name, email: c.email || "", tel: c.phone ? c.phone.replace(/^\+34/, "") : "" });
async function fromToken(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return one("SELECT c.*, s.verified AS s_verified, s.created_at AS s_created FROM customer_sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token_hash = ? AND s.expires > UTC_TIMESTAMP() AND c.active = 1", [sha(token)]);
}
async function logout(token) { if (token && /^[a-f0-9]{64}$/.test(token)) await q("DELETE FROM customer_sessions WHERE token_hash = ?", [sha(token)]); }

module.exports = { E, init, channels, requestCode, verifyCode, quick, fromToken, logout, pub };
