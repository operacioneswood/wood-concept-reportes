// js/actualizaciones.js — "🔔 Actualizaciones" de Diseño
// Resumen imprimible de lo que se movió en diseño en un periodo: ítems nuevos, asignados,
// en dibujo, enviados a aprobación, aprobados, enviados a fábrica y pausados.
// Lee el historial de estados de la bitácora (portal.actividad). No usa tablas propias.
(function () {
  if (typeof VistaProyectos === 'undefined') return;
  var V = VistaProyectos;
  var LS = 'wc_actualizaciones_diseno';
  var MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  var ETAPAS = {
    'asignado':                 ['Asignado', '👤', 'asignado'],
    'en dibujo':                ['En dibujo', '✏️', 'dibujo'],
    'diseño':                   ['En dibujo', '✏️', 'dibujo'],
    'enviado a aprobación':     ['Enviado a aprobación', '📤', 'envio'],
    'revisión de constructivo': ['Aprobado (revisión de constructivo)', '✅', 'aprobado'],
    'enviado a fábrica':        ['Enviado a fábrica', '🏭', 'fabrica'],
    'correccion cotizacion':    ['Corrección de cotización', '🧾', null],
    'pendiente por obra':       ['Pendiente por obra', '⛔', 'obra'],
    'pend terceros':            ['Pendiente terceros', '⏳', 'obra']
  };
  var PAUSAS = ['pendiente por obra', 'pend terceros'];
  var ANTES_DISENO = ['sin asignar', 'asignado', 'en dibujo', 'diseño', 'enviado a aprobación', 'revisión de constructivo', 'correccion cotizacion', 'pend terceros', 'pendiente por obra', 'por asignar', 'proximos a entrar'];
  var GRUPOS = [['nuevo', 'Ítems nuevos'], ['asignado', 'Asignados'], ['dibujo', 'Pasaron a dibujo'], ['envio', 'Enviados a aprobación'],
    ['aprobado', 'Aprobados'], ['fabrica', 'Enviados a fábrica'], ['obra', 'Pausados']];
  // Las cargas iniciales desde ClickUp dejaron historial que no son cambios reales
  var CARGAS = [['2026-11-27T19:40:00Z', '2026-11-27T21:20:00Z'], ['2026-12-07T20:50:00Z', '2026-12-07T22:00:00Z']].map(function (c) { return [Date.parse(c[0]), Date.parse(c[1])]; });

  var S = { periodo: '7', desde: '', hasta: '', excluir: new Set(), items: [], err: null, cargando: false, seq: 0 };

  function h(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function corta(d) { return d.getDate() + ' ' + MESES[d.getMonth()]; }
  function larga(d) { return corta(d) + ' ' + d.getFullYear(); }
  function ultima() { try { var v = localStorage.getItem(LS); return v ? new Date(v) : null; } catch (e) { return null; } }

  function rango() {
    var to = new Date(), semana = new Date(Date.now() - 7 * 864e5);
    if (S.periodo === 'rango') return { from: S.desde ? new Date(S.desde + 'T00:00:00') : semana, to: S.hasta ? new Date(S.hasta + 'T23:59:59') : to };
    if (S.periodo === 'ultima') return { from: ultima() || semana, to: to };
    return { from: new Date(Date.now() - parseInt(S.periodo, 10) * 864e5), to: to };
  }

  async function todo(consulta) {
    var out = [];
    for (var i = 0; ; i += 1000) {
      var r = await consulta().range(i, i + 999);
      if (r.error) throw new Error('No se pudo leer la bitácora: ' + r.error.message);
      out = out.concat(r.data);
      if (r.data.length < 1000) return out;
    }
  }
  async function porIds(tabla, columnas, campo, ids) {
    var out = [];
    for (var i = 0; i < ids.length; i += 100) {
      var trozo = ids.slice(i, i + 100);
      out = out.concat(await todo(function () { return V.sb.from(tabla).select(columnas).in(campo, trozo).order(campo); }));
    }
    return out;
  }

  async function leer(r) {
    if (!V.sb) throw new Error('La bitácora todavía no está lista. Cierra y vuelve a abrir.');
    var ses = await V.sb.auth.getSession();
    if (!ses.data || !ses.data.session) throw new Error('Entra primero con Google en la pestaña Proyectos y vuelve a abrir Actualizaciones.');
    var desde = r.from.toISOString(), hasta = r.to.toISOString();
    var acts = await todo(function () { return V.sb.from('actividad').select('id,item_id,antes,despues,creado_en').eq('tipo', 'estado').gte('creado_en', desde).lte('creado_en', hasta).order('id'); });
    var nuevos = await todo(function () { return V.sb.from('items').select('id,creado_en').eq('tipo', 'op').gte('creado_en', desde).lte('creado_en', hasta).order('id'); });

    var eventos = new Map();
    function meter(id, ev) { if (!eventos.has(id)) eventos.set(id, []); eventos.get(id).push(ev); }
    nuevos.forEach(function (n) { meter(n.id, { ts: new Date(n.creado_en), label: 'Nuevo ítem', icon: '🆕', grupo: 'nuevo', previo: null }); });
    acts.forEach(function (a) {
      var e = ETAPAS[a.despues], t = Date.parse(a.creado_en);
      if (!e || a.antes === a.despues) return;
      if (CARGAS.some(function (c) { return t >= c[0] && t <= c[1]; })) return;
      if (PAUSAS.indexOf(a.despues) >= 0 && ANTES_DISENO.indexOf(a.antes) < 0) return;
      meter(a.item_id, { ts: new Date(a.creado_en), label: e[0], icon: e[1], grupo: e[2], previo: a.antes });
    });

    var ids = Array.from(eventos.keys());
    if (!ids.length) return [];
    var items = await porIds('items', 'id,nombre,tipo,padre_id,valores', 'id', ids);
    var ops = items.filter(function (i) { return i.tipo === 'op'; });
    var padres = Array.from(new Set(ops.map(function (i) { return i.padre_id; }).filter(Boolean)));
    var proyectos = new Map((await porIds('items', 'id,nombre', 'id', padres)).map(function (p) { return [p.id, p.nombre]; }));
    var usuarios = new Map((await todo(function () { return V.sb.from('usuarios').select('id,nombre').order('id'); })).map(function (u) { return [u.id, u.nombre]; }));
    var asignados = new Map();
    (await porIds('item_asignados', 'item_id,usuario_id', 'item_id', ops.map(function (i) { return i.id; }))).forEach(function (a) {
      if (!asignados.has(a.item_id)) asignados.set(a.item_id, []);
      if (usuarios.get(a.usuario_id)) asignados.get(a.item_id).push(usuarios.get(a.usuario_id));
    });

    var salida = [];
    ops.forEach(function (o) {
      var proj = proyectos.get(o.padre_id) || '(Sin proyecto)';
      if (/pr.ctica/i.test(o.nombre) || /pr.ctica/i.test(proj)) return;
      var lista = eventos.get(o.id).sort(function (a, b) { return a.ts - b.ts; })
        .filter(function (ev, i, arr) { return !i || ev.label !== arr[i - 1].label; });
      salida.push({ op: { noOp: (o.valores && o.valores.no_op) || '', name: o.nombre, quien: (asignados.get(o.id) || []).join(', ') }, proj: proj, eventos: lista });
    });
    return salida;
  }

  // ── Documento (vista previa e impresión) ──
  var CSS_DOC = [
    '.nv-sheet{font-family:"Segoe UI",Arial,sans-serif;color:#111;font-size:10pt;line-height:1.4;background:#fff;padding:18px 16px}',
    '.nv-title{border-bottom:2.5pt solid #8B1A1A;padding-bottom:8px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:flex-end;gap:12px}',
    '.nv-title h1{font-size:15pt;color:#8B1A1A;margin:0}', '.nv-per{font-size:9.5pt;color:#555;text-align:right}',
    '.nv-tiles{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 6px}',
    '.nv-tile{flex:1;min-width:105px;border:1px solid #d8d2cb;border-radius:6px;padding:8px 6px;text-align:center}',
    '.nv-tile b{display:block;font-size:20pt;line-height:1.1}', '.nv-tile span{font-size:8pt;color:#666;text-transform:uppercase}',
    '.nv-vacio{color:#888;font-style:italic;padding:14px 0}', '.nv-proj{margin:14px 0}',
    '.nv-proj-h{background:#1a1714;color:#fff;padding:7px 12px;font-weight:700;text-transform:uppercase;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    '.nv-proj-h span{font-weight:500;font-size:8.5pt;opacity:.8;text-transform:none;margin-left:8px}',
    '.nv-row{display:flex;gap:10px;padding:6px 4px;border-bottom:.5pt solid #e5e0da;break-inside:avoid}',
    '.nv-d{width:44px;flex:none;color:#666;font-size:9pt}', '.nv-i{width:18px;flex:none;text-align:center}', '.nv-t{flex:1}',
    '.nv-t b{color:#8B1A1A}', '.nv-quien{color:#666;font-size:8.5pt;margin-left:6px}', '.nv-et{font-weight:700}', '.nv-et small{font-weight:400;color:#666}',
    '.nv-prev0{color:#777}', '.nv-flecha{color:#999;margin:0 3px}', '.nv-foot{margin-top:14px;font-size:8pt;color:#999;text-align:right}'
  ].join('');
  var CSS_UI = [
    '.nov-btn{border:1px solid #d8d2cb;background:#fff;border-radius:8px;padding:6px 12px;font:600 13px Inter,sans-serif;cursor:pointer;white-space:nowrap;margin-left:6px;color:#1a1714}',
    '.nv-ov{position:fixed;inset:0;z-index:9000;background:rgba(20,16,12,.55);overflow:auto}',
    '.nv-card{background:#faf8f5;max-width:980px;margin:0 auto;min-height:100%;color:#1a1714}',
    '.nv-hdr{position:sticky;top:0;z-index:2;display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#1a1714;color:#fff;font-weight:700}',
    '.nv-x{background:none;border:0;color:#fff;font-size:22px;cursor:pointer;padding:0 6px}', '.nv-body{padding:14px 16px}',
    '.nv-ctl{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:10px}',
    '.nv-ctl label{display:flex;flex-direction:column;gap:3px;font-size:12px;font-weight:600;color:#6b645c}',
    '.nv-ctl select,.nv-ctl input[type=date]{font-size:15px;padding:7px 9px;border:1px solid #d8d2cb;border-radius:7px;background:#fff}',
    '.nv-projbox{border:1px solid #d8d2cb;border-radius:8px;background:#fff;padding:8px 12px;margin-bottom:10px;font-size:13px}',
    '.nv-projbox summary{cursor:pointer;font-weight:600}', '.nv-projbox label{display:flex;gap:8px;align-items:center;padding:4px 0}',
    '.nv-warn{font-size:13px;color:#92400e;background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;padding:8px 12px;margin-bottom:10px}',
    '#nv-prev{background:#e9e4dc;padding:12px;border-radius:8px}', '#nv-prev .nv-sheet{max-width:780px;margin:0 auto}'
  ].join('');

  function documento() {
    var r = rango();
    var sel = S.items.filter(function (it) { return !S.excluir.has(it.proj); });
    var fin = function (it) { return it.eventos[it.eventos.length - 1].ts; };
    var ultimo = {};
    sel.forEach(function (it) { if (!ultimo[it.proj] || fin(it) > ultimo[it.proj]) ultimo[it.proj] = fin(it); });
    var proyectos = Object.keys(ultimo).sort(function (a, b) { return ultimo[b] - ultimo[a]; });
    var tile = function (n, l) { return '<div class="nv-tile"><b>' + n + '</b><span>' + l + '</span></div>'; };
    var cuenta = function (g) { return sel.filter(function (it) { return it.eventos.some(function (e) { return e.grupo === g; }); }).length; };
    var out = '<div class="nv-sheet"><div class="nv-title"><h1>Resumen de actualizaciones — Diseño</h1><div class="nv-per">'
      + larga(r.from) + ' – ' + larga(r.to) + '<br>Generado el ' + larga(new Date()) + '</div></div>';
    if (!sel.length) return out + '<div class="nv-vacio">' + (S.cargando ? 'Leyendo la bitácora…' : 'No hay movimientos de diseño en este periodo.') + '</div></div>';
    out += '<div class="nv-tiles">' + tile(proyectos.length, 'Proyectos con actividad') + GRUPOS.map(function (g) { return tile(cuenta(g[0]), g[1]); }).join('') + '</div>';
    proyectos.forEach(function (p) {
      var lista = sel.filter(function (it) { return it.proj === p; }).sort(function (a, b) { return fin(b) - fin(a); });
      out += '<div class="nv-proj"><div class="nv-proj-h">' + h(p) + '<span>' + lista.length + (lista.length === 1 ? ' ítem' : ' ítems') + '</span></div>';
      lista.forEach(function (it) {
        var u = it.eventos[it.eventos.length - 1], partes = [];
        if (it.eventos[0].previo) partes.push('<span class="nv-prev0">' + h((ETAPAS[it.eventos[0].previo] || [it.eventos[0].previo])[0]) + '</span>');
        it.eventos.forEach(function (e) { partes.push('<span class="nv-et">' + h(e.label) + ' <small>' + corta(e.ts) + '</small></span>'); });
        out += '<div class="nv-row"><div class="nv-d">' + corta(u.ts) + '</div><div class="nv-i">' + u.icon + '</div><div class="nv-t"><b>'
          + h(it.op.noOp || '—') + '</b> · ' + h(it.op.name) + (it.op.quien ? '<span class="nv-quien">' + h(it.op.quien) + '</span>' : '')
          + '<br>' + partes.join('<span class="nv-flecha">→</span>') + '</div></div>';
      });
      out += '</div>';
    });
    return out + '<div class="nv-foot">Wood Concept · Diseño · Fuente: historial de la bitácora</div></div>';
  }

  // ── Ventana ──
  function el(id) { return document.getElementById(id); }
  function pintar(soloVista) {
    if (!el('nv-overlay')) return;
    el('nv-warn').innerHTML = S.err ? '<div class="nv-warn">⚠ ' + h(S.err) + '</div>' : '';
    var nombres = Array.from(new Set(S.items.map(function (it) { return it.proj; }))).sort(function (a, b) { return a.localeCompare(b); });
    var n = nombres.filter(function (p) { return !S.excluir.has(p); }).length;
    el('nv-projsum').textContent = 'Proyectos: ' + (n === nombres.length ? 'todos' : n + ' de ' + nombres.length) + ' (' + nombres.length + ' con actividad)';
    if (!soloVista) el('nv-projlist').innerHTML = nombres.map(function (p) {
      return '<label><input type="checkbox" data-proj="' + h(p) + '"' + (S.excluir.has(p) ? '' : ' checked') + '> ' + h(p) + '</label>';
    }).join('');
    el('nv-prev').innerHTML = documento();
  }
  async function recargar() {
    var seq = ++S.seq;
    S.cargando = true; S.err = null; S.items = []; pintar();
    try {
      var items = await leer(rango());
      if (seq !== S.seq) return;
      S.items = items;
    } catch (e) {
      if (seq !== S.seq) return;
      S.err = e.message || String(e);
    }
    S.cargando = false; pintar();
  }
  function cerrar() { var o = el('nv-overlay'); if (o) o.remove(); document.body.style.overflow = ''; S.seq++; }
  function imprimir() {
    if (S.cargando || S.err) return;
    var win = window.open('', '_blank', 'width=900,height=800');
    if (!win) { alert('Permite ventanas emergentes para imprimir.'); return; }
    win.document.write('<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Actualizaciones de Diseño</title><style>@page{size:letter portrait;margin:0.6in 0.7in} body{margin:0} '
      + CSS_DOC + ' .nv-sheet{padding:0}</style></head><body>' + documento() + '</body></html>');
    win.document.close();
    win.focus();
    try { localStorage.setItem(LS, new Date().toISOString()); } catch (e) { /* sin almacenamiento */ }
    setTimeout(function () { win.print(); }, 300);
  }
  function abrir() {
    cerrar();
    S.periodo = '7'; S.desde = ''; S.hasta = ''; S.excluir = new Set();
    var ov = document.createElement('div');
    ov.className = 'nv-ov'; ov.id = 'nv-overlay';
    var u = ultima();
    ov.innerHTML = '<div class="nv-card"><div class="nv-hdr"><span>🔔 Actualizaciones de Diseño</span><button type="button" class="nv-x" data-a="close" title="Cerrar">✕</button></div>'
      + '<div class="nv-body"><div class="nv-ctl"><label>Periodo<select data-f="periodo"><option value="7">Últimos 7 días</option><option value="14">Últimos 14 días</option><option value="30">Últimos 30 días</option>'
      + '<option value="ultima">Desde la última impresión' + (u ? ' (' + corta(u) + ')' : ' (aún no hay: usa 7 días)') + '</option><option value="rango">Rango de fechas…</option></select></label>'
      + '<span id="nv-rango" style="display:none;gap:8px"><label>Desde <input type="date" data-f="desde"></label><label>Hasta <input type="date" data-f="hasta"></label></span>'
      + '<button type="button" class="btn-primary" data-a="print">🖨 Imprimir informe</button></div>'
      + '<div id="nv-warn"></div><details class="nv-projbox"><summary id="nv-projsum">Proyectos</summary><div id="nv-projlist"></div></details><div id="nv-prev"></div></div></div>';
    ov.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t.dataset.f === 'periodo') { S.periodo = t.value; el('nv-rango').style.display = t.value === 'rango' ? 'flex' : 'none'; recargar(); }
      else if (t.dataset.f) { S[t.dataset.f] = t.value; recargar(); }
      else if (t.dataset.proj !== undefined) { if (t.checked) S.excluir.delete(t.dataset.proj); else S.excluir.add(t.dataset.proj); pintar(true); }
    });
    ov.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'close') cerrar(); else if (b.dataset.a === 'print') imprimir();
    });
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    recargar();
  }

  var st = document.createElement('style');
  st.textContent = CSS_UI + CSS_DOC;
  document.head.appendChild(st);
  var btn = document.getElementById('btn-actualizaciones');
  if (btn) btn.addEventListener('click', abrir);
})();
