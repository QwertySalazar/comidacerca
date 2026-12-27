// Perfil de clientes: el panel del cliente («Tu cuenta») y la ficha de cada cliente en el panel de gestión.
// Las sesiones sin código (registro rápido) solo ven lo creado desde que entraron: así nadie ve datos ajenos
// escribiendo el móvil de otro. Descargar datos, borrar la cuenta o cerrar todas las sesiones pide sesión verificada.
"use strict";
const { q, one } = require("./db");

const SCHEMA = [
  `ALTER TABLE customers ADD COLUMN notes VARCHAR(500) NOT NULL DEFAULT ''`,
  `ALTER TABLE customers ADD COLUMN promo_ok TINYINT NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS customer_addresses (id INT AUTO_INCREMENT PRIMARY KEY, customer_id INT NOT NULL, label VARCHAR(30) NOT NULL DEFAULT '',
    address VARCHAR(200) NOT NULL, floor VARCHAR(80) NOT NULL DEFAULT '', cp VARCHAR(10) NOT NULL, notes VARCHAR(200) NOT NULL DEFAULT '',
    is_default TINYINT NOT NULL DEFAULT 0, created_at DATETIME NOT NULL, last_used DATETIME NULL, INDEX customer_id (customer_id))`
];
const MAX_ADDR = 10;
const ACTIVE = "('nuevo','en_cocina','preparando','listo','en_camino')";

let H = {}; // ayudantes de app.js: orderCode, parseItems, PAYS, str, bool, bad, E, normDest, issue, cdRider
async function init(helpers) {
  H = helpers;
  for (const s of SCHEMA) { try { await q(s); } catch (e) { if (!["ER_DUP_FIELDNAME", "ER_DUP_KEYNAME"].includes(e.code)) throw e; } }
}

// Sesión sin verificar: solo lo creado desde que entró
// Con contraseña puesta a una cuenta antigua sin código: desde que se puso (hist_desde)
const since = (cli, col = "created_at") => { const d = !cli.s_verified ? cli.s_created : cli.s_verified === 2 ? cli.hist_desde : null; return d ? [` AND ${col} >= ?`, [d]] : ["", []]; };
const needVerified = cli => { if (!cli.s_verified) throw new H.E(403, "Para esto tienes que entrar con el código que te mandamos"); };

function orderOut(o, full) {
  const base = { code: H.orderCode(o.id), token: o.token, status: o.status, total: +o.total, created_at: o.created_at };
  if (!full) return base;
  return { ...base, delivered_at: o.delivered_at, cancelled_at: o.cancelled_at, cancel_reason: o.cancel_reason || "", cocina: o.kname || "",
    lines: H.parseItems(o).map(l => ({ q: l.q, n: l.n, t: l.t, did: l.did, brand: l.brand || "", opts: l.opts || [], note: l.note || "" })),
    subtotal: +o.subtotal, delivery: +o.delivery, service: +o.service, discount: +o.discount, tip: +o.tip, coupon: o.coupon || "",
    pago: H.PAYS[o.pay_method] || o.pay_method, dir: o.address + (o.floor ? ", " + o.floor : ""), cp: o.cp, muni: o.muni, rating: o.rating };
}
const addrOut = a => ({ id: a.id, label: a.label, dir: a.address, piso: a.floor, cp: a.cp, notas: a.notes, def: !!a.is_default, last_used: a.last_used });

