// Genera el logo de ComidaCerca en todos los formatos.
// Uso: NODE_PATH=<carpeta con opentype.js y puppeteer-core> node tools/logo/generar.js
const fs = require("fs"), path = require("path");
const opentype = require("opentype.js");
const puppeteer = require("puppeteer-core");

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(ROOT, "marca");
fs.mkdirSync(OUT, { recursive: true });
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";

const C = { rojo: "#e8452c", rojoOsc: "#c7351f", naranja: "#ff7a3d", tinta: "#1d1a17", crema: "#fff3e8", blanco: "#ffffff" };

const buf = fs.readFileSync(path.join(__dirname, "Poppins-ExtraBold.ttf"));
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));

// ---------- Icono (viewBox 0 0 512 512)
const PIN = "M256 492C214 420 92 340 92 206A164 164 0 1 1 420 206C420 340 298 420 256 492Z";
const BOWL = "M164 214H348C348 274 308 306 256 306C204 306 164 274 164 214Z";
const RIM = "M152 200H360A10 10 0 0 1 360 222H152A10 10 0 0 1 152 200Z";
const STEAM = ["M212 180c-16-18 14-30 0-52", "M256 176c-16-18 14-32 0-58", "M300 180c-16-18 14-30 0-52"];

function icon(mode, id) {
  // mode: color | blanco (para fondo oscuro) | negro | mono-blanco
  if (mode === "color" || mode === "blanco") {
    return `<defs><linearGradient id="g${id}" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="${C.naranja}"/><stop offset=".55" stop-color="${C.rojo}"/><stop offset="1" stop-color="${C.rojoOsc}"/></linearGradient></defs>
    <path d="${PIN}" fill="url(#g${id})"/>
    <ellipse cx="170" cy="120" rx="34" ry="20" transform="rotate(-35 170 120)" fill="#fff" opacity=".28"/>
    <circle cx="256" cy="206" r="124" fill="#fff"/>
    <path d="${BOWL}" fill="${C.rojo}"/><path d="${RIM}" fill="${C.rojoOsc}"/>
    <g fill="none" stroke="${C.naranja}" stroke-width="15" stroke-linecap="round">${STEAM.map(d => `<path d="${d}"/>`).join("")}</g>`;
  }
  const col = mode === "negro" ? C.tinta : C.blanco;
  return `<defs><mask id="m${id}"><rect width="512" height="512" fill="#fff"/><circle cx="256" cy="206" r="124" fill="#000"/></mask></defs>
    <path d="${PIN}" fill="${col}" mask="url(#m${id})"/>
    <path d="${BOWL}" fill="${col}"/><path d="${RIM}" fill="${col}"/>
    <g fill="none" stroke="${col}" stroke-width="15" stroke-linecap="round">${STEAM.map(d => `<path d="${d}"/>`).join("")}</g>`;
}

// ---------- Texto en trazos (no depende de fuentes instaladas)
function word(text, size) {
  const p = font.getPath(text, 0, 0, size);
  const bb = p.getBoundingBox();
  return { d: p.toPathData(2), w: font.getAdvanceWidth(text, size), bb };
}
const FS = 200;
const W1 = word("Comida", FS), W2 = word("Cerca", FS);
const asc = -Math.min(W1.bb.y1, W2.bb.y1), desc = Math.max(W1.bb.y2, W2.bb.y2);
const textW = W1.w + W2.w - 4, textH = asc + desc;

function wordmark(x, y, mode) { // y = línea base
  const c1 = mode === "color" ? C.tinta : mode === "blanco" ? C.blanco : mode === "negro" ? C.tinta : C.blanco;
  const c2 = mode === "color" || mode === "blanco" ? C.rojo : c1;
  const c2b = mode === "blanco" ? C.naranja : c2;
  return `<g transform="translate(${x} ${y})"><path d="${W1.d}" fill="${c1}"/>
    <g transform="translate(${W1.w - 4} 0)"><path d="${W2.d}" fill="${c2b}"/></g></g>`;
}

