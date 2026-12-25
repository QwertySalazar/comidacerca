# ComidaCerca

Web pública de ComidaCerca: los clientes eligen restaurante, hacen el pedido, pagan y siguen al repartidor en el mapa.

Dos modos con el mismo código:
- **Tienda real** (con base de datos): https://qwertyresto.xyz/comidacerca/ · panel en https://qwertyresto.xyz/comidacerca/admin/
- **Demo** sin servidor (datos de `data.js`, pedido simulado): https://qwertysalazar.github.io/comidacerca/

La web pide `api/public/catalog`. Si responde, usa la base de datos; si da 404 (GitHub Pages), usa los datos de ejemplo. Cualquier otro error muestra «No podemos cargar la carta».

## Archivos
- `index.html`, `style.css`, `app.js`: la web (una sola página con rutas `#/`, `#/r/<marca>`, `#/pedido`, `#/seguimiento`, `#/nosotros`, `#/creditos`)
- `data.js`: marcas, platos, opciones, ofertas, cupones y cocinas (editar aquí)
- `zonas.js`: códigos postales donde se reparte, con su municipio y centro aproximado
- `img/`: fotos optimizadas (WebP) y `creditos.js` con autor y licencia de cada una
- `fonts/`: Poppins (licencia OFL)
- `admin/`: panel (carta, marcas, platos con fotos y opciones, categorías, ofertas, cupones, cocinas, zonas, pedidos, usuarios y permisos, ajustes)
- `server/`: API en Node (`app.js`, `auth.js`, `db.js`, MariaDB/MySQL con `mysql2`). `demo_data.json` = datos de ejemplo que se pueden cargar desde Ajustes con la tienda vacía

## Servidor (Spaceship)
- App Node `~/comidacerca_api`, dirección `qwertyresto.xyz/comidacerca/api` (Setup Node.js App, Node 22)
- Variables: `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `BASE_PATH=/comidacerca/api`, `UPLOAD_DIR` (carpeta `uploads/` de la web), `ADMIN_USER`/`ADMIN_PASSWORD` (solo crean el primer propietario si no hay usuarios). **Las claves nunca van en el repo.**
- Web estática en `~/qwertyresto.xyz/comidacerca/` (todo menos `server/`, `tools/` y `README.md`). Las fotos subidas van a `uploads/` (con `.htaccess` que solo deja servir imágenes)
- Reiniciar: `touch ~/comidacerca_api/tmp/restart.txt` · Comprobar: `/comidacerca/api/health`
- Las tablas se crean solas al arrancar. Horas guardadas en UTC
- Permisos: pedidos, reparto, carta, cocinas, ofertas, informes, usuarios, ajustes. El propietario los tiene todos; cada uno solo puede dar los permisos que tiene. Un usuario con cocina asignada solo ve los pedidos de esa cocina
- Pago: al recibir el pedido (efectivo, datáfono o Bizum). No se piden ni guardan datos de tarjetas

## Logo y marca
- `marca/`: logo en SVG y PNG, iconos de app, imágenes para redes y `comidacerca-logo.zip`
- Manual de marca: https://qwertysalazar.github.io/comidacerca/marca/
- Para regenerarlo: `NODE_PATH=<carpeta con opentype.js y puppeteer-core> node tools/logo/generar.js`

## Fotos
Son de Wikimedia Commons (CC0, dominio público, CC BY y CC BY-SA). Las CC BY/BY-SA exigen citar al autor: está en la página `#/creditos`. Para la versión real hay que sustituirlas por fotos de los platos reales.
