// ─────────────────────────────────────────────────────────────
// js/bit_instalacion.js — Bitácora de INSTALACIÓN (pestaña "Bitácora" de la app de Instalación)
//
// Usa la misma vista Proyectos de Diseño y Fábrica. Aquí solo se elige qué columnas se ven
// y en qué orden, para que quede como lo que el equipo de instalación necesita:
//   Fecha límite, Estado, NO. OP, Fecha de Empaque, ENVIO PARA INSTALACION, INICIO DE INSTALACIÓN,
//   INSTALADORES, Nivel, Acabado.
// Las demás columnas siguen disponibles en "Columnas ▾" (apagadas).
// Va después de proyectos.js y ajustes.js, y antes de que la vista arranque.
// ─────────────────────────────────────────────────────────────
(function () {
  // [clave del campo, nombre, tipo de columna] — las que Diseño no trae de fábrica
  const EXTRA = [
    ['fecha_de_empaque', 'Fecha de Empaque', 'fecha'],
    ['envio_para_instalacion', 'ENVIO PARA INSTALACION', 'fecha'],
    ['inicio_de_instalacion', 'INICIO DE INSTALACIÓN', 'fecha'],
    ['instaladores', 'INSTALADORES', 'desplegable'],
  ];
  for (const [k, t, tipo] of EXTRA) {
    if (!PV_COLUMNAS.some(c => c.k === k)) PV_COLUMNAS.push({ k, t, tipo });
  }

  const ORDEN = ['fecha_limite', 'estado', 'no_op', 'fecha_de_empaque', 'envio_para_instalacion', 'inicio_de_instalacion',
    'instaladores', 'nivel', 'acabado'];
  const pos = k => { const i = ORDEN.indexOf(k); return i < 0 ? 999 : i; };
  PV_COLUMNAS.sort((a, b) => pos(a.k) - pos(b.k));                  // el resto conserva su orden

  // La primera vez en este navegador: solo esas columnas, ordenado por nombre, y los proyectos terminados contraídos
  window.PV_OCULTAS_INICIAL = PV_COLUMNAS.filter(c => !ORDEN.includes(c.k)).map(c => c.k);
  window.PV_ORDEN_INICIAL = { k: 'nombre', dir: 1 };
  window.PV_GRUPOS_INICIAL = { 'proyecto terminado': true };
})();
