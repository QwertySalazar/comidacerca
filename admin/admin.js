(() => {
  "use strict";
  // En comidacerca.com la API sigue en qwertyresto.xyz (una sola copia del servidor y del puente con CD)
  const API = /(^|\.)comidacerca\.com$/.test(location.hostname) ? "https://qwertyresto.xyz/comidacerca/api" : "../api";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const eur = n => (Math.round((+n || 0) * 100) / 100).toFixed(2).replace(".", ",") + " €";
  const src = p => !p ? "" : /^https?:/.test(p) ? p : "../" + p;
  const utc = s => s ? new Date(String(s).replace(" ", "T") + "Z") : null;
  const hm = s => s ? utc(s).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }) : "";
  const dmy = s => s ? utc(s).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }) : "—";
  const ago = s => { const m = Math.round((Date.now() - utc(s)) / 60000); return m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.floor(m / 60)} h ${m % 60} min` : dmy(s); };
  const mono = n => String(n).replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("") || "?";

  const ST = { nuevo: "Nuevo", en_cocina: "En cocina", preparando: "Preparando", listo: "Listo", en_camino: "En camino", entregado: "Entregado", cancelado: "Cancelado" };
  const FLOW = ["nuevo", "en_cocina", "preparando", "listo", "en_camino", "entregado"];
  const NEXT_TXT = { en_cocina: "✅ Aceptar (a cocina)", preparando: "👩‍🍳 Empezar a preparar", listo: "🛍️ Marcar listo", en_camino: "🛵 Sale a repartir", entregado: "🎉 Entregado" };
  const ROLES = {
    "Administrador": ["pedidos", "reparto", "carta", "cocinas", "ofertas", "clientes", "informes", "usuarios", "ajustes"],
    "Encargado": ["pedidos", "carta", "cocinas", "ofertas", "clientes", "informes"],
    "Central": ["pedidos", "clientes", "informes"],
    "Cocina": ["cocina"],
    "Repartidor": ["reparto"]
  };

  let token = localStorage.getItem("cc_admin_token") || "";
  let me = null, META = null, pollT = null, lastIds = null, leave = null;
  const can = p => !!me && me.perms.includes(p);

  // ---------- API
  async function api(method, path, body) {
    const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let data = {}; try { data = await r.json(); } catch (e) {}
    if (r.status === 401 && path !== "/auth/login") { logout(true); throw new Error(data.error || "Sesión caducada"); }
    if (!r.ok) throw new Error(data.error || "Error " + r.status);
    return data;
  }
  let tT;
  function toast(m, bad) { const t = $("#toast"); t.textContent = m; t.className = "toast on" + (bad ? " bad" : ""); clearTimeout(tT); tT = setTimeout(() => (t.className = "toast"), bad ? 4000 : 2400); }
  const fail = e => toast(e.message || String(e), true);

  // ---------- Acceso
  function showLogin() { $("#shell").hidden = true; $("#login").hidden = false; setTimeout(() => $("#loginForm").username.focus(), 50); }
  async function logout(silent) {
    clearInterval(pollT); if (window.CC && CC.onLogout) CC.onLogout();
    if (!silent && token) { try { await api("POST", "/auth/logout"); } catch (e) {} }
    token = ""; localStorage.removeItem("cc_admin_token"); me = null; showLogin();
  }
  $("#loginForm").onsubmit = async e => {
    e.preventDefault(); const f = e.target; $("#loginErr").textContent = "";
    try {
      const r = await api("POST", "/auth/login", { username: f.username.value.trim(), password: f.password.value });
      token = r.token; localStorage.setItem("cc_admin_token", token); f.password.value = ""; await start();
    } catch (err) { $("#loginErr").textContent = err.message; }
  };

  // ---------- Navegación
  const PAGES = [
    { id: "", i: "🏠", n: "Inicio", ok: () => true },
    { id: "central", i: "🗺️", n: "Central y mapa", ok: () => can("pedidos") },
    { id: "cocina", i: "👩‍🍳", n: "Pantalla de cocina", ok: () => can("cocina") || can("pedidos") },
    { id: "reparto", i: "🛵", n: "Mi reparto", ok: () => can("reparto") && !me.is_owner },
    { id: "pedidos", i: "🧾", n: "Pedidos", ok: () => can("pedidos") || can("reparto") },
    { sep: true },
    { id: "carta", i: "🍔", n: "Carta", ok: () => can("carta") },
    { id: "categorias", i: "🏷️", n: "Categorías", ok: () => can("carta") },
    { id: "ofertas", i: "🎁", n: "Ofertas y cupones", ok: () => can("ofertas") },
    { id: "clientes", i: "🙋", n: "Clientes", ok: () => can("clientes") },
    { sep: true },
    { id: "cocinas", i: "🏠", n: "Cocinas", ok: () => can("cocinas") },
    { id: "zonas", i: "📍", n: "Zonas de reparto", ok: () => can("cocinas") },
    { sep: true },
    { id: "usuarios", i: "👥", n: "Usuarios y permisos", ok: () => can("usuarios") },
    { id: "marketing", i: "📣", n: "Marketing", ok: () => can("ajustes") },
    { id: "ajustes", i: "⚙️", n: "Ajustes", ok: () => can("ajustes") },
    { id: "cuenta", i: "👤", n: "Mi cuenta", ok: () => true }
  ];
  function paintNav() {
    const cur = (location.hash.split("/")[1] || "");
    $("#nav").innerHTML = PAGES.filter(p => p.sep || p.ok()).filter((p, i, a) => !p.sep || (i > 0 && !a[i - 1].sep && a.slice(i + 1).some(x => !x.sep))).map(p => p.sep ? '<div class="sep"></div>' : `<a href="#/${p.id}" class="${cur === p.id ? "on" : ""}"><i>${p.i}</i>${p.n}${p.id === "pedidos" ? '<b id="navNew" hidden>0</b>' : ""}</a>`).join("");
    $("#me").innerHTML = `<b>${esc(me.name)}</b><small>${esc(me.role || (me.is_owner ? "Propietario" : "Empleado"))}${me.kitchen_id && META ? " · " + esc((META.kitchens.find(k => k.id === me.kitchen_id) || {}).name || "") : ""}</small><div class="row"><a href="../" target="_blank"><button>Ver web ↗</button></a><a href="../docs/" target="_blank"><button>📄 Documentos</button></a><button id="logoutBtn">Salir</button></div>`;
    $("#logoutBtn").onclick = () => logout();
  }
  async function start() {
    try { const r = await api("GET", "/auth/me"); me = r.user; } catch (e) { return showLogin(); }
    META = await api("GET", "/admin/meta").catch(() => ({ kitchens: [], cats: [], brands: [], riders: [], perms: {}, pays: {} }));
    $("#login").hidden = true; $("#shell").hidden = false;
    route();
    clearInterval(pollT); if (can("pedidos") || can("reparto")) pollT = setInterval(pollOrders, 12000);
  }
  const refreshMeta = async () => { META = await api("GET", "/admin/meta"); };
  async function route() {
    const [, page, arg] = location.hash.split("/");
    if (leave) { try { leave(); } catch (e) {} leave = null; }
    document.body.classList.remove("wide-view");
    // Cocina y repartidor entran directos a su pantalla
    if (!page && !can("pedidos") && !can("informes")) { if (can("cocina")) { location.hash = "#/cocina"; return; } if (can("reparto") && !me.is_owner) { location.hash = "#/reparto"; return; } }
    const P = PAGES.find(p => !p.sep && p.id === (page || "")) || PAGES[0];
    if (!P.ok()) { location.hash = "#/"; return; }
    $("#title").textContent = P.n; document.title = P.n + " · ComidaCerca";
    paintNav(); $("#side").classList.remove("on"); $("#veil").classList.remove("on");
    $("#barR").innerHTML = ""; $("#view").innerHTML = '<p class="muted">Cargando…</p>';
    try { await (VIEWS[P.id] || VIEWS[""])(arg); } catch (e) { $("#view").innerHTML = `<div class="empty"><div class="e">⚠️</div>${esc(e.message)}</div>`; }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);
  $("#menuBtn").onclick = () => { $("#side").classList.add("on"); $("#veil").classList.add("on"); };
  $("#veil").onclick = () => { $("#side").classList.remove("on"); $("#veil").classList.remove("on"); };

  // ---------- Modal y formularios
  function modal(html, wide) { const m = $("#modal"); $("#modalCard").className = "modal-card" + (wide ? " wide" : ""); $("#modalCard").innerHTML = html; m.hidden = false; document.body.style.overflow = "hidden"; return $("#modalCard"); }
  function closeModal() { $("#modal").hidden = true; document.body.style.overflow = ""; }
  $("#modal").addEventListener("click", e => { if (e.target.id === "modal" || e.target.closest("[data-close]")) closeModal(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#modal").hidden) closeModal(); });
  function confirmBox(msg, okTxt = "Sí, borrar") {
    return new Promise(res => {
      const c = modal(`<div class="mh"><h2>¿Seguro?</h2></div><div class="mb"><p>${msg}</p></div><div class="mf"><button class="btn ghost" data-no>Cancelar</button><button class="btn" data-yes>${okTxt}</button></div>`);
      $("[data-no]", c).onclick = () => { closeModal(); res(false); }; $("[data-yes]", c).onclick = () => { closeModal(); res(true); };
    });
  }
  function promptBox(title, label, ph = "") {
    return new Promise(res => {
      const c = modal(`<div class="mh"><h2>${title}</h2></div><div class="mb"><label>${label}<input id="pb" placeholder="${esc(ph)}" maxlength="200"></label></div><div class="mf"><button class="btn ghost" data-no>Volver</button><button class="btn" data-yes>Aceptar</button></div>`);
      setTimeout(() => $("#pb").focus(), 50);
      $("[data-no]", c).onclick = () => { closeModal(); res(null); }; $("[data-yes]", c).onclick = () => { const v = $("#pb").value.trim(); closeModal(); res(v); };
    });
  }
  // Imagen: se reduce en el navegador a 1600 px WebP antes de subirla
  function resize(file, max = 1600) {
    return new Promise((ok, ko) => {
      const r = new FileReader();
      r.onload = () => { const im = new Image(); im.onload = () => { const s = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement("canvas"); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); let d = c.toDataURL("image/webp", 0.82); if (!d.startsWith("data:image/webp")) d = c.toDataURL("image/jpeg", 0.85); ok(d); }; im.onerror = () => ko(new Error("No se pudo leer la imagen")); im.src = r.result; };
      r.onerror = () => ko(new Error("No se pudo leer el archivo")); r.readAsDataURL(file);
    });
  }
  function field(f, v) {
    const id = "f_" + f.k, help = f.help ? `<span class="help">${f.help}</span>` : "";
    switch (f.t) {
      case "textarea": return `<label>${f.l}${help}<textarea id="${id}" rows="${f.rows || 3}" maxlength="${f.max || 2000}" placeholder="${esc(f.ph || "")}">${esc(v ?? "")}</textarea></label>`;
      case "bool": return `<label class="sw"><input type="checkbox" id="${id}" ${v ? "checked" : ""}>${f.l}</label>`;
      case "select": return `<label>${f.l}${help}<select id="${id}">${f.opts.map(o => `<option value="${esc(o[0])}" ${String(v ?? "") === String(o[0]) ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select></label>`;
      case "multi": { let a = v; if (typeof a === "string") { try { a = JSON.parse(a); } catch (e) { a = []; } } a = (a || []).map(String); return `<div><label>${f.l}${help}</label><div class="checks" id="${id}">${f.opts.length ? f.opts.map(o => `<label><input type="checkbox" value="${esc(o[0])}" ${a.includes(String(o[0])) ? "checked" : ""}>${esc(o[1])}</label>`).join("") : '<span class="help">Aún no hay ninguna. Créalas primero.</span>'}</div></div>`; }
      case "image": return `<div><label>${f.l}${help}</label><div class="imgf"><div class="pv" id="${id}_pv" style="${v ? `background-image:url('${esc(src(v))}')` : ""}">${v ? "" : "Sin imagen"}</div><div class="b"><input type="file" accept="image/*" id="${id}_file"><input type="hidden" id="${id}" value="${esc(v || "")}">${v ? `<button type="button" class="btn ghost sm" data-clear="${id}">Quitar imagen</button>` : ""}</div></div></div>`;
      case "color": return `<label>${f.l}<input type="color" id="${id}" value="${esc(v || "#1d1a17")}" style="height:42px;padding:4px"></label>`;
      case "options": return `<div><label>${f.l}<span class="help">Ej.: «Tamaño» (elegir uno, obligatorio) o «Extras» (varios, con precio).</span></label><div id="${id}" class="og-wrap"></div><button type="button" class="btn ghost sm" id="${id}_add" style="margin-top:8px">+ Añadir grupo de opciones</button></div>`;
      default: return `<label>${f.l}${help}<input id="${id}" type="${f.t === "money" || f.t === "num" || f.t === "int" ? "number" : f.t === "date" ? "date" : f.t === "password" ? "password" : "text"}" ${f.t === "money" ? 'step="0.01" min="0"' : f.t === "num" ? 'step="any"' : f.t === "int" ? 'step="1"' : ""} maxlength="${f.max || 200}" value="${esc(v ?? "")}" placeholder="${esc(f.ph || "")}" ${f.req ? "required" : ""} ${f.t === "password" ? 'autocomplete="new-password"' : ""}></label>`;
    }
  }
  function optionsEditor(root, groups) {
    let G = []; try { G = typeof groups === "string" ? JSON.parse(groups || "[]") : (groups || []); } catch (e) {}
    const paint = () => {
      root.innerHTML = G.map((g, gi) => `<div class="og"><div class="og-h"><input data-g="${gi}" data-k="t" value="${esc(g.t)}" placeholder="Nombre del grupo (ej. Tamaño)">
        <select data-g="${gi}" data-k="tipo"><option value="uno" ${g.tipo !== "varios" ? "selected" : ""}>Elegir uno</option><option value="varios" ${g.tipo === "varios" ? "selected" : ""}>Elegir varios</option></select>
        ${g.tipo === "varios" ? `<input type="number" min="1" data-g="${gi}" data-k="max" value="${g.max || ""}" placeholder="Máx.">` : `<label class="sw" style="font-size:.82rem"><input type="checkbox" data-g="${gi}" data-k="req" ${g.req ? "checked" : ""}>Obligatorio</label>`}
        <button type="button" class="icon" data-delg="${gi}" title="Quitar grupo">🗑</button></div>
        <div class="og-items">${g.items.map((it, ii) => `<div class="og-i"><input data-g="${gi}" data-i="${ii}" data-k="n" value="${esc(it.n)}" placeholder="Opción"><input type="number" step="0.01" min="0" data-g="${gi}" data-i="${ii}" data-k="p" value="${it.p || ""}" placeholder="+ precio"><button type="button" class="icon" data-deli="${gi}:${ii}" title="Quitar">✕</button></div>`).join("")}</div>
        <button type="button" class="btn ghost sm" data-addi="${gi}">+ Opción</button></div>`).join("") || '<p class="help">Este plato no tiene opciones.</p>';
    };
    root.addEventListener("input", e => { const t = e.target, gi = t.dataset.g; if (gi == null) return; const k = t.dataset.k, g = G[gi]; if (t.dataset.i != null) g.items[t.dataset.i][k] = k === "p" ? +t.value || 0 : t.value; else g[k] = t.type === "checkbox" ? t.checked : k === "max" ? +t.value || null : t.value; if (k === "tipo") paint(); });
    root.addEventListener("change", e => { if (e.target.dataset.k === "tipo" || e.target.dataset.k === "req") { const t = e.target; G[t.dataset.g][t.dataset.k] = t.type === "checkbox" ? t.checked : t.value; paint(); } });
    root.addEventListener("click", e => { const t = e.target.closest("button"); if (!t) return; if (t.dataset.delg != null) G.splice(+t.dataset.delg, 1); else if (t.dataset.deli) { const [a, b] = t.dataset.deli.split(":"); G[a].items.splice(+b, 1); } else if (t.dataset.addi != null) G[t.dataset.addi].items.push({ n: "", p: 0 }); else return; paint(); });
    paint();
    return { add() { G.push({ t: "", tipo: "uno", req: false, items: [{ n: "", p: 0 }] }); paint(); }, get: () => G.map(g => ({ ...g, items: g.items.filter(i => String(i.n).trim()) })).filter(g => String(g.t).trim() || g.items.length) };
  }
  // Formulario genérico: devuelve una promesa con los valores al guardar
  function form({ title, fields, data = {}, onSave, onDelete, wide, extra = "" }) {
    const c = modal(`<form novalidate><div class="mh"><h2>${esc(title)}</h2><button type="button" class="icon" data-close aria-label="Cerrar">✕</button></div>
      <div class="mb">${fields.map(f => Array.isArray(f) ? `<div class="frow${f.length === 3 ? " f3" : ""}">${f.map(x => field(x, data[x.k])).join("")}</div>` : field(f, data[f.k])).join("")}${extra}<div class="err" id="fErr"></div></div>
      <div class="mf">${onDelete ? '<button type="button" class="btn danger left" data-del>Borrar</button>' : ""}<button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn">Guardar</button></div></form>`, wide);
    const flat = fields.flat();
    const editors = {};
    flat.filter(f => f.t === "options").forEach(f => { editors[f.k] = optionsEditor($("#f_" + f.k, c), data[f.k]); $(`#f_${f.k}_add`, c).onclick = () => editors[f.k].add(); });
    flat.filter(f => f.t === "image").forEach(f => {
      const inp = $(`#f_${f.k}_file`, c);
      inp.onchange = async () => {
        const file = inp.files[0]; if (!file) return;
        const pv = $(`#f_${f.k}_pv`, c); pv.textContent = "Subiendo…";
        try { const data64 = await resize(file); const r = await api("POST", "/admin/upload", { data: data64 }); $("#f_" + f.k, c).value = r.url; pv.style.backgroundImage = `url('${src(r.url)}')`; pv.textContent = ""; }
        catch (e) { pv.textContent = "Error"; fail(e); }
      };
    });
    c.addEventListener("click", e => { const b = e.target.closest("[data-clear]"); if (b) { $("#" + b.dataset.clear, c).value = ""; const pv = $("#" + b.dataset.clear + "_pv", c); pv.style.backgroundImage = ""; pv.textContent = "Sin imagen"; b.remove(); } });
    if (onDelete) $("[data-del]", c).onclick = async () => { if (await confirmBox("Esto no se puede deshacer.")) { try { await onDelete(); toast("Borrado"); } catch (e) { fail(e); } } };
    $("form", c).onsubmit = async e => {
      e.preventDefault();
      const v = {};
      flat.forEach(f => {
        const el = $("#f_" + f.k, c);
        if (f.t === "bool") v[f.k] = el.checked;
        else if (f.t === "multi") v[f.k] = $$("input:checked", el).map(x => x.value);
        else if (f.t === "options") v[f.k] = editors[f.k].get();
        else if (f.t === "money" || f.t === "int") v[f.k] = el.value === "" ? (f.null ? null : 0) : +el.value;
        else v[f.k] = el.value.trim();
      });
      const missing = flat.find(f => f.req && (v[f.k] === "" || v[f.k] == null));
      if (missing) { $("#fErr", c).textContent = `Falta: ${missing.l}`; return; }
      try { const btn = $("button:not([type])", c); btn.disabled = true; await onSave(v, c); closeModal(); toast("✅ Guardado"); }
      catch (err) { $("#fErr", c).textContent = err.message; $("button:not([type])", c).disabled = false; }
    };
    return c;
  }
  const pillOn = a => a ? '<span class="pill ok">Activo</span>' : '<span class="pill off">Oculto</span>';

  // ---------- Vistas
  const VIEWS = {};

  VIEWS[""] = async () => {
    const canStats = can("informes") || can("pedidos");
    if (!canStats) {
      $("#view").innerHTML = `<div class="card"><h2>Hola, ${esc(me.name.split(" ")[0])} 👋</h2><p class="muted">Desde aquí puedes ${can("reparto") ? 'ver los pedidos que te asignen en <a href="#/pedidos">Pedidos</a>' : "gestionar lo que tu responsable te ha permitido"}.</p></div>`;
      return;
    }
    const s = await api("GET", "/admin/stats");
    const c = s.counts;
    const steps = [
      [c.kitchens > 0, "Crea tu primera cocina", "cocinas", "cocinas"],
      [c.zones > 0, "Añade los códigos postales donde repartes", "zonas", "cocinas"],
      [c.cats > 0, "Crea categorías (Pizza, Hamburguesas…)", "categorias", "carta"],
      [c.brands > 0, "Crea una marca o restaurante", "carta", "carta"],
      [c.dishes > 0, "Añade platos con foto y precio", "carta", "carta"],
      [c.users > 1, "Da acceso a tus trabajadores", "usuarios", "usuarios"]
    ].filter(x => can(x[3]));
    const pending = steps.filter(x => !x[0]).length;
    const max = Math.max(1, ...s.week.map(d => +d.v));
    $("#barR").innerHTML = can("ajustes") ? `<label class="sw" title="Abrir o cerrar la tienda"><input type="checkbox" id="openSw" ${s.abierto ? "checked" : ""}><span id="openTxt">${s.abierto ? "Tienda abierta" : "Tienda cerrada"}</span></label>` : "";
    if ($("#openSw")) $("#openSw").onchange = async e => { try { await api("PUT", "/admin/settings", { abierto: e.target.checked }); $("#openTxt").textContent = e.target.checked ? "Tienda abierta" : "Tienda cerrada"; toast(e.target.checked ? "🟢 Tienda abierta: se pueden hacer pedidos" : "🔴 Tienda cerrada"); } catch (er) { fail(er); } };
    $("#view").innerHTML = `
      <div class="grid g4">
        <div class="kpi ${s.today.activos ? "alert" : ""}"><small>Pedidos en curso</small><b>${s.today.activos}</b></div>
        <div class="kpi"><small>Pedidos hoy</small><b>${s.today.n}</b></div>
        <div class="kpi"><small>Ventas hoy</small><b>${eur(s.today.ventas)}</b></div>
        <div class="kpi"><small>Valoración media</small><b>${s.rating ? "★ " + String(s.rating.r).replace(".", ",") : "—"}</b>${s.rating ? `<small>${s.rating.n} opiniones</small>` : ""}</div>
      </div>
      <div class="grid g2" style="margin-top:16px">
        ${steps.length && pending ? `<div class="card"><h2>Primeros pasos (${steps.length - pending}/${steps.length})</h2><div class="steps">${steps.map((x, i) => `<a class="step ${x[0] ? "done" : ""}" href="#/${x[2]}"><span class="n">${x[0] ? "✓" : i + 1}</span><span>${x[1]}</span>${x[0] ? "" : '<span class="go">Ir →</span>'}</a>`).join("")}</div>
          ${can("ajustes") && !c.brands && !c.kitchens ? `<p class="help" style="margin-top:12px">¿Quieres verlo funcionando ya? En <a href="#/ajustes">Ajustes</a> puedes cargar datos de ejemplo.</p>` : ""}</div>` : ""}
        <div class="card"><h2>Ventas de los últimos 7 días</h2>${s.week.length ? `<div class="bars">${s.week.map(d => `<div><em>${eur(d.v).replace(",00", "")}</em><i style="height:${Math.max(3, d.v / max * 100)}%"></i><small>${new Date(d.d + "T12:00:00").toLocaleDateString("es-ES", { weekday: "short", day: "numeric" })}</small></div>`).join("")}</div>` : '<p class="muted">Todavía no hay pedidos.</p>'}</div>
        <div class="card"><h2>Lo más vendido (7 días)</h2>${s.top.length ? `<table class="t"><tbody>${s.top.map(([n, q]) => `<tr><td>${esc(n)}</td><td style="text-align:right"><b>${q}</b></td></tr>`).join("")}</tbody></table>` : '<p class="muted">Aún no hay ventas.</p>'}</div>
        <div class="card"><h2>Tu tienda</h2><p class="muted">${c.kitchens} cocinas · ${c.zones} códigos postales · ${c.brands} marcas · ${c.dishes} platos · ${c.users} usuarios</p><div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn dark" href="../" target="_blank">Ver la web ↗</a>${can("pedidos") ? '<a class="btn ghost" href="#/pedidos">Ver pedidos</a>' : ""}</div></div>
      </div>`;
  };

  // ----- Pedidos
  let oView = "activos", oKitchen = "", oQ = "";
  function orderCard(o) {
    const isMgr = can("pedidos"), i = FLOW.indexOf(o.status);
    const next = o.status !== "cancelado" && i >= 0 && i < FLOW.length - 1 ? FLOW[i + 1] : null;
    const riderOk = !isMgr ? ["en_camino", "entregado"].includes(next) : true;
    const riders = META.riders.filter(r => !r.kitchen_id || r.kitchen_id === o.kitchen_id);
    const maps = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(`${o.address}, ${o.cp} ${o.muni}`);
    return `<div class="oc ${o.status === "nuevo" ? "new" : ""}">
      <div class="oc-h"><b>${o.code}</b><span class="pill st-${o.status}">${ST[o.status]}</span><span class="ago" title="${dmy(o.created_at)}">${ago(o.created_at)}</span></div>
      <div class="who"><b>${esc(o.customer)}</b>${o.customer_id && can("clientes") ? ` <a href="#/clientes/${o.customer_id}" title="Ver ficha del cliente">👤</a>` : ""} · <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a><br><a href="${maps}" target="_blank" rel="noopener">📍 ${esc(o.address)}${o.floor ? ", " + esc(o.floor) : ""} · ${esc(o.cp)} ${esc(o.muni)}</a></div>
      ${o.notes ? `<div class="note">📝 ${esc(o.notes)}</div>` : ""}
      <ul>${o.items.map(l => `<li><b>${l.q}×</b><span>${esc(l.n)} <small class="brand">${esc(l.brand || "")}</small>${l.opts && l.opts.length ? `<small>${l.opts.map(x => esc(x.n)).join(" · ")}</small>` : ""}${l.note ? `<small>📝 ${esc(l.note)}</small>` : ""}</span><span>${eur(l.t)}</span></li>`).join("")}</ul>
      <div class="tot"><span>Total · ${esc(o.pay_label)}${o.change_for ? ` (paga con ${esc(o.change_for)})` : ""}</span><span>${eur(o.total)}</span></div>
      <div class="meta"><span class="pill">🏠 ${esc(o.kname || "Sin cocina")}</span><span class="pill ${o.when_txt === "ya" ? "" : "w"}">${o.when_txt === "ya" ? "⚡ Lo antes posible" : "🕒 Para las " + esc(o.when_txt)}</span>${o.rname ? `<span class="pill b">🛵 ${esc(o.rname)}</span>` : ""}${o.cancel_reason ? `<span class="pill off">Motivo: ${esc(o.cancel_reason)}</span>` : ""}${o.rating ? `<span class="pill ok">★ ${o.rating}</span>` : ""}</div>
      ${o.status !== "entregado" && o.status !== "cancelado" ? `<div class="acts">
        ${next && riderOk ? `<button class="btn sm ${next === "entregado" ? "ok" : ""}" data-st="${o.id}" data-v="${next}">${NEXT_TXT[next]}</button>` : ""}
        ${isMgr ? `<select class="inline-sel" data-rider="${o.id}"><option value="">🛵 Sin repartidor</option>${riders.map(r => `<option value="${r.id}" ${o.rider_id === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select>` : ""}
        ${isMgr ? `<button class="btn ghost sm" data-print="${o.id}" title="Imprimir ticket">🖨️</button><button class="btn danger sm" data-cancel="${o.id}">Cancelar</button>` : ""}
      </div>` : `<div class="acts">${isMgr ? `<button class="btn ghost sm" data-print="${o.id}">🖨️ Ticket</button>` : ""}<span class="muted small">${o.status === "entregado" ? "Entregado a las " + hm(o.delivered_at) : "Cancelado a las " + hm(o.cancelled_at)}</span></div>`}
    </div>`;
  }
  let ORDERS = [];
  async function loadOrders() {
    const qs = new URLSearchParams({ view: oView }); if (oKitchen) qs.set("kitchen", oKitchen); if (oQ) qs.set("q", oQ);
    ORDERS = await api("GET", "/admin/orders?" + qs);
    const box = $("#orders"); if (!box) return;
    box.innerHTML = ORDERS.length ? ORDERS.map(orderCard).join("") : `<div class="empty" style="grid-column:1/-1"><div class="e">🧾</div>${oView === "activos" ? "No hay pedidos en curso. Los nuevos aparecerán aquí solos." : "No hay pedidos en este periodo."}</div>`;
  }
  VIEWS.pedidos = async () => {
    const isMgr = can("pedidos");
    $("#view").innerHTML = `<div class="toolbar"><div class="tabs" id="oTabs">${[["activos", "En curso"], ["hoy", "Hoy"], ["semana", "7 días"], ["todos", "Todos"]].map(([k, n]) => `<button data-v="${k}" class="${oView === k ? "on" : ""}">${n}</button>`).join("")}</div>
      ${isMgr && (!me.kitchen_id || me.is_owner) && META.kitchens.length > 1 ? `<select id="oKit" style="width:auto"><option value="">Todas las cocinas</option>${META.kitchens.map(k => `<option value="${k.id}" ${String(oKitchen) === String(k.id) ? "selected" : ""}>${esc(k.name)}</option>`).join("")}</select>` : ""}
      <input type="search" id="oQ" placeholder="Buscar cliente, teléfono o nº" value="${esc(oQ)}"><span class="grow"></span><span class="muted small">Se actualiza solo</span></div><div class="orders" id="orders"></div>`;
    $("#oTabs").onclick = e => { const b = e.target.closest("button"); if (!b) return; oView = b.dataset.v; $$("#oTabs button").forEach(x => x.classList.toggle("on", x === b)); loadOrders().catch(fail); };
    if ($("#oKit")) $("#oKit").onchange = e => { oKitchen = e.target.value; loadOrders().catch(fail); };
    let qT; $("#oQ").oninput = e => { clearTimeout(qT); qT = setTimeout(() => { oQ = e.target.value.trim(); loadOrders().catch(fail); }, 300); };
    $("#orders").onclick = async e => {
      const b = e.target.closest("button"); if (!b) return;
      try {
        if (b.dataset.st) { b.disabled = true; await api("POST", `/admin/orders/${b.dataset.st}/status`, { status: b.dataset.v }); toast(ST[b.dataset.v]); await loadOrders(); }
        else if (b.dataset.cancel) { const r = await promptBox("Cancelar pedido", "Motivo (lo verá el cliente)", "Ej.: sin stock, cliente no contesta…"); if (r) { await api("POST", `/admin/orders/${b.dataset.cancel}/status`, { status: "cancelado", reason: r }); toast("Pedido cancelado"); await loadOrders(); } }
        else if (b.dataset.print) printTicket(ORDERS.find(o => o.id === +b.dataset.print));
      } catch (er) { fail(er); b.disabled = false; }
    };
    $("#orders").onchange = async e => { const s = e.target.closest("[data-rider]"); if (!s) return; try { await api("POST", `/admin/orders/${s.dataset.rider}/assign`, { rider_id: s.value || null }); toast("Repartidor asignado"); await loadOrders(); } catch (er) { fail(er); } };
    await loadOrders();
  };
  // Ticket de 80 mm con la marca ComidaCerca (va en la bolsa: el cliente ve de dónde viene su pedido)
  const TICKET_WEB = "comidacerca.com";
  let logoSvg = null;
  async function ticketLogo() {
    if (logoSvg !== null) return logoSvg;
    try { const r = await fetch("../marca/logo-negro.svg"); logoSvg = r.ok ? (await r.text()).replace(/<svg /, '<svg class="logo" ') : ""; } catch (e) { logoSvg = ""; }
    return logoSvg;
  }
  ticketLogo();
  async function printTicket(o) {
    if (!o) return;
    const w = window.open("", "_blank", "width=380,height=700"); if (!w) return toast("Permite las ventanas emergentes para imprimir", true);
    const logo = await ticketLogo();
    const brands = [...new Set((o.items || []).map(l => l.brand).filter(Boolean))];
    w.document.write(`<html><head><title>ComidaCerca ${o.code}</title><style>
      @page{margin:0}body{font:13px/1.35 Arial,Helvetica,sans-serif;color:#000;background:#fff;margin:8px auto;width:72mm}
      .c{text-align:center}.logo{display:block;width:62mm;height:auto;margin:4px auto 2px}.tag{font-size:11px;letter-spacing:.5px;text-transform:uppercase}
      .code{font:900 34px/1 Arial,sans-serif;margin:6px 0 2px}.box{border:2px solid #000;border-radius:6px;padding:4px 6px;margin:6px 0}
      .inv{background:#000;color:#fff;font-weight:900;padding:3px 6px;text-align:center;letter-spacing:1px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      hr{border:0;border-top:1px dashed #000;margin:7px 0}table{width:100%;border-collapse:collapse}td{vertical-align:top;padding:1px 0}.r{text-align:right;white-space:nowrap}
      .q{font-weight:900;width:26px}small{font-size:11px}.tot td{font-size:17px;font-weight:900;padding-top:3px}.big{font-size:15px;font-weight:700}.cli{font-size:16px;font-weight:700;line-height:1.3}.cli .cn{font-size:19px;font-weight:900}
    </style></head><body>
      <div class="c">${logo || '<div class="code">ComidaCerca</div>'}<div class="tag">Pedido online · ${esc(TICKET_WEB)}</div></div>
      <div class="inv" style="margin-top:6px">PEDIDO COMIDACERCA</div>
      <div class="c"><div class="code">${esc(o.code)}</div><div>${dmy(o.created_at)}${o.kname ? " · " + esc(o.kname) : ""}</div>
      ${brands.length ? `<div class="big">${brands.map(esc).join(" + ")}</div>` : ""}</div>
      <div class="box c big">${o.when_txt === "ya" ? "⚡ LO ANTES POSIBLE" : "🕒 PARA LAS " + esc(o.when_txt)}</div>
      <div class="cli"><div class="cn">${esc(o.customer)}</div><div>${esc(o.phone)}</div><div>${esc(o.address)}${o.floor ? ", " + esc(o.floor) : ""}</div><div>${esc(o.cp)} ${esc(o.muni)}</div></div>
      ${o.notes ? `<div class="box"><b>Nota del cliente:</b> ${esc(o.notes)}</div>` : ""}<hr>
      <table>${(o.items || []).map(l => `<tr><td class="q">${l.q}×</td><td><b>${esc(l.n)}</b>${l.opts && l.opts.length ? "<br><small>" + l.opts.map(x => esc(x.n)).join(", ") + "</small>" : ""}${l.note ? "<br><small>* " + esc(l.note) + "</small>" : ""}</td><td class="r">${eur(l.t)}</td></tr>`).join("")}</table><hr>
      <table><tr><td>Productos</td><td class="r">${eur(o.subtotal)}</td></tr><tr><td>Envío</td><td class="r">${+o.delivery ? eur(o.delivery) : "Gratis"}</td></tr><tr><td>Gastos de gestión</td><td class="r">${eur(o.service)}</td></tr>${+o.discount ? `<tr><td>Descuento${o.coupon ? " (" + esc(o.coupon) + ")" : ""}</td><td class="r">-${eur(o.discount)}</td></tr>` : ""}${+o.tip ? `<tr><td>Propina</td><td class="r">${eur(o.tip)}</td></tr>` : ""}<tr class="tot"><td>TOTAL</td><td class="r">${eur(o.total)}</td></tr></table>
      <div class="inv" style="margin-top:6px">COBRAR AL ENTREGAR · ${esc(String(o.pay_label || "").toUpperCase())}</div>${o.change_for ? `<div class="c big">Paga con ${esc(o.change_for)} €</div>` : ""}
      <hr><div class="c"><b>¡Gracias por pedir en ComidaCerca!</b><br>Tu comida favorita, cerca de ti.<br>Vuelve a pedir en <b>${esc(TICKET_WEB)}</b></div>
      <script>window.onload=function(){setTimeout(function(){window.print()},150)}<\/script></body></html>`);
    w.document.close();
  }
  // Aviso de pedidos nuevos (sonido + contador)
  let audioCtx;
  function beep() { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); [0, 0.25].forEach(t => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination); g.gain.setValueAtTime(0.25, audioCtx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + t + 0.2); o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.22); }); } catch (e) {} }
  async function pollOrders() {
    if (!me) return;
    try {
      const list = await api("GET", "/admin/orders?view=activos");
      const nuevos = list.filter(o => o.status === "nuevo" || (!can("pedidos") && o.status === "listo"));
      const ids = new Set(list.map(o => o.id));
      if (lastIds && list.some(o => !lastIds.has(o.id))) { beep(); toast("🔔 ¡Pedido nuevo!"); }
      lastIds = ids;
      const nb = $("#navNew"); if (nb) { nb.textContent = nuevos.length; nb.hidden = !nuevos.length; }
      document.title = (nuevos.length ? `(${nuevos.length}) ` : "") + $("#title").textContent + " · ComidaCerca";
      if ((location.hash.split("/")[1] || "") === "pedidos" && $("#modal").hidden && !document.activeElement.matches("select,input")) await loadOrders();
    } catch (e) {}
  }

  // ----- Carta
  const catOpts = () => META.cats.map(c => [c.id, c.name]);
  const BRAND_F = () => [
    [{ k: "name", l: "Nombre de la marca", req: true, max: 120, ph: "Ej.: Smash & Co." }, { k: "tipo", l: "Tipo de cocina", max: 120, ph: "Ej.: Hamburguesas · Americana" }],
    { k: "cover", l: "Foto de portada", t: "image", help: "Horizontal, se recorta a 16:9." },
    { k: "cats", l: "Categorías", t: "multi", opts: catOpts(), help: "Para el filtro de la portada." },
    [{ k: "envio", l: "Coste de envío (€)", t: "money" }, { k: "minimo", l: "Pedido mínimo (€)", t: "money" }, { k: "color", l: "Color", t: "color" }],
    [{ k: "t_min", l: "Tiempo mín. (min)", t: "int" }, { k: "t_max", l: "Tiempo máx. (min)", t: "int" }, { k: "sort", l: "Orden", t: "int", help: "Menor sale antes" }],
    { k: "promo", l: "Etiqueta de oferta", max: 80, ph: "Ej.: Envío gratis, 2x1 los martes" },
    [{ k: "featured", l: "Destacada", t: "bool" }, { k: "active", l: "Visible en la web", t: "bool" }]
  ];
  const DISH_F = () => [
    [{ k: "name", l: "Nombre del plato", req: true, max: 120 }, { k: "section", l: "Sección de la carta", req: true, max: 80, ph: "Ej.: Hamburguesas, Bebidas" }],
    { k: "descr", l: "Descripción", t: "textarea", max: 2000, ph: "Ingredientes y lo que lo hace especial" },
    { k: "image", l: "Foto", t: "image" },
    [{ k: "price", l: "Precio (€)", t: "money", req: true }, { k: "tag", l: "Etiqueta", max: 40, ph: "Vegano, Picante, Nuevo…" }, { k: "sort", l: "Orden", t: "int" }],
    { k: "options", l: "Opciones y extras", t: "options" },
    [{ k: "popular", l: "Popular (sale en «Lo más pedido»)", t: "bool" }, { k: "active", l: "Disponible", t: "bool" }]
  ];
  async function editBrand(b) {
    form({ title: b ? "Editar marca" : "Nueva marca", fields: BRAND_F(), data: b || { active: 1, t_min: 25, t_max: 35, color: "#1d1a17", minimo: 10 }, wide: true,
      onSave: async v => { if (b) await api("PUT", "/admin/e/brands/" + b.id, v); else { const r = await api("POST", "/admin/e/brands", v); location.hash = "#/carta/" + r.id; } await refreshMeta(); if (b) route(); },
      onDelete: b ? async () => { await api("DELETE", "/admin/e/brands/" + b.id); closeModal(); await refreshMeta(); location.hash = "#/carta"; } : null });
  }
  VIEWS.carta = async arg => {
    if (arg) return brandView(+arg);
    const list = await api("GET", "/admin/e/brands");
    $("#barR").innerHTML = '<button class="btn" id="newB">+ Nueva marca</button>';
    $("#newB").onclick = () => editBrand(null);
    if (!META.cats.length) toast("Consejo: crea antes alguna categoría para poder asignarla", false);
    $("#view").innerHTML = list.length ? `<p class="muted" style="margin-top:0">Cada marca es un «restaurante» de la web. Toca una para ver y editar sus platos.</p><div class="brands">${list.map(b => `<div class="bc" data-id="${b.id}"><div class="im" style="${b.cover ? `background-image:url('${esc(src(b.cover))}')` : ""}"></div><div class="bd"><span class="mono" style="background:${esc(b.color)}">${esc(mono(b.name))}</span><div><b>${esc(b.name)}</b><small>${esc(b.tipo || "")}</small></div><span style="margin-left:auto">${pillOn(b.active)}</span></div></div>`).join("")}</div>`
      : `<div class="empty"><div class="e">🍔</div><b>Todavía no hay marcas</b><p>Una marca es cada restaurante que verán tus clientes (por ejemplo, una hamburguesería y una pizzería que salen de la misma cocina).</p><button class="btn" onclick="document.getElementById('newB').click()">Crear la primera marca</button></div>`;
    $$(".bc").forEach(el => (el.onclick = () => (location.hash = "#/carta/" + el.dataset.id)));
  };
  async function brandView(id) {
    const [brands, dishes] = await Promise.all([api("GET", "/admin/e/brands"), api("GET", "/admin/e/dishes?brand_id=" + id)]);
    const b = brands.find(x => x.id === id); if (!b) { location.hash = "#/carta"; return; }
    $("#title").textContent = b.name;
    $("#barR").innerHTML = '<button class="btn ghost" id="editB">Editar marca</button><button class="btn" id="newD">+ Nuevo plato</button>';
    $("#editB").onclick = () => editBrand(b);
    const editDish = d => form({ title: d ? "Editar plato" : "Nuevo plato", fields: DISH_F(), wide: true, data: d || { active: 1, section: dishes.length ? dishes[dishes.length - 1].section : "", options: "[]" },
      onSave: async v => { v.brand_id = id; if (d) await api("PUT", "/admin/e/dishes/" + d.id, v); else await api("POST", "/admin/e/dishes", v); brandView(id); },
      onDelete: d ? async () => { await api("DELETE", "/admin/e/dishes/" + d.id); closeModal(); brandView(id); } : null });
    $("#newD").onclick = () => editDish(null);
    const secs = [...new Set(dishes.map(d => d.section))];
    $("#view").innerHTML = `<div class="crumb"><a href="#/carta">← Carta</a> / ${esc(b.name)} ${pillOn(b.active)}</div>
      ${dishes.length ? secs.map(s => `<h3 style="margin:18px 0 8px">${esc(s)}</h3><table class="t"><thead><tr><th></th><th>Plato</th><th class="hide-s">Opciones</th><th>Precio</th><th>Estado</th><th></th></tr></thead><tbody>${dishes.filter(d => d.section === s).map(d => { let og = []; try { og = JSON.parse(d.options || "[]"); } catch (e) {} return `<tr class="click" data-id="${d.id}"><td><img class="thumb" src="${esc(src(d.image))}" alt="" onerror="this.style.visibility='hidden'"></td><td><b>${esc(d.name)}</b>${d.popular ? ' <span class="pill w">Popular</span>' : ""}${d.tag ? ` <span class="pill r">${esc(d.tag)}</span>` : ""}<br><small class="muted">${esc((d.descr || "").slice(0, 80))}</small></td><td class="hide-s muted small">${og.map(g => esc(g.t)).join(", ") || "—"}</td><td><b>${eur(d.price)}</b></td><td><label class="sw" data-stop><input type="checkbox" data-av="${d.id}" ${d.active ? "checked" : ""}></label></td><td class="acts">›</td></tr>`; }).join("")}</tbody></table>`).join("")
      : `<div class="empty"><div class="e">🍽️</div><b>Esta marca aún no tiene platos</b><p>Añade el primero con su foto, precio y opciones. Una marca sin platos no se muestra en la web.</p><button class="btn" id="newD2">+ Añadir plato</button></div>`}`;
    if ($("#newD2")) $("#newD2").onclick = () => editDish(null);
    $$("tr.click").forEach(tr => (tr.onclick = e => { if (e.target.closest("[data-stop]")) return; editDish(dishes.find(d => d.id === +tr.dataset.id)); }));
    $$("[data-av]").forEach(i => (i.onchange = async () => { try { await api("PUT", "/admin/e/dishes/" + i.dataset.av, { active: i.checked }); toast(i.checked ? "Disponible" : "Agotado / oculto"); } catch (e) { fail(e); i.checked = !i.checked; } }));
  }

  // ----- Tablas simples (categorías, cocinas, ofertas, cupones)
  async function simpleList({ ent, cols, fields, empty, newTxt, defaults = {}, after, row }) {
    const list = await api("GET", "/admin/e/" + ent);
    const open = it => form({ title: it ? "Editar" : newTxt, fields: fields(), data: it || defaults,
      onSave: async v => { if (it) await api("PUT", `/admin/e/${ent}/${it.id}`, v); else await api("POST", "/admin/e/" + ent, v); if (after) await after(); route(); },
      onDelete: it ? async () => { await api("DELETE", `/admin/e/${ent}/${it.id}`); closeModal(); if (after) await after(); route(); } : null });
    $("#barR").innerHTML = `<button class="btn" id="newX">+ ${newTxt}</button>`; $("#newX").onclick = () => open(null);
    const html = list.length ? `<table class="t"><thead><tr>${cols.map(c => `<th class="${c.cls || ""}">${c.h}</th>`).join("")}<th></th></tr></thead><tbody>${list.map(it => `<tr class="click" data-id="${it.id}">${cols.map(c => `<td class="${c.cls || ""}">${c.v(it)}</td>`).join("")}<td class="acts">›</td></tr>`).join("")}</tbody></table>`
      : `<div class="empty"><div class="e">${empty[0]}</div><b>${empty[1]}</b><p>${empty[2]}</p></div>`;
    return { html, bind: () => $$("tr.click").forEach(tr => (tr.onclick = () => open(list.find(x => x.id === +tr.dataset.id)))), list, open };
  }
  VIEWS.categorias = async () => {
    const s = await simpleList({ ent: "categories", newTxt: "Nueva categoría", defaults: { active: 1 }, after: refreshMeta,
      cols: [{ h: "", v: c => `<img class="thumb" src="${esc(src(c.image))}" alt="" onerror="this.style.visibility='hidden'">` }, { h: "Nombre", v: c => `<b>${esc(c.name)}</b>` }, { h: "Orden", v: c => c.sort, cls: "hide-s" }, { h: "Estado", v: c => pillOn(c.active) }],
      fields: () => [{ k: "name", l: "Nombre", req: true, max: 80, ph: "Ej.: Pizza" }, { k: "image", l: "Foto (redonda en la web)", t: "image" }, [{ k: "sort", l: "Orden", t: "int" }, { k: "active", l: "Visible", t: "bool" }]],
      empty: ["🏷️", "Sin categorías", "Las categorías salen en círculos en la portada (Pizza, Hamburguesas, Postres…) y sirven para filtrar marcas."] });
    $("#view").innerHTML = s.html; s.bind();
  };
  const parseLL = t => { const m = /(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.exec(t) || /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(t) || /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(t); return m ? [+m[1], +m[2]] : null; };
  VIEWS.cocinas = async () => {
    const s = await simpleList({ ent: "kitchens", newTxt: "Nueva cocina", defaults: { active: 1 }, after: refreshMeta,
      cols: [{ h: "Cocina", v: k => `<b>${esc(k.name)}</b><br><small class="muted">${esc(k.address || "")}</small>` }, { h: "Teléfono", v: k => esc(k.phone || "—"), cls: "hide-s" }, { h: "Ubicación", v: k => k.lat != null ? `<a href="https://www.google.com/maps?q=${k.lat},${k.lon}" target="_blank" onclick="event.stopPropagation()">Ver mapa ↗</a>` : '<span class="pill w">Sin ubicación</span>' }, { h: "Estado", v: k => pillOn(k.active) }],
      fields: () => [{ k: "name", l: "Nombre", req: true, max: 120, ph: "Ej.: Cocina Centro" }, { k: "address", l: "Dirección", max: 255 }, { k: "phone", l: "Teléfono", max: 30 },
        { k: "ll", l: "Ubicación", help: "Pega aquí el enlace de Google Maps o las coordenadas (40.4168, -3.7038) y se rellenan solas.", ph: "Pega enlace o coordenadas" },
        [{ k: "lat", l: "Latitud", t: "num" }, { k: "lon", l: "Longitud", t: "num" }], { k: "active", l: "Activa (recibe pedidos)", t: "bool" }],
      empty: ["🏠", "Sin cocinas", "Crea cada cocina desde la que se preparan pedidos. Pon su ubicación para que cada código postal vaya a la más cercana."] });
    $("#view").innerHTML = `<p class="muted" style="margin-top:0">Cada pedido va a la cocina que tenga asignado su código postal (en <a href="#/zonas">Zonas de reparto</a>).</p>` + s.html; s.bind();
    document.addEventListener("input", function h(e) { if (e.target.id !== "f_ll") return; const ll = parseLL(e.target.value); if (ll) { $("#f_lat").value = ll[0]; $("#f_lon").value = ll[1]; toast("📍 Ubicación detectada"); } }, { once: false });
  };
  VIEWS.zonas = async () => {
    const zones = await api("GET", "/admin/zones");
    const kOpts = META.kitchens.map(k => `<option value="${k.id}">${esc(k.name)}</option>`).join("");
    $("#barR").innerHTML = '<button class="btn" id="addZ">+ Añadir códigos postales</button>';
    const noK = zones.filter(z => !z.kitchen_id).length;
    function zHint(z) { const r = z.near_km != null ? `${String(z.near_km).replace(".", ",")} km · ${esc(z.near_k)}` : "sin ubicación"; return z.envio == null ? (z.radio != null ? "📏 por radio · " + r : "precio de la marca") : "📌 precio fijo · " + r; }
    $("#view").innerHTML = `<p class="muted" style="margin-top:0">📏 El envío se cobra por radio: distancia en línea recta a la cocina más cercana, con los tramos de <a href="#/ajustes">Ajustes → Envío por distancia</a>. Si escribes un precio en «Envío €», ese CP cobra ese precio fijo; déjalo vacío para que vuelva al precio por radio.</p>${!META.kitchens.length ? '<div class="card" style="margin-bottom:14px">⚠️ Primero <a href="#/cocinas">crea una cocina</a>: cada código postal necesita una cocina asignada para recibir pedidos.</div>' : ""}
      ${noK ? `<div class="card" style="margin-bottom:14px;background:var(--warn2);border-color:#f3dca5">⚠️ ${noK} códigos postales no tienen cocina: los clientes de esas zonas no pueden pedir.</div>` : ""}
      <div class="toolbar"><input type="search" id="zq" placeholder="Buscar CP o municipio"><span class="grow"></span><span class="muted small">${zones.length} códigos postales</span>
      ${zones.length ? '<button class="btn ghost sm" id="zRad" title="Quita el precio fijo de los CP marcados: pasan a cobrar según la distancia a la cocina más cercana">📏 Precio por radio a los marcados</button>' : ""}
      ${zones.length && META.kitchens.length ? `<select id="zAll" style="width:auto"><option value="">Asignar todos los marcados a…</option>${kOpts}</select>` : ""}</div>
      ${zones.length ? `<table class="t"><thead><tr><th><input type="checkbox" id="zChk" style="width:auto"></th><th>CP</th><th>Municipio</th><th>Cocina</th><th>Envío €</th><th class="hide-s">Activo</th><th></th></tr></thead><tbody>${zones.map(z => `<tr data-cp="${esc(z.cp)}"><td><input type="checkbox" class="zc" style="width:auto"></td><td><b>${esc(z.cp)}</b></td><td>${esc(z.muni || "")}</td><td><select class="inline-sel" data-k><option value="">— Sin cocina —</option>${META.kitchens.map(k => `<option value="${k.id}" ${z.kitchen_id === k.id ? "selected" : ""}>${esc(k.name)}</option>`).join("")}</select></td><td><input type="number" step="0.01" min="0" class="inline-sel" data-e style="width:80px" placeholder="${z.radio != null ? String(z.radio).replace(".", ",") : "Marca"}" title="${z.radio != null ? "Vacío = precio por radio (" + eur(z.radio) + ")" : "Vacío = el envío de la marca"}" value="${z.envio == null ? "" : esc(z.envio)}"><br><small class="muted" data-eh>${zHint(z)}</small></td><td class="hide-s"><label class="sw"><input type="checkbox" data-a ${z.active ? "checked" : ""}></label></td><td class="acts"><button class="icon" data-del title="Quitar">🗑</button></td></tr>`).join("")}</tbody></table>`
      : `<div class="empty"><div class="e">📍</div><b>Aún no repartes en ningún código postal</b><p>Añade los códigos postales donde quieres repartir y asígnales una cocina.</p></div>`}`;
    const save = async tr => { const z = zones.find(x => x.cp === tr.dataset.cp); await api("PUT", "/admin/zones/" + z.cp, { muni: z.muni, lat: z.lat, lon: z.lon, kitchen_id: $("[data-k]", tr).value || null, active: $("[data-a]", tr).checked, envio: $("[data-e]", tr).value === "" ? null : $("[data-e]", tr).value }); z.kitchen_id = +$("[data-k]", tr).value || null; z.envio = $("[data-e]", tr).value === "" ? null : +$("[data-e]", tr).value; $("[data-eh]", tr).innerHTML = zHint(z); };
    $("#view").onchange = async e => {
      const tr = e.target.closest("tr[data-cp]");
      try {
        if (e.target.id === "zChk") { $$(".zc").forEach(c => { if (c.closest("tr").style.display !== "none") c.checked = e.target.checked; }); return; }
        if (e.target.id === "zAll" && e.target.value) { const trs = $$(".zc:checked").map(c => c.closest("tr")); if (!trs.length) { toast("Marca primero algún código postal", true); e.target.value = ""; return; } for (const t of trs) { $("[data-k]", t).value = e.target.value; await save(t); } toast(`✅ ${trs.length} códigos asignados`); e.target.value = ""; return; }
        if (tr && (e.target.matches("[data-k]") || e.target.matches("[data-a]") || e.target.matches("[data-e]"))) { await save(tr); toast("Guardado"); }
      } catch (er) { fail(er); }
    };
    $("#view").onclick = async e => {
      if (e.target.id === "zRad") { const trs = $$(".zc:checked").map(c => c.closest("tr")).filter(t => $("[data-e]", t).value !== ""); if (!trs.length) { toast("Marca algún código postal con precio fijo", true); return; } if (!(await confirmBox(`${trs.length} códigos postales dejarán su precio fijo y cobrarán por radio (distancia a la cocina más cercana).`, "Usar precio por radio"))) return; try { for (const t of trs) { $("[data-e]", t).value = ""; await save(t); } toast(`✅ ${trs.length} códigos con precio por radio`); } catch (er) { fail(er); } return; }
      const b = e.target.closest("[data-del]"); if (!b) return; const cp = b.closest("tr").dataset.cp; if (await confirmBox(`¿Dejar de repartir en ${cp}?`, "Quitar")) { try { await api("DELETE", "/admin/zones/" + cp); route(); } catch (er) { fail(er); } } };
    if ($("#zq")) $("#zq").oninput = e => { const v = e.target.value.toLowerCase(); $$("tr[data-cp]").forEach(tr => (tr.style.display = tr.textContent.toLowerCase().includes(v) ? "" : "none")); };
    $("#addZ").onclick = () => {
      const c = modal(`<div class="mh"><h2>Añadir códigos postales</h2><button class="icon" data-close>✕</button></div><div class="mb">
        <label>Uno por línea: código postal y, si quieres, el municipio<textarea id="zt" rows="8" placeholder="28001, Madrid&#10;28002, Madrid&#10;28922, Alcorcón"></textarea></label>
        <label>Asignar a la cocina<select id="zk"><option value="">— Elegir después —</option>${kOpts}</select></label>
        <div class="card" style="background:var(--soft)"><b>¿Repartes en Madrid?</b><p class="help" style="margin:4px 0 8px">Carga de golpe 91 códigos postales de Madrid y alrededores (con su municipio y su ubicación). Si no eliges cocina, cada uno se asigna a la cocina con ubicación más cercana.</p><button class="btn ghost sm" id="zMad">Cargar los 91 CP de Madrid</button></div>
        <div class="err" id="zErr"></div></div><div class="mf"><button class="btn ghost" data-close>Cancelar</button><button class="btn" id="zOk">Añadir</button></div>`);
      $("#zOk", c).onclick = async () => { try { const r = await api("POST", "/admin/zones/bulk", { text: $("#zt").value, kitchen_id: $("#zk").value || null }); closeModal(); toast(`✅ ${r.n} códigos añadidos`); route(); } catch (e) { $("#zErr").textContent = e.message; } };
      $("#zMad", c).onclick = async () => { try { const r = await api("POST", "/admin/zones/madrid", { kitchen_id: $("#zk").value || null }); closeModal(); toast(`✅ ${r.n} códigos de Madrid cargados`); route(); } catch (e) { $("#zErr").textContent = e.message; } };
    };
  };
  VIEWS.ofertas = async () => {
    const brandOpts = [["", "— Ninguna (solo informativa) —"], ...META.brands.map(b => [b.id, b.name])];
    const p = await simpleList({ ent: "promos", newTxt: "Nueva oferta", defaults: { active: 1, color: "#e8452c" },
      cols: [{ h: "", v: x => `<img class="thumb" src="${esc(src(x.image))}" alt="" onerror="this.style.visibility='hidden'">` }, { h: "Oferta", v: x => `<b>${esc(x.title)}</b><br><small class="muted">${esc(x.subtitle || "")}</small>` }, { h: "Estado", v: x => pillOn(x.active) }],
      fields: () => [{ k: "title", l: "Título", req: true, max: 80, ph: "Ej.: 2x1 en pizzas" }, { k: "subtitle", l: "Texto", max: 140, ph: "Ej.: Todos los martes" }, { k: "image", l: "Foto (horizontal)", t: "image" },
        [{ k: "brand_id", l: "Al tocarla abre la marca", t: "select", opts: brandOpts }, { k: "color", l: "Color de la etiqueta", t: "color" }], [{ k: "sort", l: "Orden", t: "int" }, { k: "active", l: "Visible", t: "bool" }]],
      empty: ["🎁", "Sin ofertas", "Las ofertas salen como banners con foto en la portada de la web."] });
    const pHtml = p.html, pBind = p.bind;
    const cu = await simpleList({ ent: "coupons", newTxt: "Nuevo cupón", defaults: { active: 1, kind: "fijo" },
      cols: [{ h: "Código", v: x => `<b>${esc(x.code)}</b>` }, { h: "Descuento", v: x => x.kind === "pct" ? `${+x.value} %` : eur(x.value) }, { h: "Mínimo", v: x => eur(x.min), cls: "hide-s" }, { h: "Usos", v: x => `${x.uses}${x.max_uses != null ? " / " + x.max_uses : ""}${+x.una_vez ? " · 1 por cliente" : ""}`, cls: "hide-s" }, { h: "Estado", v: x => pillOn(x.active) }],
      fields: () => [[{ k: "code", l: "Código", req: true, max: 30, ph: "BIENVENIDA" }, { k: "kind", l: "Tipo", t: "select", opts: [["fijo", "Euros fijos"], ["pct", "Porcentaje"]] }],
        [{ k: "value", l: "Valor (€ o %)", t: "money", req: true }, { k: "min", l: "Pedido mínimo (€)", t: "money" }], [{ k: "max_uses", l: "Usos máximos", t: "int", null: true, help: "Vacío = sin límite" }, { k: "expires", l: "Caduca el", t: "date" }], { k: "una_vez", l: "Solo una vez por cliente", t: "bool" }, { k: "active", l: "Activo", t: "bool" }],
      empty: ["🏷️", "Sin cupones", "Crea códigos de descuento para tus clientes."] });
    $("#barR").innerHTML = '<button class="btn ghost" id="nP">+ Oferta</button><button class="btn" id="nC">+ Cupón</button>';
    $("#nP").onclick = () => p.open(null); $("#nC").onclick = () => cu.open(null);
    const pr = await api("GET", "/admin/premios"), ps = pr._stats || {}, cnt = o => (ps.cupones || []).find(x => x.origin === o) || { n: 0, usados: 0 };
    const premHtml = `<h2 style="margin-bottom:10px">Premios para clientes</h2><form id="premF" class="grid" novalidate>
      <div class="card"><h2>⭐ Tarjeta de sellos</h2><div class="mb" style="padding:0">
        <label class="sw"><input type="checkbox" name="fid_on" ${pr.fid_on === "1" ? "checked" : ""}>Activa</label>
        <p class="help" style="margin:-6px 0 4px">Cada pedido entregado que el cliente valora con 5 estrellas es un sello. Al completar la tarjeta recibe un cupón personal de un solo uso.</p>
        <div class="frow"><label>Pedidos con 5 ⭐<input name="fid_n" type="number" min="1" max="100" value="${esc(pr.fid_n)}"></label><label>Valor del premio (€)<input name="fid_valor" type="number" step="0.01" min="0" value="${esc(pr.fid_valor)}"></label></div>
        <label>Nombre del premio<input name="fid_txt" maxlength="60" value="${esc(pr.fid_txt)}"></label>
        <p class="help">Entregados: ${cnt("fidelidad").n} · usados: ${+cnt("fidelidad").usados || 0}</p>
      </div></div>
      <div class="card"><h2>🍟 Invita a un amigo</h2><div class="mb" style="padding:0">
        <label class="sw"><input type="checkbox" name="ref_on" ${pr.ref_on === "1" ? "checked" : ""}>Activo</label>
        <p class="help" style="margin:-6px 0 4px">Cada cliente tiene su enlace. El amigo recibe un regalo para su primer pedido; quien invita gana su premio cuando el amigo recibe ese pedido (no vale con su mismo teléfono).</p>
        <div class="frow"><label>Regalo para el amigo (€)<input name="ref_amigo" type="number" step="0.01" min="0" value="${esc(pr.ref_amigo)}"></label><label>Pedido mínimo del amigo (€)<input name="ref_amigo_min" type="number" step="0.01" min="0" value="${esc(pr.ref_amigo_min)}"></label></div>
        <div class="frow"><label>Premio para quien invita (€)<input name="ref_valor" type="number" step="0.01" min="0" value="${esc(pr.ref_valor)}"></label><label>Máx. premios por cliente al mes<input name="ref_max_mes" type="number" min="1" value="${esc(pr.ref_max_mes)}"></label></div>
        <label>Nombre del premio<input name="ref_txt" maxlength="60" value="${esc(pr.ref_txt)}"></label>
        <p class="help">Clientes: ${ps.clientes || 0} · invitados: ${ps.invitados || 0} · amigos que ya pidieron: ${ps.amigos_pidieron || 0} · regalos de bienvenida usados: ${+cnt("bienvenida").usados || 0} de ${cnt("bienvenida").n} · premios entregados: ${cnt("amigo").n}</p>
      </div></div>
      <div class="card"><div class="mb" style="padding:0"><div class="frow"><label>Los premios valen (días)<input name="premio_dias" type="number" min="1" max="730" value="${esc(pr.premio_dias)}"></label></div></div></div>
      <div><button class="btn">Guardar premios</button> <span class="err" id="prErr"></span></div></form>`;
    $("#view").innerHTML = `${premHtml}<h2 style="margin:28px 0 10px">Ofertas de la portada</h2>${pHtml}<h2 style="margin:28px 0 10px">Cupones de descuento</h2><div id="cuBox">${cu.html}</div>`;
    $("#premF").onsubmit = async e => {
      e.preventDefault(); const f = e.target, v = {};
      ["fid_n", "fid_valor", "fid_txt", "ref_amigo", "ref_amigo_min", "ref_valor", "ref_max_mes", "ref_txt", "premio_dias"].forEach(k => (v[k] = f[k].value)); v.fid_on = f.fid_on.checked; v.ref_on = f.ref_on.checked;
      try { await api("PUT", "/admin/premios", v); $("#prErr").textContent = ""; toast("✅ Premios guardados"); } catch (er) { $("#prErr").textContent = er.message; }
    };
    pBind();
    // los dos listados comparten clase: se vuelve a enlazar cada uno con su lista
    $$("#cuBox tr.click").forEach(tr => (tr.onclick = () => cu.open(cu.list.find(x => x.id === +tr.dataset.id))));
    $$("tr.click").filter(tr => !tr.closest("#cuBox")).forEach(tr => (tr.onclick = () => p.open(p.list.find(x => x.id === +tr.dataset.id))));
  };

  // ----- Usuarios
  // ----- Clientes (perfiles)
  let cQ = "", cF = "", cSort = "recientes";
  const ORIG = { fidelidad: "⭐ Fidelidad", amigo: "🍟 Por invitar", bienvenida: "🎁 Bienvenida", regalo: "💝 Regalo del local" };
  const telTxt = t => t ? String(t).replace(/^\+34/, "") : "";
  VIEWS.clientes = async arg => { if (arg) return clientView(parseInt(arg)); return clientList(); };
  async function clientList() {
    $("#view").innerHTML = `<div class="grid g4" id="cTot"></div>
      <div class="toolbar" style="margin-top:16px"><input type="search" id="cQ" placeholder="Buscar nombre, móvil, correo o código" value="${esc(cQ)}">
        <select id="cF" style="width:auto">${[["", "Todos"], ["con", "Con pedidos"], ["sin", "Sin pedidos"], ["promo", "Aceptan ofertas"], ["off", "Desactivados"]].map(([k, n]) => `<option value="${k}" ${cF === k ? "selected" : ""}>${n}</option>`).join("")}</select>
        <select id="cSort" style="width:auto">${[["recientes", "Más nuevos"], ["ultimo", "Último pedido"], ["pedidos", "Más pedidos"], ["gastado", "Más gastado"], ["nombre", "Nombre"]].map(([k, n]) => `<option value="${k}" ${cSort === k ? "selected" : ""}>${n}</option>`).join("")}</select>
        <span class="grow"></span><span class="muted small" id="cN"></span></div><div id="cList"><p class="muted">Cargando…</p></div>`;
    const load = async () => {
      const r = await api("GET", "/admin/customers?" + new URLSearchParams({ q: cQ, f: cF, sort: cSort }));
      const t = r.totales;
      $("#cTot").innerHTML = `<div class="kpi"><small>Clientes con cuenta</small><b>${t.clientes}</b><small>${t.nuevos30} nuevos en 30 días</small></div>
        <div class="kpi"><small>Han comprado</small><b>${t.compran}</b><small>${t.clientes ? Math.round(t.compran / t.clientes * 100) : 0} % de las cuentas</small></div>
        <div class="kpi"><small>Ticket medio</small><b>${eur(t.ticket)}</b><small>pedidos entregados con cuenta</small></div>
        <div class="kpi"><small>Aceptan ofertas</small><b>${t.promo}</b><small>${t.desactivados} desactivados</small></div>`;
      $("#cN").textContent = r.clientes.length + (r.clientes.length === 500 ? "+ (afina la búsqueda)" : "") + " clientes";
      $("#cList").innerHTML = r.clientes.length ? `<table class="t"><thead><tr><th>Cliente</th><th class="hide-s">Contacto</th><th>Pedidos</th><th>Gastado</th><th class="hide-s">Último pedido</th><th class="hide-s">Alta</th></tr></thead><tbody>
        ${r.clientes.map(c => `<tr class="click" data-id="${c.id}"><td><b>${esc(c.name || "Sin nombre")}</b> ${c.active ? "" : '<span class="pill off">Desactivado</span>'}${c.has_note ? ' <span title="Tiene notas">📝</span>' : ""}${c.promo_ok ? ' <span title="Acepta ofertas">📣</span>' : ""}</td>
          <td class="hide-s small">${c.phone ? "📱 " + esc(telTxt(c.phone)) : ""}${c.phone && c.email ? "<br>" : ""}${c.email ? "✉️ " + esc(c.email) : ""}</td>
          <td><b>${c.n}</b>${c.n !== c.ent ? ` <small class="muted">(${c.ent} entr.)</small>` : ""}</td><td>${eur(c.gastado)}</td>
          <td class="hide-s">${c.ultimo ? ago(c.ultimo) : '<span class="muted">—</span>'}</td><td class="hide-s small">${dmy(c.created_at)}</td></tr>`).join("")}</tbody></table>`
        : `<div class="empty"><div class="e">🙋</div>${cQ || cF ? "No hay clientes con ese filtro." : "Aún no hay clientes con cuenta. Aparecerán aquí cuando se registren en la web."}</div>`;
    };
    let qT; $("#cQ").oninput = e => { clearTimeout(qT); qT = setTimeout(() => { cQ = e.target.value.trim(); load().catch(fail); }, 300); };
    $("#cF").onchange = e => { cF = e.target.value; load().catch(fail); };
    $("#cSort").onchange = e => { cSort = e.target.value; load().catch(fail); };
    $("#cList").onclick = e => { const tr = e.target.closest("tr[data-id]"); if (tr) location.hash = "#/clientes/" + tr.dataset.id; };
    await load();
  }
  async function clientView(id) {
    const D = await api("GET", "/admin/customers/" + id), c = D.cliente, s = D.resumen;
    $("#title").textContent = c.nombre || "Cliente"; document.title = (c.nombre || "Cliente") + " · ComidaCerca";
    $("#barR").innerHTML = `<a class="btn ghost sm" href="#/clientes">← Clientes</a>`;
    const ordRow = o => `<details class="card" style="padding:10px 14px;margin-bottom:8px"><summary style="cursor:pointer;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>${esc(o.code)}</b><span class="pill st-${o.status}">${ST[o.status] || o.status}</span><span class="muted small">${dmy(o.created_at)}${o.cocina ? " · " + esc(o.cocina) : ""}</span>${o.rating ? `<span class="small">${"★".repeat(o.rating)}</span>` : ""}<span style="margin-left:auto"><b>${eur(o.total)}</b></span></summary>
      <div class="small" style="margin-top:8px"><ul style="margin:0 0 6px;padding-left:18px">${o.lines.map(l => `<li>${l.q}× ${esc(l.n)} <span class="muted">${esc(l.brand)}</span>${l.opts.length ? ` <span class="muted">(${l.opts.map(x => esc(x.n)).join(", ")})</span>` : ""}${l.note ? ` <i>📝 ${esc(l.note)}</i>` : ""} · ${eur(l.t)}</li>`).join("")}</ul>
      <div class="muted">📍 ${esc(o.dir)} · ${esc(o.cp)} ${esc(o.muni || "")} · ${esc(o.pago)}${o.discount ? ` · Descuento ${eur(o.discount)}${o.coupon ? " (" + esc(o.coupon) + ")" : ""}` : ""}${o.tip ? ` · Propina ${eur(o.tip)}` : ""}</div>
      ${o.notas ? `<div class="muted">📝 ${esc(o.notas)}</div>` : ""}${o.cancel_reason ? `<div style="color:var(--r)">Motivo de cancelación: ${esc(o.cancel_reason)}</div>` : ""}</div></details>`;
    $("#view").innerHTML = `
      <div class="grid g4">
        <div class="kpi"><small>Pedidos</small><b>${s.pedidos}</b><small>${s.entregados} entregados · ${s.cancelados} cancelados${s.en_curso ? ` · <b>${s.en_curso} en curso</b>` : ""}</small></div>
        <div class="kpi"><small>Gastado</small><b>${eur(s.gastado)}</b><small>ticket medio ${eur(s.ticket)}</small></div>
        <div class="kpi"><small>Valoración media</small><b>${s.valoracion ? "★ " + String(s.valoracion).replace(".", ",") : "—"}</b><small>${s.valorados} valorados · ${s.cinco} con 5 ★</small></div>
        <div class="kpi"><small>Último pedido</small><b style="font-size:1.2rem">${s.ultimo ? ago(s.ultimo) : "—"}</b><small>${s.primero ? "primero: " + dmy(s.primero) : "aún no ha pedido"}</small></div>
      </div>
      <div class="grid g2" style="margin-top:16px;align-items:start">
        <div class="card"><h2>Datos ${c.active ? '<span class="pill ok">Activo</span>' : '<span class="pill off">Desactivado</span>'}</h2>
          <table class="t" style="border:0"><tbody>
            <tr><td class="muted">Nombre</td><td><b>${esc(c.nombre)}</b></td></tr>
            <tr><td class="muted">Móvil</td><td>${c.tel ? `<a href="tel:${esc(c.tel)}">${esc(telTxt(c.tel))}</a> · <a href="https://wa.me/${esc(c.tel.replace(/\D/g, ""))}" target="_blank" rel="noopener">WhatsApp</a>` : "—"}</td></tr>
            <tr><td class="muted">Correo</td><td>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "—"}</td></tr>
            ${D.telefonos.filter(x => x.tel && x.tel.replace(/\D/g, "").slice(-9) !== telTxt(c.tel)).length ? `<tr><td class="muted">Otros teléfonos en pedidos</td><td>${D.telefonos.filter(x => x.tel.replace(/\D/g, "").slice(-9) !== telTxt(c.tel)).map(x => `${esc(x.tel)} <small class="muted">(${x.n})</small>`).join(", ")}</td></tr>` : ""}
            <tr><td class="muted">Alta</td><td>${dmy(c.alta)}</td></tr>
            <tr><td class="muted">Contraseña</td><td>${c.clave ? "✅ Tiene contraseña" : "Sin contraseña (entra con código)"}</td></tr>
            <tr><td class="muted">Último acceso</td><td>${c.ultimo_acceso ? ago(c.ultimo_acceso) : "—"} · ${c.sesiones} sesión${c.sesiones === 1 ? "" : "es"} abierta${c.sesiones === 1 ? "" : "s"}</td></tr>
            <tr><td class="muted">Ofertas por correo/SMS</td><td>${c.promo_ok ? "✅ Acepta" : "No"}</td></tr>
            <tr><td class="muted">Invitación</td><td>${c.ref_code ? `Código <b>${esc(c.ref_code)}</b>` : "—"}${c.invitado_por ? ` · le invitó <a href="#/clientes/${c.invitado_por.id}">${esc(c.invitado_por.nombre)}</a>` : ""}</td></tr>
          </tbody></table>
          ${c.notes ? `<div class="note" style="margin-top:10px;background:#fff8e1;border-radius:10px;padding:8px 10px">📝 ${esc(c.notes)}</div>` : ""}
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            <button class="btn sm" id="cEdit">✏️ Editar</button>
            ${can("ofertas") ? `<button class="btn ghost sm" id="cGift">💝 Hacer un regalo</button>` : ""}
            ${c.sesiones ? `<button class="btn ghost sm" id="cOut">🚪 Cerrar sus sesiones</button>` : ""}
            <button class="btn ghost sm" id="cAct">${c.active ? "⛔ Desactivar" : "✅ Activar"}</button>
            <button class="btn danger sm" id="cDel">Borrar cuenta</button>
          </div></div>
        <div>
          ${s.favoritos.length ? `<div class="card" style="margin-bottom:16px"><h2>Lo que más pide</h2><table class="t" style="border:0"><tbody>${s.favoritos.map(f => `<tr><td>${esc(f.n)}</td><td style="text-align:right"><b>${f.v}</b></td></tr>`).join("")}</tbody></table>${s.cocinas.length ? `<p class="muted small" style="margin:8px 0 0">Cocinas: ${s.cocinas.map(k => `${esc(k.n)} (${k.v})`).join(" · ")}</p>` : ""}</div>` : ""}
          <div class="card" style="margin-bottom:16px"><h2>Direcciones (${D.direcciones.length})</h2>${D.direcciones.length ? D.direcciones.map(a => `<p style="margin:6px 0">${a.def ? "⭐ " : "📍 "}${a.label ? `<b>${esc(a.label)}:</b> ` : ""}${esc(a.dir)}${a.piso ? ", " + esc(a.piso) : ""} · ${esc(a.cp)}${a.notas ? `<br><small class="muted">${esc(a.notas)}</small>` : ""}</p>`).join("") : '<p class="muted">Sin direcciones guardadas.</p>'}</div>
          <div class="card" style="margin-bottom:16px"><h2>Cupones y premios</h2>${D.cupones.length ? `<table class="t" style="border:0"><tbody>${D.cupones.map(x => { const exp = x.expires && new Date(x.expires + "T23:59:59") < new Date(); return `<tr><td><b>${esc(x.txt || x.code)}</b><br><small class="muted">${esc(ORIG[x.origin] || x.origin)} · ${esc(x.code)}${x.min ? " · desde " + eur(x.min) : ""}${x.expires ? " · hasta " + esc(x.expires) : ""}</small></td><td>${eur(x.value)}</td><td>${x.usado ? '<span class="pill ok">Usado</span>' : !x.active ? '<span class="pill off">Anulado</span>' : exp ? '<span class="pill off">Caducado</span>' : `<span class="pill">Disponible</span> <button class="btn ghost sm" data-cup="${esc(x.code)}">Anular</button>`}</td></tr>`; }).join("")}</tbody></table>` : '<p class="muted">Ninguno todavía.</p>'}</div>
          ${D.invitados.length ? `<div class="card" style="margin-bottom:16px"><h2>Amigos invitados (${D.invitados.length})</h2>${D.invitados.map(x => `<p style="margin:4px 0"><a href="#/clientes/${x.id}">${esc(x.nombre)}</a> <small class="muted">${dmy(x.alta)}</small> ${x.pidio ? '<span class="pill ok">Ya pidió</span>' : '<span class="pill">Pendiente</span>'}</p>`).join("")}</div>` : ""}
        </div>
      </div>
      <h2 style="margin:20px 0 10px">Pedidos (${D.pedidos.length})</h2>
      ${D.pedidos.length ? D.pedidos.map(ordRow).join("") : '<div class="empty"><div class="e">🧾</div>Este cliente aún no ha hecho pedidos con su cuenta.</div>'}`;
    const reload = () => clientView(id).catch(fail);
    $("#cEdit").onclick = () => form({ title: "Editar cliente", data: { nombre: c.nombre, tel: telTxt(c.tel), email: c.email, notes: c.notes, promo_ok: c.promo_ok },
      fields: [{ k: "nombre", l: "Nombre", req: true, max: 80 }, [{ k: "tel", l: "Móvil (España)", help: "Con él entra en la web" }, { k: "email", l: "Correo" }],
        { k: "notes", l: "Notas internas", t: "textarea", max: 500, help: "Solo las ve el equipo. Ej.: alergias, portal difícil, cliente VIP…" }, { k: "promo_ok", l: "Acepta recibir ofertas", t: "bool" }],
      onSave: async v => { await api("PUT", "/admin/customers/" + id, v); reload(); } });
    if ($("#cGift")) $("#cGift").onclick = () => form({ title: "Regalo para " + c.nombre.split(" ")[0], data: { value: 5, days: 30, min: 0, label: "Regalo de ComidaCerca" },
      fields: [{ k: "label", l: "Motivo (lo verá el cliente)", req: true, max: 80, ph: "Ej.: Perdona el retraso" }, [{ k: "value", l: "Descuento €", t: "money", req: true }, { k: "min", l: "Pedido mínimo €", t: "money" }, { k: "days", l: "Válido (días)", t: "int", req: true }]],
      extra: '<p class="help">Es un cupón personal de un solo uso: le aparece en «Tu cuenta» y al pagar.</p>',
      onSave: async v => { const r = await api("POST", `/admin/customers/${id}/gift`, v); toast("💝 Regalo creado: " + r.code); reload(); } });
    if ($("#cOut")) $("#cOut").onclick = async () => { if (await confirmBox("Tendrá que volver a entrar en la web en todos sus dispositivos.", "Cerrar sesiones")) { try { await api("POST", `/admin/customers/${id}/logout`); toast("Sesiones cerradas"); reload(); } catch (e) { fail(e); } } };
    $("#cAct").onclick = async () => { if (c.active && !(await confirmBox("No podrá entrar ni pedir con su cuenta hasta que la actives otra vez.", "Desactivar"))) return; try { await api("PUT", "/admin/customers/" + id, { active: !c.active }); toast(c.active ? "Cliente desactivado" : "Cliente activado"); reload(); } catch (e) { fail(e); } };
    $("#cDel").onclick = async () => { if (!(await confirmBox(`Se borra la cuenta de <b>${esc(c.nombre)}</b>, sus direcciones y cupones sin usar. Sus pedidos se quedan en el historial, pero sin enlazar a la cuenta. No se puede deshacer.`, "Borrar cuenta"))) return; try { await api("DELETE", "/admin/customers/" + id); toast("Cuenta borrada"); location.hash = "#/clientes"; } catch (e) { fail(e); } };
    leave = () => { $("#view").onclick = null; };
    $("#view").onclick = async e => { const b = e.target.closest("[data-cup]"); if (!b) return; if (!(await confirmBox("El cliente ya no podrá usar este cupón.", "Anular"))) return; try { await api("POST", `/admin/customers/${id}/coupon`, { code: b.dataset.cup, active: false }); toast("Cupón anulado"); reload(); } catch (er) { fail(er); } };
  }

  VIEWS.usuarios = async () => {
    const users = await api("GET", "/admin/users");
    const kn = id => (META.kitchens.find(k => k.id === id) || {}).name;
    $("#barR").innerHTML = '<button class="btn" id="newU">+ Nuevo usuario</button>';
    $("#view").innerHTML = `<p class="muted" style="margin-top:0">Crea una cuenta para cada trabajador y marca qué puede hacer. Si le asignas una cocina, solo verá los pedidos de esa cocina.</p>
      <table class="t"><thead><tr><th>Nombre</th><th>Usuario</th><th class="hide-s">Permisos</th><th class="hide-s">Cocina</th><th>Estado</th><th></th></tr></thead><tbody>${users.map(u => `<tr class="click" data-id="${u.id}"><td><b>${esc(u.name)}</b>${u.is_owner ? ' <span class="pill w">Propietario</span>' : ""}<br><small class="muted">${esc(u.role || "")}</small></td><td>${esc(u.username)}</td><td class="hide-s small">${u.perms.length === Object.keys(META.perms).length ? "Todos" : u.perms.map(p => esc(p)).join(", ") || "—"}</td><td class="hide-s">${esc(kn(u.kitchen_id) || "Todas")}</td><td>${u.active ? '<span class="pill ok">Activo</span>' : '<span class="pill off">Sin acceso</span>'}</td><td class="acts">›</td></tr>`).join("")}</tbody></table>`;
    const open = u => {
      const isNew = !u; u = u || { active: true, perms: [], role: "Cocina" };
      const roleOpts = [...Object.keys(ROLES), "Personalizado"];
      const permHtml = `<div><label>Permisos<span class="help">Solo puedes dar permisos que tú tienes.</span></label><div class="checks" id="perms">${Object.entries(META.perms).map(([k, d]) => `<label class="${me.perms.includes(k) ? "" : "dis"}"><input type="checkbox" value="${k}" ${u.perms.includes(k) ? "checked" : ""} ${me.perms.includes(k) && !u.is_owner ? "" : "disabled"}><span>${esc(k[0].toUpperCase() + k.slice(1))}<small>${esc(d)}</small></span></label>`).join("")}</div></div>`;
      const c = form({ title: isNew ? "Nuevo usuario" : u.name, wide: true, data: { ...u, kitchen_id: u.kitchen_id || "" },
        fields: [[{ k: "name", l: "Nombre y apellido", req: true, max: 120 }, { k: "phone", l: "Teléfono", max: 30 }],
          [{ k: "username", l: "Usuario (para entrar)", req: true, max: 60, help: "Sin espacios, ej. lucia.cocina" }, { k: "password", l: isNew ? "Contraseña inicial" : "Nueva contraseña", t: "password", req: isNew, help: isNew ? "Mínimo 8 caracteres. Dásela en persona." : "Déjalo vacío para no cambiarla" }],
          [{ k: "role", l: "Puesto", t: "select", opts: roleOpts.map(r => [r, r]), help: "Rellena los permisos típicos" }, { k: "kitchen_id", l: "Cocina", t: "select", opts: [["", "Todas las cocinas"], ...META.kitchens.map(k => [k.id, k.name])] }],
          ...(u.is_owner ? [] : [{ k: "active", l: "Puede entrar al panel", t: "bool" }])],
        extra: permHtml,
        onSave: async v => { v.perms = $$("#perms input:checked").map(i => i.value); if (u.is_owner) v.active = true; if (!v.password) delete v.password; if (isNew) await api("POST", "/admin/users", v); else await api("PUT", "/admin/users/" + u.id, v); await refreshMeta(); route(); },
        onDelete: !isNew && !u.is_owner && u.id !== me.id ? async () => { await api("DELETE", "/admin/users/" + u.id); closeModal(); await refreshMeta(); route(); } : null });
      $("#f_role", c).onchange = e => { const p = ROLES[e.target.value]; if (!p) return; $$("#perms input", c).forEach(i => { if (!i.disabled) i.checked = p.includes(i.value); }); };
    };
    $("#newU").onclick = () => open(null);
    $$("tr.click").forEach(tr => (tr.onclick = () => open(users.find(u => u.id === +tr.dataset.id))));
  };

  // ----- Ajustes
  VIEWS.ajustes = async () => {
    const s = await api("GET", "/admin/settings"); let pagos = []; try { pagos = JSON.parse(s.pagos); } catch (e) {}
    const st = await api("GET", "/admin/stats").catch(() => null);
    $("#view").innerHTML = `<form id="setF" class="grid" novalidate>
      <div class="card"><h2>Tienda</h2><div class="mb" style="padding:0">
        <label class="sw"><input type="checkbox" name="abierto" ${s.abierto === "1" ? "checked" : ""}>Tienda abierta (se pueden hacer pedidos)</label>
        <div class="frow"><label>Nombre<input name="nombre" value="${esc(s.nombre)}" maxlength="80"></label><label>Ciudad<input name="ciudad" value="${esc(s.ciudad)}" maxlength="80"></label></div>
        <div class="frow"><label>Teléfono de atención<input name="telefono" value="${esc(s.telefono)}" maxlength="30"></label><label>Email de contacto<input name="email" value="${esc(s.email)}" maxlength="120"></label></div>
        <label>WhatsApp de atención<span class="help">Con prefijo (+34…). Sale como botón verde en la tienda. Vacío = sin botón.</span><input name="whatsapp" value="${esc(s.whatsapp ? "+" + s.whatsapp : "")}" maxlength="30" inputmode="tel" placeholder="+34 612 345 678"></label>
        <label>Horario (texto que verá el cliente)<input name="horario" value="${esc(s.horario)}" maxlength="120"></label>
        <label>Aviso en la parte de arriba de la web<span class="help">Déjalo vacío para no mostrar nada.</span><input name="aviso" value="${esc(s.aviso)}" maxlength="160"></label>
      </div></div>
      <div class="card"><h2>Pedidos y pagos</h2><div class="mb" style="padding:0">
        <div class="frow"><label>Envío gratis desde (€)<span class="help">0 = nunca gratis</span><input name="envio_gratis" type="number" step="0.01" min="0" value="${esc(s.envio_gratis)}"></label><label>Gastos de gestión por pedido (€)<input name="servicio" type="number" step="0.01" min="0" value="${esc(s.servicio)}"></label></div>
        <div><label>📏 Envío por radio desde la cocina más cercana<span class="help">Distancia en línea recta desde el cliente (o el centro de su CP) a la cocina activa más cercana. Más lejos que el último radio = el último precio. Los CP con precio fijo en <a href="#/zonas">Zonas de reparto</a> mandan sobre esto.</span></label>
          <table class="t" id="kmT" style="max-width:420px"><thead><tr><th>Desde</th><th>Hasta (km)</th><th>Precio (€)</th><th></th></tr></thead><tbody></tbody></table>
          <button type="button" class="btn ghost sm" id="kmAdd" style="margin-top:6px">+ Añadir radio</button>
          <div id="kmMap" style="height:420px;border-radius:12px;margin-top:12px;border:1px solid var(--line,#e8e2da);background:#f4f1ec"></div>
          <div id="kmLeg" class="small" style="display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px"></div>
          <p class="help" style="margin:4px 0 0">Los cambios se ven en el mapa al momento; se aplican a la tienda al pulsar «Guardar ajustes». Los puntos son los códigos postales con el precio que paga cada uno (borde negro = precio fijo).</p></div>
        <div class="frow"><label>Descuento en la 2ª unidad (%)<span class="help">«Lleva otro y ahorra». 0 = desactivado. No se aplica a bebidas, extras ni platos 2x1</span><input name="segunda_pct" type="number" step="1" min="0" max="90" value="${esc(s.segunda_pct ?? 0)}"></label></div>
        <label class="sw"><input type="checkbox" name="registro_rapido" ${s.registro_rapido === "1" ? "checked" : ""}>Registro rápido sin código (nombre y móvil o correo)</label>
        <p class="help" style="margin:-6px 0 4px">Temporal, mientras no haya envío de correos o SMS fiable. Desactívalo para pedir el código de 6 cifras.</p>
        <label class="sw"><input type="checkbox" name="solo_cuenta" ${s.solo_cuenta === "1" ? "checked" : ""}>Pedir solo con cuenta verificada (anti-bots)</label>
        <p class="help" style="margin:-6px 0 4px">El cliente entra con un código de 6 cifras que le llega por correo o SMS. Envío por correo: ${s._canales && s._canales.email ? "✅ activo" : "❌ sin configurar"} · por SMS: ${s._canales && s._canales.sms ? "✅ activo" : "❌ sin configurar"}${s._canales && !s._canales.email && !s._canales.sms ? ". Mientras no haya ninguno, se puede pedir sin cuenta." : ""}</p>
        <div><label>Formas de pago aceptadas<span class="help">El cobro se hace al entregar (datáfono, Bizum o efectivo).</span></label><div class="checks">${Object.entries(META.pays).map(([k, n]) => `<label><input type="checkbox" name="pagos" value="${k}" ${pagos.includes(k) ? "checked" : ""}>${esc(n)}</label>`).join("")}</div></div>
      </div></div>
      <div class="card"><h2>Textos legales</h2><div class="mb" style="padding:0">
        <label>Aviso legal<span class="help">Empresa, CIF, dirección… Sale en el pie de la web.</span><textarea name="legal_aviso" rows="5" maxlength="20000">${esc(s.legal_aviso)}</textarea></label>
        <label>Política de privacidad<textarea name="legal_privacidad" rows="5" maxlength="20000">${esc(s.legal_privacidad)}</textarea></label>
      </div></div>
      <div><button class="btn">Guardar ajustes</button> <span class="err" id="sErr"></span></div></form>
      ${st && !st.counts.brands && !st.counts.kitchens ? `<div class="card" style="margin-top:20px"><h2>Datos de ejemplo</h2><p class="muted">Carga 3 cocinas, 91 códigos postales de Madrid, 6 marcas con sus platos y fotos, ofertas y cupones para ver la tienda funcionando. Luego puedes editarlo o borrarlo todo. Solo funciona con la tienda vacía.</p><button class="btn dark" id="demoB">Cargar datos de ejemplo</button></div>` : ""}`;
    let kmRows = []; try { kmRows = JSON.parse(s.envio_km || "[]").map(([k, p]) => [+k, +p]); } catch (e) {}
    if (!kmRows.length) kmRows = [[2, 2.99], [4, 3.99], [6, 4.99], [9, 5.99], [12, 6.99]];
    const kmRead = () => $$("#kmT tbody tr").filter(tr => $("[data-kk]", tr)).map(tr => [$("[data-kk]", tr).value, $("[data-kp]", tr).value]);
    let kmPaint = () => { const b = $("#kmT tbody"); b.innerHTML = kmRows.map(([k, p], i) => `<tr><td class="muted">${i ? String(kmRows[i - 1][0]).replace(".", ",") + " km" : "0 km"}</td><td><input type="number" step="0.1" min="0.1" max="200" data-kk value="${esc(k)}" style="width:80px"></td><td><input type="number" step="0.01" min="0" max="99" data-kp value="${esc(p)}" style="width:80px"></td><td>${kmRows.length > 1 ? `<button type="button" class="icon" data-kdel="${i}" title="Quitar">🗑</button>` : ""}</td></tr>`).join("") + `<tr><td class="muted" colspan="2">Más de ${String(kmRows[kmRows.length - 1][0]).replace(".", ",")} km</td><td class="muted" colspan="2">${eur(kmRows[kmRows.length - 1][1])}</td></tr>`; };
    // Mapa de radios (como Uber): anillos de colores alrededor de cada cocina y los CP con su precio
    const kmCol = (i, n) => `hsl(${n > 1 ? Math.round(140 - 140 * i / (n - 1)) : 140},70%,42%)`;
    let kmM = null, kmLay = null, kmData = null, kmGrid = null;
    const kmDraw = () => {
      const n = kmRows.length, ok = kmRows.every(([k, p]) => k > 0 && p >= 0);
      $("#kmLeg").innerHTML = ok ? kmRows.map(([k, p], i) => `<span><i style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${kmCol(i, n)};vertical-align:-1px;margin-right:4px"></i>${i ? String(kmRows[i - 1][0]).replace(".", ",") : 0}–${String(k).replace(".", ",")} km · <b>${eur(p)}</b></span>`).join("") + `<span class="muted">Más lejos · ${eur(kmRows[n - 1][1])}</span>` : "";
      if (!kmM || !kmData || !ok) return;
      kmLay.clearLayers();
      const ks = kmData.ks, price = d => (kmRows.find(([k]) => d <= k + 1e-9) || kmRows[n - 1])[1];
      kmGrid.redraw(); // zonas pintadas según la cocina más cercana (lo mismo que cobra la tienda)
      // precio de cada anillo, hacia el norte de cada cocina y solo donde esa cocina es la más cercana
      ks.forEach(k => kmRows.forEach(([r, p], i) => { const mid = ((i ? kmRows[i - 1][0] : 0) + r) / 2, pt = { lat: k.lat + mid / 111.32, lon: k.lon };
        if (ks.some(o => o !== k && kmDist(pt, o) < mid - 0.05)) return;
        L.marker([pt.lat, pt.lon], { interactive: false, icon: L.divIcon({ className: "", iconSize: [50, 16], iconAnchor: [25, 8], html: `<div style="background:#fff;border:1.5px solid ${kmCol(i, n)};color:#1d1a17;border-radius:8px;font:700 10px/13px system-ui;text-align:center;white-space:nowrap;box-shadow:0 1px 2px #0003">${eur(p)}</div>` }) }).addTo(kmLay); }));
      kmData.zs.forEach(z => { if (z.lat == null || !ks.length) return; const d = Math.min(...ks.map(k => kmDist(z, k))), fixed = z.envio != null, pz = fixed ? +z.envio : price(d);
        const i = kmRows.findIndex(([k]) => d <= k + 1e-9), c = kmCol(i < 0 ? n - 1 : i, n);
        L.circleMarker([z.lat, z.lon], { radius: 5, color: fixed ? "#1d1a17" : "#fff", weight: fixed ? 2 : 1, fillColor: c, fillOpacity: 1 }).bindTooltip(`<b>${esc(z.cp)}</b> ${esc(z.muni || "")}<br>${eur(pz)} · ${fixed ? "precio fijo" : "por radio"} · ${d.toFixed(1).replace(".", ",")} km`).addTo(kmLay); });
      ks.forEach(k => L.marker([k.lat, k.lon], { icon: L.divIcon({ className: "", iconSize: [30, 30], iconAnchor: [15, 15], html: '<div style="width:30px;height:30px;border-radius:50%;background:#e8452c;border:2px solid #fff;box-shadow:0 1px 4px #0005;display:grid;place-items:center;font-size:15px">🍳</div>' }), zIndexOffset: 1000 }).bindTooltip(esc(k.name)).addTo(kmLay));
    };
    const kmDist = (a, b) => { const t = Math.PI / 180, x = Math.sin((b.lat - a.lat) * t / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin((b.lon - a.lon) * t / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
    (async () => {
      try {
        if (!window.L) await new Promise((ok, ko) => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"; document.head.appendChild(l); const sc = document.createElement("script"); sc.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"; sc.onload = ok; sc.onerror = () => ko(new Error("No se pudo cargar el mapa")); document.head.appendChild(sc); });
        const [ks, zs] = await Promise.all([api("GET", "/admin/e/kitchens"), api("GET", "/admin/zones").catch(() => [])]);
        const el = $("#kmMap"); if (!el) return;
        kmData = { ks: (Array.isArray(ks) ? ks : ks.rows || []).filter(k => k.active && k.lat != null && k.lon != null).map(k => ({ ...k, lat: +k.lat, lon: +k.lon })), zs: zs.map(z => ({ ...z, lat: z.lat == null ? null : +z.lat, lon: z.lon == null ? null : +z.lon })) };
        if (!kmData.ks.length) { el.innerHTML = '<p class="muted" style="padding:16px">Pon la ubicación de tus cocinas (en Cocinas) para ver aquí los radios.</p>'; return; }
        kmM = L.map(el, { scrollWheelZoom: false }); L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 17, maxZoom: 19, attribution: "Tiles &copy; Esri" }).addTo(kmM);
        // Capa que colorea cada punto con el tramo de su cocina más cercana (bloques de 2 px)
        const Grid = L.GridLayer.extend({ createTile(c) {
          const t = document.createElement("canvas"), S = 256, B = 2; t.width = t.height = S; const g = t.getContext("2d"), o = c.scaleBy(L.point(S, S)), n = kmRows.length, cols = kmRows.map((_, i) => kmCol(i, n).replace("hsl", "hsla").replace(")", ",0.38)"));
          for (let y = 0; y < S; y += B) for (let x = 0; x < S; x += B) { const ll = kmM.unproject(o.add(L.point(x + B / 2, y + B / 2)), c.z), pt = { lat: ll.lat, lon: ll.lng };
            let d = Infinity; for (const k of kmData.ks) { const e = kmDist(pt, k); if (e < d) d = e; }
            const i = kmRows.findIndex(([r]) => d <= r + 1e-9); if (i < 0) continue; g.fillStyle = cols[i]; g.fillRect(x, y, B, B); }
          return t; } });
        kmGrid = new Grid({ opacity: 1, zIndex: 2 }).addTo(kmM);
        kmLay = L.layerGroup().addTo(kmM);
        const far = kmRows[kmRows.length - 1][0], bb = kmData.ks.flatMap(k => { const dLa = far / 111.32, dLo = far / (111.32 * Math.cos(k.lat * Math.PI / 180)); return [[k.lat - dLa, k.lon - dLo], [k.lat + dLa, k.lon + dLo]]; }); kmM.fitBounds(bb, { padding: [10, 10] });
        kmDraw();
      } catch (er) { const el = $("#kmMap"); if (el) el.innerHTML = `<p class="muted" style="padding:16px">${esc(er.message)}</p>`; }
    })();
    const kmPaint0 = kmPaint; kmPaint = () => { kmPaint0(); kmDraw(); };
    kmPaint();
    $("#kmT").oninput = () => { const r = kmRead().map(([k, p]) => [+k, +p]); if (r.every(([k, p]) => k > 0 && p >= 0)) { kmRows = r.slice().sort((a, c) => a[0] - c[0]); kmDraw(); } };
    $("#kmT").onchange = () => { kmRows = kmRead().map(([k, p]) => [+k, +p]).sort((a, c) => a[0] - c[0]); kmPaint(); };
    $("#kmT").onclick = e => { const b = e.target.closest("[data-kdel]"); if (!b) return; kmRows = kmRead().map(([k, p]) => [+k, +p]); kmRows.splice(+b.dataset.kdel, 1); kmPaint(); };
    $("#kmAdd").onclick = () => { kmRows = kmRead().map(([k, p]) => [+k, +p]); const l = kmRows[kmRows.length - 1] || [0, 2.99]; kmRows.push([l[0] + 3, Math.round((l[1] + 1) * 100) / 100]); kmPaint(); };
    $("#setF").onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      const kmTxt = kmRead().filter(([k, p]) => k !== "" || p !== "").map(([k, p]) => `${k}:${p}`).join(", ");
      const v = { abierto: f.abierto.checked, nombre: f.nombre.value, ciudad: f.ciudad.value, telefono: f.telefono.value, whatsapp: f.whatsapp.value, email: f.email.value, horario: f.horario.value, aviso: f.aviso.value, envio_gratis: f.envio_gratis.value, servicio: f.servicio.value, envio_km: kmTxt, segunda_pct: f.segunda_pct.value, solo_cuenta: f.solo_cuenta.checked, registro_rapido: f.registro_rapido.checked, pagos: $$("input[name=pagos]:checked", f).map(i => i.value), legal_aviso: f.legal_aviso.value, legal_privacidad: f.legal_privacidad.value };
      if (!v.pagos.length) { $("#sErr").textContent = "Marca al menos una forma de pago"; return; }
      try { await api("PUT", "/admin/settings", v); $("#sErr").textContent = ""; toast("✅ Ajustes guardados"); } catch (er) { $("#sErr").textContent = er.message; }
    };
    if ($("#demoB")) $("#demoB").onclick = async () => { if (!(await confirmBox("Se crearán cocinas, zonas, marcas, platos, ofertas y cupones de ejemplo.", "Cargar ejemplo"))) return; try { const r = await api("POST", "/admin/demo"); await refreshMeta(); toast(`✅ Cargado: ${r.brands} marcas, ${r.kitchens} cocinas, ${r.zones} CP`); location.hash = "#/"; } catch (er) { fail(er); } };
  };

  // ----- Marketing: textos e imágenes para perfiles (Spaceship, Google, redes)
  VIEWS.marketing = async () => {
    const d = await api("GET", "/admin/marketing"); let imgs = d.imgs.map(x => ({ ...x }));
    const msrc = u => src(u) + (/^marca\//.test(u) ? "?v=2" : ""); // ?v: que el navegador no muestre la versión vieja
    const paint = () => {
      $("#view").innerHTML = `<p class="help" style="margin:0 0 14px">Todo lo que necesitas para el perfil de marketing. Edita, pulsa <b>Guardar</b> y usa <b>Copiar</b> o <b>Descargar</b> para pegarlo donde te lo pidan.</p>
      <div class="card"><h2>🖼️ Logo y portadas</h2><div class="mkimgs">${imgs.map((m, i) => `<div class="mki"><a href="${esc(msrc(m.url))}" target="_blank" class="mkpv" style="background-image:url('${esc(msrc(m.url))}')"></a>
        <b>${esc(m.n)}</b><small class="muted">${esc(m.d || "")}</small>
        <div class="row" style="flex-wrap:wrap;gap:6px"><a class="btn sm" href="${esc(msrc(m.url))}" download>⬇️ Descargar</a><label class="btn ghost sm" style="cursor:pointer">🔁 Cambiar<input type="file" accept="image/png,image/jpeg,image/webp" data-up="${i}" hidden></label>${m.def && m.def !== m.url ? `<button class="btn ghost sm" data-def="${i}">↩️ Original</button>` : ""}</div></div>`).join("")}</div></div>
      <form id="mkF" class="card" style="margin-top:16px"><h2>✍️ Textos</h2><div class="mb" style="padding:0">${d.labels.map(l => `<label><span style="display:flex;justify-content:space-between;align-items:center;gap:8px">${esc(l.n)}<button type="button" class="btn ghost sm" data-copy="${l.k}">📋 Copiar</button></span><textarea name="${l.k}" rows="${l.max > 400 ? 7 : l.max > 150 ? 4 : 1}" maxlength="${l.max}">${esc(d.textos[l.k])}</textarea></label>`).join("")}
        <div><button class="btn">Guardar</button> <span class="err" id="mkErr"></span></div></div></form>`;
      $$("[data-copy]").forEach(b => (b.onclick = async () => { const v = $(`#mkF [name=${b.dataset.copy}]`).value; try { await navigator.clipboard.writeText(v); } catch (e) { const t = $(`#mkF [name=${b.dataset.copy}]`); t.select(); document.execCommand("copy"); } toast("📋 Copiado"); }));
      $$("[data-def]").forEach(b => (b.onclick = async () => { imgs[+b.dataset.def].url = imgs[+b.dataset.def].def; await save("↩️ Imagen original repuesta"); }));
      $$("[data-up]").forEach(inp => (inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return;
        try {
          toast("Subiendo…");
          // Se sube tal cual (sin perder calidad); si pesa más de 4 MB se reduce
          const data = f.size <= 4 * 1024 * 1024 && /^image\/(png|jpeg|webp)$/.test(f.type) ? await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(f); }) : await resize(f, 2400);
          const r = await api("POST", "/admin/upload", { data }); imgs[+inp.dataset.up].url = r.url; await save("✅ Imagen cambiada");
        } catch (er) { fail(er); }
      }));
      $("#mkF").onsubmit = async e => { e.preventDefault(); await save("✅ Marketing guardado"); };
    };
    const save = async msg => {
      const f = $("#mkF"), textos = {}; d.labels.forEach(l => (textos[l.k] = f[l.k].value));
      try { const r = await api("PUT", "/admin/marketing", { textos, imgs }); d.textos = r.textos; imgs = r.imgs.map(x => ({ ...x })); paint(); toast(msg); } catch (er) { const el = $("#mkErr"); if (el) el.textContent = er.message; fail(er); }
    };
    paint();
  };

  // ----- Mi cuenta
  VIEWS.cuenta = async () => {
    $("#view").innerHTML = `<div class="grid g2"><div class="card"><h2>${esc(me.name)}</h2><p class="muted">Usuario: <b>${esc(me.username)}</b><br>Puesto: ${esc(me.role || "—")}<br>Permisos: ${me.perms.map(esc).join(", ") || "ninguno"}</p></div>
      <form class="card" id="pwF"><h2>Cambiar mi contraseña</h2><div class="mb" style="padding:0"><label>Contraseña actual<input type="password" name="current" autocomplete="current-password" required></label><label>Nueva contraseña<input type="password" name="password" autocomplete="new-password" minlength="8" required></label><label>Repite la nueva<input type="password" name="password2" autocomplete="new-password" required></label><div class="err" id="pwErr"></div><button class="btn">Cambiar contraseña</button></div></form></div>`;
    $("#pwF").onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      if (f.password.value !== f.password2.value) { $("#pwErr").textContent = "Las contraseñas no coinciden"; return; }
      try { await api("POST", "/auth/password", { current: f.current.value, password: f.password.value }); f.reset(); $("#pwErr").textContent = ""; toast("✅ Contraseña cambiada"); } catch (er) { $("#pwErr").textContent = er.message; }
    };
  };

  // Lo que usan las pantallas de central, cocina y reparto (ops.js)
  window.CC = { api, esc, eur, src, utc, hm, dmy, ago, toast, fail, modal, closeModal, confirmBox, promptBox, beep, printTicket, VIEWS, ST, FLOW, NEXT_TXT,
    can, me: () => me, meta: () => META, setLeave: f => (leave = f), $, $$ };
  token ? start() : showLogin();
})();