const svg = (w, h, body, bg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w.toFixed(0)} ${h.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}">${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ""}${body}</svg>\n`;

// Horizontal: icono alto 300, texto centrado verticalmente
function horizontal(mode) {
  const IH = 340, pad = 24, gap = 24;
  const s = IH / 512;
  const tx = pad + IH * 0.86 + gap; // el pin ocupa ~86% del ancho del icono
  const w = tx + textW + pad, h = IH + pad * 2;
  const baseline = pad + IH * 0.42 + (asc - desc) / 2 + 6;
  return svg(w, h, `<g transform="translate(${pad - IH * 0.07} ${pad}) scale(${s})">${icon(mode, "h" + mode)}</g>${wordmark(tx, baseline, mode)}`);
}
function vertical(mode) {
  const IH = 470, pad = 30, gap = 6;
  const w = Math.max(textW, IH) + pad * 2;
  const h = pad + IH + gap + textH + pad;
  return svg(w, h, `<g transform="translate(${(w - IH) / 2} ${pad}) scale(${IH / 512})">${icon(mode, "v" + mode)}</g>${wordmark((w - textW) / 2, pad + IH + gap + asc, mode)}`);
}
const iconSvg = (mode, bg, scale = 1) => {
  const off = (512 - 512 * scale) / 2;
  return svg(512, 512, `<g transform="translate(${off} ${off}) scale(${scale})">${icon(mode, "i" + mode)}</g>`, bg);
};

// ---------- Archivos SVG
const files = {
  "logo.svg": horizontal("color"),
  "logo-blanco.svg": horizontal("blanco"),
  "logo-negro.svg": horizontal("negro"),
  "logo-mono-blanco.svg": horizontal("mono-blanco"),
  "logo-vertical.svg": vertical("color"),
  "logo-vertical-blanco.svg": vertical("blanco"),
  "icono.svg": iconSvg("color"),
  "icono-blanco.svg": iconSvg("mono-blanco"),
  "icono-negro.svg": iconSvg("negro"),
};
for (const [n, s] of Object.entries(files)) fs.writeFileSync(path.join(OUT, n), s);
fs.writeFileSync(path.join(ROOT, "favicon.svg"), iconSvg("color"));

