// ─────────────────────────────────────────────────────────────
// js/bit_instalacion.js — Bitácora de INSTALACIÓN (pestaña "Bitácora" de la app de Instalación)
//
// Usa la misma vista Proyectos de Diseño y Fábrica. Aquí solo se elige qué columnas se ven
// y en qué orden, para que quede como lo que el equipo de instalación necesita:
//   Fecha límite, Estado, NO. OP, Fecha de Empaque, ENVIO PARA INSTALACION, INICIO DE INSTALACIÓN,
//   FIN DE INSTALACIÓN, INSTALADORES, Nivel, Acabado.
// Las demás columnas siguen disponibles en "Columnas ▾" (apagadas).
// Además, solo muestra lo que está en fábrica o en instalación: OPs desde "enviado a fábrica"
// en adelante, y los proyectos que tengan al menos una así (Diseño y Ventas no aparecen aquí).
// Va después de proyectos.js y ajustes.js, y antes de que la vista arranque.
// ─────────────────────────────────────────────────────────────
(function () {
  // [clave del campo, nombre, tipo de columna] — las que Diseño no trae de fábrica
  const EXTRA = [
    ['fecha_de_empaque', 'Fecha de Empaque', 'fecha'],
    ['envio_para_instalacion', 'ENVIO PARA INSTALACION', 'fecha'],
    ['inicio_de_instalacion', 'INICIO DE INSTALACIÓN', 'fecha'],
    ['fin_de_instalacion', 'FIN DE INSTALACIÓN', 'fecha'],
    ['instaladores', 'INSTALADORES', 'desplegable'],
  ];
  for (const [k, t, tipo] of EXTRA) {
    if (!PV_COLUMNAS.some(c => c.k === k)) PV_COLUMNAS.push({ k, t, tipo });
  }

  const ORDEN = ['fecha_limite', 'estado', 'no_op', 'fecha_de_empaque', 'envio_para_instalacion', 'inicio_de_instalacion',
    'fin_de_instalacion', 'instaladores', 'nivel', 'acabado'];
  const pos = k => { const i = ORDEN.indexOf(k); return i < 0 ? 999 : i; };
  PV_COLUMNAS.sort((a, b) => pos(a.k) - pos(b.k));                  // el resto conserva su orden

  // La primera vez en este navegador: solo esas columnas, ordenado por nombre, y los proyectos terminados contraídos
  window.PV_OCULTAS_INICIAL = PV_COLUMNAS.filter(c => !ORDEN.includes(c.k)).map(c => c.k);
  window.PV_ORDEN_INICIAL = { k: 'nombre', dir: 1 };
  window.PV_GRUPOS_INICIAL = { 'proyecto terminado': true };

  // Solo fábrica e instalación: quita las OPs anteriores a "enviado a fábrica" y los proyectos que se quedan sin OPs
  function soloFabricaEInstalacion(V) {
    const d = V.datos;
    if (!d || d._soloFabInst || !V.estados || !V.estados.op) return;
    const desde = V.estados.op.get('enviado a fábrica');
    if (!desde) return;                                              // si el estado no existe, no se filtra nada
    const orden = o => { const e = V.estados.op.get(o.estado_base || o.estado); return e ? e.orden : 9999; };
    if (!V.ui || !V.ui.cerrados) {
      // Las OPs completadas se ven siempre (sin "Mostrar cerrados"); los proyectos ya terminados no, salvo con ese botón
      const fuera = new Set(d.proyectos.filter(p => p.estado === 'proyecto terminado').map(p => p.id));
      d.proyectos = d.proyectos.filter(p => !fuera.has(p.id));
      d.ops = d.ops.filter(o => !fuera.has(o.padre_id));
    }
    d.ops = d.ops.filter(o => orden(o) >= desde.orden);
    const con = new Set(d.ops.map(o => o.padre_id));
    d.proyectos = d.proyectos.filter(p => con.has(p.id));
    V.opsDe = new Map();
    for (const o of d.ops) {
      if (!V.opsDe.has(o.padre_id)) V.opsDe.set(o.padre_id, []);
      V.opsDe.get(o.padre_id).push(o);
    }
    d._soloFabInst = true;
  }
  // Pide siempre las OPs completadas al portal (aunque "Mostrar cerrados" esté apagado); el filtro de arriba quita los proyectos terminados
  if (typeof VistaProyectos !== 'undefined' && typeof VistaProyectos.cargar === 'function') {
    const cargarOriginal = VistaProyectos.cargar;
    VistaProyectos.cargar = function () {
      const sb = this.sb;
      if (sb && !sb._pvConCompletadas) {
        const rpc = sb.rpc.bind(sb);
        sb.rpc = (nombre, args, ...resto) => rpc(nombre, nombre === 'vista_proyectos' && args ? Object.assign({}, args, { p_con_cerrados: true }) : args, ...resto);
        sb._pvConCompletadas = true;
      }
      return cargarOriginal.apply(this, arguments);
    };
  }
  if (typeof VistaProyectos !== 'undefined' && typeof VistaProyectos.dibujar === 'function') {
    const dibujarOriginal = VistaProyectos.dibujar;
    VistaProyectos.dibujar = function () {
      try { soloFabricaEInstalacion(this); } catch (e) { console.error('Bitácora de Instalación: filtro', e); }
      return dibujarOriginal.apply(this, arguments);
    };
  }
})();
