// ─────────────────────────────────────────────────────────────
// js/vistas.js — Vistas guardadas, lista "por separado" y exportar (pestaña Proyectos)
//
// Copia de lo que hace ClickUp en una vista:
//   - barra de vistas arriba (pestañas) + "+ Vista" y "Guardar vista"
//   - cada vista guarda: filtros, agrupar, subtareas, orden, columnas, "Yo" y cerradas
//   - menú de cada vista: renombrar, duplicar, copiar enlace, favorita, fijar,
//     predeterminada, personal/compartida, protegida, eliminar
//   - con filtros activos (o en "Por separado") se ven SOLO los ítems que cumplen:
//     lista plana agrupada, con el nombre del proyecto arriba de cada OP
//   - el total de ítems aparece arriba
//   - exportar lo que se ve a CSV o Excel
//
// Usa las tablas portal.vistas y portal.vista_usuario (ya existen).
// Necesita filtros.js cargado antes.
// ─────────────────────────────────────────────────────────────
(function () {
  const V = VistaProyectos;
  if (!V || !V._fpCatalogo) return;

  const esc = s => V._esc(s);
  const clon = x => JSON.parse(JSON.stringify(x));

  const BASE = { filtros: [], agrupar: 'estado', subtareas: 'contraidas', orden: { k: 'nombre', dir: 1 }, ocultas: [], yo: false, cerrados: false };
  const SUBT = [['contraidas', 'Contraídas'], ['expandidas', 'Expandidas'], ['separadas', 'Por separado']];
  const soloVer = ks => PV_COLUMNAS.map(c => c.k).filter(k => !ks.includes(k));

  // Las vistas de ClickUp que se recrean (se crean con un botón, solo un administrador)
  const SEEDS = () => [
    { key: 'seed:env-aprobacion', nombre: 'Env a Aprobación', protegida: true, config: {
        filtros: [
          { campo: 'estado', op: 'es', valor: ['enviado a aprobación'], con: 'y' },
          { campo: 'aprobado', op: 'vacio', valor: null, con: 'y' },
          { campo: 'envio_a_fabrica', op: 'vacio', valor: null, con: 'y' },
        ],
        agrupar: 'estado', subtareas: 'separadas', orden: { k: 'nombre', dir: 1 },
        ocultas: soloVer(['estado', 'prioridad', 'no_op', 'nivel', 'asignados']), yo: false, cerrados: false } },
    { key: 'seed:vencidos', nombre: 'Vencidos', protegida: false, config: {
        filtros: [
          { campo: 'fecha_limite', op: 'es', valor: { p: 'atrasadas' }, con: 'y' },
          { campo: 'prioridad', op: 'es', valor: ['urgente'], con: 'y' },
          { campo: 'estado', op: 'es', valor: ['en dibujo', 'enviado a aprobación', 'revisión de constructivo'], con: 'y' },
        ],
        agrupar: 'estado', subtareas: 'separadas', orden: { k: 'nombre', dir: 1 },
        ocultas: soloVer(['estado', 'prioridad', 'no_op', 'fecha_limite', 'nivel', 'asignados']), yo: false, cerrados: false } },
  ];

  V._v = { lista: [], pref: new Map(), cargada: false, cargando: false, iniciada: false, error: null };

  // ── Lo que proyectos.js no guarda: agrupar, subtareas, vista actual ──
  V._vExtras = function () {
    const u = this.ui;
    if (!u || u._x) return;
    u._x = true;
    let x = {};
    try { x = JSON.parse(localStorage.getItem('pv-ui-x' + PV_CONFIG.sufijo) || '{}'); } catch (e) { x = {}; }
    u.agrupar = x.agrupar || 'estado';
    u.subtareas = x.subtareas || 'contraidas';
    u.vistaId = x.vista || 'base';
    u.base = x.base || null;   // columnas y orden propios de la pestaña Proyectos
    u.gdir = x.gdir === -1 ? -1 : 1;   // -1 = los estados al revés
  };

  const guardarOrig = V._guardarUI;
  V._guardarUI = function () {
    guardarOrig.apply(this, arguments);
    if (this.ui.vistaId === 'base') this.ui.base = { o: [...this.ui.ocultas], r: this.ui.orden, g: this.ui.gdir };
    try { localStorage.setItem('pv-ui-x' + PV_CONFIG.sufijo, JSON.stringify({ agrupar: this.ui.agrupar, subtareas: this.ui.subtareas, vista: this.ui.vistaId, base: this.ui.base, gdir: this.ui.gdir })); } catch (e) { /* sin espacio */ }
  };

  // ── Modo: lista plana o con proyectos ─────────────────────
  // Con filtros activos (o "Por separado", o agrupando por otra cosa que el estado)
  // se ven solo los ítems que cumplen, sin proyectos de relleno.
  V._plano = function () {
    const u = this.ui;
    return this._hayFiltros() || u.subtareas === 'separadas' || (u.agrupar && u.agrupar !== 'estado');
  };

  // Estados al revés (Instalación arriba); los terminados y cancelados siguen al final
  V._girarGrupos = function (grupos) {
    if (this.ui.gdir !== -1 || (this.ui.agrupar || 'estado') !== 'estado') return grupos;
    const fin = g => {
      const t = g.plano ? this._estado(g.items[0]).tipo : (g.estado || {}).tipo;
      return t === 'cerrado' || t === 'cancelado';
    };
    return grupos.filter(g => !fin(g)).reverse().concat(grupos.filter(fin));
  };

  const thOrig = V._th;
  V._th = function (c) {
    if (c.k !== 'estado' || !this.ui || (this.ui.agrupar || 'estado') !== 'estado') return thOrig.call(this, c);
    return '<button class="pv-th" data-orden="estado" title="Cambiar qué estado va arriba">' + esc(c.t) + (this.ui.gdir === -1 ? ' ▼' : ' ▲') + '</button>';
  };

  const agruparOrig = V._agrupar;
  V._agrupar = function () {
    this._vStats = null;
  const ant = this.ui.orden.k;
  if ((ant === '_cierre' || ant === '_dibujo') && !this._plano()) {
    // Por antigüedad: todos los proyectos juntos, sin importar el estado
    const filas = agruparOrig.call(this).flatMap(g => g.filas);
    const pos = new Map(this._ordenar(filas.map(f => f.item)).map((it, i) => [it.id, i]));
    filas.sort((a, b) => pos.get(a.item.id) - pos.get(b.item.id));
    if (this.ui.subtareas === 'expandidas') filas.forEach(f => { if (f.ops.length) f.abierto = true; });
    return [{ clave: '_antig', estado: { nombre: 'MÁS ANTIGUOS PRIMERO · ' + (ant === '_cierre' ? 'CIERRE DE VENTA' : 'INICIO DE DIBUJO'), color: '#6b4f3a' }, filas }];
  }
    if (!this._plano()) {
      const g = agruparOrig.call(this);
      if (this.ui.subtareas === 'expandidas') g.forEach(x => x.filas.forEach(f => { if (f.ops.length) f.abierto = true; }));
      return this._girarGrupos(g);
    }
    return this._girarGrupos(this._agruparPlano());
  };

  V._agruparPlano = function () {
    const u = this.ui;
    const q = this._norm(u.buscar.trim()), yo = u.yo ? this.yo.id : null;
    const hayF = this._hayFiltros();
    const bq = it => (!q || this._coincide(it, q)) && (!yo || (it.asignados || []).includes(yo));
    const todos = [...this.datos.proyectos, ...this.datos.ops].filter(it => bq(it) && (!hayF || this._filtrosPasan(it)));
    this._pmap = new Map(this.datos.proyectos.map(p => [p.id, p]));
    this._vStats = { n: todos.length, proy: todos.filter(i => i.tipo === 'proyecto').length, ops: todos.filter(i => i.tipo === 'op').length };

    const k = String(u.orden.k).startsWith('_') ? 'ninguno' : (u.agrupar || 'estado');
    const campo = this._fpCatalogo().mapa.get(k);
    const grupos = new Map();
    const meter = (clave, meta, it) => {
      let g = grupos.get(clave);
      if (!g) { g = { plano: true, clave: 'p:' + k + ':' + clave, meta, items: [] }; grupos.set(clave, g); }
      g.items.push(it);
    };
    for (const it of todos) {
      if (k === 'ninguno' || !campo) { meter('_', null, it); continue; }
      if (k === 'estado') {
        const e = this._estado(it);
        meter(String(it.estado), { nombre: e.nombre, color: e.color, orden: e.orden != null ? e.orden : 999 }, it);
      } else if (k === 'prioridad') {
        const p = PV_PRIORIDAD[it.prioridad];
        meter(it.prioridad || '_', p ? { nombre: p.t.toUpperCase(), color: p.c, orden: p.o } : { nombre: 'SIN PRIORIDAD', color: '#b5bcc2', orden: 99 }, it);
      } else if (k === 'tipo') {
        meter(it.tipo, { nombre: it.tipo === 'op' ? 'OPS' : 'PROYECTOS', color: it.tipo === 'op' ? '#6d4aff' : '#1f2937', orden: it.tipo === 'op' ? 2 : 1 }, it);
      } else if (k === 'asignados') {
        const ids = it.asignados && it.asignados.length ? it.asignados : ['_'];
        for (const id of ids) {
          const us = this.usuarios.get(id);
          meter(id, us ? { nombre: String(us.nombre).toUpperCase(), color: us.color || '#8a5a3b', orden: 0 } : { nombre: 'SIN ASIGNAR', color: '#b5bcc2', orden: 999 }, it);
        }
      } else {
        const v = campo.get(it);
        const ops = campo.opciones || [];
        const op = ops.find(o => o.v === v);
        meter(v == null || v === '' ? '_' : String(v),
          op ? { nombre: String(op.t).toUpperCase(), color: op.c || '#87909e', orden: ops.indexOf(op) } : { nombre: 'SIN ' + String(campo.t).toUpperCase(), color: '#b5bcc2', orden: 999 }, it);
      }
    }
    const out = [...grupos.values()];
    for (const g of out) { g.items = this._ordenar(g.items); g.filas = g.items; }
    out.sort((a, b) => ((a.meta ? a.meta.orden : 0) - (b.meta ? b.meta.orden : 0))
      || (a.meta && b.meta ? a.meta.nombre.localeCompare(b.meta.nombre, 'es') : 0));
    return out;
  };

  const grupoOrig = V._grupoHTML;
  V._grupoHTML = function (g, cols) {
    if (!g.plano) return grupoOrig.call(this, g, cols);
    const contraido = !!g.meta && !!this.ui.grupos[g.clave];
    let html = '<tbody class="pv-grupo">';
    if (g.meta) {
      html += `<tr class="pv-fila-grupo"><td colspan="${cols.length + 1}">
        <button class="pv-grupo-btn" data-grupo="${esc(g.clave)}">
          <span class="pv-caret ${contraido ? '' : 'abierto'}">▸</span>
          <span class="pv-pill" style="background:${esc(g.meta.color)}">${esc(g.meta.nombre)}</span>
          <span class="pv-grupo-n">${g.items.length}</span>
        </button></td></tr>`;
    }
    if (!contraido) for (const it of g.items) html += this._filaPlanaHTML(it, cols);
    return html + '</tbody>';
  };

  // Una fila de la lista plana: el nombre del proyecto va chiquito arriba de cada OP
  V._filaPlanaHTML = function (it, cols) {
    const esOp = it.tipo === 'op';
    const padre = esOp && this._pmap ? this._pmap.get(it.padre_id) : null;
    const est = this._estado(it);
    let nom = `<a class="pv-nombre"${it.origen === 'portal' ? ' style="cursor:pointer" title="Ver detalle e historial"' : ' href="https://app.clickup.com/t/' + encodeURIComponent(it.id) + '" target="_blank" rel="noopener" title="Ver detalle e historial (Ctrl+clic: abrir en ClickUp)"'}>${this._resaltar(it.nombre)}</a>`;
    nom += this._etapaHTML(it) + this._antigHTML(it);
  const ops = !esOp ? (this.opsDe.get(it.id) || []) : [];
    if (ops.length) nom += `<span class="pv-nops" title="${esc(this._resumenOps(ops))}">⤷ ${ops.length}</span>`;
    if (it.avance != null) nom += `<span class="pv-avance-n" title="Avance">${it.avance}%</span>`;
    if (it.descripcion) nom += '<span class="pv-icono" title="Tiene descripción">≡</span>';
    if (it.n_adjuntos) nom += `<span class="pv-icono" title="${it.n_adjuntos} adjunto${it.n_adjuntos !== 1 ? 's' : ''}">📎</span>`;
    const celda = `<div class="pv-nombre-celda pv-plana-celda">
        <span class="pv-punto" style="background:${esc(est.color)}" title="${esc(est.nombre)}"></span>
        <div class="pv-n2">
          ${padre ? `<span class="pv-padre" title="Proyecto: ${esc(padre.nombre)}">${this._resaltar(padre.nombre)}</span>` : ''}
          <span class="pv-n2-linea">${esOp ? '<span class="pv-sub-ico" title="OP (subtarea)">⤷</span>' : ''}${nom}</span>
        </div>
      </div>`;
    return `<tr class="pv-fila pv-plana ${esOp ? 'pv-op' : 'pv-proyecto'}" data-id="${esc(it.id)}">
      <td class="pv-col-nombre">${celda}</td>
      ${cols.map(c => `<td class="pv-col-${c.tipo}" data-col="${c.k}" data-label="${this._esc(c.t)}">${this._celda(it, c)}</td>`).join('')}
    </tr>`;
  };

  // ── Vistas guardadas: datos ───────────────────────────────
  V._vCargar = async function () {
    const [rv, rp] = await Promise.all([
      this.sb.from('vistas').select('*').eq('bitacora', PV_CONFIG.bitacora).order('orden').order('creada_en'),
      this.sb.from('vista_usuario').select('*').eq('usuario_id', this.yo.id),
    ]);
    const v = this._v;
    if (rv.error || rp.error) { v.error = (rv.error || rp.error).message; return false; }
    v.error = null;
    // un administrador ve todas, pero las personales de otros no se muestran
    const lista = (rv.data || []).filter(x => x.visibilidad === 'bitacora' || x.dueno_id === this.yo.id);
    const pref = new Map((rp.data || []).map(p => [p.vista_id, p]));
    const cambio = JSON.stringify([lista, [...pref.values()]]) !== JSON.stringify([v.lista, [...v.pref.values()]]);
    v.lista = lista; v.pref = pref;
    return cambio;
  };

  V._vPref = function (id) {
    return this._v.pref.get(id) || { favorita: false, anclada: true, predeterminada: false };
  };

  V._vActual = function () {
    const id = this.ui && this.ui.vistaId;
    return (id && id !== 'base' && this._v.lista.find(x => x.id === id)) || null;
  };

  V._vPuede = function (vw, que) {
    const dueno = vw.dueno_id === this.yo.id, admin = !!this.yo.es_admin;
    if (que === 'admin') return dueno || admin;
    return dueno || admin || (vw.visibilidad === 'bitacora' && !vw.protegida && this.nivel === 'editar');
  };

  V._vCfgActual = function () {
    const u = this.ui;
    return { filtros: clon((u.filtros || []).filter(f => f && f.campo)), agrupar: u.agrupar || 'estado', subtareas: u.subtareas || 'contraidas',
             orden: clon(u.orden), ocultas: [...u.ocultas], yo: !!u.yo, cerrados: !!u.cerrados, gdir: u.gdir === -1 ? -1 : 1 };
  };

  V._vNorm = function (cfg, base) {
    const f = (cfg.filtros || []).filter(x => x && x.campo).map((x, i) => [x.campo, x.op, x.valor == null ? null : x.valor, i && x.con === 'o' ? 'o' : 'y']);
    const o = { f, g: cfg.agrupar || 'estado', s: cfg.subtareas || 'contraidas', y: !!cfg.yo, x: !!cfg.cerrados };
    if (!base) { o.o = cfg.orden || { k: 'nombre', dir: 1 }; o.h = [...(cfg.ocultas || [])].sort(); o.gd = cfg.gdir === -1 ? -1 : 1; }
    return JSON.stringify(o);
  };

  // ¿Hay cambios sin guardar respecto a la vista abierta?
  V._vSucio = function () {
    const vw = this._vActual();
    if (!vw && (this.ui.ocultas.size || this.ui.gdir === -1)) return true;   // en Proyectos, con columnas escogidas se puede guardar como vista
    return this._vNorm(this._vCfgActual(), !vw) !== this._vNorm(vw ? vw.config || {} : BASE, !vw);
  };

  V._vAplicar = async function (cfg, esBase) {
    const u = this.ui;
    u.filtros = clon(cfg.filtros || []);
    u.agrupar = cfg.agrupar || 'estado';
    u.subtareas = cfg.subtareas || 'contraidas';
    u.yo = !!cfg.yo;
    u.buscar = '';
    u.gdir = (esBase ? u.base && u.base.g : cfg.gdir) === -1 ? -1 : 1;
    if (!esBase) {
      u.orden = cfg.orden && cfg.orden.k ? clon(cfg.orden) : { k: 'nombre', dir: 1 };
      u.ocultas = new Set(cfg.ocultas || []);
    } else if (u.base) {
      u.ocultas = new Set(u.base.o || []);
      if (u.base.r) u.orden = clon(u.base.r);
    }
    if (this._fpCerrar) this._fpCerrar();
    const c = !!cfg.cerrados;
    if (c !== !!u.cerrados) { u.cerrados = c; this._guardarUI(); await this.cargar(); }
    else { this._guardarUI(); this.dibujar(); }
  };

  V._vIr = async function (id) {
    const vw = id === 'base' ? null : this._v.lista.find(x => x.id === id);
    if (id !== 'base' && !vw) return;
    this.ui.vistaId = id;
    await this._vAplicar(vw ? vw.config || {} : BASE, !vw);
  };

  // Si hay una vista predeterminada, este navegador lo recuerda para abrir la bitácora directo en ella
  const LLAVE_PRED = 'pv-pred-' + PV_CONFIG.bitacora;
  V._vRecordarPred = function () {
    const hay = this._v.lista.some(x => this._vPref(x.id).predeterminada);
    try { if (hay) localStorage.setItem(LLAVE_PRED, '1'); else localStorage.removeItem(LLAVE_PRED); } catch (e) { /* sin almacenamiento */ }
  };

  // Al abrir: enlace con #vista=…, o la vista predeterminada, o donde se quedó
  V._vInicial = async function () {
    const v = this._v, u = this.ui;
    if (v.iniciada) return;
    v.iniciada = true;
    const h = /#vista=([0-9a-f-]{36})/i.exec(location.hash);
    if (h && v.lista.some(x => x.id === h[1])) { this._vRecordarPred(); return this._vIr(h[1]); }
    if (u.vistaId !== 'base' && !v.lista.some(x => x.id === u.vistaId)) { u.vistaId = 'base'; this._guardarUI(); }
    // La predeterminada manda cada vez que se entra, tal como está guardada
    this._vRecordarPred();
    const def = v.lista.find(x => this._vPref(x.id).predeterminada);
    if (def) return this._vIr(def.id);
  };

  // Cada vez que se entra, la vista se ve igual: todo contraído, agrupada por estado
  // (Sin asignar arriba, Instalación abajo), sin búsqueda ni filtros. Las columnas se respetan.
  // Devuelve la vista predeterminada, si hay, para volver a aplicarla.
  V._vEstandar = function () {
    if (!this.ui) return null;
    this._vExtras();
    const u = this.ui, v = this._v;
    const grupos = window.PV_GRUPOS_INICIAL || { 'proyecto terminado': true };
    const orden = window.PV_ORDEN_INICIAL || { k: 'nombre', dir: 1 };
    Object.assign(u, { buscar: '', yo: false, cerrados: false, filtros: [], agrupar: 'estado', subtareas: 'contraidas',
      gdir: 1, vistaId: 'base', abiertos: new Set(), grupos: Object.assign({}, grupos), orden: Object.assign({}, orden) });
    if (u.base) { u.ocultas = new Set(u.base.o || []); u.base.r = Object.assign({}, orden); u.base.g = 1; }
    this._guardarUI();
    const def = v.cargada && v.lista.find(x => this._vPref(x.id).predeterminada);
    return def ? def.id : null;
  };

  const ahora = () => new Date().toISOString();
  const reemplazar = (lista, fila) => { const i = lista.findIndex(x => x.id === fila.id); if (i >= 0) lista[i] = fila; else lista.push(fila); };

  V._vCrear = async function (nombre, vis, prot, cfg) {
    const fila = { nombre, bitacora: PV_CONFIG.bitacora, tipo: 'lista', dueno_id: this.yo.id, visibilidad: vis,
                   protegida: vis === 'bitacora' && !!prot, config: cfg, orden: 100 + this._v.lista.length };
    const { data, error } = await this.sb.from('vistas').insert(fila).select().single();
    if (error) throw error;
    this._v.lista.push(data);
    return data;
  };

  V._vActualizar = async function (id, cambios) {
    const { data, error } = await this.sb.from('vistas').update(Object.assign({ actualizada_en: ahora() }, cambios)).eq('id', id).select().single();
    if (error) throw new Error(/coerce|0 rows/i.test(error.message) ? 'No tienes permiso para cambiar esta vista.' : error.message);
    reemplazar(this._v.lista, data);
    return data;
  };

  V._vBorrar = async function (id) {
    const { error } = await this.sb.from('vistas').delete().eq('id', id);
    if (error) throw error;
    this._v.lista = this._v.lista.filter(x => x.id !== id);
    this._v.pref.delete(id);
  };

  V._vSetPref = async function (id, cambios) {
    const nuevo = Object.assign({}, this._vPref(id), cambios, { vista_id: id, usuario_id: this.yo.id });
    if (cambios.predeterminada) {
      const { error: e0 } = await this.sb.from('vista_usuario').update({ predeterminada: false }).eq('usuario_id', this.yo.id)
        .neq('vista_id', id).in('vista_id', this._v.lista.map(x => x.id));   // solo las de esta bitácora: cada una tiene la suya
      if (e0) throw e0;
      this._v.pref.forEach((p, k) => { if (k !== id) p.predeterminada = false; });
    }
    const { error } = await this.sb.from('vista_usuario').upsert({
      vista_id: id, usuario_id: this.yo.id, favorita: !!nuevo.favorita, anclada: nuevo.anclada !== false, predeterminada: !!nuevo.predeterminada,
    }, { onConflict: 'vista_id,usuario_id' });
    if (error) throw error;
    this._v.pref.set(id, nuevo);
    this._vRecordarPred();
  };

  V._vSembrar = async function () {
    const filas = SEEDS().map((s, i) => ({ nombre: s.nombre, bitacora: PV_CONFIG.bitacora, tipo: 'lista', dueno_id: this.yo.id,
      visibilidad: 'bitacora', protegida: !!s.protegida, config: s.config, orden: 10 * (i + 1), clickup_view_id: s.key }));
    const { data, error } = await this.sb.from('vistas').insert(filas).select();
    if (error) throw error;
    data.forEach(d => reemplazar(this._v.lista, d));
    return data;
  };

  // ── Avisos y ventanas ─────────────────────────────────────
  V._toast = function (txt, err) {
    const a = document.querySelector('.pv-toast');
    if (a) a.remove();
    const t = document.createElement('div');
    t.className = 'pv-toast' + (err ? ' err' : '');
    t.textContent = txt;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), err ? 6000 : 2600);
  };

  V._modal = function (o) {
    const m = document.createElement('div');
    m.className = 'pv-modal';
    m.innerHTML = `<div class="pv-modal-c" role="dialog"><h3>${esc(o.titulo)}</h3><div class="pv-modal-cuerpo">${o.html}</div>
      <div class="pv-modal-pie"><button class="pv-btn-sec" data-m="no">Cancelar</button><button class="pv-m-ok${o.peligro ? ' peligro' : ''}" data-m="ok">${esc(o.ok || 'Guardar')}</button></div></div>`;
    const cerrar = () => { document.removeEventListener('keydown', tecla, true); m.remove(); };
    const tecla = e => { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } };
    document.addEventListener('keydown', tecla, true);
    m.addEventListener('mousedown', e => { if (e.target === m) cerrar(); });
    m.addEventListener('click', async e => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      if (b.dataset.m === 'no') return cerrar();
      b.disabled = true;
      try {
        const seguir = await o.onOk(m);
        if (seguir !== false) cerrar(); else b.disabled = false;
      } catch (err) { b.disabled = false; this._toast(err.message || String(err), true); }
    });
    m.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') { e.preventDefault(); m.querySelector('[data-m="ok"]').click(); }
    });
    document.body.appendChild(m);
    if (o.alMontar) o.alMontar(m);
    return m;
  };

  V._vModalNueva = function (titulo, nombreInicial, cfg) {
    const edita = this.nivel === 'editar';
    this._modal({
      titulo: titulo || 'Nueva vista',
      ok: 'Guardar vista',
      html: `<label class="pvm-l">Nombre</label>
        <input type="text" id="pvm-nombre" class="pf-in pvm-in" maxlength="60" placeholder="Por ejemplo: Env a Aprobación" value="${esc(nombreInicial || '')}" autocomplete="off">
        <div class="pvm-op">
          <label><input type="radio" name="pvm-vis" value="personal" checked> <b>Personal</b> — solo tú la ves</label>
          <label class="${edita ? '' : 'dis'}"><input type="radio" name="pvm-vis" value="bitacora" ${edita ? '' : 'disabled'}> <b>Compartida</b> — todos los de la bitácora de ${PV_CONFIG.nombreBitacora} la ven</label>
        </div>
        <label class="pvm-chk dis" id="pvm-prot-l"><input type="checkbox" id="pvm-prot" disabled> 🔒 Protegida: solo su dueño o un administrador la puede cambiar</label>
        <label class="pvm-chk"><input type="checkbox" id="pvm-pred"> ⌂ Que sea mi vista predeterminada (la que se abre al entrar)</label>`,
      alMontar: m => {
        const r = () => { const c = m.querySelector('input[name="pvm-vis"]:checked').value === 'bitacora'; m.querySelector('#pvm-prot').disabled = !c; m.querySelector('#pvm-prot-l').classList.toggle('dis', !c); if (!c) m.querySelector('#pvm-prot').checked = false; };
        m.querySelectorAll('input[name="pvm-vis"]').forEach(x => x.addEventListener('change', r));
        const i = m.querySelector('#pvm-nombre'); i.focus(); i.select();
      },
      onOk: async m => {
        const nombre = m.querySelector('#pvm-nombre').value.trim();
        if (!nombre) { m.querySelector('#pvm-nombre').focus(); return false; }
        const vis = m.querySelector('input[name="pvm-vis"]:checked').value;
        const pred = m.querySelector('#pvm-pred').checked;
        const vw = await this._vCrear(nombre, vis, m.querySelector('#pvm-prot').checked, cfg || this._vCfgActual());
        if (pred) await this._vSetPref(vw.id, { predeterminada: true });
        this.ui.vistaId = vw.id;
        this._guardarUI();
        this.dibujar();
        this._toast('Vista "' + nombre + '" guardada');
      },
    });
  };

  // ── Barra de vistas ───────────────────────────────────────
  V._vBarraHTML = function () {
    const v = this._v, u = this.ui;
    const tab = (id, nombre, pre, menu) => `<span class="pv-vtab-w${u.vistaId === id ? ' on' : ''}">
      <button class="pv-vtab${u.vistaId === id ? ' on' : ''}" data-v="${esc(id)}">${pre}${esc(nombre)}</button>${menu ? '<button class="pv-vtab-m" data-a="menu" title="Opciones de esta vista">▾</button>' : ''}</span>`;
    let html = tab('base', 'Proyectos', '<span class="pv-vtab-i">▤</span>', false);
    for (const x of v.lista) {
      const p = this._vPref(x.id);
      if (!p.anclada && x.id !== u.vistaId) continue;
      const pre = (x.protegida ? '<span class="pv-vtab-i" title="Protegida">🔒</span>' : '')
        + (x.visibilidad === 'personal' ? '<span class="pv-vtab-i" title="Personal: solo tú la ves">👤</span>' : '')
        + (p.favorita ? '<span class="pv-vtab-i fav" title="Favorita">★</span>' : '')
        + (p.predeterminada ? '<span class="pv-vtab-i" title="Tu vista predeterminada: se abre al entrar">⌂</span>' : '');
      html += tab(x.id, x.nombre, pre, u.vistaId === x.id);
    }
    html += '<button class="pv-vmas" data-a="todas" title="Todas las vistas">⋯</button><button class="pv-vnueva" data-a="nueva">+ Vista</button>';
    if (!v.lista.length && !v.error && this.yo.es_admin && PV_CONFIG.bitacora === 'diseno') html += '<button class="pv-vsembrar" data-a="sembrar" title="Crea Env a Aprobación y Vencidos, como en ClickUp">Crear las vistas de ClickUp</button>';
    if (v.error) html += `<span class="pv-vaviso" title="${esc(v.error)}">No se pudieron leer las vistas guardadas</span>`;
    html += '<span class="pv-espacio"></span>';
    if (!v.error && this._vSucio()) {
      html += '<span class="pv-vguardar"><button class="pv-vg-b" data-a="guardar">Guardar vista</button><button class="pv-vg-m" data-a="guardar-menu" title="Más opciones">▾</button></span>';
    }
    return `<div class="pv-vistas">${html}</div>`;
  };

  V._vMenuTab = function (ancla) {
    const vw = this._vActual();
    if (!vw) return;
    const p = this._vPref(vw.id);
    const edita = this._vPuede(vw, 'editar'), admin = this._vPuede(vw, 'admin');
    const items = [];
    if (edita) items.push({ v: 'ren', t: 'Renombrar' });
    items.push({ v: 'dup', t: 'Duplicar' }, { v: 'link', t: 'Copiar enlace' });
    items.push({ sep: 'Para ti' },
      { v: 'fav', t: p.favorita ? 'Quitar de favoritas' : 'Marcar como favorita' },
      { v: 'anc', t: p.anclada ? 'Quitar de la barra' : 'Fijar en la barra' },
      { v: 'def', t: p.predeterminada ? 'Dejar de ser mi vista predeterminada' : 'Hacer mi vista predeterminada' });
    if (admin) {
      items.push({ sep: 'Quién la ve' });
      if (vw.visibilidad === 'bitacora') items.push({ v: 'priv', t: 'Hacerla personal (solo tú)' });
      else if (this.nivel === 'editar') items.push({ v: 'comp', t: 'Compartir con la bitácora' });
      if (vw.visibilidad === 'bitacora') items.push({ v: 'prot', t: vw.protegida ? 'Quitar protección 🔒' : 'Proteger 🔒 (solo dueño y administradores)' });
      items.push({ sep: ' ' }, { v: 'del', t: 'Eliminar vista' });
    }
    this._fpMenu(ancla, { items, ancho: 270, onPick: k => this._vAccion(k, vw) });
  };

  V._vAccion = async function (k, vw) {
    try {
      if (k === 'ren') {
        this._modal({ titulo: 'Renombrar vista', html: `<input type="text" id="pvm-nombre" class="pf-in pvm-in" maxlength="60" value="${esc(vw.nombre)}" autocomplete="off">`,
          alMontar: m => { const i = m.querySelector('#pvm-nombre'); i.focus(); i.select(); },
          onOk: async m => { const n = m.querySelector('#pvm-nombre').value.trim(); if (!n) return false; await this._vActualizar(vw.id, { nombre: n }); this.dibujar(); } });
      } else if (k === 'dup') {
        this._vModalNueva('Duplicar vista', 'Copia de ' + vw.nombre, clon(vw.config || {}));
      } else if (k === 'link') {
        const url = location.origin + location.pathname + '#vista=' + vw.id;
        try { await navigator.clipboard.writeText(url); this._toast('Enlace copiado'); } catch (e) { this._toast(url); }
      } else if (k === 'fav') { await this._vSetPref(vw.id, { favorita: !this._vPref(vw.id).favorita }); this.dibujar(); }
      else if (k === 'anc') { await this._vSetPref(vw.id, { anclada: !this._vPref(vw.id).anclada }); this.dibujar(); this._toast(this._vPref(vw.id).anclada ? 'Vista fijada en la barra' : 'Vista fuera de la barra (sigue en "⋯")'); }
      else if (k === 'def') { await this._vSetPref(vw.id, { predeterminada: !this._vPref(vw.id).predeterminada }); this.dibujar(); this._toast(this._vPref(vw.id).predeterminada ? 'Se abrirá primero al entrar' : 'Ya no es la predeterminada'); }
      else if (k === 'priv') { await this._vActualizar(vw.id, { visibilidad: 'personal', protegida: false }); this.dibujar(); }
      else if (k === 'comp') { await this._vActualizar(vw.id, { visibilidad: 'bitacora' }); this.dibujar(); }
      else if (k === 'prot') { await this._vActualizar(vw.id, { protegida: !vw.protegida }); this.dibujar(); }
      else if (k === 'del') {
        this._modal({ titulo: 'Eliminar vista', ok: 'Eliminar', peligro: true,
          html: `<p class="pvm-p">¿Eliminar la vista <b>${esc(vw.nombre)}</b>? ${vw.visibilidad === 'bitacora' ? 'Dejará de verla todo el equipo. ' : ''}No se puede deshacer.</p>`,
          onOk: async () => { await this._vBorrar(vw.id); this.ui.vistaId = 'base'; await this._vAplicar(BASE, true); } });
      }
    } catch (e) { this._toast(e.message || String(e), true); }
  };

  V._vBarraEventos = function (barra) {
    barra.addEventListener('click', async e => {
      const t = e.target.closest('[data-v]');
      if (t) { if (t.dataset.v !== this.ui.vistaId) await this._vIr(t.dataset.v); return; }
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const a = b.dataset.a;
      if (a === 'menu') this._vMenuTab(b);
      else if (a === 'nueva') this._vModalNueva();
      else if (a === 'todas') {
        const items = [{ v: 'base', t: 'Proyectos', pre: '<span class="pv-vtab-i">▤</span>' }]
          .concat(this._v.lista.map(x => ({ v: x.id, t: x.nombre, pre: (this._vPref(x.id).favorita ? '<span class="fav">★</span>' : '') + (x.protegida ? '🔒' : '') + (x.visibilidad === 'personal' ? '👤' : '') })));
        this._fpMenu(b, { items, buscar: items.length > 8, sel: [this.ui.vistaId], ancho: 240, onPick: id => this._vIr(id) });
      } else if (a === 'sembrar') {
        b.disabled = true;
        try { await this._vSembrar(); this._toast('Listo: Env a Aprobación y Vencidos'); this.dibujar(); } catch (err) { b.disabled = false; this._toast(err.message || String(err), true); }
      } else if (a === 'guardar') {
        const vw = this._vActual();
        if (!vw || !this._vPuede(vw, 'editar')) return this._vModalNueva(vw ? 'Guardar como nueva vista' : 'Nueva vista', vw ? vw.nombre + ' (mía)' : '');
        try { await this._vActualizar(vw.id, { config: this._vCfgActual() }); this._toast('Vista guardada'); this.dibujar(); } catch (err) { this._toast(err.message || String(err), true); }
      } else if (a === 'guardar-menu') {
        const vw = this._vActual();
        const items = [];
        if (vw && this._vPuede(vw, 'editar')) items.push({ v: 'cambios', t: 'Guardar cambios en "' + vw.nombre + '"' });
        items.push({ v: 'nueva', t: 'Guardar como nueva vista…' });
        if (vw || this._vNorm(this._vCfgActual(), true) !== this._vNorm(BASE, true)) items.push({ v: 'descartar', t: 'Descartar cambios' });
        this._fpMenu(b, { items, ancho: 260, onPick: async k => {
          if (k === 'cambios') b.parentNode.querySelector('[data-a="guardar"]').click();
          else if (k === 'nueva') this._vModalNueva();
          else if (k === 'descartar') await this._vIr(this.ui.vistaId);
        } });
      }
    });
  };

  // ── Lo que se agrega a la barra de herramientas ───────────
  V._vPost = function () {
    const r = this.raiz, u = this.ui;
    if (!r || !u) return;
    const barra = r.querySelector('.pv-barra'), enc = r.querySelector('.pv-encabezado');
    if (!barra || !enc) return;

    // título = nombre de la vista
    const vw = this._vActual();
    const h1 = r.querySelector('.pv-titulo');
    if (h1) h1.textContent = vw ? vw.nombre : 'Proyectos';

    // total de ítems arriba (cuando se ve la lista plana)
    const st = this._vStats, sub = r.querySelector('.pv-sub');
    if (st && sub && sub.firstChild && sub.firstChild.nodeType === 3) {
      const pl = (n, s, p) => n + ' ' + (n === 1 ? s : p);
      sub.firstChild.nodeValue = sub.firstChild.nodeValue.replace(/^\s*\d+\s+proyectos?/, ' (' + pl(st.proy, 'proyecto', 'proyectos') + ' · ' + pl(st.ops, 'OP', 'OPs') + ')');
      const tot = document.createElement('strong');
      tot.className = 'pv-total';
      tot.textContent = pl(st.n, 'ítem', 'ítems');
      sub.insertBefore(tot, sub.firstChild);
    }

    // barra de vistas
    enc.insertAdjacentHTML('afterend', this._vBarraHTML());
    this._vBarraEventos(r.querySelector('.pv-vistas'));

    // clic en la columna Estado: cambia qué estado va arriba
    if (!r._girarEv) {
      r._girarEv = true;
      r.addEventListener('click', e => {
        if (!e.target.closest('[data-orden="estado"]') || (this.ui.agrupar || 'estado') !== 'estado') return;
        e.stopPropagation();
        this.ui.gdir = this.ui.gdir === -1 ? 1 : -1;
        this._guardarUI(); this.dibujar();
      }, true);
    }

    // chips: agrupar y subtareas
    const cat = this._fpCatalogo();
    const gcampos = cat.lista.filter(c => ['estado', 'prioridad', 'asignados', 'tipo'].includes(c.k) || (c.custom && c.tipo === 'lista'));
    const gNombre = u.agrupar === 'ninguno' ? 'Ninguno' : ((cat.mapa.get(u.agrupar) || {}).t || 'Estado');
    const forzado = this._plano() && u.subtareas !== 'separadas';
    const sNombre = (SUBT.find(x => x[0] === u.subtareas) || SUBT[0])[1];
    const chip = (id, k, val, tit) => `<button class="pv-btn-sec pv-chip-sel" id="${id}" title="${esc(tit)}"><span class="pv-chip-k">${k}:</span> <b>${esc(val)}</b> <span class="pf-car">▾</span></button>`;
    const ancla = barra.querySelector('#pf-btn') || barra.querySelector('#pv-buscar');
    ancla.insertAdjacentHTML('afterend',
      chip('pv-agrupar', 'Agrupar', gNombre, 'Cómo se agrupan las filas') +
      chip('pv-subt', 'Subtareas', forzado ? 'Por separado' : sNombre, forzado ? 'Con filtros (o agrupando por otro campo) las OPs se ven por separado, como en ClickUp' : 'Cómo se ven las OPs de cada proyecto'));
    const ant = u.orden.k === '_cierre' ? 'Cierre de venta' : u.orden.k === '_dibujo' ? 'Inicio de dibujo' : 'No';
  barra.querySelector('#pv-subt').insertAdjacentHTML('afterend', chip('pv-antig', 'Antigüedad', ant, 'Ver primero los proyectos que llevan más tiempo, sin importar el estado'));
  barra.querySelector('#pv-antig').onclick = e => this._fpMenu(e.currentTarget, {
    items: [{ v: 'nombre', t: 'No ordenar por antigüedad' }, { v: '_cierre', t: 'Por cierre de venta' }, { v: '_dibujo', t: 'Por inicio de dibujo' }],
    sel: [String(u.orden.k).startsWith('_') ? u.orden.k : 'nombre'], ancho: 230,
    onPick: k => { u.orden = { k, dir: 1 }; if (k !== 'nombre') { u.agrupar = 'estado'; if (u.subtareas === 'separadas') u.subtareas = 'contraidas'; } this._guardarUI(); this.dibujar(); } });
  barra.querySelector('#pv-agrupar').onclick = e => this._fpMenu(e.currentTarget, {
      items: gcampos.map(c => ({ v: c.k, t: c.t })).concat([{ v: 'ninguno', t: 'Ninguno' }],
        (u.agrupar || 'estado') === 'estado' ? [{ sep: 'Qué estado va arriba' }, { v: '_asc', t: 'Sin asignar arriba' }, { v: '_desc', t: 'Instalación arriba' }] : []),
      sel: [u.agrupar || 'estado', u.gdir === -1 ? '_desc' : '_asc'], ancho: 210,
      onPick: k => { if (k === '_asc' || k === '_desc') u.gdir = k === '_desc' ? -1 : 1; else u.agrupar = k; this._guardarUI(); this.dibujar(); } });
    barra.querySelector('#pv-subt').onclick = e => this._fpMenu(e.currentTarget, {
      items: SUBT.map(x => ({ v: x[0], t: x[1] })), sel: [u.subtareas], ancho: 190,
      onPick: k => { u.subtareas = k; this._guardarUI(); this.dibujar(); } });

    // exportar
    const cols = barra.querySelector('.pv-menu-cols');
    if (cols) {
      cols.insertAdjacentHTML('beforebegin', '<button class="pv-btn-sec" id="pv-exportar" title="Exportar lo que ves a CSV o Excel">⭳ Exportar</button>');
      barra.querySelector('#pv-exportar').onclick = () => this._vModalExportar();
    }

    // "Abrir todos / Cerrar todos" no aplican a la lista plana
    if (this._plano()) ['#pv-expandir', '#pv-contraer'].forEach(s => { const b = barra.querySelector(s); if (b) b.style.display = 'none'; });
  };

  // ── Exportar ──────────────────────────────────────────────
  V._vFilasExport = function () {
    const vistos = new Set(), out = [];
    const meter = it => { if (!vistos.has(it.id)) { vistos.add(it.id); out.push(it); } };
    for (const g of this._agrupar()) {
      if (g.plano) g.items.forEach(meter);
      else for (const f of g.filas) { meter(f.item); f.ops.forEach(meter); }
    }
    return out;
  };

  V._vColsExport = function (modo) {
    if (modo === 'nombres') return [];
    const vis = PV_COLUMNAS.filter(c => !this.ui.ocultas.has(c.k));
    if (modo !== 'todas') return vis;
    const tm = { fecha: 'fecha', numero: 'numero', texto: 'texto', texto_largo: 'texto', desplegable: 'desplegable', casilla: 'casilla', adjunto: 'adjunto', emoji: 'numero' };
    const extra = [];
    for (const [k, c] of this.campos) if (!PV_COLUMNAS.some(x => x.k === k) && tm[c.tipo]) extra.push({ k, t: c.nombre || k, tipo: tm[c.tipo] });
    return PV_COLUMNAS.concat(extra);
  };

  const fmtFecha = (v, o) => {
    const d = V._dia(v);
    if (isNaN(new Date(v))) return '';
    let s = d;
    if (o.fecha === 'dmy') s = d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
    else if (o.fecha === 'larga') s = new Date(v).toLocaleDateString('es-PA', { timeZone: PV_CONFIG.zona, day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
    if (o.hora) s += ' ' + new Date(v).toLocaleTimeString('es-PA', { timeZone: PV_CONFIG.zona, hour: '2-digit', minute: '2-digit', hour12: false });
    return s;
  };

  V._exValor = function (it, c, o) {
    const v = this._valor(it, c);
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return c.tipo === 'casilla' ? 'No' : '';
    switch (c.tipo) {
      case 'estado':    return this._estado(it).nombre;
      case 'prioridad': return PV_PRIORIDAD[v] ? PV_PRIORIDAD[v].t : '';
      case 'asignados': return v.map(id => (this.usuarios.get(id) || {}).nombre || '').filter(Boolean).join('; ');
      case 'fecha': case 'nativo-fecha': return fmtFecha(v, o);
      case 'desplegable': { const campo = this.campos.get(c.k); const op = campo && (campo.opciones || []).find(x => x.id === v); return op ? op.nombre : ''; }
      case 'adjunto':   return v.map(a => a.url || a.nombre).join('; ');
      case 'casilla':   return v === true ? 'Sí' : 'No';
      default:          return String(v);
    }
  };

  // Devuelve { filas: [[...]], tipos: [...] } con lo que se exporta
  V._vTablaExport = function (o) {
    const items = this._vFilasExport();
    const cols = this._vColsExport(o.cols);
    const todas = o.cols === 'todas';
    const pm = new Map(this.datos.proyectos.map(p => [p.id, p]));
    const cab = ['Nombre', 'Tipo', 'Proyecto'].concat(cols.map(c => c.t));
    if (todas) cab.push('Descripción', 'ID');
    const tipos = ['texto', 'texto', 'texto'].concat(cols.map(c => c.tipo));
    if (todas) tipos.push('texto', 'texto');
    const filas = [cab];
    for (const it of items) {
      const padre = it.tipo === 'op' ? (pm.get(it.padre_id) || {}).nombre || '' : '';
      const f = [it.nombre, it.tipo === 'op' ? 'OP' : 'Proyecto', padre].concat(cols.map(c => this._exValor(it, c, o)));
      if (todas) f.push(it.descripcion || '', it.id);
      filas.push(f);
    }
    return { filas, tipos };
  };

  V._vCSV = function (filas) {
    const q = s => { s = String(s == null ? '' : s); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return '﻿' + filas.map(f => f.map(q).join(',')).join('\r\n');
  };

  V._descargar = function (blob, nombre) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  };

  V._cargarXLSX = function () {
    return window.XLSX ? Promise.resolve() : new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      s.onload = ok;
      s.onerror = () => mal(new Error('No se pudo cargar el generador de Excel. Prueba con CSV.'));
      document.head.appendChild(s);
    });
  };

  V._vNombreArchivo = function (ext) {
    const vw = this._vActual();
    const n = this._norm(vw ? vw.nombre : 'proyectos').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vista';
    return n + '-' + this._hoy() + '.' + ext;
  };

  V._vExportar = async function (o) {
    const { filas, tipos } = this._vTablaExport(o);
    if (o.formato === 'csv') {
      this._descargar(new Blob([this._vCSV(filas)], { type: 'text/csv;charset=utf-8' }), this._vNombreArchivo('csv'));
    } else {
      await this._cargarXLSX();
      const datos = filas.map((f, i) => i === 0 ? f : f.map((v, j) => (tipos[j] === 'numero' && v !== '' && isFinite(Number(v))) ? Number(v) : v));
      const ws = XLSX.utils.aoa_to_sheet(datos);
      ws['!cols'] = filas[0].map((_, j) => ({ wch: Math.min(60, Math.max(10, ...filas.slice(0, 80).map(f => String(f[j] == null ? '' : f[j]).length))) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Vista');
      XLSX.writeFile(wb, this._vNombreArchivo('xlsx'));
    }
    return filas.length - 1;
  };

  V._vModalExportar = function () {
    const n = this._vFilasExport().length;
    const hoy = this._hoy();
    const ej = { iso: hoy, dmy: hoy.slice(8, 10) + '/' + hoy.slice(5, 7) + '/' + hoy.slice(0, 4), larga: fmtFecha(hoy + 'T12:00:00-05:00', { fecha: 'larga' }) };
    const rad = (nom, val, txt, ck) => `<label><input type="radio" name="${nom}" value="${val}" ${ck ? 'checked' : ''}> ${txt}</label>`;
    this._modal({
      titulo: 'Exportar vista',
      ok: 'Exportar',
      html: `<p class="pvm-p">Se exportan <b>${n}</b> fila${n !== 1 ? 's' : ''}: lo que ves ahora, con los filtros de la vista.</p>
        <div class="pvm-g"><div class="pvm-t">Formato</div>${rad('pvx-f', 'csv', 'CSV', true)}${rad('pvx-f', 'xlsx', 'Excel (.xlsx)')}</div>
        <div class="pvm-g"><div class="pvm-t">Qué exportar</div>${rad('pvx-c', 'visibles', 'Columnas visibles', true)}${rad('pvx-c', 'nombres', 'Solo los nombres')}${rad('pvx-c', 'todas', 'Todas las columnas')}</div>
        <div class="pvm-g"><div class="pvm-t">Formato de fecha</div>${rad('pvx-d', 'iso', ej.iso, true)}${rad('pvx-d', 'dmy', ej.dmy)}${rad('pvx-d', 'larga', ej.larga)}
          <label class="pvm-chk"><input type="checkbox" id="pvx-h"> Incluir la hora</label></div>`,
      onOk: async m => {
        const v = nom => m.querySelector('input[name="' + nom + '"]:checked').value;
        const total = await this._vExportar({ formato: v('pvx-f'), cols: v('pvx-c'), fecha: v('pvx-d'), hora: m.querySelector('#pvx-h').checked });
        this._toast('Exportadas ' + total + ' filas');
      },
    });
  };

  // ── Enganches ─────────────────────────────────────────────
  const dibujarOrig = V.dibujar;
  V.dibujar = function () {
    this._vExtras();
    const v = this._v;
    if (this.yo && !v.cargada && !v.cargando) {
      v.cargando = true;
      this._vCargar().catch(e => { v.error = e.message || String(e); }).then(() => {
        v.cargando = false; v.cargada = true;
        return this._vInicial();
      }).then(() => this.dibujar());
    }
    dibujarOrig.apply(this, arguments);
    this._vPost();
  };

  // Cada vez que se vuelven a leer los proyectos, también las vistas (otro las pudo cambiar)
  const cargarOrig = V.cargar;
  V.cargar = async function () {
    await cargarOrig.apply(this, arguments);
    const v = this._v;
    if (v.cargada && !v.cargando && this.yo && this.visible) {
      v.cargando = true;
      try { if (await this._vCargar()) this.dibujar(); } catch (e) { /* se queda con lo que había */ }
      v.cargando = false;
    }
  };

  // Con vista predeterminada, la bitácora abre directo en la pestaña Proyectos (si no se tocó otra antes)
  let tocoMenu = false;
  document.addEventListener('click', e => { if (e.isTrusted && e.target.closest && e.target.closest('.nav-btn')) tocoMenu = true; }, true);
  const abrirPred = () => setTimeout(() => {
    const b = document.querySelector('.nav-btn[data-screen="proyectos"]');
    if (b && !V.visible && !tocoMenu) b.click();
  }, 400);
  let hayPred = false;
  try { hayPred = !!localStorage.getItem(LLAVE_PRED); } catch (e) { /* nada */ }
  if (hayPred) { if (document.readyState === 'complete') abrirPred(); else window.addEventListener('load', abrirPred); }

  // Enlace con #vista=…: abrir la pestaña Proyectos
  if (/#vista=[0-9a-f-]{36}/i.test(location.hash)) {
    setTimeout(() => { const b = document.querySelector('.nav-btn[data-screen="proyectos"]'); if (b && !V.visible) b.click(); }, 500);
  }
})();
