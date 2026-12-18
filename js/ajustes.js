// ─────────────────────────────────────────────────────────────
// js/ajustes.js — Aplica a Proyectos lo que se cambia en Ajustes del portal
//
//   - nombre y color de las prioridades (config.prioridades)
//   - campos nuevos: aparecen como columna (apagada de entrada) y en los filtros
//   - campos desactivados: desaparecen de las columnas y de los filtros
//   - estados, colores y opciones: se vuelven a leer cada vez que se recarga
//     (antes solo se leían al abrir la página)
//
// Si algo falla aquí, Proyectos sigue funcionando como antes.
// Necesita proyectos.js (y vistas.js) cargados antes.
// ─────────────────────────────────────────────────────────────
(function () {
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;   // es una const global, no está en window
  if (!V || typeof V.cargar !== 'function') return;

  // tipo de campo (portal) → tipo de columna (Proyectos)
  const TM = { fecha: 'fecha', numero: 'numero', texto: 'texto', texto_largo: 'texto', desplegable: 'desplegable', adjunto: 'adjunto', emoji: 'numero', casilla: 'casilla' };
  const VISTOS = 'pv-campos-vistos' + PV_CONFIG.sufijo;

  const leerVistos = () => {
    try { return new Set(JSON.parse(localStorage.getItem(VISTOS) || '[]')); } catch (e) { return new Set(); }
  };

  async function leerMeta() {
    const sb = V.sb;
    if (!sb) return null;
    const [rc, rg] = await Promise.all([
      sb.from('campos').select('clave, nombre, tipo, activo, area').order('orden'),
      sb.from('config').select('valor').eq('clave', 'prioridades').maybeSingle(),
    ]);
    return { campos: rc.error ? null : rc.data, prioridades: rg.error || !rg.data ? null : rg.data.valor };
  }

  // Prioridades y columnas (antes de dibujar)
  function aplicarColumnas(meta) {
    const pr = meta.prioridades;
    if (pr && typeof pr === 'object') {
      for (const k of Object.keys(PV_PRIORIDAD)) {
        const x = pr[k];
        if (!x) continue;
        if (x.t) PV_PRIORIDAD[k].t = x.t;
        if (/^#[0-9a-f]{3,8}$/i.test(x.c || '')) PV_PRIORIDAD[k].c = x.c;
      }
    }
    if (!meta.campos) return;
    const vistos = leerVistos();
    let nuevos = false;
    for (const c of meta.campos) {
      const i = PV_COLUMNAS.findIndex(x => x.k === c.clave);
      if (!c.activo) {
        if (i >= 0) PV_COLUMNAS.splice(i, 1);
        continue;
      }
      if (i >= 0) {                                      // ya existe: solo el nombre
        if (c.nombre) PV_COLUMNAS[i].t = c.nombre;
        continue;
      }
      const area = c.area || 'todas';
      if (!TM[c.tipo] || !(area === 'todas' || area === PV_CONFIG.bitacora || c.tipo === 'fecha')) continue;   // las fechas de cualquier área se pueden mostrar como columna (apagadas de entrada)
      PV_COLUMNAS.push({ k: c.clave, t: c.nombre || c.clave, tipo: TM[c.tipo] });
      if (!vistos.has(c.clave) && V.ui) { V.ui.ocultas.add(c.clave); nuevos = true; }   // apagada de entrada
      vistos.add(c.clave);
    }
    try { localStorage.setItem(VISTOS, JSON.stringify([...vistos])); } catch (e) { /* sin espacio */ }
    if (nuevos && V._guardarUI) V._guardarUI();
  }

  // Los campos desactivados no deben salir en filtros ni en exportar
  function podar(meta) {
    if (!meta.campos) return false;
    let cambio = false;
    for (const c of meta.campos) if (!c.activo && V.campos.delete(c.clave)) cambio = true;
    return cambio;
  }

  const original = V.cargar;
  V.cargar = async function () {
    // Estados, colores y opciones: se leen primero y se cambian de golpe. Si la lectura falla se quedan
    // los de antes (antes se vaciaban primero y, si algo fallaba, toda la tabla se veía en gris).
    if (!this.cargando && this.sb) {
      try {
        const [re, rc] = await Promise.all([
          this.sb.from('estados').select('aplica, clave, nombre, color, orden, tipo, etapa'),
          this.sb.from('campos').select('clave, nombre, tipo, opciones'),
        ]);
        if (!re.error && re.data && re.data.length) {
          this.estados.proyecto.clear(); this.estados.op.clear();
          re.data.forEach(e => { if (this.estados[e.aplica]) this.estados[e.aplica].set(e.clave, e); });
        }
        if (!rc.error && rc.data && rc.data.length) {
          this.campos.clear();
          rc.data.forEach(c => this.campos.set(c.clave, c));
        }
      } catch (e) { console.warn('ajustes:', e); }
    }
    let meta = null;
    try { meta = await leerMeta(); if (meta) aplicarColumnas(meta); } catch (e) { console.warn('ajustes:', e); }
    await original.apply(this, arguments);
    try { if (meta && podar(meta) && this.visible) this.dibujar(); } catch (e) { console.warn('ajustes:', e); }
  };
})();
