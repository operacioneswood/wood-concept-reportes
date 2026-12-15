// ─────────────────────────────────────────────────────────────
// js/seleccion.js — Seleccionar varios proyectos / OPs y cambiarlos a la vez
//
//   · Casilla a la izquierda de cada nombre (Mayús+clic marca un rango) y casilla en
//     el encabezado de cada grupo para marcar todo el grupo.
//   · Al marcar aparece una barra abajo con lo que se puede hacer con todos:
//       👤 Asignar (agregar o quitar personas) · Estado (solo OPs) · ⚑ Prioridad
//       📅 Fecha límite · Otro campo (fechas, listas, texto, número, casilla) · 🗑 Borrar
//   · Cada cambio se guarda con las mismas reglas que al editar uno por uno: la base
//     rechaza lo que no le toque a cada quien, y al final se avisa cuáles no se pudieron.
//
// Quién la ve: los que tengan nivel "editar" en esta bitácora. Borrar: administradores
// y quien tenga el permiso "borrar" (igual que el botón 🗑 de cada fila).
//
// Necesita proyectos.js, ficha.js y celdas.js cargados antes. Si algo falla, la tabla
// sigue igual.
// ─────────────────────────────────────────────────────────────
(function () {
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
  if (!V || typeof V.dibujar !== 'function' || !V.ed || typeof V._modal !== 'function') return;
  const ED = V.ed;

  const sel = new Set();          // ids marcados (proyectos y OPs)
  let ultimo = null;              // último marcado, para Mayús+clic
  let ocupado = false;

  const esAdm = () => !!(V.yo && V.yo.es_admin);
  const puede = () => V.nivel === 'editar';
  const puedeBorrar = () => puede() && (esAdm() || !!(V.yo && (V.yo.permisos || {}).borrar));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ── Estilos ─────────────────────────────────────────────
  const css = document.createElement('style');
  css.textContent = [
    '.ps-ck, .ps-ckg { width: 15px; height: 15px; margin: 0 2px 0 0; flex: none; accent-color: #8a5a3b; cursor: pointer; }',
    '.ps-ckg { margin: 0 8px 0 4px; vertical-align: middle; }',
    '.ps-ck { opacity: 0; transition: opacity .12s; }',
    'tr.pv-fila:hover .ps-ck, .ps-ck:checked, .ps-hay .ps-ck, .ps-ck:focus-visible { opacity: 1; }',
    '@media (hover: none) { .ps-ck { opacity: 1; } }',
    'tr.pv-fila.ps-marcada td, tr.pv-fila.ps-marcada td.pv-col-nombre { background: #f7efe4 !important; }',
    '#ps-barra { position: fixed; left: 50%; bottom: 68px; transform: translateX(-50%); z-index: 60; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px;',
    '  max-width: min(94vw, 880px); padding: 8px 10px; border-radius: 14px; background: #2b2622; color: #fff; box-shadow: 0 10px 30px rgba(0, 0, 0, .3); font: 500 13px "DM Sans", sans-serif; }',
    '#ps-barra .ps-n { padding: 0 8px 0 4px; white-space: nowrap; }',
    '#ps-barra .ps-n small { display: block; font-size: 11px; opacity: .7; font-weight: 400; }',
    '#ps-barra button { height: 32px; padding: 0 11px; border: 1px solid rgba(255, 255, 255, .25); border-radius: 8px; background: transparent; color: #fff; font: inherit; cursor: pointer; white-space: nowrap; }',
    '#ps-barra button:hover { background: rgba(255, 255, 255, .14); }',
    '#ps-barra button[data-ps="borrar"]:hover { background: #b42318; border-color: #b42318; }',
    '#ps-barra button[data-ps="limpiar"] { border-color: transparent; opacity: .75; }',
    '.ps-op { display: flex; gap: 16px; margin: 0 0 10px; }',
    '.ps-lista { max-height: 260px; overflow: auto; border: 1px solid #e6dfd5; border-radius: 8px; padding: 4px; }',
    '.ps-lista label { display: flex; align-items: center; gap: 8px; padding: 5px 6px; border-radius: 6px; cursor: pointer; }',
    '.ps-lista label:hover { background: #f4eee6; }',
    '.ps-l { display: block; font-size: 12px; color: #7a7068; margin: 10px 0 3px; }',
    '.ps-in { width: 100%; box-sizing: border-box; }',
    '.ps-nota { font-size: 12.5px; color: #6b625a; margin: 10px 0 0; line-height: 1.45; }',
    '.ps-aviso { background: #fdf3e3; border: 1px solid #ecd2a2; border-radius: 8px; padding: 8px 10px; font-size: 12.5px; margin-top: 10px; color: #6b4a12; }',
    '.ps-fallos { max-height: 220px; overflow: auto; margin: 8px 0 0; padding-left: 18px; font-size: 12.5px; line-height: 1.5; }',
  ].join('\n');
  document.head.appendChild(css);

  function itemPorId(id) {
    const d = V.datos || {};
    return (d.proyectos || []).find(x => x.id === id) || (d.ops || []).find(x => x.id === id) || null;
  }
  const elegidos = () => [...sel].map(itemPorId).filter(Boolean);

  // ── Casillas en la tabla ────────────────────────────────
  function marcarFilas() {
    if (!V.raiz) return;
    V.raiz.querySelectorAll('tr.pv-fila').forEach(tr => {
      const on = sel.has(tr.dataset.id);
      tr.classList.toggle('ps-marcada', on);
      const c = tr.querySelector('.ps-ck');
      if (c) c.checked = on;
    });
    V.raiz.querySelectorAll('tbody.pv-grupo').forEach(tb => {
      const g = tb.querySelector('.ps-ckg');
      if (!g) return;
      const filas = [...tb.querySelectorAll('tr.pv-fila')];
      const n = filas.filter(tr => sel.has(tr.dataset.id)).length;
      g.checked = filas.length > 0 && n === filas.length;
      g.indeterminate = n > 0 && n < filas.length;
    });
    V.raiz.classList.toggle('ps-hay', sel.size > 0);
  }

  function poner() {
    if (!V.raiz) return;
    if (!puede()) { barra(); return; }
    // Lo que ya no existe (borrado, o escondido al recargar) deja de estar marcado
    const d = V.datos || {};
    const vivos = new Set([...(d.proyectos || []), ...(d.ops || [])].map(x => x.id));
    [...sel].forEach(id => { if (!vivos.has(id)) sel.delete(id); });

    V.raiz.querySelectorAll('tr.pv-fila').forEach(tr => {
      const celda = tr.querySelector('.pv-nombre-celda');
      if (!celda || celda.querySelector('.ps-ck')) return;
      celda.insertAdjacentHTML('afterbegin', '<input type="checkbox" class="ps-ck" aria-label="Seleccionar" title="Seleccionar (Mayús+clic: un rango)">');
    });
    V.raiz.querySelectorAll('tr.pv-fila-grupo td').forEach(td => {
      if (td.querySelector('.ps-ckg')) return;
      td.insertAdjacentHTML('afterbegin', '<input type="checkbox" class="ps-ckg" aria-label="Seleccionar todo el grupo" title="Seleccionar todo este grupo">');
    });
    marcarFilas();
    barra();
  }

  const dibujarOriginal = V.dibujar;
  V.dibujar = function () {
    const r = dibujarOriginal.apply(this, arguments);
    try { poner(); } catch (e) { console.warn('seleccion:', e); }
    return r;
  };

  function refrescar() { marcarFilas(); barra(); }

  function rango(a, b, on) {
    const ids = [...V.raiz.querySelectorAll('tr.pv-fila')].map(tr => tr.dataset.id);
    const i = ids.indexOf(a), j = ids.indexOf(b);
    if (i < 0 || j < 0) { if (on) sel.add(b); else sel.delete(b); return; }
    ids.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(id => { if (on) sel.add(id); else sel.delete(id); });
  }

  // Mayús+clic no debe seleccionar texto
  document.addEventListener('mousedown', e => {
    if (e.shiftKey && e.target.closest && e.target.closest('.ps-ck')) e.preventDefault();
  }, true);

  document.addEventListener('click', e => {
    const c = e.target.closest && e.target.closest('.ps-ck, .ps-ckg');
    if (!c || !V.raiz || !V.raiz.contains(c)) return;
    e.stopPropagation();                                   // que no abra la ficha ni haga otra cosa
    if (c.classList.contains('ps-ckg')) {
      c.closest('tbody.pv-grupo').querySelectorAll('tr.pv-fila').forEach(tr => { if (c.checked) sel.add(tr.dataset.id); else sel.delete(tr.dataset.id); });
      refrescar();
      return;
    }
    const id = c.closest('tr.pv-fila').dataset.id;
    if (e.shiftKey && ultimo && ultimo !== id) rango(ultimo, id, c.checked);
    else if (c.checked) sel.add(id); else sel.delete(id);
    ultimo = id;
    refrescar();
  }, true);

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !sel.size || ocupado) return;
    if (document.querySelector('.pv-modal, .fi-fondo, .fi-menu')) return;
    const t = e.target;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.classList.contains('ps-ck')) return;
    sel.clear(); refrescar();
  });

  // ── Barra de acciones ───────────────────────────────────
  function barra() {
    let b = document.getElementById('ps-barra');
    const n = sel.size;
    if (!n || !puede()) { if (b) b.remove(); return; }
    const lista = elegidos();
    const np = lista.filter(x => x.tipo === 'proyecto').length, no = lista.length - np;
    const detalle = [np ? np + ' proyecto' + (np !== 1 ? 's' : '') : '', no ? no + ' OP' + (no !== 1 ? 's' : '') : ''].filter(Boolean).join(' · ');
    if (!b) { b = document.createElement('div'); b.id = 'ps-barra'; document.body.appendChild(b); }
    b.innerHTML = '<span class="ps-n"><b>' + n + '</b> seleccionado' + (n !== 1 ? 's' : '') + '<small>' + esc(detalle) + '</small></span>'
      + '<button type="button" data-ps="asignar">👤 Asignar</button>'
      + '<button type="button" data-ps="estado" title="Cambia el estado de las OPs marcadas">Estado</button>'
      + '<button type="button" data-ps="prioridad">⚑ Prioridad</button>'
      + '<button type="button" data-ps="limite">📅 Fecha límite</button>'
      + '<button type="button" data-ps="campo">Otro campo…</button>'
      + (puedeBorrar() ? '<button type="button" data-ps="borrar">🗑 Borrar</button>' : '')
      + '<button type="button" data-ps="limpiar" title="Quitar la selección (Esc)">✕</button>';
  }

  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('#ps-barra [data-ps]');
    if (!b) return;
    e.preventDefault();
    if (ocupado) { V._toast('Espera a que termine el cambio anterior.', true); return; }
    const a = b.dataset.ps;
    try {
      if (a === 'limpiar') { sel.clear(); refrescar(); }
      else if (a === 'asignar') asignar();
      else if (a === 'estado') estado();
      else if (a === 'prioridad') prioridad();
      else if (a === 'limite') limite();
      else if (a === 'campo') otroCampo();
      else if (a === 'borrar') borrar();
    } catch (err) { V._toast(err.message || String(err), true); }
  });

  // ── Aplicar un cambio a todos los marcados ──────────────
  // fn(item) debe devolver { error } si falla. Se hacen pocos a la vez para no saturar.
  async function aplicar(titulo, lista, fn, paralelo) {
    if (ocupado || !lista.length) return;
    ocupado = true;
    const total = lista.length, hechos = [], fallos = [];
    let i = 0;
    const avisar = () => V._toast(titulo + ' · ' + (hechos.length + fallos.length) + ' de ' + total + '…');
    avisar();
    const trabajador = async () => {
      while (i < total) {
        const it = lista[i++];
        try {
          const r = await fn(it);
          if (r && r.error) throw r.error;
          hechos.push(it);
        } catch (e) {
          fallos.push({ it, msg: (e && e.message) || String(e) });
        }
        avisar();
      }
    };
    await Promise.all(Array.from({ length: Math.min(paralelo || 4, total) }, trabajador));
    ocupado = false;
    hechos.forEach(x => sel.delete(x.id));                 // lo que falló queda marcado para reintentar
    try { await V.cargar(); } catch (e) { /* la tabla se pone al día en la próxima carga */ }
    refrescar();
    if (!fallos.length) { V._toast(titulo + ': listo (' + hechos.length + ')'); return; }
    informarFallos(titulo, hechos.length, fallos);
  }

  function informarFallos(titulo, nOk, fallos) {
    const porMsg = new Map();
    fallos.forEach(f => { const k = f.msg; if (!porMsg.has(k)) porMsg.set(k, []); porMsg.get(k).push(f.it.nombre || f.it.id); });
    const li = [...porMsg.entries()].slice(0, 8).map(([m, nombres]) =>
      '<li><b>' + esc(m) + '</b> (' + nombres.length + '): ' + esc(nombres.slice(0, 3).join(', ')) + (nombres.length > 3 ? '…' : '') + '</li>').join('');
    V._modal({
      titulo: 'Algunos no se pudieron cambiar',
      ok: 'Entendido',
      html: '<p style="margin:0">' + esc(titulo) + ': <b>' + nOk + '</b> listos y <b>' + fallos.length + '</b> con problema. Los que fallaron siguen marcados.</p>'
        + '<ul class="ps-fallos">' + li + '</ul>',
      onOk: () => true,
    });
  }

  // ── Asignar ─────────────────────────────────────────────
  function asignar() {
    const lista = elegidos();
    if (!lista.length) return;
    const usuarios = [...V.usuarios.values()].filter(u => u.activo !== false).sort((x, y) => x.nombre.localeCompare(y.nombre));
    V._modal({
      titulo: 'Asignar a ' + lista.length + ' ítem' + (lista.length !== 1 ? 's' : ''),
      ok: 'Aplicar',
      html: '<div class="ps-op"><label><input type="radio" name="ps-modo" value="mas" checked> Agregar a estas personas</label>'
        + '<label><input type="radio" name="ps-modo" value="menos"> Quitar a estas personas</label></div>'
        + '<div class="ps-lista">' + usuarios.map(u => '<label><input type="checkbox" value="' + esc(u.id) + '"> ' + esc(u.nombre) + '</label>').join('') + '</div>'
        + '<p class="ps-nota">Lo que ya tenían asignado se conserva: solo se agregan o se quitan las personas que marques.</p>',
      onOk: m => {
        const uids = [...m.querySelectorAll('.ps-lista input:checked')].map(x => x.value);
        if (!uids.length) { V._toast('Elige al menos una persona.', true); return false; }
        const agregar = m.querySelector('input[name="ps-modo"]:checked').value === 'mas';
        setTimeout(() => aplicar(agregar ? 'Asignar' : 'Quitar asignados', lista, async it => {
          for (const uid of uids) {
            const r = agregar ? await ED.asignar(it.id, uid) : await ED.quitar(it.id, uid);
            if (r.error && r.error.code !== '23505') return r;            // 23505: ya estaba asignado
          }
          return {};
        }), 0);
        return true;
      },
    });
  }

  // ── Estado (solo OPs) ───────────────────────────────────
  async function estado() {
    const lista = elegidos();
    const ops = lista.filter(x => x.tipo === 'op');
    if (!ops.length) { V._toast('El estado de un proyecto se calcula solo según sus OPs. Marca OPs para cambiarles el estado.', true); return; }
    const r = await V.sb.from('estados').select('clave,nombre,orden').eq('aplica', 'op').eq('activo', true).order('orden');
    if (r.error) { V._toast(r.error.message, true); return; }
    const omitidos = lista.length - ops.length;
    V._modal({
      titulo: 'Cambiar el estado de ' + ops.length + ' OP' + (ops.length !== 1 ? 's' : ''),
      ok: 'Aplicar',
      html: '<label class="ps-l">Nuevo estado</label><select id="ps-estado" class="pf-in ps-in">'
        + r.data.map(x => '<option value="' + esc(x.clave) + '">' + esc(x.nombre) + '</option>').join('') + '</select>'
        + (omitidos ? '<div class="ps-aviso">' + omitidos + ' proyecto' + (omitidos !== 1 ? 's' : '') + ' marcado' + (omitidos !== 1 ? 's' : '') + ' no se cambia: su estado se calcula solo según sus OPs.</div>' : '')
        + '<p class="ps-nota">Se aplican las mismas reglas que al cambiarlo una por una (quién puede mover cada estado y las automatizaciones).</p>',
      onOk: m => {
        const v = m.querySelector('#ps-estado').value;
        setTimeout(() => aplicar('Cambiar estado', ops.filter(o => o.estado !== v), it => ED.guardar(it.id, { estado: v })), 0);
        return true;
      },
    });
  }

  // ── Prioridad ───────────────────────────────────────────
  function prioridad() {
    const lista = elegidos();
    if (!lista.length) return;
    const pr = Object.entries(PV_PRIORIDAD).sort((a, b) => (a[1].o ?? 9) - (b[1].o ?? 9));
    V._modal({
      titulo: 'Prioridad de ' + lista.length + ' ítem' + (lista.length !== 1 ? 's' : ''),
      ok: 'Aplicar',
      html: '<label class="ps-l">Prioridad</label><select id="ps-prio" class="pf-in ps-in"><option value="">Ninguna</option>'
        + pr.map(([k, p]) => '<option value="' + esc(k) + '">' + esc(p.t) + '</option>').join('') + '</select>',
      onOk: m => {
        const v = m.querySelector('#ps-prio').value || null;
        setTimeout(() => aplicar('Cambiar prioridad', lista, it => ED.guardar(it.id, { prioridad: v })), 0);
        return true;
      },
    });
  }

  // ── Fecha límite ────────────────────────────────────────
  function limite() {
    const lista = elegidos();
    if (!lista.length) return;
    V._modal({
      titulo: 'Fecha límite de ' + lista.length + ' ítem' + (lista.length !== 1 ? 's' : ''),
      ok: 'Aplicar',
      html: '<label class="ps-l">Nueva fecha límite</label><input type="date" id="ps-fecha" class="pf-in ps-in">'
        + '<label class="ps-l" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="ps-quitar"> Quitar la fecha límite</label>',
      onOk: m => {
        const quitar = m.querySelector('#ps-quitar').checked, f = m.querySelector('#ps-fecha').value;
        if (!quitar && !f) { V._toast('Elige una fecha o marca "Quitar la fecha límite".', true); return false; }
        const v = quitar ? null : ED.dia9(f);
        setTimeout(() => aplicar('Fecha límite', lista, it => ED.guardar(it.id, { fecha_limite: v })), 0);
        return true;
      },
    });
  }

  // ── Otro campo ──────────────────────────────────────────
  const NO_CAMPOS = new Set(['no_op', 'dias', 'creado_en', 'comentarios', 'estado', 'prioridad', 'asignados', 'fecha_limite', 'plano_de_produccion']);
  function camposDisponibles() {
    const out = [{ k: 'fecha_inicio', t: 'Fecha de inicio', tipo: 'nativo-fecha' }];
    PV_COLUMNAS.forEach(c => {
      if (NO_CAMPOS.has(c.k) || c.k === 'fecha_inicio') return;
      const campo = V.campos.get(c.k);
      if (campo && ['fecha', 'desplegable', 'texto', 'texto_largo', 'numero', 'casilla'].includes(campo.tipo)) out.push({ k: c.k, t: c.t, tipo: campo.tipo });
    });
    return out;
  }

  function entradaCampo(c) {
    if (c.tipo === 'fecha' || c.tipo === 'nativo-fecha') return '<input type="date" id="ps-val" class="pf-in ps-in">';
    if (c.tipo === 'numero') return '<input type="number" id="ps-val" class="pf-in ps-in">';
    if (c.tipo === 'casilla') return '<select id="ps-val" class="pf-in ps-in"><option value="si">Sí</option><option value="no">No</option></select>';
    if (c.tipo === 'desplegable') {
      const ops = (V.campos.get(c.k) || {}).opciones || [];
      return '<select id="ps-val" class="pf-in ps-in">' + ops.map(o => '<option value="' + esc(o.id) + '">' + esc(o.nombre) + '</option>').join('') + '</select>';
    }
    return '<input type="text" id="ps-val" class="pf-in ps-in" autocomplete="off">';
  }

  function otroCampo() {
    const lista = elegidos();
    if (!lista.length) return;
    const campos = camposDisponibles();
    V._modal({
      titulo: 'Cambiar un campo de ' + lista.length + ' ítem' + (lista.length !== 1 ? 's' : ''),
      ok: 'Aplicar',
      html: '<label class="ps-l">Campo</label><select id="ps-campo" class="pf-in ps-in">'
        + campos.map(c => '<option value="' + esc(c.k) + '">' + esc(c.t) + '</option>').join('') + '</select>'
        + '<label class="ps-l">Valor</label><div id="ps-entrada"></div>'
        + '<label class="ps-l" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="ps-vacio"> Dejarlo vacío (borrar el valor)</label>'
        + '<p class="ps-nota">Cada campo solo lo puede cambiar el área que lo tiene a cargo; si a alguno no le toca, se avisa al final.</p>',
      alMontar: m => {
        const sc = m.querySelector('#ps-campo'), caja = m.querySelector('#ps-entrada');
        const pintar = () => { caja.innerHTML = entradaCampo(campos.find(c => c.k === sc.value) || campos[0]); };
        sc.addEventListener('change', pintar); pintar();
      },
      onOk: m => {
        const c = campos.find(x => x.k === m.querySelector('#ps-campo').value);
        if (!c) return false;
        const vacio = m.querySelector('#ps-vacio').checked;
        const raw = (m.querySelector('#ps-val') || {}).value;
        let valor = null;
        if (!vacio) {
          if (raw === '' || raw == null) { V._toast('Escribe o elige un valor, o marca "Dejarlo vacío".', true); return false; }
          if (c.tipo === 'fecha' || c.tipo === 'nativo-fecha') valor = ED.dia9(raw);
          else if (c.tipo === 'numero') valor = Number(raw);
          else if (c.tipo === 'casilla') valor = raw === 'si';
          else valor = raw;
        }
        const nativo = c.tipo === 'nativo-fecha';
        setTimeout(() => aplicar('Cambiar ' + c.t, lista, it => nativo ? ED.guardar(it.id, { [c.k]: valor }) : ED.valor(it.id, c.k, valor)), 0);
        return true;
      },
    });
  }

  // ── Borrar ──────────────────────────────────────────────
  function borrar() {
    const lista = elegidos();
    if (!lista.length) return;
    const proys = lista.filter(x => x.tipo === 'proyecto'), ops = lista.filter(x => x.tipo === 'op');
    const idsProy = new Set(proys.map(p => p.id));
    const opsDeProy = proys.reduce((s, p) => s + ((V.opsDe && V.opsDe.get(p.id)) || []).length, 0);
    const opsSueltas = ops.filter(o => !idsProy.has(o.padre_id)).length;
    const partes = [];
    if (proys.length) partes.push(proys.length + ' proyecto' + (proys.length !== 1 ? 's' : '') + (opsDeProy ? ' <b>con sus ' + opsDeProy + ' OP' + (opsDeProy !== 1 ? 's' : '') + '</b>' : ''));
    if (opsSueltas) partes.push(opsSueltas + ' OP' + (opsSueltas !== 1 ? 's' : ''));
    V._modal({
      titulo: 'Borrar ' + lista.length + ' ítem' + (lista.length !== 1 ? 's' : ''),
      ok: 'Sí, borrar',
      peligro: true,
      html: '<p style="margin:0 0 8px">Se borra' + (lista.length === 1 ? '' : 'n') + ' ' + partes.join(' y ') + ', con sus comentarios, adjuntos, cotizaciones e historial. <b>No se puede deshacer.</b></p>'
        + '<div class="ps-aviso">Si solo se cancelaron, es mejor cambiar su estado a <b>cancelado</b>: así queda el registro y se puede volver a abrir. Lo que viene de ClickUp todavía no se puede borrar aquí.</div>',
      onOk: () => {
        const orden = ops.concat(proys);                      // primero las OPs, luego los proyectos
        setTimeout(() => aplicar('Borrar', orden, async it => {
          const r = await V.sb.rpc('borrar_item', { p_id: it.id });
          if (r.error) return r;
          const rutas = (r.data && r.data.rutas) || [];
          if (rutas.length) {
            try { for (let i = 0; i < rutas.length; i += 100) await V.sb.storage.from('portal-adjuntos').remove(rutas.slice(i, i + 100)); }
            catch (e) { console.warn('seleccion: no se pudieron borrar algunos archivos', e); }
          }
          return {};
        }, 1), 0);
        return true;
      },
    });
  }
})();
