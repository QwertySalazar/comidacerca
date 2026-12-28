// Servidor de ComidaCerca: catálogo público, pedidos y panel de administración.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const db = require("./db");
const A = require("./auth");
const C = require("./clientes");
const P = require("./premios");
const PU = require("./puente"); // puente temporal con Control Delivery
const PF = require("./perfiles"); // perfil de clientes (su panel y la ficha en el panel de gestión)
const { q, one } = db;

const BASE = (process.env.BASE_PATH || "/comidacerca/api").replace(/\/$/, "");
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, "uploads");
const STATUS = ["nuevo", "en_cocina", "preparando", "listo", "en_camino", "entregado"];
const STAMP = { en_cocina: "accepted_at", preparando: "preparing_at", listo: "ready_at", en_camino: "out_at", entregado: "delivered_at", cancelado: "cancelled_at" };
const PAYS = { efectivo: "Efectivo", tarjeta: "Tarjeta (datáfono)", bizum: "Bizum" };

// ---------- Utilidades HTTP
class E extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const bad = m => new E(400, m);
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" });
  res.end(body);
}
function readBody(req, limit) {
  return new Promise((ok, ko) => {
    let n = 0; const chunks = [];
    req.on("data", c => { n += c.length; if (n > limit) { ko(new E(413, "Demasiado grande")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { if (!n) return ok({}); try { ok(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch (e) { ko(bad("JSON no válido")); } });
    req.on("error", ko);
  });
}
const ipOf = req => String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
const clientToken = req => String(req.headers["x-cliente"] || "").trim();
const bearer = req => { const h = req.headers.authorization || ""; return h.startsWith("Bearer ") ? h.slice(7).trim() : ""; };

// ---------- Validación
const str = (v, max, req, label) => { v = v == null ? "" : String(v).trim(); if (req && !v) throw bad(`Falta: ${label}`); if (v.length > max) throw bad(`${label}: máximo ${max} caracteres`); return v; };
const num = (v, label, { min = -1e9, max = 1e9, nullable = false } = {}) => {
  if ((v === "" || v == null) && nullable) return null;
  const n = Number(String(v).replace(",", ".")); if (!isFinite(n) || n < min || n > max) throw bad(`${label}: número no válido`); return n;
};
const bool = v => (v === true || v === 1 || v === "1" || v === "true" || v === "on") ? 1 : 0;
const img = v => { v = str(v, 255, false, "Imagen"); if (v && !/^(uploads\/[a-z0-9_-]+\.(webp|jpg|png)|img\/[a-z0-9_-]+\.webp|https:\/\/[^\s"'<>]+)$/i.test(v)) throw bad("Imagen no válida"); return v; };
const color = v => { v = str(v || "#1d1a17", 9, false, "Color"); if (!/^#[0-9a-f]{6}$/i.test(v)) throw bad("Color no válido"); return v; };
function options(v) {
  let g = v; if (typeof g === "string") { try { g = JSON.parse(g || "[]"); } catch (e) { throw bad("Opciones no válidas"); } }
  if (!Array.isArray(g)) g = [];
  if (g.length > 12) throw bad("Máximo 12 grupos de opciones");
  return JSON.stringify(g.map(x => {
    const items = (Array.isArray(x.items) ? x.items : []).slice(0, 30).map(it => ({ n: str(it.n, 60, true, "Nombre de opción"), p: Math.round(num(it.p || 0, "Precio de opción", { min: 0, max: 999 }) * 100) / 100 }));
    if (!items.length) throw bad(`El grupo «${x.t || ""}» no tiene opciones`);
    const tipo = x.tipo === "varios" ? "varios" : "uno";
    return { t: str(x.t, 60, true, "Nombre del grupo"), tipo, req: tipo === "uno" && !!x.req, max: tipo === "varios" ? Math.max(1, Math.min(items.length, parseInt(x.max) || items.length)) : 1, items };
  }));
}
function coerce(type, v, label) {
  const [t, extra] = type.split(":");
  const reqd = t.endsWith("*"), base = t.replace(/[*?]$/, ""), nullable = t.endsWith("?");
  switch (base) {
    case "str": return str(v, +extra || 255, reqd, label);
    case "text": return str(v, 2000, reqd, label);
    case "int": return nullable && (v === "" || v == null) ? null : Math.round(num(v ?? 0, label, { min: -1e6, max: 1e7 }));
    case "num": return num(v, label, { nullable: true });
    case "money": return Math.round(num(v || 0, label, { min: 0, max: 99999 }) * 100) / 100;
    case "bool": return bool(v);
    case "img": return img(v);
    case "color": return color(v);
    case "json": return JSON.stringify(Array.isArray(v) ? v.map(x => String(x).slice(0, 40)).slice(0, 30) : []);
    case "options": return options(v);
    case "enum": { const ok = extra.split(","); if (!ok.includes(v)) throw bad(`${label}: valor no válido`); return v; }
    case "code": { v = str(v, 30, true, label).toUpperCase(); if (!/^[A-Z0-9_-]{3,30}$/.test(v)) throw bad("Código: solo letras, números y guiones (3-30)"); return v; }
    case "date": { if (!v) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad(`${label}: fecha no válida`); return v; }
    default: throw new Error("tipo " + type);
  }
}

// ---------- Entidades editables desde el panel (los cupones-premio personales no salen en la lista de cupones)
const ENT = {
  kitchens: { perm: "cocinas", label: "cocina", order: "active DESC, name", f: { name: "str*:120", address: "str:255", phone: "str:30", lat: "num?", lon: "num?", active: "bool" } },
  categories: { perm: "carta", label: "categoría", order: "sort, id", f: { name: "str*:80", image: "img", sort: "int", active: "bool" } },
  brands: { perm: "carta", label: "marca", order: "sort, id", f: { name: "str*:120", tipo: "str:120", color: "color", cover: "img", cats: "json", envio: "money", minimo: "money", t_min: "int", t_max: "int", promo: "str:80", featured: "bool", active: "bool", sort: "int" } },
  dishes: { perm: "carta", label: "plato", order: "brand_id, sort, id", filter: ["brand_id"], f: { brand_id: "int", section: "str*:80", name: "str*:120", descr: "text", price: "money", image: "img", tag: "str:40", popular: "bool", active: "bool", sort: "int", options: "options" } },
  promos: { perm: "ofertas", label: "oferta", order: "sort, id", f: { title: "str*:80", subtitle: "str:140", image: "img", brand_id: "int?", color: "color", active: "bool", sort: "int" } },
  coupons: { perm: "ofertas", label: "cupón", order: "active DESC, code", where: "customer_id IS NULL", f: { code: "code*", kind: "enum:fijo,pct", value: "money", min: "money", max_uses: "int?", una_vez: "bool", expires: "date?", active: "bool" } }
};
const LABELS = { name: "Nombre", address: "Dirección", phone: "Teléfono", title: "Título", section: "Sección", code: "Código", price: "Precio", value: "Valor" };

// ---------- Utilidades de negocio
const km = (a, b) => { const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lon - a.lon) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const r2 = n => Math.round(n * 100) / 100;
const madridOffsetMin = () => { const d = new Date(); const m = new Date(d.toLocaleString("en-US", { timeZone: "Europe/Madrid" })); const u = new Date(d.toLocaleString("en-US", { timeZone: "UTC" })); return Math.round((m - u) / 60000); };
const madridDayStartUTC = (daysAgo = 0) => { const off = madridOffsetMin(); const now = new Date(Date.now() + off * 60000); now.setUTCHours(0, 0, 0, 0); return new Date(now.getTime() - off * 60000 - daysAgo * 86400000).toISOString().slice(0, 19).replace("T", " "); };
const orderCode = id => "#" + (1000 + id);
function parseItems(o) { try { return JSON.parse(o.items || "[]"); } catch (e) { return []; } }

// Dirección exacta con CartoCiudad (gratis, IGN). Si no se encuentra en ese CP, se usa el centro del CP.
const inArea = (lat, lon) => lat > 35 && lat < 44.5 && lon > -10 && lon < 5; // España peninsular y Baleares
async function geocode(address, cp, muni, center) {
  const clean = address.replace(/\s+/g, " ").trim();
  // Se busca «dirección, municipio» (con el CP delante CartoCiudad a veces no encuentra nada) y se exige el mismo CP,
  // o que quede a menos de 1,5 km del centro del CP (los CP de la web son aproximados).
  for (const qy of [`${clean}, ${muni || "Madrid"}`, `${clean}, ${cp}`]) {
    try {
      const url = "https://www.cartociudad.es/geocoder/api/geocoder/candidates?" + new URLSearchParams({ q: qy, limit: "8", no_process: "municipio,poblacion,toponimo,ngbe,refcatastral,expendeduria" });
      const r = await fetch(url, { headers: { "User-Agent": "ComidaCerca/1.0" }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) continue;
      const list = (await r.json() || []).filter(x => typeof x.lat === "number" && typeof x.lng === "number" && x.lat && inArea(x.lat, x.lng));
      const near = x => String(x.postalCode || "") === cp || (center && center.lat != null && km(center, { lat: x.lat, lon: x.lng }) < 1.5);
      const ok = list.filter(near);
      const best = ok.find(x => x.type === "portal") || ok[0];
      if (best) return { lat: best.lat, lon: best.lng, exact: best.type === "portal" };
    } catch (e) {}
  }
  return null;
}

async function couponCheck(code, sub, cli, phone) {
  code = String(code || "").trim().toUpperCase(); if (!code) return null;
  const c = await one("SELECT * FROM coupons WHERE code = ? AND active = 1", [code]);
  if (!c) throw bad("Ese cupón no existe");
  const why = await P.checkPersonal(c, cli); if (why) throw bad(why);
  if (c.expires && c.expires < new Date().toISOString().slice(0, 10)) throw bad("Ese cupón ha caducado");
  if (c.max_uses != null && c.uses >= c.max_uses) throw bad("Ese cupón ya se ha agotado");
  // «Solo una vez por cliente»: no vale si ya hay un pedido (no cancelado) con este cupón de la misma cuenta o del mismo teléfono
  if (+c.una_vez) {
    const ph = String(phone || (cli && cli.phone) || "").replace(/\D/g, "").slice(-9);
    const w = [], a = [c.code];
    if (cli) { w.push("customer_id = ?"); a.push(cli.id); }
    if (ph.length === 9) { w.push("RIGHT(REGEXP_REPLACE(phone, '[^0-9]', ''), 9) = ?"); a.push(ph); }
    if (w.length && await one(`SELECT id FROM orders WHERE coupon = ? AND status <> 'cancelado' AND (${w.join(" OR ")}) LIMIT 1`, a)) throw bad("Este cupón es solo para tu primer pedido y ya lo has usado");
  }
  if (sub < +c.min) throw bad(`Este cupón es para pedidos desde ${(+c.min).toFixed(2).replace(".", ",")} €`);
  const desc = c.kind === "pct" ? r2(sub * Math.min(100, +c.value) / 100) : Math.min(sub, +c.value);
  return { code: c.code, desc, kind: c.kind, value: +c.value, min: +c.min, txt: c.label ? `${c.label}: ${(+c.value).toFixed(2).replace(".", ",")} € de descuento` : c.kind === "pct" ? `${+c.value} % de descuento` : `${(+c.value).toFixed(2).replace(".", ",")} € de descuento` };
}

// ---------- Rutas públicas
async function catalog() {
  const s = await db.settings();
  const pr = await P.cfg();
  const [brands, dishes, cats, promos, kitchens, zones, ratings] = await Promise.all([
    q("SELECT * FROM brands WHERE active = 1 ORDER BY sort, id"),
    q("SELECT d.* FROM dishes d JOIN brands b ON b.id = d.brand_id WHERE d.active = 1 AND b.active = 1 ORDER BY d.sort, d.id"),
    q("SELECT id, name, image FROM categories WHERE active = 1 ORDER BY sort, id"),
    q("SELECT title, subtitle, image, brand_id, color FROM promos WHERE active = 1 ORDER BY sort, id"),
    q("SELECT id, name, lat, lon FROM kitchens WHERE active = 1"),
    q("SELECT cp, muni, lat, lon, envio FROM zones WHERE active = 1 AND kitchen_id IS NOT NULL ORDER BY cp"),
    q("SELECT items, rating FROM orders WHERE rating IS NOT NULL ORDER BY id DESC LIMIT 2000")
  ]);
  const rate = {};
  ratings.forEach(o => { const seen = new Set(parseItems(o).map(i => i.bid)); seen.forEach(b => { (rate[b] = rate[b] || { s: 0, n: 0 }); rate[b].s += o.rating; rate[b].n++; }); });
  const Z = {}; zones.forEach(z => (Z[z.cp] = z.envio == null ? [z.muni, z.lat, z.lon] : [z.muni, z.lat, z.lon, +z.envio]));
  let pagos = []; try { pagos = JSON.parse(s.pagos); } catch (e) {}
  return {
    settings: { nombre: s.nombre, abierto: s.abierto === "1", telefono: s.telefono, whatsapp: s.whatsapp || "", email: s.email, ciudad: s.ciudad, envio_gratis: +s.envio_gratis || 0, servicio: +s.servicio || 0, envio_km: kmTiers(s), segunda_pct: +s.segunda_pct || 0, horario: s.horario, pagos: pagos.filter(p => PAYS[p]).map(p => ({ id: p, n: PAYS[p] })), aviso: s.aviso, legal_aviso: s.legal_aviso, legal_privacidad: s.legal_privacidad,
      premios: { fid: pr.fid.on ? { n: pr.fid.n, valor: pr.fid.valor, txt: pr.fid.txt } : null, ref: pr.ref.on ? { amigo: pr.ref.amigo, min: pr.ref.min, valor: pr.ref.valor, txt: pr.ref.txt } : null },
      cuenta: { clave: true, obligatoria: s.solo_cuenta === "1", rapido: s.registro_rapido === "1", ...C.channels() } },
    restaurantes: brands.map(b => {
      let cats = []; try { cats = JSON.parse(b.cats || "[]"); } catch (e) {}
      const rt = rate[b.id];
      return { id: "m" + b.id, bid: b.id, nombre: b.name, tipo: b.tipo, cat: cats.map(String), cover: b.cover, color: b.color, envio: +b.envio, minimo: +b.minimo, tiempo: [b.t_min, b.t_max], promo: b.promo, destacado: !!b.featured, rating: rt ? Math.round(rt.s / rt.n * 10) / 10 : null, opiniones: rt ? rt.n : 0,
        platos: dishes.filter(d => d.brand_id === b.id).map(d => { let op = []; try { op = JSON.parse(d.options || "[]"); } catch (e) {} return { id: "d" + d.id, sec: d.section || "Carta", n: d.name, d: d.descr || "", p: bebPrice(d.section, d.price), img: d.image, pop: !!d.popular, tag: d.tag, op }; }) };
    }).filter(r => r.platos.length),
    categorias: cats.map(c => ({ id: String(c.id), n: c.name, img: c.image })),
    promos: promos.map(p => ({ t: p.title, s: p.subtitle, img: p.image, r: p.brand_id ? "m" + p.brand_id : null, c: p.color })),
    cocinas: kitchens.filter(k => k.lat != null && k.lon != null).map(k => ({ n: k.name, lat: k.lat, lon: k.lon })),
    zonas: Z
  };
}

// "Lleva otro y ahorra": por cada 2 unidades del mismo plato, una sale con segunda_pct % de descuento (la más barata).
// No aplica a bebidas, extras/salsas ni a platos 2x1. La misma regla está en app.js (segundaDesc).
const RX_BEB = /bebida|refresco|cerveza|licor|vino/i;
// Las bebidas nunca bajan de 1,99 € (al guardar en el panel, en la carta y al cobrar)
const BEB_MIN = 1.99;
const bebPrice = (sec, p) => (RX_BEB.test(sec || "") ? Math.max(BEB_MIN, +p) : +p);
async function bebFloor() {
  const low = await q("SELECT id, section FROM dishes WHERE price < ?", [BEB_MIN]);
  const ids = low.filter(d => RX_BEB.test(d.section || "")).map(d => d.id);
  if (ids.length) await q(`UPDATE dishes SET price = ? WHERE id IN (${ids.map(() => "?").join(",")})`, [BEB_MIN, ...ids]);
  return ids.length;
}
function segundaDesc(lines, D, pct) {
  pct = Math.max(0, Math.min(90, +pct || 0)); if (!pct) return 0;
  const by = {};
  for (const l of lines) {
    const d = D[parseInt(l.did.slice(1))]; const sec = d.section || "";
    if (d.tag === "2x1" || RX_BEB.test(sec) || /extra|salsa/i.test(sec)) continue;
    const g = (by[l.did] = by[l.did] || { n: 0, min: Infinity }); g.n += l.q; g.min = Math.min(g.min, l.unit);
  }
  return r2(Object.values(by).reduce((a, g) => a + Math.floor(g.n / 2) * g.min * pct / 100, 0));
}

// Envío por distancia (en línea recta) desde la cocina más cercana: [[hasta km, precio], ...]. Más lejos = el último precio
const KM_DEF = [[2, 2.99], [4, 3.99], [6, 4.99], [9, 5.99], [12, 6.99]];
function kmTiers(s) {
  try { const t = JSON.parse(s.envio_km || ""); if (Array.isArray(t) && t.length) return t.map(([k, p]) => [+k, +p]).filter(([k, p]) => k > 0 && p >= 0).sort((a, b) => a[0] - b[0]); } catch (e) {}
  return KM_DEF;
}
const envioKm = (tiers, d) => (tiers.find(([k]) => d <= k + 1e-9) || tiers[tiers.length - 1])[1];

const orderLimit = new Map();
async function createOrder(b, ip, cli) {
  const s = await db.settings();
  if (s.abierto !== "1") throw bad("Ahora mismo estamos cerrados. Vuelve más tarde.");
  // Anti-bots: con «solo con cuenta» activado hay que entrar con un código enviado al móvil o al correo
  if (!cli && s.solo_cuenta === "1" && (s.registro_rapido === "1" || C.channels().email || C.channels().sms)) throw new E(401, "Para pedir, entra con tu móvil o tu correo. Te mandamos un código.");
  const lim = orderLimit.get(ip) || []; const recent = lim.filter(t => Date.now() - t < 10 * 60000);
  if (recent.length >= 5) throw new E(429, "Demasiados pedidos seguidos. Espera unos minutos.");
  const customer = str(b.nombre, 80, true, "Nombre");
  const phone = str(b.tel, 20, true, "Teléfono"); if (phone.replace(/\D/g, "").length < 9) throw bad("Revisa el teléfono");
  const address = str(b.dir, 160, true, "Dirección"), floor = str(b.piso, 60, false, "Piso"), notes = str(b.notas, 300, false, "Notas");
  const cp = str(b.cp, 5, true, "Código postal");
  const zone = await one("SELECT * FROM zones WHERE cp = ? AND active = 1", [cp]);
  if (!zone || !zone.kitchen_id) throw bad(`Aún no repartimos en el código postal ${cp}`);
  // Si el cliente compartió su ubicación (y está cerca de su CP) se usa ese punto exacto: geo_ok 3
  const gLat = Number(b.lat), gLon = Number(b.lon);
  const gps = b.lat != null && b.lon != null && Number.isFinite(gLat) && Number.isFinite(gLon) && inArea(gLat, gLon) && (zone.lat == null || km(zone, { lat: gLat, lon: gLon }) < 6);
  // Cocina más cercana a su ubicación (o al centro de su CP); la tienda calcula lo mismo para enseñar el envío
  const here = gps ? { lat: gLat, lon: gLon } : zone.lat != null ? { lat: zone.lat, lon: zone.lon } : null;
  const ks = await q("SELECT * FROM kitchens WHERE active = 1");
  if (!ks.length) throw bad("Ahora mismo no hay cocinas disponibles");
  const near = here ? ks.filter(k => k.lat != null && k.lon != null).map(k => ({ k, d: km(here, k) })).sort((a, c) => a.d - c.d)[0] : null;
  const kitchen = near ? near.k : ks.find(k => k.id === zone.kitchen_id) || ks[0];
  let pagos = []; try { pagos = JSON.parse(s.pagos); } catch (e) {}
  const pay = String(b.pago || ""); if (!pagos.includes(pay) || !PAYS[pay]) throw bad("Elige una forma de pago");
  const when = b.cuando === "ya" || !b.cuando ? "ya" : String(b.cuando); if (when !== "ya" && !/^\d{2}:\d{2}$/.test(when)) throw bad("Hora no válida");
  const tip = num(b.tip || 0, "Propina", { min: 0, max: 20 });
  const items = Array.isArray(b.items) ? b.items.slice(0, 60) : []; if (!items.length) throw bad("El pedido está vacío");
  const ids = [...new Set(items.map(i => parseInt(String(i.did).replace(/^d/, ""))).filter(Boolean))];
  const ds = ids.length ? await q(`SELECT d.*, b.name AS bname, b.envio, b.minimo, b.t_max, b.active AS bact FROM dishes d JOIN brands b ON b.id = d.brand_id WHERE d.id IN (${ids.map(() => "?").join(",")})`, ids) : [];
  const D = {}; ds.forEach(d => (D[d.id] = d));
  const lines = []; let sub = 0;
  for (const it of items) {
    const d = D[parseInt(String(it.did).replace(/^d/, ""))];
    if (!d || !d.active || !d.bact) throw bad("Algún plato ya no está disponible. Revisa tu pedido.");
    const qty = Math.round(num(it.qty, "Cantidad", { min: 1, max: 50 }));
    let groups = []; try { groups = JSON.parse(d.options || "[]"); } catch (e) {}
    const chosen = (Array.isArray(it.opts) ? it.opts : []).map(o => String(o.n || o));
    const picked = []; let extra = 0;
    groups.forEach(g => {
      const sel = g.items.filter(x => chosen.includes(x.n));
      if (g.tipo === "uno" && sel.length > 1) throw bad(`«${d.name}»: elige solo una opción en ${g.t}`);
      if (g.req && !sel.length) throw bad(`«${d.name}»: falta elegir ${g.t}`);
      if (g.tipo === "varios" && sel.length > g.max) throw bad(`«${d.name}»: máximo ${g.max} en ${g.t}`);
      sel.forEach(x => { picked.push({ n: x.n, p: +x.p || 0 }); extra += +x.p || 0; });
    });
    const unit = r2(bebPrice(d.section, d.price) + extra);
    lines.push({ did: "d" + d.id, bid: d.brand_id, n: d.name, brand: d.bname, q: qty, opts: picked, note: str(it.note, 140, false, "Nota"), unit, t: r2(unit * qty) });
    sub += unit * qty;
  }
  sub = r2(sub);
  const brandsIn = [...new Set(lines.map(l => l.bid))].map(id => ds.find(d => d.brand_id === id));
  const minimo = Math.max(...brandsIn.map(x => +x.minimo));
  if (sub < minimo) throw bad(`El pedido mínimo es ${minimo.toFixed(2).replace(".", ",")} €`);
  const envioGratis = +s.envio_gratis || 0;
  // Precio fijo del CP si lo tiene; si no, por distancia a la cocina más cercana; sin coordenadas, el de la marca
  const delivery = envioGratis && sub >= envioGratis ? 0 : zone.envio != null ? +zone.envio : near ? envioKm(kmTiers(s), near.d) : Math.max(...brandsIn.map(x => +x.envio));
  const service = +s.servicio || 0;
  const cup = b.cupon ? await couponCheck(b.cupon, sub, cli, phone) : null;
  const discount = r2((cup ? cup.desc : 0) + segundaDesc(lines, D, s.segunda_pct));
  const total = r2(Math.max(0, sub + delivery + service - discount + tip));
  const token = crypto.randomBytes(16).toString("hex");
  const g = gps ? { lat: gLat, lon: gLon } : await geocode(address, cp, zone.muni, zone);
  const lat = g ? g.lat : zone.lat, lon = g ? g.lon : zone.lon, geoOk = gps ? 3 : g ? (g.exact ? 2 : 1) : 0; // 3 = ubicación del cliente, 2 = portal exacto, 1 = calle, 0 = centro del CP
  const etaMax = Math.max(...brandsIn.map(x => +x.t_max || 35));
  const r = await q(`INSERT INTO orders (token, status, kitchen_id, customer_id, customer, phone, address, floor, cp, muni, lat, lon, geo_ok, notes, when_txt, pay_method, change_for, items, subtotal, delivery, service, discount, tip, total, coupon, eta_max, ip, created_at)
    VALUES (?, 'nuevo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
    [token, kitchen.id, cli ? cli.id : null, customer, phone, address, floor, cp, zone.muni, lat, lon, geoOk, notes, when, pay, str(b.cambio, 20, false, "Cambio"), JSON.stringify(lines), sub, delivery, service, discount, tip, total, cup ? cup.code : null, etaMax, ip]);
  if (cup) await q("UPDATE coupons SET uses = uses + 1 WHERE code = ?", [cup.code]);
  recent.push(Date.now()); orderLimit.set(ip, recent);
  PU.onCreated(r.insertId);
  if (cli) PF.rememberAddress(cli.id, address, floor, cp);
  return { token, code: orderCode(r.insertId), total };
}
async function publicOrder(token) {
  if (!/^[a-f0-9]{32}$/.test(token)) throw new E(404, "Pedido no encontrado");
  const o = await one(`SELECT o.*, k.name AS kname, k.lat AS klat, k.lon AS klon, u.name AS rname, rs.lat AS rlat, rs.lon AS rlon,
    TIMESTAMPDIFF(SECOND, rs.pos_at, UTC_TIMESTAMP()) AS rage FROM orders o LEFT JOIN kitchens k ON k.id = o.kitchen_id LEFT JOIN users u ON u.id = o.rider_id
    LEFT JOIN rider_state rs ON rs.user_id = o.rider_id WHERE o.token = ?`, [token]);
  if (!o) throw new E(404, "Pedido no encontrado");
  // Solo mientras va de camino y con señal de hace menos de 3 min
  const live = o.status === "en_camino" && o.rlat != null && o.rage != null && o.rage < 180 ? { lat: o.rlat, lon: o.rlon, age: o.rage } : null;
  return PU.decorate(o.id, { code: orderCode(o.id), status: o.status, cancel_reason: o.cancel_reason, created_at: o.created_at, accepted_at: o.accepted_at, preparing_at: o.preparing_at, ready_at: o.ready_at, out_at: o.out_at, delivered_at: o.delivered_at, cancelled_at: o.cancelled_at,
    kitchen: { n: o.kname || "Cocina", lat: o.klat, lon: o.klon }, dest: { lat: o.lat, lon: o.lon }, rider: o.rname ? o.rname.split(" ")[0] : null, rider_pos: live,
    lines: parseItems(o).map(l => ({ q: l.q, n: l.n, t: l.t, did: l.did, opts: l.opts, note: l.note })), total: +o.total, pago: PAYS[o.pay_method] || o.pay_method,
    dir: o.address + (o.floor ? ", " + o.floor : ""), cp: o.cp, muni: o.muni, eta_max: o.eta_max, rating: o.rating, now: new Date().toISOString().slice(0, 19).replace("T", " ") });
}

// Cuenta nueva con código de invitación: regalo para el amigo. No se manda el id interno.
async function withRef(r, ref) {
  if (r.nuevo && ref) { try { r.regalo = await P.onSignup(r.id, ref); } catch (e) { console.error("invitación:", e.message); } }
  delete r.id; return r;
}

// Repartidor de Control Delivery que lleva un pedido enlazado por el puente
const cdRider = id => { const n = PU.riderOf(id); return n ? n + " (Control Delivery)" : null; };

// ---------- Panel
function need(user, perm) { if (!user) throw new E(401, "Inicia sesión"); if (perm && !A.permsOf(user).includes(perm)) throw new E(403, "No tienes permiso para esto"); }
const has = (u, p) => A.permsOf(u).includes(p);

async function listOrders(user, qs) {
  const isMgr = has(user, "pedidos"), isRider = has(user, "reparto"), isKitchen = has(user, "cocina");
  if (!isMgr && !isRider && !isKitchen) throw new E(403, "No tienes permiso para ver pedidos");
  await PU.syncSoon();
  const w = [], p = [];
  const view = qs.get("view") || "activos";
  // Pantalla de cocina: solo lo que la central ya ha mandado a cocina
  const kview = qs.get("as") === "cocina" && (isKitchen || isMgr);
  if (kview) {
    if (view === "activos") w.push("o.status IN ('en_cocina','preparando','listo')");
    else { w.push("o.status IN ('en_cocina','preparando','listo','en_camino','entregado') AND o.created_at >= ?"); p.push(madridDayStartUTC()); }
    const kid = user.kitchen_id && !user.is_owner ? user.kitchen_id : parseInt(qs.get("kitchen")) || null;
    if (!kid) throw bad("Elige una cocina");
    w.push("o.kitchen_id = ?"); p.push(kid);
    const rows = await q(`SELECT o.*, k.name AS kname, u.name AS rname FROM orders o LEFT JOIN kitchens k ON k.id = o.kitchen_id LEFT JOIN users u ON u.id = o.rider_id WHERE ${w.join(" AND ")} ORDER BY o.id LIMIT 200`, p);
    return rows.map(o => ({ id: o.id, code: orderCode(o.id), status: o.status, kitchen_id: o.kitchen_id, kname: o.kname, rname: o.rname || cdRider(o.id), items: parseItems(o), notes: o.notes, when_txt: o.when_txt,
      created_at: o.created_at, accepted_at: o.accepted_at, preparing_at: o.preparing_at, ready_at: o.ready_at, out_at: o.out_at, customer: (o.customer || "").split(" ")[0] }));
  }
  if (!isMgr && !isRider) throw new E(403, "No tienes permiso para ver pedidos");
  if (view === "activos") w.push("o.status NOT IN ('entregado','cancelado')");
  else if (view === "hoy") { w.push("o.created_at >= ?"); p.push(madridDayStartUTC()); }
  else if (view === "semana") { w.push("o.created_at >= ?"); p.push(madridDayStartUTC(6)); }
  if (!isMgr) { w.push("o.rider_id = ?"); p.push(user.id); }
  else if (user.kitchen_id && !user.is_owner) { w.push("o.kitchen_id = ?"); p.push(user.kitchen_id); }
  const k = parseInt(qs.get("kitchen")); if (k && isMgr) { w.push("o.kitchen_id = ?"); p.push(k); }
  const s = qs.get("q"); if (s) { w.push("(o.customer LIKE ? OR o.phone LIKE ? OR o.address LIKE ? OR o.id = ?)"); const like = "%" + s.slice(0, 40) + "%"; p.push(like, like, like, (parseInt(s.replace(/\D/g, "")) || 0) - 1000); }
  const rows = await q(`SELECT o.*, k.name AS kname, k.address AS kaddr, k.lat AS klat, k.lon AS klon, u.name AS rname FROM orders o LEFT JOIN kitchens k ON k.id = o.kitchen_id LEFT JOIN users u ON u.id = o.rider_id
    ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY o.id DESC LIMIT 300`, p);
  return rows.map(o => ({ ...o, rname: o.rname || cdRider(o.id), cd_link: PU.isLinked(o.id) || undefined, code: orderCode(o.id), items: parseItems(o), token: undefined, ip: undefined, pay_label: PAYS[o.pay_method] || o.pay_method }));
}
// Mapa en vivo y bandeja de la central
async function live(user) {
  const isMgr = has(user, "pedidos"); if (!isMgr && !has(user, "cocina")) throw new E(403, "Sin permiso");
  const scoped = user.kitchen_id && !user.is_owner ? user.kitchen_id : null;
  await PU.syncSoon();
  const [kitchens, riders, orders] = await Promise.all([
    q("SELECT id, name, address, lat, lon, active FROM kitchens ORDER BY name"),
    q(`SELECT u.id, u.name, u.phone, u.perms, u.is_owner, rs.on_shift, rs.lat, rs.lon, rs.acc, rs.speed, rs.shift_at,
      TIMESTAMPDIFF(SECOND, rs.pos_at, UTC_TIMESTAMP()) AS age FROM users u LEFT JOIN rider_state rs ON rs.user_id = u.id WHERE u.active = 1`),
    q(`SELECT o.id, o.status, o.kitchen_id, o.rider_id, o.customer, o.phone, o.address, o.floor, o.cp, o.muni, o.lat, o.lon, o.geo_ok, o.notes, o.when_txt, o.total, o.pay_method, o.items,
      o.created_at, o.accepted_at, o.preparing_at, o.ready_at, o.out_at, o.assigned_at, o.rider_seen_at FROM orders o WHERE o.status NOT IN ('entregado','cancelado')${scoped ? " AND o.kitchen_id = " + parseInt(scoped) : ""} ORDER BY o.id`)
  ]);
  const open = {}; orders.forEach(o => { if (o.rider_id) (open[o.rider_id] = open[o.rider_id] || []).push(o.id); });
  return {
    now: new Date().toISOString().slice(0, 19).replace("T", " "),
    kitchens,
    riders: riders.filter(r => A.permsOf(r).includes("reparto") && !r.is_owner).map(r => ({ id: r.id, name: r.name, phone: isMgr ? r.phone : undefined, on_shift: !!r.on_shift, lat: r.lat, lon: r.lon, acc: r.acc, speed: r.speed, age: r.age, open: open[r.id] || [] })),
    orders: (isMgr ? orders : []).map(o => {
      const items = parseItems(o);
      const base = { id: o.id, code: orderCode(o.id), status: o.status, kitchen_id: o.kitchen_id, rider_id: o.rider_id, lat: o.lat, lon: o.lon, geo_ok: o.geo_ok, when_txt: o.when_txt, cp: o.cp, muni: o.muni,
        created_at: o.created_at, accepted_at: o.accepted_at, preparing_at: o.preparing_at, ready_at: o.ready_at, out_at: o.out_at, assigned_at: o.assigned_at, rider_seen_at: o.rider_seen_at, cd_rider: cdRider(o.id) || undefined, n_items: items.reduce((a, l) => a + (l.q || 1), 0) };
      return isMgr ? { ...base, customer: o.customer, phone: o.phone, address: o.address, floor: o.floor, notes: o.notes, total: +o.total, pay_label: PAYS[o.pay_method] || o.pay_method, items } : base;
    })
  };
}
async function setStatus(user, id, status, reason) {
  const o = await one("SELECT * FROM orders WHERE id = ?", [id]); if (!o) throw new E(404, "Pedido no encontrado");
  const isMgr = has(user, "pedidos");
  if (!isMgr) {
    const kitchenOk = has(user, "cocina") && ["preparando", "listo"].includes(status) && ["en_cocina", "preparando"].includes(o.status) && (!user.kitchen_id || user.is_owner || o.kitchen_id === user.kitchen_id);
    const riderOk = has(user, "reparto") && o.rider_id === user.id && ["en_camino", "entregado"].includes(status) && !["nuevo", "entregado", "cancelado"].includes(o.status);
    if (!kitchenOk && !riderOk) throw new E(403, "No puedes cambiar este pedido");
  }
  else if (user.kitchen_id && !user.is_owner && o.kitchen_id !== user.kitchen_id) throw new E(403, "Este pedido es de otra cocina");
  if (status !== "cancelado" && !STATUS.includes(status)) throw bad("Estado no válido");
  if (status === "cancelado" && !str(reason, 200, false, "Motivo")) throw bad("Escribe el motivo de la cancelación");
  if (["entregado", "cancelado"].includes(o.status) && !isMgr) throw bad("Este pedido ya está cerrado");
  const sets = ["status = ?"], p = [status];
  if (STAMP[status]) sets.push(`${STAMP[status]} = COALESCE(${STAMP[status]}, UTC_TIMESTAMP())`);
  // Al avanzar se rellenan también los pasos intermedios
  const idx = STATUS.indexOf(status);
  STATUS.slice(1, Math.max(1, idx)).forEach(st => sets.push(`${STAMP[st]} = COALESCE(${STAMP[st]}, UTC_TIMESTAMP())`));
  if (status === "cancelado") { sets.push("cancel_reason = ?"); p.push(str(reason, 200, true, "Motivo")); }
  p.push(id);
  await q(`UPDATE orders SET ${sets.join(", ")} WHERE id = ?`, p);
  if (status === "entregado" && o.status !== "entregado") P.onDelivered(id).catch(e => console.error("premio amigo:", e.message));
  PU.onLocalChange(id);
}
async function stats(user) {
  const t0 = madridDayStartUTC(), w0 = madridDayStartUTC(6);
  const kf = user.kitchen_id && !user.is_owner ? " AND kitchen_id = " + parseInt(user.kitchen_id) : "";
  const today = await one(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN status <> 'cancelado' THEN total END),0) ventas, SUM(status = 'cancelado') canc, SUM(status NOT IN ('entregado','cancelado')) activos FROM orders WHERE created_at >= ?${kf}`, [t0]);
  const week = await q(`SELECT DATE(CONVERT_TZ(created_at, '+00:00', ?)) d, COUNT(*) n, COALESCE(SUM(CASE WHEN status <> 'cancelado' THEN total END),0) v FROM orders WHERE created_at >= ?${kf} GROUP BY d ORDER BY d`, [(madridOffsetMin() >= 0 ? "+" : "-") + String(Math.floor(Math.abs(madridOffsetMin()) / 60)).padStart(2, "0") + ":" + String(Math.abs(madridOffsetMin()) % 60).padStart(2, "0"), w0]);
  const recent = await q(`SELECT items FROM orders WHERE created_at >= ? AND status <> 'cancelado'${kf}`, [w0]);
  const top = {}; recent.forEach(o => parseItems(o).forEach(l => { top[l.n] = (top[l.n] || 0) + l.q; }));
  const counts = await one(`SELECT (SELECT COUNT(*) FROM kitchens WHERE active=1) kitchens, (SELECT COUNT(*) FROM zones WHERE active=1 AND kitchen_id IS NOT NULL) zones, (SELECT COUNT(*) FROM brands WHERE active=1) brands,
    (SELECT COUNT(*) FROM dishes WHERE active=1) dishes, (SELECT COUNT(*) FROM users WHERE active=1) users, (SELECT COUNT(*) FROM categories WHERE active=1) cats`);
  const rating = await one(`SELECT AVG(rating) r, COUNT(rating) n FROM orders WHERE rating IS NOT NULL${kf}`);
  return { today: { n: +today.n, ventas: +today.ventas, canc: +today.canc || 0, activos: +today.activos || 0 }, week, top: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 8), counts, rating: rating.n ? { r: Math.round(rating.r * 10) / 10, n: rating.n } : null, abierto: (await db.settings()).abierto === "1" };
}

async function saveUser(me, id, b) {
  const myPerms = A.permsOf(me);
  const target = id ? await one("SELECT * FROM users WHERE id = ?", [id]) : null;
  if (id && !target) throw new E(404, "Usuario no encontrado");
  if (target && target.is_owner && !me.is_owner) throw new E(403, "Solo el propietario puede editar su cuenta");
  const name = str(b.name, 120, true, "Nombre");
  const username = str(b.username, 60, true, "Usuario").toLowerCase();
  if (!/^[a-z0-9._-]{3,60}$/.test(username)) throw bad("Usuario: 3-60 letras, números, punto o guion, sin espacios");
  const dup = await one("SELECT id FROM users WHERE username = ? AND id <> ?", [username, id || 0]); if (dup) throw bad("Ese usuario ya existe");
  let perms = (Array.isArray(b.perms) ? b.perms : []).filter(x => A.ALL.includes(x));
  const prev = target ? A.permsOf(target) : [];
  // Solo puedes dar o quitar permisos que tú tienes
  perms = A.ALL.filter(p => myPerms.includes(p) ? perms.includes(p) : prev.includes(p));
  const kitchen_id = b.kitchen_id ? parseInt(b.kitchen_id) || null : null;
  const active = target && target.is_owner ? 1 : bool(b.active ?? 1);
  if (target && target.id === me.id && !active) throw bad("No puedes desactivar tu propia cuenta");
  const role = str(b.role, 40, false, "Rol"), phone = str(b.phone, 30, false, "Teléfono");
  const pw = b.password ? String(b.password) : "";
  if (!id && pw.length < 8) throw bad("La contraseña debe tener al menos 8 caracteres");
  if (pw && pw.length < 8) throw bad("La contraseña debe tener al menos 8 caracteres");
  if (id) {
    await q("UPDATE users SET name=?, username=?, perms=?, kitchen_id=?, active=?, role=?, phone=? WHERE id=?", [name, username, JSON.stringify(perms), kitchen_id, active, role, phone, id]);
    if (pw) { await q("UPDATE users SET pass=? WHERE id=?", [A.hash(pw), id]); if (id !== me.id) await q("DELETE FROM sessions WHERE user_id=?", [id]); }
    if (!active) await q("DELETE FROM sessions WHERE user_id=?", [id]);
    return id;
  }
  const r = await q("INSERT INTO users (username, name, pass, role, perms, kitchen_id, phone, active, created_at) VALUES (?,?,?,?,?,?,?,?, UTC_TIMESTAMP())", [username, name, A.hash(pw), role, JSON.stringify(perms), kitchen_id, phone, active]);
  return r.insertId;
}

// ---------- Marketing (textos e imágenes para perfiles: Spaceship, Google, redes). Se guarda en settings.marketing
const MK_TXT = [
  ["eslogan", "Frase corta (eslogan)", 120, "Comida a domicilio cerca de ti"],
  ["corta", "Descripción corta", 300, "Hamburguesas, pizza, tacos, pollo y bebidas a domicilio en Madrid. Abierto todos los días de 1 pm a 5 am (13:00 a 05:00). Pagas al recibir."],
  ["larga", "Descripción larga", 3000, "ComidaCerca es comida a domicilio rápida y de verdad cerca de ti. Pide online en comidacerca.com tus hamburguesas, pizzas, tacos, pollo crujiente, postres y bebidas de nuestras cocinas en Madrid (Fuencarral, zona norte y Alcorcón) y el Corredor del Henares.\n\n- Abierto todos los días de 1 pm a 5 am (13:00 a 05:00 del día siguiente).\n- Pagas al recibir: en efectivo, con tarjeta (datáfono) o Bizum.\n- Sigue tu pedido en tiempo real, de la cocina a tu puerta.\n- Envío gratis en pedidos desde 25 €.\n\n¿Hambre a deshoras? Estamos abiertos hasta las 5 de la mañana."],
  ["horario", "Horario", 300, "Lunes a domingo: 1 pm a 5 am (13:00 – 05:00 del día siguiente).\nSi el formulario no deja pasar de medianoche: 13:00 – 23:59 y otro tramo de 00:00 – 05:00."],
  ["categoria", "Categorías", 300, "Principal: Comida a domicilio / Delivery de comida\nOtras: Hamburguesería, Pizzería, Restaurante de comida rápida"],
  ["web", "Web", 200, "https://comidacerca.com"],
  ["palabras", "Palabras clave", 1000, "comida a domicilio Madrid, delivery Madrid, comida a domicilio de madrugada, hamburguesas a domicilio, pizza a domicilio, comida de madrugada Madrid, delivery Alcalá de Henares, comida a domicilio Alcorcón"],
  ["notas", "Notas internas", 3000, ""]
];
const MK_IMG = [
  ["Logo cuadrado", "1080×1080 · fondo blanco · para el logo del perfil", "logo-cuadrado-1080.png"],
  ["Icono rojo", "1080×1080 · foto de perfil en redes", "logo-perfil-rojo-1080.png"],
  ["Icono crema", "1080×1080 · foto de perfil alternativa", "logo-perfil-crema-1080.png"],
  ["Portada 16:9", "1920×1080 · portada principal", "portada-1920x1080.png"],
  ["Portada pequeña", "1024×576 · si piden tamaño menor", "portada-1024x576.png"],
  ["Portada Facebook", "1640×624", "portada-facebook-1640x624.png"],
  ["Portada X / Twitter", "1500×500", "portada-x-1500x500.png"]
].map(([n, d, f]) => ({ n, d, url: "marca/marketing/" + f, def: "marca/marketing/" + f }));
async function mkGet() {
  let s = {}; try { s = JSON.parse((await db.settings()).marketing || "{}"); } catch (e) {}
  const t = s.textos || {}, textos = {};
  for (const [k, , , d] of MK_TXT) textos[k] = k in t ? t[k] : d;
  return { textos, labels: MK_TXT.map(([k, n, max]) => ({ k, n, max })), imgs: Array.isArray(s.imgs) && s.imgs.length ? s.imgs : MK_IMG };
}

async function upload(b) {
  const m = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.data || ""));
  if (!m) throw bad("Imagen no válida (usa JPG, PNG o WebP)");
  const buf = Buffer.from(m[2], "base64"); if (buf.length > 4 * 1024 * 1024) throw bad("La imagen pesa demasiado (máx. 4 MB)");
  const sig = buf.subarray(0, 12).toString("hex");
  const okSig = (m[1] === "png" && sig.startsWith("89504e47")) || (m[1] === "jpeg" && sig.startsWith("ffd8ff")) || (m[1] === "webp" && sig.startsWith("52494646") && sig.slice(16, 24) === "57454250");
  if (!okSig) throw bad("El archivo no es una imagen válida");
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const name = Date.now().toString(36) + "-" + crypto.randomBytes(6).toString("hex") + "." + (m[1] === "jpeg" ? "jpg" : m[1]);
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return "uploads/" + name;
}

async function loadDemo() {
  const n = await one("SELECT (SELECT COUNT(*) FROM brands) b, (SELECT COUNT(*) FROM kitchens) k");
  if (n.b || n.k) throw bad("Solo se pueden cargar los datos de ejemplo con la tienda vacía (sin marcas ni cocinas)");
  const D = JSON.parse(fs.readFileSync(path.join(__dirname, "demo_data.json"), "utf8"));
  const kIds = [];
  for (const k of D.cocinas) { const r = await q("INSERT INTO kitchens (name, address, lat, lon, active) VALUES (?,?,?,?,1)", [k.n, k.a || "", k.lat, k.lon]); kIds.push({ id: r.insertId, ...k }); }
  for (const [cp, [muni, lat, lon]] of Object.entries(D.zonas)) {
    const k = kIds.slice().sort((a, b) => km({ lat, lon }, a) - km({ lat, lon }, b))[0];
    await q("INSERT IGNORE INTO zones (cp, muni, lat, lon, kitchen_id, active) VALUES (?,?,?,?,?,1)", [cp, muni, lat, lon, k.id]);
  }
  const catId = {};
  for (const [i, c] of D.categorias.entries()) { const r = await q("INSERT INTO categories (name, image, sort, active) VALUES (?,?,?,1)", [c.n, "img/" + c.img + ".webp", i]); catId[c.id] = r.insertId; }
  const brandId = {};
  for (const [i, r] of D.restaurantes.entries()) {
    const x = await q("INSERT INTO brands (name, tipo, color, cover, cats, envio, minimo, t_min, t_max, promo, featured, active, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?)",
      [r.nombre, r.tipo, r.color, "img/" + r.cover + ".webp", JSON.stringify(r.cat.map(c => String(catId[c])).filter(Boolean)), r.envio, r.minimo, r.tiempo[0], r.tiempo[1], r.promo || "", r.destacado ? 1 : 0, i]);
    brandId[r.id] = x.insertId;
    for (const [j, d] of r.platos.entries()) await q("INSERT INTO dishes (brand_id, section, name, descr, price, image, tag, popular, active, sort, options) VALUES (?,?,?,?,?,?,?,?,1,?,?)",
      [x.insertId, d.sec, d.n, d.d, d.p, "img/" + d.img + ".webp", d.tag || "", d.pop ? 1 : 0, j, JSON.stringify(d.op || [])]);
  }
  for (const [i, p] of D.promos.entries()) await q("INSERT INTO promos (title, subtitle, image, brand_id, color, active, sort) VALUES (?,?,?,?,?,1,?)", [p.t, p.s, "img/" + p.img + ".webp", p.r ? brandId[p.r] : null, p.c, i]);
  for (const [code, c] of Object.entries(D.cupones)) await q("INSERT IGNORE INTO coupons (code, kind, value, min, active) VALUES (?,?,?,?,1)", [code, c.pct ? "pct" : "fijo", c.pct || c.v, c.min || 0]);
  return { kitchens: kIds.length, zones: Object.keys(D.zonas).length, brands: D.restaurantes.length };
}

// ---------- Router
async function route(req, res) {
  const u = new URL(req.url, "http://x");
  // Con comidacerca.com la API llega como /api/… (sin /comidacerca delante)
  let p = u.pathname; if (p.startsWith(BASE)) p = p.slice(BASE.length); else if (/^\/api(\/|$)/.test(p)) p = p.slice(4); p = p.replace(/\/+$/, "") || "/";
  const M = req.method, seg = p.split("/").filter(Boolean);
  const body = () => readBody(req, p === "/admin/upload" ? 6 * 1024 * 1024 : 300 * 1024);
  const auth = async () => A.userFromToken(bearer(req));

  if (p === "/health") { const r = await one("SELECT COUNT(*) n FROM users"); return send(res, 200, { status: "ok", users: r.n, puente: PU.status() }); }
  // Público
  if (p === "/public/catalog" && M === "GET") return send(res, 200, await catalog());
  if (p === "/public/coupon" && M === "POST") { const b = await body(); return send(res, 200, await couponCheck(b.code, num(b.subtotal || 0, "Subtotal", { min: 0 }), await C.fromToken(clientToken(req)))); }
  if (seg[0] === "public" && seg[1] === "ref" && seg[2] && M === "GET") { const r = await P.refInfo(seg[2]); if (!r) throw new E(404, "Ese código de invitación no existe"); return send(res, 200, r); }
  if (p === "/public/orders" && M === "POST") return send(res, 201, await createOrder(await body(), ipOf(req), await C.fromToken(clientToken(req))));
  // Cuenta de cliente (código por correo o SMS)
  if (p === "/public/account/code" && M === "POST") return send(res, 200, await C.requestCode(await body(), ipOf(req)));
  if (p === "/public/account/verify" && M === "POST") {
    const ip = ipOf(req), key = "cli|" + ip; if (A.tooMany(key)) throw new E(429, "Demasiados intentos. Espera 15 minutos.");
    const b = await body(); let r;
    try { r = await C.verifyCode(b, ip); A.ok(key); } catch (e) { if (e.code === 400) A.fail(key); throw e; }
    return send(res, 200, await withRef(r, b.ref));
  }
  if (p === "/public/account/quick" && M === "POST") {
    if ((await db.settings()).registro_rapido !== "1") throw new E(403, "Ahora hay que entrar con un código");
    const b = await body(); return send(res, 200, await withRef(await C.quick(b, ipOf(req)), b.ref));
  }
  // Cuenta con contraseña: crear (al pedir), entrar y cambiarla
  if (p === "/public/account/register" && M === "POST") return send(res, 200, await C.register(await body(), ipOf(req)));
  if (p === "/public/account/register/verify" && M === "POST") {
    const ip = ipOf(req), key = "cli|" + ip; if (A.tooMany(key)) throw new E(429, "Demasiados intentos. Espera 15 minutos.");
    const b = await body(); let r;
    try { r = await C.registerVerify(b); A.ok(key); } catch (e) { if (e.code === 400) A.fail(key); throw e; }
    return send(res, 200, await withRef(r, b.ref));
  }
  if (p === "/public/account/login" && M === "POST") {
    const b = await body(), ip = ipOf(req), kIp = "clip|" + ip, kU = "cliu|" + String(b.user || "").replace(/\s/g, "").toLowerCase().slice(-40);
    if (A.tooMany(kIp) || A.tooMany(kU)) throw new E(429, "Demasiados intentos. Espera 15 minutos o entra con un código.");
    try { const r = await C.login(b); A.ok(kIp); A.ok(kU); return send(res, 200, r); } catch (e) { if (e.code === 400) { A.fail(kIp); A.fail(kU); } throw e; }
  }
  if (p === "/public/account/password" && M === "POST") {
    const tk = clientToken(req), cli = await C.fromToken(tk); if (!cli) throw new E(401, "Entra de nuevo");
    const key = "clipw|" + cli.id; if (A.tooMany(key)) throw new E(429, "Demasiados intentos. Espera 15 minutos.");
    try { await C.setPassword(cli, await body(), tk); A.ok(key); } catch (e) { if (e.code === 400) A.fail(key); throw e; }
    return send(res, 200, { ok: true, cliente: { ...C.pub(cli), clave: true } });
  }
  if (p === "/public/account/logout" && M === "POST") { await C.logout(clientToken(req)); return send(res, 200, { ok: true }); }
  if (p === "/public/account/me") {
    const cli = await C.fromToken(clientToken(req)); if (!cli) throw new E(401, "Entra de nuevo");
    if (M === "PUT") { const b = await body(); const n = str(b.nombre, 80, true, "Nombre"); await q("UPDATE customers SET name = ? WHERE id = ?", [n, cli.id]); cli.name = n; }
    // Sesión sin código (registro rápido): solo los pedidos hechos desde que entró
    const [sw, sp] = PF.since(cli);
    const os = await q(`SELECT id, token, status, total, created_at FROM orders WHERE customer_id = ?${sw} ORDER BY id DESC LIMIT 15`, [cli.id, ...sp]);
    return send(res, 200, { cliente: C.pub(cli), premios: await P.status(cli), pedidos: os.map(o => ({ code: orderCode(o.id), token: o.token, status: o.status, total: +o.total, created_at: o.created_at })), ...(await PF.meExtra(cli)) });
  }
  // Panel del cliente: historial, direcciones, preferencias y privacidad
  if (seg[0] === "public" && seg[1] === "account" && ["orders", "addresses", "prefs", "export", "delete", "logout-all"].includes(seg[2])) {
    const cli = await C.fromToken(clientToken(req)); if (!cli) throw new E(401, "Entra de nuevo");
    if (seg[2] === "orders" && M === "GET") return send(res, 200, await PF.orders(cli, u.searchParams.get("offset")));
    if (seg[2] === "prefs" && M === "PUT") { await PF.updateMe(cli, await body()); return send(res, 200, { cliente: C.pub(cli), promo_ok: !!cli.promo_ok }); }
    if (seg[2] === "addresses") {
      const id = parseInt(seg[3]) || null;
      if (M === "POST" && !id) return send(res, 201, { id: await PF.addrSave(cli, null, await body()) });
      if (M === "PUT" && id) return send(res, 200, { id: await PF.addrSave(cli, id, await body()) });
      if (M === "DELETE" && id) { await PF.addrDelete(cli, id); return send(res, 200, { ok: true }); }
    }
    if (seg[2] === "export" && M === "GET") return send(res, 200, await PF.exportData(cli));
    if (seg[2] === "delete" && M === "POST") { await PF.deleteMe(cli); return send(res, 200, { ok: true }); }
    if (seg[2] === "logout-all" && M === "POST") { await PF.logoutAll(cli); return send(res, 200, { ok: true }); }
  }
  if (seg[0] === "public" && seg[1] === "orders" && seg[2] && M === "GET" && !seg[3]) return send(res, 200, await publicOrder(seg[2]));
  if (seg[0] === "public" && seg[1] === "orders" && seg[3] === "rate" && M === "POST") {
    const b = await body(); const st = Math.round(num(b.stars, "Valoración", { min: 1, max: 5 }));
    const tk = String(seg[2]).slice(0, 32);
    const r = await q("UPDATE orders SET rating = ? WHERE token = ? AND status = 'entregado' AND rating IS NULL", [st, tk]);
    return send(res, 200, { ok: true, premio: r.affectedRows ? await P.onRated(tk) : null });
  }
  // Acceso
  if (p === "/auth/login" && M === "POST") {
    const b = await body(); const username = str(b.username, 60, true, "Usuario").toLowerCase(); const key = ipOf(req) + "|" + username;
    if (A.tooMany(key)) throw new E(429, "Demasiados intentos. Espera 15 minutos.");
    const usr = await one("SELECT * FROM users WHERE username = ?", [username]);
    if (!usr || !usr.active || !A.verify(String(b.password || ""), usr.pass)) { A.fail(key); throw new E(401, "Usuario o contraseña incorrectos"); }
    A.ok(key); await q("UPDATE users SET last_login = UTC_TIMESTAMP() WHERE id = ?", [usr.id]);
    return send(res, 200, { token: await A.createSession(usr.id), user: A.publicUser(usr) });
  }
  if (p === "/auth/logout" && M === "POST") { await A.endSession(bearer(req)); return send(res, 200, { ok: true }); }
  const user = await auth();
  if (p === "/auth/me") { need(user); return send(res, 200, { user: A.publicUser(user), perms: A.PERMS }); }
  if (p === "/auth/password" && M === "POST") {
    need(user); const b = await body();
    if (!A.verify(String(b.current || ""), user.pass)) throw bad("La contraseña actual no es correcta");
    if (String(b.password || "").length < 8) throw bad("La nueva contraseña debe tener al menos 8 caracteres");
    await q("UPDATE users SET pass = ? WHERE id = ?", [A.hash(b.password), user.id]);
    await q("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", [user.id, crypto.createHash("sha256").update(bearer(req)).digest("hex")]);
    return send(res, 200, { ok: true });
  }
  if (seg[0] !== "admin") throw new E(404, "No existe");
  need(user);

  if (p === "/admin/meta") {
    const [kitchens, cats, brands, riders] = await Promise.all([q("SELECT id, name, active FROM kitchens ORDER BY name"), q("SELECT id, name FROM categories ORDER BY sort, id"), q("SELECT id, name FROM brands ORDER BY sort, id"), q("SELECT id, name, perms, is_owner, kitchen_id FROM users WHERE active = 1")]);
    return send(res, 200, { kitchens, cats, brands, riders: riders.filter(r => A.permsOf(r).includes("reparto")).map(r => ({ id: r.id, name: r.name, kitchen_id: r.kitchen_id })), perms: A.PERMS, pays: PAYS });
  }
  if (p === "/admin/stats") { if (!has(user, "informes") && !has(user, "pedidos")) throw new E(403, "Sin permiso"); return send(res, 200, await stats(user)); }
  if (p === "/admin/orders" && M === "GET") return send(res, 200, await listOrders(user, u.searchParams));
  if (p === "/admin/live" && M === "GET") return send(res, 200, await live(user));
  // Repartidor: turno, posición y «recibido»
  if (p === "/admin/rider/me" && M === "GET") { need(user, "reparto"); return send(res, 200, (await one("SELECT on_shift, lat, lon, pos_at, shift_at FROM rider_state WHERE user_id = ?", [user.id])) || { on_shift: 0 }); }
  if (p === "/admin/rider/shift" && M === "POST") {
    need(user, "reparto"); const on = bool((await body()).on);
    await q("INSERT INTO rider_state (user_id, on_shift, shift_at) VALUES (?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE on_shift = VALUES(on_shift), shift_at = UTC_TIMESTAMP()", [user.id, on]);
    return send(res, 200, { on_shift: on });
  }
  if (p === "/admin/rider/pos" && M === "POST") {
    need(user, "reparto"); const b = await body();
    const lat = num(b.lat, "Latitud", { min: -90, max: 90 }), lon = num(b.lon, "Longitud", { min: -180, max: 180 });
    const acc = b.acc == null ? null : Math.round(num(b.acc, "Precisión", { min: 0, max: 1e6 })), speed = b.speed == null ? null : num(b.speed, "Velocidad", { min: 0, max: 200 });
    await q("INSERT INTO rider_state (user_id, on_shift, lat, lon, acc, speed, pos_at, shift_at) VALUES (?, 1, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE lat = VALUES(lat), lon = VALUES(lon), acc = VALUES(acc), speed = VALUES(speed), pos_at = UTC_TIMESTAMP()", [user.id, lat, lon, acc, speed]);
    return send(res, 200, { ok: true });
  }
  if (seg[1] === "orders" && seg[3] === "seen" && M === "POST") {
    need(user, "reparto"); await q("UPDATE orders SET rider_seen_at = COALESCE(rider_seen_at, UTC_TIMESTAMP()) WHERE id = ? AND rider_id = ?", [parseInt(seg[2]), user.id]); return send(res, 200, { ok: true });
  }
  if (seg[1] === "orders" && seg[3] === "kitchen" && M === "POST") {
    need(user, "pedidos"); if (user.kitchen_id && !user.is_owner) throw new E(403, "Solo la central puede cambiar la cocina");
    const kid = parseInt((await body()).kitchen_id); const k = await one("SELECT id FROM kitchens WHERE id = ?", [kid]); if (!k) throw bad("Elige una cocina");
    const o = await one("SELECT status FROM orders WHERE id = ?", [parseInt(seg[2])]); if (!o) throw new E(404, "Pedido no encontrado");
    if (["en_camino", "entregado", "cancelado"].includes(o.status)) throw bad("Este pedido ya ha salido de cocina");
    await q("UPDATE orders SET kitchen_id = ? WHERE id = ?", [kid, parseInt(seg[2])]); PU.onLocalChange(); return send(res, 200, { ok: true });
  }
  if (seg[1] === "orders" && seg[3] === "status" && M === "POST") { const b = await body(); await setStatus(user, parseInt(seg[2]), String(b.status), b.reason); return send(res, 200, { ok: true }); }
  if (seg[1] === "orders" && seg[3] === "assign" && M === "POST") {
    need(user, "pedidos"); const b = await body(); const rid = b.rider_id ? parseInt(b.rider_id) : null;
    if (rid) { const r = await one("SELECT * FROM users WHERE id = ? AND active = 1", [rid]); if (!r || !A.permsOf(r).includes("reparto")) throw bad("Ese usuario no es repartidor"); }
    await q("UPDATE orders SET rider_id = ?, assigned_at = IF(? IS NULL, NULL, UTC_TIMESTAMP()), rider_seen_at = NULL WHERE id = ? AND (rider_id IS NULL OR rider_id <> ? OR ? IS NULL)", [rid, rid, parseInt(seg[2]), rid || 0, rid]); return send(res, 200, { ok: true });
  }
  if (p === "/admin/settings") {
    need(user, "ajustes");
    if (M === "GET") return send(res, 200, { ...(await db.settings()), _canales: C.channels() });
    const b = await body();
    const val = {
      nombre: () => str(b.nombre, 80, true, "Nombre"), abierto: () => String(bool(b.abierto)), telefono: () => str(b.telefono, 30, false, "Teléfono"), whatsapp: () => { const w = str(b.whatsapp, 30, false, "WhatsApp").replace(/\D/g, ""); if (w && w.length < 9) throw bad("Revisa el WhatsApp (con prefijo, p. ej. +34 612 345 678)"); return w.length === 9 ? "34" + w : w; }, email: () => str(b.email, 120, false, "Email"),
      ciudad: () => str(b.ciudad, 80, false, "Ciudad"), envio_gratis: () => String(num(b.envio_gratis || 0, "Envío gratis", { min: 0, max: 9999 })), servicio: () => String(num(b.servicio || 0, "Gastos de gestión", { min: 0, max: 99 })), segunda_pct: () => String(Math.round(num(b.segunda_pct || 0, "Descuento 2ª unidad", { min: 0, max: 90 }))),
      horario: () => str(b.horario, 120, false, "Horario"), solo_cuenta: () => String(bool(b.solo_cuenta)), registro_rapido: () => String(bool(b.registro_rapido)), pagos: () => JSON.stringify((Array.isArray(b.pagos) ? b.pagos : []).filter(x => PAYS[x])), aviso: () => str(b.aviso, 160, false, "Aviso"),
      legal_aviso: () => str(b.legal_aviso, 20000, false, "Aviso legal"), legal_privacidad: () => str(b.legal_privacidad, 20000, false, "Privacidad"),
      envio_km: () => {
        const t = String(b.envio_km || "").split(/[,;\n]+/).map(x => x.trim()).filter(Boolean).map(x => { const m = x.replace(/km|€/gi, "").match(/^([\d.,]+)\s*[:=]\s*([\d.,]+)$/); if (!m) throw bad(`Envío por distancia: «${x}» no se entiende (usa km:precio)`); return [num(m[1], "Km", { min: 0.1, max: 200 }), num(m[2], "Precio", { min: 0, max: 99 })]; });
        if (!t.length) throw bad("Envío por distancia: pon al menos un tramo"); return JSON.stringify(t.sort((a, c) => a[0] - c[0]));
      }
    };
    for (const k of Object.keys(val)) if (k in b) await q("REPLACE INTO settings (k, v) VALUES (?, ?)", [k, val[k]()]);
    return send(res, 200, await db.settings());
  }
  if (p === "/admin/marketing") {
    need(user, "ajustes");
    if (M === "PUT") {
      const b = await body(), t = b.textos || {}, out = { textos: {}, imgs: [] };
      for (const [k, , max] of MK_TXT) out.textos[k] = str(t[k], max, false, k);
      const okImg = v => /^(uploads\/[a-z0-9_-]+\.(webp|jpg|png)|marca\/marketing\/[a-z0-9_-]+\.png)$/i.test(v);
      for (const i of (Array.isArray(b.imgs) ? b.imgs : []).slice(0, 30)) {
        const url = str(i && i.url, 255, true, "Imagen"); if (!okImg(url)) throw bad("Imagen no válida");
        out.imgs.push({ n: str(i.n, 80, true, "Nombre de la imagen"), d: str(i.d, 160, false, "Descripción"), url, def: okImg(String(i.def || "")) ? i.def : "" });
      }
      await q("REPLACE INTO settings (k, v) VALUES ('marketing', ?)", [JSON.stringify(out)]);
    }
    return send(res, 200, await mkGet());
  }
  if (p === "/admin/premios") {
    need(user, "ofertas");
    if (M === "PUT") {
      const b = await body(), D = P.DEFAULTS;
      const val = { fid_on: () => String(bool(b.fid_on)), ref_on: () => String(bool(b.ref_on)), fid_txt: () => str(b.fid_txt, 60, true, "Premio de fidelidad"), ref_txt: () => str(b.ref_txt, 60, true, "Premio por invitar"),
        fid_n: () => String(Math.round(num(b.fid_n, "Pedidos para el premio", { min: 1, max: 100 }))), ref_max_mes: () => String(Math.round(num(b.ref_max_mes, "Máximo de premios al mes", { min: 1, max: 999 }))),
        premio_dias: () => String(Math.round(num(b.premio_dias, "Días de validez", { min: 1, max: 730 }))) };
      ["fid_valor", "ref_amigo", "ref_amigo_min", "ref_valor"].forEach(k => (val[k] = () => String(Math.round(num(b[k] || 0, "Importe", { min: 0, max: 999 }) * 100) / 100)));
      for (const k of Object.keys(D)) if (k in b) await q("REPLACE INTO settings (k, v) VALUES (?, ?)", [k, val[k]()]);
    }
    return send(res, 200, await P.adminGet());
  }
  if (p === "/admin/upload" && M === "POST") { if (!["carta", "ofertas", "ajustes"].some(x => has(user, x))) throw new E(403, "Sin permiso"); return send(res, 200, { url: await upload(await body()) }); }
  if (p === "/admin/demo" && M === "POST") { need(user, "ajustes"); const r = await loadDemo(); await bebFloor(); return send(res, 200, r); }

  // Zonas
  if (seg[1] === "zones") {
    need(user, "cocinas");
    if (M === "GET" && !seg[2]) {
      // Cada CP lleva la cocina más cercana a su centro, la distancia y el precio por radio (lo que se cobra si no tiene precio fijo)
      const [zs, ks, s] = await Promise.all([q("SELECT * FROM zones ORDER BY cp"), q("SELECT id, name, lat, lon FROM kitchens WHERE active = 1 AND lat IS NOT NULL AND lon IS NOT NULL"), db.settings()]);
      const tiers = kmTiers(s);
      zs.forEach(z => { if (z.lat == null || z.lon == null || !ks.length) return; const n = ks.map(k => ({ k, d: km(z, k) })).sort((a, c) => a.d - c.d)[0]; z.near_km = Math.round(n.d * 10) / 10; z.near_k = n.k.name; z.radio = envioKm(tiers, n.d); });
      return send(res, 200, zs);
    }
    if (seg[2] === "bulk" && M === "POST") {
      const b = await body(); const lines = String(b.text || "").split(/\r?\n/).slice(0, 2000); let n = 0;
      const kid = b.kitchen_id ? parseInt(b.kitchen_id) : null;
      const KNOWN = JSON.parse(fs.readFileSync(path.join(__dirname, "demo_data.json"), "utf8")).zonas; // centro de los CP de Madrid conocidos
      for (const ln of lines) {
        const m = /^\s*(\d{4,5})\s*[,;\t ]?\s*(.*)$/.exec(ln); if (!m) continue;
        const cp = m[1].padStart(5, "0"), kn = KNOWN[cp] || [];
        await q("INSERT INTO zones (cp, muni, lat, lon, kitchen_id, active) VALUES (?,?,?,?,?,1) ON DUPLICATE KEY UPDATE muni = IF(VALUES(muni) <> '', VALUES(muni), muni), lat = COALESCE(VALUES(lat), lat), lon = COALESCE(VALUES(lon), lon), kitchen_id = COALESCE(VALUES(kitchen_id), kitchen_id)",
          [cp, (m[2].trim() || kn[0] || "").slice(0, 120), kn[1] ?? null, kn[2] ?? null, kid]); n++;
      }
      return send(res, 200, { n });
    }
    if (seg[2] === "madrid" && M === "POST") {
      const D = JSON.parse(fs.readFileSync(path.join(__dirname, "demo_data.json"), "utf8")); const b = await body(); const kid = b.kitchen_id ? parseInt(b.kitchen_id) : null;
      const ks = await q("SELECT * FROM kitchens WHERE active = 1 AND lat IS NOT NULL");
      let n = 0;
      for (const [cp, [muni, lat, lon]] of Object.entries(D.zonas)) {
        const k = kid || (ks.length ? ks.slice().sort((a, c) => km({ lat, lon }, a) - km({ lat, lon }, c))[0].id : null);
        await q("INSERT INTO zones (cp, muni, lat, lon, kitchen_id, active) VALUES (?,?,?,?,?,1) ON DUPLICATE KEY UPDATE lat = VALUES(lat), lon = VALUES(lon), muni = VALUES(muni)", [cp, muni, lat, lon, k]); n++;
      }
      return send(res, 200, { n });
    }
    const cp = String(seg[2] || "").slice(0, 10);
    if (M === "PUT") { const b = await body(); await q("UPDATE zones SET muni = ?, kitchen_id = ?, active = ?, lat = ?, lon = ?" + (b.envio !== undefined ? ", envio = ?" : "") + " WHERE cp = ?", [str(b.muni, 120, false, "Municipio"), b.kitchen_id ? parseInt(b.kitchen_id) : null, bool(b.active ?? 1), num(b.lat, "Latitud", { nullable: true }), num(b.lon, "Longitud", { nullable: true }), ...(b.envio !== undefined ? [num(b.envio, "Envío", { min: 0, max: 99, nullable: true })] : []), cp]); return send(res, 200, { ok: true }); }
    if (M === "DELETE") { await q("DELETE FROM zones WHERE cp = ?", [cp]); return send(res, 200, { ok: true }); }
  }
  // Clientes (perfiles)
  if (seg[1] === "customers") {
    need(user, "clientes");
    const id = parseInt(seg[2]) || null;
    if (M === "GET" && !id) return send(res, 200, await PF.adminList(u.searchParams));
    if (!id) throw new E(404, "No existe");
    if (M === "GET" && !seg[3]) return send(res, 200, await PF.adminGet(id));
    if (M === "PUT" && !seg[3]) { await PF.adminUpdate(id, await body()); return send(res, 200, await PF.adminGet(id)); }
    if (M === "DELETE" && !seg[3]) { await PF.adminDelete(id); return send(res, 200, { ok: true }); }
    if (seg[3] === "gift" && M === "POST") { need(user, "ofertas"); return send(res, 201, await PF.adminGift(id, await body())); }
    if (seg[3] === "coupon" && M === "POST") { const b = await body(); await PF.adminCoupon(id, b.code, bool(b.active)); return send(res, 200, { ok: true }); }
    if (seg[3] === "logout" && M === "POST") { await PF.adminLogout(id); return send(res, 200, { ok: true }); }
  }
  // Usuarios
  if (seg[1] === "users") {
    need(user, "usuarios");
    if (M === "GET") return send(res, 200, (await q("SELECT * FROM users ORDER BY is_owner DESC, active DESC, name")).map(A.publicUser));
    if (M === "POST") return send(res, 201, { id: await saveUser(user, null, await body()) });
    const id = parseInt(seg[2]);
    if (M === "PUT") return send(res, 200, { id: await saveUser(user, id, await body()) });
    if (M === "DELETE") {
      const t = await one("SELECT * FROM users WHERE id = ?", [id]); if (!t) throw new E(404, "No existe");
      if (t.is_owner) throw bad("No se puede borrar al propietario"); if (t.id === user.id) throw bad("No puedes borrarte a ti mismo");
      await q("DELETE FROM sessions WHERE user_id = ?", [id]); await q("DELETE FROM rider_state WHERE user_id = ?", [id]); await q("UPDATE orders SET rider_id = NULL WHERE rider_id = ? AND status NOT IN ('entregado','cancelado')", [id]); await q("DELETE FROM users WHERE id = ?", [id]);
      return send(res, 200, { ok: true });
    }
  }
  // Entidades genéricas
  if (seg[1] === "e" && ENT[seg[2]]) {
    const ent = ENT[seg[2]], table = seg[2]; need(user, ent.perm);
    const id = seg[3] ? parseInt(seg[3]) : null;
    if (M === "GET") {
      const w = ent.where ? [ent.where] : [], pr = []; (ent.filter || []).forEach(f => { const v = u.searchParams.get(f); if (v) { w.push(`${f} = ?`); pr.push(v); } });
      return send(res, 200, await q(`SELECT * FROM ${table} ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY ${ent.order}`, pr));
    }
    if (M === "DELETE" && id) {
      if (table === "kitchens") { const n = await one("SELECT COUNT(*) n FROM orders WHERE kitchen_id = ? AND status NOT IN ('entregado','cancelado')", [id]); if (n.n) throw bad("Esta cocina tiene pedidos en curso. Desactívala en lugar de borrarla."); await q("UPDATE zones SET kitchen_id = NULL WHERE kitchen_id = ?", [id]); await q("UPDATE users SET kitchen_id = NULL WHERE kitchen_id = ?", [id]); }
      if (table === "brands") { await q("DELETE FROM dishes WHERE brand_id = ?", [id]); await q("UPDATE promos SET brand_id = NULL WHERE brand_id = ?", [id]); }
      await q(`DELETE FROM ${table} WHERE id = ?`, [id]); return send(res, 200, { ok: true });
    }
    if (M === "POST" || M === "PUT") {
      const b = await body(); const cols = [], vals = [];
      for (const [k, t] of Object.entries(ent.f)) { if (M === "PUT" && !(k in b)) continue; cols.push(k); vals.push(coerce(t, b[k], LABELS[k] || k)); }
      if (table === "dishes") { const bid = vals[cols.indexOf("brand_id")]; if (cols.includes("brand_id") && !(await one("SELECT id FROM brands WHERE id = ?", [bid]))) throw bad("Elige una marca"); }
      if (table === "brands" && cols.includes("t_min") && cols.includes("t_max") && vals[cols.indexOf("t_min")] > vals[cols.indexOf("t_max")]) throw bad("El tiempo mínimo no puede ser mayor que el máximo");
      try {
        if (M === "POST") { const r = await q(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, vals); if (table === "dishes") await bebFloor(); return send(res, 201, { id: r.insertId }); }
        if (!id) throw bad("Falta el id"); if (cols.length) await q(`UPDATE ${table} SET ${cols.map(c => c + " = ?").join(", ")} WHERE id = ?`, [...vals, id]); if (table === "dishes") await bebFloor(); return send(res, 200, { id });
      } catch (e) { if (e.code === "ER_DUP_ENTRY") throw bad("Ya existe uno igual"); throw e; }
    }
  }
  throw new E(404, "No existe");
}

// ---------- Arranque
let ready = null;
async function ensureOwner() {
  const n = await one("SELECT COUNT(*) n FROM users");
  if (n.n) return;
  const u = process.env.ADMIN_USER, pw = process.env.ADMIN_PASSWORD;
  if (!u || !pw) return;
  await q("INSERT INTO users (username, name, pass, role, perms, is_owner, active, created_at) VALUES (?, ?, ?, 'Administrador', ?, 1, 1, UTC_TIMESTAMP())", [u.toLowerCase(), "Administrador", A.hash(pw), JSON.stringify(A.ALL)]);
  console.log("Cuenta de administrador creada:", u);
}
function boot() { if (!ready) ready = db.init().then(C.init).then(P.init).then(() => PF.init({ orderCode, parseItems, PAYS, str, num, bool, bad, E, normDest: C.normDest, issue: P.issue })).then(ensureOwner).then(bebFloor).then(() => PU.init({ db, onDelivered: P.onDelivered })).catch(e => { ready = null; throw e; }); return ready; }

// comidacerca.com usa esta misma API (una sola copia del Node y del puente): se permite su origen
const CORS_OK = new Set(["https://comidacerca.com", "https://www.comidacerca.com"]);
const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && CORS_OK.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Cliente"); res.setHeader("Access-Control-Max-Age", "600");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  }
  try { await boot(); await route(req, res); }
  catch (e) {
    const code = e instanceof E || e instanceof C.E ? e.code : 500;
    if (code === 500) console.error(new Date().toISOString(), req.method, req.url, e);
    if (!res.headersSent) send(res, code, { error: code === 500 ? "Error del servidor. Inténtalo de nuevo." : e.message });
  }
});
server.listen(process.env.PORT || 3000, () => console.log("ComidaCerca API en", process.env.PORT || 3000, "base", BASE));
boot().catch(e => console.error("Arranque:", e.message));
