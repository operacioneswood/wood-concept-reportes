// ─────────────────────────────────────────────────────────────
// js/simulador.js — Modo "simulador" de la pestaña Proyectos
//
// Como una cuenta de práctica: cambias estados, fechas y campos, el portal
// corre sus automatizaciones de verdad (en la base), te cuenta qué pasó y
// DESHACE todo. Nada se guarda, nada toca ClickUp ni a tus compañeros.
//
// Cómo funciona: guarda la lista de cambios de práctica en esta pestaña del
// navegador (se pierde al cerrarla) y, con cada cambio nuevo, le pide a la
// base "simular(pasos)". La base repite todos los pasos sobre los datos de
// ahora, devuelve cómo quedaron los ítems y qué automatizaciones se
// dispararon, y revierte. Aquí se pinta ese resultado encima de lo real.
//
// Se engancha a VistaProyectos (js/proyectos.js); no toca nada más.
// ─────────────────────────────────────────────────────────────
(function () {
  if (typeof VistaProyectos === 'undefined') return;
  const V = VistaProyectos;
  const KEY = 'pv-sim';
  const MAX_PASOS = 200;

  let g = {};
  try { g = JSON.parse(sessionStorage.getItem(KEY) || '{}'); } catch (e) { g = {}; }
  V.sim = {
    activo: !!g.activo,
    pasos: Array.isArray(g.pasos) ? g.pasos : [],
    res: null, corriendo: false, abierto: false, error: null,
  };
  V._simDatos = null;
  V.real = null;

  const esc = s => V._esc(s);

  V._simGuardar = function () {
    sessionStorage.setItem(KEY, JSON.stringify({ activo: this.sim.activo, pasos: this.sim.pasos }));
  };

  V._simItem = function (id) {
    return this.datos.proyectos.find(p => p.id === id) || this.datos.ops.find(o => o.id === id);
  };

  V._simRestaurar = function () {
    if (this.real) { this.datos = this.real.datos; this.opsDe = this.real.opsDe; }
  };

  // Pinta el resultado de la simulación encima de los datos reales
  V._simAplicar = function () {
    const base = this.real.datos;
    const mapa = new Map((this.sim.res.items || []).map(i => [i.id, i]));
    const mezcla = r => mapa.has(r.id) ? Object.assign({}, mapa.get(r.id), { _orig: r }) : r;
    const d = { proyectos: base.proyectos.map(mezcla), ops: base.ops.map(mezcla), hora: base.hora };
    this._simDatos = d;
    this.datos = d;
    this.opsDe = new Map();
    for (const o of d.ops) {
      if (!this.opsDe.has(o.padre_id)) this.opsDe.set(o.padre_id, []);
      this.opsDe.get(o.padre_id).push(o);
    }
  };

  V._simCorrer = async function () {
    const S = this.sim;
    if (!this.real) return;
    if (!S.activo || !S.pasos.length) {
      S.res = null; S.error = null;
      this._simRestaurar();
      this.dibujar();
      return;
    }
    S.corriendo = true; S.error = null;
    this.dibujar();
    try {
      const { data, error } = await this.sb.rpc('simular', { p_pasos: S.pasos });
      if (error) throw error;
      S.res = data;
      this._simAplicar();
      const ult = (data.pasos || [])[S.pasos.length - 1];
      if (ult && (!ult.ok || this._simDisparos(ult) > 0 || (ult.fallos || []).length)) S.abierto = true;
    } catch (e) {
      console.error(e);
      S.error = e.message || String(e);
    }
    S.corriendo = false;
    this.dibujar();
  };

  V._simDisparos = function (paso) {
    const s = new Set();
    for (const e of paso.eventos || []) if (e.origen === 'regla' || e.origen === 'sistema') s.add((e.regla || 'sistema') + '|' + e.item_id);
    for (const c of paso.comentarios || []) s.add((c.regla || 'regla') + '|' + c.item_id);
    return s.size;
  };

  V._simActivar = function (on) {
    const S = this.sim;
    if (!on && S.pasos.length && !confirm('Al salir del simulador se descartan tus cambios de práctica. ¿Salir?')) return;
    S.activo = on;
    if (!on) { S.pasos = []; S.res = null; S.error = null; S.abierto = false; this._simRestaurar(); }
    this._simGuardar();
    this.dibujar();
  };

  V._simPush = async function (paso) {
    const S = this.sim;
    if (S.pasos.length >= MAX_PASOS) { alert('Ya hay ' + MAX_PASOS + ' cambios de práctica. Usa Restablecer para empezar de nuevo.'); return; }
    S.pasos.push(paso);
    this._simGuardar();
    await this._simCorrer();
  };

  // ── Textos ───────────────────────────────────────────────

  V._simNombreEstado = function (k) {
    return (this.estados.op.get(k) || this.estados.proyecto.get(k) || {}).nombre || String(k).toUpperCase();
  };

  V._simFmtVal = function (c, v) {
    if (v == null || v === '') return '(vacío)';
    switch (c.tipo) {
      case 'estado':      return this._simNombreEstado(v);
      case 'prioridad':   return (PV_PRIORIDAD[v] || {}).t || v;
      case 'fecha':
      case 'nativo-fecha': return this._fecha(v);
      case 'desplegable': {
        const campo = this.campos.get(c.k);
        const op = campo && (campo.opciones || []).find(o => o.id === v);
        return op ? op.nombre : String(v);
      }
      case 'asignados':   return v.map(id => (this.usuarios.get(id) || {}).nombre || '?').join(', ') || '(vacío)';
      case 'adjunto':     return v.length + ' archivo(s)';
      default:            return String(v);
    }
  };

  V._simColDe = function (clave) {
    const col = PV_COLUMNAS.find(x => x.k === clave);
    if (col) return col;
    const campo = this.campos.get(clave) || {};
    const tipo = campo.tipo === 'fecha' ? 'fecha' : campo.tipo === 'desplegable' ? 'desplegable' : 'texto';
    return { k: clave, t: campo.nombre || clave, tipo };
  };

  const ETIQ = {
    estado: 'Estado', fecha_limite: 'Fecha límite', fecha_inicio: 'Fecha de inicio', prioridad: 'Prioridad',
    nombre: 'Nombre', descripcion: 'Descripción', etiquetas: 'Etiquetas', padre: 'Proyecto',
    asignado: 'Se asignó a alguien', desasignado: 'Se quitó a alguien', creado: 'Creado',
  };
  const TIPO_COL = { estado: 'estado', fecha_limite: 'nativo-fecha', fecha_inicio: 'nativo-fecha', prioridad: 'prioridad' };

  V._simEvento = function (e) {
    let etiq, antes, despues;
    if (e.tipo === 'campo') {
      const c = this._simColDe(e.campo);
      etiq = c.t; antes = this._simFmtVal(c, e.antes); despues = this._simFmtVal(c, e.despues);
    } else if (TIPO_COL[e.tipo]) {
      const c = { k: e.tipo, tipo: TIPO_COL[e.tipo] };
      etiq = ETIQ[e.tipo]; antes = this._simFmtVal(c, e.antes); despues = this._simFmtVal(c, e.despues);
    } else {
      etiq = ETIQ[e.tipo] || e.tipo;
      return `<li><b>${esc(e.item)}</b> · ${esc(etiq)}${this._simQuien(e)}</li>`;
    }
    return `<li><b>${esc(e.item)}</b> · ${esc(etiq)}: <span class="pv-sim-antes">${esc(antes)}</span> → <span class="pv-sim-despues">${esc(despues)}</span>${this._simQuien(e)}</li>`;
  };

  V._simQuien = function (e) {
    if (e.origen === 'regla') return ` <span class="pv-sim-auto">⚙ ${esc(e.regla || 'automatización')}</span>`;
    if (e.origen === 'sistema') return ' <span class="pv-sim-auto">⚙ automático</span>';
    return ' <span class="pv-sim-tuyo">tu cambio</span>';
  };

  // ── Banner y registro ────────────────────────────────────

  V._simBannerHTML = function () {
    const S = this.sim;
    const pasos = (S.res && S.res.pasos) || [];
    const disparos = pasos.reduce((n, p) => n + this._simDisparos(p), 0);
    const apagadas = S.res && S.res.reglas_reales_activas === false;

    let html = `<div class="pv-sim-banner">
      <div class="pv-sim-l1">
        <strong>🧪 Modo simulador</strong>
        <span class="pv-sim-txt">Todo lo que cambies aquí es de práctica: <b>no se guarda</b> y no toca ClickUp ni a tu equipo. Haz clic en una celda para cambiarla.</span>
        ${S.corriendo ? '<span class="pv-sim-corre"><span class="pv-spinner"></span> Probando…</span>' : ''}
        <span class="pv-espacio"></span>
        <button class="pv-btn-sec" data-sim="diaria" title="Corre las automatizaciones de fechas (llega la fecha / vence el plazo) sobre lo que has tocado">☀ Revisión diaria</button>
        <button class="pv-btn-sec" data-sim="deshacer" ${S.pasos.length ? '' : 'disabled'}>↶ Deshacer último</button>
        <button class="pv-btn-sec" data-sim="restablecer" ${S.pasos.length ? '' : 'disabled'}>Restablecer todo</button>
        <button class="pv-btn-sec" data-sim="salir">Salir</button>
      </div>
      <div class="pv-sim-l2">
        <span>${S.pasos.length} cambio${S.pasos.length !== 1 ? 's' : ''} de práctica</span>
        <span>· ${disparos} automatizaci${disparos !== 1 ? 'ones' : 'ón'} disparada${disparos !== 1 ? 's' : ''}</span>
        ${S.pasos.length ? `<button class="pv-link" data-sim="registro">${S.abierto ? 'Esconder' : 'Ver'} qué pasó</button>` : ''}
      </div>
      ${S.error ? `<div class="pv-aviso error">La simulación falló: ${esc(S.error)}</div>` : ''}`;

    if (S.abierto && S.pasos.length) {
      html += '<div class="pv-sim-reg">';
      if (apagadas) html += '<div class="pv-sim-nota">Hoy las automatizaciones del portal están apagadas (ClickUp es el sistema oficial). En el simulador se prueban <b>encendidas</b>.</div>';
      S.pasos.forEach((p, i) => {
        const r = pasos[i];
        html += `<div class="pv-sim-paso ${r && !r.ok ? 'mal' : ''}">
          <div class="pv-sim-paso-t"><span class="pv-sim-n">${i + 1}</span> ${esc(p._txt || p.op)}
            ${r ? (r.ok ? '' : '<span class="pv-sim-err">✗ no se pudo</span>') : ''}
            <button class="pv-link" data-sim="quitar" data-i="${i}" title="Quitar este cambio de práctica">quitar</button></div>`;
        if (r) {
          if (!r.ok) html += `<div class="pv-sim-errmsg">${esc(r.error)}</div>`;
          const ev = r.eventos || [];
          if (ev.length) html += `<ul class="pv-sim-ev">${ev.map(e => this._simEvento(e)).join('')}</ul>`;
          for (const c of r.comentarios || []) html += `<div class="pv-sim-extra">💬 <span class="pv-sim-auto">⚙ ${esc(c.regla || 'automatización')}</span> comentaría en <b>${esc(c.item)}</b>: “${esc(c.texto)}”</div>`;
          for (const a of r.avisos || []) html += `<div class="pv-sim-extra">🔔 <b>${esc(a.usuario)}</b> recibiría un aviso: ${esc(a.texto)}</div>`;
          for (const f of r.fallos || []) html += `<div class="pv-sim-extra mal">⚠ La regla <b>${esc(f.regla)}</b> falló en ${esc(f.item || '')}: ${esc(f.detalle || '')}</div>`;
          if (r.ok && !ev.length && !(r.comentarios || []).length) html += '<div class="pv-sim-extra">Sin cambios (el valor ya era ese).</div>';
        }
        html += '</div>';
      });
      html += '</div>';
    }
    return html + '</div>';
  };

  // Se llama después de cada dibujo de la pestaña
  V._simPost = function () {
    const r = this.raiz;
    if (!r) return;
    const barra = r.querySelector('.pv-barra');
    if (!barra) return;
    const S = this.sim;

    const btn = document.createElement('button');
    btn.className = 'pv-toggle pv-sim-toggle' + (S.activo ? ' on' : '');
    btn.id = 'pv-sim-btn';
    btn.title = 'Practica cambios sin afectar nada real';
    btn.textContent = '🧪 Simulador';
    const esp = barra.querySelector('.pv-espacio');
    barra.insertBefore(btn, esp);
    btn.onclick = () => this._simActivar(!S.activo);

    r.classList.toggle('pv-sim-activo', S.activo);
    if (!S.activo) { this._simAjustarAlto(); return; }

    const chip = r.querySelector('.pv-chip-lectura');
    if (chip) { chip.textContent = 'Simulador · nada se guarda'; chip.classList.add('pv-chip-sim'); }

    barra.insertAdjacentHTML('beforebegin', this._simBannerHTML());
    r.querySelector('.pv-sim-banner').addEventListener('click', e => {
      const b = e.target.closest('[data-sim]');
      if (!b || b.disabled) return;
      const a = b.dataset.sim;
      if (a === 'salir') this._simActivar(false);
      else if (a === 'registro') { S.abierto = !S.abierto; this.dibujar(); }
      else if (a === 'restablecer') { S.pasos = []; S.res = null; S.error = null; S.abierto = false; this._simGuardar(); this._simCorrer(); }
      else if (a === 'deshacer') { S.pasos.pop(); this._simGuardar(); this._simCorrer(); }
      else if (a === 'quitar') { S.pasos.splice(Number(b.dataset.i), 1); this._simGuardar(); this._simCorrer(); }
      else if (a === 'diaria') this._simPush({ op: 'revision_diaria', _txt: 'Revisión diaria (como si pasara la noche)' });
    });

    const tabla = r.querySelector('.pv-tabla');
    if (tabla) tabla.addEventListener('click', e => {
      const td = e.target.closest('td[data-col]');
      if (td && !e.target.closest('a')) this._simEditar(td);
    });

    this._simAjustarAlto();
  };

  // La tabla ocupa solo el espacio que queda en pantalla, para que su barra de
  // desplazamiento horizontal siempre se vea (el aviso del simulador la empuja hacia abajo)
  V._simAjustarAlto = function () {
    const w = this.raiz && this.raiz.querySelector('.pv-tabla-wrap');
    if (!w) return;
    if (!this.sim.activo) { w.style.maxHeight = ''; return; }
    const arriba = w.getBoundingClientRect().top + window.scrollY;
    w.style.maxHeight = Math.max(260, window.innerHeight - arriba - 16) + 'px';
  };
  window.addEventListener('resize', () => V._simAjustarAlto());

  // ── Editar una celda ─────────────────────────────────────

  V._simCerrarPop = function () {
    const p = document.getElementById('pv-sim-pop');
    if (p) p.remove();
  };

  V._simPop = function (td, html) {
    const pop = document.createElement('div');
    pop.id = 'pv-sim-pop';
    pop.className = 'pv-pop';
    pop.innerHTML = html;
    document.body.appendChild(pop);
    const rc = td.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(rc.left, window.innerWidth - w - 12)) + 'px';
    pop.style.top = (rc.bottom + 6 + h > window.innerHeight ? Math.max(8, rc.top - h - 6) : rc.bottom + 6) + 'px';
    return pop;
  };

  V._simEditar = function (td) {
    const S = this.sim;
    if (!S.activo || S.corriendo) return;
    const it = this._simItem(td.closest('tr').dataset.id);
    const c = PV_COLUMNAS.find(x => x.k === td.dataset.col);
    if (!it || !c) return;
    this._simCerrarPop();

    const nota = txt => {
      const pop = this._simPop(td, `<div class="pv-pop-nota">${txt}</div><div class="pv-pop-botones"><button class="pv-btn-sec" data-x="no">Entendido</button></div>`);
      pop.querySelector('[data-x="no"]').onclick = () => this._simCerrarPop();
    };
    if (c.k === 'dias') return nota('<b>Días</b> se calcula solo según el <b>Nivel</b>. Cambia el Nivel y verás cómo se ajusta.');
    if (c.tipo === 'estado' && it.tipo === 'proyecto') return nota('El estado del <b>proyecto</b> lo calcula el portal según el estado de sus OPs. Cambia el estado de una OP y verás cómo se mueve el proyecto.');
    if (!['estado', 'prioridad', 'nativo-fecha', 'fecha', 'numero', 'texto', 'desplegable'].includes(c.tipo) || c.k === 'creado_en') return;

    const v = this._valor(it, c);
    let ctrl, leer, vaciable = true;
    if (c.tipo === 'estado') {
      const lista = [...(this.estados[it.tipo] || new Map()).values()].sort((a, b) => a.orden - b.orden);
      ctrl = `<select id="pv-pop-in">${lista.map(e => `<option value="${esc(e.clave)}" ${e.clave === v ? 'selected' : ''}>${esc(e.nombre)}</option>`).join('')}</select>`;
      leer = el => el.value; vaciable = false;
    } else if (c.tipo === 'prioridad') {
      ctrl = `<select id="pv-pop-in"><option value="">Sin prioridad</option>${Object.entries(PV_PRIORIDAD).map(([k, p]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${p.t}</option>`).join('')}</select>`;
      leer = el => el.value || null; vaciable = false;
    } else if (c.tipo === 'nativo-fecha' || c.tipo === 'fecha') {
      ctrl = `<input type="date" id="pv-pop-in" value="${v ? this._dia(v) : ''}">`;
      leer = el => el.value ? el.value + 'T12:00:00-05:00' : null;
    } else if (c.tipo === 'numero') {
      ctrl = `<input type="number" step="any" id="pv-pop-in" value="${v == null ? '' : esc(v)}">`;
      leer = el => el.value === '' ? null : Number(el.value);
    } else if (c.tipo === 'desplegable') {
      const campo = this.campos.get(c.k) || {};
      ctrl = `<select id="pv-pop-in"><option value="">(vacío)</option>${(campo.opciones || []).map(o => `<option value="${esc(o.id)}" ${o.id === v ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select>`;
      leer = el => el.value || null; vaciable = false;
    } else {
      ctrl = `<input type="text" id="pv-pop-in" value="${v == null ? '' : esc(v)}">`;
      leer = el => el.value.trim() === '' ? null : el.value;
    }

    const pop = this._simPop(td, `
      <div class="pv-pop-t">${esc(c.t)} <span>· ${esc(this._corto(it.nombre, 34))}</span></div>
      ${ctrl}
      <div class="pv-pop-botones">
        <button class="pv-btn-sec pv-pop-ok" data-x="ok">Probar</button>
        ${vaciable ? '<button class="pv-btn-sec" data-x="vaciar">Vaciar</button>' : ''}
        <button class="pv-btn-sec" data-x="no">Cancelar</button>
      </div>`);
    const input = pop.querySelector('#pv-pop-in');
    input.focus();

    const aplicar = nuevo => {
      this._simCerrarPop();
      const antes = this._simFmtVal(c, v), despues = this._simFmtVal(c, nuevo);
      if (JSON.stringify(nuevo ?? null) === JSON.stringify(v ?? null)) return;
      const paso = { op: 'cambiar', item: it.id, _txt: `${it.nombre} · ${c.t}: ${antes} → ${despues}` };
      if (c.k === 'estado') paso.estado = nuevo;
      else if (c.k === 'prioridad') paso.prioridad = nuevo;
      else if (c.k === 'fecha_limite') paso.fecha_limite = nuevo;
      else if (c.k === 'fecha_inicio') paso.fecha_inicio = nuevo;
      else paso.valores = { [c.k]: nuevo };
      this._simPush(paso);
    };
    pop.addEventListener('click', e => {
      const x = e.target.closest('[data-x]');
      if (!x) return;
      if (x.dataset.x === 'ok') aplicar(leer(input));
      else if (x.dataset.x === 'vaciar') aplicar(null);
      else this._simCerrarPop();
    });
    pop.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); aplicar(leer(input)); }
      else if (e.key === 'Escape') this._simCerrarPop();
    });
  };

  document.addEventListener('mousedown', e => {
    const p = document.getElementById('pv-sim-pop');
    if (p && !p.contains(e.target) && !e.target.closest('td[data-col]')) p.remove();
  });

  // ── Enganches a proyectos.js ─────────────────────────────

  const dibujarOrig = V.dibujar;
  V.dibujar = function () {
    // Datos nuevos de verdad (no los que pintó el simulador): guardarlos como "reales"
    if (this.datos && this.datos !== this._simDatos && !(this.real && this.datos === this.real.datos)) {
      this.real = { datos: this.datos, opsDe: this.opsDe };
      if (this.sim.activo && this.sim.pasos.length) { this._simCorrer(); return; }
    }
    this._simCerrarPop();
    dibujarOrig.apply(this, arguments);
    this._simPost();
  };

  // Resalta lo que cambió respecto a lo real
  const celdaOrig = V._celda;
  V._celda = function (it, c) {
    const html = celdaOrig.call(this, it, c);
    if (!it._orig) return html;
    if (JSON.stringify(this._valor(it, c) ?? null) === JSON.stringify(this._valor(it._orig, c) ?? null)) return html;
    const antes = this._simFmtVal(c, this._valor(it._orig, c));
    return `<span class="pv-sim-cambio" title="Antes: ${esc(antes)}">${html || '<i>(vacío)</i>'}</span>`;
  };
})();
