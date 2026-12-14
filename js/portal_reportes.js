// ─────────────────────────────────────────────────────────────
// js/portal_reportes.js — Los reportes de Diseño leen de la BITÁCORA
//
// Los reportes (mensual, histórico, comparar meses, equipo, estado de proyectos) piden sus
// tareas a ClickUpIntegration.fetchParsedTasks. Este archivo reemplaza esa función para
// armarlas desde portal.items (con la misma forma que da la API de ClickUp), así ningún
// reporte cambia. La bitácora copia ClickUp cada 5 minutos y escribe en él lo que se cambie aquí.
//
// Usa la sesión de la pestaña "Proyectos": hay que haber entrado ahí con Google.
// Va al final, después de edicion.js.
// ─────────────────────────────────────────────────────────────
(function () {
  try { ['rp_fuente', 'rp_es_admin', 'cu_tasks_cache'].forEach(k => localStorage.removeItem(k)); } catch (e) { /* nada */ }
  if (typeof ClickUpIntegration === 'undefined') return;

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
    return { rawTasks, fieldIds, fieldNames, parsedTasks, resolvedLabel: 'Bitácora Wood Concept', fromCache: false };
  };

  // "Estado de proyectos" → asignar diseñador: se guarda en la bitácora (la copia lo lleva a ClickUp)
  if (typeof Schedule !== 'undefined') {
    Schedule._syncAsignacion = async function (container) {
      const cambios = Array.from(this._asignDraft.values());
      const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
      if (!V || !V.sb) { alert('La bitácora todavía no está lista. Espera unos segundos.'); return; }
      const ru = await V.sb.from('usuarios').select('id, nombre');
      if (ru.error) { alert('No se pudo leer el equipo: ' + ru.error.message); return; }
      const porNombre = new Map();
      for (const u of ru.data || []) porNombre.set((typeof CU_MAP !== 'undefined' && CU_MAP[u.nombre]) || u.nombre, u.id);

      const errores = [];
      let bien = 0;
      for (const c of cambios) {
        const uid = porNombre.get(c.assignName);
        if (!uid) { errores.push(c.taskName + ': no encontré a "' + c.assignName + '" en la bitácora'); continue; }
        const r = await V.sb.from('item_asignados').insert({ item_id: c.taskId, usuario_id: uid });
        if (r.error && r.error.code !== '23505') { errores.push(c.taskName + ': ' + r.error.message); continue; }
        const local = this._apiTasks.find(t => t.taskId === c.taskId);
        if (local && !local.allDesigners.includes(c.assignName)) local.allDesigners.push(c.assignName);
        bien++;
      }
      this._asignDraft.clear();
      this._renderAsignacion(container);
      if (errores.length) alert(bien + ' de ' + cambios.length + ' guardados.\n\n' + errores.join('\n'));
    };
    const barraOrig = Schedule._buildDraftBar;
    Schedule._buildDraftBar = function () {
      return barraOrig.apply(this, arguments).replace('sincronizar con ClickUp', 'guardar');
    };
  }

  // Al entrar con Google en "Proyectos", los reportes se cargan solos
  let t0 = Date.now();
  const esperar = setInterval(() => {
    const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
    if (V && V.sb) {
      clearInterval(esperar);
      let primera = true;
      V.sb.auth.onAuthStateChange(ev => {
        if (ev === 'SIGNED_IN' && primera && typeof App !== 'undefined' && !(App._rawTasks || []).length) {
          primera = false;
          setTimeout(() => { const b = document.getElementById('cu-sync-btn'); if (b && !b.disabled) b.click(); }, 500);
        }
      });
    } else if (Date.now() - t0 > 20000) clearInterval(esperar);
  }, 500);
})();
