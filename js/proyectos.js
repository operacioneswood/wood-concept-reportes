// ─────────────────────────────────────────────────────────────
// js/proyectos.js — Pestaña "Proyectos" (la vista principal de Diseño)
//
// Igual a la vista Proyectos de ClickUp, pero leyendo la base del portal:
//   - proyectos agrupados por estado, con cuántos hay en cada grupo
//   - cada proyecto se abre para ver sus OPs debajo
//   - las mismas columnas, búsqueda (también en los campos) y modo "Yo"
//   - avance del proyecto y cuántas OPs hay en cada estado
//
// Por ahora es de SOLO LECTURA: mientras ClickUp sea el sistema oficial,
// los cambios se hacen allá y llegan aquí en la copia de cada 5 minutos.
//
// Necesita: supabase-js (CDN) y que la persona entre con su cuenta.
// No usa nada del resto de la app, salvo el botón y la pantalla del menú.
// ─────────────────────────────────────────────────────────────

const PV_CONFIG = {
  supabaseUrl: 'https://uldbmnvstmeukkqdunnz.supabase.co',
  supabaseKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVsZGJtbnZzdG1ldWtrcWR1bm56Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE4NzY2MDEsImV4cCI6MjA5NzQ1MjYwMX0.SvaLILKDyO-c9Hl4OQktBjQYysvMkK9wRsh-JxiNPmo',
  portalUrl:   'https://wood-concept-bitacoras.vercel.app',
  bitacora:    window.PV_BITACORA || 'diseno',           // ventas.html pone 'ventas' antes de cargar este archivo
  nombreBitacora: window.PV_NOMBRE || 'Diseño',
  sufijo:      (window.PV_BITACORA && window.PV_BITACORA !== 'diseno') ? '-' + window.PV_BITACORA : '',   // para no mezclar lo guardado en el navegador entre bitácoras
  zona:        'America/Panama',
  refrescarMs: 5 * 60 * 1000,
};

// Columnas, en el orden de la vista de ClickUp
const PV_COLUMNAS = [
  { k: 'estado',                         t: 'Estado',                      tipo: 'estado' },
  { k: 'prioridad',                      t: 'Prioridad',                   tipo: 'prioridad' },
  { k: 'no_op',                          t: 'NO. OP',                      tipo: 'texto' },
  { k: 'asignados',                      t: 'Asignados',                   tipo: 'asignados' },
  { k: 'fecha_limite',                   t: 'Fecha límite',                tipo: 'nativo-fecha' },
  { k: 'entrega_estimada',               t: 'ENTREGA ESTIMADA',            tipo: 'fecha' },
  { k: 'cierre_de_venta',                t: 'CIERRE DE VENTA',             tipo: 'fecha' },
  { k: 'asignado_a_disenador',           t: 'ASIGNADO A DISEÑADOR',        tipo: 'fecha' },
  { k: 'fecha_de_levantamiento',         t: 'FECHA DE LEVANTAMIENTO',      tipo: 'fecha' },
  { k: 'envio_de_checklist',             t: 'ENVÍO DE CHECKLIST',          tipo: 'fecha' },
  { k: 'respuesta_de_checklist',         t: 'RESPUESTA DE CHECKLIST',      tipo: 'fecha' },
  { k: 'fecha_inicio',                   t: 'Fecha de inicio',             tipo: 'nativo-fecha' },
  { k: 'fin_de_dibujo_de_aprobacion',    t: 'FIN DE DIBUJO DE APROBACIÓN', tipo: 'fecha' },
  { k: 'envio_a_aprobacion',             t: 'ENVÍO A APROBACIÓN',          tipo: 'fecha' },
  { k: 'aprobado',                       t: 'APROBADO',                    tipo: 'fecha' },
  { k: 'no_de_correcciones',             t: 'NO. DE CORRECCIONES',         tipo: 'numero' },
  { k: 'envio_a_fabrica',                t: 'ENVÍO A FÁBRICA',             tipo: 'fecha' },
  { k: 'inicio_reproceso',               t: 'Inicio Reproceso',            tipo: 'fecha' },
  { k: 'causa_reproceso',                t: 'Causa Reproceso',             tipo: 'desplegable' },
  { k: 'fin_reproceso',                  t: 'Fin Reproceso',               tipo: 'fecha' },
  { k: 'plano_de_produccion',            t: 'PLANO DE PRODUCCION',         tipo: 'adjunto' },
  { k: 'acabado',                        t: 'ACABADO',                     tipo: 'texto' },
  { k: 'comentarios',                    t: 'Comentarios',                 tipo: 'comentarios' },
  { k: 'creado_en',                      t: 'Fecha de creación',           tipo: 'nativo-fecha' },
  { k: 'dias',                           t: 'Días',                        tipo: 'numero' },
  { k: 'nivel',                          t: 'Nivel',                       tipo: 'numero' },
];

const PV_PRIORIDAD = {
  urgente: { t: 'Urgente', c: '#f50000', o: 1 },
  alta:    { t: 'Alta',    c: '#f8ae00', o: 2 },
  normal:  { t: 'Normal',  c: '#6fddff', o: 3 },
  baja:    { t: 'Baja',    c: '#b5bcc2', o: 4 },
};

