// ─────────────────────────────────────────────────────────────
// js/edicion.js — Editar estados, campos, personas y colores desde la
// misma bitácora (solo administradores), como en ClickUp.
//
// Pone un lápiz ✎ junto a cada estado y a cada columna de campo, y unos
// botones en la barra. Todos abren el mismo cajón de ajustes encima de la
// tabla, sin salir de la página. El cajón es el mismo código de la pantalla
// de Ajustes del portal (admin.js), cargado cuando se necesita.
// Quién puede cambiar algo lo decide la base (RLS), no esta pantalla: si no
// eres administrador no ves nada de esto, y aunque lo vieras la base lo
// rechaza.
//
// Necesita proyectos.js (y ficha.js, si está) cargados antes.
// ─────────────────────────────────────────────────────────────
(function () {
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
  if (!V || typeof V.dibujar !== 'function') return;

  const PORTAL_URL = 'https://wood-concept-bitacoras.vercel.app';
  const VERSION = '5';                                  // súbelo si cambias admin.js o admin.css para saltarse la caché

  let host = null, raiz = null, cargando = null, esperaCambio;

  const esAdmin = () => !!(V.yo && V.yo.es_admin);
  // Permisos por persona (portal.usuarios.permisos); el administrador los tiene todos
  const tiene = k => esAdmin() || !!(V.yo && (V.yo.permisos || {})[k]);
  const algo = () => ['estados', 'campos', 'ajustes', 'automatizaciones'].some(tiene);

  // ── Estilo de los lápices y botones (van en la página, no en el cajón) ──
  const st = document.createElement('style');
  st.textContent = `
    .ed-lapiz { border: 0; background: none; color: #7a7068; cursor: pointer; opacity: 0; font-size: 13px; padding: 2px 6px; border-radius: 6px; vertical-align: middle; }
    .ed-lapiz:hover { background: #efe9e1; color: #2b2622; }
    .pv-fila-grupo:hover .ed-lapiz, th:hover .ed-lapiz, .fi-props .ed-lapiz, .fi-sec-t .ed-lapiz, .ed-lapiz:focus { opacity: 1; }
    @media (hover: none) { .ed-lapiz { opacity: .6; } }
    .ed-barra { display: inline-flex; gap: 6px; margin-left: 4px; }
    .ed-lapiz-txt { opacity: 1; font: 500 12px 'DM Sans', sans-serif; margin-left: 8px; }
    .ed-mas-th { position: sticky; right: 0; min-width: 46px; text-align: center; background: #faf7f2; }
    .ed-mas { border: 1px solid #d8cfc2; background: #fff; border-radius: 50%; width: 24px; height: 24px; cursor: pointer; color: #7a7068; line-height: 1; font-size: 16px; padding: 0; }
    .ed-mas:hover { background: #efe9e1; color: #2b2622; }
    .ed-pop { position: fixed; z-index: 2147482000; width: 300px; max-height: min(70vh, 520px); display: flex; flex-direction: column; background: #fff; border: 1px solid #e6dfd5; border-radius: 12px; box-shadow: 0 10px 30px rgba(43,38,34,.18); font: 14px 'DM Sans', system-ui, sans-serif; color: #2b2622; }
    .ed-pop-q { margin: 10px 10px 6px; padding: 8px 10px; border: 1px solid #e6dfd5; border-radius: 8px; font: inherit; outline: none; }
    .ed-pop-q:focus { border-color: #8a5a3b; }
    .ed-pop-lista { overflow: auto; padding: 0 6px; flex: 1; }
    .ed-pop-tit { padding: 8px 8px 4px; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: #7a7068; }
    .ed-pop-fila { display: flex; align-items: center; gap: 6px; padding: 2px 4px; border-radius: 8px; }
    .ed-pop-fila:hover { background: #f6f3ee; }
    .ed-pop-fila label { flex: 1; display: flex; align-items: center; gap: 8px; padding: 5px 4px; cursor: pointer; min-width: 0; }
    .ed-pop-fila label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ed-pop-fila.apagada span { color: #7a7068; }
    .ed-pop-ed, .ed-pop-act { border: 0; background: none; cursor: pointer; color: #7a7068; border-radius: 6px; padding: 3px 7px; font: inherit; }
    .ed-pop-ed:hover, .ed-pop-act:hover { background: #efe9e1; color: #2b2622; }
    .ed-pop-vacio { padding: 12px; color: #7a7068; }
    .ed-pop-pie { border-top: 1px solid #eee6da; padding: 6px; }
    .ed-pop-nuevo { width: 100%; text-align: left; border: 0; background: none; cursor: pointer; padding: 8px 10px; border-radius: 8px; font: inherit; font-weight: 600; color: #8a5a3b; }
    .ed-pop-nuevo:hover { background: #f6f3ee; }`;
  document.head.appendChild(st);

  // ── El cajón ────────────────────────────────────────────

  function armar() {
    host = document.createElement('div');
    host.id = 'ed-host';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:none';
    raiz = host.attachShadow({ mode: 'open' });
    raiz.innerHTML = `
      <link rel="stylesheet" href="${PORTAL_URL}/css/admin.css?v=${VERSION}">
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; }
        .raiz { --fondo: #f6f3ee; --tinta: #2b2622; --suave: #7a7068; --borde: #e6dfd5; --blanco: #fff; --madera: #8a5a3b; --rojo: #b3261e; --verde: #2e7d5b; --radio: 14px;
                --sombra: 0 1px 2px rgba(43,38,34,.06), 0 6px 20px rgba(43,38,34,.06);
                position: fixed; inset: 0; font-family: 'DM Sans', system-ui, sans-serif; color: var(--tinta); font-size: 14px; -webkit-font-smoothing: antialiased; }
        .escudo { position: absolute; inset: 0; background: rgba(20,16,12,.38); }
        .cajon { position: absolute; top: 0; right: 0; bottom: 0; width: min(1120px, 100vw); background: var(--fondo); box-shadow: -12px 0 40px rgba(0,0,0,.22); display: flex; flex-direction: column; }
        .cajon-cab { display: flex; align-items: center; gap: 10px; padding: 12px 20px; background: var(--blanco); border-bottom: 1px solid var(--borde); }
        .cajon-cab b { font-family: 'DM Serif Display', serif; font-weight: 400; font-size: 20px; }
        .cajon-cab .esp { flex: 1; }
        .cajon-cab small { color: var(--suave); }
        .cerrar { border: 0; background: none; font-size: 18px; cursor: pointer; color: var(--suave); padding: 4px 8px; border-radius: 8px; }
        .cerrar:hover { background: #efe9e1; color: var(--tinta); }
        .cajon-cuerpo { flex: 1; overflow: auto; }
        .ajustes { padding: 16px 24px 48px; }
        .avatar { display: inline-grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; color: #fff; font-weight: 600; font-size: 13px; background: var(--madera); }
        .aviso { background: #fbf3e4; border: 1px solid #efd9a8; color: #6b4e0f; border-radius: 10px; padding: 10px 14px; margin: 0 0 14px; line-height: 1.5; }
        .carga { padding: 60px 20px; text-align: center; color: var(--suave); }
        @media (max-width: 760px) { .ajustes { padding: 12px 12px 40px; } }
      </style>
      <div class="raiz">
        <div class="escudo" id="escudo"></div>
        <aside class="cajon" role="dialog" aria-label="Ajustes">
          <header class="cajon-cab"><b>Ajustes</b><small>Se guarda al instante</small><span class="esp"></span><button class="cerrar" id="cerrar" title="Cerrar (Esc)">✕</button></header>
          <div class="cajon-cuerpo"><main class="ajustes">
            <nav id="tabs" class="tabs"></nav><div id="aviso" class="aviso" hidden></div>
            <section id="vista"><div class="carga">Abriendo ajustes…</div></section>
          </main></div>
        </aside>
        <div id="fx"></div>
      </div>`;
    document.body.appendChild(host);
    raiz.getElementById('escudo').addEventListener('mousedown', cerrar);
    raiz.getElementById('cerrar').addEventListener('click', cerrar);
  }

  function cargarCodigo() {
    if (window.PortalAjustes) return Promise.resolve();
    if (cargando) return cargando;
    cargando = new Promise((ok, mal) => {
      window.__PORTAL_EMB = { raiz, sb: V.sb, yo: V.yo, alCambiar, cerrar, listo: ok };
      const s = document.createElement('script');
      s.src = PORTAL_URL + '/js/admin.js?v=' + VERSION;
      s.onerror = () => { cargando = null; mal(new Error('No se pudo cargar el editor. Revisa el internet.')); };
      document.body.appendChild(s);
    });
    return cargando;
  }

  async function abrir(o) {
    if (!algo()) return;
    if (!host) armar();
    host.style.display = 'block';
    window.__edAbierto = true;
    try {
      await cargarCodigo();
      await window.PortalAjustes.abrir(o || {});
    } catch (e) {
      raiz.getElementById('vista').innerHTML = '<div class="carga">' + String(e.message || e).replace(/</g, '&lt;') + '</div>';
    }
  }

  function cerrar() {
    if (!host) return;
    host.style.display = 'none';
    window.__edAbierto = false;
    clearTimeout(esperaCambio);
    if (hayCambios) { hayCambios = false; refrescar(); }
  }

  // Lo que se cambia en el cajón se ve en la tabla de atrás
  let hayCambios = false;
  function alCambiar() { hayCambios = true; }
  function refrescar() {
    if (V.visible) V.cargar();
    if (typeof V.refrescarFicha === 'function') V.refrescarFicha();
  }

  // Esc cierra el cajón (si no hay un cuadro o paleta abierto dentro)
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !window.__edAbierto) return;
    if (raiz && raiz.querySelector('.modal, .paleta')) return;
    e.stopPropagation(); cerrar();
  }, true);

  // ── Lápices en la tabla (solo administradores) ──────────

  function lapiz(tipo, titulo, txt) {
    const b = document.createElement('button');
    b.className = 'ed-lapiz' + (txt ? ' ed-lapiz-txt' : '');
    b.dataset.ed = tipo;
    b.title = titulo;
    b.type = 'button';
    b.textContent = txt || '✎';
    return b;
  }

  function decorar() {
    if (!algo() || !V.raiz) return;
    // junto a cada estado (cabecera de grupo)
    for (const g of (tiene('estados') ? V.raiz.querySelectorAll('.pv-fila-grupo .pv-grupo-btn') : [])) {
      if (g.parentNode.querySelector('.ed-lapiz')) continue;
      g.after(lapiz('estados', 'Editar los estados (nombre, color, orden…)'));
    }
    // al final de los encabezados: ⊕ para crear un campo nuevo (como en ClickUp)
    const fila = V.raiz.querySelector('.pv-tabla thead tr');
    if (tiene('campos') && fila && !fila.querySelector('.ed-mas')) {
      const th = document.createElement('th');
      th.className = 'ed-mas-th';
      th.innerHTML = '<button type="button" class="ed-mas" data-ed="campos-lista" title="Campos: mostrar, editar o crear">⊕</button>';
      fila.appendChild(th);
    }
    // botones en la barra
    const barra = V.raiz.querySelector('.pv-barra');
    if (barra && !barra.querySelector('.ed-barra')) {
      const c = document.createElement('span');
      c.className = 'ed-barra';
      c.innerHTML = (esAdmin() ? '<button class="pv-btn-sec" data-ed="personas" title="Personas y permisos">👥 Personas</button>' : '')
        + (tiene('automatizaciones') ? '<button class="pv-btn-sec" data-ed="auto" title="Crear, editar y borrar automatizaciones">⚡ Automatizaciones</button>' : '')
        + (tiene('ajustes') ? '<button class="pv-btn-sec" data-ed="mas" title="Colores, feriados, plazos y más">⚙ Ajustes</button>' : '');
      const r = barra.querySelector('#pv-recargar');
      if (r) r.before(c); else barra.appendChild(c);
    }
  }

  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-ed], [data-fi="editar-estados"], [data-fi="editar-campos"]');
    if (!b || !algo()) return;
    const t = b.dataset.ed || (b.dataset.fi === 'editar-estados' ? 'estados' : 'campos');
    const necesita = t === 'estados' ? 'estados' : /^campo/.test(t) ? 'campos' : t === 'mas' ? 'ajustes' : t === 'auto' ? 'automatizaciones' : '';
    if (necesita ? !tiene(necesita) : !esAdmin()) return;
    e.preventDefault(); e.stopPropagation();
    if (t === 'estados') {
      const panel = b.closest('.fi-panel');                       // desde la ficha: los estados del tipo que se está viendo
      abrir({ tab: 'estados', aplica: panel && panel.querySelector('.fi-tipo').textContent === 'OP' ? 'op' : 'proyecto' });
    }
    else if (t === 'campo') abrir({ campo: b.dataset.k });            // clic en el nombre de un campo
    else if (t === 'campos-lista') listaCampos(b);                    // ⊕ del encabezado
    else if (t === 'campo-nuevo' || t === 'campos') abrir({ nuevo: 'campo' });
    else if (t === 'personas') abrir({ tab: 'personas' });
    else if (t === 'mas') abrir({ tab: 'mas' });
    else if (t === 'auto') abrir({ tab: 'auto' });
  }, true);

  // ⊕ del encabezado (como en ClickUp): lista de los campos con casilla para mostrar/ocultar la columna,
  // lápiz para editarlos, los desactivados para volver a activarlos, y "Crear campo nuevo".
  let pop = null, popFuera = null;
  function cerrarLista() {
    if (pop) { pop.remove(); pop = null; }
    if (popFuera) { document.removeEventListener('mousedown', popFuera, true); document.removeEventListener('keydown', popFuera, true); popFuera = null; }
  }
  async function listaCampos(ancla) {
    if (pop) { cerrarLista(); return; }
    const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const cols = (typeof PV_COLUMNAS !== 'undefined' ? PV_COLUMNAS : []).filter(c => V.campos.has(c.k));
    let apagados = [], q = '';
    pop = document.createElement('div');
    pop.className = 'ed-pop';
    pop.innerHTML = '<input type="search" class="ed-pop-q" placeholder="Buscar un campo…"><div class="ed-pop-lista"></div>'
      + '<div class="ed-pop-pie"><button type="button" class="ed-pop-nuevo">＋ Crear campo nuevo</button></div>';
    document.body.appendChild(pop);
    const r = ancla.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - pop.offsetHeight - 8)) + 'px';
    const lista = pop.querySelector('.ed-pop-lista');
    const pintar = () => {
      const f = q.trim().toLowerCase(), ok = t => !f || String(t).toLowerCase().includes(f);
      const a = cols.filter(c => ok(c.t)).map(c =>
        '<div class="ed-pop-fila"><label><input type="checkbox" data-col="' + esc(c.k) + '"' + (V.ui.ocultas.has(c.k) ? '' : ' checked') + '><span>' + esc(c.t) + '</span></label>'
        + '<button type="button" class="ed-pop-ed" data-k="' + esc(c.k) + '" title="Editar este campo">✎</button></div>').join('');
      const b = apagados.filter(c => ok(c.nombre)).map(c =>
        '<div class="ed-pop-fila apagada"><label><span>' + esc(c.nombre) + '</span></label>'
        + '<button type="button" class="ed-pop-act" data-k="' + esc(c.clave) + '" title="Volver a activar este campo">Activar</button></div>').join('');
      lista.innerHTML = (a || (b ? '' : '<div class="ed-pop-vacio">Ningún campo</div>')) + (b ? '<div class="ed-pop-tit">Desactivados</div>' + b : '');
    };
    pintar();
    pop.querySelector('.ed-pop-q').addEventListener('input', e => { q = e.target.value; pintar(); });
    pop.querySelector('.ed-pop-q').focus();
    lista.addEventListener('change', e => {
      const k = e.target.dataset && e.target.dataset.col;
      if (!k) return;
      if (e.target.checked) V.ui.ocultas.delete(k); else V.ui.ocultas.add(k);
      V._guardarUI(); V.dibujar();
    });
    lista.addEventListener('click', async e => {
      const ed = e.target.closest('.ed-pop-ed'), act = e.target.closest('.ed-pop-act');
      if (ed) { cerrarLista(); abrir({ campo: ed.dataset.k }); }
      else if (act) {
        const x = await V.sb.from('campos').update({ activo: true }).eq('clave', act.dataset.k);
        if (x.error) { if (V.ed) V.ed.aviso(x.error.message, true); return; }
        cerrarLista();
        if (V.ed) V.ed.aviso('Campo activado');
        refrescar();
      }
    });
    pop.querySelector('.ed-pop-nuevo').addEventListener('click', () => { cerrarLista(); abrir({ nuevo: 'campo' }); });
    popFuera = e => {
      if (e.type === 'keydown') { if (e.key === 'Escape') { e.stopPropagation(); cerrarLista(); } return; }
      if (pop && !pop.contains(e.target) && !(e.target.closest && e.target.closest('.ed-mas'))) cerrarLista();
    };
    setTimeout(() => { if (popFuera) { document.addEventListener('mousedown', popFuera, true); document.addEventListener('keydown', popFuera, true); } }, 0);
    // los desactivados se leen aparte (la tabla no los trae)
    try {
      const d = await V.sb.from('campos').select('clave,nombre').eq('activo', false).order('nombre');
      if (!d.error && pop) { apagados = d.data || []; pintar(); }
    } catch (_) { /* sin la lista de desactivados */ }
  }

  // Clic en el nombre de una columna de campo personalizado: menú para ordenar, editar el campo u ocultar la columna
  document.addEventListener('click', e => {
    const th = e.target.closest && e.target.closest('th .pv-th[data-orden]');
    if (!th || !tiene('campos') || !V.ed || !V.raiz || !V.raiz.contains(th)) return;
    const k = th.dataset.orden;
    if (!V.campos.has(k)) return;                                     // las columnas fijas siguen ordenando con un clic
    e.preventDefault(); e.stopPropagation();
    V.ed.menu(th, [
      { v: 'asc', h: '▲ Ordenar de menor a mayor' },
      { v: 'desc', h: '▼ Ordenar de mayor a menor' },
      { v: 'editar', h: '✎ Editar este campo…' },
      { v: 'fijar', h: V._fijas().includes(k) ? '📌 Soltar columna' : '📌 Fijar columna' },
      { v: 'ocultar', h: '🙈 Ocultar columna' },
    ], v => {
      if (v === 'asc' || v === 'desc') { V.ui.orden = { k, dir: v === 'asc' ? 1 : -1, manual: true }; V._guardarUI(); V.dibujar(); }
      else if (v === 'fijar') { V._alternarFija(k); V._guardarUI(); V.dibujar(); }
      else if (v === 'editar') abrir({ campo: k });
      else if (v === 'ocultar') { V.ui.ocultas.add(k); V._guardarUI(); V.dibujar(); }
    });
  }, true);

  const dibujarOriginal = V.dibujar;
  V.dibujar = function () {
    const r = dibujarOriginal.apply(this, arguments);
    try { decorar(); } catch (e) { console.warn('edicion:', e); }
    return r;
  };

  V.editarAjustes = abrir;
})();

