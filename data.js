// DATOS DE EJEMPLO: marcas, platos y precios provisionales hasta tener los reales.
(() => {
  const SALSAS = { t: "Salsa", tipo: "uno", req: false, items: [{ n: "Sin salsa" }, { n: "Barbacoa" }, { n: "Ranchera" }, { n: "Picante" }, { n: "Alioli", p: 0.5 }] };
  const BEBIDA = { t: "¿Añades bebida?", tipo: "uno", req: false, items: [{ n: "Sin bebida" }, { n: "Refresco 33 cl", p: 2 }, { n: "Agua 50 cl", p: 1.5 }, { n: "Limonada casera", p: 3.2 }] };
  const EXTRAS_BURGER = { t: "Extras", tipo: "varios", max: 4, items: [{ n: "Queso cheddar", p: 1 }, { n: "Bacon crujiente", p: 1.5 }, { n: "Huevo", p: 1 }, { n: "Cebolla caramelizada", p: 0.8 }, { n: "Jalapeños", p: 0.6 }] };
  const PUNTO = { t: "Punto de la carne", tipo: "uno", req: true, items: [{ n: "Al punto" }, { n: "Poco hecha" }, { n: "Muy hecha" }] };
  const TAMANO = { t: "Tamaño", tipo: "uno", req: true, items: [{ n: "Mediana (30 cm)" }, { n: "Familiar (40 cm)", p: 4.5 }] };
  const EXTRAS_PIZZA = { t: "Ingredientes extra", tipo: "varios", max: 5, items: [{ n: "Mozzarella extra", p: 1.2 }, { n: "Champiñones", p: 1 }, { n: "Jamón york", p: 1.2 }, { n: "Aceitunas", p: 0.8 }, { n: "Rúcula", p: 0.8 }] };
  const BASE_POKE = { t: "Base", tipo: "uno", req: true, items: [{ n: "Arroz de sushi" }, { n: "Arroz integral" }, { n: "Quinoa", p: 0.8 }, { n: "Mezclum de lechugas" }] };
  const TOPPING_POKE = { t: "Toppings extra", tipo: "varios", max: 3, items: [{ n: "Aguacate", p: 1.2 }, { n: "Mango", p: 0.8 }, { n: "Edamame", p: 0.8 }, { n: "Cebolla crujiente", p: 0.5 }] };
  const PIEZAS = { t: "Cantidad", tipo: "uno", req: true, items: [{ n: "6 piezas" }, { n: "10 piezas", p: 3.5 }, { n: "16 piezas", p: 7.5 }] };
  const PICANTE = { t: "Nivel de picante", tipo: "uno", req: true, items: [{ n: "Suave" }, { n: "Medio" }, { n: "Muy picante 🌶️" }] };

  window.CC_RESTAURANTES = [
    {
      id: "smash", nombre: "Smash & Co.", tipo: "Hamburguesas · Americana", cat: ["hamburguesas"],
      cover: "cover-smash", color: "#1d1a17", rating: 4.7, opiniones: 1240, tiempo: [20, 30], envio: 0, minimo: 10,
      promo: "Envío gratis", destacado: true,
      platos: [
        { id: "sm1", sec: "Hamburguesas", n: "La Clásica", d: "Doble smash de ternera, cheddar, cebolla roja, pepinillo y salsa de la casa en pan brioche.", p: 9.9, img: "smash-clasica", pop: true, op: [PUNTO, EXTRAS_BURGER, BEBIDA] },
        { id: "sm2", sec: "Hamburguesas", n: "Doble Cheese", d: "Dos carnes de 120 g, doble cheddar fundido, cebolla y salsa especial.", p: 12.5, img: "smash-doble", pop: true, op: [PUNTO, EXTRAS_BURGER, BEBIDA] },
        { id: "sm3", sec: "Hamburguesas", n: "Bacon & Fries", d: "Burger con bacon crujiente, lechuga y tomate, con patatas fritas y salsa.", p: 13.9, img: "smash-bacon", op: [PUNTO, SALSAS, BEBIDA] },
        { id: "sm4", sec: "Hamburguesas", n: "Green Burger", d: "Hamburguesa vegetal, pepino, tomate, lechuga y mayonesa de hierbas.", p: 11.5, img: "smash-veggie", tag: "Vegetariana", op: [EXTRAS_BURGER, BEBIDA] },
        { id: "sm5", sec: "Menús", n: "Menú para llevar", d: "Clásica + patatas + bebida. Perfecto para comer donde quieras.", p: 14.5, img: "smash-menu", tag: "Ahorra 2 €", op: [PUNTO, BEBIDA] },
        { id: "sm6", sec: "Para acompañar", n: "Patatas cajún", d: "Patatas finas con especias cajún y salsa a elegir.", p: 4.2, img: "smash-patatas", op: [SALSAS] },
        { id: "sm7", sec: "Bebidas", n: "Limonada casera", d: "Limón natural, hierbabuena y un toque de azúcar de caña.", p: 3.2, img: "bebida-limonada" }
      ]
    },
    {
      id: "forno", nombre: "Forno Bello", tipo: "Pizzas · Italiana", cat: ["pizza"],
      cover: "cover-forno", color: "#2f6b3a", rating: 4.8, opiniones: 980, tiempo: [25, 35], envio: 1.49, minimo: 12,
      promo: "2x1 los martes", destacado: true,
      platos: [
        { id: "fo1", sec: "Pizzas clásicas", n: "Margherita", d: "Tomate San Marzano, mozzarella fior di latte, albahaca fresca y aceite de oliva.", p: 10.5, img: "forno-margarita", pop: true, tag: "Vegetariana", op: [TAMANO, EXTRAS_PIZZA] },
        { id: "fo2", sec: "Pizzas clásicas", n: "Napoletana", d: "Masa de 48 h, borde alto y tostado, tomate y mozzarella.", p: 11.5, img: "forno-napoli", op: [TAMANO, EXTRAS_PIZZA] },
        { id: "fo3", sec: "Pizzas clásicas", n: "Quattro Formaggi", d: "Mozzarella, gorgonzola, parmesano y queso de cabra.", p: 12.9, img: "forno-quesos", pop: true, op: [TAMANO, EXTRAS_PIZZA] },
        { id: "fo4", sec: "Especiales", n: "Diavola", d: "Salami picante, mozzarella, tomate y albahaca.", p: 12.5, img: "forno-diavola", tag: "Picante", op: [TAMANO, EXTRAS_PIZZA] },
        { id: "fo5", sec: "Especiales", n: "Pizza de la casa", d: "Nuestra receta: tomate, mozzarella, albahaca y aceite de ajo.", p: 13.5, img: "forno-casa", op: [TAMANO, EXTRAS_PIZZA] },
        { id: "fo6", sec: "Bebidas", n: "Limonada de lima y menta", d: "Lima exprimida, menta fresca y hielo.", p: 3.4, img: "bebida-lima" }
      ]
    },
    {
      id: "poke", nombre: "Poke Lab", tipo: "Poke · Saludable", cat: ["poke", "saludable"],
      cover: "cover-poke", color: "#0f6e6e", rating: 4.6, opiniones: 712, tiempo: [20, 30], envio: 1.99, minimo: 12,
      promo: "-20% primer pedido",
      platos: [
        { id: "po1", sec: "Pokes", n: "Poke de salmón", d: "Salmón fresco, aguacate, edamame, mango, alga wakame y salsa ponzu.", p: 12.9, img: "poke-salmon", pop: true, op: [BASE_POKE, TOPPING_POKE] },
        { id: "po2", sec: "Pokes", n: "Poke de atún", d: "Atún rojo marinado, cebolleta, sésamo, pepino y mayonesa picante.", p: 13.9, img: "poke-atun", op: [BASE_POKE, TOPPING_POKE] },
        { id: "po3", sec: "Pokes", n: "Poke mixto", d: "Salmón y atún, edamame, maíz, zanahoria y alga nori.", p: 14.5, img: "poke-mixto", pop: true, op: [BASE_POKE, TOPPING_POKE] },
        { id: "po4", sec: "Veggie", n: "Poke de tofu", d: "Tofu crujiente, aguacate, edamame, pepino, mango y salsa teriyaki.", p: 11.5, img: "poke-tofu", tag: "Vegano", op: [BASE_POKE, TOPPING_POKE] },
        { id: "po5", sec: "Calientes", n: "Bowl teriyaki", d: "Pollo teriyaki, arroz, maíz dulce y pepino.", p: 11.9, img: "poke-teriyaki", op: [BASE_POKE] },
        { id: "po6", sec: "Bebidas", n: "Limonada casera", d: "Limón natural y hierbabuena.", p: 3.2, img: "bebida-limonada" }
      ]
    },
    {
      id: "crispy", nombre: "Crispy Pollo", tipo: "Pollo frito · Alitas", cat: ["pollo"],
      cover: "cover-crispy", color: "#b5531c", rating: 4.5, opiniones: 1530, tiempo: [25, 35], envio: 0.99, minimo: 10,
      promo: "Alitas -20%", destacado: true,
      platos: [
        { id: "cr1", sec: "Pollo frito", n: "Cubo crujiente", d: "Pollo marinado 12 h y frito al momento, con nuestra mezcla de 11 especias.", p: 11.9, img: "crispy-cubo", pop: true, op: [PIEZAS, SALSAS, BEBIDA] },
        { id: "cr2", sec: "Alitas", n: "Alitas búfalo", d: "Alitas bañadas en salsa búfalo con dip de queso azul.", p: 8.9, img: "crispy-alitas", pop: true, tag: "-20%", op: [PIEZAS, PICANTE] },
        { id: "cr3", sec: "Alitas", n: "Alitas barbacoa", d: "Alitas glaseadas en barbacoa ahumada, con salsa ranchera.", p: 8.9, img: "crispy-bbq", tag: "-20%", op: [PIEZAS] },
        { id: "cr4", sec: "Pollo frito", n: "Tiras con patatas", d: "Tiras de pechuga empanadas, patatas onduladas y kétchup.", p: 9.5, img: "crispy-tiras", op: [SALSAS, BEBIDA] },
        { id: "cr5", sec: "Pollo frito", n: "Pollo coreano", d: "Bocados de pollo crujiente con salsa coreana dulce y picante.", p: 10.5, img: "crispy-coreano", tag: "Picante", op: [PICANTE] }
      ]
    },
    {
      id: "taqueria", nombre: "La Taquería", tipo: "Mexicana · Tacos", cat: ["mexicano"],
      cover: "cover-taqueria", color: "#a3172f", rating: 4.7, opiniones: 865, tiempo: [25, 40], envio: 1.49, minimo: 12,
      platos: [
        { id: "ta1", sec: "Tacos", n: "Tacos al pastor (3)", d: "Cerdo adobado, piña, cebolla, cilantro y lima en tortilla de maíz.", p: 9.5, img: "taco-pastor", pop: true, op: [PICANTE] },
        { id: "ta2", sec: "Tacos", n: "Tacos mixtos (3)", d: "Uno de pollo, uno de ternera y uno de cochinita, con salsas caseras.", p: 10.5, img: "taco-mixtos", op: [PICANTE] },
        { id: "ta3", sec: "Tacos", n: "Tostadas de cochinita", d: "Cochinita pibil, cebolla morada encurtida y rábano.", p: 9.9, img: "taco-cochinita", op: [PICANTE] },
        { id: "ta4", sec: "Para compartir", n: "Nachos completos", d: "Totopos, queso fundido, frijoles, pico de gallo, guacamole y crema.", p: 11.5, img: "taco-nachos", pop: true },
        { id: "ta5", sec: "Para compartir", n: "Nachos con guacamole", d: "Totopos, carne picada, pico de gallo y guacamole casero.", p: 10.9, img: "taco-guaca" }
      ]
    },
    {
      id: "dulce", nombre: "Dulce Bocado", tipo: "Postres · Café", cat: ["postres"],
      cover: "cover-dulce", color: "#8a3b62", rating: 4.9, opiniones: 540, tiempo: [15, 25], envio: 1.99, minimo: 8,
      promo: "Nuevo",
      platos: [
        { id: "du1", sec: "Tartas", n: "Tarta de queso con fresa", d: "Cremosa, horneada lentamente y con coulis de fresa natural.", p: 5.5, img: "dulce-fresa", pop: true },
        { id: "du2", sec: "Tartas", n: "Tarta de queso y arándanos", d: "Base de galleta y mermelada casera de arándanos.", p: 5.5, img: "dulce-arandanos" },
        { id: "du3", sec: "Tartas", n: "Tarta de limón y frutos rojos", d: "Crema de limón, bizcocho suave y frambuesas.", p: 5.2, img: "dulce-limon" },
        { id: "du4", sec: "Brownies", n: "Brownie de cacahuete", d: "Chocolate intenso con capa de crema de cacahuete.", p: 4.5, img: "dulce-brownie", pop: true },
        { id: "du5", sec: "Brownies", n: "Brownie de avellanas", d: "Brownie húmedo con avellanas tostadas.", p: 4.5, img: "dulce-avellana" }
      ]
    }
  ];

  window.CC_CATEGORIAS = [
    { id: "hamburguesas", n: "Hamburguesas", img: "smash-doble" },
    { id: "pizza", n: "Pizza", img: "forno-margarita" },
    { id: "pollo", n: "Pollo", img: "crispy-cubo" },
    { id: "poke", n: "Poke", img: "poke-salmon" },
    { id: "mexicano", n: "Mexicano", img: "taco-pastor" },
    { id: "saludable", n: "Saludable", img: "poke-tofu" },
    { id: "postres", n: "Postres", img: "dulce-fresa" }
  ];

  window.CC_PROMOS = [
    { img: "promo-pizza", t: "2x1 en pizzas", s: "Todos los martes en Forno Bello", r: "forno", c: "#2f6b3a" },
    { img: "promo-alitas", t: "Alitas al 20 %", s: "Búfalo o barbacoa en Crispy Pollo", r: "crispy", c: "#b5531c" },
    { img: "promo-envio", t: "Envío gratis", s: "En pedidos desde 25 €", r: null, c: "#e8452c" }
  ];

  // Cocinas (ubicación aproximada de la zona, no la dirección exacta)
  window.CC_COCINAS = [
    { n: "Cocina Norte", lat: 40.4675, lon: -3.6890 },
    { n: "Cocina Fuencarral", lat: 40.4950, lon: -3.7000 },
    { n: "Cocina Alcorcón", lat: 40.3470, lon: -3.8250 }
  ];

  window.CC_ENVIO = { gratisDesde: 25, servicio: 0.49 };
  window.CC_CUPONES = { BIENVENIDA: { t: "5 € de descuento", v: 5, min: 15 }, CERCA10: { t: "10 % de descuento", pct: 10, min: 0 } };
})();
