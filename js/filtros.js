// ─────────────────────────────────────────────────────────────
// js/filtros.js — Filtros de la pestaña "Proyectos"
//
// Copia del panel de filtros de ClickUp:
//   - botón de filtro con la cuenta de filtros activos
//   - panel con filas  [campo] [operador] [valor]  unidas por Y / O
//   - "Selecciona un filtro" abre una lista con buscador
//   - filtros guardados con nombre (se guardan en este navegador)
//   - funciona con TODOS los campos: estado, prioridad, asignados, fechas,
//     tipo y todos los campos personalizados
//
// Se engancha a VistaProyectos (proyectos.js). Funciona también dentro del
// simulador, porque filtra los datos que la vista ya tiene.
// ─────────────────────────────────────────────────────────────
(function () {
  const V = VistaProyectos;
  if (!V) return;

  const esc = s => V._esc(s);

  // ── Iconos (los mismos tipos que usa ClickUp) ─────────────
  const SVG = p => `<svg class="pf-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const ICO = {
    lista:       SVG('<circle cx="8" cy="8" r="5.8"/><circle cx="8" cy="8" r="2" fill="currentColor" stroke="none"/>'),
    fecha:       SVG('<rect x="2.5" y="3.5" width="11" height="10" rx="1.6"/><path d="M2.5 6.8h11M5.5 2v3M10.5 2v3"/>'),
    prio:        SVG('<path d="M4 14V2.5M4 3h8l-1.8 3L12 9H4"/>'),
    persona:     SVG('<circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.5-3 2.5-4 5-4s4.5 1 5 4"/>'),
    texto:       SVG('<path d="M3 4h10M3 8h10M3 12h6"/>'),
    numero:      SVG('<path d="M6.2 2.5L5 13.5M11 2.5L9.8 13.5M2.5 6h11M2.5 10h11"/>'),
    desplegable: SVG('<circle cx="8" cy="8" r="5.8"/><path d="M5.6 7l2.4 2.4L10.4 7"/>'),
    casilla:     SVG('<rect x="3" y="3" width="10" height="10" rx="2"/><path d="M5.6 8.2l1.6 1.6 3.2-3.6"/>'),
    adjunto:     SVG('<path d="M11.5 7l-4.2 4.2a2 2 0 01-2.8-2.8l4.6-4.6a3.2 3.2 0 014.5 4.5l-4.8 4.8"/>'),
    embudo:      SVG('<path d="M2.5 3h11l-4.2 5v4.6L6.7 14V8z"/>'),
    papelera:    SVG('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M6.8 7v4M9.2 7v4"/>'),
  };

  // ── Operadores por tipo de campo ──────────────────────────
  const OP_T = {
    es: 'es', no_es: 'no es', lleno: 'está establecido', vacio: 'no está establecido',
    contiene: 'contiene', no_contiene: 'no contiene',
    eq: 'es igual a', ne: 'no es igual a', lt: 'es menor que', gt: 'es mayor que', le: 'es menor o igual que', ge: 'es mayor o igual que',
    antes: 'es antes de', despues: 'es después de', entre: 'está entre',
  };
  const OPS = {
    lista:    ['es', 'no_es', 'lleno', 'vacio'],
    personas: ['es', 'no_es', 'lleno', 'vacio'],
    texto:    ['contiene', 'no_contiene', 'es', 'no_es', 'lleno', 'vacio'],
    numero:   ['eq', 'ne', 'lt', 'gt', 'le', 'ge', 'lleno', 'vacio'],
    fecha:    ['es', 'antes', 'despues', 'entre', 'lleno', 'vacio'],
    casilla:  ['es'],
    adjunto:  ['lleno', 'vacio'],
  };
  const TIPO_CAMPO = { fecha: 'fecha', numero: 'numero', texto: 'texto', texto_largo: 'texto', desplegable: 'lista', casilla: 'casilla', adjunto: 'adjunto', emoji: 'numero' };

  // Valores de fecha: "Hoy", "Esta semana"…
  const PRESETS = [
    ['hoy', 'Hoy'], ['ayer', 'Ayer'], ['manana', 'Mañana'],
    ['semana', 'Esta semana'], ['semana_pasada', 'Semana pasada'], ['semana_prox', 'Próxima semana'],
    ['mes', 'Este mes'], ['mes_pasado', 'Mes pasado'], ['mes_prox', 'Próximo mes'],
    ['atrasadas', 'Atrasadas'], ['fecha', 'Fecha específica…'],
  ];
  const PRESETS_DIA = ['hoy', 'ayer', 'manana', 'fecha'];

  // ── Fechas (día = AAAA-MM-DD en hora de Panamá, la semana empieza el lunes) ──
  const sumaDias = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const lunes = s => sumaDias(s, -((new Date(s + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const mesIni = (s, n) => { const [y, m] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + (n || 0), 1, 12)).toISOString().slice(0, 10); };
  const mesFin = (s, n) => sumaDias(mesIni(s, (n || 0) + 1), -1);
  function rangoPreset(p, hoy) {
    const l = lunes(hoy);
    switch (p) {
      case 'hoy':           return [hoy, hoy];
      case 'ayer':          return [sumaDias(hoy, -1), sumaDias(hoy, -1)];
      case 'manana':        return [sumaDias(hoy, 1), sumaDias(hoy, 1)];
      case 'semana':        return [l, sumaDias(l, 6)];
      case 'semana_pasada': return [sumaDias(l, -7), sumaDias(l, -1)];
      case 'semana_prox':   return [sumaDias(l, 7), sumaDias(l, 13)];
      case 'mes':           return [mesIni(hoy), mesFin(hoy)];
      case 'mes_pasado':    return [mesIni(hoy, -1), mesFin(hoy, -1)];
      case 'mes_prox':      return [mesIni(hoy, 1), mesFin(hoy, 1)];
      default:              return null;
    }
  }

  V._fp = { abierto: false, guardando: false };
  V._fpCat = null;

  // ── Catálogo de campos por los que se puede filtrar ───────
  V._fpCatalogo = function () {
    if (this._fpCat) return this._fpCat;

    const estados = new Map();
    for (const m of [this.estados.op, this.estados.proyecto]) for (const [k, e] of m) if (!estados.has(k)) estados.set(k, e);
    const opcEstado = [...estados.entries()]
      .sort((a, b) => (a[1].orden ?? 999) - (b[1].orden ?? 999))
      .map(([k, e]) => ({ v: k, t: e.nombre, c: e.color }));
    const opcPrioridad = Object.entries(PV_PRIORIDAD).sort((a, b) => a[1].o - b[1].o).map(([k, p]) => ({ v: k, t: p.t, c: p.c }));

    // Los de ClickUp, en el mismo orden de su lista
    const nativos = [
      { k: 'estado',       t: 'Estado',            tipo: 'lista',    ico: 'lista',   opciones: opcEstado,    get: it => it.estado },
      { k: 'fecha_limite', t: 'Fecha límite',      tipo: 'fecha',    ico: 'fecha',   venc: true,             get: it => it.fecha_limite },
      { k: 'prioridad',    t: 'Prioridad',         tipo: 'lista',    ico: 'prio',    opciones: opcPrioridad, get: it => it.prioridad },
      { k: 'asignados',    t: 'Persona asignada',  tipo: 'personas', ico: 'persona',                         get: it => it.asignados || [] },
      { k: 'cerrado_en',   t: 'Fecha de cierre',   tipo: 'fecha',    ico: 'fecha',                           get: it => it.cerrado_en },
      { k: 'creado_en',    t: 'Fecha de creación', tipo: 'fecha',    ico: 'fecha',                           get: it => it.creado_en },
      { k: 'fecha_inicio', t: 'Fecha de inicio',   tipo: 'fecha',    ico: 'fecha',                           get: it => it.fecha_inicio },
      { k: 'tipo',         t: 'Tipo',              tipo: 'lista',    ico: 'lista',   opciones: [{ v: 'proyecto', t: 'Proyecto' }, { v: 'op', t: 'OP' }], get: it => it.tipo },
      { k: 'nombre',       t: 'Nombre',            tipo: 'texto',    ico: 'texto',                           get: it => it.nombre },
      { k: 'comentarios',  t: 'Comentarios',       tipo: 'numero',   ico: 'numero',                          get: it => it.n_comentarios || 0 },
    ];

    // Campos personalizados: primero los de las columnas de la vista, después el resto en orden alfabético
    const posCol = new Map(PV_COLUMNAS.map((c, i) => [c.k, i]));
    const usados = new Set(nativos.map(n => n.k));
    const custom = [];
    for (const [k, c] of this.campos) {
      if (usados.has(k)) continue;
      const tipo = TIPO_CAMPO[c.tipo];
      if (!tipo) continue;
      const ico = c.tipo === 'desplegable' ? 'desplegable' : tipo === 'lista' ? 'lista' : tipo;
      const campo = { k, t: c.nombre || k, tipo, ico, custom: true, get: it => (it.valores || {})[k] };
      if (tipo === 'lista') campo.opciones = (c.opciones || []).slice().sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)).map(o => ({ v: o.id, t: o.nombre, c: o.color }));
      if (tipo === 'casilla') campo.get = it => (it.valores || {})[k] === true;
      custom.push(campo);
    }
    custom.sort((a, b) => {
      const pa = posCol.has(a.k) ? posCol.get(a.k) : 1000, pb = posCol.has(b.k) ? posCol.get(b.k) : 1000;
      return pa - pb || V._norm(a.t).localeCompare(V._norm(b.t), 'es');
    });

    const lista = [...nativos, ...custom];
    return (this._fpCat = { lista, nativos: nativos.length, mapa: new Map(lista.map(c => [c.k, c])) });
  };

  V._fpOpciones = function (c) {
    if (c.tipo === 'personas') {
      const yo = this.yo;
      const us = [...this.usuarios.values()].filter(u => u.id !== yo.id && u.activo !== false)
        .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'));
      return [{ v: '__yo', t: 'Yo', av: { c: yo.color, i: yo.iniciales } },
              ...us.map(u => ({ v: u.id, t: u.nombre, av: { c: u.color, i: u.iniciales } }))];
    }
    if (c.tipo === 'casilla') return [{ v: true, t: 'Sí' }, { v: false, t: 'No' }];
    return c.opciones || [];
  };

  const pre = o => o.av
    ? `<span class="pv-avatar pf-av" style="background:${esc(o.av.c || '#8a5a3b')}">${esc(o.av.i || '?')}</span>`
    : o.c ? `<i class="pf-dot" style="background:${esc(o.c)}"></i>` : '';

  // ── Evaluar filtros ───────────────────────────────────────
  V._fpValorInicial = function (c, op) {
    if (op === 'lleno' || op === 'vacio') return null;
    switch (c.tipo) {
      case 'lista': case 'personas': return [];
      case 'fecha':   return op === 'entre' ? { d: '', h: '' } : { p: 'hoy' };
      case 'casilla': return true;
      default:        return '';
    }
  };

  V._fpCambiarOp = function (f, c, op) {
    f.op = op;
    if (op === 'lleno' || op === 'vacio') { f.valor = null; return; }
    if (c.tipo === 'fecha') {
      if (op === 'entre') f.valor = { d: '', h: '' };
      else if (!f.valor || f.valor.h !== undefined || (op !== 'es' && !PRESETS_DIA.includes(f.valor.p))) f.valor = { p: 'hoy' };
    } else if (f.valor == null) {
      f.valor = this._fpValorInicial(c, op);
    }
  };

  // Una fila a medio llenar (sin valor) no filtra nada
  V._fpCompleto = function (f) {
    const c = f && f.campo && this._fpCatalogo().mapa.get(f.campo);
    if (!c || !f.op) return false;
    if (f.op === 'lleno' || f.op === 'vacio') return true;
    const v = f.valor;
    switch (c.tipo) {
      case 'lista': case 'personas': return Array.isArray(v) && v.length > 0;
      case 'texto':   return typeof v === 'string' && v.trim() !== '';
      case 'numero':  return v !== '' && v != null && isFinite(Number(v));
      case 'fecha':   return !!v && (f.op === 'entre' ? !!(v.d && v.h) : (v.p !== 'fecha' || !!v.d));
      case 'casilla': return typeof v === 'boolean';
      default:        return false;
    }
  };

  V._hayFiltros = function () {
    return this.ui.filtros.some(f => this._fpCompleto(f));
  };

  V._fpEval = function (f, it) {
    const c = this._fpCatalogo().mapa.get(f.campo);
    const v = c.get(it), op = f.op, val = f.valor;
    const hay = v != null && v !== '' && !(Array.isArray(v) && !v.length);
    if (op === 'lleno') return hay;
    if (op === 'vacio') return !hay;

    switch (c.tipo) {
      case 'lista': {
        const dentro = val.includes(v);
        return op === 'es' ? dentro : !dentro;
      }
      case 'personas': {
        const ids = val.map(x => x === '__yo' ? this.yo.id : x);
        const dentro = (v || []).some(id => ids.includes(id));
        return op === 'es' ? dentro : !dentro;
      }
      case 'texto': {
        const a = this._norm(v), b = this._norm(String(val).trim());
        switch (op) {
          case 'contiene':    return a.includes(b);
          case 'no_contiene': return !a.includes(b);
          case 'es':          return a === b;
          default:            return a !== b;
        }
      }
      case 'numero': {
        if (!hay) return op === 'ne';
        const n = Number(v), m = Number(val);
        switch (op) {
          case 'eq': return n === m;
          case 'ne': return n !== m;
          case 'lt': return n < m;
          case 'gt': return n > m;
          case 'le': return n <= m;
          default:   return n >= m;
        }
      }
      case 'fecha': {
        if (!hay) return false;
        const d = this._dia(v), hoy = this._hoy();
        if (op === 'entre') {
          const a = val.d <= val.h ? val.d : val.h, b = val.d <= val.h ? val.h : val.d;
          return d >= a && d <= b;
        }
        if (op === 'antes' || op === 'despues') {
          const base = val.p === 'fecha' ? val.d : rangoPreset(val.p, hoy)[0];
          return op === 'antes' ? d < base : d > base;
        }
        if (val.p === 'atrasadas') return d < hoy && !['cerrado', 'cancelado'].includes(this._estado(it).tipo);
        if (val.p === 'fecha') return d === val.d;
        const r = rangoPreset(val.p, hoy);
        return !!r && d >= r[0] && d <= r[1];
      }
      case 'casilla': return (v === true) === val;
      default: return true;
    }
  };

  // Las filas se unen con Y; una fila con "O" empieza otro grupo (Y se calcula antes que O)
  V._filtrosPasan = function (it) {
    const fs = this.ui.filtros.filter(f => this._fpCompleto(f));
    if (!fs.length) return true;
    const grupos = [[]];
    fs.forEach((f, i) => { if (i > 0 && f.con === 'o') grupos.push([]); grupos[grupos.length - 1].push(f); });
    return grupos.some(g => g.every(f => this._fpEval(f, it)));
  };

  // ── Botón en la barra ─────────────────────────────────────
  V._fpPost = function () {
    const barra = this.raiz && this.raiz.querySelector('.pv-barra');
    const buscar = barra && barra.querySelector('#pv-buscar');
    if (!buscar) return;
    const n = this.ui.filtros.filter(f => this._fpCompleto(f)).length;
    const btn = document.createElement('button');
    btn.id = 'pf-btn';
    btn.className = 'pv-btn-sec pf-btn' + (n ? ' on' : '') + (this._fp.abierto ? ' abierto' : '');
    btn.title = 'Filtros';
    btn.innerHTML = `${ICO.embudo}<span>Filtros</span>${n ? `<span class="pf-badge">${n}</span>` : ''}`;
    btn.onclick = e => { e.stopPropagation(); this._fp.abierto ? this._fpCerrar() : this._fpAbrir(); };
    buscar.insertAdjacentElement('afterend', btn);
    if (this._fp.abierto) this._fpPosicion();
  };

  V._fpAbrir = function () {
    let p = document.getElementById('pf-panel');
    if (!p) {
      p = document.createElement('div');
      p.id = 'pf-panel';
      p.className = 'pf-panel';
      document.body.appendChild(p);
      this._fpEventos(p);
    }
    this._fp.abierto = true;
    this._fp.guardando = false;
    p.hidden = false;
    this._fpRender();
    this._fpPosicion();
    const b = document.getElementById('pf-btn');
    if (b) b.classList.add('abierto');
  };

  V._fpCerrar = function () {
    this._fp.abierto = false;
    this._fpMenuCerrar();
    const p = document.getElementById('pf-panel');
    if (p) p.hidden = true;
    const b = document.getElementById('pf-btn');
    if (b) b.classList.remove('abierto');
  };

  V._fpPosicion = function () {
    const p = document.getElementById('pf-panel'), b = document.getElementById('pf-btn');
    if (!p || p.hidden || !b) return;
    const r = b.getBoundingClientRect();
    p.style.left = Math.max(8, Math.min(r.left, window.innerWidth - p.offsetWidth - 12)) + 'px';
    p.style.top = (r.bottom + 6) + 'px';
    p.style.maxHeight = Math.max(240, window.innerHeight - r.bottom - 18) + 'px';
  };

  // ── Panel ─────────────────────────────────────────────────
  V._fpRender = function () {
    const p = document.getElementById('pf-panel');
    if (!p) return;
    p.innerHTML = this._fpHTML();
    if (this._fp.guardando) { const i = p.querySelector('#pf-nombre'); if (i) i.focus(); }
  };

  V._fpHTML = function () {
    const fs = this.ui.filtros;
    const filas = fs.length ? fs : [{ campo: null, op: null, valor: null, con: 'y', _vacia: true }];
    const hayAlgo = fs.length > 0;
    return `
      <div class="pf-cab">
        <div class="pf-tit">Filtros <span class="pf-info" title="Cada fila filtra por un campo. Las filas se unen con Y (deben cumplirse todas) o con O (basta una). Los filtros se guardan en este navegador.">ⓘ</span></div>
        <span class="pv-espacio"></span>
        <button class="pf-sel" data-a="guardados">Filtros guardados <span class="pf-car">▾</span></button>
        <button class="pf-link" data-a="cerrar">Cerrar</button>
      </div>
      <div class="pf-cuerpo">${filas.map((f, i) => this._fpFilaHTML(f, i)).join('')}</div>
      <div class="pf-pie">
        <button class="pf-agregar" data-a="agregar">+ Agregar filtro</button>
        <span class="pv-espacio"></span>
        ${this._fp.guardando
          ? `<input class="pf-in pf-nombre" id="pf-nombre" type="text" maxlength="60" placeholder="Nombre del filtro" autocomplete="off">
             <button class="pf-prim" data-a="guardar-ok">Guardar</button>
             <button class="pf-link" data-a="guardar-no">Cancelar</button>`
          : `${hayAlgo ? '<button class="pf-link" data-a="limpiar">Borrar todo</button><button class="pf-link" data-a="guardar">Guardar filtro</button>' : ''}`}
      </div>`;
  };

  V._fpFilaHTML = function (f, i) {
    const c = f.campo && this._fpCatalogo().mapa.get(f.campo);
    const con = i === 0
      ? '<span class="pf-con-vacio"></span>'
      : `<button class="pf-con" data-a="con" data-i="${i}">${f.con === 'o' ? 'O' : 'Y'}<span class="pf-car">▾</span></button>`;
    const campo = c
      ? `<button class="pf-campo" data-a="campo" data-i="${i}">${ICO[c.ico] || ''}<span class="pf-t">${esc(c.t)}</span><span class="pf-car">▾</span></button>`
      : `<button class="pf-campo vacio" data-a="campo" data-i="${i}"><span class="pf-t">Selecciona un filtro</span><span class="pf-car">▾</span></button>`;
    const resto = c
      ? `<button class="pf-op" data-a="op" data-i="${i}"><span class="pf-t">${esc(OP_T[f.op] || '')}</span><span class="pf-car">▾</span></button>${this._fpValorHTML(f, c, i)}`
      : '';
    const quitar = f._vacia ? '' : `<button class="pf-x" data-a="quitar" data-i="${i}" title="Quitar este filtro">${ICO.papelera}</button>`;
    return `<div class="pf-fila">${con}${campo}${resto}${quitar}</div>`;
  };

  V._fpValorHTML = function (f, c, i) {
    if (f.op === 'lleno' || f.op === 'vacio') return '';
    const v = f.valor;
    switch (c.tipo) {
      case 'lista': case 'personas': {
        const ids = Array.isArray(v) ? v : [];
        const sel = this._fpOpciones(c).filter(o => ids.includes(o.v));
        const txt = sel.length
          ? sel.slice(0, 2).map(o => `<span class="pf-chip">${pre(o)}${esc(o.t)}</span>`).join('') + (sel.length > 2 ? `<span class="pf-mas">+${sel.length - 2}</span>` : '')
          : '<span class="pf-ph">Selecciona valores</span>';
        return `<button class="pf-val" data-a="valores" data-i="${i}">${txt}<span class="pf-car">▾</span></button>`;
      }
      case 'casilla':
        return `<button class="pf-val" data-a="casilla" data-i="${i}"><span class="pf-t">${v === false ? 'No' : 'Sí'}</span><span class="pf-car">▾</span></button>`;
      case 'texto':
        return `<input class="pf-in" type="text" data-a="txt" data-i="${i}" value="${esc(v)}" placeholder="Escribe un valor…" autocomplete="off">`;
      case 'numero':
        return `<input class="pf-in" type="number" data-a="txt" data-i="${i}" value="${esc(v)}" placeholder="Número" step="any">`;
      case 'fecha': {
        if (f.op === 'entre') {
          return `<input class="pf-in pf-fecha" type="date" data-a="d" data-k="d" data-i="${i}" value="${esc((v && v.d) || '')}">
                  <span class="pf-y">y</span>
                  <input class="pf-in pf-fecha" type="date" data-a="d" data-k="h" data-i="${i}" value="${esc((v && v.h) || '')}">`;
        }
        const p = (v && v.p) || 'hoy';
        const etiqueta = (PRESETS.find(x => x[0] === p) || [0, 'Hoy'])[1].replace('…', '');
        return `<button class="pf-val" data-a="preset" data-i="${i}"><span class="pf-t">${esc(etiqueta)}</span><span class="pf-car">▾</span></button>`
          + (p === 'fecha' ? `<input class="pf-in pf-fecha" type="date" data-a="d" data-k="d" data-i="${i}" value="${esc((v && v.d) || '')}">` : '');
      }
      default: return '';
    }
  };

  // Un cambio en los filtros: guarda, vuelve a dibujar la tabla y (si hace falta) el panel
  V._fpCambio = function (panel) {
    this._guardarUI();
    this.dibujar();
    if (panel !== false) this._fpRender();
  };

  // ── Menús desplegables (lista con buscador) ───────────────
  V._fpMenuCerrar = function () {
    const m = document.getElementById('pf-menu');
    if (m) m.remove();
    this._fpMenuAncla = null;
  };

  V._fpMenu = function (ancla, o) {
    if (this._fpMenuAncla === ancla && document.getElementById('pf-menu')) { this._fpMenuCerrar(); return; }
    this._fpMenuCerrar();
    const m = document.createElement('div');
    m.id = 'pf-menu';
    m.className = 'pf-menu';
    m.innerHTML = (o.buscar ? '<input class="pf-menu-q" type="text" placeholder="Buscar…" autocomplete="off">' : '') + '<div class="pf-menu-lista"></div>';
    document.body.appendChild(m);
    const lista = m.querySelector('.pf-menu-lista');
    const q = m.querySelector('.pf-menu-q');
    const sel = new Set(o.sel || []);

    const pintar = () => {
      const t = q ? this._norm(q.value.trim()) : '';
      const html = [];
      o.items.forEach((it, ix) => {
        if (it.sep) { if (!t) html.push(`<div class="pf-sep">${esc(it.sep)}</div>`); return; }
        if (t && !this._norm(it.t).includes(t)) return;
        const on = sel.has(it.v);
        html.push(`<div class="pf-it${on ? ' on' : ''}" data-ix="${ix}">`
          + (o.multi ? `<span class="pf-chk${on ? ' on' : ''}"></span>` : '')
          + (it.pre || '') + `<span class="pf-it-t">${esc(it.t)}</span>`
          + (it.del ? `<button class="pf-it-x" data-del="${ix}" title="Borrar este filtro guardado">✕</button>` : '')
          + (!o.multi && on ? '<span class="pf-ok">✓</span>' : '')
          + '</div>');
      });
      lista.innerHTML = html.join('') || `<div class="pf-vacio">${esc(o.vacio || 'Sin resultados')}</div>`;
    };

    m.addEventListener('click', e => {
      e.stopPropagation();
      const x = e.target.closest('[data-del]');
      if (x) { const it = o.items[+x.dataset.del]; this._fpMenuCerrar(); if (o.onDel) o.onDel(it); return; }
      const el = e.target.closest('.pf-it');
      if (!el) return;
      const it = o.items[+el.dataset.ix];
      if (o.multi) {
        if (sel.has(it.v)) sel.delete(it.v); else sel.add(it.v);
        pintar();
        o.onPick([...sel]);
      } else {
        this._fpMenuCerrar();
        o.onPick(it.v);
      }
    });
    if (q) q.addEventListener('input', pintar);
    pintar();

    const r = ancla.getBoundingClientRect();
    m.style.minWidth = Math.max(r.width, o.ancho || 200) + 'px';
    const w = m.offsetWidth, h = m.offsetHeight;
    let top = r.bottom + 4;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 4);
    m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    m.style.top = top + 'px';
    this._fpMenuAncla = ancla;
    if (q) q.focus();
  };

  // ── Filtros guardados ─────────────────────────────────────
  V._fpGuardados = function () {
    try { const l = JSON.parse(localStorage.getItem('pv-filtros-guardados' + PV_CONFIG.sufijo) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
  };
  V._fpGuardadosSet = function (l) {
    try { localStorage.setItem('pv-filtros-guardados' + PV_CONFIG.sufijo, JSON.stringify(l)); } catch (e) { /* sin espacio: no se guarda */ }
  };

  // ── Eventos del panel ─────────────────────────────────────
  V._fpEventos = function (p) {
    p.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (!b || b.tagName === 'INPUT') return;
      const a = b.dataset.a, i = +b.dataset.i;
      const fs = this.ui.filtros;
      const cat = this._fpCatalogo();

      switch (a) {
        case 'cerrar': this._fpCerrar(); break;

        case 'campo': {
          const items = [];
          cat.lista.forEach((c, ix) => {
            if (ix === cat.nativos && cat.lista.length > cat.nativos) items.push({ sep: 'Campos personalizados' });
            items.push({ v: c.k, t: c.t, pre: ICO[c.ico] || '' });
          });
          const actual = fs[i] && fs[i].campo;
          this._fpMenu(b, {
            items, buscar: true, sel: actual ? [actual] : [], ancho: 240,
            onPick: k => {
              const c = cat.mapa.get(k);
              const f = fs[i] || (fs[i] = { con: 'y' });
              f.campo = k; f.op = OPS[c.tipo][0]; f.valor = this._fpValorInicial(c, f.op);
              this._fpCambio();
            },
          });
          break;
        }

        case 'op': {
          const f = fs[i], c = f && cat.mapa.get(f.campo);
          if (!c) break;
          this._fpMenu(b, {
            items: OPS[c.tipo].map(k => ({ v: k, t: OP_T[k] })), sel: [f.op], ancho: 190,
            onPick: k => { this._fpCambiarOp(f, c, k); this._fpCambio(); },
          });
          break;
        }

        case 'valores': {
          const f = fs[i], c = f && cat.mapa.get(f.campo);
          if (!c) break;
          this._fpMenu(b, {
            items: this._fpOpciones(c).map(o => ({ v: o.v, t: o.t, pre: pre(o) })),
            multi: true, buscar: true, sel: Array.isArray(f.valor) ? f.valor : [], ancho: 230,
            onPick: arr => { f.valor = arr; this._fpCambio(); },
          });
          break;
        }

        case 'casilla': {
          const f = fs[i];
          if (!f) break;
          this._fpMenu(b, {
            items: [{ v: true, t: 'Sí' }, { v: false, t: 'No' }], sel: [f.valor !== false], ancho: 120,
            onPick: v => { f.valor = v; this._fpCambio(); },
          });
          break;
        }

        case 'preset': {
          const f = fs[i], c = f && cat.mapa.get(f.campo);
          if (!c) break;
          const ok = x => f.op === 'es' ? (x !== 'atrasadas' || c.venc) : PRESETS_DIA.includes(x);
          this._fpMenu(b, {
            items: PRESETS.filter(x => ok(x[0])).map(x => ({ v: x[0], t: x[1] })), sel: [f.valor && f.valor.p], ancho: 190,
            onPick: k => { f.valor = k === 'fecha' ? { p: 'fecha', d: this._hoy() } : { p: k }; this._fpCambio(); },
          });
          break;
        }

        case 'con': {
          const f = fs[i];
          if (!f) break;
          this._fpMenu(b, {
            items: [{ v: 'y', t: 'Y — deben cumplirse las dos' }, { v: 'o', t: 'O — basta con una' }], sel: [f.con === 'o' ? 'o' : 'y'], ancho: 230,
            onPick: k => { f.con = k; this._fpCambio(); },
          });
          break;
        }

        case 'quitar': fs.splice(i, 1); this._fpCambio(); break;

        case 'agregar':
          if (!fs.length) { const c0 = p.querySelector('[data-a="campo"]'); if (c0) c0.click(); break; }
          fs.push({ campo: null, op: null, valor: null, con: 'y' });
          this._fpRender();
          { const cs = p.querySelectorAll('.pf-fila [data-a="campo"]'); if (cs.length) cs[cs.length - 1].click(); }
          break;

        case 'limpiar': fs.length = 0; this._fp.guardando = false; this._fpCambio(); break;

        case 'guardar': this._fp.guardando = true; this._fpRender(); break;
        case 'guardar-no': this._fp.guardando = false; this._fpRender(); break;
        case 'guardar-ok': this._fpGuardarActual(); break;

        case 'guardados': {
          const lista = this._fpGuardados();
          this._fpMenu(b, {
            items: lista.map((g, ix) => ({ v: ix, t: g.nombre, pre: ICO.embudo, del: true })),
            vacio: 'Todavía no hay filtros guardados', ancho: 240,
            onPick: ix => {
              this.ui.filtros = JSON.parse(JSON.stringify(lista[ix].filtros || []));
              this._fpCambio();
            },
            onDel: it => { lista.splice(it.v, 1); this._fpGuardadosSet(lista); },
          });
          break;
        }
      }
    });

    // Texto, número y fechas: filtran mientras se escribe
    p.addEventListener('input', e => {
      const t = e.target, a = t.dataset && t.dataset.a;
      if (a !== 'txt' && a !== 'd') return;
      const f = this.ui.filtros[+t.dataset.i];
      if (!f) return;
      if (a === 'txt') f.valor = t.value;
      else f.valor = Object.assign({}, f.valor, { [t.dataset.k]: t.value });
      clearTimeout(this._tFp);
      this._tFp = setTimeout(() => this._fpCambio(false), a === 'd' ? 0 : 250);
    });

    p.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.id === 'pf-nombre') { e.preventDefault(); this._fpGuardarActual(); }
    });
  };

  V._fpGuardarActual = function () {
    const inp = document.getElementById('pf-nombre');
    const nombre = inp ? inp.value.trim() : '';
    if (!nombre) { if (inp) inp.focus(); return; }
    const filtros = JSON.parse(JSON.stringify(this.ui.filtros.filter(f => this._fpCompleto(f))));
    if (!filtros.length) { this._fp.guardando = false; this._fpRender(); return; }
    const lista = this._fpGuardados().filter(g => g.nombre !== nombre);
    lista.push({ nombre, filtros });
    this._fpGuardadosSet(lista);
    this._fp.guardando = false;
    this._fpRender();
  };

  // ── Enganches ─────────────────────────────────────────────
  const dibujarOrig = V.dibujar;
  V.dibujar = function () {
    this._fpCat = null;                     // el catálogo se arma de nuevo con los datos de cada dibujo
    dibujarOrig.apply(this, arguments);
    if (this.ui && this.ui.filtros) this._fpPost();
  };

  // Cierres: clic fuera, Esc, cambiar de pantalla, mover la página
  document.addEventListener('mousedown', e => {
    const m = document.getElementById('pf-menu');
    const enMenu = m && m.contains(e.target);
    if (m && !enMenu && !(V._fpMenuAncla && V._fpMenuAncla.contains(e.target))) V._fpMenuCerrar();
    if (V._fp.abierto) {
      const p = document.getElementById('pf-panel'), b = document.getElementById('pf-btn');
      if (p && !p.contains(e.target) && !(b && b.contains(e.target)) && !enMenu) V._fpCerrar();
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !V._fp.abierto) return;
    if (document.getElementById('pf-menu')) V._fpMenuCerrar(); else V._fpCerrar();
  });
  document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => V._fpCerrar()));
  window.addEventListener('resize', () => V._fpPosicion());
  window.addEventListener('scroll', () => { if (V._fp.abierto) V._fpPosicion(); }, { passive: true });
})();