// ---------- Cliente
async function meExtra(cli) {
  const [w, p] = since(cli), [wa, pa] = since(cli);
  const [st, act, top, addrs] = await Promise.all([
    one(`SELECT COUNT(*) n, SUM(status = 'entregado') ent, SUM(CASE WHEN status = 'entregado' THEN total ELSE 0 END) gastado, MIN(created_at) primero, MAX(created_at) ultimo
      FROM orders WHERE customer_id = ?${w}`, [cli.id, ...p]),
    q(`SELECT id, token, status, total, created_at FROM orders WHERE customer_id = ? AND status IN ${ACTIVE}${w} ORDER BY id DESC LIMIT 5`, [cli.id, ...p]),
    q(`SELECT items FROM orders WHERE customer_id = ? AND status = 'entregado'${w} ORDER BY id DESC LIMIT 40`, [cli.id, ...p]),
    q(`SELECT * FROM customer_addresses WHERE customer_id = ?${wa} ORDER BY is_default DESC, COALESCE(last_used, created_at) DESC`, [cli.id, ...pa])
  ]);
  const lt = await one(`SELECT phone FROM orders WHERE customer_id = ?${w} ORDER BY id DESC LIMIT 1`, [cli.id, ...p]); // móvil del último pedido (para rellenar el siguiente)
  const cnt = {};
  top.forEach(o => H.parseItems(o).forEach(l => { cnt[l.n] = (cnt[l.n] || 0) + l.q; }));
  const fav = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, v]) => ({ n, v }));
  return {
    perfil: { tel_pedido: lt ? lt.phone : "", promo_ok: !!cli.promo_ok, verificado: !!cli.s_verified, sesion: cli.s_verified, clave: !!cli.pass, desde: cli.created_at },
    resumen: { pedidos: st.n, entregados: +st.ent || 0, gastado: Math.round((+st.gastado || 0) * 100) / 100, primero: st.primero, ultimo: st.ultimo, favoritos: fav },
    activos: act.map(o => orderOut(o)),
    direcciones: addrs.map(addrOut)
  };
}
async function updateMe(cli, b) {
  const sets = [], vals = [];
  if ("nombre" in b) { const n = H.str(b.nombre, 80, true, "Nombre"); if (n.length < 2) throw H.bad("Escribe tu nombre"); sets.push("name = ?"); vals.push(n); cli.name = n; }
  if ("promo_ok" in b) { sets.push("promo_ok = ?"); vals.push(H.bool(b.promo_ok)); cli.promo_ok = H.bool(b.promo_ok); }
  if (sets.length) await q(`UPDATE customers SET ${sets.join(", ")} WHERE id = ?`, [...vals, cli.id]);
}
async function orders(cli, offset) {
  const [w, p] = since(cli), off = Math.max(0, parseInt(offset) || 0), per = 20;
  const rows = await q(`SELECT o.*, k.name AS kname FROM orders o LEFT JOIN kitchens k ON k.id = o.kitchen_id WHERE o.customer_id = ?${w.replace("created_at", "o.created_at")} ORDER BY o.id DESC LIMIT ? OFFSET ?`, [cli.id, ...p, per + 1, off]);
  return { pedidos: rows.slice(0, per).map(o => orderOut(o, true)), mas: rows.length > per };
}

function addrIn(b) {
  const cp = String(b.cp || "").trim();
  if (!/^\d{5}$/.test(cp)) throw H.bad("El código postal tiene 5 números");
  return { label: H.str(b.label, 30, false, "Nombre"), address: H.str(b.dir, 200, true, "Calle y número"), floor: H.str(b.piso, 80, false, "Piso"), cp, notes: H.str(b.notas, 200, false, "Indicaciones") };
}
async function addrSave(cli, id, b) {
  const a = addrIn(b), [w, p] = since(cli);
  if (id) {
    const ex = await one(`SELECT id FROM customer_addresses WHERE id = ? AND customer_id = ?${w}`, [id, cli.id, ...p]); if (!ex) throw new H.E(404, "Esa dirección no existe");
    await q("UPDATE customer_addresses SET label = ?, address = ?, floor = ?, cp = ?, notes = ? WHERE id = ?", [a.label, a.address, a.floor, a.cp, a.notes, id]);
  } else {
    const n = await one("SELECT COUNT(*) n FROM customer_addresses WHERE customer_id = ?", [cli.id]);
    if (n.n >= MAX_ADDR) throw H.bad(`Puedes guardar hasta ${MAX_ADDR} direcciones. Borra alguna.`);
    const r = await q("INSERT INTO customer_addresses (customer_id, label, address, floor, cp, notes, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())", [cli.id, a.label, a.address, a.floor, a.cp, a.notes, n.n ? 0 : 1]);
    id = r.insertId;
  }
  if (H.bool(b.def)) { await q("UPDATE customer_addresses SET is_default = (id = ?) WHERE customer_id = ?", [id, cli.id]); }
  return id;
}
async function addrDelete(cli, id) {
  const [w, p] = since(cli);
  const r = await q(`DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?${w}`, [id, cli.id, ...p]);
  if (!r.affectedRows) throw new H.E(404, "Esa dirección no existe");
  const d = await one("SELECT COUNT(*) n FROM customer_addresses WHERE customer_id = ? AND is_default = 1", [cli.id]);
  if (!d.n) await q("UPDATE customer_addresses SET is_default = 1 WHERE customer_id = ? ORDER BY COALESCE(last_used, created_at) DESC LIMIT 1", [cli.id]);
}
// Cada pedido con cuenta guarda su dirección (o actualiza la que ya estaba) para elegirla la próxima vez
async function rememberAddress(cid, address, floor, cp) {
  try {
    const ex = await one("SELECT id FROM customer_addresses WHERE customer_id = ? AND LOWER(address) = LOWER(?) AND LOWER(floor) = LOWER(?) AND cp = ?", [cid, address, floor || "", cp]);
    if (ex) return void (await q("UPDATE customer_addresses SET last_used = UTC_TIMESTAMP() WHERE id = ?", [ex.id]));
    const n = await one("SELECT COUNT(*) n FROM customer_addresses WHERE customer_id = ?", [cid]);
    if (n.n >= MAX_ADDR) return;
    await q("INSERT INTO customer_addresses (customer_id, address, floor, cp, is_default, created_at, last_used) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())", [cid, String(address).slice(0, 200), String(floor || "").slice(0, 80), cp, n.n ? 0 : 1]);
  } catch (e) { console.error("guardar dirección:", e.message); }
}