const VistaProyectos = {
  sb: null,
  session: null,
  yo: null,            // fila de portal.usuarios
  nivel: null,         // 'ver' | 'editar' | null
  datos: null,         // { proyectos, ops, hora }
  estados: { proyecto: new Map(), op: new Map() },
  campos: new Map(),
  usuarios: new Map(),
  opsDe: new Map(),    // proyecto_id -> [ops]
  cargando: false,
  visible: false,
  _timer: null,
  ui: null,

  // ── Arranque ─────────────────────────────────────────────

  init() {
    this.ui = this._leerUI();
    this.raiz = document.getElementById('pv-body');
    const btn = document.querySelector('.nav-btn[data-screen="proyectos"]');
    if (!this.raiz || !btn) return;

    if (typeof supabase === 'undefined') {
      this.raiz.innerHTML = this._aviso('No se pudo cargar la conexión con el portal. Revisa el internet y recarga la página.', 'error');
      return;
    }

    this.sb = supabase.createClient(PV_CONFIG.supabaseUrl, PV_CONFIG.supabaseKey, {
      db: { schema: 'portal' },
      auth: Object.assign({ persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
        window.PV_STORAGE_KEY ? { storageKey: window.PV_STORAGE_KEY } : {}),   // Planta pone su propia llave: allá ya hay otro cliente del mismo proyecto
    });

    // El menú de la app ya cambia de pantalla; aquí solo se dibuja.
    btn.addEventListener('click', () => this.mostrar());
    document.querySelectorAll('.nav-btn').forEach(b => {
      if (b !== btn) b.addEventListener('click', () => { this.visible = false; });
    });

    this.sb.auth.onAuthStateChange((evento, session) => {
      this.session = session;
      if (evento === 'SIGNED_IN' && sessionStorage.getItem('pv-abrir')) {
        sessionStorage.removeItem('pv-abrir');
        btn.click();
      } else if (evento === 'SIGNED_OUT') {
        this.yo = null; this.datos = null;
        if (this.visible) this.mostrar();
      }
    });

    // Volviendo de Google: abrir la pestaña directo
    if (sessionStorage.getItem('pv-abrir') && /[?&]code=/.test(location.search)) {
      setTimeout(() => { if (!this.visible) btn.click(); }, 300);
    }
    if (/[?&](error|error_description)=/.test(location.search)) {
      sessionStorage.removeItem('pv-abrir');
      const p = new URLSearchParams(location.search);
      this._errorEntrar = p.get('error_description') || p.get('error');
      history.replaceState(null, '', location.pathname);
      setTimeout(() => btn.click(), 300);
    }

    // Se actualiza sola mientras la pestaña está abierta
    this._timer = setInterval(() => {
      if (this.visible && !document.hidden && this.yo) this.cargar();
    }, PV_CONFIG.refrescarMs);
  },

  async mostrar() {
    const entra = !this.visible;
    this.visible = true;
    const { data } = await this.sb.auth.getSession();
    this.session = data.session;
    if (!this.session) return this._pantallaEntrar();

    if (!this.yo) {
      this.raiz.innerHTML = this._cargandoHTML('Revisando tu acceso…');
      const ok = await this._cargarUsuario();
      if (!ok) return;
    }
    // Cada vez que se entra, la vista arranca igual (ver _vEstandar en vistas.js)
    let predeterminada = null;
    if (entra && this._vEstandar) {
      const habiaCerrados = !!(this.ui && this.ui.cerrados);
      predeterminada = this._vEstandar();
      if (habiaCerrados) this.datos = null;           // hay que volver a leer sin los cerrados
      window.scrollTo(0, 0);
    }
    if (!this.datos) {
      this.raiz.innerHTML = this._cargandoHTML('Cargando proyectos…');
      await this.cargar();
    } else {
      this.dibujar();
      if (entra) { const w = this.raiz.querySelector('.pv-tabla-wrap'); if (w) { w.scrollLeft = 0; w.scrollTop = 0; } }   // arranca arriba, sin vaciar la pantalla (evita el salto)
    }
    if (predeterminada) await this._vIr(predeterminada);
  },

  // ── Entrar ───────────────────────────────────────────────

  _pantallaEntrar() {
    let error = '';
    if (this._errorEntrar) {
      error = /database error/i.test(this._errorEntrar)
        ? 'Esa cuenta no tiene permiso para entrar al portal. Usa tu correo @woodconcept.net, o pide a un administrador que te invite.'
        : 'No se pudo entrar: ' + this._errorEntrar;
      this._errorEntrar = null;
    }
    this.raiz.innerHTML = `
      <div class="pv-entrar">
        <div class="pv-entrar-icono">📐</div>
        <h2>Proyectos</h2>
        <p>Esta pestaña lee los proyectos del portal de Wood Concept. Entra con tu cuenta para verlos.</p>
        ${error ? this._aviso(this._esc(error), 'error') : ''}
        <button class="pv-btn-google" id="pv-entrar">
          <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
          Entrar con Google
        </button>
        <p class="pv-nota">Usa tu correo <strong>@woodconcept.net</strong>. Solo se pide una vez en este navegador.</p>
      </div>`;
    document.getElementById('pv-entrar').addEventListener('click', async () => {
      sessionStorage.setItem('pv-abrir', '1');
      const { error } = await this.sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } },
      });
      if (error) {
        sessionStorage.removeItem('pv-abrir');
        this.raiz.querySelector('.pv-entrar').insertAdjacentHTML('beforeend', this._aviso('No se pudo abrir Google: ' + this._esc(error.message), 'error'));
      }
    });
  },

  async _salir() {
    await this.sb.auth.signOut();
    this.yo = null; this.datos = null;
    this._pantallaEntrar();
  },

  async _cargarUsuario() {
    const { data: yo, error } = await this.sb.from('usuarios')
      .select('*')
      .eq('auth_id', this.session.user.id).maybeSingle();
    if (error || !yo) {
      this.raiz.innerHTML = this._sinAcceso(error
        ? 'No se pudo revisar tu usuario: ' + this._esc(error.message)
        : 'Tu cuenta entró, pero tu usuario está desactivado o no está registrado en el portal. Pídele acceso a un administrador.');
      return false;
    }
    let nivel = yo.es_admin ? 'editar' : null;
    if (!nivel) {
      const { data: ub } = await this.sb.from('usuario_bitacoras')
        .select('nivel').eq('usuario_id', yo.id).eq('bitacora', PV_CONFIG.bitacora).maybeSingle();
      nivel = ub ? ub.nivel : null;
    }
    if (!nivel) {
      this.raiz.innerHTML = this._sinAcceso(`<strong>${this._esc(yo.email)}</strong> no tiene acceso a la bitácora de ${PV_CONFIG.nombreBitacora}. Pídele acceso a un administrador del portal.`);
      return false;
    }
    this.yo = yo;
    this.nivel = nivel;
    return true;
  },

  _sinAcceso(texto) {
    return `<div class="pv-entrar">
      <div class="pv-entrar-icono">🔒</div>
      <h2>Sin acceso</h2>
      ${this._aviso(texto, 'error')}
      <button class="pv-btn" id="pv-otra">Entrar con otra cuenta</button>
    </div>${this._bindLuego(() => document.getElementById('pv-otra')?.addEventListener('click', () => this._salir()))}`;
  },

  // ── Datos ────────────────────────────────────────────────

  async cargar() {
    // si una lectura anterior se quedó colgada (red caída a medias), a los 40 s se deja volver a intentar
    if (this.cargando && Date.now() - (this._cargandoDesde || 0) < 40000) return;
    this.cargando = true;
    this._cargandoDesde = Date.now();
    try {
      const [rv, re, rc, ru] = await Promise.race([
        new Promise((_, no) => setTimeout(() => no(new Error('timeout: la base tardó demasiado en responder')), 30000)),
        Promise.all([
        this.sb.rpc('vista_proyectos', { p_con_cerrados: !!this.ui.cerrados }),
        this.estados.op.size ? { data: null } : this.sb.from('estados').select('aplica, clave, nombre, color, orden, tipo, etapa'),
        this.campos.size     ? { data: null } : this.sb.from('campos').select('clave, nombre, tipo, opciones'),
        this.sb.from('usuarios').select('id, nombre, iniciales, color, activo'),
        ]),
      ]);
      const err = rv.error || re.error || rc.error || ru.error;
      if (err) throw err;

      if (re.data) re.data.forEach(e => this.estados[e.aplica].set(e.clave, e));
      if (rc.data) rc.data.forEach(c => this.campos.set(c.clave, c));
      this.usuarios = new Map((ru.data || []).map(u => [u.id, u]));

      const sinHora = (k, v) => (k === 'hora' ? undefined : v);
      const antes = this.datos ? JSON.stringify(this.datos, sinHora) : null;   // para no redibujar si nada cambió
      this.datos = rv.data || { proyectos: [], ops: [] };
      if (window.CamposPrivados) await window.CamposPrivados.mezclarVista(this.datos);
      this.opsDe = new Map();
      for (const o of this.datos.ops) {
        if (!this.opsDe.has(o.padre_id)) this.opsDe.set(o.padre_id, []);
        this.opsDe.get(o.padre_id).push(o);
      }
      this._igual = antes !== null && antes === JSON.stringify(this.datos, sinHora);
      this._error = null;
      this._fallos = 0;
    } catch (e) {
      console.error(e);
      const msg = e.message || String(e);
      // un tropiezo momentáneo de la base (tiempo agotado / red) se reintenta solo, hasta 2 veces
      if ((this._reint = (this._reint || 0) + 1) <= 2 && /timeout|canceling|fetch|network|Failed/i.test(msg)) {
        await new Promise(r => setTimeout(r, 1500 * this._reint));
        this.cargando = false;
        return await this.cargar();
      }
      // si ya hay datos en pantalla, un fallo suelto no se muestra ni redibuja: se conservan los datos y se reintenta en el próximo ciclo
      this._fallos = (this._fallos || 0) + 1;
      if (this.datos && this._fallos < 3) { this._error = null; this._igual = true; } else this._error = msg;
    } finally {
      this.cargando = false;
    }
    this._reint = 0;
    if (this.visible) {
      if (this._igual && this.datos) {
        // nada cambió: no se redibuja (evita el salto de pantalla); solo se actualiza la hora
        try {
          const s = this.raiz.querySelector('.pv-sub');
          const h = this.datos.hora ? this._hora(this.datos.hora) : '';
          if (s && s.firstChild && s.firstChild.nodeType === 3 && h) s.firstChild.nodeValue = s.firstChild.nodeValue.replace(/actualizado a las [\s\S]*?(\n\s*)$/, 'actualizado a las ' + h + '$1');
        } catch (e) { /* nada */ }
      } else this.dibujar();
    }
    this._igual = false;
  },

  // ── Estado de la vista (se guarda en este navegador) ─────

  _leerUI() {
    let u = {};
    try { u = JSON.parse(localStorage.getItem('pv-ui' + PV_CONFIG.sufijo) || '{}'); } catch (e) { u = {}; }
    return {
      buscar:    '',
      yo:        !!u.yo,
      cerrados:  !!u.cerrados,
      orden:     u.orden || window.PV_ORDEN_INICIAL || { k: 'nombre', dir: 1 },
      grupos:    u.grupos || window.PV_GRUPOS_INICIAL || { 'proyecto terminado': true },   // true = contraído (fabrica.html deja contraídos los suyos la primera vez)
      abiertos:  new Set(u.abiertos || []),                    // proyectos abiertos
      filtros:   Array.isArray(u.filtros) ? u.filtros : [],               // filtros del panel (filtros.js)
      ocultas:   new Set(u.ocultas || window.PV_OCULTAS_INICIAL || []),   // columnas ocultas (ventas.html deja solo las suyas la primera vez)
    };
  },

  _guardarUI() {
    const u = this.ui;
    localStorage.setItem('pv-ui' + PV_CONFIG.sufijo, JSON.stringify({
      yo: u.yo, cerrados: u.cerrados, orden: u.orden, grupos: u.grupos,
      abiertos: [...u.abiertos].slice(-300), ocultas: [...u.ocultas],
      filtros: (u.filtros || []).filter(f => f && f.campo),
    }));
  },

  // ── Dibujar ──────────────────────────────────────────────

  dibujar() {
    if (!this.datos && this._error) {
      this.raiz.innerHTML = this._aviso('No se pudieron cargar los proyectos: ' + this._esc(this._error), 'error')
        + `<button class="pv-btn" id="pv-reintentar">Reintentar</button>`;
      document.getElementById('pv-reintentar').onclick = () => this.cargar();
      return;
    }
    if (!this.datos) return;

    const cols = this._columnasVisibles();
    const grupos = this._agrupar();
    const total = grupos.reduce((s, g) => s + g.filas.length, 0);
    const scroll = this.raiz.querySelector('.pv-tabla-wrap');
    const pos = scroll ? { x: scroll.scrollLeft, y: scroll.scrollTop } : null;
    const paginaY = window.scrollY;

    // Ancla: la fila que se está mirando (o la que se tocó) se queda donde estaba aunque cambie lo de arriba
    let ancla = null;
    try {
      const w0 = this.raiz.querySelector('.pv-tabla-wrap');
      if (w0) {
        const wr = w0.getBoundingClientRect();
        const filas0 = [...w0.querySelectorAll('tr.pv-fila')];
        let f0 = this._anclaId ? filas0.find(r => r.dataset.id === this._anclaId) : null;
        if (!f0) f0 = filas0.find(r => { const b = r.getBoundingClientRect(); return b.top >= Math.max(wr.top, 0) + 36 && b.top < window.innerHeight; });
        if (f0) ancla = { id: f0.dataset.id, top: f0.getBoundingClientRect().top };
      }
    } catch (e) { ancla = null; }
    this._anclaId = null;

    const hora = this.datos.hora ? this._hora(this.datos.hora) : '';
    this.raiz.innerHTML = `
      <div class="pv-encabezado">
        <div>
          <h1 class="pv-titulo">Proyectos</h1>
          <div class="pv-sub">${total} proyecto${total !== 1 ? 's' : ''} · actualizado a las ${hora}
            <span class="pv-chip-lectura" title="${this.nivel === 'editar' ? 'Lo que cambies aquí también se escribe en ClickUp, y lo que cambie en ClickUp llega aquí en unos minutos. Borrar se hace en ClickUp.' : 'Los cambios llegan desde ClickUp en unos minutos.'}">${this.nivel === 'editar' ? 'Conectada con ClickUp' : 'Solo lectura · copia de ClickUp'}</span>
          </div>
        </div>
        <div class="pv-usuario">
          <span class="pv-avatar" style="background:${this._esc(this.yo.color || '#8a5a3b')}">${this._esc(this.yo.iniciales || '?')}</span>
          <span class="pv-usuario-nombre">${this._esc(this.yo.nombre)}</span>
          <button class="pv-link" id="pv-salir" title="Salir y entrar con otra cuenta">Cambiar</button>
        </div>
      </div>

      <div class="pv-barra">
        <input type="search" id="pv-buscar" class="pv-buscar" enterkeyhint="search" placeholder="Buscar en nombre, descripción y campos…" value="${this._esc(this.ui.buscar)}">
        <button class="pv-toggle ${this.ui.yo ? 'on' : ''}" id="pv-yo" title="Solo lo asignado a ti">👤 Yo</button>
        <button class="pv-toggle ${this.ui.cerrados ? 'on' : ''}" id="pv-cerrados" title="Incluir proyectos terminados y OPs completadas">Mostrar cerrados</button>
        <span class="pv-espacio"></span>
        <div class="pv-menu-cols">
          <button class="pv-btn-sec" id="pv-cols-btn">Columnas ▾</button>
          <div class="pv-cols" id="pv-cols" hidden>
            <div class="pv-cols-acc"><button type="button" data-cols="ninguna">Quitar todas</button><button type="button" data-cols="todas">Marcar todas</button></div>
            ${PV_COLUMNAS.map(c => `<label><input type="checkbox" data-col="${c.k}" ${this.ui.ocultas.has(c.k) ? '' : 'checked'}> ${this._esc(c.t)}${this._pinHTML(c)}</label>`).join('')}
          </div>
        </div>
        <button class="pv-btn-sec" id="pv-recargar" title="Volver a leer ahora">↻</button>
      </div>
      ${this._error ? this._aviso('La última actualización falló: ' + this._esc(this._error) + '. Se muestran los datos anteriores.', 'error') : ''}

      <div class="pv-tabla-wrap">
        <table class="pv-tabla">
          <thead><tr>
            <th class="pv-col-nombre">${this._th({ k: 'nombre', t: 'Nombre' })}</th>
            ${cols.map(c => `<th class="pv-col-${c.tipo}" data-col="${c.k}"><span class="pv-th-caja">${this._th(c)}${this._pinHTML(c)}</span></th>`).join('')}
          </tr></thead>
          ${grupos.map(g => this._grupoHTML(g, cols)).join('')}
        </table>
        ${total === 0 ? `<div class="pv-vacio">${this.ui.buscar || this.ui.yo ? 'Nada coincide con la búsqueda.' : 'No hay proyectos.'}</div>` : ''}
      </div>`;

    if (pos) {
      const w = this.raiz.querySelector('.pv-tabla-wrap');
      w.scrollLeft = pos.x; w.scrollTop = pos.y;
    }
    if (window.scrollY !== paginaY) window.scrollTo(0, paginaY);   // la página no salta al redibujar
    this._eventos();
    this._pegarFijas();

    try {
      const w = this.raiz.querySelector('.pv-tabla-wrap');
      if (w && ancla) {
        // Otros módulos (vistas, filtros…) añaden sus barras justo después de dibujar: se corrige cuando ya
        // están puestas, antes de que el navegador pinte, para que no se vea ningún salto
        const acomodar = () => {
          const w2 = this.raiz.querySelector('.pv-tabla-wrap');
          const fila = w2 && [...w2.querySelectorAll('tr.pv-fila')].find(r => r.dataset.id === ancla.id);
          if (!fila) return;
          let d = fila.getBoundingClientRect().top - ancla.top;
          if (Math.abs(d) > 1) { w2.scrollTop += d; d = fila.getBoundingClientRect().top - ancla.top; }
          if (Math.abs(d) > 1) window.scrollBy(0, d);
        };
        requestAnimationFrame(acomodar);
        setTimeout(acomodar, 150);
      }
      if (w && this._entran) {      // las OPs recién abiertas aparecen suavemente
        let f = [...w.querySelectorAll('tr.pv-fila')].find(r => r.dataset.id === this._entran);
        while (f && (f = f.nextElementSibling) && f.classList.contains('pv-op')) f.classList.add('pv-entra');
      }
    } catch (e) { /* nada */ }
    this._entran = null;
  },

  // ── Columnas fijadas: se quedan junto al nombre al deslizar (preferencia de este equipo) ──

  _fijas() {
    if (!this._fijasMem) {
      let v = [];
      try { v = JSON.parse(localStorage.getItem('pv-fijas' + PV_CONFIG.sufijo) || '[]'); } catch (e) { v = []; }
      this._fijasMem = Array.isArray(v) ? v : [];
    }
    return this._fijasMem;
  },

  _alternarFija(k) {
    const f = this._fijas(), i = f.indexOf(k);
    if (i >= 0) f.splice(i, 1);
    else { f.push(k); this.ui.ocultas.delete(k); this._fijaNueva = k; }
    try { localStorage.setItem('pv-fijas' + PV_CONFIG.sufijo, JSON.stringify(f)); } catch (e) { /* sin espacio */ }
  },

  // Las visibles, con las fijadas primero (en el orden en que se fijaron)
  _columnasVisibles() {
    const vis = PV_COLUMNAS.filter(c => !this.ui.ocultas.has(c.k));
    const f = this._fijas();
    return f.map(k => vis.find(c => c.k === k)).filter(Boolean).concat(vis.filter(c => !f.includes(c.k)));
  },

  _pinHTML(c) {
    const on = this._fijas().includes(c.k);
    const t = on ? 'Soltar columna' : 'Fijar columna (se queda junto al nombre)';
    return '<button type="button" class="pv-pin' + (on ? ' on' : '') + '" data-fijar="' + this._esc(c.k) + '" title="' + t + '" aria-label="' + t + ': ' + this._esc(c.t) + '" aria-pressed="' + on + '">'
      + '<svg viewBox="0 0 16 16" width="12" height="12" fill="' + (on ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2h5l-.7 4.2 2.2 2.3H4l2.2-2.3z"/><path d="M8 8.5V14"/></svg></button>';
  },

  _pegarFijas() {
    if (this._fijasObs) { this._fijasObs.disconnect(); this._fijasObs = null; }
    const w = this.raiz && this.raiz.querySelector('.pv-tabla-wrap');
    if (!w) return;
    this._colocarFijas(w);
    if (!this._fijas().length || !window.ResizeObserver) return;
    // los anchos cambian al cargar fuentes, girar el celular, etc.
    this._fijasObs = new ResizeObserver(() => requestAnimationFrame(() => this._colocarFijas(w)));
    [w, ...w.querySelectorAll('thead th')].forEach(el => this._fijasObs.observe(el));
  },

  _colocarFijas(w) {
    const tabla = w.querySelector('.pv-tabla');
    if (!tabla || !w.isConnected) return;
    tabla.querySelectorAll('.pv-fija').forEach(el => { el.classList.remove('pv-fija', 'pv-fija-ultima'); el.style.left = ''; });
    const ths = [...tabla.querySelectorAll('thead th[data-col]')];
    const fijas = this._fijas().map(k => ths.find(th => th.dataset.col === k)).filter(Boolean);
    tabla.classList.toggle('pv-con-fijas', !!fijas.length);
    const nom = tabla.querySelector('thead th.pv-col-nombre');
    if (!fijas.length || !nom || !nom.offsetWidth) return;
    const celdas = k => tabla.querySelectorAll('[data-col="' + CSS.escape(k) + '"]');
    let x = nom.offsetWidth, ultima = null;
    for (const th of fijas) {
      const els = celdas(th.dataset.col);
      els.forEach(el => el.classList.add('pv-fija'));   // fija = más angosta: se mide ya así
      if (x + th.offsetWidth > w.clientWidth - 60) { els.forEach(el => el.classList.remove('pv-fija')); break; }   // siempre queda algo para deslizar
      ultima = th.dataset.col;
      els.forEach(el => { el.style.left = x + 'px'; });
      x += th.offsetWidth;
    }
    if (ultima) celdas(ultima).forEach(el => el.classList.add('pv-fija-ultima'));
    if (this._fijaNueva) {
      const th = fijas.find(t => t.dataset.col === this._fijaNueva);
      this._fijaNueva = null;
      if (th && !th.classList.contains('pv-fija') && this._toast) this._toast('No cabe fija en esta pantalla: suelta otra columna primero.', true);
    }
  },

  _th(c) {
    const o = this.ui.orden;
    const flecha = o.k === c.k ? (o.dir > 0 ? ' ▲' : ' ▼') : '';
    return `<button class="pv-th" data-orden="${c.k}">${this._esc(c.t)}${flecha}</button>`;
  },

  _grupoHTML(g, cols) {
    const contraido = !!this.ui.grupos[g.clave];
    const e = g.estado || { nombre: g.clave.toUpperCase(), color: '#87909e' };
    let html = `<tbody class="pv-grupo">
      <tr class="pv-fila-grupo"><td colspan="${cols.length + 1}">
        <button class="pv-grupo-btn" data-grupo="${this._esc(g.clave)}">
          <span class="pv-caret ${contraido ? '' : 'abierto'}">▸</span>
          <span class="pv-pill" style="background:${this._esc(e.color)}">${this._esc(e.nombre)}</span>
          <span class="pv-grupo-n">${g.filas.length}</span>
        </button>
      </td></tr>`;
    if (!contraido) {
      for (const f of g.filas) {
        html += this._filaHTML(f.item, cols, false, f.ops.length, f.abierto);
        if (f.abierto) for (const op of f.ops) html += this._filaHTML(op, cols, true, 0, false);
      }
    }
    return html + '</tbody>';
  },

  _filaHTML(it, cols, esOp, nOps, abierto) {
    const todas = this.opsDe.get(it.id) || [];
    let nombre = '';
    if (!esOp) {
      const caret = todas.length
        ? `<button class="pv-caret-btn" data-abrir="${this._esc(it.id)}" title="${abierto ? 'Esconder' : 'Ver'} las OPs"><span class="pv-caret ${abierto ? 'abierto' : ''}">▸</span></button>`
        : '<span class="pv-caret-vacio"></span>';
      nombre += caret;
    } else {
      nombre += '<span class="pv-sangria"></span>';
    }
    const est = this._estado(it);
    nombre += `<span class="pv-punto" style="background:${this._esc(est.color)}" title="${this._esc(est.nombre)}"></span>`;
    nombre += `<a class="pv-nombre"${it.origen === 'portal' ? ' style="cursor:pointer" title="Ver detalle e historial"' : ' href="https://app.clickup.com/t/' + encodeURIComponent(it.id) + '" target="_blank" rel="noopener" title="Ver detalle e historial (Ctrl+clic: abrir en ClickUp)"'}>${this._resaltar(it.nombre)}</a>`;
    nombre += this._etapaHTML(it) + this._antigHTML(it);
    if (!esOp && todas.length) {
      nombre += `<span class="pv-nops" data-abrir="${this._esc(it.id)}" style="cursor:pointer" title="${this._esc(this._resumenOps(todas))}">⤷ ${todas.length}</span>`;
      if (it.avance != null) {
        nombre += `<span class="pv-avance" title="Avance del proyecto: ${it.avance}%"><span style="width:${Math.max(0, Math.min(100, it.avance))}%"></span></span><span class="pv-avance-n">${it.avance}%</span>`;
      }
    }
    if (esOp && it.avance != null) nombre += `<span class="pv-avance-n" title="Avance de la OP">${it.avance}%</span>`;
    if (it.descripcion) nombre += '<span class="pv-icono" title="Tiene descripción">≡</span>';
    if (it.n_adjuntos) nombre += `<span class="pv-icono" title="${it.n_adjuntos} adjunto${it.n_adjuntos !== 1 ? 's' : ''}">📎</span>`;
    for (const t of it.etiquetas || []) nombre += `<span class="pv-etiqueta">${this._esc(t)}</span>`;

    return `<tr class="pv-fila ${esOp ? 'pv-op' : 'pv-proyecto'}" data-id="${this._esc(it.id)}">
      <td class="pv-col-nombre"><div class="pv-nombre-celda">${nombre}</div></td>
      ${cols.map(c => `<td class="pv-col-${c.tipo}" data-col="${c.k}" data-label="${this._esc(c.t)}">${this._celda(it, c)}</td>`).join('')}
    </tr>`;
  },

  _celda(it, c) {
    const v = this._valor(it, c);
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '';
    switch (c.tipo) {
      case 'estado': {
        const e = this._estado(it);
        return `<span class="pv-pill" style="background:${this._esc(e.color)}">${this._esc(e.nombre)}</span>`;
      }
      case 'prioridad': {
        const p = PV_PRIORIDAD[v];
        return p ? `<span class="pv-prioridad"><span class="pv-bandera" style="color:${p.c}">⚑</span>${p.t}</span>` : '';
      }
      case 'asignados':
        return `<span class="pv-avatares">${v.map(id => {
          const u = this.usuarios.get(id);
          if (!u) return '';
          return `<span class="pv-avatar" style="background:${this._esc(u.color || '#8a5a3b')}" title="${this._esc(u.nombre)}">${this._esc(u.iniciales || u.nombre.slice(0, 2).toUpperCase())}</span>`;
        }).join('')}</span>`;
      case 'fecha':
      case 'nativo-fecha': {
        const clase = c.k === 'fecha_limite' ? this._claseVence(it, v) : '';
        return `<span class="pv-fecha ${clase}" title="${this._esc(this._fechaLarga(v))}">${this._fecha(v)}</span>`;
      }
      case 'numero':
        return `<span class="pv-num">${this._esc(v)}</span>`;
      case 'casilla':
        return v === true || v === 'true' ? '<span class="pv-check" style="color:#2e7d32;font-weight:700" title="Marcado">✓</span>' : '';
      case 'desplegable': {
        const campo = this.campos.get(c.k);
        const op = campo && (campo.opciones || []).find(o => o.id === v);
        return op ? `<span class="pv-pill pv-pill-suave" style="background:${this._esc(op.color || '#e5e7eb')}">${this._esc(op.nombre)}</span>` : '';
      }
      case 'adjunto':
        return v.map(a => a.url
          ? `<a class="pv-archivo" href="${this._esc(a.url)}" target="_blank" rel="noopener" title="${this._esc(a.nombre)}">📄 ${this._esc(this._corto(a.nombre, 22))}</a>`
          : `<span class="pv-archivo">📄 ${this._esc(this._corto(a.nombre, 22))}</span>`).join(' ');
      case 'comentarios':
        return `<span class="pv-coment">💬 ${v}</span>`;
      default:
        return `<span class="pv-texto" title="${this._esc(v)}">${this._resaltar(String(v))}</span>`;
    }
  },

  _valor(it, c) {
    switch (c.k) {
      case 'estado':       return it.estado;
      case 'prioridad':    return it.prioridad;
      case 'asignados':    return it.asignados;
      case 'fecha_limite': return it.fecha_limite;
      case 'fecha_inicio': return it.fecha_inicio;
      case 'creado_en':    return it.creado_en;
      case 'comentarios':  return it.n_comentarios || null;
      default:             return (it.valores || {})[c.k];
    }
  },

  _estado(it) {
    const m = this.estados[it.tipo] || new Map();
    return m.get(it.estado) || { nombre: String(it.estado || '').toUpperCase(), color: '#87909e', orden: 999 };
  },

  // ── Etapa y antigüedad (etiquetas chiquitas junto al nombre) ──
  // La etapa del estado: una OP "en proceso" es de instalación. Las pausas usan la etapa del estado anterior.
  _etapaHTML(it) {
    const m = this.estados[it.tipo] || new Map();
    const e = m.get(it.estado) || {};
    const etapa = e.tipo === 'cerrado' ? 'cerrado' : e.etapa || (e.tipo === 'pausa' ? (m.get(it.estado_base) || {}).etapa : null);
    const txt = { sin_asignar: 'sin asignar', diseno: 'en diseño', fabrica: 'en fábrica', instalacion: 'en instalación', cerrado: 'terminado' }[etapa];
    if (!txt) return '';
    const p = [...this.estados.proyecto.values()].find(x => x.etapa === etapa);
    return '<span class="pv-etapa" title="Etapa" style="display:inline-block;flex:none;margin-left:6px;padding:0 6px;border-radius:999px;font-size:10px;line-height:15px;font-weight:600;white-space:nowrap;color:#fff;background:'
      + this._esc((p && p.color) || '#87909e') + '">' + txt + '</span>';
  },

  // Desde cuándo está abierto: cierre de venta, o el inicio de dibujo más antiguo entre sus OPs
  _fechaAntig(it, k) {
    if (k === '_cierre') return (it.valores || {}).cierre_de_venta || null;
    const todos = it.tipo === 'proyecto' ? [it, ...(this.opsDe.get(it.id) || [])] : [it];
    return todos.flatMap(x => [x.fecha_inicio, (x.valores || {}).asignado_a_disenador]).filter(Boolean).map(String).sort()[0] || null;
  },

  _antigHTML(it) {
    const k = this.ui.orden.k;
    if (k !== '_cierre' && k !== '_dibujo') return '';
    const f = this._fechaAntig(it, k);
    const dias = f ? Math.max(0, Math.floor((Date.now() - new Date(f).getTime()) / 864e5)) : 0;
    const txt = f ? new Date(f).toLocaleDateString('es-PA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Panama' }) + ' · ' + dias + ' días' : 'sin fecha';
    return '<span class="pv-antig" style="flex:none;margin-left:6px;font-size:11px;white-space:nowrap;opacity:.7">' + txt + '</span>';
  },

  // ── Agrupar, filtrar y ordenar ───────────────────────────

  _agrupar() {
    const q = this._norm(this.ui.buscar.trim());
    const yo = this.ui.yo ? this.yo.id : null;
    const porGrupo = new Map();
    const hayF = !!this._hayFiltros && this._hayFiltros();   // filtros del panel (filtros.js)

    for (const p of this.datos.proyectos) {
      let ops = (this.opsDe.get(p.id) || []).slice();
      const bq = it => (!q || this._coincide(it, q)) && (!yo || (it.asignados || []).includes(yo));
      const pCoincide = bq(p) && (!hayF || this._filtrosPasan(p));

      let opsVisibles = ops;
      if (q || yo || hayF) {
        const opsQueCoinciden = ops.filter(o => bq(o) && (!hayF || this._filtrosPasan(o)));
        if (!pCoincide && !opsQueCoinciden.length) continue;
        opsVisibles = pCoincide ? (hayF ? ops.filter(o => this._filtrosPasan(o)) : ops) : opsQueCoinciden;
      }

      const forzarAbierto = !pCoincide && opsVisibles.length > 0;
      const fila = {
        item: p,
        ops: this._ordenarOps(opsVisibles),
        abierto: forzarAbierto || this.ui.abiertos.has(p.id),
      };
      if (!porGrupo.has(p.estado)) porGrupo.set(p.estado, []);
      porGrupo.get(p.estado).push(fila);
    }

    const grupos = [...porGrupo.entries()].map(([clave, filas]) => {
      const ordenadas = this._ordenar(filas.map(f => f.item));
      const pos = new Map(ordenadas.map((it, i) => [it.id, i]));
      filas.sort((a, b) => pos.get(a.item.id) - pos.get(b.item.id));
      return { clave, estado: this.estados.proyecto.get(clave), filas };
    });
    grupos.sort((a, b) => (a.estado?.orden ?? 999) - (b.estado?.orden ?? 999));
    return grupos;
  },

  // Con los proyectos ordenados por nombre, las OPs van por NO. OP (01, 02, 03…)
  // Las OPs de un proyecto van siempre por NO. OP (01, 02, 03…), sea cual sea el orden de los proyectos,
  // salvo que la persona le dé clic a una columna para ordenar (orden.manual); ahí el NO. OP desempata.
  _ordenarOps(ops) {
    const num = it => String(it.valores?.no_op ?? '').trim();
    const texto = (x, y) => x.localeCompare(y, 'es', { numeric: true });
    const porNumero = (a, b) => {
      const x = num(a), y = num(b);
      if (!x !== !y) return x ? -1 : 1;   // sin número, al final
      return texto(x, y) || texto(this._norm(a.nombre), this._norm(b.nombre));
    };
    const o = this.ui.orden;
    if (o.manual && o.k !== 'nombre' && !o.k.startsWith('_')) return this._ordenar(ops, porNumero);
    return ops.slice().sort(porNumero);
  },

  _ordenar(items, desempate) {
    const empate = desempate || ((a, b) => this._norm(a.nombre).localeCompare(this._norm(b.nombre), 'es', { numeric: true }));
    const { k, dir } = this.ui.orden;
    const col = PV_COLUMNAS.find(c => c.k === k);
    const clave = it => {
      if (k === 'nombre') return this._norm(it.nombre);
      if (k === '_cierre' || k === '_dibujo') { const f = this._fechaAntig(it, k); return f ? new Date(f).getTime() : null; }
      if (!col) return null;
      const v = this._valor(it, col);
      if (v == null || v === '') return null;
      switch (col.tipo) {
        case 'estado':      return this._estado(it).orden;
        case 'prioridad':   return PV_PRIORIDAD[v]?.o ?? 9;
        case 'fecha': case 'nativo-fecha': return new Date(v).getTime();
        case 'numero':      return Number(v);
        case 'casilla':     return v === true || v === 'true' ? 1 : 0;
        case 'comentarios': return Number(v);
        case 'asignados':   return this._norm(v.map(id => this.usuarios.get(id)?.nombre || '').join(' '));
        case 'desplegable': return this._norm((this.campos.get(k)?.opciones || []).find(o => o.id === v)?.nombre || '');
        case 'adjunto':     return v.length;
        default:            return this._norm(String(v));
      }
    };
    return items.slice().sort((a, b) => {
      const x = clave(a), y = clave(b);
      if (x == null && y == null) return empate(a, b);
      if (x == null) return 1;          // vacíos siempre al final
      if (y == null) return -1;
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true });
      return r * dir || empate(a, b);
    });
  },

  _coincide(it, q) {
    if (!it._texto) {
      const partes = [it.nombre, it.descripcion || '', ...(it.etiquetas || [])];
      for (const [k, v] of Object.entries(it.valores || {})) {
        const campo = this.campos.get(k);
        if (campo?.tipo === 'desplegable') partes.push((campo.opciones || []).find(o => o.id === v)?.nombre || '');
        else if (Array.isArray(v)) partes.push(v.map(a => a?.nombre || '').join(' '));
        else if (typeof v === 'string' || typeof v === 'number') partes.push(String(v));
      }
      it._texto = this._norm(partes.join(' · '));
    }
    return it._texto.includes(q);
  },

  _resumenOps(ops) {
    const n = new Map();
    for (const o of ops) n.set(o.estado, (n.get(o.estado) || 0) + 1);
    return [...n.entries()]
      .sort((a, b) => (this.estados.op.get(a[0])?.orden ?? 999) - (this.estados.op.get(b[0])?.orden ?? 999))
      .map(([e, c]) => `${c} ${this.estados.op.get(e)?.nombre?.toLowerCase() || e}`)
      .join(' · ');
  },

  // ── Eventos ──────────────────────────────────────────────

  _eventos() {
    const r = this.raiz;
    const buscar = r.querySelector('#pv-buscar');
    buscar.addEventListener('input', () => {
      clearTimeout(this._tBuscar);
      this._tBuscar = setTimeout(() => {
        this.ui.buscar = buscar.value;
        this.dibujar();
        const b = this.raiz.querySelector('#pv-buscar');
        b.focus(); b.setSelectionRange(b.value.length, b.value.length);
      }, 200);
    });
    // Al tocar la lupa / Enter del teclado: se busca al instante y el teclado se esconde
    buscar.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      clearTimeout(this._tBuscar);
      this.ui.buscar = buscar.value;
      this.dibujar();
      const b = this.raiz.querySelector('#pv-buscar');
      if (b) b.blur();
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    });
    r.querySelector('#pv-yo').onclick = () => { this.ui.yo = !this.ui.yo; this._guardarUI(); this.dibujar(); };
    r.querySelector('#pv-cerrados').onclick = async () => {
      this.ui.cerrados = !this.ui.cerrados; this._guardarUI();
      this.raiz.querySelector('#pv-cerrados').textContent = 'Cargando…';
      await this.cargar();
    };
    r.querySelector('#pv-recargar').onclick = () => { r.querySelector('#pv-recargar').textContent = '…'; this.cargar(); };
    r.querySelector('#pv-salir').onclick = () => this._salir();

    const colsBtn = r.querySelector('#pv-cols-btn');
    const colsMenu = r.querySelector('#pv-cols');
    colsBtn.onclick = e => { e.stopPropagation(); colsMenu.hidden = !colsMenu.hidden; };
    // Redibuja dejando el menú abierto y en el mismo punto de la lista
    const redibujarCols = () => {
      const y = colsMenu.scrollTop;
      this._guardarUI(); this.dibujar();
      const m = this.raiz.querySelector('#pv-cols');
      m.hidden = false; m.scrollTop = y;
    };
    colsMenu.addEventListener('click', e => {
      e.stopPropagation();
      const p = e.target.closest('[data-fijar]');
      if (p) { e.preventDefault(); this._alternarFija(p.dataset.fijar); redibujarCols(); return; }
      const b = e.target.closest('[data-cols]');
      if (!b) return;
      PV_COLUMNAS.forEach(c => { if (b.dataset.cols === 'ninguna') this.ui.ocultas.add(c.k); else this.ui.ocultas.delete(c.k); });
      redibujarCols();
    });
    colsMenu.addEventListener('change', e => {
      const k = e.target.dataset.col;
      if (!k) return;
      if (e.target.checked) this.ui.ocultas.delete(k); else this.ui.ocultas.add(k);
      redibujarCols();
    });
    if (!this._clicFuera) {
      this._clicFuera = true;
      document.addEventListener('click', () => { const m = document.getElementById('pv-cols'); if (m) m.hidden = true; });
    }

    r.querySelector('.pv-tabla').addEventListener('click', e => {
      const p = e.target.closest('[data-fijar]');
      if (p) { this._alternarFija(p.dataset.fijar); this._guardarUI(); this.dibujar(); return; }
      const g = e.target.closest('[data-grupo]');
      if (g) {
        const k = g.dataset.grupo;
        this.ui.grupos[k] = !this.ui.grupos[k];
        this._guardarUI(); this.dibujar(); return;
      }
      const a = e.target.closest('[data-abrir]');
      if (a) {
        const id = a.dataset.abrir;
        if (this.ui.abiertos.has(id)) this.ui.abiertos.delete(id); else this.ui.abiertos.add(id);
        this._anclaId = id; this._entran = this.ui.abiertos.has(id) ? id : null;
        this._guardarUI(); this.dibujar(); return;
      }
      const th = e.target.closest('[data-orden]');
      if (th) {
        const k = th.dataset.orden;
        const o = this.ui.orden;
        this.ui.orden = o.k === k ? { k, dir: -o.dir, manual: true } : { k, dir: 1, manual: true };
        this._guardarUI(); this.dibujar();
      }
    });
  },

  // ── Ayudas ───────────────────────────────────────────────

  _hoy() {
    return new Date().toLocaleDateString('en-CA', { timeZone: PV_CONFIG.zona });   // AAAA-MM-DD
  },

  _dia(v) {
    return new Date(v).toLocaleDateString('en-CA', { timeZone: PV_CONFIG.zona });
  },

  _claseVence(it, v) {
    const tipo = this._estado(it).tipo;
    if (tipo === 'cerrado' || tipo === 'cancelado') return '';
    const d = this._dia(v), hoy = this._hoy();
    return d < hoy ? 'pv-vencida' : d === hoy ? 'pv-hoy' : '';
  },

  _fecha(v) {
    const d = new Date(v);
    if (isNaN(d)) return '';
    const mismoAnio = this._dia(v).slice(0, 4) === this._hoy().slice(0, 4);
    return d.toLocaleDateString('es-PA', {
      timeZone: PV_CONFIG.zona, day: 'numeric', month: 'short', ...(mismoAnio ? {} : { year: '2-digit' }),
    }).replace('.', '');
  },

  _fechaLarga(v) {
    const d = new Date(v);
    return isNaN(d) ? '' : d.toLocaleDateString('es-PA', { timeZone: PV_CONFIG.zona, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  },

  _hora(v) {
    return new Date(v).toLocaleTimeString('es-PA', { timeZone: PV_CONFIG.zona, hour: 'numeric', minute: '2-digit' });
  },

  _norm(s) {
    return String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  },

  _resaltar(texto) {
    const q = this.ui.buscar.trim();
    const t = this._esc(texto);
    if (!q) return t;
    const n = this._norm(texto), nq = this._norm(q);
    const i = n.indexOf(nq);
    if (i < 0) return t;
    return this._esc(texto.slice(0, i)) + '<mark>' + this._esc(texto.slice(i, i + q.length)) + '</mark>' + this._esc(texto.slice(i + q.length));
  },

  _corto(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  },

  _esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  _aviso(html, tipo) {
    return `<div class="pv-aviso ${tipo || ''}">${html}</div>`;
  },

  _cargandoHTML(texto) {
    return `<div class="pv-cargando"><span class="pv-spinner"></span>${this._esc(texto)}</div>`;
  },

  // Corre una función después de que el HTML ya está en la página
  _bindLuego(fn) {
    setTimeout(fn, 0);
    return '';
  },
};

document.addEventListener('DOMContentLoaded', () => VistaProyectos.init());


// ── La tabla llega hasta el borde de abajo de la ventana: la barra para deslizar de lado se ve de una ──
(function () {
  let pendiente = false;
  function medir() {
    pendiente = false;
    const chico = window.matchMedia('(max-width: 760px)').matches;
    document.querySelectorAll('.pv-tabla-wrap').forEach(w => {
      if (chico) { if (w.style.maxHeight) w.style.maxHeight = ''; return; }
      if (!w.offsetParent) return;
      const arriba = w.getBoundingClientRect().top + window.scrollY;
      const alto = Math.max(280, Math.floor(window.innerHeight - arriba - 6)) + 'px';
      if (w.style.maxHeight !== alto) w.style.maxHeight = alto;
    });
  }
  function pedir() { if (!pendiente) { pendiente = true; setTimeout(medir, 40); } }
  function arrancar() {
    new MutationObserver(pedir).observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', pedir);
    document.addEventListener('click', () => setTimeout(pedir, 60), true);
    pedir();
  }
  if (document.body) arrancar(); else document.addEventListener('DOMContentLoaded', arrancar);
})();

// En cualquier buscador de la página (Fábrica, Instalación, Diseño): al tocar la lupa del teclado se esconde el teclado
document.addEventListener('keydown', function (ev) {
  const el = ev.target;
  if (ev.key === 'Enter' && el && el.tagName === 'INPUT' && el.type === 'search') setTimeout(function () { try { el.blur(); } catch (e) { /* nada */ } }, 60);
}, true);

(function () {
  const s = document.createElement('style');
  s.textContent = '@keyframes pvEntra{from{opacity:0}to{opacity:1}} tr.pv-entra{animation:pvEntra .22s ease-out}';
  document.head.appendChild(s);
})();