// ─────────────────────────────────────────────────────────────
// Cambios en vivo: cuando alguien cambia un ítem del portal, la tabla se
// refresca sola en un par de segundos (Supabase Realtime), sin esperar el
// refresco de cada 5 minutos ni tocar ↻. También refresca al volver a la
// pestaña si pasó un rato. Necesita 21_cambios_en_vivo.sql; sin él no pasa
// nada malo: la tabla sigue refrescándose como antes.
//
// Mientras el portal no sea oficial solo se escuchan los ítems creados en el
// portal (los de ClickUp cambian en bloque con la copia de cada 5 minutos y
// gastarían mensajes). Al pasar a oficial (config.portal_oficial) se escucha todo.
//
// Avisa a otras partes de la página (Planta) con el evento "pv-cambio".
// ─────────────────────────────────────────────────────────────
(function () {
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
  if (!V || typeof V.cargar !== 'function' || window.PV_SIN_VIVO) return;

  let canal = null, espera = null, ultimaCarga = 0, ultimoToque = 0, intentos = 0;

  // Se anota cuándo fue la última lectura (para el refresco al volver a la pestaña)
  let pendiente = false;                        // llegó un cambio mientras la pestaña estaba oculta
  const cargarOriginal = V.cargar;
  V.cargar = function () { ultimaCarga = Date.now(); pendiente = false; return cargarOriginal.apply(this, arguments); };

  // Al volver a la pestaña (en Planta, al tocar "Bitácora") no se dibujan los datos viejos:
  // si hubo cambios mientras estaba oculta, o los datos tienen más de 10 s, se vuelve a leer
  const mostrarOriginal = V.mostrar;
  if (typeof mostrarOriginal === 'function') {
    V.mostrar = async function () {
      const r = await mostrarOriginal.apply(this, arguments);
      if (this.datos && this.yo && !this.cargando && (pendiente || Date.now() - ultimaCarga > 10000)) this.cargar();
      return r;
    };
  }

  // Si la persona está escribiendo o tocando algo, no se le redibuja la tabla encima
  ['pointerdown', 'keydown', 'input'].forEach(function (ev) {
    document.addEventListener(ev, function () { ultimoToque = Date.now(); }, true);
  });

  function ocupada() {
    const a = document.activeElement;
    const escribiendo = a && V.raiz && V.raiz.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
    return escribiendo || (Date.now() - ultimoToque < 2000);
  }

  function refrescar() {
    clearTimeout(espera);
    const falta = Math.max(700, 5000 - (Date.now() - ultimaCarga));   // como mucho una lectura cada 5 s, aunque lleguen muchos cambios juntos
    espera = setTimeout(function intentar() {
      if (!V.visible || document.hidden || !V.yo) { pendiente = true; return; }
      if (ocupada()) { espera = setTimeout(intentar, 2500); return; }
      V.cargar();
    }, falta);
  }

  async function conectar() {
    if (canal || !V.sb || !V.session) return false;   // no hace falta haber abierto la bitácora: Planta también escucha
    let filtro = 'origen=eq.portal';
    try {
      const r = await V.sb.from('config').select('valor').eq('clave', 'portal_oficial').maybeSingle();
      if (r.data && (r.data.valor === true || r.data.valor === 'true')) filtro = null;
    } catch (e) { /* se queda con el filtro */ }
    const cfg = { event: '*', schema: 'portal', table: 'items' };
    if (filtro) cfg.filter = filtro;
    const nombre = 'vivo-items-' + ((window.PV_CONFIG && PV_CONFIG.bitacora) || 'x');
    canal = V.sb.channel(nombre)
      .on('postgres_changes', cfg, function () {
        window.dispatchEvent(new CustomEvent('pv-cambio'));
        refrescar();
      })
      .subscribe(function (estado) {
        V.vivo = estado;                        // SUBSCRIBED = conectado
        if (estado === 'CHANNEL_ERROR' || estado === 'TIMED_OUT') console.warn('[en vivo] ' + estado + ': la tabla sigue refrescándose cada 5 min. ¿Se corrió 21_cambios_en_vivo.sql?');
      });
    return true;
  }

  // Espera a que la persona haya entrado, y conecta una sola vez
  const reloj = setInterval(function () {
    intentos++;
    if (canal || intentos > 600) { clearInterval(reloj); return; }
    conectar().catch(function () { /* se reintenta */ });
  }, 2000);

  // Al volver a la pestaña después de un rato, se lee de nuevo
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && V.visible && V.yo && Date.now() - ultimaCarga > 20000) refrescar();
  });
})();
