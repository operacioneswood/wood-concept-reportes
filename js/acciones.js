// ─────────────────────────────────────────────────────────────
// js/acciones.js — Botones junto al nombre (al pasar el mouse por la fila)
//
//   En un PROYECTO:  ＋ Añadir OP (subtarea)   ✎ Editar el nombre   🗑 Borrar
//   En una OP:                                 ✎ Editar el nombre   🗑 Borrar
//
// Quién ve ✎ y ＋: los mismos que editan en la tabla (todos los que tengan nivel "editar").
// 🗑 Borrar: solo administradores (la base también lo exige).
//
// Lo que viene de ClickUp no se puede borrar hasta que el portal sea el oficial
// (la copia automática lo volvería a crear): la base lo rechaza y avisa.
// Necesita 19_acciones_items.sql (portal.crear_op y portal.borrar_item).
//
// Necesita proyectos.js, ficha.js y celdas.js cargados antes. Si algo falla,
// la tabla sigue igual.
// ─────────────────────────────────────────────────────────────
(function () {
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
  if (!V || typeof V.dibujar !== 'function' || !V.ed) return;
  const ED = V.ed;

  let oficial = false, leido = false, avisadoPrueba = false;
  const esAdm = () => !!(V.yo && V.yo.es_admin);
  const puede = () => V.nivel === 'editar';   // la base decide qué le toca a cada quien; ya no hace falta ser administrador
  const puedeBorrar = () => V.nivel === 'editar' && (esAdm() || !!(V.yo && (V.yo.permisos || {}).borrar));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function leerOficial() {
    try {
      const r = await V.sb.from('config').select('valor').eq('clave', 'portal_oficial').maybeSingle();
      oficial = !!(r.data && r.data.valor === true);
    } catch (e) { /* queda en modo prueba */ }
  }

  // ── Estilos ─────────────────────────────────────────────
  const css = document.createElement('style');
  css.textContent = [
    '.pv-acc { display: inline-flex; visibility: hidden; align-items: center; gap: 4px; margin-left: 10px; flex: none; }',
    'tr.pv-fila:hover .pv-acc, .pv-acc.fijo { visibility: visible; }',
    '.pv-acc button { width: 26px; height: 24px; padding: 0; border: 1px solid var(--line, #ddd6cc); border-radius: 6px; background: #fff; color: #5b524a; cursor: pointer; font-size: 13px; line-height: 1; }',
    '.pv-acc button:hover { background: #f4eee6; color: #2b2420; }',
    '.pv-acc button[data-acc="borrar"]:hover { background: #fdeceb; color: #b3261e; border-color: #e8b4b0; }',
    '.pv-ren { font: inherit; width: min(420px, 60vw); padding: 2px 6px; border: 1px solid #8a5a3b; border-radius: 6px; background: #fff; }',
    '.pv-m-ok.peligro { background: #b3261e; }',
    '.pa-l { display: block; font-size: 12px; color: #7a7068; margin: 10px 0 3px; }',
    '.pa-in { width: 100%; box-sizing: border-box; }',
    '.pa-nota { font-size: 12.5px; color: #6b625a; margin: 10px 0 0; line-height: 1.45; }',
    '.pa-aviso { background: #fdf3e3; border: 1px solid #ecd2a2; border-radius: 8px; padding: 8px 10px; font-size: 12.5px; margin-top: 10px; color: #6b4a12; }',
  ].join('\n');
  document.head.appendChild(css);

  function itemPorId(id) {
    const d = V.datos || {};
    return (d.proyectos || []).find(x => x.id === id) || (d.ops || []).find(x => x.id === id) || null;
  }

  // ── Los botones se agregan cada vez que se dibuja la tabla ──
  function poner() {
    if (!V.raiz) return;
    const ed = puede(), bor = puedeBorrar();
    if (!ed && !bor) return;
    V.raiz.querySelectorAll('tr.pv-fila').forEach(tr => {
      const celda = tr.querySelector('.pv-nombre-celda');
      if (!celda || celda.querySelector('.pv-acc')) return;
      const esOp = tr.classList.contains('pv-op');
      let h = '<span class="pv-acc">';
      if (ed && !esOp) h += '<button type="button" data-acc="op" title="Añadir una OP (subtarea) a este proyecto">＋</button>';
      if (ed) h += '<button type="button" data-acc="nombre" title="Editar el nombre">✎</button>';
      if (bor) h += '<button type="button" data-acc="borrar" title="Borrar ' + (esOp ? 'esta OP' : 'este proyecto') + '">🗑</button>';
      h += '</span>';
      celda.insertAdjacentHTML('beforeend', h);
    });
  }

  const dibujarOriginal = V.dibujar;
  V.dibujar = function () {
    const r = dibujarOriginal.apply(this, arguments);
    try {
      if (!leido && V.sb) { leido = true; leerOficial().then(poner); }
      poner();
    } catch (e) { console.warn('acciones:', e); }
    return r;
  };

  // ── Editar el nombre ahí mismo ──────────────────────────
  function renombrar(tr, it) {
    const celda = tr.querySelector('.pv-nombre-celda');
    const link = celda && celda.querySelector('.pv-nombre');
    if (!link) return;
    const acc = celda.querySelector('.pv-acc');
    if (acc) acc.classList.add('fijo');
    const i = document.createElement('input');
    i.type = 'text'; i.className = 'pv-ren'; i.value = it.nombre || ''; i.maxLength = 250;
    link.replaceWith(i);
    let hecho = false, cancelado = false;
    i.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); i.blur(); }
      else if (e.key === 'Escape') { cancelado = true; i.blur(); }
    });
    i.addEventListener('blur', async () => {
      if (hecho) return;                       // al redibujar la tabla el campo vuelve a avisar: solo cuenta la primera vez
      hecho = true;
      const nuevo = i.value.trim();
      if (cancelado || !nuevo || nuevo === it.nombre) { V.dibujar(); return; }
      const antes = it.nombre;
      it.nombre = nuevo; it._texto = null;
      V.dibujar();
      let r;
      try { r = await ED.guardar(it.id, { nombre: nuevo }); } catch (e) { r = { error: e }; }
      if (r && r.error) {
        it.nombre = antes; it._texto = null;
        ED.aviso(r.error.message || String(r.error), true);
        V.dibujar();
        return;
      }
      if (!oficial && !avisadoPrueba) {
        avisadoPrueba = true;
        ED.aviso('Guardado.');
      } else ED.aviso('Guardado');
      ED.tras(it.id);
    });
    i.focus(); i.select();
  }

  // ── Añadir una OP al proyecto ───────────────────────────
  function siguienteNoOp(proy) {
    const num = proy.valores && proy.valores.no_op ? String(proy.valores.no_op).trim() : '';
    if (!num) return '';
    const ops = (V.opsDe && V.opsDe.get(proy.id)) || [];
    let max = 0;
    for (const o of ops) {
      const n = o.valores && o.valores.no_op ? String(o.valores.no_op) : '';
      const m = n.startsWith(num + '-') && n.match(/-(\d+)$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return num + '-' + String(max + 1).padStart(2, '0');
  }

  function añadirOP(proy) {
    V._modal({
      titulo: 'Añadir una OP a ' + (proy.nombre || 'este proyecto'),
      ok: 'Crear OP',
      html: '<label class="pa-l">Nombre de la OP</label><input type="text" id="pa-nombre" class="pf-in pa-in" maxlength="200" autocomplete="off" placeholder="Por ejemplo: MUEBLE TV REC. #2">'
        + '<label class="pa-l">N.º de OP <small>(se sugiere el siguiente; puedes cambiarlo)</small></label><input type="text" id="pa-noop" class="pf-in pa-in" maxlength="30" autocomplete="off" value="' + esc(siguienteNoOp(proy)) + '">'
        + '<label class="pa-l">Nivel <small>(opcional)</small></label><input type="number" id="pa-nivel" class="pf-in pa-in" min="0" max="10" step="0.5">'
        + '<p class="pa-nota">Se crea en <b>sin asignar</b>. Lo demás (fechas, personas, acabado…) se llena después, en la tabla o en la ficha.</p>',
      alMontar: m => { const i = m.querySelector('#pa-nombre'); if (i) i.focus(); },
      onOk: async m => {
        const nombre = m.querySelector('#pa-nombre').value.trim();
        if (!nombre) { V._toast('Escribe el nombre de la OP.', true); return false; }
        const nivel = m.querySelector('#pa-nivel').value;
        const r = await V.sb.rpc('crear_op', {
          p_proyecto: proy.id, p_nombre: nombre,
          p_no_op: m.querySelector('#pa-noop').value.trim() || null,
          p_nivel: nivel === '' ? null : Number(nivel),
        });
        if (r.error) throw new Error(faltaSQL(r.error, 'crear_op'));
        V._toast('OP creada');
        await V.cargar();
        return true;
      },
    });
  }

  // ── Borrar ──────────────────────────────────────────────
  function faltaSQL(err, fn) {
    const m = (err && err.message) || String(err);
    return /Could not find the function|schema cache|does not exist/i.test(m)
      ? 'Falta correr 19_acciones_items.sql en Supabase (función ' + fn + ').' : m;
  }

  function borrar(it, esOp) {
    const nOps = esOp ? 0 : ((V.opsDe && V.opsDe.get(it.id)) || []).length;
    V._modal({
      titulo: esOp ? 'Borrar esta OP' : 'Borrar este proyecto',
      ok: 'Sí, borrar',
      peligro: true,
      html: '<p style="margin:0 0 8px"><b>' + esc(it.nombre) + '</b></p>'
        + '<p class="pa-nota" style="margin-top:0">' + (esOp
          ? 'Se borra la OP con sus comentarios, adjuntos e historial.'
          : 'Se borra el proyecto' + (nOps ? ' <b>y sus ' + nOps + ' OP' + (nOps === 1 ? '' : 's') + '</b>' : '') + ', con sus comentarios, adjuntos, cotizaciones e historial.')
        + ' Si está en ClickUp, <b>también se borra allá</b>. <b>No se puede deshacer desde la bitácora.</b></p>'
        + '<div class="pa-aviso">Si solo se canceló, es mejor cambiar su estado a <b>cancelado</b>: así queda el registro y se puede volver a abrir.</div>',
      onOk: async () => {
        const r = await V.sb.rpc('borrar_item', { p_id: it.id });
        if (r.error) throw new Error(faltaSQL(r.error, 'borrar_item'));
        const rutas = (r.data && r.data.rutas) || [];
        if (rutas.length) {                                    // los archivos también se quitan del almacenamiento
          try { for (let i = 0; i < rutas.length; i += 100) await V.sb.storage.from('portal-adjuntos').remove(rutas.slice(i, i + 100)); }
          catch (e) { console.warn('acciones: no se pudieron borrar algunos archivos', e); }
        }
        V._toast(esOp ? 'OP borrada' : 'Proyecto borrado' + (r.data && r.data.ops ? ' con ' + r.data.ops + ' OP' + (r.data.ops === 1 ? '' : 's') : ''));
        await V.cargar();
        return true;
      },
    });
  }

  // ── Clics en los botones ────────────────────────────────
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.pv-acc button[data-acc]');
    if (!b || !V.raiz || !V.raiz.contains(b)) return;
    e.preventDefault(); e.stopPropagation();
    const tr = b.closest('tr.pv-fila');
    const it = tr && itemPorId(tr.dataset.id);
    if (!it) return;
    const esOp = tr.classList.contains('pv-op');
    try {
      if (b.dataset.acc === 'nombre') renombrar(tr, it);
      else if (b.dataset.acc === 'op') añadirOP(it);
      else if (b.dataset.acc === 'borrar') borrar(it, esOp);
    } catch (err) { ED.aviso(err.message || String(err), true); }
  }, true);
})();