async function exportData(cli) {
  needVerified(cli);
  const [os, ad, cu] = await Promise.all([
    q(`SELECT o.*, k.name AS kname FROM orders o LEFT JOIN kitchens k ON k.id = o.kitchen_id WHERE o.customer_id = ?${since(cli)[0].replace("created_at", "o.created_at")} ORDER BY o.id`, [cli.id, ...since(cli)[1]]),
    q(`SELECT * FROM customer_addresses WHERE customer_id = ?${since(cli)[0]}`, [cli.id, ...since(cli)[1]]),
    q("SELECT code, label, value, min, expires, uses, origin FROM coupons WHERE customer_id = ?", [cli.id])
  ]);
  return { exportado: new Date().toISOString(), tienda: "ComidaCerca",
    cuenta: { nombre: cli.name, email: cli.email || "", telefono: cli.phone || "", alta: cli.created_at, ultimo_acceso: cli.last_login, ofertas_por_correo: !!cli.promo_ok, codigo_invitacion: cli.ref_code || "" },
    direcciones: ad.map(addrOut), cupones: cu, pedidos: os.map(o => ({ ...orderOut(o, true), token: undefined, telefono: o.phone, notas: o.notes })) };
}
async function wipe(cid) {
  await q("UPDATE orders SET customer_id = NULL WHERE customer_id = ?", [cid]); // el pedido se queda (contabilidad), sin enlazar a la cuenta
  await q("DELETE FROM customer_addresses WHERE customer_id = ?", [cid]);
  await q("DELETE FROM customer_sessions WHERE customer_id = ?", [cid]);
  await q("DELETE FROM coupons WHERE customer_id = ? AND uses = 0", [cid]);
  await q("UPDATE coupons SET customer_id = NULL WHERE customer_id = ?", [cid]);
  await q("UPDATE customers SET referred_by = NULL WHERE referred_by = ?", [cid]);
  await q("DELETE FROM customers WHERE id = ?", [cid]);
}
async function deleteMe(cli) { needVerified(cli); await wipe(cli.id); }
async function logoutAll(cli) { needVerified(cli); await q("DELETE FROM customer_sessions WHERE customer_id = ?", [cli.id]); }

