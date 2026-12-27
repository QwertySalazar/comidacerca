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
- Permisos: pedidos (central), cocina, reparto, carta, cocinas, ofertas, informes, usuarios, ajustes. El propietario los tiene todos; cada uno solo puede dar los permisos que tiene. Un usuario con cocina asignada solo ve los pedidos de esa cocina
- Pago: al recibir el pedido (efectivo, datáfono o Bizum). No se piden ni guardan datos de tarjetas

## Cuentas de clientes (anti-bots)
- El cliente entra o se registra con su **móvil o correo**: le llega un código de 6 cifras (10 min, 5 intentos). Sin contraseñas. Sesión de 90 días
- Código en `server/clientes.js`. Tablas `customers`, `customer_sessions`, `verify_codes` y columna `orders.customer_id` (se crean solas)
- Ajustes → «Registro rápido sin código» (temporal, activado: nombre + móvil o correo, sin comprobar; esa sesión solo ve los pedidos que haga desde que entra) y «Pedir solo con cuenta verificada». Si no hay ningún canal configurado, se puede pedir sin cuenta
- Frenos: campo trampa oculto, mínimo 2 s en el formulario, 1 código por minuto y 5 por hora por destino, 8 por hora y 25 al día por IP, 8 fallos en 15 min por IP. SMS solo a móviles de España (+34 6/7) y tope diario
- Correo: `MAIL_FROM` (ej. `ComidaCerca <no-reply@qwertyresto.xyz>`), se envía con `/usr/sbin/sendmail` del hosting (`SENDMAIL` para cambiar la ruta)
- SMS (Twilio): `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM`; `SMS_DAILY_MAX` (por defecto 150)
- Pruebas locales: `DEV_CODES=1` escribe el código en la consola en vez de enviarlo (nunca en el servidor real). `DB_PORT` para otro puerto de BD

## Premios: sellos e «invita a un amigo»
- Código en `server/premios.js`. Se configura en el panel → Ofertas y cupones → Premios para clientes
- **Tarjeta de sellos**: cada pedido entregado valorado con 5 ⭐ (con cuenta) es un sello; con 10 → cupón personal «Hamburguesa gratis» (12,25 €)
- **Invita a un amigo**: cada cliente tiene su enlace `?ref=CODIGO`. El amigo nuevo recibe 3 € para su primer pedido (desde 15 €); cuando se lo entregan, quien invitó recibe «Ración de patatas gratis» (3,95 €). No vale si el teléfono del pedido es el de quien invita; máximo 20 premios por cliente al mes
- Los premios son cupones de un solo uso con `customer_id` (solo los puede usar su dueño), caducan a los 60 días y no salen en la lista de cupones del panel

## Central, cocina y repartidores (panel)
- **📣 Marketing** (permiso ajustes): logo y portadas (`marca/marketing/`, se pueden cambiar subiendo otra imagen) y textos para perfiles (eslogan, descripciones, horario, categorías, palabras clave) con botón Copiar. Se guarda en `settings.marketing`; API `/admin/marketing`
- **🗺️ Central y mapa** (permiso pedidos): bandeja de pedidos nuevos, mapa en vivo con cocinas, pedidos y repartidores. Sugiere la cocina más cercana y el repartidor (en turno, más cerca de la cocina y con menos pedidos); la central decide. Cambiar cocina, asignar / quitar repartidor, avanzar estado, cancelar, imprimir
- **👩‍🍳 Pantalla de cocina** (permiso cocina, con su cocina asignada): solo ve lo que la central le manda; marca Preparando y Listo. Aviso sonoro, pantalla siempre encendida y mapa de repartidores
- **🛵 Mi reparto** (permiso reparto, desde el móvil): empezar / terminar turno, manda su GPS cada ~10 s mientras la página está abierta, «Recibido», «Recogido, salgo» y «Entregado», navegar y llamar
- El cliente ve en su seguimiento la posición real del repartidor cuando va de camino (señal de menos de 3 min)
- Al crear el pedido se busca el portal en CartoCiudad (`geo_ok`: 2 portal, 1 calle, 0 = centro del CP, sale como «aprox.»)
- Tabla `rider_state` (turno y última posición) y columnas `assigned_at`, `rider_seen_at`, `geo_ok` en `orders`: se crean solas al arrancar

## Logo y marca
- `marca/`: logo en SVG y PNG, iconos de app, imágenes para redes y `comidacerca-logo.zip`
- Manual de marca: https://qwertysalazar.github.io/comidacerca/marca/
- Para regenerarlo: `NODE_PATH=<carpeta con opentype.js y puppeteer-core> node tools/logo/generar.js`

## Fotos
Son de Wikimedia Commons (CC0, dominio público, CC BY y CC BY-SA). Las CC BY/BY-SA exigen citar al autor: está en la página `#/creditos`. Para la versión real hay que sustituirlas por fotos de los platos reales.
