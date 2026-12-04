// ─────────────────────────────────────────────────────────────
// js/team.js — Resumen del equipo (agrupar o comparar meses)
//
// La misma tabla "Equipo de diseño" que aparece al inicio de cada reporte
// mensual (Dibujo · Aprobado · Producción · Total por diseñador), pero:
//   · se ve por sí sola,
//   · se eligen los meses que se quieran (o todos), y
//   · se pueden AGRUPAR (se suman) o COMPARAR (una tabla por mes y aparte la
//     comparación: tabla única con 2 meses, gráfica de líneas con los totales del equipo con 3 o más).
// Lee los reportes guardados (Storage.loadAll), igual que Comparar meses.
//
// Depends on: config.js (MONTH_NAMES, MONTH_SHORT, DESIGNER_COLORS, esc, monthLabel), storage.js, charts.js (Charts, Tooltip, niceStep)
// ─────────────────────────────────────────────────────────────

const Team = {
  _stored:   [],
  _selected: null,     // Set de claves "AAAA_MM"; null = todavía no se eligió (= todos)
  _mode:     'sum',    // 'sum' = agrupar · 'cmp' = comparar
  _observer: null,     // vigila el ancho de la gráfica de líneas
  _METRICS: [
    { k: 'total', label: 'Total',      color: 'var(--text)' },
    { k: 'draw',  label: 'Dibujo',     color: 'var(--aprob-text)' },
    { k: 'apv',   label: 'Aprobado',   color: 'var(--apv-text)' },
    { k: 'prod',  label: 'Producción', color: 'var(--prod-text)' },
  ],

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
      <div class="tm-modes">
        <span class="cmp-picker-label">Ver:</span>
        <div class="tm-seg">
          <button type="button" data-mode="sum" class="${this._mode === 'sum' ? 'on' : ''}" aria-pressed="${this._mode === 'sum'}">Agrupar meses</button>
          <button type="button" data-mode="cmp" class="${this._mode === 'cmp' ? 'on' : ''}" aria-pressed="${this._mode === 'cmp'}">Comparar meses</button>
        </div>
      </div>
      <span class="cmp-picker-label">Meses:</span>
      <button class="cmp-chip${allOn ? ' active' : ''}" data-all="1">Todos</button>
      ${this._stored.map(s => {
        const k = this._key(s);
        return `<button class="cmp-chip${this._selected.has(k) ? ' active' : ''}" data-key="${esc(k)}">${esc(this._label(s))}</button>`;
      }).join('')}
      <button class="cmp-chip" data-none="1">Ninguno</button>
      <span class="cmp-picker-hint">Elige los meses que quieras ${this._mode === 'cmp' ? 'comparar' : 'sumar'}</span>`;

    picker.querySelectorAll('[data-mode]').forEach(btn => {
      btn.addEventListener('click', () => this._setMode(btn.dataset.mode));
    });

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

  _setMode(mode) {
    if (mode === this._mode) return;
    this._mode = mode;
    // Para comparar hacen falta 2 meses: si hay menos, se marcan los dos más recientes.
    if (mode === 'cmp' && this._selected.size < 2) {
      this._selected = new Set(this._stored.slice(-2).map(s => this._key(s)));
    }
    this._renderPicker();
    this._renderTable();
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
    if (this._observer) { this._observer.disconnect(); this._observer = null; }
    Tooltip.hide();
    const snaps = this._stored.filter(s => this._selected.has(this._key(s)));

    if (!snaps.length) {
      body.innerHTML = '<p class="cmp-empty-msg">Selecciona al menos un mes.</p>';
      return;
    }
    if (this._mode === 'cmp') { this._renderCompare(body, snaps); return; }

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
    const rango = snaps.length === 1
      ? this._label(snaps[0])
      : `${this._label(snaps[0])} – ${this._label(snaps[snaps.length - 1])} · ${snaps.length} meses`;

    body.innerHTML = `
      <div class="section-heading">Equipo de diseño — ${esc(rango)}</div>
      ${this._summaryTable(order, acc, team, colorOf)}
      ${soloProd.length ? `<p class="cmp-picker-hint">${esc(soloProd.join(', '))}: reporte "Solo fábrica", solo aporta Producción.</p>` : ''}
      <p class="cmp-picker-hint">Suma de los conteos del reporte de cada mes seleccionado (solo meses con reporte guardado).</p>`;
  },

  // La tabla "Equipo de diseño": la usan el agrupado y el detalle de cada mes.
  _summaryTable(order, byName, team, colorOf) {
    const rows = order.map(n => {
      const v = byName[n], total = v.draw + v.apv + v.prod;
      return `<tr><td class="ts-name"><span class="ts-dot" style="background:${colorOf(n)}"></span>${esc(n)}</td>
        <td class="ts-num" style="color:var(--aprob-text)">${v.draw}</td>
        <td class="ts-num" style="color:var(--apv-text)">${v.apv}</td>
        <td class="ts-num" style="color:var(--prod-text)">${v.prod}</td>
        <td class="ts-num ts-total">${total}</td></tr>`;
    }).join('');
    return `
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
          <td class="ts-num ts-team ts-total">${team.draw + team.apv + team.prod}</td>
        </tr></tfoot>
      </table>`;
  },

  // ── Comparar ───────────────────────────────────────────────

  // Valor de un mes para una métrica. null = no hay dato (el diseñador no aparece
  // ese mes, o es un reporte "Solo fábrica", que no tiene dibujo ni aprobado).
  _value(s, v, metric) {
    if (!v) return null;
    if (s.mode === 'C' && (metric === 'draw' || metric === 'apv')) return null;
    return metric === 'total' ? v.draw + v.apv + v.prod : v[metric];
  },

  // Diferencia entre los dos últimos meses elegidos.
  _delta(prev, last, vPrev, vLast, metric) {
    const noComparable = metric === 'total' ? (prev.mode === 'C') !== (last.mode === 'C')
                       : metric !== 'prod' && (prev.mode === 'C' || last.mode === 'C');
    if (noComparable || (!vPrev && !vLast)) return '<span class="tm-same">—</span>';
    const d = (this._value(last, vLast, metric) || 0) - (this._value(prev, vPrev, metric) || 0);
    if (!d) return '<span class="tm-same">=</span>';
    return d > 0 ? `<span class="tm-up">▲ ${d}</span>` : `<span class="tm-down">▼ ${-d}</span>`;
  },

  // 2 meses: una sola tabla con Dibujo, Aprobado, Producción y Total lado a lado.
  _pairTable(months, names, colorOf) {
    const [prev, last] = months;
    const metrics = [...this._METRICS.slice(1), this._METRICS[0]];      // Total al final, como al agrupar
    const corto = m => prev.s.year === last.s.year ? MONTH_SHORT[m.s.month] : monthLabel(m.s.month, m.s.year);
    const show = (m, v, k) => { const n = this._value(m.s, v, k); return n === null ? '<span class="tm-same">—</span>' : n; };
    const cells = (vPrev, vLast, cls) => metrics.map(x => `
        <td class="ts-num tm-sep ${cls}" style="color:${x.color}">${show(prev, vPrev, x.k)}</td>
        <td class="ts-num ${cls}" style="color:${x.color}">${show(last, vLast, x.k)}</td>
        <td class="ts-num ${cls}">${this._delta(prev.s, last.s, vPrev, vLast, x.k)}</td>`).join('');
    return `
      <div class="tm-scroll">
        <table class="team-summary-table tm-pair">
          <thead>
            <tr>
              <th class="ts-name" rowspan="2">Diseñador</th>
              ${metrics.map(x => `<th class="ts-num tm-sep" colspan="3" style="color:${x.color}">${x.label}</th>`).join('')}
            </tr>
            <tr>
              ${metrics.map(() => `<th class="ts-num tm-sep">${esc(corto(prev))}</th><th class="ts-num">${esc(corto(last))}</th><th class="ts-num">Dif.</th>`).join('')}
            </tr>
          </thead>
          <tbody>${names.map(n => `<tr>
            <td class="ts-name"><span class="ts-dot" style="background:${colorOf(n)}"></span>${esc(n)}</td>
            ${cells(prev.c.byDesigner[n], last.c.byDesigner[n], '')}
          </tr>`).join('')}</tbody>
          <tfoot><tr>
            <td class="ts-name ts-team">Equipo</td>
            ${cells(prev.c.team, last.c.team, 'ts-team')}
          </tr></tfoot>
        </table>
      </div>`;
  },

  // ── Gráfica de líneas (3 meses o más): totales del equipo ──

  // Tres líneas y nada más: Dibujo, Aprobado y Producción de todo el equipo.
  _LINES: [
    { k: 'draw', label: 'Dibujo',     color: '#1a55a8' },
    { k: 'apv',  label: 'Aprobado',   color: '#b05cd6' },
    { k: 'prod', label: 'Producción', color: '#1a9455' },
  ],

  _trend() {
    return `
      <div class="tm-line">
        <div class="tm-legend">${this._LINES.map(l => `<span class="tm-leg"><span class="tm-sw" style="background:${l.color}"></span>${l.label}</span>`).join('')}</div>
        <div class="tm-line-box"></div>
      </div>
      <p class="cmp-picker-hint">Cada punto es el total del equipo en ese mes. Pasa el mouse sobre un mes para ver los tres números.</p>`;
  },

  _drawTrend(body, months) {
    const box = body.querySelector('.tm-line-box');
    const labels = months.map(m => monthLabel(m.s.month, m.s.year));
    const series = this._LINES.map(l => ({ name: l.label, color: l.color, visible: true,
      values: months.map(m => this._value(m.s, m.c.team, l.k)) }));          // null = sin dato ("Solo fábrica")
    const max  = Math.max(1, ...series.flatMap(s => s.values.map(v => v || 0)));
    const step = niceStep(max, 5);
    const tooltipFor = i => `<div class="tooltip-title">${esc(this._label(months[i].s))}</div>
      ${series.map(s => `<div class="tooltip-row"><span><span class="tm-sw" style="background:${s.color}"></span>${s.name}</span>
        <span>${s.values[i] === null ? 'sin dato' : s.values[i]}</span></div>`).join('')}`;

    let width = 0;
    const draw = () => {                      // se vuelve a dibujar si cambia el ancho de la ventana
      const w = box.clientWidth;
      if (!w || w === width) return;
      width = w;
      box.innerHTML = '<canvas id="tm-line-canvas" role="img" aria-label="Totales del equipo por mes: Dibujo, Aprobado y Producción"></canvas>';
      Charts.line('tm-line-canvas', { labels, series }, { width: w, height: 300, yMax: Math.ceil(max / step) * step, padRight: 36, tooltipFor });
    };
    draw();
    if (window.ResizeObserver) { this._observer = new ResizeObserver(draw); this._observer.observe(box); }
  },

  _renderCompare(body, snaps) {
    if (snaps.length < 2) {
      body.innerHTML = '<p class="cmp-empty-msg">Selecciona al menos 2 meses para comparar.</p>';
      return;
    }
    const months = snaps.map(s => ({ s, c: this._monthCounts(s) }));   // del más antiguo al más reciente
    const names = [], colors = {};
    for (const m of [...months].reverse()) {
      for (const n of Object.keys(m.c.byDesigner)) {
        if (!names.includes(n)) names.push(n);
        if (!colors[n]) colors[n] = m.c.colors[n];
      }
    }
    const colorOf = n => colors[n] || DESIGNER_COLORS[n] || '#888888';
    const pair = months.length === 2;
    const soloProd = snaps.filter(s => s.mode === 'C').map(s => this._label(s));

    const comparison = pair
      ? `<div class="section-heading">Comparación — ${esc(this._label(months[1].s))} vs ${esc(this._label(months[0].s))}</div>
         ${this._pairTable(months, names, colorOf)}
         <p class="cmp-picker-hint">Dif. = ${esc(this._label(months[1].s))} comparado con ${esc(this._label(months[0].s))}: ▲ subió, ▼ bajó.</p>`
      : `<div class="section-heading">Comparación — totales del equipo en ${months.length} meses</div>
         ${this._trend()}`;

    body.innerHTML = `
      ${comparison}
      ${soloProd.length ? `<p class="cmp-picker-hint">${esc(soloProd.join(', '))}: reporte "Solo fábrica", no tiene Dibujo ni Aprobado.</p>` : ''}
      <div class="tm-months">
        ${months.map(m => `
          <div class="section-heading">Equipo de diseño — ${esc(this._label(m.s))}</div>
          ${this._summaryTable(names.filter(n => m.c.byDesigner[n]), m.c.byDesigner, m.c.team, colorOf)}`).join('')}
      </div>`;

    if (!pair) this._drawTrend(body, months);
  },

  // ── Utilidades ─────────────────────────────────────────────

  _key(s)   { return `${s.year}_${String(s.month).padStart(2, '0')}`; },
  _label(s) { return `${MONTH_NAMES[s.month]} ${s.year}`; },
};
