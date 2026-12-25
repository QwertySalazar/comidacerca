# ComidaCerca

Web pública de ComidaCerca: los clientes ven la carta, comprueban si llegamos a su código postal, hacen el pedido y conocen el negocio.

**Versión de trabajo:** la carta y los precios son de ejemplo, y el pedido todavía no se envía a la central.

- `index.html`, `style.css`, `app.js`: la web
- `menu.js`: carta, precios y envío (editar aquí)
- `zonas.js`: códigos postales por ciudad (añadir ciudades nuevas aquí)

## Logo y marca
- `marca/`: logo en SVG y PNG, iconos de app, imágenes para redes y `comidacerca-logo.zip` con todo
- Manual de marca: https://qwertysalazar.github.io/comidacerca/marca/
- Para regenerarlo: `NODE_PATH=<carpeta con opentype.js y puppeteer-core> node tools/logo/generar.js` (fuente Poppins, licencia OFL en `tools/logo/OFL.txt`)
