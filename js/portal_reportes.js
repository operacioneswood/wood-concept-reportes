// ─────────────────────────────────────────────────────────────
// js/portal_reportes.js — Los reportes de Diseño leen del PORTAL (interruptor)
//
// Los reportes (mensual, histórico, comparar meses, equipo, estado de proyectos) piden sus
// tareas a ClickUpIntegration.fetchParsedTasks. Este archivo, SOLO si el interruptor está en
// "portal", reemplaza esa función para armar las mismas tareas desde portal.items (con la misma
// forma que da la API de ClickUp), así que ningún reporte cambia: reciben lo de siempre.
//
//   Activar:    botón 🧪 de la barra de arriba (solo administradores) o abrir con ?fuente=portal
//   Desactivar: botón 🧪 otra vez, ?fuente=clickup, o "↩ ClickUp" de la barrita de abajo
//
// En modo portal esta pantalla es de SOLO LECTURA: lo único que escribía en ClickUp
// ("Estado de proyectos" → asignar diseñador) se bloquea con un aviso.
//
// Usa la sesión de la pestaña "Proyectos" (mismo cliente del portal): hay que haber entrado ahí.
// Va al final, después de edicion.js. Si el interruptor no está en "portal", no hace nada.
// ─────────────────────────────────────────────────────────────
(function () {
  const LLAVE = 'rp_fuente';
  const LLAVE_ADM = 'rp_es_admin';
  const q = /[?&]fuente=(portal|clickup)\b/.exec(location.search);
  try {
    if (q && q[1] === 'portal') localStorage.setItem(LLAVE, 'portal');
    else if (q) localStorage.removeItem(LLAVE);
  } catch (e) { /* sin almacenamiento */ }
  let activo = false;
  try { activo = localStorage.getItem(LLAVE) === 'portal'; } catch (e) { /* nada */ }

  const limpiarCaches = () => { try { localStorage.removeItem('cu_tasks_cache'); } catch (e) { /* nada */ } };

  // ── Botón 🧪 (solo administradores) ──
  function botonFuente() {
    const caja = document.querySelector('.nav-links');
    if (!caja || document.getElementById('rp-btn-fuente')) return;
    const b = document.createElement('button');
    b.className = 'nav-btn';
    b.id = 'rp-btn-fuente';
    b.type = 'button';
    b.textContent = '🧪';
    b.title = activo ? 'Los reportes leen del PORTAL (prueba). Toca para volver a ClickUp.' : 'Los reportes leen de ClickUp. Toca para probarlos con el portal.';
    b.style.display = 'none';
    if (activo) { b.style.background = '#1f1a15'; b.style.color = '#fff'; }
    try { if (localStorage.getItem(LLAVE_ADM) === '1') b.style.display = ''; } catch (e) { /* nada */ }
    b.addEventListener('click', () => {
      try { if (activo) localStorage.removeItem(LLAVE); else localStorage.setItem(LLAVE, 'portal'); } catch (e) { /* nada */ }
      limpiarCaches();
      location.href = location.pathname;
    });
    caja.appendChild(b);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', botonFuente); else botonFuente();

  // Quién es administrador: por el usuario de la pestaña Proyectos, o preguntándole a la base con la sesión
  let consultando = false;
  function decidirAdmin(esAdm) {
    try { if (esAdm) localStorage.setItem(LLAVE_ADM, '1'); else localStorage.removeItem(LLAVE_ADM); } catch (e) { /* nada */ }
    const b = document.getElementById('rp-btn-fuente');
    if (b) b.style.display = esAdm ? '' : 'none';
    if (!esAdm && activo) {   // alguien que no es administrador no se queda en modo prueba
      try { localStorage.removeItem(LLAVE); } catch (e) { /* nada */ }
      limpiarCaches();
      location.href = location.pathname;
    }
  }
  async function revisarAdmin() {
    const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
    if (V && V.yo) { decidirAdmin(!!V.yo.es_admin); return true; }
    if (V && V.session && V.sb && !consultando) {
      consultando = true;
      try {
        const r = await V.sb.from('usuarios').select('es_admin').eq('auth_id', V.session.user.id).maybeSingle();
        if (r && r.data) { decidirAdmin(!!r.data.es_admin); return true; }
      } catch (e) { /* se vuelve a intentar */ }
      consultando = false;
    }
    return false;
  }
  const relojAdm = setInterval(async () => { if (await revisarAdmin()) clearInterval(relojAdm); }, 2500);

  if (!activo || typeof ClickUpIntegration === 'undefined') return;

  // ── Barrita de abajo ──
  function pintarBarra() {
    if (document.getElementById('rp-barra')) return;
    const b = document.createElement('div');
    b.id = 'rp-barra';
    b.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9999;background:#1f1a15;color:#fff;border-radius:12px;padding:8px 12px;font:500 12px DM Sans,Inter,sans-serif;display:flex;gap:8px;align-items:center;box-shadow:0 6px 20px rgba(0,0,0,.25)';
    b.innerHTML = '<span>🧪 Reportes leyendo del PORTAL · prueba (solo lectura)</span>'
      + '<button style="background:#fff1;border:1px solid #fff4;color:#fff;border-radius:8px;padding:3px 9px;cursor:pointer;font:inherit">↩ ClickUp</button>';
    b.querySelector('button').addEventListener('click', () => {
      try { localStorage.removeItem(LLAVE); } catch (e) { /* nada */ }
      limpiarCaches();
      location.href = location.pathname;
    });
    document.body.appendChild(b);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pintarBarra); else pintarBarra();

  // ── De portal.items a "tarea de ClickUp" ──
  // Nombres de campos que los reportes buscan → clave del campo en el portal
  const CLAVES = {
    op: 'no_op', opAlt: null, nivel: 'nivel',
    finDibujo: 'fin_de_dibujo_de_aprobacion', aprobado: 'aprobado',
    envioAprobacion: 'envio_a_aprobacion', envio: 'envio_a_fabrica',
    corrections: 'no_de_correcciones', inicioReproceso: 'inicio_reproceso',
    finReproceso: 'fin_reproceso', causaReproceso: 'causa_reproceso',
  };
  const ms = v => { const t = Date.parse(v); return isNaN(t) ? null : String(t); };

  function campoClickUp(campo, v) {
    switch (campo.tipo) {
      case 'fecha':       return ms(v);
      case 'numero':      return v === '' || v == null ? null : Number(v);
      case 'desplegable': { const o = (campo.opciones || []).find(x => x.id === v); return o ? { name: o.nombre } : null; }
      case 'casilla':     return !!v;
      case 'adjunto':     return null;
      default:            return v == null ? null : String(v);
    }
  }

  function aTarea(it, campos, usuarios) {
    const cf = [];
    const vals = it.valores || {};
    for (const clave of Object.keys(vals)) {
      const campo = campos.get(clave);
      if (!campo) continue;
      const value = campoClickUp(campo, vals[clave]);
      if (value === null || value === undefined) continue;
      cf.push({ id: clave, name: campo.nombre, type: campo.tipo, value });
    }
    return {
      id: it.id,
      name: it.nombre || '',
      status: { status: it.estado || '' },
      parent: it.tipo === 'op' ? (it.padre_id || null) : null,
      assignees: (it.asignados || []).map(id => usuarios.get(id)).filter(Boolean).map(u => ({ id: u.id, username: u.nombre })),
      start_date: it.fecha_inicio ? ms(it.fecha_inicio) : null,
      due_date: it.fecha_limite ? ms(it.fecha_limite) : null,
      date_created: it.creado_en ? ms(it.creado_en) : null,
      date_closed: it.cerrado_en ? ms(it.cerrado_en) : null,
      // Igual que ClickUp: un proyecto (sin padre) lleva el nombre de su carpeta como "cliente"
      folder: { name: 'PROYECTOS ACTIVOS' },
      list: { name: 'Portal' },
      custom_fields: cf,
    };
  }

  ClickUpIntegration.fetchParsedTasks = async function (id, opts) {
    const prog = msg => { if (opts && opts.onProgress) opts.onProgress(msg); };
    // Al abrir la página, la sincronización arranca antes que el portal: se espera hasta 12 s
    let V = null;
    for (let t0 = Date.now(); Date.now() - t0 < 12000; await new Promise(r => setTimeout(r, 250))) {
      V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
      if (V && V.sb) break;
    }
    if (!V || !V.sb) throw new Error('El portal todavía no está listo. Espera unos segundos y vuelve a sincronizar.');
    prog('Leyendo del portal…');
    const { data } = await V.sb.auth.getSession();
    if (!data || !data.session) throw new Error('Entra primero con Google en la pestaña "Proyectos" y vuelve a sincronizar.');
    const [rv, ru, rc] = await Promise.all([
      V.sb.rpc('vista_proyectos', { p_con_cerrados: true }),
      V.sb.from('usuarios').select('id, nombre'),
      V.sb.from('campos').select('clave, nombre, tipo, opciones'),
    ]);
    const err = rv.error || ru.error || rc.error;
    if (err) throw new Error('No se pudo leer el portal: ' + (err.message || err));
    const usuarios = new Map((ru.data || []).map(u => [u.id, u]));
    const campos = new Map((rc.data || []).map(c => [c.clave, c]));
    const d = rv.data || { proyectos: [], ops: [] };
    prog('Armando tareas… (' + ((d.proyectos || []).length + (d.ops || []).length) + ')');
    const rawTasks = [].concat(d.proyectos || [], d.ops || []).map(it => aTarea(it, campos, usuarios));

    const fieldIds = {}, fieldNames = {};
    for (const k of Object.keys(CLAVES)) {
      const clave = CLAVES[k];
      const c = clave ? campos.get(clave) : null;
      fieldIds[k] = c ? clave : null;
      fieldNames[k] = c ? c.nombre : null;
    }
    const parsedTasks = parseClickUpAPI(rawTasks, fieldIds);

    try {
      localStorage.setItem(this._SYNC_TIME_KEY, new Date().toISOString());
      localStorage.setItem(this._SYNC_COUNT_KEY, String(rawTasks.length));
    } catch (e) { /* nada */ }
    return { rawTasks, fieldIds, fieldNames, parsedTasks, resolvedLabel: 'Portal Wood Concept (prueba)', fromCache: false };
  };

  // Lo único que escribía en ClickUp: asignar diseñador en "Estado de proyectos"
  if (typeof Schedule !== 'undefined') {
    Schedule._syncAsignacion = async function () {
      alert('Modo prueba del portal: esta pantalla es de solo lectura. Los cambios de asignación se hacen en la pestaña "Proyectos".');
    };
  }
})();
