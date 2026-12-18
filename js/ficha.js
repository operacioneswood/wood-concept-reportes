// ─────────────────────────────────────────────────────────────
// js/ficha.js — Ficha del proyecto / OP (como la tarea de ClickUp) y campana
//
// Al tocar el nombre de un proyecto u OP se abre la ficha:
//   izquierda: estado, asignados, fechas, prioridad, etiquetas, descripción,
//              todos los campos personalizados, subtareas y adjuntos
//   derecha:   historial de movimientos y chat (comentarios con @menciones)
// La campana (arriba) muestra los avisos: menciones, comentarios en lo que
// sigues, asignaciones y cambios de estado.
//
// Todo se guarda con los permisos de la base: si no te toca editar algo, la
// base lo rechaza y aquí sale el motivo.
// Mientras ClickUp sea el sistema oficial (config.portal_oficial = false) la
// ficha es de solo lectura, salvo el chat.
//
// Necesita proyectos.js cargado antes. Si algo falla, Proyectos sigue igual.
// ─────────────────────────────────────────────────────────────
(function () {
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;   // es una const global, no está en window
  if (!V || typeof V.dibujar !== 'function') return;

  const esc = s => V._esc(s);
  const ICONO = { fecha: '📅', texto: 'T', texto_largo: '¶', numero: '#', desplegable: '▾', casilla: '☑', adjunto: '📎', emoji: '★' };
  const CLICKUP = id => 'https://app.clickup.com/t/' + encodeURIComponent(id);
  const dia9 = d => d + 'T09:00:00.000Z';                 // misma hora que usa ClickUp para las fechas sin hora

  let F = null;            // la ficha abierta
  let campana = { n: 0, lista: null, abierta: false };

  // ── Lectura ─────────────────────────────────────────────

  async function leer(id) {
    const sb = V.sb;
    const r = await Promise.all([
      sb.from('items').select('*').eq('id', id).maybeSingle(),
      sb.from('item_asignados').select('usuario_id').eq('item_id', id),
      sb.from('comentarios').select('*').eq('item_id', id).order('creado_en'),
      sb.from('actividad').select('*').eq('item_id', id).order('creado_en').order('id'),
      sb.from('adjuntos').select('*').eq('item_id', id).order('subido_en'),
      sb.from('seguidores').select('usuario_id').eq('item_id', id),
      sb.from('items').select('id,tipo,nombre,estado,prioridad,fecha_limite,valores').eq('padre_id', id).order('nombre'),
      sb.from('campos').select('clave,nombre,tipo,opciones,config,area,aplica,orden,activo').eq('activo', true).order('orden'),
      sb.from('estados').select('aplica,clave,nombre,color,orden,tipo,activo,etapa').order('orden'),
      sb.from('config').select('valor').eq('clave', 'portal_oficial').maybeSingle(),
    ]);
    const [it, asg, com, act, adj, seg, sub, camp, est, cfg] = r;
    const err = [it, asg, com, act, adj, seg, sub, camp, est].find(x => x.error);
    if (err) throw err.error;
    if (sub.data) {                                  // las OPs, por NO. OP (01, 02, 03…); sin número, al final
      const nOp = x => String((x.valores && x.valores.no_op) || '').trim();
      sub.data.sort((a, b) => (!nOp(a) !== !nOp(b) ? (nOp(a) ? -1 : 1) : nOp(a).localeCompare(nOp(b), 'es', { numeric: true })));
    }
    if (!it.data) throw new Error('No se encontró el ítem o no tienes acceso.');
    if (window.CamposPrivados) await window.CamposPrivados.mezclar(it.data);
    let padre = null;
    if (it.data.padre_id) {
      const p = await sb.from('items').select('id,nombre').eq('id', it.data.padre_id).maybeSingle();
      padre = p.data || null;
    }
    const ct = await leerContactos(it.data);
    return {
      contactos: ct.lista, contactosProyecto: ct.proyecto, contactosError: ct.error,
      it: it.data, asignados: asg.data.map(x => x.usuario_id), com: com.data, act: act.data, adj: adj.data,
      seguidores: seg.data.map(x => x.usuario_id), sub: sub.data, campos: camp.data, estados: est.data, padre,
      oficial: cfg.data ? cfg.data.valor === true : false,
    };
  }

  // ── Ayudas ──────────────────────────────────────────────

  const U = id => V.usuarios.get(id);
  const nombreU = id => (U(id) || {}).nombre || 'Alguien';
  const campoDe = k => (F.d.campos.find(c => c.clave === k) || V.campos.get(k) || null);
  const estadoDe = (aplica, clave) => F.d.estados.find(e => e.aplica === aplica && e.clave === clave) || { nombre: String(clave || '').toUpperCase(), color: '#87909e', tipo: 'activo', orden: 999 };
  const pill = (aplica, clave) => { const e = estadoDe(aplica, clave); return `<span class="pv-pill" style="background:${esc(e.color)}">${esc(e.nombre)}</span>`; };
  const avatar = (id, extra) => { const u = U(id); return u ? `<span class="pv-avatar ${extra || ''}" style="background:${esc(u.color || '#8a5a3b')}" title="${esc(u.nombre)}">${esc(u.iniciales || u.nombre.slice(0, 2).toUpperCase())}</span>` : ''; };
  const fmt = v => (v ? V._fecha(v) : 'ninguna');
  const corto = (s, n) => V._corto(s, n);

  const adminAjustes = k => !!(V.yo && (V.yo.es_admin || (k && (V.yo.permisos || {})[k])) && typeof V.editarAjustes === 'function');   // ✎ según el permiso (estados o campos)

  // Editable para todos los que tengan nivel "editar" (mientras ClickUp sea el oficial, es modo prueba)
  const esAdm = () => !!(V.yo && V.yo.es_admin);
  function modoPrueba() { return !F.d.oficial && V.nivel === 'editar'; }
  function editable() { return V.nivel === 'editar'; }

  let _toastT;
  function aviso(txt, mal) {
    let t = document.querySelector('.fi-toast');
    if (!t) { t = document.createElement('div'); t.className = 'fi-toast'; document.body.appendChild(t); }
    t.textContent = txt; t.classList.toggle('mal', !!mal); t.hidden = false;
    clearTimeout(_toastT); _toastT = setTimeout(() => { t.hidden = true; }, mal ? 6000 : 2200);
  }

  // ── Abrir / cerrar ──────────────────────────────────────

  async function abrir(id) {
    cerrarMenus();
    if (!F) {
      const fondo = document.createElement('div');
      fondo.className = 'fi-fondo';
      fondo.innerHTML = '<div class="fi-panel" role="dialog" aria-modal="true"></div>';
      document.body.appendChild(fondo);
      document.body.classList.add('fi-abierta');
      fondo.addEventListener('mousedown', e => { if (e.target === fondo) cerrar(); });
      fondo.addEventListener('click', clic);
      fondo.addEventListener('change', cambio);
      fondo.addEventListener('keydown', teclaFicha);
      fondo.addEventListener('input', entrada);
      F = { fondo, panel: fondo.firstChild, id, d: null, filtro: 'todo', borrador: '', menciones: new Map() };
    } else {
      F.id = id; F.borrador = ''; F.menciones = new Map(); F.cForm = null;
    }
    F.panel.innerHTML = '<div class="fi-cargando">Abriendo…</div>';
    try {
      F.d = await leer(id);
    } catch (e) {
      F.panel.innerHTML = `<div class="fi-cargando">No se pudo abrir: ${esc(e.message || e)}<br><button class="pv-btn" data-fi="cerrar">Cerrar</button></div>`;
      return;
    }
    pintar();
    const t = F.panel.querySelector('.fi-linea');
    if (t) t.scrollTop = t.scrollHeight;
  }

  function cerrar() {
    if (!F) return;
    cerrarMenus();
    F.fondo.remove();
    document.body.classList.remove('fi-abierta');
    F = null;
  }

  const teclaGlobal = e => {
    if (e.key !== 'Escape' || !F || window.__edAbierto) return;      // con el cajón de ajustes encima, Esc es del cajón
    if (document.querySelector('.fi-menu')) { cerrarMenus(); e.stopPropagation(); return; }
    e.stopPropagation(); cerrar();
  };
  document.addEventListener('keydown', teclaGlobal, true);

  async function recargar(soloIzq) {
    if (!F) return;
    const borrador = F.panel.querySelector('.fi-caja textarea');
    if (borrador) F.borrador = borrador.value;
    F.d = await leer(F.id);
    pintar();
    refrescarTabla();
  }

  let _tTabla;
  function refrescarTabla() {                // la tabla de atrás se actualiza sola
    clearTimeout(_tTabla);
    _tTabla = setTimeout(() => { if (V.visible) V.cargar(); }, 600);
  }

  // ── Pintar ──────────────────────────────────────────────

  function pintar() {
    const d = F.d, it = d.it;
    const esOp = it.tipo === 'op';
    const ed = editable();
    const prev = F.panel.querySelector('.fi-izq');
    const scrollIzq = prev ? prev.scrollTop : 0;
    const prevL = F.panel.querySelector('.fi-linea');
    const scrollDer = prevL ? prevL.scrollTop : null;
    const bajo = prevL ? prevL.scrollHeight - prevL.scrollTop - prevL.clientHeight < 40 : true;

    F.panel.innerHTML = `
      <div class="fi-izq">
        <div class="fi-cab">
          <span class="fi-tipo">${esOp ? 'OP' : 'Proyecto'}</span>
          ${d.padre ? `<a class="fi-padre" href="#" data-fi="abrir" data-id="${esc(d.padre.id)}" title="Abrir el proyecto">↰ ${esc(corto(d.padre.nombre, 42))}</a>` : ''}
          ${d.sub.length ? `<span class="fi-cnt" title="Subtareas">⤷ ${d.sub.length}</span>` : ''}
          ${d.adj.length ? `<span class="fi-cnt" title="Adjuntos">📎 ${d.adj.length}</span>` : ''}
          <span class="fi-esp"></span>
          ${it.origen === 'portal' ? '' : '<a class="fi-enlace" href="' + CLICKUP(it.id) + '" target="_blank" rel="noopener">Abrir en ClickUp ↗</a>'}
          <button class="fi-x" data-fi="cerrar" title="Cerrar (Esc)">✕</button>
        </div>
        ${!ed ? `<div class="fi-lectura">${'Tu usuario solo puede ver este ítem. Aquí puedes ver todo y usar el chat.'}</div>` : ''}
        ${ed ? `<input class="fi-titulo-in" data-fi-campo="nombre" value="${esc(it.nombre)}">` : `<h2 class="fi-titulo">${esc(it.nombre)}</h2>`}
        ${props(d, it, esOp, ed)}
        ${contactosHTML(d, it, esOp)}
        ${tiempos(d, it)}
        <div class="fi-sec">
          <div class="fi-sec-t">Descripción</div>
          ${ed ? `<textarea class="fi-desc" data-fi-campo="descripcion" rows="3" placeholder="Añade una descripción…">${esc(it.descripcion || '')}</textarea>`
               : (it.descripcion ? `<div class="fi-desc-v">${esc(it.descripcion)}</div>` : '<div class="fi-vacio">Sin descripción</div>')}
        </div>
        ${campos(d, it, ed)}
        ${subtareas(d)}
        ${adjuntos(d)}
      </div>
      <div class="fi-der">
        <div class="fi-der-cab">
          <b>Actividad</b>
          <span class="fi-filtros">${[['todo', 'Todo'], ['com', 'Chat'], ['act', 'Cambios']].map(([k, t]) => `<button class="fi-chip ${F.filtro === k ? 'on' : ''}" data-fi="filtro" data-k="${k}">${t}</button>`).join('')}</span>
          <button class="fi-sigue ${d.seguidores.includes(V.yo.id) ? 'on' : ''}" data-fi="seguir" title="${d.seguidores.includes(V.yo.id) ? 'Dejar de seguir' : 'Seguir: te avisan de los comentarios y cambios'}">🔔 ${d.seguidores.length}</button>
        </div>
        <div class="fi-linea">${linea(d)}</div>
        <div class="fi-caja">
          <div class="fi-sug" hidden></div>
          <textarea rows="2" placeholder="Escribe un comentario. Usa @ para mencionar a alguien…">${esc(F.borrador)}</textarea>
          <div class="fi-caja-pie"><span class="fi-ayuda">Ctrl + Enter para enviar</span><button class="pv-btn fi-enviar" data-fi="enviar">Enviar</button></div>
        </div>
      </div>`;
    F.panel.querySelector('.fi-izq').scrollTop = scrollIzq;
    const l = F.panel.querySelector('.fi-linea');
    if (l) l.scrollTop = scrollDer == null || bajo ? l.scrollHeight : scrollDer;
  }

  function props(d, it, esOp, ed) {
    const sig = esOp && ed ? siguiente(it) : null;
    const asig = d.asignados.map(id => `<span class="fi-persona" ${ed ? 'data-fi="menu-asignar" title="Cambiar asignados" style="cursor:pointer"' : ''}>${avatar(id)}<span>${esc(nombreU(id))}</span>${ed ? `<button class="fi-q" data-fi="desasignar" data-id="${esc(id)}" title="Quitar">✕</button>` : ''}</span>`).join('');
    const p = PV_PRIORIDAD[it.prioridad];
    return `<div class="fi-props">
      <div class="fi-p"><span class="fi-pl">Estado</span><span class="fi-pv">
        ${ed ? `<button class="fi-sel" data-fi="menu-estado">${pill(it.tipo, it.estado)} <span class="fi-flecha">▾</span></button>` : pill(it.tipo, it.estado)}${adminAjustes('estados') ? '<button class="ed-lapiz" data-fi="editar-estados" title="Editar los estados (nombre, color, orden…)">✎</button>' : ''}
        ${sig ? `<button class="fi-sig" data-fi="siguiente" title="Pasar a ${esc(sig.nombre)}">▶ ${esc(sig.nombre)}</button>` : ''}
      </span></div>
      <div class="fi-p"><span class="fi-pl">Asignados</span><span class="fi-pv">${asig || '<span class="fi-vacio">Nadie</span>'}${ed ? '<button class="fi-mas" data-fi="menu-asignar" title="Asignar">＋</button>' : ''}</span></div>
      <div class="fi-p"><span class="fi-pl">Fechas</span><span class="fi-pv">
        ${ed ? `<input type="date" data-fi-campo="fecha_inicio" value="${it.fecha_inicio ? V._dia(it.fecha_inicio) : ''}"> → <input type="date" data-fi-campo="fecha_limite" value="${it.fecha_limite ? V._dia(it.fecha_limite) : ''}">`
             : `${it.fecha_inicio ? fmt(it.fecha_inicio) : '<span class="fi-vacio">Inicio</span>'} → <span class="${it.fecha_limite ? V._claseVence(it, it.fecha_limite) : ''}">${it.fecha_limite ? fmt(it.fecha_limite) : '<span class="fi-vacio">Fecha límite</span>'}</span>`}
      </span></div>
      <div class="fi-p"><span class="fi-pl">Prioridad</span><span class="fi-pv">
        ${ed ? `<select data-fi-campo="prioridad"><option value="">Ninguna</option>${Object.entries(PV_PRIORIDAD).map(([k, x]) => `<option value="${k}" ${it.prioridad === k ? 'selected' : ''}>${esc(x.t)}</option>`).join('')}</select>`
             : (p ? `<span class="pv-prioridad"><span class="pv-bandera" style="color:${p.c}">⚑</span>${esc(p.t)}</span>` : '<span class="fi-vacio">Ninguna</span>')}
      </span></div>
      <div class="fi-p"><span class="fi-pl">Etiquetas</span><span class="fi-pv">
        ${(it.etiquetas || []).map(t => `<span class="pv-etiqueta">${esc(t)}${ed ? `<button class="fi-q" data-fi="quitar-etq" data-t="${esc(t)}">✕</button>` : ''}</span>`).join('')}
        ${ed ? '<input class="fi-etq" data-fi="nueva-etq" placeholder="＋ etiqueta" maxlength="30">' : (!(it.etiquetas || []).length ? '<span class="fi-vacio">Ninguna</span>' : '')}
      </span></div>
    </div>`;
  }

  // ── Tiempos: cuánto lleva y cuánto estuvo en cada estado ──────────────
  // Sale del historial de cambios de estado (no depende de que las fechas estén llenas).
  // Son días corridos. Las pausas cuentan en la etapa donde estaba el ítem.

  function duracion(ms) {
    const h = ms / 3600000;
    if (!(h >= 1)) return '< 1 h';
    if (h < 24) return Math.floor(h) + ' h';
    const dd = Math.floor(h / 24), r = Math.floor(h - dd * 24);
    return dd >= 10 || !r ? dd + ' d' : dd + ' d ' + r + ' h';
  }

  function tiemposCss() {
    if (document.getElementById('fi-tiempos-css')) return;
    const s = document.createElement('style');
    s.id = 'fi-tiempos-css';
    s.textContent = [
      '.fi-t-kpis { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }',
      '.fi-t-k { flex: 1 1 140px; background: #faf6f0; border: 1px solid #efe9e1; border-radius: 10px; padding: 8px 12px; }',
      '.fi-t-k small { display: block; font-size: 11.5px; color: #7a7068; }',
      '.fi-t-k b { font: 400 21px "DM Serif Display", serif; }',
      '.fi-t-k span { display: block; font-size: 11.5px; color: #7a7068; }',
      '.fi-t-et { font-size: 12.5px; color: #4b443d; margin: 0 0 8px; }',
      '.fi-t-et b { font-weight: 600; }',
      '.fi-t-fila { display: grid; grid-template-columns: minmax(120px, 180px) 28px 1fr 68px; align-items: center; gap: 8px; min-height: 26px; font-size: 12.5px; }',
      '.fi-t-fila.ahora .fi-t-d { font-weight: 700; }',
      '.fi-t-v { color: #7a7068; font-size: 11.5px; }',
      '.fi-t-b { height: 6px; background: #f1ebe3; border-radius: 999px; overflow: hidden; }',
      '.fi-t-b i { display: block; height: 100%; border-radius: 999px; }',
      '.fi-t-d { text-align: right; font-variant-numeric: tabular-nums; }',
      '.fi-t-nota { font-size: 11.5px; color: #a69c91; margin-top: 6px; }',
    ].join('\n');
    document.head.appendChild(s);
  }

  function tiempos(d, it) {
    try { return tiemposHTML(d, it); } catch (e) { console.warn('tiempos:', e); return ''; }
  }

  function tiemposHTML(d, it) {
    tiemposCss();
    const est = clave => d.estados.find(e => e.aplica === it.tipo && e.clave === clave) || null;
    const iso = ms => new Date(ms).toISOString();
    const ev = d.act.filter(a => a.tipo === 'estado' && a.despues != null)
      .map(a => ({ t: new Date(a.creado_en).getTime(), antes: a.antes, despues: a.despues }))
      .filter(x => !isNaN(x.t))
      .sort((a, b) => a.t - b.t);
    const ahora = Date.now();
    let creado = new Date(it.creado_en).getTime();
    if (isNaN(creado)) creado = ev.length ? ev[0].t : ahora;
    const actual = est(it.estado);
    const terminado = !!actual && (actual.tipo === 'cerrado' || actual.tipo === 'cancelado');
    const fin = terminado ? (ev.length ? ev[ev.length - 1].t : (it.cerrado_en ? new Date(it.cerrado_en).getTime() : ahora)) : ahora;

    const seg = [];
    if (ev.length) {
      if (ev[0].antes != null) seg.push({ e: ev[0].antes, ini: Math.min(creado, ev[0].t), fin: ev[0].t });
      ev.forEach((x, i) => seg.push({ e: x.despues, ini: x.t, fin: i + 1 < ev.length ? ev[i + 1].t : fin }));
    } else {
      seg.push({ e: it.estado, ini: creado, fin });
    }

    const por = new Map();
    const porEtapa = {};
    let etapaPrev = null;
    for (const s of seg) {
      const e = est(s.e);
      if (e && (e.tipo === 'cerrado' || e.tipo === 'cancelado')) continue;
      const ms = Math.max(0, s.fin - s.ini);
      let r = por.get(s.e);
      if (!r) { r = { e: s.e, veces: 0, ms: 0, primera: s.ini }; por.set(s.e, r); }
      r.veces++; r.ms += ms;
      let et = e && e.tipo !== 'pausa' ? e.etapa : null;
      if (et) etapaPrev = et; else et = etapaPrev;
      if (et && ETAPAS_T[et]) porEtapa[et] = (porEtapa[et] || 0) + ms;
    }

    const empezo = seg.find(s => { const e = est(s.e); return e && e.tipo !== 'pausa' && ETAPAS_T[e.etapa]; });
    const ultimo = seg[seg.length - 1];
    const kpi = (t, v, s) => '<div class="fi-t-k"><small>' + esc(t) + '</small><b>' + esc(v) + '</b>' + (s ? '<span>' + esc(s) + '</span>' : '') + '</div>';
    const kpis = [];
    if (empezo) kpis.push(kpi(terminado ? 'Duró en total' : 'Lleva desde que empezó', duracion(fin - empezo.ini), 'desde el ' + fmt(iso(empezo.ini))));
    else kpis.push(kpi('Todavía sin empezar', duracion(fin - creado), 'desde que se creó'));
    if (!terminado) kpis.push(kpi('En este estado', duracion(ahora - ultimo.ini), 'desde el ' + fmt(iso(ultimo.ini))));
    else kpis.push(kpi(actual.tipo === 'cancelado' ? 'Se canceló el' : 'Terminó el', fmt(iso(fin)), ''));

    const etapas = Object.keys(ETAPAS_T).filter(k => porEtapa[k] > 0)
      .map(k => esc(ETAPAS_T[k]) + ' <b>' + duracion(porEtapa[k]) + '</b>').join(' · ');

    const filas = [...por.values()].sort((a, b) => a.primera - b.primera);
    const max = Math.max(1, ...filas.map(r => r.ms));
    const actualClave = terminado ? null : ultimo.e;
    const tabla = filas.map(r => {
      const e = est(r.e);
      return '<div class="fi-t-fila ' + (r.e === actualClave ? 'ahora' : '') + '"><span class="fi-t-e">' + pill(it.tipo, r.e) + '</span>'
        + '<span class="fi-t-v" title="Veces que estuvo en este estado">' + (r.veces > 1 ? r.veces + '×' : '') + '</span>'
        + '<span class="fi-t-b"><i style="width:' + Math.max(2, r.ms / max * 100) + '%;background:' + esc(e ? e.color : '#87909e') + '"></i></span>'
        + '<span class="fi-t-d">' + duracion(r.ms) + '</span></div>';
    }).join('');

    return '<div class="fi-sec"><div class="fi-sec-t">Tiempos</div>'
      + '<div class="fi-t-kpis">' + kpis.join('') + '</div>'
      + (etapas ? '<div class="fi-t-et">Por etapa: ' + etapas + '</div>' : '')
      + (tabla || '<div class="fi-vacio">Todavía no hay historial de estados.</div>')
      + '<div class="fi-t-nota">Días corridos, calculados con el historial de cambios de estado.' + (ev.length ? '' : ' Este ítem no tiene cambios de estado registrados: se cuenta desde que se creó.') + '</div></div>';
  }

  const ETAPAS_T = { diseno: 'Diseño', fabrica: 'Fábrica', instalacion: 'Instalación' };

  function siguiente(it) {
    const lista = F.d.estados.filter(e => e.aplica === 'op' && e.activo && (e.tipo === 'activo' || e.tipo === 'cerrado')).sort((a, b) => a.orden - b.orden);
    const i = lista.findIndex(e => e.clave === it.estado);
    return i >= 0 && i < lista.length - 1 ? lista[i + 1] : null;
  }

  function campos(d, it, ed) {
    const lista = d.campos.filter(c => c.aplica === 'ambos' || c.aplica === it.tipo);
    const filas = lista.map(c => {
      const v = (it.valores || {})[c.clave];
      return `<div class="fi-campo" data-k="${esc(c.clave)}">
        <span class="fi-cn ${adminAjustes('campos') ? 'fi-cn-ed' : ''}" title="${adminAjustes('campos') ? 'Editar este campo' : esc(c.area || '')}" ${adminAjustes('campos') ? 'data-ed="campo" data-k="' + esc(c.clave) + '"' : ''}><i>${ICONO[c.tipo] || '·'}</i>${esc(c.nombre)}</span>
        <span class="fi-cv">${control(c, v, ed)}</span></div>`;
    }).join('');
    return `<div class="fi-sec"><div class="fi-sec-t">Campos${adminAjustes('campos') ? '<button class="ed-lapiz" data-ed="campo-nuevo" title="Crear un campo personalizado nuevo">＋ Campo</button>' : ''}</div>${filas || '<div class="fi-vacio">Sin campos</div>'}</div>`;
  }

  function control(c, v, ed) {
    const vacio = '<span class="fi-vacio">–</span>';
    switch (c.tipo) {
      case 'fecha':
        return ed ? `<input type="date" data-fi-valor="${esc(c.clave)}" value="${v ? V._dia(v) : ''}">` : (v ? esc(fmt(v)) : vacio);
      case 'texto':
        return ed ? `<input type="text" data-fi-valor="${esc(c.clave)}" value="${esc(v ?? '')}">` : (v ? esc(v) : vacio);
      case 'texto_largo':
        return ed ? `<textarea rows="2" data-fi-valor="${esc(c.clave)}">${esc(v ?? '')}</textarea>` : (v ? `<span class="fi-largo">${esc(v)}</span>` : vacio);
      case 'numero':
        return ed ? `<input type="number" data-fi-valor="${esc(c.clave)}" value="${v ?? ''}">` : (v != null ? esc(v) : vacio);
      case 'casilla':
        return `<input type="checkbox" data-fi-valor="${esc(c.clave)}" ${v ? 'checked' : ''} ${ed ? '' : 'disabled'}>`;
      case 'desplegable': {
        const ops = (c.opciones || []).slice().sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
        const op = ops.find(o => o.id === v);
        return ed
          ? `<select data-fi-valor="${esc(c.clave)}"><option value="">–</option>${ops.map(o => `<option value="${esc(o.id)}" ${o.id === v ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select>`
          : (op ? `<span class="pv-pill pv-pill-suave" style="background:${esc(op.color || '#e5e7eb')}">${esc(op.nombre)}</span>` : vacio);
      }
      case 'emoji': {
        const max = Number((c.config || {}).maximo) || 5, em = (c.config || {}).emoji || '💡';
        let h = '';
        for (let i = 1; i <= max; i++) h += `<button class="fi-em ${v >= i ? 'on' : ''}" ${ed ? `data-fi="emoji" data-k="${esc(c.clave)}" data-n="${i}"` : 'disabled'}>${esc(em)}</button>`;
        return `<span class="fi-ems">${h}</span>`;
      }
      case 'adjunto': {
        const propios = F.d.adj.filter(a => a.campo === c.clave).map(filaAdj);
        const viejos = Array.isArray(v) ? v.map(a => a.url ? `<a class="pv-archivo" href="${esc(a.url)}" target="_blank" rel="noopener">📄 ${esc(corto(a.nombre, 34))}</a>` : `<span class="pv-archivo">📄 ${esc(corto(a.nombre, 34))}</span>`) : [];
        const lista = propios.concat(viejos).join(' ');
        return (lista || (ed ? '' : vacio)) + (ed ? botonSubir(c.clave, '＋ Subir') : '');
      }
      default:
        return v != null ? esc(typeof v === 'object' ? JSON.stringify(v) : v) : vacio;
    }
  }

  function subtareas(d) {
    if (!d.sub.length) return '';
    return `<div class="fi-sec"><div class="fi-sec-t">Subtareas <span class="fi-n">${d.sub.length}</span></div>
      ${d.sub.map(s => `<a class="fi-sub" href="#" data-fi="abrir" data-id="${esc(s.id)}">
        <span class="fi-sub-n">${esc(s.nombre)}</span>${pill(s.tipo, s.estado)}
        <span class="fi-sub-f">${s.fecha_limite ? esc(fmt(s.fecha_limite)) : ''}</span></a>`).join('')}</div>`;
  }

  // Un archivo: enlace externo (ClickUp, Drive) o archivo guardado en el portal (se abre con un enlace temporal)
  function filaAdj(a) {
    const link = a.url_externa
      ? `<a class="pv-archivo fi-adj" href="${esc(a.url_externa)}" target="_blank" rel="noopener">📄 ${esc(a.nombre)}</a>`
      : (a.ruta ? `<a class="pv-archivo fi-adj" href="#" data-fi="abrir-adj" data-ruta="${esc(a.ruta)}">📄 ${esc(a.nombre)}</a>` : `<span class="pv-archivo fi-adj">📄 ${esc(a.nombre)}</span>`);
    const quitar = editable() && (a.subido_por === V.yo.id || esAdm())
      ? `<button class="fi-q" data-fi="borrar-adj" data-id="${esc(a.id)}" data-ruta="${esc(a.ruta || '')}" title="Quitar el archivo">✕</button>` : '';
    return `<span class="fi-adjf">${link}${quitar}</span>`;
  }

  function botonSubir(campo, txt) {
    return `<label class="pv-btn-sec fi-subir" style="cursor:pointer;font-size:12px;padding:3px 10px;margin-left:8px;font-weight:500">${txt || '＋ Subir PDF o archivo'}<input type="file" multiple hidden data-fi-archivo data-campo="${esc(campo || '')}"></label>`;
  }

  function adjuntos(d) {
    const ed = editable();
    const sueltos = d.adj.filter(a => !a.campo);
    if (!sueltos.length && !ed) return '';
    return `<div class="fi-sec"><div class="fi-sec-t">Adjuntos <span class="fi-n">${sueltos.length}</span>${ed ? botonSubir('') : ''}</div>
      ${sueltos.map(filaAdj).join('') || '<div class="fi-vacio">Sin archivos</div>'}</div>`;
  }

  // ── Historial y chat ────────────────────────────────────

  function valorCampo(c, v) {
    if (v == null) return 'nada';
    switch (c && c.tipo) {
      case 'fecha': return fmt(v);
      case 'desplegable': { const o = ((c.opciones) || []).find(x => x.id === v); return o ? o.nombre : '…'; }
      case 'casilla': return v ? 'sí' : 'no';
      case 'adjunto': return Array.isArray(v) ? v.length + ' archivo(s)' : '…';
      case 'emoji': return '★ ' + v;
      default: return corto(typeof v === 'object' ? JSON.stringify(v) : String(v), 60);
    }
  }

  function textoActividad(a) {
    const it = F.d.it;
    const quien = a.usuario_id ? nombreU(a.usuario_id) : a.origen === 'regla' ? 'Automatización' : a.origen === 'clickup' ? 'ClickUp' : 'El sistema';
    const q = `<b>${esc(quien)}</b>`;
    const pr = k => { const p = PV_PRIORIDAD[k]; return p ? `<span class="pv-prioridad"><span class="pv-bandera" style="color:${p.c}">⚑</span>${esc(p.t)}</span>` : 'ninguna'; };
    switch (a.tipo) {
      case 'creado': return `${q} creó ${it.tipo === 'op' ? 'la OP' : 'el proyecto'}`;
      case 'estado': if (a.antes == null) return `${q} · pasó a ${pill(it.tipo, a.despues)}`;
        return `${q} cambió el estado de ${pill(it.tipo, a.antes)} a ${pill(it.tipo, a.despues)}`;
      case 'nombre': return `${q} cambió el nombre${a.despues ? ' a <i>' + esc(corto(a.despues, 60)) + '</i>' : ''}`;
      case 'descripcion': return `${q} actualizó la descripción`;
      case 'fecha_inicio': return `${q} cambió la fecha de inicio de ${esc(fmt(a.antes))} a ${esc(fmt(a.despues))}`;
      case 'fecha_limite': return `${q} cambió la fecha límite de ${esc(fmt(a.antes))} a ${esc(fmt(a.despues))}`;
      case 'prioridad': return `${q} cambió la prioridad de ${pr(a.antes)} a ${pr(a.despues)}`;
      case 'etiquetas': return `${q} cambió las etiquetas`;
      case 'asignado': return `${q} asignó a <b>${esc(nombreU(a.despues))}</b>`;
      case 'desasignado': return `${q} quitó a <b>${esc(nombreU(a.antes))}</b> de los asignados`;
      case 'padre': return `${q} movió el ítem a otro proyecto`;
      case 'campo': {
        const c = campoDe(a.campo);
        return `${q} cambió <b>${esc((c && c.nombre) || a.campo)}</b> de ${esc(valorCampo(c, a.antes))} a ${esc(valorCampo(c, a.despues))}`;
      }
      default: return `${q} · ${esc(a.tipo)}`;
    }
  }

  function conMenciones(texto) {
    let h = esc(texto);
    const nombres = [...V.usuarios.values()].map(u => u.nombre).filter(Boolean).sort((a, b) => b.length - a.length);
    const alt = nombres.map(n => esc(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).concat(['assignees']).join('|');
    h = h.replace(new RegExp('@(' + alt + ')', 'gi'), '<span class="fi-men">@$1</span>');
    return h.replace(/\n/g, '<br>');
  }

  function dia(v) {
    const d = new Date(v);
    const o = { timeZone: PV_CONFIG.zona, weekday: 'long', day: 'numeric', month: 'long' };
    if (V._dia(v).slice(0, 4) !== V._hoy().slice(0, 4)) o.year = 'numeric';
    return d.toLocaleDateString('es-PA', o);
  }

  function linea(d) {
    const ev = [];
    if (F.filtro !== 'act') for (const c of d.com) ev.push({ f: c.creado_en, t: 'c', x: c });
    if (F.filtro !== 'com') for (const a of d.act) ev.push({ f: a.creado_en, t: 'a', x: a });
    ev.sort((a, b) => new Date(a.f) - new Date(b.f));
    if (!ev.length) return '<div class="fi-vacio fi-centro">Todavía no hay nada aquí.</div>';
    let h = '', ult = '';
    for (const e of ev) {
      const dd = V._dia(e.f);
      if (dd !== ult) { ult = dd; h += `<div class="fi-dia"><span>${esc(dia(e.f))}</span></div>`; }
      if (e.t === 'a') {
        h += `<div class="fi-act"><span>${textoActividad(e.x)}</span><time>${esc(V._hora(e.f))}</time></div>`;
      } else {
        const c = e.x, u = c.autor_id ? U(c.autor_id) : null;
        const quien = u ? u.nombre : (c.origen === 'clickup' ? 'ClickBot' : 'Automatización');
        h += `<div class="fi-msg ${u ? '' : 'bot'}">
          ${u ? avatar(c.autor_id, 'fi-av') : '<span class="fi-bot">🤖</span>'}
          <div class="fi-msg-c"><div class="fi-msg-h"><b>${esc(quien)}</b><time>${esc(V._hora(e.f))}</time>${c.editado_en ? '<em>editado</em>' : ''}${c.autor_id === V.yo.id ? `<button class="fi-q" data-fi="borrar-com" data-id="${esc(c.id)}" title="Borrar mi comentario">🗑</button>` : ''}</div>
          <div class="fi-msg-t">${conMenciones(c.texto)}</div></div></div>`;
      }
    }
    return h;
  }

  // ── Menús ───────────────────────────────────────────────

  function cerrarMenus() { document.querySelectorAll('.fi-menu').forEach(m => m.remove()); }

  // pie (opcional, solo administradores): un botón al final de la lista que lleva a editarla en Ajustes
  function menu(ancla, items, cuando, pie) {
    cerrarMenus();
    const m = document.createElement('div');
    m.className = 'fi-menu';
    m.innerHTML = (items.length ? items.map(x => `<button data-v="${esc(x.v)}">${x.h}</button>`).join('') : '<div class="fi-vacio" style="padding:8px 12px">Nada que elegir</div>')
      + (pie ? `<div class="fi-pie"><button data-pie="1">${esc(pie.txt)}</button></div>` : '');
    document.body.appendChild(m);
    const r = ancla.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = (r.bottom + 4 + m.offsetHeight > innerHeight ? Math.max(8, r.top - m.offsetHeight - 4) : r.bottom + 4) + 'px';
    m.addEventListener('click', e => {
      if (e.target.closest('[data-pie]')) { cerrarMenus(); pie.fn(); return; }
      const b = e.target.closest('[data-v]');
      if (b) { cerrarMenus(); cuando(b.dataset.v); }
    });
    setTimeout(() => document.addEventListener('mousedown', fuera, true), 0);
    function fuera(e) { if (!m.contains(e.target)) { cerrarMenus(); document.removeEventListener('mousedown', fuera, true); } }
  }

  // ── Escribir ────────────────────────────────────────────

  async function escribir(fn, ok) {
    try {
      const r = await fn();
      const e = Array.isArray(r) ? r.find(x => x && x.error) : r;
      if (e && e.error) throw e.error;
      if (ok) aviso(ok);
      await recargar();
      return true;
    } catch (e) {
      aviso(e.message || String(e), true);
      try { await recargar(); } catch (_) { /* queda lo anterior */ }
      return false;
    }
  }

  // ── Piezas COMPARTIDAS con la tabla (js/celdas.js) ──────
  // La tabla de afuera y la ficha escriben con estas mismas funciones y abren la
  // misma lista de personas, así lo que se edita en un lado se edita igual en el otro.
  let _tAsig;
  const ED = V.ed = {
    aviso, menu, dia9,
    // Botón de pie para las listas (solo administradores): "＋ Agregar / editar …" abre Ajustes en ese sitio
    pie: (txt, opciones) => (adminAjustes(opciones && opciones.tab === 'estados' ? 'estados' : opciones && opciones.tab === 'personas' ? '' : 'campos') ? { txt, fn: () => V.editarAjustes(opciones) } : null),
    guardar: (id, cambios) => V.sb.from('items').update(cambios).eq('id', id),
    async valor(id, clave, valor) {
      if (window.CamposPrivados && window.CamposPrivados.es(clave)) return window.CamposPrivados.guardar(id, clave, valor);
      const r = await V.sb.from('items').select('valores').eq('id', id).single();      // se lee de nuevo para no pisar lo de otros
      if (r.error) return r;
      const v = Object.assign({}, r.data.valores || {});
      if (valor === null || valor === '' || valor === undefined) delete v[clave]; else v[clave] = valor;
      return V.sb.from('items').update({ valores: v }).eq('id', id);
    },
    asignar: (id, uid) => V.sb.from('item_asignados').insert({ item_id: id, usuario_id: uid }),
    quitar: (id, uid) => V.sb.from('item_asignados').delete().eq('item_id', id).eq('usuario_id', uid),
    // Después de escribir: la ficha abierta y la tabla de atrás se ponen al día
    tras(id) { if (F && F.id === id) recargar().catch(() => {}); refrescarTabla(); },
    // Lista de personas: se marca quién está asignado y cada clic asigna o quita (la lista queda abierta)
    async menuAsignar(ancla, id) {
      const r = await V.sb.from('item_asignados').select('usuario_id').eq('item_id', id);
      if (r.error) { aviso(r.error.message, true); return; }
      const act = new Set(r.data.map(x => x.usuario_id));
      const todos = [...V.usuarios.values()].filter(u => u.activo !== false || act.has(u.id)).sort((x, y) => x.nombre.localeCompare(y.nombre));
      const pie = ED.pie('＋ Agregar / editar personas', { tab: 'personas' });
      cerrarMenus();
      const m = document.createElement('div');
      m.className = 'fi-menu';
      const pintarLista = () => {
        const sc = m.scrollTop;
        m.innerHTML = todos.map(u => `<button data-v="${esc(u.id)}" class="${act.has(u.id) ? 'on' : ''}">${avatar(u.id)} <span>${esc(u.nombre)}</span><span class="fi-ck">${act.has(u.id) ? '✓' : ''}</span></button>`).join('')
          + (pie ? `<div class="fi-pie"><button data-pie="1">${esc(pie.txt)}</button></div>` : '');
        m.scrollTop = sc;
      };
      pintarLista();
      document.body.appendChild(m);
      const a = ancla.getBoundingClientRect();
      m.style.left = Math.max(8, Math.min(a.left, innerWidth - m.offsetWidth - 8)) + 'px';
      m.style.top = (a.bottom + 4 + m.offsetHeight > innerHeight ? Math.max(8, a.top - m.offsetHeight - 4) : a.bottom + 4) + 'px';
      m.addEventListener('click', async e => {
        if (e.target.closest('[data-pie]')) { cerrarMenus(); pie.fn(); return; }
        const b = e.target.closest('[data-v]');
        if (!b) return;
        const uid = b.dataset.v, quita = act.has(uid);
        if (quita) act.delete(uid); else act.add(uid);
        pintarLista();
        const w = await (quita ? ED.quitar(id, uid) : ED.asignar(id, uid));
        if (w.error) { if (quita) act.add(uid); else act.delete(uid); pintarLista(); aviso(w.error.message, true); return; }
        clearTimeout(_tAsig); _tAsig = setTimeout(() => ED.tras(id), 400);
      });
      setTimeout(() => document.addEventListener('mousedown', fuera, true), 0);
      function fuera(e) { if (!m.contains(e.target)) { cerrarMenus(); document.removeEventListener('mousedown', fuera, true); } }
    },
  };

  const guardar = cambios => escribir(() => ED.guardar(F.id, cambios), 'Guardado');
  const guardarValor = (clave, valor) => escribir(() => ED.valor(F.id, clave, valor), 'Guardado');

  let _enviando = false;   // un comentario a la vez: Ctrl+Enter no pasa por el botón deshabilitado
  async function enviar() {
    if (_enviando) return;
    _enviando = true;
    try { await enviarUno(); } finally { _enviando = false; }
  }

  async function enviarUno() {
    const ta = F.panel.querySelector('.fi-caja textarea');
    const texto = ta.value.trim();
    if (!texto) return;
    const ids = [...V.usuarios.values()].filter(u => texto.toLowerCase().includes('@' + u.nombre.toLowerCase())).map(u => u.id);
    const b = F.panel.querySelector('.fi-enviar');
    b.disabled = true;
    const r = await V.sb.from('comentarios').insert({ item_id: F.id, autor_id: V.yo.id, origen: 'persona', texto, menciones: ids });
    b.disabled = false;
    if (r.error) { aviso(r.error.message, true); return; }
    F.borrador = '';
    F.filtro = F.filtro === 'act' ? 'todo' : F.filtro;
    await recargar();
    refrescarTabla();
  }

  // ── Archivos (PDF, planos…) ─────────────────────────────

  // Nombre seguro para el almacenamiento (el nombre original se guarda aparte, para mostrarlo)
  const slugArchivo = n => {
    const i = n.lastIndexOf('.');
    const base = i > 0 ? n.slice(0, i) : n, ext = i > 0 ? n.slice(i).toLowerCase().replace(/[^a-z0-9.]/g, '') : '';
    return (base.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'archivo') + ext;
  };

  async function subirArchivos(input) {
    const archivos = [...input.files], campo = input.dataset.campo || null;
    input.value = '';
    return subirA(F.id, campo, archivos);
  }

  // Sube archivos a un ítem (desde la ficha o desde la celda de la tabla)
  async function subirA(itemId, campo, archivos) {
    if (!archivos.length) return;
    const bucket = V.sb.storage.from('portal-adjuntos');
    let n = 0;
    for (const f of archivos) {
      if (f.size > 50 * 1024 * 1024) { aviso(f.name + ' pasa de 50 MB', true); continue; }
      const ruta = itemId + '/' + Date.now() + '-' + slugArchivo(f.name);
      aviso('Subiendo ' + f.name + '…');
      const s = await bucket.upload(ruta, f, { contentType: f.type || 'application/octet-stream', upsert: false });
      if (s.error) { aviso('No se pudo subir ' + f.name + ': ' + s.error.message, true); continue; }
      const r = await V.sb.from('adjuntos').insert({ item_id: itemId, campo, nombre: f.name, ruta, tipo_mime: f.type || null, tamano: f.size, subido_por: V.yo.id });
      if (r.error) { await bucket.remove([ruta]); aviso('No se pudo guardar ' + f.name + ': ' + r.error.message, true); continue; }
      n++;
    }
    if (n) aviso(n === 1 ? 'Archivo subido' : n + ' archivos subidos');
    if (F && F.id === itemId) await recargar(); else refrescarTabla();
  }

  // ── Visor de PDF dentro de la bitácora ──────────────────
  // Los PDF se ven en una ventana encima de la pantalla, con botones para abrirlos completos en otra
  // pestaña o descargarlos. En el celular se abren como siempre (el celular no muestra PDF dentro de una página).
  const MOVIL = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const esPdf = t => /\.pdf(?:$|[?#\s])/i.test(String(t || ''));
  const nombreDeRuta = r => { try { return decodeURIComponent(String(r).split('/').pop()).replace(/^\d{10,}-/, ''); } catch (x) { return 'archivo.pdf'; } };
  const urlFirmada = async ruta => { const r = await V.sb.storage.from('portal-adjuntos').createSignedUrl(ruta, 300); if (r.error) throw r.error; return r.data.signedUrl; };
  let visorAbierto = null;
  function cerrarVisor() {
    if (!visorAbierto) return;
    const v = visorAbierto; visorAbierto = null;
    document.removeEventListener('keydown', v.tecla, true);
    if (v.obj) URL.revokeObjectURL(v.obj);
    v.ov.remove();
  }
  function visor(obtenerUrl, nombre) {
    cerrarVisor();
    if (!document.getElementById('wcv-css')) {
      const st = document.createElement('style'); st.id = 'wcv-css';
      st.textContent = '.wcv{position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;padding:20px}'
        + '.wcv-caja{background:#fff;color:#111;border-radius:10px;width:min(1100px,100%);height:100%;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.4)}'
        + '.wcv-cab{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid #e5e7eb;background:#f8fafc}'
        + '.wcv-nom{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}'
        + '.wcv-btn{border:1px solid #cbd5e1;background:#fff;color:#111;border-radius:6px;padding:6px 10px;font-size:13px;cursor:pointer;text-decoration:none;white-space:nowrap}'
        + '.wcv-btn:hover{background:#eef2f7}.wcv-btn[hidden]{display:none}'
        + '.wcv-cuerpo{flex:1;min-height:0;display:flex}.wcv-frame{flex:1;width:100%;border:0}'
        + '.wcv-msg{margin:auto;color:#475569;padding:20px;text-align:center}'
        + '@media (max-width:700px){.wcv{padding:0}.wcv-caja{border-radius:0}}';
      document.head.appendChild(st);
    }
    const ov = document.createElement('div'); ov.className = 'wcv';
    ov.innerHTML = '<div class="wcv-caja" role="dialog" aria-label="Vista del archivo"><div class="wcv-cab"><b class="wcv-nom">' + esc(nombre || 'Archivo') + '</b>'
      + '<a class="wcv-btn wcv-fuera" target="_blank" rel="noopener" hidden>↗ Abrir en otra pestaña</a><a class="wcv-btn wcv-baja" hidden>⬇ Descargar</a>'
      + '<button type="button" class="wcv-btn wcv-x" aria-label="Cerrar">✕</button></div><div class="wcv-cuerpo"><div class="wcv-msg">Abriendo el archivo…</div></div></div>';
    document.body.appendChild(ov);
    const v = { ov, obj: null, tecla: ev => { if (ev.key === 'Escape') { ev.stopPropagation(); cerrarVisor(); } } };
    visorAbierto = v;
    document.addEventListener('keydown', v.tecla, true);
    ov.addEventListener('click', ev => { if (ev.target === ov || (ev.target.closest && ev.target.closest('.wcv-x'))) cerrarVisor(); });
    const cuerpo = ov.querySelector('.wcv-cuerpo'), fuera = ov.querySelector('.wcv-fuera'), baja = ov.querySelector('.wcv-baja');
    const msg = t => { cuerpo.innerHTML = '<div class="wcv-msg">' + t + '</div>'; };
    (async () => {
      let url;
      try { url = await obtenerUrl(); } catch (e) { msg('No se pudo abrir el archivo' + (e && e.message ? ': ' + esc(e.message) : '') + '.'); return; }
      if (visorAbierto !== v) return;
      fuera.href = url; fuera.hidden = false;
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const b = new Blob([await r.arrayBuffer()], { type: 'application/pdf' });
        if (visorAbierto !== v) return;
        v.obj = URL.createObjectURL(b);
        fuera.href = v.obj; baja.href = v.obj; baja.download = nombre || 'archivo.pdf'; baja.hidden = false;
        cuerpo.innerHTML = '<iframe class="wcv-frame" title="' + esc(nombre || 'Archivo') + '"></iframe>';
        cuerpo.querySelector('iframe').src = v.obj;
      } catch (e) { msg('No se puede mostrar aquí. Usa “Abrir en otra pestaña”.'); }
    })();
  }
  V.verPdf = visor;

  async function abrirAdjunto(ruta, nombre) {
    if (!MOVIL && esPdf(ruta)) { visor(() => urlFirmada(ruta), nombre || nombreDeRuta(ruta)); return; }
    const w = window.open('', '_blank');                         // se abre ya para que el navegador no lo bloquee
    const r = await V.sb.storage.from('portal-adjuntos').createSignedUrl(ruta, 300);
    if (r.error) { if (w) w.close(); aviso('No se pudo abrir el archivo: ' + r.error.message, true); return; }
    if (w) w.location = r.data.signedUrl; else window.open(r.data.signedUrl, '_blank');
  }

  // Archivos que vinieron de ClickUp: si ya se pasaron a nuestro almacenamiento, se abren de ahí;
  // si todavía no, se abre el enlace de ClickUp de siempre.
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[href*="clickup-attachments.com/"]') : null;
    if (!a || !V.sb || !V.yo) return;
    const m = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(a.href);
    if (!m) return;
    const nom = (a.title || a.textContent || '').replace('📄', '').trim();
    if (!MOVIL && (esPdf(nom) || esPdf(a.textContent) || esPdf((a.getAttribute('href') || '').split('?')[0]))) {
      e.preventDefault();
      const href0 = a.href;
      visor(async () => {
        const r = await V.sb.from('adjuntos').select('ruta').like('url_externa', '%' + m[0] + '%').not('ruta', 'is', null).limit(1);
        const ruta = r.data && r.data[0] && r.data[0].ruta;
        return ruta ? await urlFirmada(ruta).catch(() => href0) : href0;
      }, nom);
      return;
    }
    const w = window.open('', '_blank');                         // se abre ya para que el navegador no lo bloquee
    if (!w) return;
    e.preventDefault();
    try { w.opener = null; } catch (x) { /* nada */ }
    const href = a.href;
    const buscar = (async () => {
      const r = await V.sb.from('adjuntos').select('ruta').like('url_externa', '%' + m[0] + '%').not('ruta', 'is', null).limit(1);
      const ruta = r.data && r.data[0] && r.data[0].ruta;
      if (!ruta) return href;
      const s = await V.sb.storage.from('portal-adjuntos').createSignedUrl(ruta, 300);
      return s.error ? href : s.data.signedUrl;
    })().catch(() => href);
    Promise.race([buscar, new Promise(ok => setTimeout(() => ok(href), 6000))]).then(u => { w.location.replace(u); });
  }, true);

  async function quitarAdjunto(id, ruta) {
    if (!confirm('¿Quitar este archivo?')) return;
    await escribir(async () => {
      const r = await V.sb.from('adjuntos').delete().eq('id', id);
      if (!r.error && ruta) await V.sb.storage.from('portal-adjuntos').remove([ruta]);
      return r;
    }, 'Archivo quitado');
  }

  // ── Eventos de la ficha ─────────────────────────────────

  function clic(e) {
    const b = e.target.closest('[data-fi]');
    if (!b) return;
    const a = b.dataset.fi;
    if (a.indexOf('c-') === 0) { contactosClic(b, a); return; }
    if (a === 'abrir') { e.preventDefault(); abrir(b.dataset.id); }
    else if (a === 'cerrar') cerrar();
    else if (a === 'filtro') { F.filtro = b.dataset.k; pintar(); }
    else if (a === 'enviar') enviar();
    else if (a === 'seguir') {
      const sigo = F.d.seguidores.includes(V.yo.id);
      escribir(() => sigo ? V.sb.from('seguidores').delete().eq('item_id', F.id).eq('usuario_id', V.yo.id)
                          : V.sb.from('seguidores').insert({ item_id: F.id, usuario_id: V.yo.id }), sigo ? 'Ya no sigues este ítem' : 'Ahora sigues este ítem');
    }
    else if (a === 'borrar-com') { if (confirm('¿Borrar tu comentario?')) escribir(() => V.sb.from('comentarios').delete().eq('id', b.dataset.id), 'Comentario borrado'); }
    else if (a === 'abrir-adj') { e.preventDefault(); abrirAdjunto(b.dataset.ruta, (b.textContent || '').replace('📄', '').trim()); }
    else if (!editable()) return;
    else if (a === 'borrar-adj') quitarAdjunto(b.dataset.id, b.dataset.ruta);
    else if (a === 'menu-estado') {
      const it = F.d.it;
      const lista = F.d.estados.filter(x => x.aplica === it.tipo && x.activo).sort((x, y) => x.orden - y.orden);
      menu(b, lista.map(x => ({ v: x.clave, h: `<span class="pv-pill" style="background:${esc(x.color)}">${esc(x.nombre)}</span>` })), v => { if (v !== it.estado) guardar({ estado: v }); }, ED.pie('＋ Agregar / editar estados', { tab: 'estados', aplica: it.tipo }));
    }
    else if (a === 'siguiente') { const s = siguiente(F.d.it); if (s) guardar({ estado: s.clave }); }
    else if (a === 'menu-asignar') ED.menuAsignar(b, F.id);
    else if (a === 'desasignar') escribir(() => ED.quitar(F.id, b.dataset.id), 'Quitado');
    else if (a === 'quitar-etq') guardar({ etiquetas: (F.d.it.etiquetas || []).filter(t => t !== b.dataset.t) });
    else if (a === 'emoji') {
      const k = b.dataset.k, n = Number(b.dataset.n), act = (F.d.it.valores || {})[k];
      guardarValor(k, act === n ? null : n);
    }
  }

  function cambio(e) {
    if (!editable()) return;
    const t = e.target;
    if (t.dataset.fiCampo) {
      const k = t.dataset.fiCampo;
      let v = t.value;
      if (k === 'nombre') { v = v.trim(); if (!v) { pintar(); return; } if (v !== F.d.it.nombre) guardar({ nombre: v }); return; }
      if (k === 'descripcion') { if (v !== (F.d.it.descripcion || '')) guardar({ descripcion: v || null }); return; }
      if (k === 'fecha_inicio' || k === 'fecha_limite') { guardar({ [k]: v ? dia9(v) : null }); return; }
      if (k === 'prioridad') { guardar({ prioridad: v || null }); return; }
    } else if (t.dataset.fiArchivo !== undefined) {
      subirArchivos(t);
    } else if (t.dataset.fiValor) {
      const c = campoDe(t.dataset.fiValor);
      if (!c) return;
      let v;
      if (c.tipo === 'fecha') v = t.value ? dia9(t.value) : null;
      else if (c.tipo === 'numero') v = t.value === '' ? null : Number(t.value);
      else if (c.tipo === 'casilla') v = t.checked;
      else v = t.value === '' ? null : t.value;
      guardarValor(c.clave, v);
    }
  }

  function teclaFicha(e) {
    const t = e.target;
    if (t.matches('.fi-caja textarea') && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar(); return; }
    if (t.dataset && t.dataset.fi === 'nueva-etq' && e.key === 'Enter') {
      e.preventDefault();
      const v = t.value.trim();
      if (v && !(F.d.it.etiquetas || []).includes(v)) guardar({ etiquetas: (F.d.it.etiquetas || []).concat(v) });
    }
  }

  // @menciones: al escribir @ sale la lista de personas
  function entrada(e) {
    const t = e.target;
    if (!t.matches('.fi-caja textarea')) return;
    const sug = F.panel.querySelector('.fi-sug');
    const m = /@([^\s@]*)$/.exec(t.value.slice(0, t.selectionStart));
    if (!m) { sug.hidden = true; return; }
    const q = V._norm(m[1]);
    const lista = [...V.usuarios.values()].filter(u => u.activo !== false && V._norm(u.nombre).includes(q)).slice(0, 6);
    if (!lista.length) { sug.hidden = true; return; }
    sug.innerHTML = lista.map(u => `<button type="button" data-n="${esc(u.nombre)}">${avatar(u.id)} ${esc(u.nombre)}</button>`).join('');
    sug.hidden = false;
    sug.onmousedown = ev => {
      const b = ev.target.closest('[data-n]');
      if (!b) return;
      ev.preventDefault();
      const pos = t.selectionStart, antes = t.value.slice(0, pos).replace(/@[^\s@]*$/, '@' + b.dataset.n + ' ');
      t.value = antes + t.value.slice(pos);
      t.selectionStart = t.selectionEnd = antes.length;
      sug.hidden = true; t.focus();
    };
  }

  // ── Tocar un nombre abre la ficha ───────────────────────

  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a.pv-nombre');
    if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (!V.raiz || !V.raiz.contains(a)) return;
    const fila = a.closest('tr[data-id]');      // también los ítems creados en el portal (sin enlace a ClickUp)
    const m = /\/t\/([^/?#]+)/.exec(a.getAttribute('href') || '');
    const id = fila ? fila.dataset.id : m && decodeURIComponent(m[1]);
    if (!id) return;
    e.preventDefault(); e.stopPropagation();
    abrir(id);
  }, true);

  // ── Campana ─────────────────────────────────────────────

  async function contarAvisos() {
    if (!V.yo || !V.sb) return;
    const r = await V.sb.from('notificaciones').select('id', { count: 'exact', head: true }).eq('leida', false);
    if (r.error) return;
    campana.n = r.count || 0;
    const b = document.querySelector('.fi-campana .fi-badge');
    if (b) { b.textContent = campana.n > 99 ? '99+' : campana.n; b.hidden = !campana.n; }
  }

  function ponerCampana() {
    const cont = V.raiz && V.raiz.querySelector('.pv-usuario');
    if (!cont || cont.querySelector('.fi-campana')) return;
    const b = document.createElement('button');
    b.className = 'fi-campana';
    b.title = 'Avisos';
    b.innerHTML = `🔔<span class="fi-badge" ${campana.n ? '' : 'hidden'}>${campana.n > 99 ? '99+' : campana.n}</span>`;
    b.addEventListener('click', ev => { ev.stopPropagation(); abrirCampana(b); });
    cont.prepend(b);
  }

  const haceCuanto = v => {
    const s = (Date.now() - new Date(v)) / 1000;
    if (s < 60) return 'ahora';
    if (s < 3600) return Math.floor(s / 60) + ' min';
    if (s < 86400) return Math.floor(s / 3600) + ' h';
    return Math.floor(s / 86400) + ' d';
  };
  const ICONO_AVISO = { mencion: '＠', comentario: '💬', cambio: '🔁', asignado: '👤' };

  async function abrirCampana(ancla) {
    const viejo = document.querySelector('.fi-avisos');
    if (viejo) { viejo.remove(); return; }
    const p = document.createElement('div');
    p.className = 'fi-avisos';
    p.innerHTML = '<div class="fi-avisos-cab"><b>Avisos</b><button class="fi-chip" data-a="todas">Marcar todas como leídas</button></div><div class="fi-avisos-l"><div class="fi-vacio fi-centro">Cargando…</div></div>';
    document.body.appendChild(p);
    const r = ancla.getBoundingClientRect();
    p.style.top = r.bottom + 6 + 'px';
    p.style.left = Math.max(8, Math.min(r.right - 360, innerWidth - 368)) + 'px';
    const cierra = ev => { if (!p.contains(ev.target)) { p.remove(); document.removeEventListener('mousedown', cierra, true); } };
    setTimeout(() => document.addEventListener('mousedown', cierra, true), 0);

    const q = await V.sb.from('notificaciones').select('*').order('creado_en', { ascending: false }).limit(40);
    const l = p.querySelector('.fi-avisos-l');
    if (q.error) { l.innerHTML = `<div class="fi-vacio fi-centro">No se pudieron leer: ${esc(q.error.message)}</div>`; return; }
    l.innerHTML = q.data.length ? q.data.map(n => `<button class="fi-aviso ${n.leida ? '' : 'nuevo'}" data-id="${n.id}" data-item="${esc(n.item_id || '')}">
        <span class="fi-aviso-i">${ICONO_AVISO[n.tipo] || '•'}</span><span class="fi-aviso-t">${esc(n.texto)}</span><time>${esc(haceCuanto(n.creado_en))}</time></button>`).join('')
      : '<div class="fi-vacio fi-centro">No tienes avisos. Te llegan cuando te mencionan, te asignan o comentan en lo que sigues.</div>';
    p.addEventListener('click', async ev => {
      if (ev.target.closest('[data-a="todas"]')) {
        await V.sb.from('notificaciones').update({ leida: true }).eq('leida', false);
        l.querySelectorAll('.nuevo').forEach(x => x.classList.remove('nuevo'));
        contarAvisos(); return;
      }
      const b = ev.target.closest('.fi-aviso');
      if (!b) return;
      p.remove();
      if (b.classList.contains('nuevo')) { await V.sb.from('notificaciones').update({ leida: true }).eq('id', Number(b.dataset.id)); contarAvisos(); }
      if (b.dataset.item) abrir(b.dataset.item);
    });
  }

  // ── Contactos de la obra (arquitecto, encargado de obra…) ──────────────
  // Diseño los anota en el proyecto; Instalación y los demás los ven (y llaman con un toque).
  // Tabla: portal.proyecto_contactos (sql/26). Si todavía no existe, esta parte simplemente no aparece.
  const PAIS_TEL = '507';
  const ROLES_CONTACTO = ['Encargado de obra', 'Arquitecto', 'Cliente', 'Propietario', 'Administración del edificio', 'Otro'];
  const soloDigitos = s => String(s || '').replace(/\D+/g, '');
  const telHref = s => { const t = String(s || '').trim(); const d = soloDigitos(t); return d ? 'tel:' + (t.charAt(0) === '+' ? '+' : '') + d : ''; };
  const waHref = s => {
    const t = String(s || '').trim(); let d = soloDigitos(t);
    if (!d) return '';
    if (t.charAt(0) !== '+') { if (d.indexOf('00') === 0) d = d.slice(2); else if (d.length <= 8) d = PAIS_TEL + d; }
    return 'https://wa.me/' + d;
  };
  const puedeContactos = () => esAdm() || (PV_CONFIG.bitacora === 'diseno' && V.nivel === 'editar');

  async function proyectoDe(it) {
    if (it.tipo === 'proyecto') return it.id;
    let cur = it;
    for (let i = 0; i < 4 && cur.padre_id; i++) {
      const p = await V.sb.from('items').select('id,tipo,padre_id').eq('id', cur.padre_id).maybeSingle();
      if (!p.data) return null;
      if (p.data.tipo === 'proyecto') return p.data.id;
      cur = p.data;
    }
    return null;
  }

  async function leerContactos(it) {
    try {
      const pid = await proyectoDe(it);
      if (!pid) return { proyecto: null, lista: [], error: null };
      const r = await V.sb.from('proyecto_contactos').select('*').eq('proyecto_id', pid).order('orden').order('creado_en');
      if (r.error) return { proyecto: pid, lista: [], error: r.error.message };
      return { proyecto: pid, lista: r.data || [], error: null };
    } catch (e) { return { proyecto: null, lista: [], error: String((e && e.message) || e) }; }
  }

  function tarjetaContacto(c, ed) {
    const th = telHref(c.telefono), wh = waHref(c.telefono);
    return '<div class="fi-ct">'
      + '<div class="fi-ct-cab"><span class="fi-ct-rol">' + esc(c.rol) + '</span><b class="fi-ct-nom">' + esc(c.nombre) + '</b>'
      + (ed ? '<button class="fi-ct-ed" data-fi="c-edit" data-id="' + esc(c.id) + '" title="Editar">✎</button><button class="fi-ct-ed" data-fi="c-borrar" data-id="' + esc(c.id) + '" title="Borrar">🗑</button>' : '')
      + '</div><div class="fi-ct-acc">'
      + (th ? '<a class="fi-ct-b" href="' + esc(th) + '">📞 ' + esc(c.telefono) + '</a>' : '')
      + (wh ? '<a class="fi-ct-b wa" href="' + esc(wh) + '" target="_blank" rel="noopener">💬 WhatsApp</a>' : '')
      + (c.correo ? '<a class="fi-ct-b" href="mailto:' + esc(c.correo) + '">✉ ' + esc(c.correo) + '</a>' : '')
      + '</div>' + (c.nota ? '<div class="fi-ct-nota">' + esc(c.nota) + '</div>' : '') + '</div>';
  }

  function formContacto(f) {
    const v = k => esc(f[k] || '');
    const roles = ROLES_CONTACTO.concat(f.rol && ROLES_CONTACTO.indexOf(f.rol) < 0 ? [f.rol] : []);
    return '<div class="fi-ct fi-ct-form">'
      + '<div class="fi-ct-fila"><label>Rol<select class="fi-ct-in" name="rol">' + roles.map(r => '<option' + (r === f.rol ? ' selected' : '') + '>' + esc(r) + '</option>').join('') + '</select></label>'
      + '<label>Nombre<input class="fi-ct-in" name="nombre" value="' + v('nombre') + '" placeholder="Nombre y apellido" autocomplete="off"></label></div>'
      + '<div class="fi-ct-fila"><label>Teléfono<input class="fi-ct-in" name="telefono" type="tel" inputmode="tel" value="' + v('telefono') + '" placeholder="6000-0000 o +507 6000-0000" autocomplete="off"></label>'
      + '<label>Correo<input class="fi-ct-in" name="correo" type="email" inputmode="email" value="' + v('correo') + '" placeholder="correo@ejemplo.com" autocomplete="off"></label></div>'
      + '<label>Nota<input class="fi-ct-in" name="nota" value="' + v('nota') + '" placeholder="Ej.: llamar antes de ir · entra por el estacionamiento B" autocomplete="off"></label>'
      + '<div class="fi-ct-pie"><button class="pv-btn-sec" data-fi="c-cancelar">Cancelar</button><button class="pv-btn fi-ct-guardar" data-fi="c-guardar">Guardar contacto</button></div></div>';
  }

  function contactosHTML(d, it, esOp) {
    if (d.contactosError || !d.contactosProyecto) return '';
    const ed = puedeContactos();
    const lista = d.contactos || [];
    return '<div class="fi-sec fi-contactos"><div class="fi-sec-t">Contactos de la obra' + (esOp ? ' <span class="fi-n">del proyecto</span>' : '')
      + (ed && !F.cForm ? '<button class="ed-lapiz fi-ct-mas" data-fi="c-nuevo">＋ Agregar contacto</button>' : '') + '</div>'
      + lista.map(c => (F.cForm && F.cForm.id === c.id) ? formContacto(F.cForm) : tarjetaContacto(c, ed)).join('')
      + (F.cForm && !F.cForm.id ? formContacto(F.cForm) : '')
      + (!lista.length && !F.cForm ? '<div class="fi-vacio">' + (ed ? 'Aún no hay contactos. Agrega al arquitecto o al encargado de la obra para que Instalación pueda llamarlos.' : 'Diseño todavía no ha anotado contactos de esta obra.') + '</div>' : '')
      + '</div>';
  }

  async function contactosClic(b, a) {
    if (!puedeContactos() || !F) return;
    const d = F.d;
    if (a === 'c-nuevo') {
      F.cForm = { id: null, rol: 'Encargado de obra', nombre: '', telefono: '', correo: '', nota: '' };
      pintar();
      const i = F.panel.querySelector('.fi-ct-form [name=nombre]'); if (i) i.focus();
      return;
    }
    if (a === 'c-edit') { const c = (d.contactos || []).find(x => x.id === b.dataset.id); if (c) { F.cForm = Object.assign({}, c); pintar(); } return; }
    if (a === 'c-cancelar') { F.cForm = null; pintar(); return; }
    if (a === 'c-borrar') {
      if (confirm('¿Borrar este contacto?')) {
        const ok = await escribir(() => V.sb.from('proyecto_contactos').delete().eq('id', b.dataset.id).select('id').then(r => (!r.error && (!r.data || !r.data.length)) ? { error: { message: 'No tienes permiso para borrar contactos.' } } : r), 'Contacto borrado');
        if (ok) cargarContactosTodos().then(redibujarContactos).catch(() => {});
      }
      return;
    }
    if (a === 'c-guardar') {
      const g = k => { const el = F.panel.querySelector('.fi-ct-form [name=' + k + ']'); return el ? el.value.trim() : ''; };
      const fila = { rol: g('rol') || 'Otro', nombre: g('nombre'), telefono: g('telefono') || null, correo: g('correo') || null, nota: g('nota') || null };
      if (!fila.nombre) { aviso('Escribe el nombre del contacto', true); return; }
      if (fila.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fila.correo)) { aviso('El correo no parece válido', true); return; }
      const id = F.cForm && F.cForm.id;
      const ok = await escribir(() => {
        const q = id ? V.sb.from('proyecto_contactos').update(fila).eq('id', id).select('id')
                     : V.sb.from('proyecto_contactos').insert(Object.assign({ proyecto_id: d.contactosProyecto, orden: (d.contactos || []).length }, fila)).select('id');
        return q.then(r => (!r.error && (!r.data || !r.data.length)) ? { error: { message: 'No tienes permiso para guardar contactos.' } } : r);
      }, 'Contacto guardado');
      if (ok) { F.cForm = null; pintar(); cargarContactosTodos().then(redibujarContactos).catch(() => {}); }
    }
  }

  // Columna "Contacto de obra" de la tabla (el proyecto de cada OP es su padre)
  const contactosPorProyecto = new Map();
  const proyectoIdDe = it => (it.tipo === 'proyecto' ? it.id : it.padre_id);
  async function cargarContactosTodos() {
    try {
      const r = await V.sb.from('proyecto_contactos').select('id,proyecto_id,rol,nombre,telefono,correo,nota,orden').order('orden');
      if (r.error) return false;
      contactosPorProyecto.clear();
      for (const c of r.data || []) {
        if (!contactosPorProyecto.has(c.proyecto_id)) contactosPorProyecto.set(c.proyecto_id, []);
        contactosPorProyecto.get(c.proyecto_id).push(c);
      }
      return true;
    } catch (e) { return false; }
  }
  const redibujarContactos = ok => { if (ok && V.ui && !V.ui.ocultas.has('contactos') && V.visible) V.dibujar(); };
  V.contactosDe = pid => contactosPorProyecto.get(pid) || [];

  // La columna solo existe cuando la tabla de contactos existe. Queda oculta por defecto (menú Columnas) salvo en Instalación.
  let columnaContactos = false;
  function activarColumnaContactos() {
    if (columnaContactos) return;
    columnaContactos = true;
    PV_COLUMNAS.push({ k: 'contactos', t: 'Contacto de obra', tipo: 'contactos' });
    try {
      const llave = 'pv-ct-visto' + PV_CONFIG.sufijo;
      if (!localStorage.getItem(llave)) {
        localStorage.setItem(llave, '1');
        if (PV_CONFIG.bitacora !== 'instalacion') { V.ui.ocultas.add('contactos'); V._guardarUI(); }
      }
    } catch (e) { /* sin almacenamiento */ }
  }
  const valorOriginal = V._valor;
  V._valor = function (it, c) {
    if (c && c.k === 'contactos') {
      const l = contactosPorProyecto.get(proyectoIdDe(it)) || [];
      return l.length ? l.map(x => x.nombre + ' ' + (x.telefono || '')).join(' · ') : null;
    }
    return valorOriginal.apply(this, arguments);
  };
  const celdaOriginal = V._celda;
  V._celda = function (it, c) {
    if (c && c.k === 'contactos') {
      const l = contactosPorProyecto.get(proyectoIdDe(it)) || [];
      if (!l.length) return '';
      const pri = l.slice().sort((a, b) => (a.rol === 'Encargado de obra' ? 0 : 1) - (b.rol === 'Encargado de obra' ? 0 : 1))[0];
      const th = telHref(pri.telefono);
      const txt = esc(pri.nombre) + (pri.telefono ? ' · ' + esc(pri.telefono) : '');
      return '<span class="pv-ct">' + (th ? '<a href="' + esc(th) + '" title="Llamar a ' + esc(pri.nombre) + (pri.rol ? ' (' + esc(pri.rol) + ')' : '') + '">📞 ' + txt + '</a>' : '<span>' + txt + '</span>')
        + (l.length > 1 ? '<span class="pv-nops" title="' + esc(l.map(x => x.rol + ': ' + x.nombre + (x.telefono ? ' · ' + x.telefono : '')).join(' | ')) + '">+' + (l.length - 1) + '</span>' : '') + '</span>';
    }
    return celdaOriginal.apply(this, arguments);
  };
  const cargarOriginal0 = V.cargar;
  V.cargar = async function () {
    const r = await cargarOriginal0.apply(this, arguments);
    try { const ok = await cargarContactosTodos(); if (ok) activarColumnaContactos(); redibujarContactos(ok); } catch (e) { /* sin contactos esta vez */ }
    return r;
  };

  // La campana se dibuja con la tabla y se actualiza sola
  const dibujarOriginal = V.dibujar;
  V.dibujar = function () {
    const r = dibujarOriginal.apply(this, arguments);
    try { ponerCampana(); } catch (e) { console.warn('ficha:', e); }
    return r;
  };
  const cargarOriginal = V.cargar;
  V.cargar = async function () {
    const r = await cargarOriginal.apply(this, arguments);
    try { await contarAvisos(); } catch (e) { /* sin avisos esta vez */ }
    return r;
  };
  setInterval(() => { if (V.visible && !document.hidden && V.yo) contarAvisos().catch(() => {}); }, 60000);

  // ── Archivos desde la celda de la tabla (📎 subir PDF o planos, como en ClickUp) ──
  const adjPorCelda = new Map();   // 'itemId|campo' → archivos subidos al portal
  async function cargarAdjuntosCeldas() {
    try {
      const r = await V.sb.from('adjuntos').select('id,item_id,campo,nombre,ruta,url_externa').not('campo', 'is', null).limit(5000);
      if (r.error || !r.data) return false;
      adjPorCelda.clear();
      for (const a of r.data) { const k = a.item_id + '|' + a.campo; if (!adjPorCelda.has(k)) adjPorCelda.set(k, []); adjPorCelda.get(k).push(a); }
      return true;
    } catch (e) { return false; }
  }
  const celdaOriginal2 = V._celda;
  V._celda = function (it, c) {
    if (c && c.tipo === 'adjunto') {
      try {
        const base = celdaOriginal2.apply(this, arguments);
        const propios = (adjPorCelda.get(it.id + '|' + c.k) || []).map(a => a.url_externa
          ? '<a class="pv-archivo" href="' + esc(a.url_externa) + '" target="_blank" rel="noopener" title="' + esc(a.nombre) + '">📄 ' + esc(corto(a.nombre, 22)) + '</a>'
          : '<a class="pv-archivo" href="#" data-adjt="' + esc(a.ruta || '') + '" title="' + esc(a.nombre) + '">📄 ' + esc(corto(a.nombre, 22)) + '</a>').join(' ');
        const subir = V.nivel === 'editar' ? '<label class="pv-subir-celda" title="Subir PDF o archivo">📎<input type="file" multiple hidden data-adjt-campo="' + esc(c.k) + '"></label>' : '';
        return base + (base && propios ? ' ' : '') + propios + subir;
      } catch (e) { /* sigue la celda de siempre */ }
    }
    return celdaOriginal2.apply(this, arguments);
  };
  const cargarOriginal2 = V.cargar;
  V.cargar = async function () {
    const r = await cargarOriginal2.apply(this, arguments);
    try {
      const habia = adjPorCelda.size > 0;
      if (await cargarAdjuntosCeldas() && (habia || adjPorCelda.size > 0) && V.visible) V.dibujar();
    } catch (e) { /* sin archivos esta vez */ }
    return r;
  };
  document.addEventListener('change', e => {
    const i = e.target;
    if (!i || !i.matches || !i.matches('input[data-adjt-campo]')) return;
    const tr = i.closest('tr.pv-fila'), archivos = [...i.files], campo = i.dataset.adjtCampo;
    i.value = '';
    if (tr && archivos.length) subirA(tr.dataset.id, campo, archivos).catch(err => aviso(err.message || String(err), true));
  });
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[data-adjt]');
    if (!a) return;
    e.preventDefault();
    if (a.dataset.adjt) abrirAdjunto(a.dataset.adjt, (a.title || a.textContent || '').replace('📄', '').trim());
  });

  V.abrirFicha = abrir;
  V.refrescarFicha = () => { if (F) recargar().catch(() => {}); };     // lo usa el cajón de ajustes al cerrar
})();

// ── Menú de Drive en la barra de todas las bitácoras ────────────────────────
// El ícono abre un menú: "Google Drive" arriba y debajo los accesos propios de cada bitácora.
(function () {
  try {
    const URL_DRIVE = 'https://drive.google.com/drive/home';
    const URL_CORTES = 'https://docs.google.com/spreadsheets/d/1ydKeW42hPChBZM4iKB2rrll3W9B5ec8VXuSaAKMl1p8/edit';
    const URL_REPROCESOS = 'https://docs.google.com/forms/d/1OpUe0_PDWZS9CU2zfoy-TV4_4h_UsfCEnYBykO57SrI/viewform';
  // En Fábrica se consulta la hoja de respuestas, no se llena el formulario
  const URL_REPROCESOS_RESPUESTAS = 'https://docs.google.com/spreadsheets/d/1_HuLzxzEdlbs3rblSytvVFauIEgYV4bJN3C6xzXbDaA/edit';
    const URL_MANUAL = 'https://docs.google.com/document/d/1shz9oKgalyiJV7fH-8zULff2xn3YtySx4W1Sm3ghgkY/edit';
    const URL_LAMINAS = 'https://docs.google.com/spreadsheets/d/1PCfdPvA9k_qDJ0zinGEmsb07ZvhOb1l4LeuvNkoUS0A/edit';
    const URL_CHAPILLAS = 'https://docs.google.com/spreadsheets/d/1AdekaMlSwKWrKMwT5jpVhV2-Zqf1Ej0LvwW6JEZPQl4/edit';
    const MOVIL = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const ANDROID = /Android/i.test(navigator.userAgent);
    const INTENT_DRIVE = 'intent://drive.google.com/drive/home#Intent;scheme=https;package=com.google.android.apps.docs;S.browser_fallback_url='
      + encodeURIComponent(URL_DRIVE) + ';end';
    const SVG = (w, h) => '<svg viewBox="0 0 87.3 78" width="' + w + '" height="' + h + '" aria-hidden="true">'
      + '<path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/>'
      + '<path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z" fill="#00ac47"/>'
      + '<path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#ea4335"/>'
      + '<path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d"/>'
      + '<path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc"/>'
      + '<path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/>'
      + '</svg>';

    // Accesos propios de cada bitácora (se reconoce por el nombre que sale en la barra)
    function extras(nav) {
      const app = (((nav.querySelector('.brand-sub') || {}).textContent) || '').toLowerCase();
      if (app.indexOf('dise') >= 0) return [
        { ico: '📐', t: 'Despiece', u: URL_CORTES },
        { ico: '📘', t: 'Manual de detalles', u: URL_MANUAL },
        { ico: '📦', t: 'Inventario de chapillas', u: URL_CHAPILLAS }
      ];
      if (app.indexOf('planta') >= 0) return [
        { ico: '📊', t: 'Reprocesos', u: URL_REPROCESOS_RESPUESTAS },
        { ico: '🪵', t: 'Pedido de láminas MDF', u: URL_LAMINAS },
        { ico: '📦', t: 'Inventario de chapillas', u: URL_CHAPILLAS }
      ];
      if (app.indexOf('instal') >= 0) return [
        { ico: '📝', t: 'Reprocesos', u: URL_REPROCESOS }
      ];
      return [];
    }

    // Documentos, hojas y formularios de Google se ven en una ventana encima de la bitácora (en el celular se abren como siempre)
    function paraVentana(u) {
      if (/\/forms\//.test(u)) return u + (u.indexOf('?') < 0 ? '?embedded=true' : '&embedded=true');
      if (/\/(spreadsheets|document)\//.test(u)) return u.replace(/\/edit.*$/, '/edit?rm=minimal');
      return u;
    }
    function verEnVentana(u, titulo) {
      const previo = document.querySelector('.wcg'); if (previo) previo.remove();
      if (!document.getElementById('wcg-css')) {
        const st = document.createElement('style'); st.id = 'wcg-css';
        st.textContent = '.wcg{position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;padding:20px}'
          + '.wcg-caja{background:#fff;color:#111;border-radius:10px;width:min(1300px,100%);height:100%;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.4)}'
          + '.wcg-cab{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid #e5e7eb;background:#f8fafc}'
          + '.wcg-nom{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}'
          + '.wcg-ayuda{font-size:12px;color:#64748b}'
          + '.wcg-btn{border:1px solid #cbd5e1;background:#fff;color:#111;border-radius:6px;padding:6px 10px;font-size:13px;cursor:pointer;text-decoration:none;white-space:nowrap}'
          + '.wcg-btn:hover{background:#eef2f7}.wcg-cuerpo{flex:1;min-height:0;position:relative;background:#f1f5f9}'
          + '.wcg-cuerpo>*{position:absolute;inset:0;width:100%;height:100%;border:0}.wcg-cargando{display:flex;align-items:center;justify-content:center;color:#475569}'
          + '@media (max-width:900px){.wcg-ayuda{display:none}}@media (max-width:700px){.wcg{padding:0}.wcg-caja{border-radius:0}}';
        document.head.appendChild(st);
      }
      const esc2 = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const ov = document.createElement('div'); ov.className = 'wcg';
      ov.innerHTML = '<div class="wcg-caja" role="dialog" aria-label="' + esc2(titulo) + '"><div class="wcg-cab"><b class="wcg-nom">' + esc2(titulo) + '</b>'
        + '<span class="wcg-ayuda">Si no carga, usa “Abrir en otra pestaña”</span>'
        + '<a class="wcg-btn" href="' + esc2(u) + '" target="_blank" rel="noopener">↗ Abrir en otra pestaña</a>'
        + '<button type="button" class="wcg-btn wcg-x" aria-label="Cerrar">✕</button></div>'
        + '<div class="wcg-cuerpo"><div class="wcg-cargando">Abriendo…</div><iframe title="' + esc2(titulo) + '" allow="clipboard-write"></iframe></div></div>';
      document.body.appendChild(ov);
      const fr = ov.querySelector('iframe');
      fr.style.background = 'transparent';
      fr.src = paraVentana(u);
      const tecla = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); cierra(); } };
      function cierra() { document.removeEventListener('keydown', tecla, true); ov.remove(); }
      document.addEventListener('keydown', tecla, true);
      ov.addEventListener('click', ev => { if (ev.target === ov || (ev.target.closest && ev.target.closest('.wcg-x'))) cierra(); });
    }

    function abrirDrive(e) {
      if (ANDROID) { e.preventDefault(); location.href = INTENT_DRIVE; }   // abre la app de Drive si está instalada
    }

    function poner() {
      const nav = document.querySelector('.app-nav');
      if (!nav || nav.querySelector('.nav-drive')) return;
      const lista = extras(nav);

      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nav-drive';
      b.title = lista.length ? 'Drive y accesos rápidos' : 'Abrir Google Drive';
      b.setAttribute('aria-label', b.title);
      b.innerHTML = SVG(20, 18) + (lista.length ? '<span class="nav-drive-caret" aria-hidden="true">▾</span>' : '');

      let menu = null;
      if (lista.length) {
        menu = document.createElement('div');
        menu.className = 'nav-drive-menu';
        menu.setAttribute('role', 'menu');
        menu.innerHTML = '<a role="menuitem" href="' + URL_DRIVE + '" target="_blank" rel="noopener" data-drive="1">' + SVG(20, 18) + '<span>Google Drive</span></a>'
          + '<div class="nd-sep"></div>'
          + lista.map(x => '<a role="menuitem" href="' + x.u + '" target="_blank" rel="noopener" data-ver="1" data-tit="' + x.t + '"><span class="nd-ico">' + x.ico + '</span><span>' + x.t + '</span></a>').join('');
        document.body.appendChild(menu);
      }

      function cerrar() { if (menu) { menu.classList.remove('open'); b.setAttribute('aria-expanded', 'false'); } }
      function abrir() {
        const r = b.getBoundingClientRect();
        menu.classList.add('open');
        const w = menu.offsetWidth;
        menu.style.top = Math.round(r.bottom + 6) + 'px';
        menu.style.left = Math.max(8, Math.min(Math.round(r.left), window.innerWidth - w - 8)) + 'px';
        b.setAttribute('aria-expanded', 'true');
      }

      if (menu) {
        b.setAttribute('aria-haspopup', 'menu');
        b.setAttribute('aria-expanded', 'false');
        b.addEventListener('click', function (e) { e.stopPropagation(); menu.classList.contains('open') ? cerrar() : abrir(); });
        menu.addEventListener('click', function (e) {
          const a = e.target.closest && e.target.closest('a[data-drive]');
          if (a) abrirDrive(e);
          const v = e.target.closest && e.target.closest('a[data-ver]');
          if (v && !MOVIL && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); verEnVentana(v.getAttribute('href'), v.getAttribute('data-tit') || 'Archivo'); }
          cerrar();
        });
        document.addEventListener('click', function (e) { if (!menu.contains(e.target)) cerrar(); });
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrar(); });
        window.addEventListener('resize', cerrar);
        window.addEventListener('scroll', cerrar, true);
      } else {
        // Sin accesos propios (Ventas): el ícono abre Drive directo
        b.addEventListener('click', function (e) {
          if (ANDROID) { e.preventDefault(); location.href = INTENT_DRIVE; }
          else window.open(URL_DRIVE, '_blank', 'noopener');
        });
      }

      const der = nav.querySelector('.nav-right');
      if (der) {                       // Planta / Instalación: junto a los iconos de la derecha
        b.classList.add('btn-icon');
        der.insertBefore(b, der.querySelector('.btn-icon') || der.firstChild);
      } else {                         // Diseño / Ventas: al final de las pestañas
        (nav.querySelector('.nav-links') || nav).appendChild(b);
      }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', poner);
    else poner();
  } catch (e) { /* el menú es un extra: nunca debe romper la bitácora */ }
})();

// ── Gmail y modo oscuro / claro (botones de la barra, junto al de Drive) ──
(function () {
  try {
    const URL_GMAIL = 'https://mail.google.com/mail/';
    const ANDROID = /Android/i.test(navigator.userAgent);
    const INTENT_GMAIL = 'intent://mail.google.com/mail/#Intent;scheme=https;package=com.google.android.gm;S.browser_fallback_url='
      + encodeURIComponent(URL_GMAIL) + ';end';
    const LLAVE = 'wc_tema';
    const GMAIL_SVG = '<svg viewBox="0 0 49 37" width="21" height="16" aria-hidden="true">'
      + '<path fill="#4285f4" d="M3.5 37H12V17.6L0 9v24.5C0 35.4 1.6 37 3.5 37z"/>'
      + '<path fill="#34a853" d="M37 37h8.5c1.9 0 3.5-1.6 3.5-3.5V9L37 17.6z"/>'
      + '<path fill="#fbbc04" d="M37 3.5v14.1L49 9V5.3c0-3.3-3.8-5.2-6.5-3.2z"/>'
      + '<path fill="#ea4335" d="M12 17.6V3.5l12.5 9.7L37 3.5v14.1l-12.5 9.7z"/>'
      + '<path fill="#c5221f" d="M0 5.3V9l12 8.6V3.5L6.5 2.1C3.8.1 0 2 0 5.3z"/>'
      + '</svg>';

    function tema() { try { return localStorage.getItem(LLAVE) === 'oscuro' ? 'oscuro' : 'claro'; } catch (e) { return 'claro'; } }
    function aplicar(t) {
      if (t === 'oscuro') document.documentElement.setAttribute('data-tema', 'oscuro');
      else document.documentElement.removeAttribute('data-tema');
    }

    // Modo oscuro: se invierte la página (y se vuelven a invertir fotos e íconos de colores). Al imprimir no se aplica.
    if (!document.getElementById('wc-oscuro')) {
      const st = document.createElement('style');
      st.id = 'wc-oscuro';
      st.textContent = 'html[data-tema="oscuro"]{filter:invert(.91) hue-rotate(180deg);background:#fff}'
        + 'html[data-tema="oscuro"] :is(img,video,canvas,picture,.nav-drive svg,.nav-drive-menu svg,.nav-gmail svg){filter:invert(1) hue-rotate(180deg)}'
        + '@media print{html[data-tema="oscuro"]{filter:none;background:none}'
        + 'html[data-tema="oscuro"] :is(img,video,canvas,picture,.nav-drive svg,.nav-drive-menu svg,.nav-gmail svg){filter:none}}';
      (document.head || document.documentElement).appendChild(st);
    }
    aplicar(tema());   // lo antes posible, para que no parpadee

    function poner() {
      const nav = document.querySelector('.app-nav');
      if (!nav || nav.querySelector('.nav-gmail')) return;

      const g = document.createElement('button');
      g.type = 'button';
      g.className = 'nav-drive nav-extra nav-gmail';
      g.title = 'Abrir Gmail';
      g.setAttribute('aria-label', g.title);
      g.innerHTML = GMAIL_SVG;
      g.addEventListener('click', function (e) {
        e.preventDefault();
        if (ANDROID) location.href = INTENT_GMAIL;   // abre la app de Gmail si está instalada
        else window.open(URL_GMAIL, '_blank', 'noopener');
      });

      const m = document.createElement('button');
      m.type = 'button';
      m.className = 'nav-drive nav-extra nav-tema';
      function pintar() {
        const osc = tema() === 'oscuro';
        m.textContent = osc ? '☀️' : '🌙';
        m.title = osc ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
        m.setAttribute('aria-label', m.title);
      }
      pintar();
      m.addEventListener('click', function () {
        const nuevo = tema() === 'oscuro' ? 'claro' : 'oscuro';
        try { localStorage.setItem(LLAVE, nuevo); } catch (e) { /* sin almacenamiento */ }
        aplicar(nuevo);
        pintar();
      });
      window.addEventListener('storage', function (e) { if (e.key === LLAVE) { aplicar(tema()); pintar(); } });

      const drive = nav.querySelector('.nav-drive:not(.nav-extra)');
      const der = nav.querySelector('.nav-right');
      if (der) { g.classList.add('btn-icon'); m.classList.add('btn-icon'); }
      if (drive) { drive.after(g); g.after(m); }
      else if (der) { der.insertBefore(g, der.firstChild); g.after(m); }
      else { const ln = nav.querySelector('.nav-links') || nav; ln.appendChild(g); ln.appendChild(m); }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', poner);
    else poner();
  } catch (e) { /* son extras: nunca deben romper la bitácora */ }
})();

// ── Etiquetas de columna en las tablas del cronograma (en celular cada fila se vuelve tarjeta y necesita el nombre de cada dato) ──
(function () {
  try {
    function etiquetar() {
      document.querySelectorAll('table.cron-tbl:not([data-etq])').forEach(function (t) {
        const ths = Array.prototype.map.call(t.querySelectorAll('thead th'), function (h) { return h.textContent.trim(); });
        if (!ths.length) return;
        t.setAttribute('data-etq', '1');
        t.querySelectorAll('tbody tr').forEach(function (tr) {
          Array.prototype.forEach.call(tr.children, function (td, i) { if (ths[i] && !td.hasAttribute('data-label')) td.setAttribute('data-label', ths[i]); });
        });
      });
    }
    let esperando = false;
    function pedir() {
      if (esperando) return;
      esperando = true;
      requestAnimationFrame(function () { esperando = false; etiquetar(); });
    }
    function arrancar() {
      etiquetar();
      new MutationObserver(function () { if (document.querySelector('table.cron-tbl:not([data-etq])')) pedir(); })
        .observe(document.body, { childList: true, subtree: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar);
    else arrancar();
  } catch (e) { /* es un extra: nunca debe romper la bitácora */ }
})();


// ── Asistente de datos: chat con Claude que contesta preguntas sobre los datos del portal ──
// Solo lo ven los administradores (por ahora). Habla con /api/agente del portal con tu sesión.
(function () {
  try {
    if (window.__wcAgente) return;
    window.__wcAgente = true;
    const LLAVE = 'wc_agente_chat';
    const API = (location.hostname === 'wood-concept-bitacoras.vercel.app' ? '' : 'https://wood-concept-bitacoras.vercel.app') + '/api/agente';
    const SUGERENCIAS = [
      '¿Cuántas OPs se enviaron a fábrica en los últimos 35 días?',
      '¿Cuántas OPs se aprobaron en las últimas 2 semanas?',
      '¿Qué OPs están hoy en empaque?',
      '¿Cuántas OPs hay en cada estado?', '¿Cómo agrego a una persona?'
    ];
    const ICONO = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="#e0559a" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/><path d="M17.599 6.5a3 3 0 0 0 .399-1.375"/><path d="M6.003 5.125A3 3 0 0 0 6.401 6.5"/><path d="M3.477 10.896a4 4 0 0 1 .585-.396"/><path d="M19.938 10.5a4 4 0 0 1 .585.396"/><path d="M6 18a4 4 0 0 1-1.967-.516"/><path d="M19.967 17.484A4 4 0 0 1 18 18"/></svg>';

    let panel = null, ocupado = false, msgs = [];
    try { msgs = JSON.parse(sessionStorage.getItem(LLAVE) || '[]'); if (!Array.isArray(msgs)) msgs = []; } catch (e) { msgs = []; }
    msgs.forEach(function (x) { if (x.estado === 'aplicando') x.estado = 'pendiente'; });   // se recargó a mitad: se puede volver a aplicar
    function guardar() { try { sessionStorage.setItem(LLAVE, JSON.stringify(msgs.slice(-24))); } catch (e) { /* sin almacenamiento */ } }

    function getSb() {
      try { return (typeof VistaProyectos !== 'undefined' && VistaProyectos && VistaProyectos.sb) || null; } catch (e) { return null; }
    }
    function esc(s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function neg(s) { return s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>'); }
    function md(t) {
      const lineas = esc(t).split('\n');
      let h = '', lista = false;
      lineas.forEach(function (l) {
        const m = /^\s*[-•]\s+(.*)$/.exec(l);
        if (m) { if (!lista) { h += '<ul>'; lista = true; } h += '<li>' + neg(m[1]) + '</li>'; }
        else { if (lista) { h += '</ul>'; lista = false; } if (l.trim()) h += '<p>' + neg(l) + '</p>'; }
      });
      if (lista) h += '</ul>';
      return h;
    }
    // ── Cambios propuestos por el agente: se aplican aquí, con tu sesión, solo al pulsar "Aplicar" ──
    let copiaTodo = false;   // ¿la copia bitácora → ClickUp está encendida para todo?
    const COLUMNAS_ITEM = ['estado', 'prioridad', 'fecha_limite', 'fecha_inicio', 'nombre', 'descripcion'];
    const ESTADO_PROP = { cancelada: 'Cancelado: no se cambió nada.', aplicada: 'Aplicado.', deshecha: 'Deshecho.' };

    function tarjeta(m, i) {
      const p = m.propuesta, e = m.estado || 'pendiente', n = p.cambios.length;
      let h = '<div class="wc-ag-p">' + (p.resumen ? '<p><b>' + esc(p.resumen) + '</b></p>' : '') + '<div class="wc-ag-lista">';
      p.cambios.forEach(function (c) {
        h += '<div class="wc-ag-c"><small>' + esc(c.item) + '</small><span>' + esc(c.etiqueta) + ': '
          + (c.campo === 'comentario' ? esc(c.despuesTxt) : '<s>' + esc(c.antesTxt) + '</s> → <b>' + esc(c.despuesTxt) + '</b>') + '</span></div>';
      });
      h += '</div>';
      if (m.resultado) h += '<p class="wc-ag-res">' + esc(m.resultado) + '</p>';
      if (m.fallos && m.fallos.length) h += '<ul>' + m.fallos.slice(0, 12).map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + (m.fallos.length > 12 ? '<li>… y ' + (m.fallos.length - 12) + ' más</li>' : '') + '</ul>';
      if (e === 'pendiente') h += '<p class="wc-ag-nota">' + (copiaTodo ? 'Al aplicar se guarda a tu nombre y también se copia a ClickUp.' : 'Al aplicar se guarda a tu nombre solo en la bitácora (no se copia a ClickUp).') + '</p>'
        + '<div class="wc-ag-acc"><button type="button" class="wc-ag-send" data-p="aplicar" data-i="' + i + '">Aplicar ' + n + (n === 1 ? ' cambio' : ' cambios') + '</button>'
        + '<button type="button" data-p="cancelar" data-i="' + i + '">Cancelar</button></div>';
      else if (e === 'aplicada') h += '<div class="wc-ag-acc"><button type="button" data-p="deshacer" data-i="' + i + '">Deshacer</button></div>';
      else if (!m.resultado && ESTADO_PROP[e]) h += '<p class="wc-ag-res">' + ESTADO_PROP[e] + '</p>';
      return h + '</div>';
    }

    function canon(campo, v) {
      if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return 'null';
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Panama' }).format(new Date(v));
      return JSON.stringify(v);
    }
    function ok(r, filas) {
      if (r.error) throw new Error(r.error.message || String(r.error));
      if (filas && !(r.data && r.data.length)) throw new Error('no tienes permiso para cambiarlo');
      return r.data;
    }

    // Aplica (o deshace) los cambios de UN ítem. Si algo cambió desde que se propuso, no se pisa.
    async function aplicarItem(V, id, cambios, deshacer, fallos) {
      const sb = V.sb;
      let hechos = 0;
      const falla = function (c, txt) { fallos.push(c.item + ' · ' + c.etiqueta + ': ' + txt); };
      const r = await sb.from('items').select('estado,prioridad,fecha_limite,fecha_inicio,nombre,descripcion,valores').eq('id', id).maybeSingle();
      if (r.error || !r.data) { cambios.forEach(function (c) { falla(c, 'no encontré el ítem'); }); return 0; }
      const actual = r.data;
      const parche = {}, valores = Object.assign({}, actual.valores || {});
      const enParche = [];
      let hayValores = false;
      for (const c of cambios) {
        const meta = deshacer ? c.antes : c.despues, espera = deshacer ? c.despues : c.antes;
        try {
          if (c.campo === 'comentario') {
            if (deshacer) ok(await sb.from('comentarios').delete().eq('id', c.comentarioId).select('id'), true);
            else c.comentarioId = ok(await sb.from('comentarios').insert({ item_id: id, autor_id: V.yo.id, origen: 'persona', texto: c.despues, menciones: [] }).select('id'), true)[0].id;
          } else if (c.campo === 'asignados') {
            const a = ok(await sb.from('item_asignados').select('usuario_id').eq('item_id', id).order('orden')).map(function (x) { return x.usuario_id; });
            const orden = function (l) { return JSON.stringify((l || []).slice().sort()); };
            if (orden(a) !== orden(meta)) {
              if (orden(a) !== orden(espera)) { falla(c, 'cambió mientras tanto, no lo toqué'); continue; }
              // si cambia el principal, se quitan todos y se ponen en el orden pedido
              const rehacer = a[0] !== (meta || [])[0];
              for (const u of a) if (rehacer || (meta || []).indexOf(u) < 0) ok(await V.ed.quitar(id, u));
              for (const u of meta || []) if (rehacer || a.indexOf(u) < 0) ok(await V.ed.asignar(id, u));
            }
          } else {
            const fijo = COLUMNAS_ITEM.indexOf(c.campo) >= 0;
            const hay = fijo ? actual[c.campo] : (actual.valores || {})[c.campo];
            if (canon(c.campo, hay) !== canon(c.campo, meta)) {
              if (canon(c.campo, hay) !== canon(c.campo, espera)) { falla(c, 'cambió mientras tanto, no lo toqué'); continue; }
              if (fijo) parche[c.campo] = meta;
              else { hayValores = true; if (meta === null || meta === undefined || meta === '') delete valores[c.campo]; else valores[c.campo] = meta; }
              enParche.push(c);
              continue;
            }
          }
          c.hecho = !deshacer; hechos++;
        } catch (e) { falla(c, e.message || String(e)); }
      }
      if (enParche.length) {
        if (hayValores) parche.valores = valores;
        try {
          ok(await sb.from('items').update(parche).eq('id', id).select('id'), true);
          enParche.forEach(function (c) { c.hecho = !deshacer; hechos++; });
        } catch (e) { enParche.forEach(function (c) { falla(c, e.message || String(e)); }); }
      }
      return hechos;
    }

    async function aplicar(m, deshacer) {
      const V = (typeof VistaProyectos !== 'undefined' && VistaProyectos) || null;
      if (!V || !V.sb || !V.yo || !V.ed) { m.resultado = 'No puedo aplicar aquí: abre la pestaña Proyectos y vuelve a intentar.'; guardar(); pintar(); return; }
      const lista = m.propuesta.cambios.filter(function (c) { return !deshacer || c.hecho; });
      const porItem = new Map();
      lista.forEach(function (c) { if (!porItem.has(c.item_id)) porItem.set(c.item_id, []); porItem.get(c.item_id).push(c); });
      const fallos = [];
      let hechos = 0, k = 0;
      ocupado = true; m.estado = 'aplicando'; m.fallos = [];
      for (const par of porItem) {
        m.resultado = (deshacer ? 'Deshaciendo ' : 'Aplicando ') + (++k) + ' de ' + porItem.size + '…';
        pintar();
        try { hechos += await aplicarItem(V, par[0], par[1], deshacer, fallos); }
        catch (e) { fallos.push(par[1][0].item + ': ' + (e.message || String(e))); }
      }
      ocupado = false;
      m.fallos = fallos;
      m.estado = deshacer ? 'deshecha' : (hechos ? 'aplicada' : 'pendiente');
      m.resultado = (deshacer ? 'Deshechos ' : 'Aplicados ') + hechos + ' de ' + lista.length + ' cambios.' + (fallos.length ? ' Sin hacer:' : '');
      guardar(); pintar();
      try { await V.cargar(); } catch (e) { /* la tabla se refresca sola luego */ }
    }

    // Lo que el agente necesita recordar de una propuesta en los mensajes siguientes
    function recuerdo(m) {
      if (!m.propuesta) return m.content;
      return m.content + '\n[Propuesta de ' + m.propuesta.cambios.length + ' cambios, ' + (m.estado || 'pendiente') + ': '
        + m.propuesta.cambios.slice(0, 25).map(function (c) { return c.item_id + ' ' + c.campo + ' ' + c.antesTxt + ' > ' + c.despuesTxt; }).join('; ') + ']';
    }

    function burbuja(m, i) {
      if (m.role === 'user') return '<div class="wc-ag-b wc-ag-u">' + esc(m.content).replace(/\n/g, '<br>') + '</div>';
      let h = '<div class="wc-ag-b wc-ag-a' + (m.err ? ' wc-ag-e' : '') + '">' + md(m.content);
      if (m.consultas && m.consultas.length) {
        h += '<details><summary>Cómo lo calculé (' + m.consultas.length + (m.consultas.length === 1 ? ' consulta' : ' consultas') + ')</summary>';
        m.consultas.forEach(function (c) {
          h += '<div class="wc-ag-q">' + (c.motivo ? '<i>' + esc(c.motivo) + '</i>' : '') + '<pre>' + esc(c.sql) + '</pre><small>' + (c.error ? 'Error: ' + esc(c.error) : (c.filas + ' fila(s)')) + '</small></div>';
        });
        h += '</details>';
      }
      if (m.propuesta) h += tarjeta(m, i);
      return h + '</div>';
    }
    function pintar() {
      if (!panel) return;
      const cont = panel.querySelector('.wc-ag-m');
      let h = '';
      if (!msgs.length) {
        h = '<div class="wc-ag-vacio"><p>Pregúntame por los datos, cómo se usa la bitácora, o pídeme cambios. Antes de guardar te muestro qué voy a cambiar.</p>'
          + SUGERENCIAS.map(function (q) { return '<button type="button" class="wc-ag-sug" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div>';
      } else h = msgs.map(burbuja).join('');
      if (ocupado && !msgs.some(function (x) { return x.estado === 'aplicando'; })) h += '<div class="wc-ag-b wc-ag-a wc-ag-pensando">Consultando los datos<span>.</span><span>.</span><span>.</span></div>';
      cont.innerHTML = h;
      cont.scrollTop = cont.scrollHeight;
      const bt = panel.querySelector('.wc-ag-send');
      if (bt) bt.disabled = ocupado;
    }
    function historia() {
      return msgs.filter(function (m) { return !m.err; }).slice(-12).map(function (m) { return { role: m.role, content: recuerdo(m) }; });
    }
    async function enviar(texto) {
      texto = String(texto || '').trim();
      if (!texto || ocupado) return;
      msgs.push({ role: 'user', content: texto });
      ocupado = true; guardar(); pintar();
      try {
        const sb = getSb();
        if (!sb) throw new Error('sin_sb');
        const s = await sb.auth.getSession();
        const tk = s && s.data && s.data.session && s.data.session.access_token;
        if (!tk) throw new Error('sin_sesion');
        const ctl = new AbortController();
        const t = setTimeout(function () { ctl.abort(); }, 65000);
        let r;
        try {
          r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk }, body: JSON.stringify({ mensajes: historia() }), signal: ctl.signal });
        } finally { clearTimeout(t); }
        let j = null;
        try { j = await r.json(); } catch (e) { j = null; }
        if (r.ok && j && j.respuesta) msgs.push({ role: 'assistant', content: j.respuesta, consultas: j.consultas || [], propuesta: j.propuesta || null });
        else msgs.push({ role: 'assistant', content: (j && j.mensaje) || ('No pude contestar (error ' + r.status + ').'), err: true });
      } catch (e) {
        msgs.push({ role: 'assistant', err: true, content: e && e.name === 'AbortError'
          ? 'La consulta tardó demasiado. Prueba con algo más concreto.'
          : 'No pude conectar con el agente. Revisa tu conexión y que tu sesión siga abierta.' });
      }
      ocupado = false; guardar(); pintar();
    }

    function estilos() {
      if (document.getElementById('wc-agente-css')) return;
      const st = document.createElement('style');
      st.id = 'wc-agente-css';
      st.textContent = [
        '#wc-ag{position:fixed;right:16px;bottom:16px;width:420px;max-width:calc(100vw - 32px);height:min(640px,calc(100vh - 32px));display:none;flex-direction:column;background:var(--card,#fff);color:var(--text,#1a1a1a);border:1px solid var(--divider,#e5e0d8);border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.22);z-index:10000;font-family:inherit;font-size:14px;line-height:1.45}',
        '#wc-ag .wc-ag-h{display:flex;align-items:center;gap:4px;padding:10px 12px;border-bottom:1px solid var(--divider,#e5e0d8);font-weight:700}',
        '#wc-ag .wc-ag-h span{flex:1}',
        '#wc-ag .wc-ag-h button{background:none;border:0;cursor:pointer;font-size:16px;color:inherit;padding:4px 8px;border-radius:8px}',
        '#wc-ag .wc-ag-m{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px}',
        '#wc-ag .wc-ag-b{max-width:90%;padding:9px 12px;border-radius:12px;overflow-wrap:anywhere}',
        '#wc-ag .wc-ag-u{align-self:flex-end;background:#1a1a1a;color:#fff}',
        '#wc-ag .wc-ag-a{align-self:flex-start;background:var(--bg,#f5f3ef);border:1px solid var(--divider,#e5e0d8)}',
        '#wc-ag .wc-ag-e{border-color:#d9a3a3}',
        '#wc-ag .wc-ag-a p{margin:0 0 6px}#wc-ag .wc-ag-a p:last-child{margin:0}',
        '#wc-ag .wc-ag-a ul{margin:4px 0 6px;padding-left:18px}',
        '#wc-ag details{margin-top:8px;font-size:12px;color:var(--faint,#777)}',
        '#wc-ag summary{cursor:pointer}',
        '#wc-ag pre{white-space:pre-wrap;word-break:break-word;background:rgba(0,0,0,.05);padding:6px 8px;border-radius:6px;font-size:11px;margin:4px 0}',
        '#wc-ag .wc-ag-vacio p{margin:0 0 10px;color:var(--faint,#777)}',
        '#wc-ag .wc-ag-sug{display:block;width:100%;text-align:left;margin:0 0 6px;padding:8px 10px;border:1px solid var(--divider,#e5e0d8);border-radius:10px;background:var(--card,#fff);color:inherit;cursor:pointer;font-family:inherit;font-size:13px}',
        '#wc-ag .wc-ag-pensando span{animation:wcag 1.2s infinite}#wc-ag .wc-ag-pensando span:nth-child(2){animation-delay:.2s}#wc-ag .wc-ag-pensando span:nth-child(3){animation-delay:.4s}',
        '@keyframes wcag{0%,80%,100%{opacity:.2}40%{opacity:1}}',
        '#wc-ag .wc-ag-f{display:flex;gap:8px;align-items:flex-end;padding:10px;border-top:1px solid var(--divider,#e5e0d8)}',
        '#wc-ag textarea{flex:1;resize:none;max-height:120px;padding:8px 10px;border:1px solid var(--divider,#d8d3ca);border-radius:10px;background:var(--card,#fff);color:inherit;font-family:inherit;font-size:14px}',
        '#wc-ag .wc-ag-send{border:0;border-radius:10px;background:#1a1a1a;color:#fff;padding:9px 14px;cursor:pointer;font-family:inherit;font-weight:600}',
        '#wc-ag .wc-ag-send:disabled{opacity:.45;cursor:default}',
        '#wc-ag .wc-ag-a:has(.wc-ag-p){max-width:100%;width:100%;box-sizing:border-box}',
        '#wc-ag .wc-ag-p{margin-top:8px}#wc-ag .wc-ag-lista{max-height:240px;overflow-y:auto;border:1px solid var(--divider,#e5e0d8);border-radius:8px;background:var(--card,#fff)}',
        '#wc-ag .wc-ag-c{padding:6px 8px;border-bottom:1px solid var(--divider,#e5e0d8);font-size:13px}#wc-ag .wc-ag-c:last-child{border-bottom:0}',
        '#wc-ag .wc-ag-c small{display:block;color:var(--faint,#777);font-size:11px}#wc-ag .wc-ag-c s{color:var(--faint,#777)}',
        '#wc-ag .wc-ag-nota{font-size:12px;color:var(--faint,#777);margin:8px 0 0}#wc-ag .wc-ag-res{margin:8px 0 0;font-weight:600}',
        '#wc-ag .wc-ag-acc{display:flex;gap:8px;margin-top:8px}#wc-ag .wc-ag-acc button:not(.wc-ag-send){border:1px solid var(--divider,#d8d3ca);background:var(--card,#fff);color:inherit;border-radius:10px;padding:8px 14px;cursor:pointer;font-family:inherit}',
        '@media (max-width:760px){#wc-ag{inset:0;width:auto;max-width:none;height:auto;border-radius:0;border:0;padding-bottom:env(safe-area-inset-bottom)}#wc-ag textarea{font-size:16px}}'
      ].join('\n');
      (document.head || document.documentElement).appendChild(st);
    }
    function crear() {
      estilos();
      panel = document.createElement('div');
      panel.id = 'wc-ag';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'Asistente de datos');
      panel.innerHTML = '<div class="wc-ag-h"><span>Asistente de datos</span>'
        + '<button type="button" data-a="nuevo" title="Nueva conversación" aria-label="Nueva conversación">↺</button>'
        + '<button type="button" data-a="cerrar" title="Cerrar" aria-label="Cerrar">✕</button></div>'
        + '<div class="wc-ag-m"></div>'
        + '<form class="wc-ag-f"><textarea rows="1" placeholder="Pregunta o pide un cambio…"></textarea><button type="submit" class="wc-ag-send">Enviar</button></form>';
      document.body.appendChild(panel);
      const ta = panel.querySelector('textarea');
      panel.addEventListener('click', function (e) {
        const q = e.target.closest && e.target.closest('[data-q]');
        if (q) { enviar(q.getAttribute('data-q')); return; }
        const p = e.target.closest && e.target.closest('[data-p]');
        if (p) {
          const m = msgs[Number(p.getAttribute('data-i'))], que = p.getAttribute('data-p');
          if (!m || !m.propuesta || ocupado) return;
          if (que === 'cancelar') { m.estado = 'cancelada'; guardar(); pintar(); }
          else aplicar(m, que === 'deshacer');
          return;
        }
        const a = e.target.closest && e.target.closest('[data-a]');
        if (!a) return;
        if (a.getAttribute('data-a') === 'cerrar') cerrar();
        else if (!ocupado) { msgs = []; guardar(); pintar(); }
      });
      panel.querySelector('form').addEventListener('submit', function (e) {
        e.preventDefault();
        const v = ta.value;
        ta.value = ''; ta.style.height = 'auto';
        enviar(v);
      });
      ta.addEventListener('input', function () { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; });
      ta.addEventListener('keydown', function (e) {
        const tactil = window.matchMedia && window.matchMedia('(pointer:coarse)').matches;
        if (e.key === 'Enter' && !e.shiftKey && !tactil) { e.preventDefault(); panel.querySelector('form').requestSubmit(); }
      });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && panel && panel.style.display === 'flex') cerrar(); });
    }
    function abrir() {
      if (!panel) crear();
      panel.style.display = 'flex';
      pintar();
      setTimeout(function () { const t = panel.querySelector('textarea'); if (t) t.focus(); }, 60);
    }
    function cerrar() { if (panel) panel.style.display = 'none'; }

    function poner() {
      const nav = document.querySelector('.app-nav');
      if (!nav || nav.querySelector('.nav-agente')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nav-drive nav-extra nav-agente';
      b.title = 'Asistente de datos';
      b.setAttribute('aria-label', b.title);
      b.innerHTML = ICONO;
      b.addEventListener('click', function () { if (panel && panel.style.display === 'flex') cerrar(); else abrir(); });
      const der = nav.querySelector('.nav-right');
      if (der) b.classList.add('btn-icon');
      const ref = nav.querySelector('.nav-gmail') || nav.querySelector('.nav-drive:not(.nav-extra)');
      if (ref) ref.after(b);
      else if (der) der.insertBefore(b, der.firstChild);
      else (nav.querySelector('.nav-links') || nav).appendChild(b);
    }

    // El botón solo aparece si quien tiene la sesión es administrador
    let intentos = 0;
    async function revisar() {
      intentos++;
      try {
        const sb = getSb();
        if (sb) {
          const s = await sb.auth.getSession();
          const uid = s && s.data && s.data.session && s.data.session.user && s.data.session.user.id;
          if (uid) {
            const r = await sb.from('usuarios').select('es_admin').eq('auth_id', uid).maybeSingle();
            if (r && r.data) {
              if (r.data.es_admin) {
                poner();
                const e = await sb.from('config').select('valor').eq('clave', 'espejo').maybeSingle();
                const v = e && e.data && e.data.valor;
                copiaTodo = !!(v && v.activo && !Array.isArray(v.solo));
              }
              return;
            }
          }
        }
      } catch (e) { /* se reintenta */ }
      if (intentos < 25) setTimeout(revisar, 1200);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', revisar);
    else revisar();
  } catch (e) { /* es un extra: nunca debe romper la bitácora */ }
})();


// ── Después del cambio: fuera los avisos y botones de ClickUp ────────────────
// No hace nada mientras ClickUp siga siendo el oficial. Se activa solo cuando config.portal_oficial = true.
(function () {
  try {
    const LLAVES = ['wc_oficial', 'wp_oficial', 'wi_oficial'];
    let prendido = false;
    const FRASES = [
      [/,? que se mantiene al día con ClickUp/g, ''],
      [/Confirmar y sincronizar con ClickUp/g, 'Confirmar y guardar'],
      [/sincronizar con ClickUp/gi, 'guardar'],
      [/Al aplicar se guarda a tu nombre (y también se copia a ClickUp|solo en la bitácora \(no se copia a ClickUp\))\./g, 'Al aplicar se guarda a tu nombre.'],
      [/Si está en ClickUp,\s*/g, ''],
      [/también se borra allá/g, 'se borra para todos'],
      [/Lo que esté en ClickUp/g, 'Lo que borres aquí'],
      [/Fecha en ClickUp:/g, 'Fecha límite:'],
      [/Fecha ClickUp/g, 'Fecha límite'],
      [/Error al actualizar ClickUp/g, 'No se pudo guardar'],
      [/Campo ClickUp/g, 'Campo'],
      [/¿Quitar esta fecha también en ClickUp\?/g, '¿Quitar esta fecha?'],
      [/Sincroniza con ClickUp para ver/g, 'Actualiza para ver'],
      [/Carga datos de ClickUp/g, 'Carga los datos'],
      [/ también en ClickUp/g, ''],
      [/(en|de|según|con|a) ClickUp/g, (m, p) => p + ' la Bitácora'],
      [/ClickUp/g, 'la Bitácora'],
    ];
    const limpio = s => FRASES.reduce((t, f) => t.replace(f[0], f[1]), s);
    // lo que escribió la gente (nombres, comentarios, celdas) no se toca
    const AJENO = 'textarea, input, [contenteditable], .pv-nombre, .pv-texto, .fi-com, .fi-comentario, .fi-desc, .fi-hilo, .wc-ag-msgs .yo, script, style';
    function texto(n) {
      if (!n.nodeValue || n.nodeValue.indexOf('ClickUp') < 0 && n.nodeValue.indexOf('se borra allá') < 0) return;
      const p = n.parentElement;
      if (!p || p.closest(AJENO)) return;
      n.nodeValue = limpio(n.nodeValue);
    }
    function elemento(el) {
      if (el.matches('a[href*="app.clickup.com"]')) {
        if (el.classList.contains('pv-nombre')) { el.removeAttribute('href'); el.removeAttribute('target'); el.style.cursor = 'pointer'; el.title = 'Ver detalle e historial'; }
        else if (el.classList.contains('fi-enlace')) el.style.display = 'none';
      }
      if (el.classList.contains('settings-title') && /Conexión ClickUp/.test(el.textContent)) {
        const s = el.closest('.settings-section'); if (s) s.style.display = 'none';
      }
      const t = el.getAttribute('title');
      if (t && t.indexOf('ClickUp') >= 0 && !el.classList.contains('pv-nombre')) el.title = limpio(t);
    }
    function barrer(raiz) {
      if (raiz.nodeType === 3) { texto(raiz); return; }
      if (raiz.nodeType !== 1) return;
      elemento(raiz);
      raiz.querySelectorAll('a[href*="app.clickup.com"], .settings-title, [title*="ClickUp"]').forEach(elemento);
      const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
      let n; while ((n = w.nextNode())) texto(n);
    }
    function prender() {
      if (prendido) return;
      prendido = true;
      const st = document.createElement('style');
      st.textContent = '.pv-chip-lectura, .rp-cu { display: none !important; }';
      document.head.appendChild(st);
      ['alert', 'confirm'].forEach(k => {
        const o = window[k].bind(window);
        window[k] = m => o(typeof m === 'string' ? limpio(m) : m);
      });
      barrer(document.body);
      new MutationObserver(ms => ms.forEach(m => {
        if (m.type === 'characterData') texto(m.target);
        else if (m.type === 'attributes') elemento(m.target);
        else m.addedNodes.forEach(barrer);
      })).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['href', 'title'] });
    }
    const recordado = () => { try { return LLAVES.some(k => localStorage.getItem(k) === '1'); } catch (e) { return false; } };
    function arrancar() {
      if (recordado()) prender();
      let vueltas = 0;
      (function preguntar() {
        let sb = null;
        try { if (typeof VistaProyectos !== 'undefined') sb = VistaProyectos.sb; } catch (e) {}
        if (!sb) { if (!prendido && ++vueltas < 20) setTimeout(preguntar, 1500); return; }
        sb.from('config').select('valor').eq('clave', 'portal_oficial').maybeSingle().then(r => {
          if (r && r.data && r.data.valor === true) {
            try { localStorage.setItem('wc_oficial', '1'); } catch (e) {}
            prender();
          } else if (!prendido && ++vueltas < 20) setTimeout(preguntar, 15000);
        }, () => {});
      })();
    }
    if (document.body) arrancar(); else document.addEventListener('DOMContentLoaded', arrancar);
  } catch (e) { console.warn('sin ClickUp:', e); }
})();


// ── Campos privados: solo administradores (la base es la que manda: SQL 50) ──
(function () {
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
  if (!V) return;
  let claves = new Set(), hay = false, leidoEn = 0;
  const admin = () => !!(V.yo && V.yo.es_admin);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function marcas() {
    let st = document.getElementById('cp-marcas');
    if (!st) { st = document.createElement('style'); st.id = 'cp-marcas'; document.head.appendChild(st); }
    st.textContent = [...claves].map(k => {
      const q = CSS.escape(k);
      return '.pv-tabla th[data-col="' + q + '"] .pv-th::before { content: "🔒 "; } .fi-campo[data-k="' + q + '"] .fi-cn::after { content: " 🔒"; }';
    }).join('\n');
  }
  async function leerClaves(forzar) {
    if (!forzar && Date.now() - leidoEn < 15000) return;
    const r = await V.sb.from('campos').select('clave').eq('privado', true);
    if (r.error) { hay = false; return; }            // todavía no se corrió el SQL 50
    hay = true; leidoEn = Date.now();
    claves = new Set(r.data.map(x => x.clave));
    marcas();
  }

  const CP = window.CamposPrivados = {
    es: k => admin() && claves.has(k),
    async guardar(id, clave, valor) {
      const t = V.sb.from('valores_privados');
      if (valor === null || valor === '' || valor === undefined) return t.delete().eq('item_id', id).eq('clave', clave);
      return t.upsert({ item_id: id, clave: clave, valor: valor }, { onConflict: 'item_id,clave' });
    },
    async mezclar(it) {
      try {
        if (!admin() || !it) return;
        await leerClaves();
        if (!claves.size) return;
        const r = await V.sb.from('valores_privados').select('clave, valor').eq('item_id', it.id);
        if (r.error) return;
        it.valores = Object.assign({}, it.valores);
        r.data.forEach(x => { it.valores[x.clave] = x.valor; });
      } catch (e) { console.warn('campos privados:', e); }
    },
    async mezclarVista(datos) {
      try {
        if (!admin()) {
          const ks = PV_COLUMNAS.map(c => c.k);
          const r = await V.sb.rpc('columnas_privadas', { p_claves: ks });
          (r.error ? [] : r.data || []).forEach(k => {
            const i = PV_COLUMNAS.findIndex(c => c.k === k);
            if (i >= 0) PV_COLUMNAS.splice(i, 1);
            if (V.campos) V.campos.delete(k);
          });
          return;
        }
        await leerClaves();
        if (!claves.size) return;
        const por = new Map();
        for (let d = 0; ; d += 1000) {
          const r = await V.sb.from('valores_privados').select('item_id, clave, valor').order('item_id').order('clave').range(d, d + 999);
          if (r.error) return;
          r.data.forEach(x => { if (!por.has(x.item_id)) por.set(x.item_id, {}); por.get(x.item_id)[x.clave] = x.valor; });
          if (r.data.length < 1000) break;
        }
        ['proyectos', 'ops'].forEach(g => (datos[g] || []).forEach(it => {
          if (por.has(it.id)) it.valores = Object.assign({}, it.valores, por.get(it.id));
        }));
      } catch (e) { console.warn('campos privados:', e); }
    },
  };

  // ── La ventana del administrador ──
  let capa = null, campos = [], q = '';
  function css() {
    if (document.getElementById('cp-css')) return;
    const st = document.createElement('style');
    st.id = 'cp-css';
    st.textContent = '.cp-capa{position:fixed;inset:0;z-index:4000;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;padding:16px}'
      + '.cp-caja{background:#fff;color:#222;border-radius:16px;width:100%;max-width:520px;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 12px 40px rgba(0,0,0,.25);font:14px "DM Sans",system-ui,sans-serif}'
      + '.cp-cab{display:flex;align-items:flex-start;gap:10px;padding:16px 18px 8px}.cp-cab b{font-size:16px}.cp-cab p{margin:4px 0 0;font-size:12.5px;opacity:.65}'
      + '.cp-x{margin-left:auto;border:0;background:none;font-size:18px;cursor:pointer;color:inherit;padding:4px}'
      + '.cp-nuevo{display:flex;gap:6px;flex-wrap:wrap;padding:8px 18px 12px;border-bottom:1px solid #eee}'
      + '.cp-nuevo input,.cp-nuevo select,.cp-q{border:1px solid #ddd;border-radius:10px;padding:8px 10px;font:inherit;background:#fff;color:#222}'
      + '.cp-nuevo input{flex:1 1 180px;min-width:0}'
      + '.cp-b{border:1px solid #ddd;border-radius:10px;padding:8px 12px;background:#fff;color:#222;font:inherit;cursor:pointer;white-space:nowrap}'
      + '.cp-b.fuerte{background:#8a5a3b;border-color:#8a5a3b;color:#fff;font-weight:600}.cp-b:disabled{opacity:.5;cursor:default}'
      + '.cp-q{margin:12px 18px 4px}.cp-lista{overflow:auto;padding:4px 18px 16px}'
      + '.cp-fila{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #f1f1f1}.cp-fila span{flex:1;min-width:0}'
      + '.cp-msg{margin:8px 18px 0;font-size:12.5px;color:#b3261e}.cp-msg:empty{display:none}';
    document.head.appendChild(st);
  }
  function pintar() {
    const l = capa && capa.querySelector('.cp-lista');
    if (!l) return;
    const f = q.trim().toLowerCase();
    const lista = campos.filter(c => !f || c.nombre.toLowerCase().includes(f))
      .sort((a, b) => (b.privado - a.privado) || a.nombre.localeCompare(b.nombre, 'es'));
    l.innerHTML = lista.map(c => '<div class="cp-fila"><span>' + (c.privado ? '🔒 ' : '') + esc(c.nombre) + '</span>'
      + '<button type="button" class="cp-b" data-cp="' + esc(c.clave) + '">' + (c.privado ? 'Quitar privado' : 'Hacer privado') + '</button></div>').join('');
  }
  const decir = t => { if (capa) capa.querySelector('.cp-msg').textContent = t || ''; };
  async function cargarLista() {
    const r = await V.sb.from('campos').select('clave, nombre, privado').eq('activo', true);
    if (r.error) { decir('No se pudo cargar: ' + r.error.message); return; }
    campos = r.data; pintar();
  }
  async function refrescar() {
    await leerClaves(true);
    await cargarLista();
    if (V.campos) V.campos.clear();
    if (V.cargar) V.cargar();
  }
  function cerrar() { if (capa) { capa.remove(); capa = null; } }
  function abrir() {
    css(); cerrar(); q = '';
    capa = document.createElement('div');
    capa.className = 'cp-capa';
    capa.innerHTML = '<div class="cp-caja"><div class="cp-cab"><div><b>🔒 Campos privados</b><p>Solo los ven y los llenan los administradores. A los demás no les sale ni el campo ni lo que tenga escrito.</p></div><button type="button" class="cp-x" aria-label="Cerrar">✕</button></div>'
      + '<div class="cp-nuevo"><input type="text" class="cp-nombre" placeholder="Nombre del campo privado nuevo"><select class="cp-tipo"><option value="texto">Texto</option><option value="texto_largo">Texto largo</option><option value="numero">Número</option><option value="fecha">Fecha</option><option value="casilla">Casilla</option></select><button type="button" class="cp-b fuerte cp-crear">Crear</button></div>'
      + '<input type="search" class="cp-q" placeholder="Buscar un campo que ya existe…"><div class="cp-msg"></div><div class="cp-lista">Cargando…</div></div>';
    document.body.appendChild(capa);
    capa.addEventListener('mousedown', e => { if (e.target === capa) cerrar(); });
    capa.addEventListener('input', e => { if (e.target.classList.contains('cp-q')) { q = e.target.value; pintar(); } });
    capa.addEventListener('click', async e => {
      if (e.target.closest('.cp-x')) return cerrar();
      const b = e.target.closest('[data-cp]');
      if (b) {
        const c = campos.find(x => x.clave === b.dataset.cp);
        if (c.privado && !confirm('¿Quitarle lo privado a "' + c.nombre + '"? Todo el equipo va a poder ver lo que tiene escrito.')) return;
        decir(''); b.disabled = true;
        const r = await V.sb.rpc('campo_privado', { p_clave: c.clave, p_privado: !c.privado });
        if (r.error) { b.disabled = false; decir(r.error.message); return; }
        await refrescar();
        return;
      }
      const n = e.target.closest('.cp-crear');
      if (n) {
        const inp = capa.querySelector('.cp-nombre'), nombre = inp.value.trim();
        if (!nombre) { decir('Ponle un nombre al campo.'); return; }
        decir(''); n.disabled = true;
        let clave = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'campo';
        clave += '_' + Date.now().toString(36);
        const r = await V.sb.from('campos').insert({ clave: clave, nombre: nombre, tipo: capa.querySelector('.cp-tipo').value, area: 'todas', aplica: 'ambos', orden: 9000, privado: true });
        n.disabled = false;
        if (r.error) { decir(r.error.message); return; }
        try {
          const kv = 'pv-campos-vistos' + PV_CONFIG.sufijo, vistos = JSON.parse(localStorage.getItem(kv) || '[]');
          vistos.push(clave); localStorage.setItem(kv, JSON.stringify(vistos));     // que la columna salga prendida
        } catch (x) {}
        inp.value = '';
        await refrescar();
      }
    });
    cargarLista();
  }
  CP.abrir = abrir;

  let viendo = false;
  async function boton() {
    if (viendo || !admin() || !V.sb || document.getElementById('cp-boton')) return;
    const ref = document.getElementById('pv-recargar');
    if (!ref) return;
    viendo = true;
    try {
      if (!hay) await leerClaves(true);
      if (hay && !document.getElementById('cp-boton') && ref.isConnected) {
        const b = document.createElement('button');
        b.type = 'button'; b.id = 'cp-boton'; b.className = ref.className; b.textContent = '🔒 Campos privados';
        b.style.width = 'auto';
        b.addEventListener('click', abrir);
        ref.before(b);
      }
    } finally { setTimeout(() => { viendo = false; }, hay ? 300 : 20000); }
  }
  let t = null;
  const arrancar = () => new MutationObserver(() => { if (!t) t = setTimeout(() => { t = null; boton(); }, 250); }).observe(document.body, { childList: true, subtree: true });
  if (document.body) arrancar(); else document.addEventListener('DOMContentLoaded', arrancar);
})();
