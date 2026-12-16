// ─────────────────────────────────────────────────────────────
// js/celdas.js — Editar desde la tabla de afuera (clic en la celda)
//
// Es la misma edición que hay dentro de la ficha: usa las piezas compartidas
// de ficha.js (V.ed: guardar, valor, asignar, quitar, menuAsignar…), así que
// todo lo que se edita aquí también se edita en la ficha, y al revés.
//
//   Estado · Prioridad · Asignados · Fecha inicio / límite · campos de tipo
//   fecha, texto, número, desplegable y casilla.
//
// Quién puede: todos los que tengan nivel "editar" (también en modo prueba).
// La base rechaza lo que no le toque a cada quien (cada campo es de un área).
//
// Necesita proyectos.js y ficha.js cargados antes. Si algo falla, la tabla
// sigue igual (solo lectura).
// ─────────────────────────────────────────────────────────────
(function () {
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
  if (!V || typeof V.dibujar !== 'function' || !V.ed) return;
  const ED = V.ed;

  let oficial = false, leido = false, avisadoPrueba = false;
  const esAdm = () => !!(V.yo && V.yo.es_admin);
  const puede = () => V.nivel === 'editar';   // la base decide qué le toca a cada quien (por área); ya no hace falta ser administrador

  async function leerOficial() {
    try {
      const r = await V.sb.from('config').select('valor').eq('clave', 'portal_oficial').maybeSingle();
      oficial = !!(r.data && r.data.valor === true);
    } catch (e) { /* queda en modo prueba */ }
  }

  function marcar() {
    if (V.raiz) V.raiz.classList.toggle('pv-editable', puede());
  }

  // Cada vez que se dibuja la tabla se marca si se puede editar
  const dibujarOriginal = V.dibujar;
  V.dibujar = function () {
    const r = dibujarOriginal.apply(this, arguments);
    try {
      if (!leido && V.sb) { leido = true; leerOficial().then(marcar); }
      marcar();
    } catch (e) { console.warn('celdas:', e); }
    return r;
  };

  function itemPorId(id) {
    const d = V.datos || {};
    return (d.proyectos || []).find(x => x.id === id) || (d.ops || []).find(x => x.id === id) || null;
  }

  // ── Guardar (con el cambio ya visible en la tabla) ──────
  async function guardar(it, parche, fn) {
    parche();
    it._texto = null;
    V.dibujar();
    let r;
    try { r = await fn(); } catch (e) { r = { error: e }; }
    if (r && r.error) {
      ED.aviso(r.error.message || String(r.error), true);
      V.cargar();                                   // vuelve a lo que dice la base
      return false;
    }
    if (!oficial && !avisadoPrueba) {
      avisadoPrueba = true;
      ED.aviso('Guardado.');
    } else ED.aviso('Guardado');
    ED.tras(it.id);
    return true;
  }

  const guardarItem = (it, cambios) =>
    guardar(it, () => Object.assign(it, cambios), () => ED.guardar(it.id, cambios));

  const guardarValor = (it, clave, valor) =>
    guardar(it, () => {
      const v = Object.assign({}, it.valores || {});
      if (valor === null || valor === '' || valor === undefined) delete v[clave]; else v[clave] = valor;
      it.valores = v;
    }, () => ED.valor(it.id, clave, valor));

  // ── Selector de fecha ───────────────────────────────────
  function selectorFecha(td, actual, cuando) {
    document.querySelectorAll('.pv-ed-fecha').forEach(x => x.remove());
    const r = td.getBoundingClientRect();
    const i = document.createElement('input');
    i.type = 'date';
    i.className = 'pv-ed-fecha';
    i.value = actual ? V._dia(actual) : '';
    i.style.left = Math.max(8, Math.min(r.left, innerWidth - 170)) + 'px';
    i.style.top = Math.min(r.bottom + 2, innerHeight - 40) + 'px';
    document.body.appendChild(i);
    i.addEventListener('change', () => { const v = i.value || null; i.remove(); cuando(v); });
    i.addEventListener('blur', () => setTimeout(() => i.remove(), 200));
    // En el celular, cancelar el calendario no avisa con "blur": se cierra con "cancel" o al tocar fuera
    i.addEventListener('cancel', () => i.remove());
    const fuera = e => { if (!i.isConnected) { document.removeEventListener('pointerdown', fuera, true); return; } if (e.target !== i) { i.remove(); document.removeEventListener('pointerdown', fuera, true); } };
    setTimeout(() => document.addEventListener('pointerdown', fuera, true), 400);
    i.focus();
    try { i.showPicker(); } catch (e) { /* queda el campo para escribir la fecha */ }
  }

  // ── Texto o número dentro de la celda ───────────────────
  function editorTexto(td, it, campo) {
    const actual = (it.valores || {})[campo.clave];
    const num = campo.tipo === 'numero';
    td.innerHTML = '<input class="pv-ed-in" type="' + (num ? 'number' : 'text') + '">';
    const i = td.querySelector('input');
    i.value = actual == null ? '' : actual;
    let cancelado = false, hecho = false;
    i.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); i.blur(); }
      else if (e.key === 'Escape') { cancelado = true; i.blur(); }
    });
    i.addEventListener('blur', () => {
      if (hecho) return;                           // al redibujar la tabla el campo vuelve a avisar: solo cuenta la primera vez
      hecho = true;
      if (cancelado) { V.dibujar(); return; }
      const nuevo = i.value === '' ? null : (num ? Number(i.value) : i.value);
      if (nuevo === (actual == null ? null : actual)) { V.dibujar(); return; }
      guardarValor(it, campo.clave, nuevo);
    });
    i.focus(); i.select();
  }

  // ── Qué se hace al tocar cada celda ─────────────────────
  async function editar(td, it, col) {
    switch (col.k) {
      case 'asignados':
        ED.menuAsignar(td, it.id);
        return;
      case 'estado': {
        const r = await V.sb.from('estados').select('clave,nombre,color,orden').eq('aplica', it.tipo).eq('activo', true).order('orden');
        if (r.error) { ED.aviso(r.error.message, true); return; }
        ED.menu(td, r.data.map(x => ({ v: x.clave, h: '<span class="pv-pill" style="background:' + V._esc(x.color) + '">' + V._esc(x.nombre) + '</span>' })),
          v => { if (v !== it.estado) guardarItem(it, { estado: v }); },
          ED.pie('＋ Agregar / editar estados', { tab: 'estados', aplica: it.tipo }));
        return;
      }
      case 'prioridad': {
        const lista = Object.entries(PV_PRIORIDAD).sort((a, b) => (a[1].o ?? 9) - (b[1].o ?? 9));
        ED.menu(td, [{ v: '', h: 'Ninguna' }].concat(lista.map(([k, p]) => ({ v: k, h: '<span style="color:' + p.c + '">⚑</span> ' + V._esc(p.t) }))),
          v => { if ((v || null) !== (it.prioridad || null)) guardarItem(it, { prioridad: v || null }); });
        return;
      }
      case 'fecha_limite':
      case 'fecha_inicio':
        selectorFecha(td, it[col.k], v => guardarItem(it, { [col.k]: v ? ED.dia9(v) : null }));
        return;
      case 'creado_en':
      case 'comentarios':
        return;
    }
    const campo = V.campos.get(col.k);
    if (!campo) return;
    const actual = (it.valores || {})[campo.clave];
    switch (campo.tipo) {
      case 'fecha':
        selectorFecha(td, actual, v => guardarValor(it, campo.clave, v ? ED.dia9(v) : null));
        return;
      case 'texto': case 'texto_largo': case 'numero':
        editorTexto(td, it, campo);
        return;
      case 'casilla':
        guardarValor(it, campo.clave, !actual);
        return;
      case 'desplegable':
        ED.menu(td, [{ v: '', h: 'Vacío' }].concat((campo.opciones || []).map(o => ({ v: o.id, h: '<span class="pv-pill pv-pill-suave" style="background:' + V._esc(o.color || '#e5e7eb') + '">' + V._esc(o.nombre) + '</span>' }))),
          v => { if ((v || null) !== (actual == null ? null : actual)) guardarValor(it, campo.clave, v || null); },
          ED.pie('＋ Agregar / editar opciones', { campo: campo.clave }));
        return;
    }
  }

  const estilo = document.createElement('style');
  estilo.textContent = 'tr.pv-fila td[data-col="comentarios"]{cursor:pointer}'
    + 'tr.pv-fila td[data-col="comentarios"]:hover::after{content:"＋ comentar";font-size:11px;opacity:.6;margin-left:5px;white-space:nowrap}';
  document.head.appendChild(estilo);

  document.addEventListener('click', e => {
    if (e.button !== 0) return;
    // La columna de Comentarios abre el chat, listo para escribir. Va antes de revisar el
    // permiso de editar: comentar puede cualquiera que vea el ítem.
    const tc = e.target.closest && e.target.closest('tr.pv-fila td[data-col="comentarios"]');
    if (tc && V.raiz && V.raiz.contains(tc) && V.abrirFicha) {
      e.preventDefault(); e.stopPropagation();
      Promise.resolve(V.abrirFicha(tc.closest('tr.pv-fila').dataset.id)).then(() => {
        const caja = document.querySelector('.fi-caja textarea');
        if (caja) caja.focus();
      });
      return;
    }
    if (!puede()) return;
    // La bolita de color junto al nombre también cambia el estado
    const punto = e.target.closest && e.target.closest('.pv-punto');
    if (punto && V.raiz && V.raiz.contains(punto)) {
      const fila = punto.closest('tr.pv-fila');
      const item = fila && itemPorId(fila.dataset.id);
      if (!item) return;
      e.preventDefault(); e.stopPropagation();
      editar(punto, item, { k: 'estado' }).catch(err => ED.aviso(err.message || String(err), true));
      return;
    }
    const td = e.target.closest && e.target.closest('td[data-col]');
    if (!td || !V.raiz || !V.raiz.contains(td)) return;
    if (e.target.closest('a, button, input, select, textarea, label')) return;     // enlaces y botones siguen como siempre
    const tr = td.closest('tr.pv-fila');
    if (!tr) return;
    const it = itemPorId(tr.dataset.id);
    const col = it && PV_COLUMNAS.find(c => c.k === td.dataset.col);
    if (!it || !col) return;
    e.preventDefault(); e.stopPropagation();
    editar(td, it, col).catch(err => ED.aviso(err.message || String(err), true));
  }, true);
})();
