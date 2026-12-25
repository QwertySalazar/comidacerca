// Carta de EJEMPLO: platos y precios provisionales hasta tener la carta real.
window.CC_MENU = [
  { cat: "Hamburguesas", items: [
    { id: "h1", e: "🍔", n: "Clásica", d: "Ternera, queso cheddar, lechuga, tomate y salsa de la casa", p: 9.5 },
    { id: "h2", e: "🍔", n: "Doble bacon", d: "Doble carne, doble queso y bacon crujiente", p: 12.9, tag: "Top" },
    { id: "h3", e: "🥬", n: "Veggie", d: "Burger vegetal, aguacate y cebolla caramelizada", p: 10.5 }
  ]},
  { cat: "Pizzas", items: [
    { id: "p1", e: "🍕", n: "Margarita", d: "Tomate, mozzarella y albahaca fresca", p: 9.9 },
    { id: "p2", e: "🍕", n: "Barbacoa", d: "Carne, bacon, cebolla y salsa barbacoa", p: 12.5, tag: "Top" },
    { id: "p3", e: "🍕", n: "Cuatro quesos", d: "Mozzarella, gorgonzola, parmesano y cabra", p: 12.0 }
  ]},
  { cat: "Pollo", items: [
    { id: "c1", e: "🍗", n: "Alitas (8 uds.)", d: "Picantes o barbacoa, con salsa ranchera", p: 8.5 },
    { id: "c2", e: "🍗", n: "Tiras crujientes", d: "Pechuga empanada con patatas", p: 9.0 }
  ]},
  { cat: "Bowls", items: [
    { id: "b1", e: "🥗", n: "Poke de salmón", d: "Arroz, salmón, edamame, mango y sésamo", p: 12.9 },
    { id: "b2", e: "🍛", n: "Bowl de pollo teriyaki", d: "Arroz, pollo teriyaki y verduras salteadas", p: 11.5 }
  ]},
  { cat: "Entrantes", items: [
    { id: "e1", e: "🍟", n: "Patatas fritas", d: "Ración grande con salsa a elegir", p: 3.9 },
    { id: "e2", e: "🧀", n: "Nachos con queso", d: "Guacamole, pico de gallo y jalapeños", p: 7.5 }
  ]},
  { cat: "Postres", items: [
    { id: "d1", e: "🍰", n: "Tarta de queso", d: "Cremosa, al estilo de la casa", p: 5.0 },
    { id: "d2", e: "🍫", n: "Brownie", d: "Con nueces y chocolate caliente", p: 4.5 }
  ]},
  { cat: "Bebidas", items: [
    { id: "x1", e: "🥤", n: "Refresco 33 cl", d: "Cola, naranja, limón o sin azúcar", p: 2.0 },
    { id: "x2", e: "💧", n: "Agua 50 cl", d: "Mineral natural", p: 1.5 },
    { id: "x3", e: "🍺", n: "Cerveza 33 cl", d: "Solo mayores de 18 años", p: 2.5 }
  ]}
];
window.CC_ENVIO = { coste: 1.99, gratisDesde: 25, minimo: 10 };