// ---------- Panel de gestión
const SORTS = { recientes: "c.id DESC", pedidos: "n DESC, c.id DESC", gastado: "gastado DESC, c.id DESC", ultimo: "ultimo IS NULL, ultimo DESC", nombre: "c.name" };
async function adminList(qs) {
  const w = [], p = [];
  const s = String(qs.get("q") || "").trim().slice(0, 60);
  if (s) { const like = "%" + s + "%", d = s.replace(/\D/g, ""); w.push("(c.name LIKE ? OR c.email LIKE ? OR c.ref_code LIKE ?" + (d.length >= 3 ? " OR c.phone LIKE ?" : "") + ")"); p.push(like, like, like); if (d.length >= 3) p.push("%" + d + "%"); }
  const f = qs.get("f");
  if (f === "activos") w.push("c.active = 1"); else if (f === "off") w.push("c.active = 0"); else if (f === "promo") w.push("c.promo_ok = 1 AND c.active = 1");
  const having = f === "sin" ? "HAVING n = 0" : f === "con" ? "HAVING n > 0" : "";
  const rows = await q(`SELECT c.id, c.name, c.email, c.phone, c.active, c.promo_ok, c.created_at, c.last_login, c.notes <> '' AS has_note,
      COUNT(o.id) n, COALESCE(SUM(o.status = 'entregado'), 0) ent, COALESCE(SUM(CASE WHEN o.status = 'entregado' THEN o.total END), 0) gastado, MAX(o.created_at) ultimo
    FROM customers c LEFT JOIN orders o ON o.customer_id = c.id ${w.length ? "WHERE " + w.join(" AND ") : ""} GROUP BY c.id ${having}
    ORDER BY ${SORTS[qs.get("sort")] || SORTS.recientes} LIMIT 500`, p);
  const t = await one(`SELECT COUNT(*) n, SUM(created_at > UTC_TIMESTAMP() - INTERVAL 30 DAY) nuevos, SUM(active = 0) off, SUM(promo_ok) promo,
      (SELECT COUNT(DISTINCT customer_id) FROM orders WHERE customer_id IS NOT NULL AND status = 'entregado') compran,
      (SELECT AVG(total) FROM orders WHERE customer_id IS NOT NULL AND status = 'entregado') ticket FROM customers`);
  return { totales: { clientes: t.n, nuevos30: +t.nuevos || 0, desactivados: +t.off || 0, promo: +t.promo || 0, compran: t.compran, ticket: Math.round((+t.ticket || 0) * 100) / 100 },
    clientes: rows.map(r => ({ ...r, gastado: +r.gastado, ent: +r.ent, has_note: !!r.has_note })) };
}
async function adminGet(id) {
  const c = await one("SELECT * FROM customers WHERE id = ?", [id]); if (!c) throw new H.E(404, "Ese cliente no existe");
  const [os, ad, cups, inv, by, ses, phones] = await Promise.all([
    q("SELECT o.*, k.name AS kname FROM orders o LEFT JOIN kitchens k ON k.id = o.kitchen_id WHERE o.customer_id = ? ORDER BY o.id DESC LIMIT 200", [id]),
    q("SELECT * FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, COALESCE(last_used, created_at) DESC", [id]),
    q("SELECT code, label, value, min, expires, uses, active, origin FROM coupons WHERE customer_id = ? ORDER BY id DESC", [id]),
    q("SELECT id, name, ref_rewarded, created_at FROM customers WHERE referred_by = ? ORDER BY id DESC", [id]),
    c.referred_by ? one("SELECT id, name FROM customers WHERE id = ?", [c.referred_by]) : null,
    one("SELECT COUNT(*) n, MAX(created_at) ult FROM customer_sessions WHERE customer_id = ? AND expires > UTC_TIMESTAMP()", [id]),
    q("SELECT phone, COUNT(*) n FROM orders WHERE customer_id = ? GROUP BY phone ORDER BY n DESC LIMIT 5", [id])
  ]);
  const ent = os.filter(o => o.status === "entregado"), rated = ent.filter(o => o.rating);
  const gastado = ent.reduce((a, o) => a + +o.total, 0), cnt = {}, kit = {};
  ent.forEach(o => { H.parseItems(o).forEach(l => { cnt[l.n] = (cnt[l.n] || 0) + l.q; }); if (o.kname) kit[o.kname] = (kit[o.kname] || 0) + 1; });
  return {
    cliente: { id: c.id, nombre: c.name, email: c.email || "", tel: c.phone || "", clave: !!c.pass, active: !!c.active, promo_ok: !!c.promo_ok, notes: c.notes || "", alta: c.created_at, ultimo_acceso: c.last_login,
      ref_code: c.ref_code || "", invitado_por: by ? { id: by.id, nombre: by.name } : null, sellos_dados: c.loyalty_given, sesiones: ses.n },
    resumen: { pedidos: os.length, entregados: ent.length, cancelados: os.filter(o => o.status === "cancelado").length, en_curso: os.filter(o => !["entregado", "cancelado"].includes(o.status)).length,
      gastado: Math.round(gastado * 100) / 100, ticket: ent.length ? Math.round(gastado / ent.length * 100) / 100 : 0,
      valoracion: rated.length ? Math.round(rated.reduce((a, o) => a + o.rating, 0) / rated.length * 10) / 10 : null, valorados: rated.length,
      cinco: ent.filter(o => o.rating === 5).length, primero: os.length ? os[os.length - 1].created_at : null, ultimo: os.length ? os[0].created_at : null,
      favoritos: Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, v]) => ({ n, v })), cocinas: Object.entries(kit).sort((a, b) => b[1] - a[1]).map(([n, v]) => ({ n, v })) },
    telefonos: phones.map(x => ({ tel: x.phone, n: x.n })),
    pedidos: os.map(o => ({ ...orderOut(o, true), id: o.id, token: undefined, notas: o.notes || "" })),
    direcciones: ad.map(addrOut),
    cupones: cups.map(x => ({ code: x.code, txt: x.label, value: +x.value, min: +x.min, expires: x.expires, usado: x.uses > 0, active: !!x.active, origin: x.origin })),
    invitados: inv.map(x => ({ id: x.id, nombre: x.name, pidio: !!x.ref_rewarded, alta: x.created_at }))
  };
}
async function adminUpdate(id, b) {
  const c = await one("SELECT * FROM customers WHERE id = ?", [id]); if (!c) throw new H.E(404, "Ese cliente no existe");
  const sets = [], vals = [];
  if ("nombre" in b) { sets.push("name = ?"); vals.push(H.str(b.nombre, 80, true, "Nombre")); }
  if ("email" in b) { const v = String(b.email || "").trim(); sets.push("email = ?"); vals.push(v ? H.normDest("email", v) : null); }
  if ("tel" in b) { const v = String(b.tel || "").trim(); sets.push("phone = ?"); vals.push(v ? H.normDest("sms", v) : null); }
  if ("notes" in b) { sets.push("notes = ?"); vals.push(H.str(b.notes, 500, false, "Notas")); }
  if ("promo_ok" in b) { sets.push("promo_ok = ?"); vals.push(H.bool(b.promo_ok)); }
  if ("active" in b) { sets.push("active = ?"); vals.push(H.bool(b.active)); }
  const em = "email" in b ? vals[sets.indexOf("email = ?")] : c.email, ph = "tel" in b ? vals[sets.indexOf("phone = ?")] : c.phone;
  if (!em && !ph) throw H.bad("El cliente necesita un correo o un móvil para poder entrar");
  try { if (sets.length) await q(`UPDATE customers SET ${sets.join(", ")} WHERE id = ?`, [...vals, id]); }
  catch (e) { if (e.code === "ER_DUP_ENTRY") throw H.bad("Ese correo o móvil ya lo usa otro cliente"); throw e; }
  if ("active" in b && !H.bool(b.active)) await q("DELETE FROM customer_sessions WHERE customer_id = ?", [id]);
}
async function adminGift(id, b) {
  const c = await one("SELECT id, active FROM customers WHERE id = ?", [id]); if (!c) throw new H.E(404, "Ese cliente no existe");
  if (!c.active) throw H.bad("El cliente está desactivado");
  const value = Math.round(H.num(b.value, "Importe", { min: 0.5, max: 100 }) * 100) / 100;
  const days = Math.round(H.num(b.days || 30, "Días", { min: 1, max: 365 }));
  const min = Math.round(H.num(b.min || 0, "Pedido mínimo", { min: 0, max: 999 }) * 100) / 100;
  return { code: await H.issue(id, value, H.str(b.label, 80, true, "Motivo"), "regalo", min, days) };
}
async function adminCoupon(id, code, active) {
  const r = await q("UPDATE coupons SET active = ? WHERE customer_id = ? AND code = ?", [active ? 1 : 0, id, String(code).slice(0, 40)]);
  if (!r.affectedRows) throw new H.E(404, "Ese cupón no es de este cliente");
}
async function adminLogout(id) { await q("DELETE FROM customer_sessions WHERE customer_id = ?", [id]); }
async function adminDelete(id) { const c = await one("SELECT id FROM customers WHERE id = ?", [id]); if (!c) throw new H.E(404, "Ese cliente no existe"); await wipe(id); }

module.exports = { since, init, meExtra, updateMe, orders, addrSave, addrDelete, rememberAddress, exportData, deleteMe, logoutAll,
  adminList, adminGet, adminUpdate, adminGift, adminCoupon, adminLogout, adminDelete };
