// Central con mapa en vivo, pantalla de cocina y app web del repartidor.
(() => {
  "use strict";
  const C = window.CC; if (!C) return;
  const { api, esc, eur, hm, ago, toast, fail, utc, $, $$ } = C;
  const TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}";
  const km = (a, b) => { const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lon - a.lon) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  const has = p => p && p.lat != null && p.lon != null;
  const kmTxt = d => d < 1 ? Math.round(d * 1000) + " m" : d.toFixed(1).replace(".", ",") + " km";
  const mins = s => s ? Math.max(0, Math.round((Date.now() - utc(s)) / 60000)) : 0;
  const ageTxt = s => s == null ? "sin señal" : s < 60 ? `hace ${s} s` : s < 3600 ? `hace ${Math.round(s / 60)} min` : "hace más de 1 h";
  const COLOR = { nuevo: "#e8452c", en_cocina: "#2563eb", preparando: "#b7791f", listo: "#6d28d9", en_camino: "#0369a1" };

  // ---------- Leaflet (se carga solo cuando hace falta)
  let leafletP = null;
  function leaflet() {
    if (window.L) return Promise.resolve();
    if (!leafletP) leafletP = new Promise((ok, ko) => {
      const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"; document.head.appendChild(l);
      const s = document.createElement("script"); s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"; s.onload = ok; s.onerror = () => { leafletP = null; ko(new Error("No se pudo cargar el mapa")); }; document.head.appendChild(s);
    });
    return leafletP;
  }
  // Mapa con cocinas, pedidos y repartidores. Devuelve update(live) y focus().
  function liveMap(el, opts = {}) {
    const map = L.map(el, { zoomControl: true }).setView([40.4168, -3.7038], 11);
    L.tileLayer(TILES, { maxNativeZoom: 17, maxZoom: 19, attribution: "Tiles &copy; Esri" }).addTo(map);
    const ic = (html, s = 36) => L.divIcon({ html, className: "", iconSize: [s, s], iconAnchor: [s / 2, s / 2] });
    const K = {}, O = {}, R = {}, lines = L.layerGroup().addTo(map); let fitted = false;
    function update(D) {
      const seen = new Set();
      D.kitchens.filter(has).forEach(k => {
        seen.add("k" + k.id);
        if (!K[k.id]) K[k.id] = L.marker([k.lat, k.lon], { icon: ic(`<div class="mk-k">🍳<span>${esc(k.name)}</span></div>`, 40), zIndexOffset: 500 }).addTo(map);
        else K[k.id].setLatLng([k.lat, k.lon]);
      });
      Object.keys(K).forEach(id => { if (!seen.has("k" + id)) { map.removeLayer(K[id]); delete K[id]; } });
      const oIds = new Set();
      (opts.orders === false ? [] : D.orders).filter(has).forEach(o => {
        oIds.add(o.id);
        const html = `<div class="mk-o${o.geo_ok ? "" : " aprox"}" style="--c:${COLOR[o.status] || "#555"}">${esc(o.code.slice(1))}</div>`;
        const tip = `<b>${esc(o.code)}</b> · ${esc(C.ST[o.status])}<br>${esc(o.address || o.cp + " " + (o.muni || ""))}${o.geo_ok ? "" : "<br><i>Posición aproximada (centro del CP)</i>"}`;
        if (!O[o.id]) { O[o.id] = L.marker([o.lat, o.lon], { icon: ic(html, 34) }).addTo(map).bindTooltip(tip); if (opts.onOrder) O[o.id].on("click", () => opts.onOrder(o.id)); }
        else { O[o.id].setLatLng([o.lat, o.lon]).setIcon(ic(html, 34)); O[o.id].setTooltipContent(tip); }
      });
      Object.keys(O).forEach(id => { if (!oIds.has(+id)) { map.removeLayer(O[id]); delete O[id]; } });
      const rIds = new Set(); lines.clearLayers();
      D.riders.filter(r => has(r) && r.on_shift && r.age != null && r.age < 1800).forEach(r => {
        rIds.add(r.id);
        const stale = r.age > 120;
        const html = `<div class="mk-r${stale ? " stale" : ""}">🛵<span>${esc(r.name.split(" ")[0])}${r.open.length ? " · " + r.open.length : ""}</span></div>`;
        const tip = `<b>${esc(r.name)}</b><br>Señal ${ageTxt(r.age)}${r.open.length ? "<br>Lleva " + r.open.length + " pedido(s)" : "<br>Libre"}`;
        if (!R[r.id]) R[r.id] = L.marker([r.lat, r.lon], { icon: ic(html, 40), zIndexOffset: 1000 }).addTo(map).bindTooltip(tip);
        else { R[r.id].setLatLng([r.lat, r.lon]).setIcon(ic(html, 40)); R[r.id].setTooltipContent(tip); }
        // Línea del repartidor a sus pedidos
        const pts = [[r.lat, r.lon]]; r.open.forEach(id => { const o = D.orders.find(x => x.id === id); if (has(o)) pts.push([o.lat, o.lon]); });
        if (pts.length > 1) L.polyline(pts, { color: "#0369a1", weight: 3, opacity: .7, dashArray: "6 8" }).addTo(lines);
      });
      Object.keys(R).forEach(id => { if (!rIds.has(+id)) { map.removeLayer(R[id]); delete R[id]; } });
      if (!fitted) fitted = fitAll();
    }
    function fitAll() {
      const all = [...Object.values(K), ...Object.values(O), ...Object.values(R)].map(m => m.getLatLng());
      if (all.length) map.fitBounds(L.latLngBounds(all).pad(0.2), { maxZoom: 14 });
      return all.length > 0;
    }
    function focus(kind, id) {
      const m = (kind === "o" ? O : kind === "r" ? R : K)[id]; if (!m) return false;
      map.setView(m.getLatLng(), Math.max(map.getZoom(), 15)); m.openTooltip(); return true;
    }
    return { map, update, focus, fitAll, resize: () => map.invalidateSize() };
  }

  // ---------- Sugerencias (el sistema sugiere, la central decide)
  function kitchenChoices(o, D) {
    return D.kitchens.filter(k => k.active).map(k => ({ k, d: has(o) && has(k) ? km(o, k) : null })).sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
  }
  function riderChoices(o, D) {
    const k = D.kitchens.find(x => x.id === o.kitchen_id);
    const from = o.status === "en_camino" ? o : k || o; // antes de salir importa lo cerca que está de la cocina
    return D.riders.map(r => {
      const sig = r.on_shift && has(r) && r.age != null && r.age < 300;
      const d = sig && has(from) ? km(r, from) : null;
      const others = r.open.filter(id => id !== o.id).length;
      const score = !r.on_shift ? 1e6 + others : d == null ? 1000 + others * 10 : d + others * 2;
      return { r, d, others, sig, score };
    }).sort((a, b) => a.score - b.score);
  }
  const riderLabel = (c, best) => `${best ? "⭐ " : ""}${c.r.name} · ${!c.r.on_shift ? "⚪ fuera de turno" : c.sig ? "🟢 " + (c.d != null ? kmTxt(c.d) : "") : "🟡 sin señal"}${c.others ? " · lleva " + c.others : c.r.on_shift ? " · libre" : ""}`;

  // ================= CENTRAL =================
  let cTab = "bandeja", cSel = null;
  C.VIEWS.central = async () => {
    document.body.classList.add("wide-view");
    $("#barR").innerHTML = '<span class="muted small" id="cUpd">Conectando…</span>';
    $("#view").innerHTML = `<div class="ops">
      <div class="ops-l"><div class="tabs" id="cTabs"></div><div id="cList" class="clist"></div></div>
      <div class="ops-map"><div id="cMap"></div><button class="btn ghost sm fitb" id="cFit" title="Ver todo el mapa">⤢ Ver todo</button><div class="legend"><span style="--c:${COLOR.nuevo}">Nuevo</span><span style="--c:${COLOR.en_cocina}">En cocina</span><span style="--c:${COLOR.preparando}">Preparando</span><span style="--c:${COLOR.listo}">Listo</span><span style="--c:${COLOR.en_camino}">En camino</span></div></div></div>`;
    await leaflet();
    let D = null, M = null, lastNew = null, busy = false, timer = null;
    M = liveMap($("#cMap"), { onOrder: id => { cSel = id; const o = D.orders.find(x => x.id === id); cTab = o && o.status === "nuevo" ? "bandeja" : "curso"; paint(true); } });
    const paint = scroll => {
      const nuevos = D.orders.filter(o => o.status === "nuevo"), curso = D.orders.filter(o => o.status !== "nuevo");
      const onShift = D.riders.filter(r => r.on_shift);
      $("#cTabs").innerHTML = [["bandeja", `📥 Bandeja <b class="cnt${nuevos.length ? " on" : ""}">${nuevos.length}</b>`], ["curso", `🔥 En curso <b class="cnt">${curso.length}</b>`], ["riders", `🛵 Repartidores <b class="cnt">${onShift.length}</b>`]]
        .map(([k, n]) => `<button data-t="${k}" class="${cTab === k ? "on" : ""}">${n}</button>`).join("");
      const box = $("#cList");
      if (cTab === "riders") {
        const list = D.riders.slice().sort((a, b) => (b.on_shift - a.on_shift) || ((a.age ?? 1e9) - (b.age ?? 1e9)));
        box.innerHTML = list.length ? list.map(r => {
          const sig = r.on_shift && r.age != null && r.age < 120 ? "ok" : r.on_shift ? "w" : "off";
          return `<div class="rc"><div class="rc-h"><i class="dot ${sig}"></i><b>${esc(r.name)}</b><span class="muted small">${r.on_shift ? "En turno · señal " + ageTxt(r.age) : "Fuera de turno"}</span></div>
            <div class="small">${r.open.length ? "Lleva: " + r.open.map(id => { const o = D.orders.find(x => x.id === id); return `<button class="lnk" data-fo="${id}">${o ? esc(o.code) : "#" + (1000 + id)}</button>`; }).join(" ") : '<span class="muted">Sin pedidos</span>'}</div>
            <div class="acts">${has(r) && r.on_shift ? `<button class="btn ghost sm" data-fr="${r.id}">📍 Ver en mapa</button>` : ""}${r.phone ? `<a class="btn ghost sm" href="tel:${esc(r.phone)}">📞 Llamar</a>` : ""}</div></div>`;
        }).join("") : `<div class="empty"><div class="e">🛵</div>No hay repartidores. Créalos en <a href="#/usuarios">Usuarios</a> con el puesto «Repartidor». Entran con su móvil en este mismo panel → «Mi reparto».</div>`;
      } else {
        const list = cTab === "bandeja" ? nuevos : curso.sort((a, b) => C.FLOW.indexOf(a.status) - C.FLOW.indexOf(b.status) || a.id - b.id);
        box.innerHTML = list.length ? list.map(o => card(o)).join("") : `<div class="empty"><div class="e">${cTab === "bandeja" ? "📥" : "🔥"}</div>${cTab === "bandeja" ? "No hay pedidos nuevos. Llegan solos desde la web y suena un aviso." : "No hay pedidos en curso."}</div>`;
      }
      if (scroll && cSel) { const el = $(`[data-oid="${cSel}"]`); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); }
    };
    const card = o => {
      const ks = kitchenChoices(o, D), rs = riderChoices(o, D), k = D.kitchens.find(x => x.id === o.kitchen_id);
      const bestK = ks[0] && ks[0].d != null ? ks[0].k.id : null, bestR = rs[0] && rs[0].r.on_shift ? rs[0].r.id : null;
      const i = C.FLOW.indexOf(o.status), next = i >= 0 && i < C.FLOW.length - 1 ? C.FLOW[i + 1] : null;
      const late = mins(o.created_at);
      const rider = D.riders.find(r => r.id === o.rider_id);
      const sinceTxt = { nuevo: `llegó ${ago(o.created_at)}`, en_cocina: `en cocina desde ${hm(o.accepted_at)}`, preparando: `preparando desde ${hm(o.preparing_at)}`, listo: `listo desde ${hm(o.ready_at)}`, en_camino: `salió a las ${hm(o.out_at)}` }[o.status] || "";
      return `<div class="cc ${cSel === o.id ? "sel" : ""} ${o.status === "nuevo" ? "new" : ""}" data-oid="${o.id}">
        <div class="oc-h"><b>${esc(o.code)}</b><span class="pill st-${o.status}">${esc(C.ST[o.status])}</span><span class="ago ${late > 45 ? "late" : ""}">${sinceTxt}</span></div>
        <div class="who small"><b>${esc(o.customer || "")}</b> · <a href="tel:${esc(o.phone)}">${esc(o.phone || "")}</a><br>📍 ${esc(o.address || "")}${o.floor ? ", " + esc(o.floor) : ""} · ${esc(o.cp)} ${esc(o.muni || "")}${o.geo_ok == 3 ? ' <span class="pill ok" title="El cliente compartió su ubicación al pedir: el punto del mapa es exacto">📍 ubicación del cliente</span>' : o.geo_ok ? "" : ' <span class="pill w" title="No se encontró el portal: el punto del mapa es el centro del código postal">aprox.</span>'}</div>
        <div class="small muted">${o.n_items} producto(s) · <b>${eur(o.total)}</b> · ${esc(o.pay_label || "")} · ${o.when_txt === "ya" ? "⚡ Lo antes posible" : "🕒 Para las " + esc(o.when_txt)}</div>
        ${o.notes ? `<div class="note small">📝 ${esc(o.notes)}</div>` : ""}
        <div class="pick"><label>🍳 Cocina${bestK && bestK !== o.kitchen_id ? ' <em class="sug">La más cercana es otra</em>' : ""}<select data-kit="${o.id}" ${["en_camino"].includes(o.status) ? "disabled" : ""}>${ks.map(c => `<option value="${c.k.id}" ${c.k.id === o.kitchen_id ? "selected" : ""}>${c.k.id === bestK ? "⭐ " : ""}${esc(c.k.name)}${c.d != null ? " · " + kmTxt(c.d) : ""}</option>`).join("")}${k && !k.active ? `<option selected>${esc(k.name)} (desactivada)</option>` : ""}</select></label>
          <label>🛵 Repartidor${o.rider_id ? (o.rider_seen_at ? ` <em class="ok">👍 visto ${hm(o.rider_seen_at)}</em>` : ' <em class="sug">⏳ aún no lo ha visto</em>') : ""}<select data-rid="${o.id}"><option value="">— Sin repartidor —</option>${rs.map(c => `<option value="${c.r.id}" ${c.r.id === o.rider_id ? "selected" : ""}>${esc(riderLabel(c, c.r.id === bestR))}</option>`).join("")}</select></label></div>
        <div class="acts">
          ${next ? `<button class="btn sm ${next === "entregado" ? "ok" : ""}" data-st="${o.id}" data-v="${next}">${o.status === "nuevo" ? "✅ Mandar a cocina" : C.NEXT_TXT[next]}</button>` : ""}
          ${!o.rider_id && bestR ? `<button class="btn dark sm" data-asg="${o.id}" data-r="${bestR}">⭐ Dar a ${esc((D.riders.find(r => r.id === bestR) || {}).name || "")}</button>` : ""}
          ${has(o) ? `<button class="btn ghost sm" data-fo="${o.id}" title="Ver en el mapa">📍</button>` : ""}
          ${rider && has(rider) ? `<button class="btn ghost sm" data-fr="${rider.id}" title="Ver repartidor">🛵</button>` : ""}
          <button class="btn ghost sm" data-print="${o.id}" title="Imprimir">🖨️</button>
          <button class="btn danger sm" data-cancel="${o.id}">Cancelar</button>
        </div></div>`;
    };
    const load = async () => {
      if (busy) return; busy = true;
      try {
        D = await api("GET", "/admin/live");
        const ids = D.orders.filter(o => o.status === "nuevo").map(o => o.id);
        if (lastNew && ids.some(id => !lastNew.includes(id))) { C.beep(); toast("🔔 ¡Pedido nuevo en la bandeja!"); }
        lastNew = ids;
        M.update(D);
        const typing = document.activeElement && document.activeElement.matches("select,input") && $("#cList").contains(document.activeElement);
        if (!typing && $("#modal").hidden) paint();
        $("#cUpd").textContent = "🟢 En vivo · " + new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Madrid" });
      } catch (e) { if ($("#cUpd")) $("#cUpd").textContent = "🔴 Sin conexión, reintentando…"; }
      busy = false;
    };
    $("#cFit").onclick = () => M.fitAll();
    $("#cTabs").onclick = e => { const b = e.target.closest("button"); if (!b) return; cTab = b.dataset.t; paint(); };
    $("#cList").onclick = async e => {
      const b = e.target.closest("button"); const cardEl = e.target.closest("[data-oid]");
      if (cardEl && !b && !e.target.closest("select,a")) { cSel = +cardEl.dataset.oid; $$(".cc").forEach(x => x.classList.toggle("sel", x === cardEl)); M.focus("o", cSel); return; }
      if (!b) return;
      try {
        if (b.dataset.fo) { cSel = +b.dataset.fo; if (!M.focus("o", cSel)) toast("Este pedido no tiene posición en el mapa", true); }
        else if (b.dataset.fr) M.focus("r", +b.dataset.fr);
        else if (b.dataset.st) {
          const o = D.orders.find(x => x.id === +b.dataset.st);
          if (o.status === "nuevo" && !o.kitchen_id) return toast("Elige una cocina", true);
          b.disabled = true; await api("POST", `/admin/orders/${o.id}/status`, { status: b.dataset.v }); toast(o.status === "nuevo" ? "✅ Mandado a cocina" : C.ST[b.dataset.v]); await load();
        }
        else if (b.dataset.asg) { b.disabled = true; await api("POST", `/admin/orders/${b.dataset.asg}/assign`, { rider_id: +b.dataset.r }); toast("🛵 Asignado: le llega el aviso"); await load(); }
        else if (b.dataset.cancel) { const r = await C.promptBox("Cancelar pedido", "Motivo (lo verá el cliente)", "Ej.: sin stock, cliente no contesta…"); if (r) { await api("POST", `/admin/orders/${b.dataset.cancel}/status`, { status: "cancelado", reason: r }); toast("Pedido cancelado"); await load(); } }
        else if (b.dataset.print) { const list = await api("GET", "/admin/orders?view=activos"); C.printTicket(list.find(o => o.id === +b.dataset.print)); }
      } catch (er) { fail(er); b.disabled = false; }
    };
    $("#cList").onchange = async e => {
      const s = e.target;
      try {
        if (s.dataset.kit) { await api("POST", `/admin/orders/${s.dataset.kit}/kitchen`, { kitchen_id: +s.value }); toast("🍳 Cocina cambiada"); }
        else if (s.dataset.rid) { await api("POST", `/admin/orders/${s.dataset.rid}/assign`, { rider_id: s.value ? +s.value : null }); toast(s.value ? "🛵 Asignado: le llega el aviso" : "Repartidor quitado"); }
        s.blur(); await load();
      } catch (er) { fail(er); await load(); }
    };
    await load(); setTimeout(() => M.resize(), 100);
    timer = setInterval(load, 5000);
    const onR = () => M.resize(); window.addEventListener("resize", onR);
    C.setLeave(() => { clearInterval(timer); window.removeEventListener("resize", onR); M.map.remove(); });
  };

  // ================= COCINA =================
  let wake = null;
  async function keepAwake() { try { if ("wakeLock" in navigator && !wake) { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => (wake = null)); } } catch (e) {} }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && (gps.on || location.hash.startsWith("#/cocina"))) keepAwake(); });

  C.VIEWS.cocina = async () => {
    const me = C.me(), META = C.meta();
    document.body.classList.add("wide-view");
    const fixed = me.kitchen_id && !me.is_owner ? me.kitchen_id : null;
    let kid = fixed || +localStorage.getItem("cc_kitchen") || (META.kitchens.find(k => k.active) || {}).id;
    if (!kid) { $("#view").innerHTML = `<div class="empty"><div class="e">🍳</div>Aún no hay cocinas. ${C.can("cocinas") ? '<a href="#/cocinas">Crea una</a>.' : "Pide a tu responsable que cree tu cocina."}</div>`; return; }
    $("#barR").innerHTML = `${fixed ? "" : `<select id="kSel" style="width:auto">${META.kitchens.map(k => `<option value="${k.id}" ${k.id === kid ? "selected" : ""}>${esc(k.name)}</option>`).join("")}</select>`}
      <button class="btn ghost sm" id="kMapB">🗺️ Repartidores</button><button class="btn ghost sm" id="kFull" title="Pantalla completa">⛶</button>`;
    $("#title").textContent = "Cocina · " + ((META.kitchens.find(k => k.id === kid) || {}).name || "");
    $("#view").innerHTML = `<div class="kmap" id="kMapBox" hidden><div id="kMap"></div></div>
      <div class="kcols"><section><h2>🆕 Por preparar <b id="n1"></b></h2><div id="c1"></div></section><section><h2>👩‍🍳 Preparando <b id="n2"></b></h2><div id="c2"></div></section><section><h2>🛍️ Listo · esperando repartidor <b id="n3"></b></h2><div id="c3"></div></section></div>
      <p class="muted small" id="kInfo">Los pedidos llegan aquí cuando la central los manda a esta cocina. Suena un aviso con cada pedido nuevo.</p>`;
    let last = null, timer = null, M = null, mapOn = false;
    const kcard = o => {
      const since = o.status === "en_cocina" ? o.accepted_at : o.status === "preparando" ? o.preparing_at : o.ready_at;
      const m = mins(o.accepted_at || o.created_at);
      return `<div class="kc ${o.status !== "listo" && m >= 20 ? "late" : o.status !== "listo" && m >= 12 ? "warn" : ""}">
        <div class="kc-h"><b>${esc(o.code)}</b><span>${o.when_txt === "ya" ? "⚡ Ya" : "🕒 " + esc(o.when_txt)}</span><span class="t">${mins(since)} min</span></div>
        <ul>${o.items.map(l => `<li><b>${l.q}×</b><span>${esc(l.n)}${l.opts && l.opts.length ? `<small>${l.opts.map(x => esc(x.n)).join(" · ")}</small>` : ""}${l.note ? `<small class="nt">📝 ${esc(l.note)}</small>` : ""}</span></li>`).join("")}</ul>
        ${o.notes ? `<div class="note">📝 ${esc(o.notes)}</div>` : ""}
        <div class="kc-f"><span>${o.rname ? "🛵 " + esc(o.rname) : '<span class="muted">Sin repartidor aún</span>'}</span>
        ${o.status === "en_cocina" ? `<button class="btn" data-st="${o.id}" data-v="preparando">👩‍🍳 Empezar</button>` : o.status === "preparando" ? `<button class="btn ok" data-st="${o.id}" data-v="listo">✅ Listo</button>` : `<span class="pill st-listo">Listo a las ${hm(o.ready_at)}</span>`}</div></div>`;
    };
    const load = async () => {
      try {
        const list = await api("GET", `/admin/orders?as=cocina&kitchen=${kid}`);
        const ids = list.filter(o => o.status === "en_cocina").map(o => o.id);
        if (last && ids.some(id => !last.includes(id))) { C.beep(); setTimeout(C.beep, 700); toast("🔔 ¡Pedido nuevo para cocina!"); }
        last = ids;
        [["en_cocina", 1], ["preparando", 2], ["listo", 3]].forEach(([st, n]) => {
          const l = list.filter(o => o.status === st);
          $("#c" + n).innerHTML = l.length ? l.map(kcard).join("") : '<div class="kempty">—</div>'; $("#n" + n).textContent = l.length || "";
        });
        if (mapOn && M) M.update(await api("GET", "/admin/live"));
      } catch (e) { $("#kInfo").textContent = "🔴 " + e.message; }
    };
    $("#view").onclick = async e => { const b = e.target.closest("[data-st]"); if (!b) return; b.disabled = true; try { await api("POST", `/admin/orders/${b.dataset.st}/status`, { status: b.dataset.v }); await load(); } catch (er) { fail(er); b.disabled = false; } };
    if ($("#kSel")) $("#kSel").onchange = e => { localStorage.setItem("cc_kitchen", e.target.value); window.dispatchEvent(new HashChangeEvent("hashchange")); };
    $("#kFull").onclick = () => { const d = document.documentElement; if (!document.fullscreenElement) (d.requestFullscreen || d.webkitRequestFullscreen || (() => {})).call(d); else document.exitFullscreen(); };
    $("#kMapB").onclick = async () => {
      mapOn = !mapOn; $("#kMapBox").hidden = !mapOn;
      if (mapOn && !M) { try { await leaflet(); M = liveMap($("#kMap"), { orders: false }); } catch (er) { return fail(er); } }
      if (mapOn) { M.resize(); M.update(await api("GET", "/admin/live")); }
    };
    keepAwake();
    await load(); timer = setInterval(load, 5000);
    C.setLeave(() => { clearInterval(timer); if (M) M.map.remove(); });
  };

  // ================= REPARTIDOR =================
  // El GPS sigue mientras esté en turno aunque cambie de pantalla dentro del panel.
  const gps = { on: false, watch: null, last: null, sentAt: 0, err: "", hb: null };
  async function sendPos(force) {
    if (!gps.on || !gps.last) return;
    if (!force && Date.now() - gps.sentAt < 9000) return;
    const c = gps.last.coords; gps.sentAt = Date.now();
    try { await api("POST", "/admin/rider/pos", { lat: c.latitude, lon: c.longitude, acc: c.accuracy, speed: c.speed != null && c.speed >= 0 ? c.speed * 3.6 : null }); gps.err = ""; }
    catch (e) { gps.err = "No se pudo enviar la ubicación: " + e.message; }
    paintGps();
  }
  function gpsStart() {
    if (!("geolocation" in navigator)) { gps.err = "Este móvil no permite la ubicación"; return paintGps(); }
    gps.on = true; keepAwake();
    if (gps.watch == null) gps.watch = navigator.geolocation.watchPosition(p => { gps.last = p; gps.err = ""; sendPos(false); paintGps(); },
      e => { gps.err = e.code === 1 ? "Has bloqueado la ubicación. Actívala en los ajustes del navegador para este sitio." : "Buscando señal GPS…"; paintGps(); },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    clearInterval(gps.hb); gps.hb = setInterval(() => sendPos(true), 20000); // aunque esté parado, la central ve que sigue conectado
  }
  function gpsStop() { gps.on = false; if (gps.watch != null) navigator.geolocation.clearWatch(gps.watch); gps.watch = null; clearInterval(gps.hb); if (wake) { wake.release().catch(() => {}); wake = null; } }
  C.onLogout = () => { if (gps.on) api("POST", "/admin/rider/shift", { on: false }).catch(() => {}); gpsStop(); };
  function paintGps() {
    const el = $("#gpsTxt"); if (!el) return;
    el.className = "gps " + (!gps.on ? "off" : gps.err ? "w" : gps.last ? "ok" : "w");
    el.textContent = !gps.on ? "Fuera de turno: la central no te ve ni te asigna pedidos." : gps.err ? "⚠️ " + gps.err : gps.last ? `📡 Enviando tu ubicación (±${Math.round(gps.last.coords.accuracy)} m)${gps.sentAt ? " · " + new Date(gps.sentAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : ""}` : "📡 Buscando señal GPS…";
  }
  const nav = o => has(o) && o.geo_ok ? `https://www.google.com/maps/dir/?api=1&destination=${o.lat},${o.lon}&travelmode=driving` : "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(`${o.address}, ${o.cp} ${o.muni || ""}, España`);
  const navK = o => o.klat != null ? `https://www.google.com/maps/dir/?api=1&destination=${o.klat},${o.klon}` : "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(o.kaddr || o.kname || "");

  C.VIEWS.reparto = async () => {
    const st = await api("GET", "/admin/rider/me");
    if (st.on_shift && !gps.on) gpsStart();
    if (!st.on_shift && gps.on) gpsStop();
    $("#view").innerHTML = `<div class="rshift card"><div><b id="shTxt"></b><div id="gpsTxt" class="gps"></div></div><button class="btn" id="shBtn"></button></div>
      <div class="rtoday muted small" id="rToday"></div><div id="rList" class="rlist"></div>
      <p class="muted small">Deja esta pantalla abierta mientras repartes: si cierras el navegador, la central deja de verte en el mapa.</p>`;
    const paintShift = () => { $("#shTxt").textContent = gps.on ? "🟢 Estás en turno" : "⚪ Fuera de turno"; $("#shBtn").textContent = gps.on ? "Terminar turno" : "▶️ Empezar turno"; $("#shBtn").className = "btn " + (gps.on ? "ghost" : "ok"); paintGps(); };
    paintShift();
    $("#shBtn").onclick = async () => {
      const on = !gps.on;
      if (!on && LIST.some(o => o.status === "en_camino") && !(await C.confirmBox("Tienes pedidos en camino. ¿Terminar el turno igualmente?", "Terminar turno"))) return;
      try { await api("POST", "/admin/rider/shift", { on }); on ? gpsStart() : gpsStop(); paintShift(); toast(on ? "🟢 Turno empezado" : "Turno terminado"); } catch (e) { fail(e); }
    };
    let LIST = [], last = null, timer = null;
    const rcard = o => {
      const out = o.status === "en_camino";
      return `<div class="rcard ${out ? "go" : ""} ${!o.rider_seen_at ? "unseen" : ""}">
        <div class="oc-h"><b>${esc(o.code)}</b><span class="pill st-${o.status}">${esc(C.ST[o.status])}</span><span class="ago">${o.when_txt === "ya" ? "⚡ Ya" : "🕒 " + esc(o.when_txt)}</span></div>
        ${!out ? `<div class="step"><small>1 · RECOGER EN</small><b>🍳 ${esc(o.kname || "Cocina")}</b>${o.kaddr ? `<span>${esc(o.kaddr)}</span>` : ""}<a class="btn ghost sm" href="${navK(o)}" target="_blank" rel="noopener">🧭 Ir a la cocina</a></div>` : ""}
        <div class="step"><small>${out ? "ENTREGAR EN" : "2 · ENTREGAR EN"}</small><b>${esc(o.customer)}</b><span>📍 ${esc(o.address)}${o.floor ? ", " + esc(o.floor) : ""}<br>${esc(o.cp)} ${esc(o.muni || "")}</span>
          ${o.notes ? `<span class="note">📝 ${esc(o.notes)}</span>` : ""}
          <div class="acts"><a class="btn ${out ? "dark" : "ghost"} sm" href="${nav(o)}" target="_blank" rel="noopener">🧭 Navegar</a><a class="btn ghost sm" href="tel:${esc(o.phone)}">📞 Llamar</a></div></div>
        <div class="cobro">💶 Cobrar <b>${eur(o.total)}</b> · ${esc(o.pay_label)}${o.change_for ? ` · paga con ${esc(o.change_for)}` : ""}</div>
        <details><summary>${o.items.reduce((a, l) => a + l.q, 0)} producto(s)</summary><ul>${o.items.map(l => `<li>${l.q}× ${esc(l.n)}${l.opts && l.opts.length ? ` <small>(${l.opts.map(x => esc(x.n)).join(", ")})</small>` : ""}</li>`).join("")}</ul></details>
        <div class="racts">
          ${!o.rider_seen_at ? `<button class="btn dark" data-seen="${o.id}">👍 Recibido</button>` : ""}
          ${!out ? `<button class="btn" data-st="${o.id}" data-v="en_camino" ${o.status === "listo" ? "" : 'data-early="1"'}>🛵 Recogido, salgo</button>` : `<button class="btn ok" data-st="${o.id}" data-v="entregado">🎉 Entregado</button>`}
        </div></div>`;
    };
    const load = async () => {
      try {
        const [list, today] = await Promise.all([api("GET", "/admin/orders?view=activos"), api("GET", "/admin/orders?view=hoy")]);
        LIST = list.sort((a, b) => (b.status === "en_camino") - (a.status === "en_camino") || (b.status === "listo") - (a.status === "listo") || a.id - b.id);
        const ids = LIST.map(o => o.id);
        if (last && ids.some(id => !last.includes(id))) { C.beep(); setTimeout(C.beep, 600); if (navigator.vibrate) navigator.vibrate([300, 150, 300]); toast("🔔 ¡Te han asignado un pedido!"); }
        last = ids;
        const done = today.filter(o => o.status === "entregado");
        $("#rToday").textContent = `Hoy: ${done.length} entregado(s)` + (done.length ? ` · ${eur(done.reduce((a, o) => a + +o.total, 0))} cobrados` : "");
        if ($("#modal").hidden) $("#rList").innerHTML = LIST.length ? LIST.map(rcard).join("") : `<div class="empty"><div class="e">🛵</div>${gps.on ? "No tienes pedidos. Cuando la central te asigne uno, sonará un aviso." : "Pulsa «Empezar turno» para que la central te pueda asignar pedidos."}</div>`;
      } catch (e) { toast(e.message, true); }
    };
    $("#rList").onclick = async e => {
      const b = e.target.closest("button"); if (!b) return;
      try {
        if (b.dataset.seen) { b.disabled = true; await api("POST", `/admin/orders/${b.dataset.seen}/seen`); }
        else if (b.dataset.st) {
          const o = LIST.find(x => x.id === +b.dataset.st);
          if (b.dataset.v === "entregado" && !(await C.confirmBox(`¿Has entregado ${esc(o.code)} y cobrado ${eur(o.total)} (${esc(o.pay_label)})?`, "Sí, entregado"))) return;
          if (b.dataset.early && !(await C.confirmBox("La cocina aún no lo ha marcado como listo. ¿Lo tienes ya contigo?", "Sí, lo llevo"))) return;
          b.disabled = true;
          if (!o.rider_seen_at) await api("POST", `/admin/orders/${o.id}/seen`).catch(() => {});
          await api("POST", `/admin/orders/${o.id}/status`, { status: b.dataset.v }); sendPos(true);
          toast(b.dataset.v === "entregado" ? "🎉 ¡Entregado!" : "🛵 En camino: el cliente ya te ve llegar");
        }
        await load();
      } catch (er) { fail(er); b.disabled = false; }
    };
    await load(); timer = setInterval(load, 8000);
    C.setLeave(() => clearInterval(timer));
  };
})();
