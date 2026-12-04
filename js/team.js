// ─────────────────────────────────────────────────────────────
// js/team.js — Resumen del equipo (agrupar o comparar meses)
//
// La misma tabla "Equipo de diseño" que aparece al inicio de cada reporte
// mensual (Dibujo · Aprobado · Producción · Total por diseñador), pero:
//   · se ve por sí sola,
//   · se eligen los meses que se quieran (o todos), y
//   · se pueden AGRUPAR (se suman) o COMPARAR (una tabla por mes y aparte la
//     comparación: tabla única con 2 meses, gráfica de barras con 3 o más).
// Lee los reportes guardados (Storage.loadAll), igual que Comparar meses.
//
// Depends on: config.js (MONTH_NAMES, MONTH_SHORT, DESIGNER_COLORS, esc, monthLabel), storage.js, charts.js (Tooltip)
// ─────────────────────────────────────────────────────────────

const Team = {
  _stored:   [],
  _selected: null,     // Set de claves "AAAA_MM"; null = todavía no se eligió (= todos)
  _mode:     'sum',    // 'sum' = agrupar · 'cmp' = comparar
  _metric:   'total',  // en la gráfica: 'total' | 'draw' | 'apv' | 'prod'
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

  // ── Gráfica de barras (3 meses o más) ──────────────────────

  // Un solo tono, de claro (mes más antiguo) a oscuro (mes más reciente).
  _ramp(n) {
    const stops = ['#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];
    const rgb = c => c.slice(1).match(/\w\w/g).map(h => parseInt(h, 16));
    return Array.from({ length: n }, (_, i) => {
      const t = (i / Math.max(1, n - 1)) * (stops.length - 1);
      const a = Math.floor(t), b = Math.min(a + 1, stops.length - 1), A = rgb(stops[a]), B = rgb(stops[b]);
      return '#' + A.map((v, k) => Math.round(v + (B[k] - v) * (t - a)).toString(16).padStart(2, '0')).join('');
    });
  },

  // Escala del eje: números redondos y enteros.
  _scale(max) {
    const raw = Math.max(max, 1) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = Math.max(1, [1, 2, 5, 10].map(f => f * mag).find(s => s >= raw));
    const top = Math.ceil(Math.max(max, 1) / step) * step;
    return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
  },

  _chartData(months, names, metric) {
    const all = names.map(n => ({ n, vals: months.map(m => this._value(m.s, m.c.byDesigner[n], metric)) }));
    return { rows: all.filter(r => r.vals.some(v => v > 0)), omitted: all.filter(r => !r.vals.some(v => v > 0)).map(r => r.n) };
  },

  _chart(months, names, metric) {
    const { rows, omitted } = this._chartData(months, names, metric.k);
    if (!rows.length) return `<p class="cmp-empty-msg">No hay datos de ${metric.label} en estos meses.</p>`;
    const colors = this._ramp(months.length);
    const { top, ticks } = this._scale(Math.max(...rows.flatMap(r => r.vals.map(v => v || 0))));
    const pct = v => (v / top) * 100;
    const labels = months.length <= 4;                       // con más meses los números no caben sobre las barras
    const groupMin = Math.max(66, months.length * 9 + 14);
    const teamVal = m => { const v = this._value(m.s, m.c.team, metric.k); return v === null ? '—' : v; };

    return `
      <div class="tm-chart">
        <div class="tm-legend">
          ${months.map((m, i) => `<button type="button" class="tm-leg" data-leg="${i}">
            <span class="tm-sw" style="background:${colors[i]}"></span>${esc(this._label(m.s))}
            <span class="tm-leg-team">Equipo: ${teamVal(m)}</span></button>`).join('')}
        </div>
        <div class="tm-plot">
          <div class="tm-axis">${ticks.map(t => `<span style="bottom:${pct(t)}%">${t}</span>`).join('')}</div>
          <div class="tm-scroll tm-area-wrap">
            <div class="tm-area" style="min-width:${rows.length * groupMin}px">
              <div class="tm-grid">${ticks.map(t => `<i style="bottom:${pct(t)}%"></i>`).join('')}</div>
              <div class="tm-groups">
                ${rows.map((r, d) => `<div class="tm-group" tabindex="0" data-d="${d}" style="min-width:${groupMin}px"
                    aria-label="${esc(r.n + ' — ' + months.map((m, i) => `${this._label(m.s)}: ${r.vals[i] === null ? 'sin dato' : r.vals[i]}`).join(', ')).replace(/"/g, '&quot;')}">
                  <div class="tm-bars">${r.vals.map((v, i) => `<div class="tm-col" data-i="${i}">
                    ${v > 0 ? `<div class="tm-bar" style="height:${pct(v)}%;background:${colors[i]}"></div>` : ''}
                    ${labels && v !== null ? `<span class="tm-val" style="bottom:${pct(v)}%">${v}</span>` : ''}
                  </div>`).join('')}</div>
                  <div class="tm-xlabel">${esc(r.n)}</div>
                </div>`).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
      ${omitted.length ? `<p class="cmp-picker-hint">No aparecen en la gráfica (sin ${metric.label} en estos meses): ${esc(omitted.join(', '))}.</p>` : ''}
      <p class="cmp-picker-hint">De claro a oscuro = del mes más antiguo al más reciente. Pasa el mouse sobre las barras para ver los números.</p>`;
  },

  // Detalle al pasar el mouse y resaltado de un mes desde la leyenda.
  _bindChart(body, months, names, metric) {
    const chart = body.querySelector('.tm-chart');
    if (!chart) return;
    const { rows } = this._chartData(months, names, metric.k);
    const colors = this._ramp(months.length);
    const html = (d, hi) => `<div class="tooltip-title">${esc(rows[d].n)} · ${metric.label}</div>
      ${months.map((m, i) => `<div class="tooltip-row${i === hi ? ' tm-tip-on' : ''}">
        <span><span class="tm-sw" style="background:${colors[i]}"></span>${esc(this._label(m.s))}</span>
        <span>${rows[d].vals[i] === null ? 'sin dato' : rows[d].vals[i]}</span></div>`).join('')}`;

    chart.querySelectorAll('.tm-group').forEach(g => {
      const d = Number(g.dataset.d);
      g.addEventListener('mousemove', e => {
        const col = e.target.closest('.tm-col');
        Tooltip.show(e.clientX, e.clientY, html(d, col ? Number(col.dataset.i) : -1));
      });
      g.addEventListener('focus', () => { const r = g.getBoundingClientRect(); Tooltip.show(r.right - 10, r.top + 60, html(d, -1)); });
      g.addEventListener('mouseleave', () => Tooltip.hide());
      g.addEventListener('blur', () => Tooltip.hide());
    });

    const highlight = i => chart.querySelectorAll('.tm-col').forEach(c => c.classList.toggle('tm-dim', i !== null && c.dataset.i !== i));
    chart.querySelectorAll('[data-leg]').forEach(b => {
      ['mouseenter', 'focus'].forEach(ev => b.addEventListener(ev, () => highlight(b.dataset.leg)));
      ['mouseleave', 'blur'].forEach(ev => b.addEventListener(ev, () => highlight(null)));
    });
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
    const metric = this._METRICS.find(x => x.k === this._metric) || this._METRICS[0];
    const soloProd = snaps.filter(s => s.mode === 'C').map(s => this._label(s));
    const chip = x => `<button type="button" class="cmp-chip${metric.k === x.k ? ' active' : ''}" data-metric="${x.k}">${x.label}</button>`;

    const comparison = pair
      ? `<div class="section-heading">Comparación — ${esc(this._label(months[1].s))} vs ${esc(this._label(months[0].s))}</div>
         ${this._pairTable(months, names, colorOf)}
         <p class="cmp-picker-hint">Dif. = ${esc(this._label(months[1].s))} comparado con ${esc(this._label(months[0].s))}: ▲ subió, ▼ bajó.</p>`
      : `<div class="section-heading">Comparación — ${metric.label} en ${months.length} meses</div>
         <div class="tm-metrics"><span class="cmp-picker-label">Comparar:</span>${this._METRICS.map(chip).join('')}</div>
         ${this._chart(months, names, metric)}`;

    body.innerHTML = `
      ${comparison}
      ${soloProd.length ? `<p class="cmp-picker-hint">${esc(soloProd.join(', '))}: reporte "Solo fábrica", no tiene Dibujo ni Aprobado.</p>` : ''}
      <div class="tm-months">
        ${months.map(m => `
          <div class="section-heading">Equipo de diseño — ${esc(this._label(m.s))}</div>
          ${this._summaryTable(names.filter(n => m.c.byDesigner[n]), m.c.byDesigner, m.c.team, colorOf)}`).join('')}
      </div>`;

    Tooltip.hide();
    if (!pair) this._bindChart(body, months, names, metric);
    body.querySelectorAll('[data-metric]').forEach(btn => {
      btn.addEventListener('click', () => { this._metric = btn.dataset.metric; this._renderTable(); });
    });
  },

  // ── Utilidades ─────────────────────────────────────────────

  _key(s)   { return `${s.year}_${String(s.month).padStart(2, '0')}`; },
  _label(s) { return `${MONTH_NAMES[s.month]} ${s.year}`; },
};
