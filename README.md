# ComidaCerca

Web pública de ComidaCerca: los clientes eligen restaurante, hacen el pedido, pagan y siguen al repartidor en el mapa.

**Versión de prueba:** marcas, carta, precios y fotos son de ejemplo. El pago y el seguimiento están simulados y el pedido todavía no llega a la central.

Ver: https://qwertysalazar.github.io/comidacerca/

## Archivos
- `index.html`, `style.css`, `app.js`: la web (una sola página con rutas `#/`, `#/r/<marca>`, `#/pedido`, `#/seguimiento`, `#/nosotros`, `#/creditos`)
- `data.js`: marcas, platos, opciones, ofertas, cupones y cocinas (editar aquí)
- `zonas.js`: códigos postales donde se reparte, con su municipio y centro aproximado
- `img/`: fotos optimizadas (WebP) y `creditos.js` con autor y licencia de cada una
- `fonts/`: Poppins (licencia OFL)

## Logo y marca
- `marca/`: logo en SVG y PNG, iconos de app, imágenes para redes y `comidacerca-logo.zip`
- Manual de marca: https://qwertysalazar.github.io/comidacerca/marca/
- Para regenerarlo: `NODE_PATH=<carpeta con opentype.js y puppeteer-core> node tools/logo/generar.js`

## Fotos
Son de Wikimedia Commons (CC0, dominio público, CC BY y CC BY-SA). Las CC BY/BY-SA exigen citar al autor: está en la página `#/creditos`. Para la versión real hay que sustituirlas por fotos de los platos reales.
