// Cuentas de clientes: entrar o registrarse con un código de 6 cifras por correo o SMS (sin contraseña).
// Frena bots: código obligatorio, campo trampa, tiempo mínimo en el formulario y límites por destino, por IP y por día.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const { spawn } = require("child_process");
const { q, one } = require("./db");
const A = require("./auth"); // mismo hash (scrypt) que las contraseñas del panel

const CODE_MIN = 10;          // minutos que vale un código
const MAX_TRIES = 5;          // intentos por código
const SESSION_DAYS = 90;
const SENDMAIL = process.env.SENDMAIL || "/usr/sbin/sendmail";
const MAIL_FROM = process.env.MAIL_FROM || "";                  // ej. ComidaCerca <no-reply@tudominio>
// SMTP (Spacemail): el hosting solo deja enviar con sendmail desde su dirección interna, así que con
// SMTP_HOST/SMTP_USER/SMTP_PASS el correo sale por SMTP con el remitente de MAIL_FROM.
const SMTP = { host: process.env.SMTP_HOST, port: parseInt(process.env.SMTP_PORT) || 465, user: process.env.SMTP_USER, pass: process.env.SMTP_PASS };
let smtpT = null;
function smtp() {
  if (!smtpT) smtpT = require("nodemailer").createTransport({ host: SMTP.host, port: SMTP.port, secure: SMTP.port === 465, auth: { user: SMTP.user, pass: SMTP.pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  return smtpT;
}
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
  `ALTER TABLE orders ADD INDEX customer_id (customer_id)`,
  // Contraseña del cliente. hist_desde: si alguien pone contraseña a una cuenta antigua sin demostrar que es suya,
  // con la contraseña solo ve lo hecho desde ese momento (el historial anterior vuelve al entrar con código).
  `ALTER TABLE customers ADD COLUMN pass VARCHAR(255) NULL`,
  `ALTER TABLE customers ADD COLUMN hist_desde DATETIME NULL`,
  // Alta pendiente de confirmar el correo: nombre y contraseña (ya cifrada) esperan aquí hasta que llega el código
  `ALTER TABLE verify_codes ADD COLUMN payload TEXT NULL`
];
async function init() {
  for (const s of SCHEMA) { try { await q(s); } catch (e) { if (!["ER_DUP_FIELDNAME", "ER_DUP_KEYNAME"].includes(e.code)) throw e; } }
  await q("DELETE FROM customer_sessions WHERE expires < UTC_TIMESTAMP()");
  await q("DELETE FROM verify_codes WHERE created_at < UTC_TIMESTAMP() - INTERVAL 3 DAY");
}

const canEmail = () => DEV || (!!MAIL_FROM && (!!(SMTP.host && SMTP.user && SMTP.pass) || fs.existsSync(SENDMAIL)));
const SMS_ON = process.env.SMS_ON === "1"; // el acceso con móvil (SMS) aún no está activo
const canSms = () => SMS_ON && (DEV || !!(TW.sid && TW.token && TW.from));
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
const WEB = process.env.PUBLIC_WEB || "https://comidacerca.com";
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function mailBody(code, nuevo) {
  const titulo = nuevo ? "Te damos la bienvenida a ComidaCerca" : "Tu código para entrar";
  const intro = nuevo ? "Estás a un paso de crear tu cuenta. Escribe este código en la web para confirmar tu correo:"
    : "Usa este código para entrar en tu cuenta de ComidaCerca:";
  const host = WEB.replace(/^https?:\/\//, "");
  // Se ve bien en claro y en oscuro: cabecera roja con el logo blanco (no depende del fondo),
  // colores propios para modo oscuro (Apple Mail, iOS, Outlook) y colores que aguantan la inversión de Gmail.
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(titulo)}</title>
<style>
:root{color-scheme:light dark;supported-color-schemes:light dark}
.cc-code{-webkit-user-select:all;user-select:all}
@media (prefers-color-scheme:dark){
 .cc-bg{background:#121212!important}
 .cc-card{background:#1e1e1e!important;box-shadow:none!important}
 .cc-h{color:#ffffff!important}
 .cc-p{color:#e6e0db!important}
 .cc-m{color:#bdb4ad!important}
 .cc-f{color:#a39a92!important}
 .cc-f a{color:#a39a92!important}
 .cc-box{background:#2a1f1c!important;border-color:#ff7a62!important}
 .cc-code{color:#ffffff!important}
 .cc-line{border-color:#3a3a3a!important}
 .cc-red{color:#ff7a62!important}
}
[data-ogsc] .cc-h{color:#ffffff!important}
[data-ogsc] .cc-p{color:#e6e0db!important}
[data-ogsc] .cc-m,[data-ogsc] .cc-f{color:#bdb4ad!important}
[data-ogsc] .cc-code{color:#ffffff!important}
[data-ogsb] .cc-box{background:#2a1f1c!important}
</style></head>
<body class="cc-bg" style="margin:0;padding:0;background:#f6f1ec;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Tu código de verificación es ${code}. Caduca en ${CODE_MIN} minutos.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="cc-bg" bgcolor="#f6f1ec" style="background:#f6f1ec"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="cc-card" bgcolor="#ffffff" style="max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 2px 12px rgba(29,26,23,.08)">
<tr><td align="center" bgcolor="#e8452c" style="background:#e8452c;padding:22px 24px"><a href="${WEB}" style="text-decoration:none"><img src="${WEB}/marca/logo-mono-blanco-600.png" width="190" alt="ComidaCerca" style="display:block;width:190px;max-width:70%;height:auto;border:0;color:#ffffff;font:bold 22px Arial,Helvetica,sans-serif"></a></td></tr>
<tr><td style="padding:26px 28px 0;font-family:Arial,Helvetica,sans-serif">
<h1 class="cc-h" style="margin:0 0 10px;font-size:22px;line-height:1.3;text-align:center;color:#1d1a17">${esc(titulo)}</h1>
<p class="cc-p" style="margin:0;font-size:15px;line-height:1.55;color:#4a433d;text-align:center">${esc(intro)}</p></td></tr>
<tr><td align="center" style="padding:22px 20px 4px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td class="cc-box" bgcolor="#fff4f1" style="background:#fff4f1;border:2px dashed #e8452c;border-radius:12px;padding:14px 22px">
<span class="cc-code" style="font-family:'Courier New',Courier,monospace;font-size:36px;font-weight:bold;letter-spacing:8px;color:#1d1a17;white-space:nowrap">${code}</span></td></tr></table></td></tr>
<tr><td class="cc-m" style="padding:12px 28px 24px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#6b625a;text-align:center">Caduca en <b>${CODE_MIN} minutos</b> y solo sirve una vez.<br>Toca el código para seleccionarlo y copiarlo.</td></tr>
<tr><td style="padding:0 28px"><div class="cc-line" style="border-top:1px solid #efe7e1;font-size:0;line-height:0">&nbsp;</div></td></tr>
<tr><td class="cc-m" style="padding:18px 28px 26px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;color:#6b625a">
🔒 <b>Por tu seguridad:</b> nadie de ComidaCerca te pedirá este código por teléfono, WhatsApp ni correo. Si no lo has pedido tú, ignora este mensaje: tu cuenta sigue protegida.</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px"><tr><td class="cc-f" style="padding:18px 24px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#8a8078;text-align:center">
<b class="cc-red" style="color:#e8452c">ComidaCerca</b> · Comida rica, cerca de ti<br>
<a href="${WEB}" style="color:#8a8078;text-decoration:underline">${esc(host)}</a><br>
Recibes este correo porque se pidió un código para esta dirección en ${esc(host)}. Es un mensaje automático: no respondas a él.</td></tr></table>
</td></tr></table></body></html>`;
  const text = `${titulo}\n\n${intro}\n\nTu código de verificación es: ${code}\n\nCaduca en ${CODE_MIN} minutos y solo sirve una vez.\n\n` +
    `Por tu seguridad: nadie de ComidaCerca te pedirá este código. Si no lo has pedido tú, ignora este mensaje.\n\n— ComidaCerca · Comida rica, cerca de ti\n${WEB}\n`;
  return { html, text, subject: `${code} es tu código de verificación de ComidaCerca` };
}
function sendMail(to, code, nuevo) {
  return new Promise((ok, ko) => {
    const m = mailBody(code, nuevo);
    const b64 = t => "=?UTF-8?B?" + Buffer.from(t).toString("base64") + "?=";
    const fromAddr = (MAIL_FROM.match(/<([^>]+)>/) || [, MAIL_FROM])[1];
    const fromName = (MAIL_FROM.match(/^\s*"?([^"<]+?)"?\s*</) || [, ""])[1];
    const dom = fromAddr.split("@")[1] || "comidacerca.com";
    const b = "cc" + crypto.randomBytes(8).toString("hex");
    const wrap = t => Buffer.from(t).toString("base64").replace(/.{76}/g, "$&\r\n");
    const msg = [`From: ${fromName ? b64(fromName) + " " : ""}<${fromAddr}>`, `To: <${to}>`, `Subject: ${b64(m.subject)}`, `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
      `Message-ID: <${Date.now().toString(36)}.${crypto.randomBytes(6).toString("hex")}@${dom}>`, "Auto-Submitted: auto-generated", "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${b}"`, "",
      `--${b}`, "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", wrap(m.text),
      `--${b}`, "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "", wrap(m.html), `--${b}--`, ""].join("\r\n");
    if (SMTP.host && SMTP.user && SMTP.pass)
      return smtp().sendMail({ envelope: { from: fromAddr, to: [to] }, raw: msg }).then(() => ok(), e => ko(new Error("smtp " + (e.code || "") + " " + String(e.message).slice(0, 200))));
    const p = spawn(SENDMAIL, ["-t", "-i", "-f", fromAddr]);
    let err = ""; p.stderr.on("data", d => (err += d)); p.stdout.on("data", d => (err += d));
    p.on("error", ko);
    p.on("close", c => c === 0 ? ok() : ko(new Error("sendmail " + c + " " + err.slice(0, 300))));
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
async function requestCode(b, ip, payload) {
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
  const r = await q("INSERT INTO verify_codes (dest, via, code_hash, ip, expires, created_at, payload) VALUES (?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, UTC_TIMESTAMP(), ?)", [dest, via, sha(dest + ":" + code), ip, CODE_MIN, payload ? JSON.stringify(payload) : null]);
  try {
    if (DEV) console.log(`[DEV] código para ${dest}: ${code}`);
    else if (via === "email") await sendMail(dest, code, payload ? true : !acc); else await sendSms(dest, code);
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
  if (c.payload) throw bad("Este código es para crear tu cuenta: escríbelo en «Crear cuenta».");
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
  await q("UPDATE customers SET last_login = UTC_TIMESTAMP(), hist_desde = NULL WHERE id = ?", [cu.id]);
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
  if (cu && cu.pass) throw new E(409, "Esta cuenta tiene contraseña. Entra con ella.");
  const nuevo = !cu;
  if (!cu) {
    try { await q(`INSERT INTO customers (${col}, name, created_at) VALUES (?, ?, UTC_TIMESTAMP())`, [dest, name]); } catch (e) { if (e.code !== "ER_DUP_ENTRY") throw e; }
    cu = await one(`SELECT * FROM customers WHERE ${col} = ?`, [dest]);
  }
  await q("UPDATE customers SET last_login = UTC_TIMESTAMP() WHERE id = ?", [cu.id]);
  l.push(Date.now()); quickIp.set(ip, l);
  return { token: await newSession(cu.id, 0), cliente: pub(cu), nuevo, id: cu.id };
}

const pub = c => ({ nombre: c.name, email: c.email || "", tel: c.phone ? c.phone.replace(/^\+34/, "") : "", clave: !!c.pass });

// ---------- Contraseña: crear cuenta, entrar y cambiarla
// Sesiones: verified 0 = sin comprobar (registro rápido), 1 = con código, 2 = con contraseña
const PASS_MIN = 8;
function passOk(p) {
  p = String(p || "");
  if (p.length < PASS_MIN) throw bad(`La contraseña necesita al menos ${PASS_MIN} caracteres`);
  if (p.length > 100) throw bad("La contraseña es demasiado larga");
  if (/^(\d)\1+$|^12345678|^password|^contrase/i.test(p)) throw bad("Esa contraseña es muy fácil de adivinar. Prueba otra.");
  return p;
}
// Crear cuenta en 2 pasos: 1) datos → código al correo; 2) código → se crea la cuenta (así el correo es de verdad suyo)
async function register(b, ip) {
  const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (name.length < 2) throw bad("Escribe tu nombre");
  if (!String(b.email || "").trim()) throw bad("Escribe tu correo");
  const email = normDest("email", b.email);
  const hash = A.hash(passOk(b.pass));
  const cu = await one("SELECT pass, active FROM customers WHERE email = ?", [email]);
  if (cu && cu.pass) throw new E(409, "Ese correo ya tiene cuenta. Entra con tu contraseña.");
  if (cu && !cu.active) throw new E(403, "Esta cuenta está desactivada. Llámanos si necesitas ayuda.");
  const r = await requestCode({ via: "email", dest: email, web: b.web, ms: b.ms }, ip, { name, hash });
  return { ok: true, pendiente: true, masked: r.masked, wait: r.wait };
}
async function registerVerify(b) {
  const email = normDest("email", b.email);
  const code = String(b.code || "").replace(/\D/g, "");
  if (code.length !== 6) throw bad("El código tiene 6 números");
  const c = await one("SELECT * FROM verify_codes WHERE dest = ? AND used = 0 AND expires > UTC_TIMESTAMP() ORDER BY id DESC LIMIT 1", [email]);
  if (!c || !c.payload) throw bad("El código ha caducado. Pide uno nuevo.");
  if (c.tries >= MAX_TRIES) throw new E(429, "Demasiados intentos. Pide un código nuevo.");
  if (!crypto.timingSafeEqual(Buffer.from(c.code_hash, "hex"), Buffer.from(sha(email + ":" + code), "hex"))) {
    await q("UPDATE verify_codes SET tries = tries + 1 WHERE id = ?", [c.id]);
    const left = MAX_TRIES - c.tries - 1;
    throw bad(left > 0 ? `Código incorrecto. Te quedan ${left} intento${left > 1 ? "s" : ""}.` : "Código incorrecto. Pide uno nuevo.");
  }
  const used = await q("UPDATE verify_codes SET used = 1 WHERE id = ? AND used = 0", [c.id]);
  if (!used.affectedRows) throw bad("El código ya se ha usado. Pide uno nuevo.");
  const { name, hash } = JSON.parse(c.payload);
  let cu = await one("SELECT * FROM customers WHERE email = ?", [email]);
  if (cu && cu.pass) throw new E(409, "Ese correo ya tiene cuenta. Entra con tu contraseña.");
  if (cu && !cu.active) throw new E(403, "Esta cuenta está desactivada.");
  const nuevo = !cu;
  if (cu) await q("UPDATE customers SET name = ?, pass = ?, hist_desde = NULL, last_login = UTC_TIMESTAMP() WHERE id = ?", [name, hash, cu.id]);
  else { try { const r = await q("INSERT INTO customers (email, name, pass, created_at, last_login) VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())", [email, name, hash]); cu = { id: r.insertId }; } catch (e) { if (e.code === "ER_DUP_ENTRY") throw new E(409, "Ese correo ya tiene cuenta. Entra con tu contraseña."); throw e; } }
  cu = await one("SELECT * FROM customers WHERE id = ?", [cu.id]);
  return { token: await newSession(cu.id, 1), cliente: pub(cu), nuevo, id: cu.id };
}
async function login(b) {
  const u = String(b.user || "").trim();
  if (!u) throw bad("Escribe tu correo");
  if (!u.includes("@")) throw bad("De momento se entra con el correo. Escribe tu correo.");
  const dest = normDest("email", u);
  const cu = await one("SELECT * FROM customers WHERE email = ?", [dest]);
  if (cu && !cu.pass && b.pass) throw new E(409, "Esta cuenta aún no tiene contraseña. Pulsa «Crear cuenta» con este correo para ponerle una.");
  if (!cu || !A.verify(String(b.pass || ""), cu.pass)) throw bad("Correo o contraseña incorrectos");
  if (!cu.active) throw new E(403, "Esta cuenta está desactivada. Llámanos si necesitas ayuda.");
  await q("UPDATE customers SET last_login = UTC_TIMESTAMP() WHERE id = ?", [cu.id]);
  return { token: await newSession(cu.id, 2), cliente: pub(cu), nuevo: false };
}
// Cambiar o poner contraseña. Con sesión por código (te acabamos de mandar uno) no hace falta la actual: así se recupera.
async function setPassword(cli, b, token) {
  const nueva = passOk(b.nueva);
  if (cli.pass && cli.s_verified !== 1 && !A.verify(String(b.actual || ""), cli.pass)) throw bad("La contraseña actual no es correcta");
  await q("UPDATE customers SET pass = ?" + (cli.s_verified ? "" : ", hist_desde = COALESCE(hist_desde, ?)") + " WHERE id = ?", cli.s_verified ? [A.hash(nueva), cli.id] : [A.hash(nueva), cli.s_created, cli.id]);
  // Se cierran las demás sesiones (por si alguien más tenía la cuenta abierta)
  await q("DELETE FROM customer_sessions WHERE customer_id = ? AND token_hash <> ?", [cli.id, sha(token)]);
  if (!cli.s_verified) await q("UPDATE customer_sessions SET verified = 2 WHERE token_hash = ?", [sha(token)]);
}
async function fromToken(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return one("SELECT c.*, s.verified AS s_verified, s.created_at AS s_created FROM customer_sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token_hash = ? AND s.expires > UTC_TIMESTAMP() AND c.active = 1", [sha(token)]);
}
async function logout(token) { if (token && /^[a-f0-9]{64}$/.test(token)) await q("DELETE FROM customer_sessions WHERE token_hash = ?", [sha(token)]); }

module.exports = { E, init, channels, requestCode, verifyCode, quick, fromToken, logout, pub, normDest, register, registerVerify, login, setPassword };
