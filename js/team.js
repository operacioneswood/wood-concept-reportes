// ─────────────────────────────────────────────────────────────
// js/team.js — Resumen del equipo (acumulado por meses)
//
// La misma tabla "Equipo de diseño" que aparece al inicio de cada reporte
// mensual (Dibujo · Aprobado · Producción · Total por diseñador), pero:
//   · se ve por sí sola, y
//   · se eligen los meses que se quieran (o todos) y se SUMAN.
// Lee los reportes guardados (Storage.loadAll), igual que Comparar meses.
//
// Depends on: config.js (MONTH_NAMES, DESIGNER_COLORS, esc), storage.js
// ─────────────────────────────────────────────────────────────

const Team = {
  _stored:   [],
  _selected: null,     // Set de claves "AAAA_MM"; null = todavía no se eligió (= todos)

  async render() {
    const picker = document.getElementById('team-picker');
    const body   = document.getElementById('team-body');
    if (!picker || !body) return;

    body.innerHTML = '<p class="cmp-empty-msg">Cargando reportes guardados…</p>';
    this._stored = await Storage.loadAll();   // ya viene ordenado de más antiguo a más reciente

    if (!this._stored.length) {
      picker.innerHTML = '';
      body.innerHTML = `<div class="cmp-empty">
        <div class="cmp-empty-icon">👥</div>
        <p>Necesitas al menos 1 reporte guardado para usar esta sección.</p>
        <p class="cmp-empty-sub">Genera y guarda el reporte de un mes primero.</p>
      </div>`;
      return;
    }

    const valid = new Set(this._stored.map(s => this._key(s)));
    this._selected = this._selected
      ? new Set([...this._selected].filter(k => valid.has(k)))
      : new Set(valid);

    this._renderPicker();
    this._renderTable();
  },

  // ── Selector de meses ──────────────────────────────────────

  _renderPicker() {
    const picker = document.getElementById('team-picker');
    const allOn  = this._selected.size === this._stored.length;
    picker.innerHTML = `
      <span class="cmp-picker-label">Meses:</span>
      <button class="cmp-chip${allOn ? ' active' : ''}" data-all="1">Todos</button>
      ${this._stored.map(s => {
        const k = this._key(s);
        return `<button class="cmp-chip${this._selected.has(k) ? ' active' : ''}" data-key="${esc(k)}">${esc(this._label(s))}</button>`;
      }).join('')}
      <button class="cmp-chip" data-none="1">Ninguno</button>
      <span class="cmp-picker-hint">Elige los meses que quieras sumar</span>`;

    picker.querySelectorAll('.cmp-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.all)       this._selected = new Set(this._stored.map(s => this._key(s)));
        else if (btn.dataset.none) this._selected = new Set();
        else {
          const k = btn.dataset.key;
          if (this._selected.has(k)) this._selected.delete(k); else this._selected.add(k);
        }
        this._renderPicker();
        this._renderTable();
      });
    });
  },

  // ── Conteos de un mes guardado ─────────────────────────────
  // Igual que el reporte mensual: usa los "facts" reales si el mes los tiene; si no,
  // cuenta los ítems de cada fase (meses guardados antes de que existieran los facts).

  _monthCounts(s) {
    const tiered = s.mode !== 'C';            // Modo C = solo fábrica: no hay dibujo ni aprobado
    const out = { byDesigner: {}, team: { draw: 0, apv: 0, prod: 0 }, colors: {} };
    const fx  = s.facts;

    if (fx && fx.byDesigner && fx.team) {
      for (const [n, v] of Object.entries(fx.byDesigner)) {
        out.byDesigner[n] = { draw: tiered ? (v.draw || 0) : 0, apv: tiered ? (v.apv || 0) : 0, prod: v.prod || 0 };
      }
      out.team = { draw: tiered ? (fx.team.draw || 0) : 0, apv: tiered ? (fx.team.apv || 0) : 0, prod: fx.team.prod || 0 };
    } else {
      for (const [n, d] of Object.entries(s.designers || {})) {
        const draw = tiered ? ((d.drawing || []).length || (d.aprob || []).length) : 0;   // igual que storedToRender()
        const apv  = tiered ? (d.approved || []).length : 0;
        const prod = (d.prod || []).length;
        out.byDesigner[n] = { draw, apv, prod };
      }
      const sum = k => Object.values(out.byDesigner).reduce((t, v) => t + v[k], 0);
      out.team = {
        draw: tiered ? (s.rawDraw != null ? s.rawDraw : sum('draw')) : 0,
        apv:  tiered ? (s.rawApv  != null ? s.rawApv  : sum('apv'))  : 0,
        prod: s.rawProd != null ? s.rawProd : sum('prod'),
      };
    }
    for (const [n, d] of Object.entries(s.designers || {})) out.colors[n] = d.color;
    return out;
  },

  // ── Tabla acumulada ────────────────────────────────────────

  _renderTable() {
    const body = document.getElementById('team-body');
    const snaps = this._stored.filter(s => this._selected.has(this._key(s)));

    if (!snaps.length) {
      body.innerHTML = '<p class="cmp-empty-msg">Selecciona al menos un mes.</p>';
      return;
    }

    const acc    = {};                         // nombre → { draw, apv, prod }
    const colors = {};
    const team   = { draw: 0, apv: 0, prod: 0 };
    const order  = [];                         // el mes más reciente primero, luego los demás
    const soloProd = [];

    for (const s of [...snaps].reverse()) {
      const c = this._monthCounts(s);
      if (s.mode === 'C') soloProd.push(this._label(s));
      for (const [n, v] of Object.entries(c.byDesigner)) {
        if (!acc[n]) { acc[n] = { draw: 0, apv: 0, prod: 0 }; order.push(n); }
        acc[n].draw += v.draw; acc[n].apv += v.apv; acc[n].prod += v.prod;
        if (!colors[n]) colors[n] = c.colors[n];
      }
      team.draw += c.team.draw; team.apv += c.team.apv; team.prod += c.team.prod;
    }

    const colorOf = n => colors[n] || DESIGNER_COLORS[n] || '#888888';
    const rows = order.map(n => {
      const v = acc[n], total = v.draw + v.apv + v.prod;
      return `<tr><td class="ts-name"><span class="ts-dot" style="background:${colorOf(n)}"></span>${esc(n)}</td>
        <td class="ts-num" style="color:var(--aprob-text)">${v.draw}</td>
        <td class="ts-num" style="color:var(--apv-text)">${v.apv}</td>
        <td class="ts-num" style="color:var(--prod-text)">${v.prod}</td>
        <td class="ts-num ts-total">${total}</td></tr>`;
    }).join('');
    const teamTotal = team.draw + team.apv + team.prod;

    const rango = snaps.length === 1
      ? this._label(snaps[0])
      : `${this._label(snaps[0])} – ${this._label(snaps[snaps.length - 1])} · ${snaps.length} meses`;

    body.innerHTML = `
      <div class="section-heading">Equipo de diseño — ${esc(rango)}</div>
      <table class="team-summary-table">
        <thead><tr>
          <th class="ts-name">Diseñador</th>
          <th class="ts-num" style="color:var(--aprob-text)">Dibujo</th>
          <th class="ts-num" style="color:var(--apv-text)">Aprobado</th>
          <th class="ts-num" style="color:var(--prod-text)">Producción</th>
          <th class="ts-num ts-total">Total</th>
        </tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr>
          <td class="ts-name ts-team">Equipo</td>
          <td class="ts-num ts-team" style="color:var(--aprob-text)">${team.draw}</td>
          <td class="ts-num ts-team" style="color:var(--apv-text)">${team.apv}</td>
          <td class="ts-num ts-team" style="color:var(--prod-text)">${team.prod}</td>
          <td class="ts-num ts-team ts-total">${teamTotal}</td>
        </tr></tfoot>
      </table>
      ${soloProd.length ? `<p class="cmp-picker-hint">${esc(soloProd.join(', '))}: reporte "Solo fábrica", solo aporta Producción.</p>` : ''}
      <p class="cmp-picker-hint">Suma de los conteos del reporte de cada mes seleccionado (solo meses con reporte guardado).</p>`;
  },

  // ── Utilidades ─────────────────────────────────────────────

  _key(s)   { return `${s.year}_${String(s.month).padStart(2, '0')}`; },
  _label(s) { return `${MONTH_NAMES[s.month]} ${s.year}`; },
};