// ---------- PNG con Chrome
async function main() {
  const b = await puppeteer.launch({ executablePath: CHROME });
  const pg = await b.newPage();
  async function png(svgText, w, h, file, transparent = true) {
    await pg.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    const html = `<html><body style="margin:0;background:transparent">${svgText.replace(/width="\d+" height="\d+"/, `width="${w}" height="${h}"`)}</body></html>`;
    await pg.setContent(html);
    await pg.screenshot({ path: file, omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
    return fs.readFileSync(file);
  }
  const dims = s => s.match(/viewBox="0 0 (\d+) (\d+)"/).slice(1).map(Number);

  // Logos en PNG (anchos estándar)
  for (const n of ["logo", "logo-blanco", "logo-negro", "logo-mono-blanco", "logo-vertical", "logo-vertical-blanco"]) {
    const [vw, vh] = dims(files[n + ".svg"]);
    for (const W of [600, 1200, 2400]) await png(files[n + ".svg"], W, Math.round(W * vh / vw), path.join(OUT, `${n}-${W}.png`));
  }
  for (const n of ["icono", "icono-blanco", "icono-negro"]) for (const S of [256, 512, 1024]) await png(files[n + ".svg"], S, S, path.join(OUT, `${n}-${S}.png`));

  // Favicon e iconos de app
  const ico = [];
  for (const S of [16, 32, 48]) ico.push([S, await png(iconSvg("color"), S, S, path.join(OUT, `favicon-${S}.png`))]);
  fs.copyFileSync(path.join(OUT, "favicon-32.png"), path.join(ROOT, "favicon-32.png"));
  fs.copyFileSync(path.join(OUT, "favicon-16.png"), path.join(ROOT, "favicon-16.png"));
  fs.writeFileSync(path.join(ROOT, "favicon.ico"), makeIco(ico));
  await png(iconSvg("color", C.crema, 0.8), 180, 180, path.join(ROOT, "apple-touch-icon.png"), false);
  await png(iconSvg("color"), 192, 192, path.join(OUT, "android-chrome-192.png"));
  await png(iconSvg("color"), 512, 512, path.join(OUT, "android-chrome-512.png"));
  await png(iconSvg("color", C.crema, 0.62), 512, 512, path.join(OUT, "maskable-512.png"), false);
  await png(iconSvg("color", C.crema, 0.62), 192, 192, path.join(OUT, "maskable-192.png"), false);

  // Redes sociales
  const fontUrl = "data:font/ttf;base64," + buf.toString("base64");
  async function scene(w, h, file, inner) {
    await pg.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await pg.setContent(`<html><head><style>@font-face{font-family:P;src:url('${fontUrl}')}
      body{margin:0;width:${w}px;height:${h}px;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:P,sans-serif;overflow:hidden}</style></head><body>${inner}</body></html>`);
    await pg.evaluate(() => document.fonts.ready);
    await pg.screenshot({ path: file });
  }
  const bgCrema = `background:radial-gradient(circle at 80% 10%,#ffe1d2,transparent 45%),radial-gradient(circle at 10% 100%,#ffe9d6,transparent 50%),${C.crema}`;
  await scene(1200, 630, path.join(OUT, "og-image.png"),
    `<div style="${bgCrema};position:absolute;inset:0"></div><div style="position:relative;width:820px">${files["logo.svg"].replace(/width="\d+" height="\d+"/, 'width="820" height="auto"')}</div>
     <div style="position:relative;font-size:46px;color:${C.tinta};margin-top:18px">Comida a domicilio <span style="color:${C.rojo}">cerca de ti</span></div>`);
  fs.copyFileSync(path.join(OUT, "og-image.png"), path.join(ROOT, "og-image.png"));
  await scene(1080, 1080, path.join(OUT, "perfil-redes-1080.png"),
    `<div style="${bgCrema};position:absolute;inset:0"></div><div style="position:relative;width:720px">${files["icono.svg"].replace(/width="\d+" height="\d+"/, 'width="720" height="720"')}</div>`);
  await scene(1080, 1080, path.join(OUT, "post-redes-1080.png"),
    `<div style="${bgCrema};position:absolute;inset:0"></div><div style="position:relative;width:860px">${files["logo-vertical.svg"].replace(/width="\d+" height="\d+"/, 'width="860" height="auto"')}</div>
     <div style="position:relative;font-size:52px;color:${C.tinta};margin-top:10px">Comida rica, <span style="color:${C.rojo}">cerca de ti</span></div>`);
  await scene(1500, 500, path.join(OUT, "portada-x-1500x500.png"),
    `<div style="background:${C.rojo};position:absolute;inset:0"></div><div style="position:relative;width:900px">${files["logo-mono-blanco.svg"].replace(/width="\d+" height="\d+"/, 'width="900" height="auto"')}</div>`);
  await scene(1640, 624, path.join(OUT, "portada-facebook-1640x624.png"),
    `<div style="${bgCrema};position:absolute;inset:0"></div><div style="position:relative;width:960px">${files["logo.svg"].replace(/width="\d+" height="\d+"/, 'width="960" height="auto"')}</div>`);
  await b.close();
}

// ICO con PNG dentro (formato admitido por todos los navegadores actuales)
function makeIco(list) {
  const head = Buffer.alloc(6 + 16 * list.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(list.length, 4);
  let off = head.length;
  list.forEach(([s, data], i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(s >= 256 ? 0 : s, e); head.writeUInt8(s >= 256 ? 0 : s, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(off, e + 12);
    off += data.length;
  });
  return Buffer.concat([head, ...list.map(x => x[1])]);
}

main().then(() => console.log("Listo:", fs.readdirSync(OUT).length, "archivos en marca/"));
