(() => {
  const $ = s => document.querySelector(s);
  const eur = n => n.toFixed(2).replace(".", ",") + " €";
  const ZONAS = window.CC_ZONAS, MENU = window.CC_MENU, ENVIO = window.CC_ENVIO;
  const ITEMS = {};
  MENU.forEach(c => c.items.forEach(i => (ITEMS[i.id] = i)));

  // ---- Zona por código postal
  function zonaDe(cp) {
    for (const ciudad in ZONAS) if (ZONAS[ciudad][cp]) return { ciudad, muni: ZONAS[ciudad][cp] };
    return null;
  }
  $("#cpForm").addEventListener("submit", e => {
    e.preventDefault();
    const cp = $("#cpInput").value.trim(), r = $("#cpRes");
    if (!/^\d{5}$/.test(cp)) { r.className = "cpres no"; r.textContent = "Escribe un código postal de 5 números."; return; }
    const z = zonaDe(cp);
    if (z) { r.className = "cpres ok"; r.textContent = `✅ ¡Sí llegamos a ${cp} (${z.muni})! Elige tus platos.`; localStorage.setItem("cc_cp", cp); $("#checkout").cp.value = cp; }
    else { r.className = "cpres no"; r.textContent = `😔 Aún no llegamos a ${cp}. Estamos creciendo, ¡pronto!`; }
  });

  // ---- Carta
  const chips = $("#chips"), menu = $("#menu");
  const slug = s => "cat-" + s.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
  chips.innerHTML = MENU.map((c, i) => `<button data-t="${slug(c.cat)}" class="${i ? "" : "on"}">${c.cat}</button>`).join("");
  menu.innerHTML = MENU.map(c => `
    <div class="cat" id="${slug(c.cat)}"><h3>${c.cat}</h3><div class="grid">
    ${c.items.map(i => `
      <div class="dish"><div class="em">${i.e}</div><div class="info">
        <b>${i.n}${i.tag ? `<span class="tag">${i.tag}</span>` : ""}</b>
        <p>${i.d}</p>
        <div class="foot"><span class="price">${eur(i.p)}</span><button class="add" data-id="${i.id}" aria-label="Añadir ${i.n}">+</button></div>
      </div></div>`).join("")}
    </div></div>`).join("");
  chips.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    document.getElementById(b.dataset.t).scrollIntoView({ behavior: "smooth" });
  });
  const obs = new IntersectionObserver(es => es.forEach(en => {
    if (!en.isIntersecting) return;
    chips.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.t === en.target.id));
  }), { rootMargin: "-40% 0px -55% 0px" });
  document.querySelectorAll(".cat").forEach(c => obs.observe(c));

  // ---- Zonas
  $("#ciudades").innerHTML = Object.keys(ZONAS).map(ciudad => {
    const munis = [...new Set(Object.values(ZONAS[ciudad]))];
    return `<div class="ciudad"><h3>📍 ${ciudad}</h3><div class="munis">${munis.map(m => `<span>${m}</span>`).join("")}</div></div>`;
  }).join("");

  // ---- Pedido
  let cart = {};
  try { cart = JSON.parse(localStorage.getItem("cc_cart")) || {}; } catch (e) {}
  for (const id in cart) if (!ITEMS[id]) delete cart[id];
  const save = () => localStorage.setItem("cc_cart", JSON.stringify(cart));
  const count = () => Object.values(cart).reduce((a, b) => a + b, 0);
  const subtotal = () => Object.entries(cart).reduce((a, [id, q]) => a + ITEMS[id].p * q, 0);
  const envio = s => (s >= ENVIO.gratisDesde ? 0 : ENVIO.coste);

  function render() {
    $("#cartCount").textContent = count();
    const ids = Object.keys(cart);
    $("#checkout").hidden = !ids.length;
    if (!ids.length) { $("#cartList").innerHTML = `<div class="empty">🛒<br>Tu pedido está vacío.<br>Añade algo rico de la carta.</div>`; $("#totals").innerHTML = ""; return; }
    $("#cartList").innerHTML = ids.map(id => { const i = ITEMS[id], q = cart[id]; return `
      <div class="line"><span>${i.e}</span><div class="ln">${i.n}<br><small>${eur(i.p * q)}</small></div>
      <div class="qty"><button data-m="${id}">−</button><b>${q}</b><button data-p="${id}">+</button></div></div>`; }).join("");
    const s = subtotal(), env = envio(s), falta = ENVIO.gratisDesde - s;
    $("#totals").innerHTML = `
      <div><span>Subtotal</span><span>${eur(s)}</span></div>
      <div><span>Envío</span><span>${env ? eur(env) : "Gratis"}</span></div>
      ${falta > 0 ? `<span class="hint">Te faltan ${eur(falta)} para el envío gratis</span>` : ""}
      <div class="tot"><span>Total</span><span>${eur(s + env)}</span></div>`;
    const go = $(".go");
    go.disabled = s < ENVIO.minimo;
    go.textContent = s < ENVIO.minimo ? `Pedido mínimo ${eur(ENVIO.minimo)}` : `Hacer pedido · ${eur(s + env)}`;
  }
  function add(id, d) {
    cart[id] = (cart[id] || 0) + d;
    if (cart[id] <= 0) delete cart[id];
    save(); render();
    if (d > 0) { const b = $("#openCart"); b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump"); }
  }
  menu.addEventListener("click", e => { const b = e.target.closest(".add"); if (b) add(b.dataset.id, 1); });
  $("#cartList").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.p) add(b.dataset.p, 1); else if (b.dataset.m) add(b.dataset.m, -1);
  });

  const open = on => { $("#drawer").classList.toggle("on", on); $("#veil").classList.toggle("on", on); };
  $("#openCart").onclick = () => open(true);
  $("#closeCart").onclick = $("#veil").onclick = () => open(false);
  document.addEventListener("keydown", e => e.key === "Escape" && open(false));

  const f = $("#checkout");
  const cpGuardado = localStorage.getItem("cc_cp");
  if (cpGuardado) f.cp.value = cpGuardado;
  f.addEventListener("submit", e => {
    e.preventDefault();
    const err = $("#err"); err.textContent = "";
    const cp = f.cp.value.trim(), tel = f.tel.value.replace(/\D/g, "");
    if (tel.length < 9) { err.textContent = "Revisa el teléfono."; return; }
    if (!zonaDe(cp)) { err.textContent = `Aún no repartimos en el código postal ${cp || "indicado"}.`; return; }
    const s = subtotal(), total = s + envio(s);
    $("#doneTxt").textContent = `Gracias, ${f.nombre.value.trim()}. Total ${eur(total)} (${f.pago.value}). Te avisaremos al ${f.tel.value.trim()} con el enlace para seguir tu pedido.`;
    $("#done").hidden = false;
    cart = {}; save(); render(); open(false);
    f.notas.value = "";
  });
  $("#doneOk").onclick = () => ($("#done").hidden = true);

  $("#year").textContent = new Date().getFullYear();
  render();
})();
