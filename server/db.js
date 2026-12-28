// Base de datos de ComidaCerca (MariaDB/MySQL). La contraseña llega por variables de entorno.
"use strict";
const mysql = require("mysql2/promise");

const cfg = {
  host: process.env.DB_HOST || "localhost",
  port: +process.env.DB_PORT || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  charset: "utf8mb4",
  connectionLimit: 5,
  waitForConnections: true,
  enableKeepAlive: true,
  maxIdle: 2,
  idleTimeout: 20000, // el hosting corta conexiones inactivas a los 60 s
  dateStrings: true,
  timezone: "Z"
};
let pool = null;
const dead = e => !!e && (["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "EPIPE", "ER_CMD_CONNECTION_CLOSED"].includes(e.code) || /closed state|Pool is closed/i.test(e.message || ""));
function getPool() { if (!pool) pool = mysql.createPool(cfg); return pool; }

async function q(sql, params = []) {
  for (let i = 0; ; i++) {
    try { const [rows] = await getPool().query(sql, params); return rows; }
    catch (e) { if (dead(e) && i < 2) { try { await pool.end(); } catch (_) {} pool = null; continue; } throw e; }
  }
}
const one = async (sql, p) => (await q(sql, p))[0] || null;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (k VARCHAR(64) PRIMARY KEY, v MEDIUMTEXT)`,
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(60) NOT NULL UNIQUE, name VARCHAR(120) NOT NULL,
    pass VARCHAR(255) NOT NULL, role VARCHAR(40) DEFAULT '', perms TEXT, kitchen_id INT NULL,
    phone VARCHAR(30) DEFAULT '', active TINYINT NOT NULL DEFAULT 1, is_owner TINYINT NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, last_login DATETIME NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash CHAR(64) PRIMARY KEY, user_id INT NOT NULL, expires DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, INDEX(user_id))`,
  `CREATE TABLE IF NOT EXISTS kitchens (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL, address VARCHAR(255) DEFAULT '',
    phone VARCHAR(30) DEFAULT '', lat DOUBLE NULL, lon DOUBLE NULL, active TINYINT NOT NULL DEFAULT 1, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS zones (cp VARCHAR(10) PRIMARY KEY, muni VARCHAR(120) DEFAULT '', lat DOUBLE NULL, lon DOUBLE NULL,
    kitchen_id INT NULL, active TINYINT NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS categories (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, image VARCHAR(255) DEFAULT '',
    sort INT DEFAULT 0, active TINYINT NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS brands (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL, tipo VARCHAR(120) DEFAULT '',
    color VARCHAR(9) DEFAULT '#1d1a17', cover VARCHAR(255) DEFAULT '', cats TEXT, envio DECIMAL(6,2) DEFAULT 0, minimo DECIMAL(6,2) DEFAULT 0,
    t_min INT DEFAULT 25, t_max INT DEFAULT 35, promo VARCHAR(80) DEFAULT '', featured TINYINT DEFAULT 0, active TINYINT NOT NULL DEFAULT 1, sort INT DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS dishes (id INT AUTO_INCREMENT PRIMARY KEY, brand_id INT NOT NULL, section VARCHAR(80) DEFAULT 'Carta',
    name VARCHAR(120) NOT NULL, descr TEXT, price DECIMAL(8,2) NOT NULL DEFAULT 0, image VARCHAR(255) DEFAULT '', tag VARCHAR(40) DEFAULT '',
    popular TINYINT DEFAULT 0, active TINYINT NOT NULL DEFAULT 1, sort INT DEFAULT 0, options MEDIUMTEXT, INDEX(brand_id))`,
  `CREATE TABLE IF NOT EXISTS promos (id INT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(80) NOT NULL, subtitle VARCHAR(140) DEFAULT '',
    image VARCHAR(255) DEFAULT '', brand_id INT NULL, color VARCHAR(9) DEFAULT '#e8452c', active TINYINT NOT NULL DEFAULT 1, sort INT DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS coupons (id INT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(30) NOT NULL UNIQUE, kind VARCHAR(10) NOT NULL DEFAULT 'fijo',
    value DECIMAL(8,2) NOT NULL DEFAULT 0, min DECIMAL(8,2) DEFAULT 0, max_uses INT NULL, uses INT NOT NULL DEFAULT 0, expires DATE NULL,
    active TINYINT NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS orders (id INT AUTO_INCREMENT PRIMARY KEY, token CHAR(32) NOT NULL UNIQUE, status VARCHAR(20) NOT NULL DEFAULT 'nuevo',
    kitchen_id INT NULL, rider_id INT NULL, customer VARCHAR(120), phone VARCHAR(30), address VARCHAR(200), floor VARCHAR(80), cp VARCHAR(10),
    muni VARCHAR(120), lat DOUBLE NULL, lon DOUBLE NULL, notes VARCHAR(400), when_txt VARCHAR(20), pay_method VARCHAR(20), change_for VARCHAR(20),
    items MEDIUMTEXT, subtotal DECIMAL(8,2), delivery DECIMAL(8,2), service DECIMAL(8,2), discount DECIMAL(8,2), tip DECIMAL(8,2), total DECIMAL(8,2),
    coupon VARCHAR(30), eta_max INT, rating TINYINT NULL, cancel_reason VARCHAR(200), ip VARCHAR(45),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, accepted_at DATETIME NULL, preparing_at DATETIME NULL, ready_at DATETIME NULL,
    out_at DATETIME NULL, delivered_at DATETIME NULL, cancelled_at DATETIME NULL, INDEX(status), INDEX(created_at), INDEX(kitchen_id), INDEX(rider_id))`,
  // Repartidores: turno y última posición (la manda su móvil cada ~10 s)
  `CREATE TABLE IF NOT EXISTS rider_state (user_id INT PRIMARY KEY, on_shift TINYINT NOT NULL DEFAULT 0, lat DOUBLE NULL, lon DOUBLE NULL,
    acc INT NULL, speed DOUBLE NULL, pos_at DATETIME NULL, shift_at DATETIME NULL)`,
  `ALTER TABLE orders ADD COLUMN assigned_at DATETIME NULL`,
  `ALTER TABLE orders ADD COLUMN rider_seen_at DATETIME NULL`,
  `ALTER TABLE orders ADD COLUMN geo_ok TINYINT NOT NULL DEFAULT 0`,
  // Precio del envío de ese código postal (vacío = el de la marca)
  `ALTER TABLE zones ADD COLUMN envio DECIMAL(6,2) NULL`,
  // Cupón «solo una vez por cliente» (por cuenta o por teléfono)
  `ALTER TABLE coupons ADD COLUMN una_vez TINYINT NOT NULL DEFAULT 0`
];

const DEFAULTS = {
  nombre: "ComidaCerca", abierto: "1", telefono: "", whatsapp: "", email: "", ciudad: "Madrid",
  envio_gratis: "25", servicio: "0.55", envio_km: "[[2,2.99],[4,3.99],[6,4.99],[9,5.99],[12,6.99]]", segunda_pct: "20", horario: "Todos los días de 12:00 a 00:00",
  pagos: JSON.stringify(["efectivo", "tarjeta", "bizum"]), solo_cuenta: "0", registro_rapido: "1", aviso: "Versión de prueba", legal_aviso: "", legal_privacidad: ""
};

async function init() {
  // Las columnas nuevas se añaden una vez; si ya existen, se sigue (vale para MariaDB y MySQL)
  for (const s of SCHEMA) { try { await q(s); } catch (e) { if (e.code !== "ER_DUP_FIELDNAME") throw e; } }
  for (const [k, v] of Object.entries(DEFAULTS)) await q("INSERT IGNORE INTO settings (k, v) VALUES (?, ?)", [k, v]);
  await q("DELETE FROM sessions WHERE expires < UTC_TIMESTAMP()");
}
async function settings() { const r = await q("SELECT k, v FROM settings"); const o = {}; r.forEach(x => (o[x.k] = x.v)); return o; }

module.exports = { q, one, init, settings, DEFAULTS };
