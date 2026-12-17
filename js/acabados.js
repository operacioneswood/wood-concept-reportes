// ─────────────────────────────────────────────────────────────
// js/acabados.js — "Acabados por definir" (Diseño y Fábrica)
//
// Lista las OPs abiertas que no tienen nada en la casilla ACABADO.
// Lee y escribe esa misma casilla de la tabla de Proyectos (usa V.ed.valor, lo mismo
// que la tabla y la ficha): lo que se pone aquí sale allá, y al revés.
//
// Necesita proyectos.js y ficha.js cargados antes.
// ─────────────────────────────────────────────────────────────
(function () {
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
  if (!V) return;

  const E = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const N = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const sinDefinir = v => /^(|por definir|sin definir|pendiente|pendiente por definir|acabado por definir|x+|-+|\?+)$/.test(N(v));
  const enPlanta = !!document.getElementById('panel-subtabs');

  let root = null, filas = [], sugerencias = [], falla = null, leido = false, leyendo = null;
  let ver = enPlanta ? 'fabrica' : 'todas', q = '';

  function css() {
    if (document.getElementById('acab-css')) return;
    const st = document.createElement('style');
    st.id = 'acab-css';
    st.textContent = `
      .acab { font-size: 14px; }
      .acab-barra { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 14px; }
      .acab-chip { border: 1px solid rgba(128,128,128,.28); background: none; color: inherit; border-radius: 999px; padding: 7px 14px; cursor: pointer; font: inherit; }
      .acab-chip.on { background: #8a5a3b; border-color: #8a5a3b; color: #fff; }
      .acab-q { flex: 1; min-width: 180px; border: 1px solid rgba(128,128,128,.28); border-radius: 10px; padding: 9px 12px; background: transparent; color: inherit; font: inherit; }
      .acab-grupo { border: 1px solid rgba(128,128,128,.2); border-radius: 14px; margin-bottom: 12px; overflow: hidden; }
      .acab-proy { display: flex; justify-content: space-between; gap: 10px; padding: 10px 14px; font-weight: 600; background: rgba(128,128,128,.08); }
      .acab-proy small { font-weight: 400; opacity: .65; }
      .acab-fila { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; padding: 10px 14px; border-top: 1px solid rgba(128,128,128,.14); }
      .acab-info { flex: 1 1 260px; min-width: 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      .acab-op { opacity: .65; font-variant-numeric: tabular-nums; }
      .acab-nom { font-weight: 500; }
      .acab-est { color: #fff; border-radius: 999px; padding: 2px 9px; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; }
      .acab-ed { flex: 1 1 260px; display: flex; gap: 6px; }
      .acab-in { flex: 1; min-width: 0; border: 1px solid rgba(128,128,128,.28); border-radius: 10px; padding: 9px 12px; background: transparent; color: inherit; font: inherit; }
      .acab-in:focus, .acab-q:focus { outline: none; border-color: #8a5a3b; }
      .acab-ok { border: 0; border-radius: 10px; padding: 9px 14px; background: #8a5a3b; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
      .acab-ok:disabled { opacity: .5; cursor: default; }
      .acab-msg { flex-basis: 100%; font-size: 12px; color: #b3261e; }
      .acab-fila.lista { opacity: .55; }
      .acab-vacio { padding: 40px 10px; text-align: center; opacity: .65; }
      @media (max-width: 760px) { .acab-in, .acab-q { font-size: 16px; } }`;
    document.head.appendChild(st);
  }

  function contar() {
    const n = leido ? (enPlanta ? filas.filter(f => f.etapa !== 'diseno').length : filas.length) : '·';
    document.querySelectorAll('[data-acabados-count]').forEach(e => { e.textContent = n; });
    if (root) root.querySelectorAll('[data-acab-n]').forEach(e => {
      const k = e.dataset.acabN;
      e.textContent = filas.filter(f => k === 'todas' || (k === 'diseno' ? f.etapa === 'diseno' : f.etapa !== 'diseno')).length;
    });
  }

  function leer() {
    if (leyendo) return leyendo;
    leyendo = (async () => {
      try {
        if (!V.sb) throw new Error('sesion');
        const s = await V.sb.auth.getSession();
        if (!s.data.session) throw new Error('sesion');
        const [rv, re] = await Promise.all([
          V.sb.rpc('vista_proyectos', { p_con_cerrados: false }),
          V.sb.from('estados').select('clave, nombre, color, orden, tipo, etapa').eq('aplica', 'op'),
        ]);
        if (rv.error || re.error) throw rv.error || re.error;
        const est = new Map((re.data || []).map(e => [e.clave, e]));
        const d = rv.data || {};
        const proy = new Map((d.proyectos || []).map(p => [p.id, p]));
        const sug = new Map(), nuevas = [];
        for (const o of d.ops || []) {
          const val = o.valores || {}, a = val.acabado;
          if (!sinDefinir(a)) {
            const t = String(a).trim(), k = N(t);
            if (t.length < 80) sug.set(k, { t, n: (sug.has(k) ? sug.get(k).n : 0) + 1 });
            continue;
          }
          const e = est.get(o.estado) || { nombre: o.estado, color: '#87909e' };
          // Solo de ASIGNADO hasta antes de EMPAQUE. En una pausa cuenta el estado en el que iba.
          const base = est.get(o.estado_base || o.estado) || e;
          if (e.tipo === 'cerrado' || e.tipo === 'cancelado' || o.estado === 'pendiente por obra') continue;
          if (!(base.orden >= est.get('asignado').orden && base.orden < est.get('empaque').orden)) continue;
          const p = proy.get(o.padre_id);
          nuevas.push({ id: o.id, nombre: o.nombre, op: val.no_op || '', proyecto: p ? p.nombre : 'Sin proyecto',
                        estado: e.nombre, color: e.color, etapa: base.etapa === 'diseno' ? 'diseno' : 'fabrica' });
        }
        nuevas.sort((a, b) => a.proyecto.localeCompare(b.proyecto, 'es') || String(a.op || a.nombre).localeCompare(String(b.op || b.nombre), 'es', { numeric: true }));
        filas = nuevas;
        sugerencias = [...sug.values()].sort((a, b) => b.n - a.n).slice(0, 60).map(x => x.t);
        falla = null; leido = true;
      } catch (e) {
        falla = e.message === 'sesion' ? 'sesion' : (e.message || String(e));
      }
      leyendo = null;
      contar();
    })();
    return leyendo;
  }

  const ocupado = () => !!root && [...root.querySelectorAll('.acab-in')].some(i => i.value.trim() || i === document.activeElement);

  function lista() {
    const caja = root && root.querySelector('.acab-lista');
    if (!caja) return;
    if (falla) {
      caja.innerHTML = '<div class="acab-vacio">' + (falla === 'sesion'
        ? 'Entra primero con tu cuenta en la pestaña Proyectos y vuelve aquí.'
        : 'No se pudo cargar: ' + E(falla)) + '</div>';
      return;
    }
    if (!leido) { caja.innerHTML = '<div class="acab-vacio">Cargando…</div>'; return; }
    const t = N(q);
    const ver2 = filas.filter(f => (ver === 'todas' || f.etapa === ver) && (!t || N([f.proyecto, f.op, f.nombre, f.estado].join(' ')).includes(t)));
    if (!ver2.length) { caja.innerHTML = '<div class="acab-vacio">' + (t ? 'No hay OPs con esa búsqueda.' : 'No hay acabados por definir. 🎉') + '</div>'; return; }
    const grupos = new Map();
    ver2.forEach(f => { if (!grupos.has(f.proyecto)) grupos.set(f.proyecto, []); grupos.get(f.proyecto).push(f); });
    caja.innerHTML = [...grupos].map(([p, fs]) => `
      <div class="acab-grupo">
        <div class="acab-proy"><span>${E(p)}</span><small>${fs.length} OP${fs.length !== 1 ? 's' : ''}</small></div>
        ${fs.map(f => `
          <div class="acab-fila" data-id="${E(f.id)}">
            <div class="acab-info">
              ${f.op ? `<span class="acab-op">${E(f.op)}</span>` : ''}
              <span class="acab-nom">${E(f.nombre)}</span>
              <span class="acab-est" style="background:${E(f.color)}">${E(f.estado)}</span>
            </div>
            <div class="acab-ed">
              <input class="acab-in" list="acab-sug" placeholder="Escribe el acabado">
              <button type="button" class="acab-ok" disabled>Guardar</button>
            </div>
          </div>`).join('')}
      </div>`).join('') + '<datalist id="acab-sug">' + sugerencias.map(s => `<option value="${E(s)}">`).join('') + '</datalist>';
  }

  async function guardar(fila) {
    const i = fila.querySelector('.acab-in'), b = fila.querySelector('.acab-ok'), id = fila.dataset.id;
    const valor = i.value.trim();
    if (!valor || sinDefinir(valor) || fila.dataset.guardando) return;
    fila.dataset.guardando = '1';
    fila.querySelector('.acab-msg')?.remove();
    i.disabled = b.disabled = true; b.textContent = 'Guardando…';
    let mal = null;
    try {
      const r = await V.ed.valor(id, 'acabado', valor);
      if (r && r.error) throw r.error;
      // La base no avisa cuando alguien no tiene permiso: se vuelve a leer para estar seguros.
      const c = await V.sb.from('items').select('valores').eq('id', id).single();
      if (c.error) throw c.error;
      if (String((c.data.valores || {}).acabado || '') !== valor) throw new Error('Tu usuario no puede cambiar este acabado.');
    } catch (e) { mal = e.message || String(e); }
    delete fila.dataset.guardando;
    if (mal) {
      i.disabled = b.disabled = false; b.textContent = 'Guardar';
      fila.insertAdjacentHTML('beforeend', '<div class="acab-msg">No se guardó. ' + E(mal) + '</div>');
      return;
    }
    const op = ((V.datos && V.datos.ops) || []).find(x => x.id === id);
    if (op) {
      op.valores = Object.assign({}, op.valores, { acabado: valor }); op._texto = null;
      if (V.visible && typeof V.dibujar === 'function') V.dibujar();
    }
    filas = filas.filter(f => f.id !== id);
    contar();
    i.value = ''; b.textContent = '✓ Guardado'; fila.classList.add('lista');
    setTimeout(() => {
      const g = fila.closest('.acab-grupo');
      fila.remove();
      if (!g) return;
      const quedan = g.querySelectorAll('.acab-fila').length;
      if (!quedan) { g.remove(); if (!root.querySelector('.acab-grupo')) lista(); }
      else g.querySelector('.acab-proy small').textContent = quedan + ' OP' + (quedan !== 1 ? 's' : '');
    }, 1100);
  }

  function marco() {
    const chip = (k, t) => `<button type="button" class="acab-chip ${ver === k ? 'on' : ''}" data-acab-ver="${k}">${t} (<span data-acab-n="${k}">·</span>)</button>`;
    root.innerHTML = `<div class="acab">
      <div class="acab-barra">
        ${enPlanta ? chip('fabrica', 'En fábrica') + chip('diseno', 'En diseño') + chip('todas', 'Todas') : chip('todas', 'Todas') + chip('diseno', 'En diseño') + chip('fabrica', 'En fábrica')}
        <input type="search" class="acab-q" placeholder="Buscar proyecto, OP o mueble…" value="${E(q)}">
      </div>
      <div class="acab-lista"></div>
    </div>`;
  }

  function mount(el) {
    css();
    if (root !== el) {
      root = el;
      root.addEventListener('click', e => {
        const c = e.target.closest('[data-acab-ver]');
        if (c) { ver = c.dataset.acabVer; root.querySelectorAll('[data-acab-ver]').forEach(x => x.classList.toggle('on', x === c)); lista(); return; }
        const b = e.target.closest('.acab-ok');
        if (b && !b.disabled) guardar(b.closest('.acab-fila'));
      });
      root.addEventListener('input', e => {
        if (e.target.classList.contains('acab-q')) { q = e.target.value; lista(); }
        else if (e.target.classList.contains('acab-in')) e.target.parentElement.querySelector('.acab-ok').disabled = !e.target.value.trim();
      });
      root.addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.classList.contains('acab-in') && !e.isComposing) { e.preventDefault(); guardar(e.target.closest('.acab-fila')); }
      });
    }
    if (root.querySelector('.acab') && ocupado()) return;
    marco(); lista(); contar();
    leer().then(() => { if (!ocupado()) { lista(); contar(); } });
  }

  // Lo que se cambia en la tabla o en la ficha se refleja aquí
  if (V.ed && typeof V.ed.valor === 'function') {
    const original = V.ed.valor;
    V.ed.valor = async function (id, clave) {
      const r = await original.apply(this, arguments);
      if (clave === 'acabado' && leido) setTimeout(() => {
        leer().then(() => { if (root && root.offsetParent && !ocupado()) lista(); });
      }, 1500);
      return r;
    };
  }

  setInterval(() => {
    if (root && root.offsetParent && !document.hidden && !ocupado()) leer().then(() => { if (!ocupado()) lista(); });
  }, 60000);

  // El numerito de la pestaña, sin tener que abrirla
  if (enPlanta) {
    let intentos = 0;
    const t = setInterval(() => {
      if (leido || ++intentos > 8) { clearInterval(t); return; }
      if (V.sb) leer();
    }, 2500);
  } else {
    const b = document.querySelector('.nav-btn[data-screen="acabados"]');
    const caja = document.getElementById('acabados-body');
    if (b && caja) b.addEventListener('click', () => mount(caja));
  }

  window.Acabados = { mount, leer, _sinDefinir: sinDefinir };
})();
