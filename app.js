(async () => {
  "use strict";
  // ---------- Utilidades
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const eur = n => (Math.round(n * 100) / 100).toFixed(2).replace(".", ",") + " €";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const NOIMG = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="#f3ede6"/><text x="2" y="1.95" font-size="1.1" text-anchor="middle">🍽️</text></svg>');
  // Acepta nombres de la demo ("smash-doble"), rutas guardadas ("uploads/x.webp", "img/x.webp") o enlaces https
  const img = n => !n ? NOIMG : /^https?:|\//.test(n) ? n : `img/${n}.webp`;

  // ---------- Datos: base de datos real (api/) o, si no hay servidor (GitHub Pages), datos de ejemplo
  // En comidacerca.com la API sigue en qwertyresto.xyz (una sola copia del servidor y del puente con CD)
  const API = /(^|\.)comidacerca\.com$/.test(location.hostname) ? "https://qwertyresto.xyz/comidacerca/api" : "api";
  let LIVE = false, SET = {};
  try {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(API + "/public/catalog", { signal: ctl.signal, cache: "no-store" }); clearTimeout(tm);
    if (r.ok && /json/.test(r.headers.get("content-type") || "")) {
      const c = await r.json(); LIVE = true; SET = c.settings || {};
      Object.assign(window, { CC_RESTAURANTES: c.restaurantes, CC_CATEGORIAS: c.categorias, CC_PROMOS: c.promos, CC_COCINAS: c.cocinas, CC_CUPONES: {},
        CC_ZONAS: { [SET.ciudad || "Tu ciudad"]: c.zonas }, CC_ENVIO: { gratisDesde: SET.envio_gratis, servicio: SET.servicio, km: SET.envio_km } });
    } else if (r.status !== 404) throw new Error("api " + r.status);
  } catch (e) {
    document.getElementById("app").innerHTML = `<div class="wrap empty-state" style="padding:80px 20px"><div class="e">🔌</div><h2>No podemos cargar la carta ahora mismo</h2><p class="muted">Inténtalo de nuevo en unos minutos.</p><button class="btn" onclick="location.reload()">Reintentar</button></div>`;
    return;
  }
  if (!LIVE) SET = { abierto: true, ciudad: "Madrid", whatsapp: "34612271345", horario: "Todos los días de 12:00 a 00:00", aviso: "🛠️ Versión de prueba · restaurantes, carta y precios de ejemplo",
    pagos: [{ id: "tarjeta", n: "Tarjeta (datáfono)" }, { id: "bizum", n: "Bizum" }, { id: "efectivo", n: "Efectivo" }] };
  const PAGOS = SET.pagos && SET.pagos.length ? SET.pagos : [{ id: "efectivo", n: "Efectivo" }];
  const PAY_I = { tarjeta: ["💳", "Al repartidor"], bizum: ["📱", "Al recibirlo"], efectivo: ["💶", "Al repartidor"] };
  const api = async (method, path, body) => {
    const h = { "Content-Type": "application/json" }; if (S.cli && S.cli.token) h["X-Cliente"] = S.cli.token;
    const r = await fetch(API + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || "No se pudo conectar. Inténtalo de nuevo."); e.status = r.status; throw e; } return j;
  };
  const av = $(".aviso"); if (av) { av.textContent = SET.aviso || ""; av.hidden = !SET.aviso; }
  if (LIVE) { const emp = $("#empLink"); if (emp) emp.hidden = false; }
  if (SET.whatsapp) {
    const wa = "https://wa.me/" + String(SET.whatsapp).replace(/\D/g, "") + "?text=" + encodeURIComponent("Hola ComidaCerca 👋");
    const b = document.createElement("a"); b.className = "wa-fab"; b.href = wa; b.target = "_blank"; b.rel = "noopener"; b.setAttribute("aria-label", "Escríbenos por WhatsApp"); b.title = "Escríbenos por WhatsApp";
    b.innerHTML = '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path fill="#fff" d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3Zm0 23.7c-2 0-4-.5-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.7 10.7 0 1 1 16 26.7Zm5.9-8c-.3-.2-1.9-1-2.2-1-.3-.1-.5-.2-.7.1l-1 1.3c-.2.2-.4.2-.7.1a8.8 8.8 0 0 1-4.4-3.8c-.3-.6.3-.5 1-1.7.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.8s1.2 3.3 1.4 3.5c.2.2 2.4 3.6 5.8 5.1 2.2.9 3 1 4.1.8.7-.1 1.9-.8 2.2-1.5.3-.7.3-1.4.2-1.5l-.6-.4Z"/></svg>';
    document.body.appendChild(b);
    const pie = $(".pie-in > div:nth-child(2)"); if (pie) pie.insertAdjacentHTML("beforeend", `<a href="${wa}" target="_blank" rel="noopener">💬 WhatsApp</a>`);
  }
  const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const km = (a, b) => { const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lon - a.lon) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };

  const REST = window.CC_RESTAURANTES, CATS = window.CC_CATEGORIAS, PROMOS = window.CC_PROMOS, COCINAS = window.CC_COCINAS;
  const ENVIO = window.CC_ENVIO, CUPONES = window.CC_CUPONES, ZONAS = window.CC_ZONAS;
  const DISH = {};
  REST.forEach(r => r.platos.forEach(d => (DISH[d.id] = { r, d })));
  const R = id => REST.find(r => r.id === id);
  const mono = r => r.nombre.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
  const ESTADOS = [
    { n: "Nuevo", i: "🧾", d: "Hemos recibido tu pedido" },
    { n: "En cocina", i: "🏠", d: "La cocina más cercana lo ha aceptado" },
    { n: "Preparando", i: "👩‍🍳", d: "Lo están cocinando ahora" },
    { n: "Listo", i: "🛍️", d: "Bien cerrado y esperando al repartidor" },
    { n: "En camino", i: "🛵", d: "Tu repartidor va hacia tu casa" },
    { n: "Entregado", i: "🎉", d: "¡Que aproveche!" }
  ];
  const DEMO_T = [0, 6, 16, 34, 46, 106]; // segundos de la simulación para cada estado

  // ---------- Estado
  const S = {
    addr: load("cc_addr", null),
    cart: load("cc_cart2", []),
    favs: new Set(load("cc_favs", [])),
    coupon: load("cc_coupon", null),
    order: load("cc_order", null),
    cli: load("cc_cli", null), // cuenta del cliente: { token, nombre, email, tel }
    f: { cat: null, chips: new Set(), sort: "rec" }
  };
  S.cart = S.cart.filter(l => DISH[l.did]);
  if (S.coupon && !CUPONES[S.coupon]) S.coupon = null; // en la tienda real el cupón se vuelve a comprobar
  const ZALL = Object.assign({}, ...Object.values(ZONAS)), CIUDAD = Object.keys(ZONAS)[0] || "";
  const zonaDe = cp => { for (const c in ZONAS) if (ZONAS[c][cp]) { const [muni, lat, lon, envio] = ZONAS[c][cp]; return { ciudad: c, muni, lat, lon, envio: envio == null ? null : envio }; } return null; };
  // Envío: el precio del código postal elegido si lo tiene; si no, el de la marca
  // Si el CP no tiene precio fijo: por distancia a la cocina más cercana (desde su ubicación o el centro del CP), igual que el servidor
  const envioCp = () => {
    const z = S.addr && zonaDe(S.addr.cp); if (!z) return null;
    if (z.envio != null) return z.envio;
    const T = ENVIO.km; if (!Array.isArray(T) || !T.length || z.lat == null || !COCINAS || !COCINAS.length) return null;
    const g = S.addr.gps, here = g && g.lat != null && km(z, g) < 6 ? g : z;
    const d = Math.min(...COCINAS.map(k => km(here, k)));
    return (T.find(([k]) => d <= k + 1e-9) || T[T.length - 1])[1];
  };
  const envioDe = r => { const e = envioCp(); return e != null ? e : r.envio; };
  const cocinaDe = a => a && COCINAS.length ? COCINAS.map(k => ({ ...k, d: km(a, k) })).sort((x, y) => x.d - y.d)[0] : null;
  const etaDe = r => { const k = cocinaDe(S.addr); const extra = k ? Math.min(12, Math.round(k.d * 1.6)) : 0; return [r.tiempo[0] + extra, r.tiempo[1] + extra]; };

  // ---------- Carrito
  const lineUnit = l => DISH[l.did].d.p + l.opts.reduce((a, o) => a + (o.p || 0), 0);
  const cartCount = () => S.cart.reduce((a, l) => a + l.qty, 0);
  // Ventas extra: "lleva otro y ahorra" (2ª unidad con descuento) y sugerencias de bebidas y complementos.
  // La misma regla está en el servidor (server/app.js, segundaDesc): si se cambia aquí, cambiarla allí.
  const SEG = Math.max(0, Math.min(90, +SET.segunda_pct || 0));
  const RX_BEB = /bebida|refresco|cerveza|licor|vino/i, RX_SIDE = /complement|entrante|compartir|acompa|sides|extra|salsa/i;
  const segOk = d => SEG > 0 && d.tag !== "2x1" && !RX_BEB.test(d.sec || "") && !/extra|salsa/i.test(d.sec || "");
  function segundaDesc() {
    const by = {};
    S.cart.forEach(l => { const d = DISH[l.did].d; if (!segOk(d)) return; const g = (by[l.did] = by[l.did] || { n: 0, min: Infinity }); g.n += l.qty; g.min = Math.min(g.min, lineUnit(l)); });
    return Math.round(Object.values(by).reduce((a, g) => a + Math.floor(g.n / 2) * g.min * SEG / 100, 0) * 100) / 100;
  }
  // Hasta n sugerencias de los mismos restaurantes: bebidas y complementos sin opciones obligatorias que aún no están en el pedido
  function sugerencias(rids, n, sinDid) {
    const enCarro = new Set(S.cart.map(l => l.did));
    const pool = REST.filter(r => rids.includes(r.id)).flatMap(r => r.platos)
      .filter(d => d.id !== sinDid && !enCarro.has(d.id) && (RX_BEB.test(d.sec || "") || RX_SIDE.test(d.sec || "")) && !(d.op || []).some(g => g.req) && d.tag !== "2x1");
    const beb = pool.filter(d => RX_BEB.test(d.sec)).sort((a, b) => b.pop - a.pop), side = pool.filter(d => !RX_BEB.test(d.sec)).sort((a, b) => b.pop - a.pop || a.p - b.p);
    const out = [];
    while (out.length < n && (beb.length || side.length)) { if (side.length) out.push(side.shift()); if (out.length < n && beb.length) out.push(beb.shift()); }
    return out;
  }
  const esExtra = d => RX_BEB.test(d.sec || "") || RX_SIDE.test(d.sec || "");
  function totals(tip = 0) {
    const sub = S.cart.reduce((a, l) => a + lineUnit(l) * l.qty, 0);
    const seg = segundaDesc();
    const rs = [...new Set(S.cart.map(l => DISH[l.did].r.id))].map(R);
    const envioBase = rs.length ? (envioCp() ?? Math.max(...rs.map(r => r.envio))) : 0;
    const envio = ENVIO.gratisDesde && sub >= ENVIO.gratisDesde ? 0 : envioBase;
    const minimo = rs.length ? Math.max(...rs.map(r => r.minimo)) : 0;
    let desc = 0;
    const c = S.coupon && CUPONES[S.coupon];
    if (c && sub >= c.min) desc = c.v ? Math.min(sub, c.v) : Math.round(sub * c.pct) / 100;
    const serv = sub ? ENVIO.servicio : 0;
    return { sub, envio, envioBase, serv, desc, seg, tip, minimo, rs, total: Math.max(0, sub + envio + serv - desc - seg + tip) };
  }
  function saveCart() { save("cc_cart2", S.cart); paintCartBits(); }
  function addLine(did, opts = [], note = "", qty = 1, quiet = false) {
    const key = did + "|" + opts.map(o => o.n).join(",") + "|" + note;
    const ex = S.cart.find(l => l.key === key);
    if (ex) ex.qty += qty; else S.cart.push({ key, did, opts, note, qty });
    saveCart();
    const b = $("#cartBtn"); b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump");
    if (!quiet) toast(`✅ ${DISH[did].d.n} añadido`);
  }
  function changeQty(key, d) {
    const l = S.cart.find(x => x.key === key); if (!l) return;
    l.qty += d; if (l.qty <= 0) S.cart = S.cart.filter(x => x !== l);
    saveCart();
  }
  function cartHTML(opts = {}) {
    if (!S.cart.length) return `<div class="cart-empty"><div class="ce-i">🛍️</div><b>Tu pedido está vacío</b><p>Añade platos de cualquier restaurante: los juntamos en un solo envío.</p></div>`;
    const t = totals();
    const lines = S.cart.map(l => { const { r, d } = DISH[l.did]; return `
      <div class="cl"><img src="${img(d.img)}" alt="" loading="lazy"><div class="cl-t"><b>${esc(d.n)}</b>
      <small class="from">${esc(r.nombre)}</small>${l.opts.length ? `<small>${l.opts.map(o => esc(o.n)).join(" · ")}</small>` : ""}${l.note ? `<small>📝 ${esc(l.note)}</small>` : ""}
      <div class="qty"><button data-act="qty" data-k="${esc(l.key)}" data-v="-1" aria-label="Quitar uno">${l.qty === 1 ? "🗑" : "−"}</button><b>${l.qty}</b><button data-act="qty" data-k="${esc(l.key)}" data-v="1" aria-label="Añadir uno">+</button></div>
      ${segOk(d) && S.cart.filter(x => x.did === l.did).reduce((a, x) => a + x.qty, 0) % 2 === 1 && S.cart.find(x => x.did === l.did) === l ? `<button class="seg-nudge" data-act="qty" data-k="${esc(l.key)}" data-v="1">➕ Añade otro y ahorra ${eur(lineUnit(l) * SEG / 100)}</button>` : ""}</div>
      <span class="cl-p">${eur(lineUnit(l) * l.qty)}</span></div>`; }).join("");
    const sug = opts.sug === false ? [] : sugerencias(t.rs.map(r => r.id), 6);
    const sugH = sug.length ? `<div class="sug"><b>¿Te apetece algo más?</b><div class="sug-row">${sug.map(d => `<button class="sug-i" data-act="quick" data-d="${d.id}"><img src="${img(d.img)}" alt="" loading="lazy"><span>${esc(d.n)}</span><em>+ ${eur(d.p)}</em></button>`).join("")}</div></div>` : "";
    const falta = ENVIO.gratisDesde - t.sub;
    const prog = !ENVIO.gratisDesde ? "" : falta > 0
      ? `<div class="progress">Te faltan <b>${eur(falta)}</b> para el envío gratis<div class="bar"><i style="width:${Math.min(100, t.sub / ENVIO.gratisDesde * 100)}%"></i></div></div>`
      : `<div class="progress done">🎉 ¡Tienes envío gratis!<div class="bar"><i style="width:100%"></i></div></div>`;
    const mix = t.rs.length > 1 ? `<div class="mix">✨ Pides a ${t.rs.length} restaurantes y pagas <b>un solo envío</b>: todo sale de la misma cocina.</div>` : "";
    return `${lines}${sugH}${mix}${prog}
      <div class="sum"><div><span>Productos</span><span>${eur(t.sub)}</span></div>
      <div><span>Envío</span><span>${t.envio ? eur(t.envio) : '<span class="free">Gratis</span>'}</span></div>
      <div><span>Gastos de gestión</span><span>${eur(t.serv)}</span></div>
      ${t.seg ? `<div class="disc"><span>2ª unidad −${SEG} %</span><span>−${eur(t.seg)}</span></div>` : ""}
      ${t.desc ? `<div class="disc"><span>Cupón ${esc(S.coupon)}</span><span>−${eur(t.desc)}</span></div>` : ""}
      <div class="tot"><span>Total</span><span>${eur(t.total)}</span></div></div>
      ${opts.btn !== false ? `<button class="btn block" data-act="checkout" style="margin-top:14px" ${t.sub < t.minimo ? "disabled" : ""}>${t.sub < t.minimo ? `Pedido mínimo ${eur(t.minimo)}` : `Ir a pagar · ${eur(t.total)}`}</button>` : ""}`;
  }
  function paintCartBits() {
    const n = cartCount(), t = totals();
    $("#cartCount").textContent = n;
    const tc = $("#tabCount"); tc.textContent = n; tc.hidden = !n;
    const onCheckout = location.hash.startsWith("#/pedido") || location.hash.startsWith("#/seguimiento");
    $("#cartbar").hidden = !n || onCheckout;
    $("#cbN").textContent = n; $("#cbT").textContent = eur(t.total);
    if ($("#drawer").classList.contains("on")) $("#drBody").innerHTML = cartHTML();
    const side = $("#sideCart"); if (side) side.innerHTML = cartHTML();
    $$(".inc[data-d]").forEach(b => { const q = S.cart.filter(l => l.did === b.dataset.d).reduce((a, l) => a + l.qty, 0); b.textContent = q; b.hidden = !q; });
    if (location.hash.startsWith("#/pedido")) { const s = $("#coSum"); if (s) s.innerHTML = summaryHTML(); }
  }

  // ---------- UI general
  let toastT;
  function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2200); }
  function lock(on) { document.body.classList.toggle("lock", on); }
  function openDrawer(on) { if (on) $("#drBody").innerHTML = cartHTML(); $("#drawer").classList.toggle("on", on); $("#veil").classList.toggle("on", on); lock(on); }
  function closeSheets() { $$(".sheet").forEach(s => (s.hidden = true)); lock(false); }
  function paintAddr() { $("#addrLabel").textContent = S.addr ? (S.addr.street ? `${S.addr.street}, ` : "") + `${S.addr.cp} ${S.addr.muni}` : "Elige tu dirección"; }
  function openAddr() {
    const sh = $("#addrSheet"); sh.hidden = false; lock(true);
    $("#addrCp").value = S.addr?.cp || ""; $("#addrStreet").value = S.addr?.street || ""; $("#addrMsg").textContent = ""; $("#addrMsg").className = "addr-msg";
    setTimeout(() => $("#addrCp").focus(), 50);
  }
  function setAddr(cp, street = "", gps) {
    const z = zonaDe(cp); if (!z) return null;
    if (gps === undefined && S.addr && S.addr.gps && S.addr.gps.cp === cp && S.addr.gps.street === street) gps = S.addr.gps;
    S.addr = { cp, street, ...z, ...(gps ? { gps } : {}) }; save("cc_addr", S.addr); paintAddr(); return z;
  }

  // ---------- «Usar mi ubicación»: GPS del móvil + dirección con CartoCiudad (IGN, gratis). El cliente solo corrige si hace falta.
  const TITLE_LOW = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "a"]);
  const titulo = s => String(s || "").toLowerCase().split(/\s+/).map((w, i) => i && TITLE_LOW.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  function locateMe(btn) {
    const txt = btn ? btn.innerHTML : "";
    if (btn) { btn.disabled = true; btn.innerHTML = "📍 Buscando tu ubicación…"; }
    const end = () => { if (btn) { btn.disabled = false; btn.innerHTML = txt; } };
    return new Promise((ok, ko) => {
      if (!navigator.geolocation) return ko(new Error("Tu navegador no permite compartir la ubicación. Escribe la dirección a mano."));
      navigator.geolocation.getCurrentPosition(ok, e => ko(new Error(e.code === 1 ? "No has dado permiso para usar tu ubicación. Actívalo en el navegador o escribe la dirección a mano." : "No hemos podido saber dónde estás. Inténtalo otra vez o escribe la dirección a mano.")),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    }).then(async p => {
      const { latitude: lat, longitude: lon, accuracy: acc } = p.coords;
      const r = await fetch(`https://www.cartociudad.es/geocoder/api/geocoder/reverseGeocode?lon=${lon}&lat=${lat}`).then(r => r.ok ? r.json() : null).catch(() => null);
      if (!r || !r.address) throw new Error("Te hemos encontrado, pero no sabemos el nombre de la calle. Escríbela a mano, por favor.");
      const street = (r.tip_via ? titulo(r.tip_via) + " " : "") + titulo(r.address) + (r.portalNumber && !r.noNumber ? ", " + r.portalNumber : "");
      const cp = String(r.postalCode || "");
      // Si la señal es muy imprecisa (más de 150 m) no se manda el punto: se usará la dirección escrita
      return { street, cp, muni: r.muni, acc: Math.round(acc), gps: acc <= 150 ? { lat: +lat.toFixed(6), lon: +lon.toFixed(6), street, cp } : null };
    }).finally(end);
  }
  const locMsg = l => l.acc > 150 ? `⚠️ Tu ubicación es poco precisa (±${l.acc} m). Revisa bien la calle y el número.` : "✅ Te hemos encontrado. Revisa la calle y el número y corrígelos si hace falta.";
  function flash(...els) { els.forEach(el => { if (!el) return; el.classList.remove("filled"); void el.offsetWidth; el.classList.add("filled"); }); }

  // ---------- Vistas
  const stars = r => !r.rating ? `<span class="rate new">Nuevo</span>` : `<span class="rate">${r.rating.toFixed(1).replace(".", ",")}</span> <span class="muted">(${r.opiniones > 999 ? (r.opiniones / 1000).toFixed(1).replace(".", ",") + " mil" : r.opiniones})</span>`;
  function restCard(r) {
    const [a, b] = etaDe(r);
    return `<a class="rc fade-in" href="#/r/${r.id}">
      <div class="rc-img"><img src="${img(r.cover)}" alt="${esc(r.nombre)}" loading="lazy">
        ${r.promo ? `<span class="badge${envioDe(r) === 0 ? " green" : ""}">${esc(r.promo)}</span>` : ""}
        <button class="fav${S.favs.has(r.id) ? " on" : ""}" data-act="fav" data-r="${r.id}" aria-label="Guardar en favoritos">${S.favs.has(r.id) ? "♥" : "♡"}</button>
        <span class="eta">${a}-${b} min</span></div>
      <div class="rc-info"><span class="mono" style="background:${esc(r.color)}">${mono(r)}</span><div>
        <h3>${esc(r.nombre)}</h3>
        <p>${stars(r)}<span class="dot"></span>${esc((r.tipo || "").split(" · ")[0])}</p>
        <p>${envioDe(r) === 0 ? '<span class="free">Envío gratis</span>' : `Envío ${eur(envioDe(r))}`}<span class="dot"></span>Mín. ${eur(r.minimo)}</p>
      </div></div></a>`;
  }
  function dishCard(r, d) {
    return `<div class="dc" role="button" tabindex="0" data-act="dish" data-d="${d.id}">
      <div class="dc-img"><img src="${img(d.img)}" alt="${esc(d.n)}" loading="lazy"><button class="plus" data-act="quick" data-d="${d.id}" aria-label="Añadir ${esc(d.n)}">+</button></div>
      <div class="dc-b"><b>${esc(d.n)}</b><small>${esc(r.nombre)}</small><span class="pr">${eur(d.p)}</span></div></div>`;
  }
  function filteredRests() {
    let L = REST.slice();
    if (S.f.cat) L = L.filter(r => r.cat.includes(S.f.cat));
    if (S.f.chips.has("rapido")) L = L.filter(r => etaDe(r)[1] <= 30);
    if (S.f.chips.has("top")) L = L.filter(r => r.rating >= 4.7);
    if (S.f.chips.has("ofertas")) L = L.filter(r => r.promo);
    if (S.f.chips.has("gratis")) L = L.filter(r => envioDe(r) === 0);
    if (S.f.chips.has("fav")) L = L.filter(r => S.favs.has(r.id));
    if (S.f.sort === "rapido") L.sort((a, b) => etaDe(a)[0] - etaDe(b)[0]);
    else if (S.f.sort === "valor") L.sort((a, b) => b.rating - a.rating);
    else if (S.f.sort === "envio") L.sort((a, b) => envioDe(a) - envioDe(b));
    else L.sort((a, b) => (b.destacado ? 1 : 0) - (a.destacado ? 1 : 0));
    return L;
  }
  function restGridHTML() {
    if (!REST.length) return `<div class="empty-state"><div class="e">👩‍🍳</div><b>Estamos preparando la carta</b><p class="muted">Muy pronto podrás pedir aquí.</p></div>`;
    const L = filteredRests();
    if (!L.length) return `<div class="empty-state"><div class="e">🔎</div><b>No hay restaurantes con esos filtros</b><p><button class="ghost" data-act="clearf">Quitar filtros</button></p></div>`;
    return L.map(restCard).join("");
  }
  // ---------- Portada animada: fotos que se van fundiendo con zoom lento, textos que entran y tarjeta de seguimiento
  let heroIdx = 0, heroTimer = null, heroSeen = false;
  const heroSlides = () => [{ img: "hero" }, ...REST.filter(r => r.cover).slice(0, 4).map(r => ({ img: r.cover, n: r.nombre, id: r.id }))];
  function heroHTML() {
    const muni = S.addr ? S.addr.muni : null, sl = heroSlides(); if (heroIdx >= sl.length) heroIdx = 0;
    const intro = !heroSeen; heroSeen = true;
    const closed = SET.abierto === false ? `<div class="closed-note">🌙 Ahora mismo estamos cerrados${SET.horario ? " · " + esc(SET.horario) : ""}. Puedes ver la carta y pedir cuando abramos.</div>` : "";
    const cur = sl[heroIdx];
    return `<section class="hero${intro ? " intro" : ""}">
      <div class="hero-bg" role="img" aria-label="Platos de nuestros restaurantes">${sl.map((x, i) => `<div class="hs kb${i % 4}${i === heroIdx ? " on" : ""}" style="background-image:url('${esc(img(x.img))}')"></div>`).join("")}</div>
      <div class="hero-glow" aria-hidden="true"></div>
      <div class="hero-in">
        <h1><span class="hl">Comida rica,</span> <em class="hl">cerca de ti.</em></h1>
        <p class="hl">Tus restaurantes favoritos, cocinados en la cocina más cercana a tu casa. Llega antes, llega caliente y lo sigues en el mapa.</p>
        <form class="hero-form hl" id="heroForm"><label>📍<input id="heroCp" inputmode="numeric" maxlength="5" placeholder="Tu código postal" value="${esc(S.addr?.cp || "")}" aria-label="Código postal"></label><button class="btn">Ver restaurantes</button></form>
        <button type="button" class="hero-loc hl" data-act="locate" data-to="hero">📍 Usar mi ubicación</button>
        ${closed}<div class="hero-msg ${muni ? "ok" : ""}" id="heroMsg">${muni ? `✅ Entregamos en ${esc(muni)} · ${esc(S.addr.cp)}` : ""}</div>
        <div class="hero-badges hl"><span>⚡ 25-35 min</span><span>🛵 Seguimiento en vivo</span>${REST.length > 1 ? `<span>🍽️ ${REST.length} restaurantes, un solo envío</span>` : ""}</div>
      </div>
      <div class="hero-live hl" aria-hidden="true"><div class="hl-top"><span class="hl-dot"></span>Seguimiento en vivo</div>
        <div class="hl-steps"><span>🍳 Cocina</span><span>En camino</span><span>Tu casa 🏠</span></div>
        <div class="hl-bar"><i></i><b>🛵</b></div><small>Ves tu pedido en el mapa desde la cocina hasta tu puerta</small></div>
      ${sl.length > 1 ? `<div class="hero-now"><a id="heroNow" class="${cur.id ? "" : "off"}" href="${cur.id ? "#/r/" + esc(cur.id) : "#/"}"><small>Ahora en ComidaCerca</small><b>${esc(cur.n || "")}</b> →</a>
        <div class="hero-dots">${sl.map((x, i) => `<button data-act="heroGo" data-v="${i}" class="${i === heroIdx ? "on" : ""}" aria-label="Foto ${i + 1}"></button>`).join("")}</div></div>` : ""}
    </section>`;
  }
  function heroGo(i) {
    const sl = heroSlides(), hs = $$(".hero .hs"); if (!hs.length) return;
    const prev = heroIdx; heroIdx = (i + sl.length) % sl.length; if (prev === heroIdx) return;
    hs.forEach((el, k) => { el.classList.toggle("prev", k === prev); el.classList.toggle("on", k === heroIdx); });
    $$(".hero-dots button").forEach((b, k) => b.classList.toggle("on", k === heroIdx));
    const a = $("#heroNow"), x = sl[heroIdx];
    if (a) { a.classList.add("swap"); setTimeout(() => { a.querySelector("b").textContent = x.n || ""; a.href = x.id ? "#/r/" + x.id : "#/"; a.classList.toggle("off", !x.id); a.classList.remove("swap"); }, 350); }
  }
  function startHero() {
    clearInterval(heroTimer);
    if (heroSlides().length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    heroTimer = setInterval(() => { if (!$(".hero .hs")) return clearInterval(heroTimer); if (!document.hidden) heroGo(heroIdx + 1); }, 6500);
  }
  function viewHome() {
    const muni = S.addr ? S.addr.muni : null;
    const pops = REST.flatMap(r => r.platos.filter(d => d.pop).map(d => [r, d]));
    const munis = [...new Set(Object.values(ZALL).map(z => z[0]))];
    const nCp = Object.keys(ZALL).length;
    const chip = (id, t) => `<button class="chip${S.f.chips.has(id) ? " on" : ""}" data-act="chip" data-f="${id}">${t}</button>`;
    return `
    ${heroHTML()}

    <div class="wrap">
      ${refBandHTML()}
      ${CATS.length ? `<section class="sec"><div class="sec-h"><h2>¿Qué te apetece?</h2><div class="arrows hide-m"><button data-act="rail" data-t="catsRail" data-v="-1" aria-label="Anterior">‹</button><button data-act="rail" data-t="catsRail" data-v="1" aria-label="Siguiente">›</button></div></div>
        <div class="rail cats" id="catsRail">${CATS.map(c => `<button class="cat${S.f.cat === c.id ? " on" : ""}" data-act="cat" data-c="${c.id}"><span class="ci"><img src="${img(c.img)}" alt="" loading="lazy"></span><span>${esc(c.n)}</span></button>`).join("")}</div>
      </section>` : ""}

      ${PROMOS.length ? `<section class="sec"><div class="sec-h"><h2>Ofertas de la semana</h2><div class="arrows hide-m"><button data-act="rail" data-t="promoRail" data-v="-1" aria-label="Anterior">‹</button><button data-act="rail" data-t="promoRail" data-v="1" aria-label="Siguiente">›</button></div></div>
        <div class="rail promos" id="promoRail">${PROMOS.map(p => `<button class="promo" data-act="promo" data-r="${p.r || ""}"><img src="${img(p.img)}" alt="" loading="lazy"><span class="pill" style="background:${esc(p.c)}">Oferta</span><div><b>${esc(p.t)}</b><small>${esc(p.s)}</small></div></button>`).join("")}</div>
      </section>` : ""}

      ${premiosHTML()}

      <section class="sec" id="rests"><div class="sec-h"><h2>${muni ? `Restaurantes en ${esc(muni)}` : "Restaurantes cerca de ti"}</h2></div>
        <div class="filters">
          ${S.f.cat ? `<button class="chip on" data-act="cat" data-c="${S.f.cat}">${esc((CATS.find(c => c.id === S.f.cat) || {}).n || "")} ✕</button>` : ""}
          ${chip("rapido", "⚡ Menos de 30 min")}${chip("top", "⭐ 4,7 o más")}${chip("ofertas", "🏷️ Ofertas")}${chip("gratis", "🛵 Envío gratis")}${chip("fav", "♥ Favoritos")}
          <select class="sort" id="sort" aria-label="Ordenar"><option value="rec">Recomendados</option><option value="rapido">Más rápidos</option><option value="valor">Mejor valorados</option><option value="envio">Envío más barato</option></select>
        </div>
        <div class="grid-r" id="grid">${restGridHTML()}</div>
      </section>

      ${pops.length ? `<section class="sec"><div class="sec-h"><h2>Lo más pedido</h2><div class="arrows hide-m"><button data-act="rail" data-t="popRail" data-v="-1" aria-label="Anterior">‹</button><button data-act="rail" data-t="popRail" data-v="1" aria-label="Siguiente">›</button></div></div>
        <div class="rail dishes" id="popRail">${pops.map(([r, d]) => dishCard(r, d)).join("")}</div>
      </section>` : ""}

      <section class="sec" id="como"><div class="sec-h"><h2>Así de fácil</h2></div>
        <div class="how">
          <div class="how-c"><div class="hi"><img src="${img("smash-menu")}" alt="" loading="lazy"><span class="num">1</span></div><div class="t"><h3>Elige y mezcla</h3><p>Pizza para unos, poke para otros: pide de varios restaurantes y paga un solo envío.</p></div></div>
          <div class="how-c"><div class="hi"><img src="${img("paso-cocina")}" alt="" loading="lazy"><span class="num">2</span></div><div class="t"><h3>Cocinamos cerca</h3><p>Tu pedido va a la cocina más cercana a tu casa. Menos kilómetros, comida más caliente.</p></div></div>
          <div class="how-c"><div class="hi"><img src="${img("paso-reparto")}" alt="" loading="lazy"><span class="num">3</span></div><div class="t"><h3>Síguelo en vivo</h3><p>Ves cada paso: en cocina, listo, en camino… y a tu repartidor en el mapa.</p></div></div>
        </div>
      </section>

      <section class="band"><div class="band-t">
        <h2>No somos una app más. <em>Somos la cocina de tu barrio.</em></h2>
        <p>Tenemos nuestras propias cocinas repartidas por la ciudad y nuestros propios repartidores. Una central coordina cada pedido de principio a fin para que llegue como recién hecho.</p>
        <div class="band-stats"><div><b>${COCINAS.length}</b><span>${COCINAS.length === 1 ? "cocina" : "cocinas"}${CIUDAD ? " en " + esc(CIUDAD) : ""}</span></div><div><b>${nCp}</b><span>códigos postales</span></div><div><b>${REST.length}</b><span>marcas propias</span></div></div>
        <a class="btn" href="#/nosotros">Conócenos</a>
      </div><div class="band-img"><img src="${img("nos-cocina")}" alt="Cocina profesional con cocineros trabajando" loading="lazy"></div></section>

      <section class="sec" id="zonas"><div class="sec-h"><h2>Dónde repartimos</h2></div>
        <div class="zonas">
          <div class="zona-card"><h3>📍 ${esc(CIUDAD)}${munis.length > 1 ? " y alrededores" : ""}</h3><p class="muted">${nCp ? `${nCp} códigos postales en ${munis.length} ${munis.length === 1 ? "municipio" : "municipios"}.` : "Muy pronto anunciaremos las zonas de reparto."}</p><div class="munis">${munis.map(m => `<span>${esc(m)}</span>`).join("")}</div>
            <form class="hero-form" id="zoneForm" style="margin-top:16px;box-shadow:none;border:1px solid var(--line)"><label>🔎<input id="zoneCp" inputmode="numeric" maxlength="5" placeholder="Comprueba tu código postal" aria-label="Código postal"></label><button class="btn">Comprobar</button></form>
            <div class="addr-msg" id="zoneMsg" style="margin-top:8px"></div></div>
          <div class="zona-card"><h3>🌍 Creciendo</h3><p class="muted">Queremos llevar ComidaCerca a más ciudades y países.</p>
            <div class="cities"><div class="city on">${esc(CIUDAD)} <small>Activo</small></div>${["Barcelona", "Valencia", "Sevilla", "Málaga", "Madrid"].filter(c => c !== CIUDAD).slice(0, 4).map(c => `<div class="city">${c} <small>Próximamente</small></div>`).join("")}<div class="city">Tu ciudad <small>¿Nos escribes?</small></div></div></div>
        </div>
      </section>

      <section class="sec faq" id="faq"><div class="sec-h"><h2>Preguntas frecuentes</h2></div>
        <details><summary>¿Cuánto tarda mi pedido?</summary><p>Normalmente entre 25 y 40 minutos. Como cocinamos en la cocina más cercana a tu casa, el trayecto es corto.</p></details>
        <details><summary>¿Puedo pedir a varios restaurantes a la vez?</summary><p>Sí. Todos nuestros restaurantes cocinan en la misma cocina de tu zona, así que lo juntamos en un solo pedido y pagas un único envío.</p></details>
        <details><summary>¿Cómo pago?</summary><p>Pagas al recibir tu pedido: ${PAGOS.map(p => esc(p.n).toLowerCase()).join(", ").replace(/, ([^,]*)$/, " o $1")}.</p></details>
        <details><summary>¿Puedo seguir mi pedido?</summary><p>Sí. Verás en qué paso está (en cocina, preparando, listo, en camino) y, cuando sale, a tu repartidor en el mapa.</p></details>
        <details><summary>¿Tenéis opciones vegetarianas o veganas?</summary><p>Sí, están marcadas en la carta de cada restaurante.</p></details>
        <details><summary>Tengo una alergia, ¿qué hago?</summary><p>Escríbelo en las notas del plato o del pedido y la cocina lo tendrá en cuenta. Puedes pedir la información de alérgenos de cada plato.</p></details>
      </section>
    </div>`;
  }
  function viewRest(id) {
    const r = R(id);
    if (!r) return `<div class="wrap empty-state"><div class="e">🤔</div><b>Este restaurante no existe</b><p><a class="btn" href="#/">Volver al inicio</a></p></div>`;
    const secs = [...new Set(r.platos.map(d => d.sec))];
    const pops = r.platos.filter(d => d.pop);
    const [a, b] = etaDe(r);
    const item = d => `<div class="it" role="button" tabindex="0" data-act="dish" data-d="${d.id}" data-name="${esc(norm(d.n + " " + d.d))}">
      <div class="it-t"><b>${esc(d.n)}</b><p>${esc(d.d)}</p><div>${d.tag ? `<span class="tag${/Veg/.test(d.tag) ? " v" : ""}">${esc(d.tag)}</span>` : ""}</div><span class="pr">${eur(d.p)}</span></div>
      <div class="it-i"><img src="${img(d.img)}" alt="${esc(d.n)}" loading="lazy"><span class="inc" data-d="${d.id}" hidden>0</span><button class="plus" data-act="quick" data-d="${d.id}" aria-label="Añadir ${esc(d.n)}">+</button></div></div>`;
    return `
    <div class="r-cover"><img src="${img(r.cover)}" alt="${esc(r.nombre)}"><button class="r-back" data-act="back">← Volver</button>
      <button class="fav${S.favs.has(r.id) ? " on" : ""}" data-act="fav" data-r="${r.id}" aria-label="Guardar en favoritos">${S.favs.has(r.id) ? "♥" : "♡"}</button></div>
    <div class="wrap r-layout"><div>
      <div class="r-head"><div class="r-head-top"><span class="mono" style="background:${esc(r.color)}">${mono(r)}</span><div><h1>${esc(r.nombre)}</h1>
        <div class="r-meta">${stars(r)}<span class="dot"></span>${esc(r.tipo)}<span class="dot"></span>${SET.abierto === false ? '<span style="color:var(--r);font-weight:700">Cerrado ahora</span>' : '<span style="color:var(--ok);font-weight:700">Abierto</span>'}${SET.horario ? "&nbsp;· " + esc(SET.horario) : ""}</div></div></div>
        <div class="r-pills"><div class="r-pill"><b>${a}-${b} min</b>Entrega</div><div class="r-pill"><b>${envioDe(r) === 0 ? "Gratis" : eur(envioDe(r))}</b>Envío</div><div class="r-pill"><b>${eur(r.minimo)}</b>Pedido mínimo</div><div class="r-pill"><b>${S.addr && cocinaDe(S.addr) ? esc(cocinaDe(S.addr).n.replace("Cocina ", "")) : "La más cercana"}</b>Cocina</div></div>
        ${r.promo ? `<div class="r-promo">🏷️ ${esc(r.promo)}</div>` : ""}
      </div>
      <div class="r-search"><span>🔍</span><input id="rq" type="search" placeholder="Buscar en ${esc(r.nombre)}" aria-label="Buscar en la carta"></div>
      <nav class="r-tabs" id="rtabs">${pops.length ? `<button data-act="tab" data-s="sec-pop" class="on">⭐ Populares</button>` : ""}${secs.map((s, i) => `<button data-act="tab" data-s="sec-${i}"${!pops.length && !i ? ' class="on"' : ""}>${esc(s)}</button>`).join("")}</nav>
      ${pops.length ? `<section class="menu-sec" id="sec-pop"><h2>⭐ Los más pedidos</h2><div class="pops">${pops.map(d => dishCard(r, d)).join("")}</div></section>` : ""}
      ${secs.map((s, i) => `<section class="menu-sec" id="sec-${i}"><h2>${esc(s)}</h2><div class="items">${r.platos.filter(d => d.sec === s).map(item).join("")}</div></section>`).join("")}
      <div class="empty-state" id="rnone" hidden><div class="e">🔎</div>No encontramos ese plato.</div>
      <p class="muted" style="margin-top:28px;font-size:.85rem">ℹ️ Si tienes alguna alergia o intolerancia, indícalo en las notas del plato. Fotos orientativas.</p>
    </div>
    <aside class="side"><h3>Tu pedido</h3><div id="sideCart">${cartHTML()}</div></aside></div>`;
  }
  function slots() {
    const out = [], d = new Date(); d.setMinutes(d.getMinutes() + 45); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    for (let i = 0; i < 12; i++) { const h = new Date(d.getTime() + i * 15 * 60000); out.push(h.toTimeString().slice(0, 5)); }
    return out;
  }
  function summaryHTML() {
    const tip = +($("input[name=tip]:checked")?.value || 0);
    const t = totals(tip);
    return `<h3>Resumen</h3>${S.cart.map(l => { const { r, d } = DISH[l.did]; return `<div class="cl"><img src="${img(d.img)}" alt=""><div class="cl-t"><b>${l.qty}× ${esc(d.n)}</b><small class="from">${esc(r.nombre)}</small>${l.opts.length ? `<small>${l.opts.map(o => esc(o.n)).join(" · ")}</small>` : ""}</div><span class="cl-p">${eur(lineUnit(l) * l.qty)}</span></div>`; }).join("")}
      <div class="sum"><div><span>Productos</span><span>${eur(t.sub)}</span></div><div><span>Envío</span><span>${t.envio ? eur(t.envio) : '<span class="free">Gratis</span>'}</span></div>
      <div><span>Gastos de gestión</span><span>${eur(t.serv)}</span></div>${t.seg ? `<div class="disc"><span>2ª unidad −${SEG} %</span><span>−${eur(t.seg)}</span></div>` : ""}${t.desc ? `<div class="disc"><span>Cupón ${esc(S.coupon)}</span><span>−${eur(t.desc)}</span></div>` : ""}
      ${t.tip ? `<div><span>Propina repartidor</span><span>${eur(t.tip)}</span></div>` : ""}<div class="tot"><span>Total</span><span>${eur(t.total)}</span></div></div>
      <div class="co-err" id="coErr"></div>
      <button type="button" class="btn block" data-act="submitco" ${t.sub < t.minimo || SET.abierto === false ? "disabled" : ""}>${SET.abierto === false ? "Ahora estamos cerrados" : t.sub < t.minimo ? `Pedido mínimo ${eur(t.minimo)}` : `Hacer pedido · ${eur(t.total)}`}</button>
      <div class="secure">${LIVE ? "🔒 Pagas al recibir tu pedido. No guardamos datos de tarjetas." : "🔒 Versión de prueba: no se cobra nada"}</div>`;
  }
  function viewCheckout() {
    if (!S.cart.length) return `<div class="wrap empty-state"><div class="e">🛍️</div><h2>Tu pedido está vacío</h2><p>Elige algo rico y vuelve aquí para pagar.</p><a class="btn" href="#/">Ver restaurantes</a></div>`;
    const a = S.addr || {}, me = { ...(S.cli ? { nombre: S.cli.nombre, tel: S.cli.tel } : {}), ...load("cc_me", {}) };
    return `<div class="wrap co"><div>
      <a href="#/" class="muted">← Seguir pidiendo</a><h1 style="margin-top:10px">Finalizar pedido</h1>
      ${CUENTA && !S.cli ? `<div class="co-login"><p>${coLoginTxt()}</p><button type="button" class="btn${CUENTA.obligatoria ? "" : " dark"}" data-act="login">Entrar</button></div>` : ""}
      <form id="coForm" class="f" novalidate>
        <div class="box"><h2><i>1</i>Entrega</h2><div class="f">
          <div class="row"><input name="nombre" placeholder="Nombre" autocomplete="name" value="${esc(me.nombre || "")}" required><input name="tel" placeholder="Teléfono" inputmode="tel" autocomplete="tel" value="${esc(me.tel || "")}" required></div>
          <div class="my-cups" id="myAddrs"></div>
          <button type="button" class="locbtn" data-act="locate" data-to="co">📍 Usar mi ubicación actual</button>
          <input name="dir" placeholder="Calle y número" autocomplete="street-address" value="${esc(a.street || me.dir || "")}" required>
          <div class="addr-msg" id="coLoc"></div>
          <div class="row"><input name="piso" placeholder="Piso, puerta, escalera" value="${esc(me.piso || "")}"><input name="cp" placeholder="Código postal" inputmode="numeric" maxlength="5" autocomplete="postal-code" value="${esc(a.cp || "")}" required></div>
          <textarea name="notas" rows="2" placeholder="Indicaciones para el repartidor (timbre, portal...)"></textarea>
          <label class="l">¿Cuándo?</label>
          <div class="seg"><label><input type="radio" name="cuando" value="ya" checked>⚡ Lo antes posible<small>25-40 min</small></label><label><input type="radio" name="cuando" value="prog">🕒 Programar<small>Elige la hora</small></label></div>
          <select name="hora" id="hora" hidden>${slots().map(h => `<option>${h}</option>`).join("")}</select>
        </div></div>
        <div class="box"><h2><i>2</i>Pago</h2><div class="f">
          <p class="muted" style="margin:-4px 0 2px">Pagas al recibir el pedido.</p>
          <div class="seg">${PAGOS.map((p, i) => `<label><input type="radio" name="pago" value="${esc(p.id)}" ${i ? "" : "checked"}>${(PAY_I[p.id] || ["💶"])[0]} ${esc(p.n.replace(" (datáfono)", ""))}<small>${p.id === "tarjeta" ? "Datáfono en la puerta" : (PAY_I[p.id] || ["", ""])[1]}</small></label>`).join("")}</div>
          <div id="payCash" ${PAGOS[0].id === "efectivo" ? "" : "hidden"}><input name="cambio" placeholder="¿Con cuánto pagas? (para llevar el cambio)" inputmode="decimal"></div>
        </div></div>
        <div class="box"><h2><i>3</i>Propina para tu repartidor</h2><p class="muted" style="margin:-4px 0 10px">El 100 % es para quien te lo lleva.</p>
          <div class="seg"><label><input type="radio" name="tip" value="0" checked>Ahora no</label><label><input type="radio" name="tip" value="1">1 €</label><label><input type="radio" name="tip" value="2">2 €</label><label><input type="radio" name="tip" value="3">3 €</label></div></div>
        <div class="box"><h2><i>4</i>Cupón</h2><div class="coupon"><input id="cupon" placeholder="${LIVE ? "Código de descuento" : "Prueba BIENVENIDA o CERCA10"}" value="${esc(S.coupon || "")}" autocomplete="off"><button type="button" class="ghost" data-act="coupon">${S.coupon ? "Quitar" : "Aplicar"}</button></div><div class="my-cups" id="myCups"></div><div class="addr-msg" id="cupMsg">${S.coupon && CUPONES[S.coupon] ? `✅ ${esc(CUPONES[S.coupon].t)}` : ""}</div></div>
      </form></div>
      <aside class="side" style="display:block" id="coSum">${summaryHTML()}</aside></div>`;
  }
  // ---------- Cuenta del cliente (código por correo o SMS)
  const CUENTA = LIVE && SET.cuenta && (SET.cuenta.email || SET.cuenta.sms) ? SET.cuenta : null;
  const mustLogin = () => !!(CUENTA && CUENTA.obligatoria && !S.cli);
  function paintAcct() { const t = $("#acctTxt"); if (t) t.textContent = S.cli ? S.cli.nombre.split(" ")[0] : "Entrar"; }
  function setCli(c) {
    S.cli = c; save("cc_cli", c); paintAcct();
    if (c) { const me = load("cc_me", {}); save("cc_me", { ...me, nombre: me.nombre || c.nombre, tel: me.tel || c.tel }); }
  }
  const LG = { via: "email", dest: "", shown: 0, nuevo: false, after: null, timer: null, mode: "entrar", forgot: false, pending: null };
  // Acceso con contraseña: «Entrar» (correo + contraseña; el móvil aún no se usa para entrar) o «Crear cuenta». El código por correo queda para recuperar la contraseña.
  function openLogin(why, after, mode) {
    if (!CUENTA) return toast("👤 Pronto podrás crear tu cuenta");
    LG.after = after || null; LG.shown = Date.now(); LG.forgot = false; LG.pending = null; LG.reg = null; LG.why = why || "";
    const f = $("#coForm"), me = load("cc_me", {});
    if (!$("#lgRName").value) $("#lgRName").value = (f && f.nombre.value.trim()) || me.nombre || "";
    const em = (S.cli && S.cli.email) || me.email || "";
    if (!$("#lgUser").value) $("#lgUser").value = em;
    if (!$("#lgREmail").value) $("#lgREmail").value = em;
    $("#lgPwWeb").value = ""; $("#lgPass").value = "";
    $("#lgPw").hidden = false; $("#lgStep1").hidden = true; $("#lgStep2").hidden = true; $("#lgStep3").hidden = true;
    setMode(mode || (after && !load("cc_known", 0) ? "crear" : "entrar"));
    $("#loginSheet").hidden = false; lock(true);
    setTimeout(() => { const first = LG.mode === "crear" ? ["#lgRName", "#lgREmail", "#lgPass"].map(s => $(s)).find(i => !i.value) : (!$("#lgUser").value ? $("#lgUser") : $("#lgPass")); (first || $("#lgPass")).focus(); }, 250);
  }
  function setMode(m) {
    LG.mode = m; const c = m === "crear";
    $$("#lgMode input").forEach(i => (i.checked = i.value === m));
    ["#lgRName", "#lgREmail"].forEach(s => ($(s).hidden = !c)); $("#lgUser").hidden = c;
    const p = $("#lgPass"); p.autocomplete = c ? "new-password" : "current-password"; p.placeholder = c ? "Crea una contraseña (mínimo 8)" : "Contraseña";
    $("#lgPwTitle").textContent = c ? "Crea tu cuenta" : "Entra en tu cuenta";
    $("#lgPwWhy").textContent = LG.why || (c ? "Con tu correo y una contraseña. Guardamos tus datos y tu dirección para que tus próximos pedidos sean más rápidos." : "Con tu correo y tu contraseña.");
    $("#lgPwBtn").textContent = c ? (LG.after ? "Crear cuenta y pedir" : "Crear cuenta") : (LG.after ? "Entrar y pedir" : "Entrar");
    $("#lgForgot").hidden = c || !CUENTA.email; $("#lgPwMsg").className = "addr-msg"; $("#lgPwMsg").textContent = "";
  }
  async function pwSubmit() {
    const m = $("#lgPwMsg"), b = $("#lgPwBtn"), c = LG.mode === "crear", pass = $("#lgPass").value;
    const no = (t, el) => { m.className = "addr-msg no"; m.textContent = t; if (el) el.focus(); };
    if (c) {
      if ($("#lgRName").value.trim().length < 2) return no("Escribe tu nombre.", $("#lgRName"));
      const em = $("#lgREmail").value.trim(); if (!/^\S+@\S+\.\S+$/.test(em)) return no("Escribe tu correo (ej. ana@gmail.com).", $("#lgREmail"));
      if (pass.length < 8) return no("La contraseña necesita al menos 8 caracteres.", $("#lgPass"));
    } else {
      if (!/^\S+@\S+\.\S+$/.test($("#lgUser").value.trim())) return no("Escribe tu correo.", $("#lgUser"));
      if (!pass) return no("Escribe tu contraseña.", $("#lgPass"));
    }
    const txt = b.textContent; b.disabled = true; b.textContent = c ? "Creando tu cuenta…" : "Entrando…";
    try {
      if (c) { const wt = 2100 - (Date.now() - LG.shown); if (wt > 0) await new Promise(r => setTimeout(r, wt)); } // freno anti-bots del servidor
      if (c) {
        // Paso 1 de crear cuenta: mandamos el código al correo; la cuenta se crea al escribirlo
        const reg = { name: $("#lgRName").value.trim(), email: $("#lgREmail").value.trim(), pass };
        const r = await api("POST", "/public/account/register", { ...reg, web: $("#lgPwWeb").value, ms: Date.now() - LG.shown });
        LG.reg = reg; LG.nuevo = false; showRegCode(r);
      } else {
        const r = await api("POST", "/public/account/login", { user: $("#lgUser").value.trim(), pass });
        LG.nuevo = false; $("#lgPass").value = ""; loggedIn(r);
      }
    } catch (e) {
      if (e.status === 409 && c) { $("#lgUser").value = $("#lgREmail").value.trim(); setMode("entrar"); no(e.message, $("#lgPass")); }
      else if (e.status === 409) { $("#lgREmail").value = $("#lgUser").value.trim(); setMode("crear"); no(e.message); }
      else no(e.message);
    }
    b.disabled = false; if (b.textContent.endsWith("…")) b.textContent = txt;
  }
  function showRegCode(r) {
    $("#lgPw").hidden = true; $("#lgStep1").hidden = true; $("#lgStep2").hidden = false; $("#lgName").hidden = true;
    $("#lgTo").textContent = r.masked; $("#lgMsg2").className = "addr-msg"; $("#lgMsg2").textContent = "Revisa también la carpeta de spam.";
    $("#lgCode").value = ""; setTimeout(() => $("#lgCode").focus(), 100); againTimer(r.wait || 60);
  }
  // ¿Olvidaste tu contraseña? → código al correo → nueva contraseña
  function openForgot() {
    LG.forgot = true; LG.via = "email"; LG.shown = Date.now();
    $("#lgPw").hidden = true; $("#lgStep1").hidden = false; $("#lgVia").hidden = true; $("#lgQName").hidden = true;
    $("#lgTitle").textContent = "Recupera tu contraseña"; $("#lgWhy").textContent = "Te mandamos un código a tu correo y creas una contraseña nueva.";
    $("#lgSend").textContent = "Enviarme el código"; $("#lgMsg1").textContent = ""; $("#lgWeb").value = "";
    viaInput(); const u = $("#lgUser").value.trim(); if (/@/.test(u)) $("#lgDest").value = u;
    setTimeout(() => $("#lgDest").focus(), 100);
  }
  function viaInput() {
    const i = $("#lgDest"), me = load("cc_me", {}), sms = LG.via === "sms";
    i.type = sms ? "tel" : "email"; i.inputMode = sms ? "tel" : "email"; i.autocomplete = sms ? "tel" : "email";
    i.placeholder = sms ? "Tu móvil (ej. 612 345 678)" : "Tu correo (ej. ana@gmail.com)";
    i.value = sms ? (me.tel || "") : "";
  }
  function againTimer(sec) {
    const b = $("#lgAgain"); clearInterval(LG.timer); b.disabled = true;
    const t0 = Date.now(); const f = () => { const l = sec - Math.floor((Date.now() - t0) / 1000); if (l <= 0) { clearInterval(LG.timer); b.disabled = false; b.textContent = "Reenviar código"; } else b.textContent = `Reenviar en ${l} s`; };
    f(); LG.timer = setInterval(f, 1000);
  }
  async function sendCode(again) {
    const msg = again ? $("#lgMsg2") : $("#lgMsg1"), btn = again ? $("#lgAgain") : $("#lgSend");
    msg.className = "addr-msg"; msg.textContent = "";
    if (!again) {
      LG.dest = $("#lgDest").value.trim();
      if (LG.via === "sms" ? LG.dest.replace(/\D/g, "").length < 9 : !/^\S+@\S+\.\S+$/.test(LG.dest)) { msg.className = "addr-msg no"; msg.textContent = LG.via === "sms" ? "Escribe tu móvil (9 números)." : "Escribe un correo válido."; return; }
    }
    if (CUENTA.rapido && !again && !LG.forgot) return quickLogin(msg, btn);
    if (again && LG.reg) {
      btn.disabled = true;
      try { const r = await api("POST", "/public/account/register", { ...LG.reg, web: "", ms: 99999 }); againTimer(r.wait || 60); msg.className = "addr-msg ok"; msg.textContent = "✅ Código reenviado"; }
      catch (e) { msg.className = "addr-msg no"; msg.textContent = e.message; btn.disabled = false; }
      return;
    }
    btn.disabled = true; const txt = btn.textContent; btn.textContent = "Enviando…";
    try {
      const r = await api("POST", "/public/account/code", { via: LG.via, dest: LG.dest, web: $("#lgWeb").value, ms: Date.now() - LG.shown });
      LG.nuevo = r.nuevo; $("#lgTo").textContent = r.masked;
      $("#lgName").hidden = !r.nuevo; if (r.nuevo && !$("#lgName").value) $("#lgName").value = load("cc_me", {}).nombre || "";
      $("#lgStep1").hidden = true; $("#lgStep2").hidden = false; $("#lgMsg2").className = "addr-msg" + (again ? " ok" : ""); $("#lgMsg2").textContent = again ? "✅ Código reenviado" : "";
      $("#lgCode").value = ""; setTimeout(() => $("#lgCode").focus(), 100); againTimer(r.wait || 60);
    } catch (e) { msg.className = "addr-msg no"; msg.textContent = e.message; btn.disabled = false; }
    if (!again) btn.textContent = txt;
  }
  async function checkCode() {
    const m = $("#lgMsg2"), code = $("#lgCode").value.replace(/\D/g, ""), name = $("#lgName").value.trim();
    m.className = "addr-msg no";
    if (code.length !== 6) { m.textContent = "El código tiene 6 números."; return; }
    if (LG.nuevo && name.length < 2) { m.textContent = "Escribe tu nombre."; $("#lgName").focus(); return; }
    const b = $("#lgOk"); b.disabled = true; b.textContent = "Comprobando…";
    try {
      if (LG.reg) {
        const r = await api("POST", "/public/account/register/verify", { email: LG.reg.email, code, ref: REF_IN ? REF_IN.code : "" });
        LG.reg = null; LG.nuevo = !!r.nuevo; $("#lgPass").value = ""; loggedIn(r);
      } else {
        const r = await api("POST", "/public/account/verify", { via: LG.via, dest: LG.dest, code, name, ref: REF_IN ? REF_IN.code : "" });
        loggedIn(r);
      }
    } catch (e) { m.textContent = e.message; }
    b.disabled = false; b.textContent = "Entrar";
  }
  function loggedIn(r) {
    setCli({ token: r.token, ...r.cliente }); clearInterval(LG.timer); save("cc_known", 1);
    if (LG.forgot) { LG.pending = r; $("#lgStep1").hidden = true; $("#lgStep2").hidden = true; $("#lgStep3").hidden = false; $("#lgMsg3").textContent = ""; setTimeout(() => $("#lgNewPass").focus(), 100); return; }
    finishLogin(r);
  }
  async function saveNewPass() {
    const m = $("#lgMsg3"), p = $("#lgNewPass").value, b = $("#lgNewOk");
    if (p.length < 8) { m.className = "addr-msg no"; m.textContent = "La contraseña necesita al menos 8 caracteres."; return; }
    b.disabled = true;
    try { const r = await api("POST", "/public/account/password", { nueva: p }); setCli({ ...S.cli, ...r.cliente }); $("#lgNewPass").value = ""; LG.forgot = false; toast("🔑 Contraseña guardada"); finishLogin(LG.pending); }
    catch (e) { m.className = "addr-msg no"; m.textContent = e.message; }
    b.disabled = false;
  }
  function finishLogin(r) {
    closeSheets(); save("cc_ref", null);
    toast(r.regalo && refInfo ? `🎁 ¡Cuenta creada! Tienes ${eur0(refInfo.regalo)} de regalo de ${refInfo.nombre}` : LG.nuevo ? `🎉 Cuenta creada. ¡Hola, ${r.cliente.nombre.split(" ")[0]}!` : `👋 Hola de nuevo, ${r.cliente.nombre.split(" ")[0]}`);
    const rb = $("#refBand"); if (rb) rb.outerHTML = `<div id="refBand"></div>`;
    if (!location.hash || location.hash === "#/") { const pm = $("#premios"); if (pm) pm.outerHTML = premiosHTML(); }
    setTimeout(myCupsInCheckout, 50);
    const after = LG.after; LG.after = null;
    // En el pedido no se vuelve a pintar el formulario (se perdería lo escrito): se quita el aviso y se rellenan nombre y teléfono si están vacíos
    const f = $("#coForm");
    if (f) { const bx = $(".co-login"); if (bx) bx.remove(); if (!f.nombre.value.trim()) f.nombre.value = S.cli.nombre; if (!f.tel.value.trim() && S.cli.tel) f.tel.value = S.cli.tel; }
    if (after) after(); else if (location.hash.startsWith("#/cuenta")) route_();
  }
  // Registro rápido (temporal, sin código): nombre + móvil o correo
  async function quickLogin(msg, btn) {
    const name = $("#lgQName").value.trim();
    if (name.length < 2) { msg.className = "addr-msg no"; msg.textContent = "Escribe tu nombre."; $("#lgQName").focus(); return; }
    btn.disabled = true; btn.textContent = "Entrando…";
    try {
      const r = await api("POST", "/public/account/quick", { via: LG.via, dest: LG.dest, name, web: $("#lgWeb").value, ms: Date.now() - LG.shown, ref: REF_IN ? REF_IN.code : "" });
      LG.nuevo = r.nuevo; loggedIn(r);
    } catch (e) { msg.className = "addr-msg no"; msg.textContent = e.message; }
    btn.disabled = false; btn.textContent = "Entrar";
  }
  // ---------- Panel del cliente: inicio, pedidos, direcciones, premios y datos
  const ACC_TABS = [["", "🏠", "Inicio"], ["pedidos", "🧾", "Pedidos"], ["direcciones", "📍", "Direcciones"], ["premios", "🎁", "Premios"], ["datos", "👤", "Mis datos"]];
  const accTab = () => { const t = (location.hash.split("/")[2] || ""); return ACC_TABS.some(x => x[0] === t) ? t : ""; };
  let ACC = null, ACC_ORD = { list: [], mas: false };
  const fdate = (s, o = { dateStyle: "medium", timeStyle: "short" }) => s ? new Date(String(s).replace(" ", "T") + "Z").toLocaleString("es-ES", o) : "";
  function viewAccount() {
    if (!S.cli) return `<div class="wrap empty-state"><div class="e">👤</div><h2>Tu cuenta</h2><p>Entra con tu correo y tu contraseña, o crea tu cuenta en un momento: guardamos tus datos para que pedir sea más rápido.</p><button class="btn" data-act="login">Entrar o crear cuenta</button></div>`;
    const t = accTab();
    return `<div class="wrap acc-box"><h1>Hola, ${esc(S.cli.nombre.split(" ")[0])} 👋</h1>
      <nav class="acc-tabs" aria-label="Tu cuenta">${ACC_TABS.map(([k, i, n]) => `<a href="#/cuenta${k ? "/" + k : ""}" class="${t === k ? "on" : ""}">${i} ${n}</a>`).join("")}</nav>
      <div id="accBody"><p class="muted">Cargando…</p></div></div>`;
  }
  const ST_TXT = { nuevo: "Recibido", en_cocina: "En cocina", preparando: "Preparando", listo: "Listo", en_camino: "En camino", entregado: "Entregado", cancelado: "Cancelado" };
  const accFail = ex => { if (ex.status === 401) { setCli(null); route_(); toast("Tu sesión ha caducado. Entra de nuevo."); } else toast(ex.message); };
  async function accLoad() {
    const r = await api("GET", "/public/account/me");
    setCli({ ...S.cli, ...r.cliente, ...(r.premios && r.premios.ref ? { ref: r.premios.ref.code } : {}) });
    ACC = r; return r;
  }
  async function accOrders(more) {
    const r = await api("GET", "/public/account/orders?offset=" + (more ? ACC_ORD.list.length : 0));
    ACC_ORD = { list: more ? ACC_ORD.list.concat(r.pedidos) : r.pedidos, mas: r.mas };
  }
  async function bindAccount() {
    const el = $("#accBody"); if (!el) return;
    const t = accTab();
    try {
      await accLoad();
      if (t === "" || t === "pedidos") await accOrders();
      if ($("#accBody") !== el || accTab() !== t) return; // cambió de pestaña mientras cargaba
      el.innerHTML = t === "pedidos" ? accPedidosHTML() : t === "direcciones" ? accDirHTML() : t === "premios" ? accPremHTML() : t === "datos" ? accDatosHTML() : accInicioHTML();
      if (t === "datos") bindDatos();
      if (t === "direcciones") bindDir();
    } catch (ex) { accFail(ex); }
  }
  const unverNote = () => ACC && ACC.perfil && !ACC.perfil.verificado ? `<p class="acc-note">ℹ️ Has entrado sin código, así que aquí solo ves lo que has hecho desde que entraste.</p>` : "";
  function accInicioHTML() {
    const r = ACC, s = r.resumen, f = r.premios && r.premios.fid, last = ACC_ORD.list.find(o => o.status === "entregado");
    return `${unverNote()}<div class="acc-kpis"><div><small>Pedidos</small><b>${s.pedidos}</b></div><div><small>Gastado</small><b>${eur(s.gastado)}</b></div>${f ? `<div><small>Sellos ⭐</small><b>${f.llevas}/${f.n}</b></div>` : `<div><small>Regalos</small><b>${r.premios ? r.premios.cupones.length : 0}</b></div>`}</div>
      ${r.activos.length ? `<div class="box acc-live"><h2>🛵 Pedido en curso</h2>${r.activos.map(o => `<div class="acc-o"><div><b>Pedido ${esc(o.code)}</b><small>${esc(ST_TXT[o.status] || o.status)} · ${esc(fdate(o.created_at, { timeStyle: "short" }))}</small></div><button class="btn" data-act="seeorder" data-t="${esc(o.token)}">Seguir</button></div>`).join("")}</div>` : ""}
      ${r.premios && r.premios.cupones.length ? `<div class="box prem-box"><h2>🎁 Tienes ${r.premios.cupones.length} regalo${r.premios.cupones.length > 1 ? "s" : ""}</h2><p class="muted" style="margin:0 0 8px">${r.premios.cupones.map(c => `${esc(c.txt)} (−${eur(c.value)})`).join(" · ")}</p><a class="btn" href="#/cuenta/premios">Ver mis regalos</a></div>` : ""}
      ${last ? `<div class="box"><h2>🔁 ¿Lo de siempre?</h2><p class="muted" style="margin:0 0 10px">${last.lines.map(l => `${l.q}× ${esc(l.n)}`).join(", ")} · ${eur(last.total)}</p><button class="btn" data-act="accrep" data-c="${esc(last.code)}">Repetir pedido</button></div>` : ""}
      ${s.favoritos.length ? `<div class="box"><h2>❤️ Lo que más pides</h2>${s.favoritos.map(x => `<div class="acc-o"><div><b>${esc(x.n)}</b></div><small class="muted">${x.v} ${x.v === 1 ? "vez" : "veces"}</small></div>`).join("")}</div>` : ""}
      ${!s.pedidos ? `<div class="box"><h2>Tu primer pedido</h2><p class="muted">Cuando pidas, aquí verás tus pedidos, tus direcciones y tus premios.</p><a class="btn" href="#/">Pedir ahora</a></div>` : ""}
      <div class="acc-links"><a href="#/cuenta/pedidos">🧾 Mis pedidos</a><a href="#/cuenta/direcciones">📍 Mis direcciones${r.direcciones.length ? ` (${r.direcciones.length})` : ""}</a><a href="#/cuenta/datos">👤 Mis datos</a></div>`;
  }
  function accOrderHTML(o) {
    const canRate = o.status === "entregado" && !o.rating;
    return `<details class="acc-ord"><summary><div><b>Pedido ${esc(o.code)}</b><small>${esc(fdate(o.created_at))}${o.cocina ? " · " + esc(o.cocina) : ""}</small></div><div class="r"><b>${eur(o.total)}</b><span class="st st-${o.status}">${esc(ST_TXT[o.status] || o.status)}</span></div></summary>
      <div class="acc-ord-b">
        ${o.lines.map(l => `<div class="ln"><span>${l.q}× ${esc(l.n)}${l.opts.length ? `<small>${l.opts.map(x => esc(x.n)).join(" · ")}</small>` : ""}${l.note ? `<small>📝 ${esc(l.note)}</small>` : ""}</span><span>${eur(l.t)}</span></div>`).join("")}
        <div class="ln mut"><span>Productos</span><span>${eur(o.subtotal)}</span></div>
        <div class="ln mut"><span>Envío</span><span>${o.delivery ? eur(o.delivery) : "Gratis"}</span></div>
        ${o.service ? `<div class="ln mut"><span>Gastos de gestión</span><span>${eur(o.service)}</span></div>` : ""}
        ${o.discount ? `<div class="ln mut"><span>Descuento${o.coupon ? " · " + esc(o.coupon) : ""}</span><span>−${eur(o.discount)}</span></div>` : ""}
        ${o.tip ? `<div class="ln mut"><span>Propina</span><span>${eur(o.tip)}</span></div>` : ""}
        <div class="ln tot"><span>Total · ${esc(o.pago)}</span><span>${eur(o.total)}</span></div>
        <p class="muted" style="margin:8px 0 0">📍 ${esc(o.dir)}, ${esc(o.cp)} ${esc(o.muni || "")}</p>
        ${o.cancel_reason ? `<p class="acc-note">Cancelado: ${esc(o.cancel_reason)}</p>` : ""}
        ${o.rating ? `<p class="muted" style="margin:6px 0 0">Tu valoración: <span class="gold">${"★".repeat(o.rating)}${"☆".repeat(5 - o.rating)}</span></p>` : ""}
        ${canRate ? `<div class="acc-rate"><span>¿Qué tal estuvo?</span>${[1, 2, 3, 4, 5].map(n => `<button data-act="accrate" data-t="${esc(o.token)}" data-v="${n}" aria-label="${n} estrellas">★</button>`).join("")}</div>` : ""}
        <div class="acc-acts">${o.status !== "cancelado" ? `<button class="ghost" data-act="seeorder" data-t="${esc(o.token)}">${["entregado"].includes(o.status) ? "Ver detalle" : "🛵 Seguir"}</button>` : ""}<button class="btn" data-act="accrep" data-c="${esc(o.code)}">🔁 Repetir</button></div>
      </div></details>`;
  }
  function accPedidosHTML() {
    const L = ACC_ORD.list;
    return `${unverNote()}<div class="box"><h2>Tus pedidos</h2>${L.length ? L.map(accOrderHTML).join("") + (ACC_ORD.mas ? `<div style="text-align:center;margin-top:12px"><button class="ghost" data-act="accmore">Ver más pedidos</button></div>` : "")
      : `<p class="muted">Aún no has hecho pedidos con tu cuenta.</p><a class="btn" href="#/">Pedir ahora</a>`}</div>`;
  }
  // Repetir: vuelve a meter los platos que siguen en la carta, con el precio de hoy
  function accRepeat(code) {
    const o = ACC_ORD.list.find(x => x.code === code); if (!o) return;
    let n = 0, miss = 0;
    o.lines.forEach(l => {
      const D = DISH[l.did]; if (!D) { miss++; return; }
      const groups = D.d.op || [];
      const opts = (l.opts || []).map(x => { for (const g of groups) { const it = (g.items || []).find(i => i.n === x.n); if (it) return { n: it.n, p: +it.p || 0 }; } return null; }).filter(Boolean);
      addLine(l.did, opts, l.note || "", l.q, true); n++;
    });
    if (!n) return toast("Esos platos ya no están en la carta");
    toast(miss ? `✅ Añadido. ${miss} plato${miss > 1 ? "s ya no están" : " ya no está"} en la carta.` : "✅ Pedido añadido a tu cesta");
    location.hash = "#/pedido";
  }
  function accDirHTML() {
    const A = ACC.direcciones;
    return `${unverNote()}<div class="box"><h2>Tus direcciones</h2>
      ${A.length ? A.map(a => `<div class="acc-o"><div><b>${a.def ? "⭐ " : ""}${esc(a.label || (a.def ? "Principal" : "Dirección"))}</b><small>${esc(a.dir)}${a.piso ? ", " + esc(a.piso) : ""} · ${esc(a.cp)}${zonaDe(a.cp) ? " " + esc(zonaDe(a.cp).muni || "") : ""}</small>${a.notas ? `<small>📝 ${esc(a.notas)}</small>` : ""}</div>
        <div class="acc-acts"><button class="btn" data-act="addruse" data-id="${a.id}">Usar</button><button class="ghost" data-act="addredit" data-id="${a.id}" aria-label="Editar">✏️</button></div></div>`).join("")
        : `<p class="muted">Las direcciones de tus pedidos se guardan solas. También puedes añadir una.</p>`}
      <div style="margin-top:12px"><button class="ghost" data-act="addredit" data-id="">➕ Añadir dirección</button></div></div>
      <div class="box" id="addrEd" hidden></div>`;
  }
  function addrEditor(a) {
    const e = $("#addrEd"); if (!e) return;
    a = a || { label: "", dir: "", piso: "", cp: S.addr ? S.addr.cp : "", notas: "", def: !ACC.direcciones.length };
    e.hidden = false;
    e.innerHTML = `<h2>${a.id ? "Editar dirección" : "Nueva dirección"}</h2><form class="f" id="addrF">
      <input name="label" placeholder="Nombre (Casa, Trabajo…)" maxlength="30" value="${esc(a.label)}">
      <input name="dir" placeholder="Calle y número" maxlength="200" value="${esc(a.dir)}" required autocomplete="street-address">
      <div class="row"><input name="piso" placeholder="Piso, puerta" maxlength="80" value="${esc(a.piso)}"><input name="cp" placeholder="Código postal" inputmode="numeric" maxlength="5" value="${esc(a.cp)}" required></div>
      <input name="notas" placeholder="Indicaciones (timbre, portal…)" maxlength="200" value="${esc(a.notas)}">
      <label class="acc-chk"><input type="checkbox" name="def" ${a.def ? "checked" : ""}> Usar como principal</label>
      <div class="addr-msg" id="addrMsg"></div>
      <div class="acc-acts">${a.id ? `<button type="button" class="ghost danger" data-act="addrdel" data-id="${a.id}">Borrar</button>` : ""}<button type="button" class="ghost" data-act="addrclose">Cancelar</button><button class="btn dark">Guardar</button></div></form>`;
    e.scrollIntoView({ behavior: "smooth", block: "center" });
    $("#addrF").onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target, m = $("#addrMsg");
      const cp = f.cp.value.trim();
      if (!/^\d{5}$/.test(cp)) { m.className = "addr-msg no"; m.textContent = "El código postal tiene 5 números"; return; }
      const b = { label: f.label.value.trim(), dir: f.dir.value.trim(), piso: f.piso.value.trim(), cp, notas: f.notas.value.trim(), def: f.def.checked };
      try { await api(a.id ? "PUT" : "POST", "/public/account/addresses" + (a.id ? "/" + a.id : ""), b); toast(zonaDe(cp) ? "✅ Dirección guardada" : `✅ Guardada. Ojo: aún no repartimos en el ${cp}.`); bindAccount(); }
      catch (ex) { m.className = "addr-msg no"; m.textContent = ex.message; if (ex.status === 401) accFail(ex); }
    };
  }
  function bindDir() {}
  function useAddress(a) {
    const me = load("cc_me", {}); save("cc_me", { ...me, dir: a.dir, piso: a.piso, notas: a.notas });
    setAddr(a.cp, a.dir);
    if (!zonaDe(a.cp)) return toast(`Aún no repartimos en el ${a.cp}`);
    toast("📍 Entregaremos en " + a.dir);
    location.hash = S.cart.length ? "#/pedido" : "#/";
  }
  function accPremHTML() {
    const P = ACC.premios;
    const h = premiosAccHTML(P);
    return h.trim() ? h : `<div class="box"><h2>Premios</h2><p class="muted">Ahora mismo no hay premios activos. ¡Vuelve pronto!</p></div>`;
  }
  function accDatosHTML() {
    const c = S.cli, v = ACC.perfil.verificado;
    return `<div class="box"><h2>Tus datos</h2><form id="accF" class="f">
        <label class="l">Nombre</label><input name="nombre" value="${esc(c.nombre)}" maxlength="80" placeholder="Nombre" aria-label="Nombre">
        <p class="muted" style="margin:0">${c.tel ? `📱 ${esc(c.tel)}` : ""}${c.tel && c.email ? " · " : ""}${c.email ? `✉️ ${esc(c.email)}` : ""} ${v ? "<small>(verificado)</small>" : ""}</p>
        <label class="acc-chk"><input type="checkbox" name="promo_ok" ${ACC.perfil.promo_ok ? "checked" : ""}> Quiero recibir ofertas y novedades</label>
        <div><button class="btn dark">Guardar</button></div></form>
        <p class="muted" style="margin:10px 0 0;font-size:.85rem">Cliente desde ${esc(fdate(ACC.perfil.desde, { dateStyle: "long" }))}. ¿Quieres cambiar tu móvil o correo? Escríbenos y lo cambiamos.</p></div>
      <div class="box"><h2>🔑 Contraseña</h2><form id="pwF" class="f">
        <p class="muted" style="margin:0">${ACC.perfil.clave ? "Cámbiala cuando quieras. Se cerrará la sesión en tus otros dispositivos." : "Ponle una contraseña a tu cuenta para entrar con tu correo cuando quieras."}</p>
        ${ACC.perfil.clave && ACC.perfil.sesion !== 1 ? `<input name="actual" type="password" placeholder="Contraseña actual" autocomplete="current-password" maxlength="100">` : ""}
        <input name="nueva" type="password" placeholder="Nueva contraseña (mínimo 8)" autocomplete="new-password" maxlength="100">
        <div><button class="btn dark">${ACC.perfil.clave ? "Cambiar contraseña" : "Guardar contraseña"}</button></div></form></div>
      <div class="box"><h2>Privacidad y seguridad</h2>
        ${v ? `<div class="acc-o"><div><b>Descargar mis datos</b><small>Tu cuenta, direcciones y pedidos en un archivo.</small></div><button class="ghost" data-act="accexport">Descargar</button></div>
        <div class="acc-o"><div><b>Cerrar sesión en todos los dispositivos</b><small>Por si entraste en un móvil que no es tuyo.</small></div><button class="ghost" data-act="acclogoutall">Cerrar todas</button></div>
        <div class="acc-o"><div><b>Borrar mi cuenta</b><small>Se borran tus datos, direcciones y regalos. No se puede deshacer.</small></div><button class="ghost danger" data-act="accdelete">Borrar</button></div>`
        : `<p class="muted" style="margin:0">Para descargar tus datos o borrar tu cuenta, entra con el código que te mandamos.</p>`}
        <p class="muted" style="margin:10px 0 0;font-size:.85rem"><a href="#/privacidad">Política de privacidad</a></p></div>
      <button class="ghost" data-act="logout">Cerrar sesión</button>`;
  }
  function bindDatos() {
    const pf = $("#pwF");
    if (pf) pf.onsubmit = async e => {
      e.preventDefault(); const n = pf.nueva.value;
      if (n.length < 8) return toast("La contraseña necesita al menos 8 caracteres");
      try { const r = await api("POST", "/public/account/password", { nueva: n, actual: pf.actual ? pf.actual.value : "" }); setCli({ ...S.cli, ...r.cliente }); toast("🔑 Contraseña guardada"); save("cc_known", 1); bindAccount(); }
      catch (ex) { accFail(ex); }
    };
    const f = $("#accF"); if (!f) return;
    f.onsubmit = async e => {
      e.preventDefault();
      try { const r = await api("PUT", "/public/account/prefs", { nombre: f.nombre.value.trim(), promo_ok: f.promo_ok.checked }); setCli({ ...S.cli, ...r.cliente }); ACC.perfil.promo_ok = r.promo_ok; toast("✅ Guardado"); $(".acc-box h1").textContent = `Hola, ${S.cli.nombre.split(" ")[0]} 👋`; }
      catch (ex) { accFail(ex); }
    };
  }
  async function accAction(a, t) {
    try {
      if (a === "accrep") accRepeat(t.dataset.c);
      else if (a === "accmore") { t.disabled = true; await accOrders(true); $("#accBody").innerHTML = accPedidosHTML(); }
      else if (a === "accrate") {
        const v = +t.dataset.v; const r = await api("POST", `/public/orders/${t.dataset.t}/rate`, { stars: v });
        const o = ACC_ORD.list.find(x => x.token === t.dataset.t); if (o) o.rating = v;
        toast(r.premio && r.premio.nuevo ? `🎉 ¡Premio conseguido: ${r.premio.txt}!` : "⭐ ¡Gracias por tu valoración!");
        const d = t.closest("details"); if (d && o) { d.outerHTML = accOrderHTML(o); }
      }
      else if (a === "addredit") addrEditor(t.dataset.id ? ACC.direcciones.find(x => String(x.id) === t.dataset.id) : null);
      else if (a === "addrclose") { const e = $("#addrEd"); if (e) { e.hidden = true; e.innerHTML = ""; } }
      else if (a === "addrdel") { if (!confirm("¿Borrar esta dirección?")) return; await api("DELETE", "/public/account/addresses/" + t.dataset.id); toast("Dirección borrada"); bindAccount(); }
      else if (a === "addrpick") {
        const x = ACC && ACC.direcciones.find(d => String(d.id) === t.dataset.id), f = $("#coForm"); if (!x || !f) return;
        f.dir.value = x.dir; f.piso.value = x.piso; f.cp.value = x.cp; if (x.notas && !f.notas.value) f.notas.value = x.notas;
        setAddr(x.cp, x.dir); const sm = $("#coSum"); if (sm) sm.innerHTML = summaryHTML();
        $$("#myAddrs .chip").forEach(c => c.classList.toggle("on", c === t)); if (!zonaDe(x.cp)) toast(`Aún no repartimos en el ${x.cp}`);
      }
      else if (a === "addruse") { const x = ACC.direcciones.find(d => String(d.id) === t.dataset.id); if (x) useAddress(x); }
      else if (a === "accexport") {
        const r = await api("GET", "/public/account/export");
        const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }));
        const l = document.createElement("a"); l.href = url; l.download = "mis-datos-comidacerca.json"; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
      else if (a === "acclogoutall") { if (!confirm("Se cerrará tu sesión en todos los dispositivos, también en este. ¿Seguimos?")) return; await api("POST", "/public/account/logout-all"); setCli(null); toast("Sesiones cerradas"); location.hash = "#/"; }
      else if (a === "accdelete") {
        if (!confirm("¿Seguro que quieres borrar tu cuenta? Perderás tus sellos, regalos y direcciones. No se puede deshacer.")) return;
        await api("POST", "/public/account/delete"); setCli(null); save("cc_me", {}); toast("Tu cuenta se ha borrado"); location.hash = "#/";
      }
    } catch (ex) { accFail(ex); }
  }
  async function seeOrder(token) {
    try {
      const D = await api("GET", "/public/orders/" + token);
      S.order = { live: true, token, n: D.code.replace("#", ""), created: Date.parse(String(D.created_at).replace(" ", "T") + "Z"), lines: D.lines, total: D.total, pago: D.pago };
      save("cc_order", S.order); location.hash = "#/seguimiento";
    } catch (e) { toast(e.message); }
  }

  // ---------- Premios: tarjeta de fidelidad e «invita a un amigo»
  const PREM = LIVE && CUENTA && SET.premios ? SET.premios : { fid: null, ref: null };
  const eur0 = n => (Math.round(n * 100) % 100 ? eur(n) : Math.round(n) + " €");
  const REF_IN = (() => { // llega con ?ref=CODIGO: se guarda y se limpia la dirección
    const c = new URLSearchParams(location.search).get("ref");
    if (c && /^[A-Za-z0-9]{4,12}$/.test(c)) { save("cc_ref", { code: c.toUpperCase(), t: Date.now() }); history.replaceState(null, "", location.pathname + location.hash); }
    const r = load("cc_ref", null); return r && Date.now() - r.t < 30 * 86400000 ? r : null;
  })();
  let refInfo = null;
  // Llega con ?cupon=CODIGO (QR de la tarjeta que va con la factura): se guarda y se aplica solo al pagar
  (() => {
    const c = new URLSearchParams(location.search).get("cupon");
    if (c && /^[A-Za-z0-9]{3,20}$/.test(c)) { save("cc_cuppend", { code: c.toUpperCase(), t: Date.now() }); history.replaceState(null, "", location.pathname + location.hash); setTimeout(() => toast("🏷️ Código " + c.toUpperCase() + " guardado: se aplica al pagar"), 900); }
  })();
  let cupTried = -1;
  function pendingCup() {
    const p = load("cc_cuppend", null);
    if (!p || Date.now() - p.t > 60 * 86400000) return;
    if (S.coupon === p.code) { save("cc_cuppend", null); return; }
    const sub = totals().sub, i = $("#cupon"), b = $("[data-act=coupon]");
    if (S.coupon || !S.cart.length || !i || !b || cupTried === sub) return;
    cupTried = sub; i.value = p.code; b.click();
  }
  if (PREM.ref && REF_IN && !S.cli) api("GET", "/public/ref/" + REF_IN.code).then(r => { refInfo = r; if (!location.hash || location.hash === "#/") { const b = $("#refBand"); if (b) b.outerHTML = refBandHTML(); } if (location.hash.startsWith("#/pedido")) { const t = $(".co-login p"); if (t) t.innerHTML = coLoginTxt(); } }).catch(() => save("cc_ref", null));
  function coLoginTxt() {
    if (refInfo) return `🎁 <b>${esc(refInfo.nombre)} te regala ${eur0(refInfo.regalo)}.</b> Crea tu cuenta para usarlo en este pedido.`;
    if (CUENTA.obligatoria) return "🔒 <b>Para pedir, crea tu cuenta o entra.</b> Guardamos tus datos y tu dirección para que la próxima vez sea más rápido.";
    return PREM.fid ? `⭐ <b>Entra y suma un sello</b> por cada pedido con 5 estrellas: a los ${PREM.fid.n}, ${esc(PREM.fid.txt.toLowerCase())}.` : "👤 Entra y guardamos tus datos para la próxima vez.";
  }
  function refBandHTML() {
    if (!refInfo || S.cli) return `<div id="refBand"></div>`;
    return `<div id="refBand" class="ref-band fade-in"><span class="rb-e">🎁</span><div><b>${esc(refInfo.nombre)} te regala ${eur0(refInfo.regalo)}</b><small>en tu primer pedido${refInfo.min ? ` desde ${eur0(refInfo.min)}` : ""}. Crea tu cuenta en 10 segundos.</small></div><button class="btn" data-act="login">Lo quiero</button></div>`;
  }
  function premiosHTML() {
    if (!PREM.fid && !PREM.ref) return "";
    return `<section class="sec" id="premios"><div class="sec-h"><h2>Premios por pedir</h2></div><div class="prem">
      ${PREM.fid ? `<div class="prem-c fid"><div class="pc-e">🍔</div><h3>${PREM.fid.n} pedidos ⭐⭐⭐⭐⭐ = ${esc(PREM.fid.txt)}</h3><p>Valora tus pedidos con 5 estrellas y al llegar a ${PREM.fid.n} te regalamos ${esc(PREM.fid.txt.toLowerCase())} (hasta ${eur(PREM.fid.valor)}).</p>
        <div class="stamps">${Array.from({ length: Math.min(PREM.fid.n, 10) }, (_, i) => `<i class="${i === Math.min(PREM.fid.n, 10) - 1 ? "last" : ""}">${i === Math.min(PREM.fid.n, 10) - 1 ? "🍔" : "⭐"}</i>`).join("")}</div>
        <button class="btn dark" data-act="${S.cli ? "goacc" : "login"}">${S.cli ? "Ver mis sellos" : "Empezar a sumar"}</button></div>` : ""}
      ${PREM.ref ? `<div class="prem-c ref"><div class="pc-e">🍟</div><h3>Invita a un amigo: ${esc(PREM.ref.txt.toLowerCase())}</h3><p>Tu amigo ahorra ${eur0(PREM.ref.amigo)} en su primer pedido${PREM.ref.min ? ` (desde ${eur0(PREM.ref.min)})` : ""} y tú ganas ${esc(PREM.ref.txt.toLowerCase())} cuando lo recibe.</p>
        <button class="btn" data-act="${S.cli ? "share" : "login"}">${S.cli ? "Invitar ahora" : "Conseguir mi enlace"}</button></div>` : ""}
    </div></section>`;
  }
  const refLink = code => location.origin + location.pathname + "?ref=" + encodeURIComponent(code);
  async function shareRef() {
    if (!S.cli) return openLogin();
    let code = S.cli.ref;
    if (!code) { try { const r = await api("GET", "/public/account/me"); code = r.premios && r.premios.ref && r.premios.ref.code; if (code) setCli({ ...S.cli, ref: code }); } catch (e) { return toast(e.message); } }
    if (!code) return;
    const link = refLink(code), txt = `🍔 Te regalo ${eur0(PREM.ref.amigo)} para tu primer pedido en ComidaCerca. Pide aquí: ${link}`;
    if (navigator.share) { try { await navigator.share({ title: "ComidaCerca", text: txt }); return; } catch (e) { if (e.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(txt); toast("📋 Enlace copiado. ¡Pégalo en WhatsApp!"); } catch (e) { window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank", "noopener"); }
  }
  function premiosAccHTML(P) {
    if (!P) return "";
    const f = P.fid, r = P.ref;
    return `${P.cupones.length ? `<div class="box prem-box"><h2>🎁 Tus regalos</h2>${P.cupones.map(c => `<div class="acc-o"><div><b>${esc(c.txt)}</b><small>${eur(c.value)} de descuento${c.min ? ` · pedido desde ${eur0(c.min)}` : ""} · hasta el ${esc(new Date(c.expires + "T12:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "short" }))}</small><small>Código <b>${esc(c.code)}</b></small></div><button class="btn" data-act="usecup" data-c="${esc(c.code)}">Usar</button></div>`).join("")}</div>` : ""}
      ${f ? `<div class="box"><h2>⭐ Tu tarjeta de sellos</h2><p class="muted" style="margin:0 0 10px">Cada pedido que valoras con 5 estrellas suma un sello. Con ${f.n}: ${esc(f.txt.toLowerCase())}.</p>
        <div class="stamps big">${Array.from({ length: f.n }, (_, i) => `<i class="${i < f.llevas ? "on" : ""}${i === f.n - 1 ? " last" : ""}">${i === f.n - 1 ? "🍔" : i < f.llevas ? "⭐" : ""}</i>`).join("")}</div>
        <p style="margin:10px 0 0"><b>${f.llevas} de ${f.n}</b> · ${f.n - f.llevas === 1 ? "¡Solo te falta 1!" : `Te faltan ${f.n - f.llevas}`}</p></div>` : ""}
      ${r ? `<div class="box"><h2>🍟 Invita a tus amigos</h2><p class="muted" style="margin:0 0 10px">Ellos ahorran ${eur0(r.amigo)} en su primer pedido${r.min ? ` (desde ${eur0(r.min)})` : ""}. Tú ganas ${esc(r.txt.toLowerCase())} por cada amigo que reciba su pedido.</p>
        <div class="ref-link"><input readonly value="${esc(refLink(r.code))}" aria-label="Tu enlace para invitar"><button class="btn" data-act="share">Compartir</button></div>
        <p class="muted" style="margin:8px 0 0">Tu código: <b>${esc(r.code)}</b> · Amigos que han pedido: <b>${r.pidieron}</b>${r.invitados > r.pidieron ? ` · Pendientes: ${r.invitados - r.pidieron}` : ""}</p></div>` : ""}`;
  }
  function applyCup(code) {
    S.coupon = null; save("cc_coupon", null);
    location.hash = "#/pedido";
    setTimeout(() => { const i = $("#cupon"), b = $("[data-act=coupon]"); if (i && b) { i.value = code; b.click(); i.scrollIntoView({ behavior: "smooth", block: "center" }); } else toast("Añade algo al pedido y usa el código " + code); }, 120);
  }
  async function myCupsInCheckout() {
    const el = $("#myCups"); if (!el || !S.cli) return;
    try {
      const r = await api("GET", "/public/account/me"); const cs = (r.premios && r.premios.cupones) || [];
      if (r.premios && r.premios.ref) setCli({ ...S.cli, ref: r.premios.ref.code });
      ACC = r; const ad = $("#myAddrs"), cf = $("#coForm");
      if (cf) {
        if (!cf.nombre.value.trim()) cf.nombre.value = r.cliente.nombre; const tl = r.cliente.tel || (r.perfil && r.perfil.tel_pedido); if (!cf.tel.value.trim() && tl) cf.tel.value = tl;
        const d = (r.direcciones || [])[0];
        if (d && !cf.dir.value.trim()) { cf.dir.value = d.dir; cf.piso.value = d.piso; cf.cp.value = d.cp; if (d.notas && !cf.notas.value) cf.notas.value = d.notas; if (setAddr(d.cp, d.dir)) { const sm = $("#coSum"); if (sm) sm.innerHTML = summaryHTML(); } }
      }
      if (ad && r.direcciones && r.direcciones.length) ad.innerHTML = r.direcciones.slice(0, 4).map(a => `<button type="button" class="chip" data-act="addrpick" data-id="${a.id}">${a.def ? "⭐" : "📍"} ${esc(a.label || a.dir)}</button>`).join("");
      el.innerHTML = cs.filter(c => c.code !== S.coupon).map(c => `<button type="button" class="chip gift" data-act="usecup" data-c="${esc(c.code)}">🎁 ${esc(c.txt)} · −${eur(c.value)}</button>`).join("");
    } catch (e) {}
  }

  function viewTrack() {
    const o = S.order;
    if (!o) return `<div class="wrap empty-state"><div class="e">🛵</div><h2>Aún no tienes pedidos</h2><p>Cuando hagas uno, aquí verás cada paso y a tu repartidor en el mapa.</p><a class="btn" href="#/">Pedir ahora</a></div>`;
    return `<div class="wrap tr"><div class="tr-card">
      <small class="muted">Pedido #${esc(o.n)} · <span id="trK">${esc(o.cocina ? o.cocina.n : "Cocina")}</span></small>
      <div class="tr-eta" id="trEta" style="margin-top:6px">—</div><div class="tr-state" id="trState"></div>
      <div class="tr-bar" id="trBar">${ESTADOS.map(() => "<i></i>").join("")}</div>
      <ul class="steps" id="trSteps">${ESTADOS.map(e => `<li><span class="si">${e.i}</span><div><b>${e.n}</b><small>${e.d}</small></div></li>`).join("")}</ul>
      <div class="rider" id="trRider" hidden><span class="av">🛵</span><div><b id="trRiderN">${esc(o.rider || "Tu repartidor")}</b><small>Tu repartidor · Moto</small></div><button data-act="call" aria-label="Llamar al repartidor">📞</button></div>
      <div id="trDone"></div>
      <div class="tr-sum"><b>Tu pedido</b>${o.lines.map(l => `<div><span>${l.q}× ${esc(l.n)}</span><span>${eur(l.t)}</span></div>`).join("")}<div style="font-weight:800;border-top:1px solid var(--line);margin-top:6px;padding-top:6px"><span>Total · ${esc(o.pago)}</span><span>${eur(o.total)}</span></div>
      <div class="muted" style="margin-top:6px" id="trAddr">${o.dir ? `📍 ${esc(o.dir)}, ${esc(o.cp)} ${esc(o.muni)}` : ""}</div></div>
      ${o.live ? "" : `<div class="demo-note">🧪 Simulación acelerada para la demo: el pedido avanza solo en unos segundos. En la versión real, los estados los marcan la cocina y el repartidor.</div>`}
    </div><div class="map" id="map"></div></div>`;
  }
  function viewAbout() {
    return `
    <section class="about-hero"><img src="${img("nos-cocina")}" alt="Cocina de ComidaCerca"><div class="wrap"><h1>La cocina de tu barrio, en tu puerta.</h1><p>ComidaCerca nace en Madrid con una idea sencilla: cocinar cerca de ti para que la comida llegue como recién hecha.</p></div></section>
    <div class="wrap">
      <div class="two"><div><h2>Cocinas propias, no intermediarios</h2><p>No somos una plataforma que reparte para otros. Tenemos nuestras propias cocinas repartidas por la ciudad y desde ellas preparamos todas nuestras marcas: hamburguesas, pizzas, pokes, pollo, mexicano y postres.</p><p>Cuando haces un pedido, una central decide qué cocina te queda más cerca y qué repartidor lo lleva. Así el trayecto es corto y tu comida no se enfría.</p></div><img src="${img("paso-cocina")}" alt="Cocinero preparando ingredientes" loading="lazy"></div>
      <div class="two"><img src="${img("nos-entrega")}" alt="Repartidor entregando un pedido" loading="lazy"><div><h2>Nuestro equipo de reparto</h2><p>Nuestros repartidores trabajan con nosotros, conocen la zona y están coordinados en tiempo real con la cocina. Por eso podemos enseñarte en el mapa dónde está tu pedido en cada momento.</p><p>Y como todo sale de la misma cocina, puedes mezclar restaurantes en un solo pedido y pagar un único envío.</p></div></div>
      <section class="sec"><div class="sec-h"><h2>Lo que nos importa</h2></div><div class="values">
        <div class="val"><div class="vi">🔥</div><b>Recién hecho</b><p>Cocinamos al momento, nunca antes de que pidas.</p></div>
        <div class="val"><div class="vi">📍</div><b>Cerca de verdad</b><p>La cocina más cercana a tu casa prepara tu pedido.</p></div>
        <div class="val"><div class="vi">👀</div><b>Transparencia</b><p>Ves cada paso de tu pedido y a tu repartidor en vivo.</p></div>
        <div class="val"><div class="vi">🤝</div><b>Equipo propio</b><p>Cocineros y repartidores que forman parte de la casa.</p></div>
      </div></section>
      <section class="sec" id="unete"><div class="sec-h"><h2>Únete a ComidaCerca</h2></div><div class="join">
        <div><span style="font-size:1.6rem">🛵</span><b>Repartidores</b><p>Horarios flexibles, zona cercana y app propia para tus rutas.</p><button class="ghost" data-act="soon">Quiero repartir</button></div>
        <div><span style="font-size:1.6rem">👩‍🍳</span><b>Cocina</b><p>Buscamos cocineros y ayudantes para nuestras cocinas de Madrid.</p><button class="ghost" data-act="soon">Trabajar en cocina</button></div>
        <div><span style="font-size:1.6rem">🌍</span><b>Tu ciudad</b><p>¿Quieres abrir ComidaCerca en tu ciudad o país? Hablemos.</p><button class="ghost" data-act="soon">Contactar</button></div>
      </div></section>
    </div>`;
  }
  function viewLegal(k) {
    const t = k === "privacidad" ? "Política de privacidad" : "Aviso legal";
    const txt = LIVE ? (k === "privacidad" ? SET.legal_privacidad : SET.legal_aviso) : "";
    return `<div class="wrap cred legal"><h1>${t}</h1>${txt ? esc(txt).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("") : `<p class="muted">Este texto está pendiente de publicar.</p>`}</div>`;
  }
  function viewCredits() {
    const C = window.CC_CREDITOS || [];
    return `<div class="wrap cred"><h1>Créditos de las fotos</h1><p class="muted">Las fotos de esta versión de prueba son de Wikimedia Commons, con licencias libres. Gracias a sus autores. En la versión final se sustituirán por fotos de los platos reales.</p>
      <table><tr><th></th><th>Foto</th><th>Autor</th><th>Licencia</th></tr>${C.map(c => `<tr><td><img src="img/${esc(c.file)}" alt="" loading="lazy"></td><td><a href="${esc(c.page)}" target="_blank" rel="noopener">${esc(c.title)}</a></td><td>${esc(c.author)}</td><td>${esc(c.license)}</td></tr>`).join("")}</table></div>`;
  }

  // ---------- Modal de plato
  let cur = null;
  function openDish(did) {
    const { r, d } = DISH[did]; cur = { did, sel: {}, qty: 1, sug: esExtra(d) ? [] : sugerencias([r.id], 3, did) };
    (d.op || []).forEach((g, gi) => { cur.sel[gi] = g.tipo === "uno" && g.req ? [0] : g.tipo === "uno" ? [0] : []; });
    const card = $("#dishCard");
    card.innerHTML = `<button class="x abs" data-close aria-label="Cerrar">✕</button><div class="d-scroll">
      <div class="d-img"><img src="${img(d.img)}" alt="${esc(d.n)}"></div>
      <div class="d-body"><h3>${esc(d.n)}</h3><div class="from">${esc(r.nombre)}</div><p class="desc">${esc(d.d)}</p>${d.tag ? `<span class="tag${/Veg/.test(d.tag) ? " v" : ""}" style="margin-top:.5rem">${esc(d.tag)}</span>` : ""}<div class="pr">${eur(d.p)}</div>
      ${(d.op || []).map((g, gi) => `<div class="opt" data-g="${gi}"><div class="opt-h"><b>${esc(g.t)}</b><small class="${g.req ? "req ok" : ""}">${g.req ? "Obligatorio" : g.tipo === "varios" ? `Hasta ${g.max}` : "Opcional"}</small></div>
        ${g.items.map((it, ii) => `<label class="choice"><input type="${g.tipo === "uno" ? "radio" : "checkbox"}" name="g${gi}" value="${ii}" ${cur.sel[gi].includes(ii) ? "checked" : ""}><span>${esc(it.n)}</span>${it.p ? `<em>+${eur(it.p)}</em>` : ""}</label>`).join("")}</div>`).join("")}
      ${segOk(d) ? `<div class="seg-tip">🔥 <b>Lleva otro y ahorra:</b> la 2ª unidad sale un ${SEG} % más barata</div>` : ""}
      ${cur.sug.length ? `<div class="opt sug-opt"><div class="opt-h"><b>Acompáñalo con</b><small>Opcional</small></div>${cur.sug.map(s => `<label class="choice sug-c"><input type="checkbox" name="sug" value="${s.id}"><img src="${img(s.img)}" alt=""><span>${esc(s.n)}</span><em>+${eur(s.p)}</em></label>`).join("")}</div>` : ""}
      <div class="opt"><div class="opt-h"><b>¿Algo que debamos saber?</b><small>Opcional</small></div><textarea class="note" id="dNote" maxlength="140" placeholder="Ej.: sin cebolla, alergia a frutos secos..."></textarea></div>
      </div></div>
      <div class="d-foot"><div class="qty"><button data-act="dq" data-v="-1" aria-label="Menos">−</button><b id="dQty">1</b><button data-act="dq" data-v="1" aria-label="Más">+</button></div><button class="btn" data-act="dadd"><span>Añadir</span><span id="dPrice">${eur(d.p)}</span></button></div>`;
    $("#dish").hidden = false; lock(true);
    card.querySelectorAll("input[name=sug]").forEach(i => i.addEventListener("change", dishPrice));
    card.querySelectorAll(".opt[data-g] input").forEach(inp => inp.addEventListener("change", () => {
      const gi = +inp.closest(".opt").dataset.g, g = d.op[gi];
      let v = $$(`input[name=g${gi}]:checked`, card).map(x => +x.value);
      if (g.tipo === "varios" && v.length > g.max) { inp.checked = false; v = v.filter(x => x !== +inp.value); toast(`Máximo ${g.max} en «${g.t}»`); }
      cur.sel[gi] = v; dishPrice();
    }));
    dishPrice();
  }
  function dishOpts() { const d = DISH[cur.did].d; return (d.op || []).flatMap((g, gi) => cur.sel[gi].map(ii => g.items[ii]).filter(it => !(g.tipo === "uno" && !g.req && ii0(g, it)))); }
  const ii0 = (g, it) => g.items.indexOf(it) === 0 && !it.p; // "Sin salsa" / "Sin bebida" no se guarda
  function dishPrice() {
    const d = DISH[cur.did].d; const u = d.p + dishOpts().reduce((a, o) => a + (o.p || 0), 0);
    const ahorro = segOk(d) ? Math.floor(cur.qty / 2) * u * SEG / 100 : 0;
    const extra = $$("input[name=sug]:checked", $("#dishCard")).reduce((a, i) => a + DISH[i.value].d.p, 0);
    $("#dPrice").textContent = eur(u * cur.qty - ahorro + extra); $("#dQty").textContent = cur.qty;
  }

  // ---------- Seguimiento
  let trTimer = null, map = null, rider = null, route = null;
  function setupMap(kit, home) {
    const el = $("#map"); if (!el) return;
    if (!window.L) { el.innerHTML = '<div class="empty-state">🗺️ Mapa no disponible sin conexión</div>'; return; }
    map = L.map(el, { zoomControl: false, attributionControl: true });
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 17, maxZoom: 19, attribution: "Tiles &copy; Esri" }).addTo(map);
    const ic = h => L.divIcon({ html: h, className: "", iconSize: [44, 44], iconAnchor: [22, 22] });
    const k = [kit.lat, kit.lon], h = [home.lat, home.lon];
    L.marker(k, { icon: ic('<div class="pin-i">🍳</div>') }).addTo(map).bindTooltip(kit.n);
    L.marker(h, { icon: ic('<div class="pin-i">🏠</div>') }).addTo(map).bindTooltip("Tu casa");
    rider = L.marker(k, { icon: ic('<div class="moto">🛵</div>'), zIndexOffset: 1000, opacity: 0 }).addTo(map);
    route = [k, h];
    map.fitBounds(L.latLngBounds([k, h]).pad(0.35));
    const line = L.polyline(route, { color: "#e8452c", weight: 5, opacity: .85, dashArray: "1 10", lineCap: "round" }).addTo(map);
    fetch(`https://router.project-osrm.org/route/v1/driving/${kit.lon},${kit.lat};${home.lon},${home.lat}?overview=full&geometries=geojson`)
      .then(r => r.json()).then(j => { const c = j.routes?.[0]?.geometry?.coordinates; if (c?.length) { route = c.map(([x, y]) => [y, x]); line.setLatLngs(route).setStyle({ dashArray: null }); } }).catch(() => {});
  }
  function startTrack() {
    clearInterval(trTimer);
    const o = S.order; if (!o) return;
    if (o.live) return startLive(o);
    setupMap(o.cocina, o);
    tick(); trTimer = setInterval(tick, 500);
  }
  // Pedido real: se consulta el estado al servidor cada 8 s
  const ST_IDX = ["nuevo", "en_cocina", "preparando", "listo", "en_camino", "entregado"];
  const ms = s => s ? Date.parse(String(s).replace(" ", "T") + "Z") : null;
  function paintSteps(st, fin) {
    $$("#trBar i").forEach((b, i) => { b.className = i < st || fin ? "done" : i === st ? "now" : ""; });
    $$("#trSteps li").forEach((li, i) => { li.className = i < st || (fin && i === 5) ? "done" : i === st ? "now" : ""; });
  }
  function startLive(o) {
    let D = null, off = 0, mapOn = false, n = 0;
    const trip = () => D && D.kitchen.lat != null && D.dest.lat != null ? Math.max(6, Math.min(30, km(D.kitchen, D.dest) * 3 + 4)) : 15;
    const paint = () => {
      if (!D || !$("#trSteps")) return;
      const now = Date.now() - off;
      if (D.status === "cancelado") {
        $("#trEta").textContent = "Cancelado"; $("#trState").textContent = "❌ Pedido cancelado" + (D.cancel_reason ? " · " + D.cancel_reason : "");
        paintSteps(-1, false); $("#trRider").hidden = true; if (rider) rider.setOpacity(0);
        if (!$("#trDone").innerHTML) $("#trDone").innerHTML = `<div class="done-big"><div class="e">😔</div><b>Hemos tenido que cancelar tu pedido</b><p class="muted">${esc(D.cancel_reason || "")}${SET.telefono ? `<br>Si tienes dudas llámanos: <a href="tel:${esc(SET.telefono)}">${esc(SET.telefono)}</a>` : ""}${SET.whatsapp ? `<br>O escríbenos por <a href="https://wa.me/${esc(String(SET.whatsapp).replace(/\D/g, ""))}" target="_blank" rel="noopener">WhatsApp</a>` : ""}</p><a class="btn dark" href="#/">Volver al inicio</a></div>`;
        return;
      }
      const st = Math.max(0, ST_IDX.indexOf(D.status)), fin = st === 5;
      let left;
      if (st === 4 && D.rider_pos && D.dest.lat != null) left = Math.max(1, Math.ceil(km(D.rider_pos, D.dest) * 1.35 / 22 * 60 + 1)); // moto ~22 km/h por ciudad
      else if (st === 4 && D.out_at) left = Math.max(1, Math.ceil(trip() - (now - ms(D.out_at)) / 60000));
      else left = Math.max(st >= 3 ? 5 : 10, Math.ceil((D.eta_max || 35) - (now - ms(D.created_at)) / 60000));
      $("#trEta").innerHTML = fin ? "Entregado" : `${left} min <small>· llegada aprox. ${new Date(Date.now() + left * 60000).toTimeString().slice(0, 5)}</small>`;
      $("#trState").textContent = ESTADOS[st].i + " " + ESTADOS[st].n + " · " + ESTADOS[st].d;
      paintSteps(st, fin);
      $("#trRider").hidden = !(D.rider && st >= 3); if (D.rider) $("#trRiderN").textContent = D.rider;
      if (rider && route) {
        rider.setOpacity(st === 4 ? 1 : 0);
        // Posición real del repartidor si su móvil la está mandando; si no, se estima sobre la ruta
        if (st === 4 && D.rider_pos) rider.setLatLng([D.rider_pos.lat, D.rider_pos.lon]);
        else if (st === 4 && D.out_at) { const pos = along(Math.min(0.97, Math.max(0, (now - ms(D.out_at)) / (trip() * 60000)))); if (pos) rider.setLatLng(pos); }
      }
      if (fin && !$("#trDone").innerHTML) $("#trDone").innerHTML = D.rating ? `<div class="done-big"><div class="e">🎉</div><b>¡Que aproveche!</b><p class="muted">Gracias por tu valoración.</p><button class="btn dark" data-act="reorder">Volver a pedir</button></div>`
        : `<div class="done-big"><div class="e">🎉</div><b>¡Que aproveche!</b><p class="muted">¿Qué tal ha ido?</p><div class="stars">${[1, 2, 3, 4, 5].map(n => `<button data-act="rate" data-v="${n}" aria-label="${n} estrellas">★</button>`).join("")}</div><button class="btn dark" data-act="reorder">Volver a pedir</button></div>`;
    };
    const poll = async () => {
      try { D = await api("GET", "/public/orders/" + o.token); }
      catch (e) { if (/no encontrado/i.test(e.message) && $("#trState")) { $("#trState").textContent = "No encontramos este pedido."; clearInterval(trTimer); } return; }
      off = Date.now() - ms(D.now);
      if ($("#trK")) $("#trK").textContent = D.kitchen.n;
      if ($("#trAddr")) $("#trAddr").textContent = `📍 ${D.dir}, ${D.cp} ${D.muni || ""}`;
      if (!mapOn) {
        mapOn = true;
        if (D.kitchen.lat != null && D.dest.lat != null) setupMap(D.kitchen, D.dest);
        else if (window.L && $("#map") && (D.kitchen.lat != null || D.dest.lat != null)) { const c = D.dest.lat != null ? D.dest : D.kitchen; map = L.map($("#map"), { zoomControl: false }).setView([c.lat, c.lon], 15); L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 17, maxZoom: 19, attribution: "Tiles &copy; Esri" }).addTo(map); L.marker([c.lat, c.lon], { icon: L.divIcon({ html: `<div class="pin-i">${D.dest.lat != null ? "🏠" : "🍳"}</div>`, className: "", iconSize: [44, 44], iconAnchor: [22, 22] }) }).addTo(map); }
        else if ($("#map")) $("#map").innerHTML = '<div class="empty-state">🛵 Te avisamos de cada paso aquí</div>';
      }
      paint();
      if (D.status === "entregado" || D.status === "cancelado") clearInterval(trTimer);
    };
    poll();
    trTimer = setInterval(() => { if (!$("#trSteps")) return clearInterval(trTimer); if (++n % 8 === 0) poll(); else paint(); }, 1000);
  }
  function along(p) { if (!route || route.length < 2) return null; const segs = []; let tot = 0; for (let i = 1; i < route.length; i++) { const d = Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]); segs.push(d); tot += d; } let t = p * tot; for (let i = 0; i < segs.length; i++) { if (t <= segs[i]) { const f = segs[i] ? t / segs[i] : 0; return [route[i][0] + (route[i + 1][0] - route[i][0]) * f, route[i][1] + (route[i + 1][1] - route[i][1]) * f]; } t -= segs[i]; } return route[route.length - 1]; }
  function tick() {
    const o = S.order; if (!o || !$("#trSteps")) { clearInterval(trTimer); return; }
    const s = (Date.now() - o.created) / 1000;
    let st = 0; DEMO_T.forEach((t, i) => { if (s >= t) st = i; });
    const fin = st === 5;
    const total = DEMO_T[5], left = Math.max(0, total - s), mins = Math.ceil(left / total * o.eta);
    $("#trEta").innerHTML = fin ? "Entregado" : `${mins} min <small>· llegada ${new Date(Date.now() + mins * 60000).toTimeString().slice(0, 5)}</small>`;
    $("#trState").textContent = ESTADOS[st].i + " " + ESTADOS[st].n + " · " + ESTADOS[st].d;
    $$("#trBar i").forEach((b, i) => { b.className = i < st || fin ? "done" : i === st ? "now" : ""; });
    $$("#trSteps li").forEach((li, i) => { li.className = i < st || (fin && i === 5) ? "done" : i === st ? "now" : ""; });
    $("#trRider").hidden = st < 3;
    if (rider) rider.setOpacity(st >= 4 ? 1 : 0);
    if (rider && route) {
      if (st === 4) { const p = Math.min(1, (s - DEMO_T[4]) / (DEMO_T[5] - DEMO_T[4])); const pos = along(p); if (pos) { rider.setLatLng(pos); } }
      else if (fin) rider.setLatLng(route[route.length - 1]);
    }
    if (fin && !$("#trDone").innerHTML) {
      $("#trDone").innerHTML = `<div class="done-big"><div class="e">🎉</div><b>¡Que aproveche!</b><p class="muted">¿Qué tal ha ido?</p><div class="stars">${[1, 2, 3, 4, 5].map(n => `<button data-act="rate" data-v="${n}" aria-label="${n} estrellas">★</button>`).join("")}</div><button class="btn dark" data-act="reorder">Volver a pedir</button></div>`;
      clearInterval(trTimer);
    }
  }

  // ---------- Router
  let lastRoute = "";
  function route_() {
    const h = location.hash || "#/";
    const [, view, arg] = h.split("/");
    clearInterval(trTimer); clearInterval(heroTimer); if (map) { map.remove(); map = null; } $("#sres").hidden = true; $("#searchBox").classList.remove("open");
    const app = $("#app");
    let html;
    if (view === "r") html = viewRest(arg);
    else if (view === "pedido") html = viewCheckout();
    else if (view === "seguimiento") html = viewTrack();
    else if (view === "cuenta") html = viewAccount();
    else if (view === "nosotros") html = viewAbout();
    else if (view === "creditos") html = viewCredits();
    else if (view === "legal" || view === "privacidad") html = viewLegal(view);
    else html = viewHome();
    app.innerHTML = html;
    if (lastRoute !== h) window.scrollTo(0, 0);
    lastRoute = h;
    $$("#tabbar a").forEach(a => a.classList.toggle("on", (a.dataset.t === "inicio" && (!view || view === "r")) || (a.dataset.t === "pedido" && view === "pedido") || (a.dataset.t === "seguir" && view === "seguimiento")));
    if (view === "r") bindRest();
    if (view === "pedido") { bindCheckout(); myCupsInCheckout(); pendingCup(); }
    if (view === "seguimiento") startTrack();
    if (view === "cuenta") bindAccount();
    if (!view || view === "") { bindHome(); startHero(); }
    paintCartBits();
    if (pendingScroll) { const el = document.getElementById(pendingScroll); pendingScroll = null; if (el) setTimeout(() => el.scrollIntoView({ behavior: "smooth" }), 60); }
    document.title = (view === "r" && R(arg) ? R(arg).nombre + " · " : view === "pedido" ? "Finalizar pedido · " : view === "seguimiento" ? "Tu pedido · " : view === "cuenta" ? "Tu cuenta · " : view === "nosotros" ? "Sobre nosotros · " : view === "legal" ? "Aviso legal · " : view === "privacidad" ? "Privacidad · " : "") + "ComidaCerca";
  }
  let pendingScroll = null;

  async function doLocate(btn) {
    const to = btn.dataset.to;
    const msgEl = to === "co" ? $("#coLoc") : to === "hero" ? $("#heroMsg") : $("#addrMsg");
    const say = (cls, m) => { if (msgEl) { msgEl.className = (to === "hero" ? "hero-msg " : "addr-msg ") + cls; msgEl.textContent = m; } };
    say("", "");
    let l; try { l = await locateMe(btn); } catch (e) { return say("no", e.message); }
    const z = zonaDe(l.cp);
    if (z) setAddr(l.cp, l.street, l.gps);
    if (to === "co") {
      const f = $("#coForm"); if (!f) return;
      f.dir.value = l.street; f.cp.value = l.cp; flash(f.dir, f.cp);
      say(z ? (l.acc > 150 ? "" : "ok") : "no", z ? locMsg(l) : `📍 ${l.street}, ${l.cp}: aún no repartimos en ese código postal.`);
      if (z) f.dir.focus();
    } else if (to === "hero") {
      const i = $("#heroCp"); if (i) i.value = l.cp;
      if (!z) return say("no", `😔 Estás en ${l.cp} y aún no llegamos ahí. ¡Pronto!`);
      toast(`📍 ${l.street}`); route_(); setTimeout(() => { const r = $("#rests"); if (r) r.scrollIntoView({ behavior: "smooth" }); }, 80);
    } else {
      $("#addrCp").value = l.cp; $("#addrStreet").value = l.street; flash($("#addrCp"), $("#addrStreet"));
      say(z ? (l.acc > 150 ? "" : "ok") : "no", z ? locMsg(l) : `😔 Estás en ${l.cp} y aún no llegamos ahí. Estamos creciendo, ¡pronto!`);
    }
  }
  function bindHome() {
    $("#sort").value = S.f.sort;
    $("#sort").onchange = e => { S.f.sort = e.target.value; $("#grid").innerHTML = restGridHTML(); };
    $("#heroForm").onsubmit = e => {
      e.preventDefault(); const cp = $("#heroCp").value.trim(), m = $("#heroMsg");
      if (!/^\d{5}$/.test(cp)) { m.className = "hero-msg no"; m.textContent = "Escribe un código postal de 5 números."; return; }
      const z = setAddr(cp, S.addr?.cp === cp ? S.addr.street : "");
      if (!z) { m.className = "hero-msg no"; m.textContent = `😔 Aún no llegamos a ${cp}. ¡Pronto!`; return; }
      route_(); setTimeout(() => $("#rests").scrollIntoView({ behavior: "smooth" }), 80);
    };
    $("#zoneForm").onsubmit = e => {
      e.preventDefault(); const cp = $("#zoneCp").value.trim(), m = $("#zoneMsg"), z = zonaDe(cp);
      m.className = "addr-msg " + (z ? "ok" : "no");
      m.textContent = !/^\d{5}$/.test(cp) ? "Escribe 5 números." : z ? `✅ Sí llegamos a ${cp} (${z.muni}).` : `😔 Aún no llegamos a ${cp}.`;
    };
  }
  function bindRest() {
    const tabs = $("#rtabs"), secs = $$(".menu-sec");
    const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { $$("button", tabs).forEach(b => b.classList.toggle("on", b.dataset.s === en.target.id)); const on = $("button.on", tabs); if (on) tabs.scrollTo({ left: on.offsetLeft - 20, behavior: "smooth" }); } }), { rootMargin: "-35% 0px -60% 0px" });
    secs.forEach(s => io.observe(s));
    $("#rq").oninput = e => {
      const q = norm(e.target.value.trim()); let any = false;
      $$(".it").forEach(it => { const ok = !q || it.dataset.name.includes(q); it.hidden = !ok; any = any || ok; });
      $("#sec-pop") && ($("#sec-pop").hidden = !!q);
      secs.forEach(s => { if (s.id !== "sec-pop") s.hidden = !$$(".it", s).some(i => !i.hidden); });
      $("#rnone").hidden = any;
    };
  }
  function bindCheckout() {
    const f = $("#coForm"); if (!f) return; // carrito vacío: no hay formulario
    const upd = e => {
      const pago = f.pago.value; $("#payCash").hidden = pago !== "efectivo";
      $("#hora").hidden = f.cuando.value !== "prog"; if (e && e.target.name === "tip") $("#coSum").innerHTML = summaryHTML();
    };
    f.addEventListener("change", upd);
    let sending = false;
    f.onsubmit = async e => {
      e.preventDefault();
      const err = m => { $("#coErr").textContent = m; };
      const cp = f.cp.value.trim(), tel = f.tel.value.replace(/\D/g, ""), z = zonaDe(cp);
      if (!f.nombre.value.trim()) return err("Escribe tu nombre.");
      if (tel.length < 9) return err("Revisa el teléfono (9 números).");
      if (!f.dir.value.trim()) return err("Escribe la calle y el número.");
      if (!z) return err(`Aún no repartimos en el código postal ${cp || "indicado"}.`);
      if (SET.abierto === false) return err("Ahora mismo estamos cerrados.");
      const tip = +f.tip.value, t = totals(tip);
      if (t.sub < t.minimo) return err(`El pedido mínimo es ${eur(t.minimo)}.`);
      save("cc_me", { nombre: f.nombre.value.trim(), tel: f.tel.value.trim(), dir: f.dir.value.trim(), piso: f.piso.value.trim() });
      setAddr(cp, f.dir.value.trim());
      const pagoN = (PAGOS.find(p => p.id === f.pago.value) || {}).n || f.pago.value;
      if (LIVE) {
        if (mustLogin()) return openLogin("", () => f.requestSubmit());
        if (sending) return; sending = true;
        const btn = $("[data-act=submitco]"); if (btn) { btn.disabled = true; btn.textContent = "Enviando pedido…"; }
        try {
          const r = await api("POST", "/public/orders", { nombre: f.nombre.value.trim(), tel: f.tel.value.trim(), dir: f.dir.value.trim(), piso: f.piso.value.trim(), cp, notas: f.notas.value.trim(),
            cuando: f.cuando.value === "prog" ? f.hora.value : "ya", pago: f.pago.value, cambio: f.cambio ? f.cambio.value.trim() : "", tip, cupon: S.coupon || "",
            items: S.cart.map(l => ({ did: l.did, qty: l.qty, opts: l.opts.map(o => o.n), note: l.note })), ...(S.addr && S.addr.gps ? { lat: S.addr.gps.lat, lon: S.addr.gps.lon } : {}) });
          S.order = { live: true, token: r.token, n: r.code.replace("#", ""), created: Date.now(), lines: S.cart.map(l => ({ q: l.qty, n: DISH[l.did].d.n, t: lineUnit(l) * l.qty, did: l.did, opts: l.opts, note: l.note })), total: r.total, pago: pagoN };
          save("cc_order", S.order);
          S.cart = []; S.coupon = null; save("cc_coupon", null); saveCart();
          location.hash = "#/seguimiento"; toast("🎉 ¡Pedido enviado!");
        } catch (ex) {
          if (ex.status === 401) { setCli(null); openLogin(ex.message); }
          err(ex.message); if (btn) { btn.disabled = false; btn.textContent = `Hacer pedido · ${eur(t.total)}`; }
        }
        sending = false; return;
      }
      const cocina = cocinaDe(z);
      const RIDERS = ["Carlos", "Lucía", "Andrés", "María", "Javier", "Sofía"];
      // Punto de entrega: centro del código postal con un pequeño desplazamiento
      const lat = z.lat + (Math.random() - .5) * .006, lon = z.lon + (Math.random() - .5) * .008;
      S.order = {
        n: String(Math.floor(1000 + Math.random() * 9000)), created: Date.now(), cocina, lat, lon, cp, muni: z.muni,
        dir: f.dir.value.trim() + (f.piso.value.trim() ? ", " + f.piso.value.trim() : ""), pago: pagoN, total: t.total,
        eta: Math.max(...t.rs.map(r => etaDe(r)[1])), rider: RIDERS[Math.floor(Math.random() * RIDERS.length)],
        lines: S.cart.map(l => ({ q: l.qty, n: DISH[l.did].d.n, t: lineUnit(l) * l.qty, did: l.did, opts: l.opts, note: l.note }))
      };
      save("cc_order", S.order);
      S.cart = []; S.coupon = null; save("cc_coupon", null); saveCart();
      location.hash = "#/seguimiento";
      toast("🎉 ¡Pedido confirmado!");
    };
  }

  // ---------- Buscador global
  function search(q) {
    const box = $("#sres"); q = norm(q.trim());
    if (!q) { box.hidden = true; return; }
    const rs = REST.filter(r => norm(r.nombre + " " + r.tipo + " " + r.cat.join(" ")).includes(q)).slice(0, 4);
    const ds = REST.flatMap(r => r.platos.filter(d => norm(d.n + " " + d.d).includes(q)).map(d => [r, d])).slice(0, 6);
    box.innerHTML = (!rs.length && !ds.length) ? `<div class="s-empty">Sin resultados para «${esc(q)}»</div>` :
      (rs.length ? `<h5>Restaurantes</h5>` + rs.map(r => `<a class="s-item" href="#/r/${r.id}"><img src="${img(r.cover)}" alt=""><div><b>${esc(r.nombre)}</b><small>${esc(r.tipo)}</small></div></a>`).join("") : "") +
      (ds.length ? `<h5>Platos</h5>` + ds.map(([r, d]) => `<button class="s-item" data-act="dish" data-d="${d.id}"><img src="${img(d.img)}" alt=""><div><b>${esc(d.n)}</b><small>${esc(r.nombre)} · ${eur(d.p)}</small></div></button>`).join("") : "");
    box.hidden = false;
  }

  // ---------- Eventos globales
  let lastSubmit = 0;
  // En móvil, al cerrar el teclado la página se mueve y el clic se pierde: enviamos en pointerup
  document.addEventListener("pointerup", e => { const b = e.target.closest("[data-act=submitco]"); if (b && !b.disabled && Date.now() - lastSubmit > 700) { lastSubmit = Date.now(); $("#coForm").requestSubmit(); } });
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-act],[data-close],[data-scroll]");
    if (!e.target.closest("#searchBox")) $("#sres").hidden = true;
    if (!t) return;
    if (t.hasAttribute("data-close")) { closeSheets(); openDrawer(false); return; }
    if (t.dataset.scroll && !t.dataset.act) { pendingScroll = t.dataset.scroll; if (location.hash === t.getAttribute("href")) { e.preventDefault(); route_(); } return; }
    const a = t.dataset.act;
    if (["fav", "quick", "rail", "qty", "dq", "dadd"].includes(a)) { e.preventDefault(); e.stopPropagation(); }
    if (a === "dish") { $("#sres").hidden = true; openDish(t.dataset.d); }
    else if (a === "quick") { const { d } = DISH[t.dataset.d]; if ((d.op || []).some(g => g.req)) openDish(d.id); else addLine(d.id); }
    else if (a === "fav") { const id = t.dataset.r; S.favs.has(id) ? S.favs.delete(id) : S.favs.add(id); save("cc_favs", [...S.favs]); t.classList.toggle("on"); t.textContent = S.favs.has(id) ? "♥" : "♡"; toast(S.favs.has(id) ? "♥ Guardado en favoritos" : "Quitado de favoritos"); }
    else if (a === "cat") { S.f.cat = S.f.cat === t.dataset.c ? null : t.dataset.c; route_(); $("#rests").scrollIntoView({ behavior: "smooth" }); }
    else if (a === "locate") doLocate(t);
    else if (a === "heroGo") { heroGo(+t.dataset.v); startHero(); }
    else if (a === "chip") { const f = t.dataset.f; S.f.chips.has(f) ? S.f.chips.delete(f) : S.f.chips.add(f); t.classList.toggle("on"); $("#grid").innerHTML = restGridHTML(); }
    else if (a === "clearf") { S.f.cat = null; S.f.chips.clear(); route_(); $("#rests").scrollIntoView(); }
    else if (a === "promo") { if (t.dataset.r) location.hash = "#/r/" + t.dataset.r; else toast(`🛵 Envío gratis en pedidos desde ${eur(ENVIO.gratisDesde)}`); }
    else if (a === "rail") { const r = document.getElementById(t.dataset.t); r.scrollBy({ left: r.clientWidth * 0.8 * +t.dataset.v }); }
    else if (a === "qty") changeQty(t.dataset.k, +t.dataset.v);
    else if (a === "checkout") { openDrawer(false); location.hash = "#/pedido"; }
    else if (a === "tab") { const s = document.getElementById(t.dataset.s); if (s) s.scrollIntoView({ behavior: "smooth" }); }
    else if (a === "back") { history.length > 1 ? history.back() : (location.hash = "#/"); }
    else if (a === "dq") { cur.qty = Math.max(1, cur.qty + +t.dataset.v); dishPrice(); }
    else if (a === "dadd") {
      const d = DISH[cur.did].d, card = $("#dishCard");
      const miss = (d.op || []).findIndex((g, gi) => g.req && !cur.sel[gi].length);
      if (miss >= 0) { const o = $(`.opt[data-g="${miss}"]`, card); o.classList.remove("shake"); void o.offsetWidth; o.classList.add("shake"); o.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      const extras = $$("input[name=sug]:checked", card).map(i => i.value);
      addLine(cur.did, dishOpts().map(o => ({ n: o.n, p: o.p || 0 })), $("#dNote").value.trim(), cur.qty);
      extras.forEach(id => addLine(id, [], "", 1, true));
      if (extras.length) toast(`✅ ${DISH[cur.did].d.n} + ${extras.length} más añadido${extras.length > 1 ? "s" : ""}`);
      closeSheets();
    }
    else if (a === "coupon") {
      const inp = $("#cupon"), m = $("#cupMsg");
      const btn = t; const done = () => { const cs = $("#coSum"); if (cs) cs.innerHTML = summaryHTML(); paintCartBits(); myCupsInCheckout(); };
      if (S.coupon) { S.coupon = null; save("cc_coupon", null); inp.value = ""; m.className = "addr-msg"; m.textContent = "Cupón quitado."; btn.textContent = "Aplicar"; done(); return; }
      const c = inp.value.trim().toUpperCase();
      if (LIVE && c) {
        btn.disabled = true;
        api("POST", "/public/coupon", { code: c, subtotal: totals().sub }).then(r => {
          CUPONES[r.code] = { t: r.txt, min: r.min, ...(r.kind === "pct" ? { pct: r.value } : { v: r.value }) };
          S.coupon = r.code; save("cc_coupon", r.code); if ((load("cc_cuppend", null) || {}).code === r.code) save("cc_cuppend", null); inp.value = r.code; m.className = "addr-msg ok"; m.textContent = "✅ " + r.txt; btn.textContent = "Quitar"; done(); toast("🏷️ Cupón aplicado");
        }).catch(ex => { m.className = "addr-msg no"; m.textContent = ex.message; }).finally(() => (btn.disabled = false));
        return;
      }
      if (!CUPONES[c]) { m.className = "addr-msg no"; m.textContent = "Ese cupón no existe."; return; }
      if (totals().sub < CUPONES[c].min) { m.className = "addr-msg no"; m.textContent = `Este cupón es para pedidos desde ${eur(CUPONES[c].min)}.`; return; }
      S.coupon = c; save("cc_coupon", c); inp.value = c; m.className = "addr-msg ok"; m.textContent = "✅ " + CUPONES[c].t; btn.textContent = "Quitar"; done(); toast("🏷️ Cupón aplicado");
    }
    else if (a === "submitco") { if (Date.now() - lastSubmit > 700) { lastSubmit = Date.now(); $("#coForm").requestSubmit(); } }
    else if (a === "call") toast("📞 En la versión real podrás llamar o escribir a tu repartidor");
    else if (a === "rate") { $$(".stars button").forEach(b => b.classList.toggle("on", +b.dataset.v <= +t.dataset.v)); if (S.order?.live) api("POST", `/public/orders/${S.order.token}/rate`, { stars: +t.dataset.v }).then(r => { const p = r.premio; if (!p) return; if (p.nuevo) toast(`🎉 ¡Has ganado: ${p.txt}! Lo tienes en Tu cuenta`); else if (+t.dataset.v === 5) toast(`⭐ ¡Sello conseguido! Llevas ${p.llevas} de ${p.n} para ${p.txt.toLowerCase()}`); }).catch(() => {}); toast("¡Gracias por tu valoración!"); $$(".stars button").forEach(b => (b.disabled = true)); }
    else if (a === "reorder") { S.order.lines.forEach(l => DISH[l.did] && addLine(l.did, l.opts || [], l.note || "", l.q)); location.hash = "#/pedido"; }
    else if (a === "login") openLogin(refInfo && !S.cli ? `🎁 ${refInfo.nombre} te regala ${eur0(refInfo.regalo)} en tu primer pedido. Crea tu cuenta para recibirlo.` : "", null, (refInfo && !S.cli) || (location.hash.startsWith("#/pedido") && !load("cc_known", 0)) ? "crear" : "entrar");
    else if (a === "goacc") location.hash = "#/cuenta";
    else if (a === "share") shareRef();
    else if (a === "usecup") applyCup(t.dataset.c);
    else if (a === "seeorder") seeOrder(t.dataset.t);
    else if (/^(acc|addr)/.test(a)) accAction(a, t);
    else if (a === "logout") { api("POST", "/public/account/logout").catch(() => {}); setCli(null); toast("Has cerrado sesión"); location.hash = "#/"; }
    else if (a === "soon") toast("📩 Pronto abriremos el formulario. ¡Gracias por tu interés!");
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { closeSheets(); openDrawer(false); $("#sres").hidden = true; }
    if ((e.key === "Enter" || e.key === " ") && e.target.matches("[role=button][data-act]")) { e.preventDefault(); e.target.click(); }
  });
  $("#veil").onclick = () => openDrawer(false);
  $$(".sheet").forEach(s => s.addEventListener("click", e => { if (e.target === s) closeSheets(); }));
  $("#cartBtn").onclick = () => openDrawer(true);
  $("#cartbarBtn").onclick = () => openDrawer(true);
  $("#addrBtn").onclick = openAddr;
  $("#loginBtn").onclick = () => { if (S.cli) location.hash = "#/cuenta"; else openLogin(); };
  $("#lgPw").onsubmit = e => { e.preventDefault(); pwSubmit(); };
  $("#lgMode").addEventListener("change", e => setMode(e.target.value));
  $("#lgForgot").onclick = openForgot;
  $("#lgBackPw").onclick = () => { clearInterval(LG.timer); LG.forgot = false; $("#lgStep1").hidden = true; $("#lgStep2").hidden = true; $("#lgPw").hidden = false; setMode("entrar"); };
  $("#lgStep3").onsubmit = e => { e.preventDefault(); saveNewPass(); };
  $("#loginSheet").addEventListener("click", e => { const b = e.target.closest("[data-eye]"); if (!b) return; const i = $("#" + b.dataset.eye); i.type = i.type === "password" ? "text" : "password"; b.textContent = i.type === "password" ? "👁" : "🙈"; });
  $("#lgVia").addEventListener("change", e => { LG.via = e.target.value; viaInput(); $("#lgMsg1").textContent = ""; $("#lgDest").focus(); });
  $("#lgStep1").onsubmit = e => { e.preventDefault(); sendCode(false); };
  $("#lgStep2").onsubmit = e => { e.preventDefault(); checkCode(); };
  $("#lgAgain").onclick = () => sendCode(true);
  $("#lgBack").onclick = () => { clearInterval(LG.timer); $("#lgStep2").hidden = true; if (LG.reg) { LG.reg = null; $("#lgPw").hidden = false; setMode("crear"); return; } $("#lgStep1").hidden = false; $("#lgSend").disabled = false; $("#lgDest").focus(); };
  $("#lgCode").addEventListener("input", e => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6); if (e.target.value.length === 6 && (!LG.nuevo || $("#lgName").value.trim().length >= 2)) checkCode(); });
  $("#addrForm").onsubmit = e => {
    e.preventDefault(); const cp = $("#addrCp").value.trim(), m = $("#addrMsg");
    if (!/^\d{5}$/.test(cp)) { m.className = "addr-msg no"; m.textContent = "Escribe un código postal de 5 números."; return; }
    const z = setAddr(cp, $("#addrStreet").value.trim());
    if (!z) { m.className = "addr-msg no"; m.textContent = `😔 Aún no llegamos a ${cp}. Estamos creciendo, ¡pronto!`; return; }
    closeSheets(); toast(`📍 Entregaremos en ${z.muni}`); route_();
  };
  const q = $("#q"); let qT;
  q.addEventListener("input", () => { clearTimeout(qT); qT = setTimeout(() => search(q.value), 120); });
  q.addEventListener("focus", () => q.value && search(q.value));
  $("#tabbar").addEventListener("click", e => {
    const a = e.target.closest("a"); if (!a) return;
    if (a.dataset.t === "buscar") { e.preventDefault(); const sb = $("#searchBox"); sb.classList.toggle("open"); if (sb.classList.contains("open")) { window.scrollTo({ top: 0, behavior: "smooth" }); setTimeout(() => q.focus(), 200); } }
  });
  window.addEventListener("hashchange", route_);
  // Carrito igual en todas las pestañas: si se hace el pedido en una, las demás se vacían (y no vuelven a guardar el carrito viejo)
  function syncCart() {
    const c = load("cc_cart2", []).filter(l => DISH[l.did]);
    S.order = load("cc_order", null); S.coupon = load("cc_coupon", null);
    if (JSON.stringify(c) === JSON.stringify(S.cart)) return;
    S.cart = c; paintCartBits();
    if (!c.length && $("#drawer").classList.contains("on")) openDrawer(false);
    if (location.hash.startsWith("#/pedido")) route_();
  }
  window.addEventListener("storage", e => { if (!e.key || ["cc_cart2", "cc_order", "cc_coupon"].includes(e.key)) syncCart(); });
  window.addEventListener("pageshow", syncCart);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) syncCart(); });
  $("#year").textContent = new Date().getFullYear();
  paintAddr(); paintAcct();
  route_();
})();
