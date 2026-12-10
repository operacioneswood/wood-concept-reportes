// ─────────────────────────────────────────────────────────────
// js/fabrica.js — Bitácora de FÁBRICA (fabrica.html)
//
// Usa la misma vista Proyectos de Diseño. Aquí solo se deja como la vista
// "Fabrica" de ClickUp:
//   · columnas, en este orden: Fecha límite, Estado, NO. OP, ENVÍO A FÁBRICA,
//     ACABADO, RECIBIDO, Nivel, REVISADO, Extra, EBANISTA (+ inicio y fin de
//     ebanistería), PINTOR (+ entrega, inicio y fin de pintura), corte,
//     enchape y armado (inicio y fin), Fecha de Empaque
//   · agrupada por estado, ordenada por nombre, sin filtro
//   · las subtareas (OPs) contraídas
//   · grupos contraídos al entrar: diseño, en instalación, proyecto terminado
// Las demás columnas siguen disponibles en "Columnas ▾" (apagadas).
// Va después de proyectos.js y ajustes.js, y antes de que la vista arranque.
// ─────────────────────────────────────────────────────────────
(function () {
  // [clave del campo, nombre, tipo de columna] — las que Diseño no trae de fábrica
  const EXTRA = [
    ['recibido', 'RECIBIDO', 'fecha'],
    ['revisado', 'REVISADO', 'fecha'],
    ['extra', 'Extra', 'casilla'],
    ['ebanista', 'EBANISTA', 'desplegable'],
    ['inicio_ebanisteria', 'INICIO EBANISTERÍA', 'fecha'],
    ['fin_ebanisteria', 'FIN EBANISTERÍA', 'fecha'],
    ['pintor', 'PINTOR', 'desplegable'],
    ['entrega_pintura', 'Entrega Pintura', 'fecha'],
    ['inicio_pintura', 'INICIO PINTURA', 'fecha'],
    ['fin_pintura', 'FIN PINTURA', 'fecha'],
    ['inicio_corte', 'Inicio Corte', 'fecha'],
    ['fin_corte', 'Fin Corte', 'fecha'],
    ['inicio_enchape', 'Inicio Enchape', 'fecha'],
    ['fin_enchape', 'Fin Enchape', 'fecha'],
    ['inicio_armado', 'Inicio Armado', 'fecha'],
    ['fin_armado', 'Fin Armado', 'fecha'],
    ['fecha_de_empaque', 'Fecha de Empaque', 'fecha'],
  ];
  for (const [k, t, tipo] of EXTRA) {
    if (!PV_COLUMNAS.some(c => c.k === k)) PV_COLUMNAS.push({ k, t, tipo });
  }

  const ORDEN = ['fecha_limite', 'estado', 'no_op', 'envio_a_fabrica', 'acabado', 'recibido', 'nivel', 'revisado', 'extra',
    'ebanista', 'inicio_ebanisteria', 'fin_ebanisteria', 'pintor', 'entrega_pintura', 'inicio_pintura', 'fin_pintura',
    'inicio_corte', 'fin_corte', 'inicio_enchape', 'fin_enchape', 'inicio_armado', 'fin_armado', 'fecha_de_empaque'];
  const pos = k => { const i = ORDEN.indexOf(k); return i < 0 ? 999 : i; };
  PV_COLUMNAS.sort((a, b) => pos(a.k) - pos(b.k));                  // el resto conserva su orden

  // La primera vez en este navegador: solo esas columnas, ordenado por nombre, y los grupos de otras etapas contraídos
  window.PV_OCULTAS_INICIAL = PV_COLUMNAS.filter(c => !ORDEN.includes(c.k)).map(c => c.k);
  window.PV_ORDEN_INICIAL = { k: 'nombre', dir: 1 };
  window.PV_GRUPOS_INICIAL = { 'diseño': true, 'en instalación': true, 'proyecto terminado': true };

  // Abre la vista al entrar (en Diseño lo hace el menú). En Planta la pestaña se abre al tocarla.
  if (!window.PV_NO_AUTOABRIR) document.addEventListener('DOMContentLoaded', () => {
    const b = document.querySelector('.nav-btn[data-screen="proyectos"]');
    if (b) setTimeout(() => b.click(), 0);
  });
})();
