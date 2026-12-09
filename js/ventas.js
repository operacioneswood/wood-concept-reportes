// ─────────────────────────────────────────────────────────────
// js/ventas.js — Bitácora de Ventas (ventas.html)
//
// Usa la misma vista Proyectos de Diseño. Aquí solo se deja como la vista
// "Ventas" de ClickUp:
//   · columnas, en este orden: Estado, NO. OP, Nivel, Prioridad,
//     CIERRE DE VENTA, ENTREGA ESTIMADA, ACABADO, COMENTARIOS/PENDIENTE
//   · agrupada por estado, ordenada por CIERRE DE VENTA (de más viejo a más nuevo)
//   · sin filtro; las subtareas (OPs) contraídas
// Las demás columnas siguen disponibles en "Columnas ▾" (apagadas).
// Va después de proyectos.js y ajustes.js, y antes de que la vista arranque.
// ─────────────────────────────────────────────────────────────
(function () {
  const ORDEN = ['estado', 'no_op', 'nivel', 'prioridad', 'cierre_de_venta', 'entrega_estimada', 'acabado', 'comentarios_pendiente'];

  // En Diseño ese campo no es una columna fija: aquí sí
  if (!PV_COLUMNAS.some(c => c.k === 'comentarios_pendiente')) {
    PV_COLUMNAS.push({ k: 'comentarios_pendiente', t: 'COMENTARIOS/PENDIENTE', tipo: 'texto' });
  }
  const pos = k => { const i = ORDEN.indexOf(k); return i < 0 ? 999 : i; };
  PV_COLUMNAS.sort((a, b) => pos(a.k) - pos(b.k));                  // el resto conserva su orden

  // La primera vez en este navegador: solo esas columnas, ordenado por cierre de venta
  window.PV_OCULTAS_INICIAL = PV_COLUMNAS.filter(c => !ORDEN.includes(c.k)).map(c => c.k);
  window.PV_ORDEN_INICIAL = { k: 'cierre_de_venta', dir: 1 };

  // Abre la vista al entrar (en Diseño lo hace el menú)
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.querySelector('.nav-btn[data-screen="proyectos"]');
    if (b) setTimeout(() => b.click(), 0);
  });
})();
