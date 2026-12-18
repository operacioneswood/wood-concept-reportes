// ─────────────────────────────────────────────────────────────
// js/reporte_ventas.js — Reporte de ventas en PDF (bitácora de Ventas)
//
// Se sube el Excel de ventas ("BASE DE DATOS": MES, CLIENTE, PRODUCTO, PRECIO DE VENTA, con un
// renglón "2026" donde empieza cada año nuevo) y sale un PDF con:
//   · por cada año: resumen, clientes y productos (3 páginas)
//   · un comparativo entre años (3 páginas), que crece solo cuando se agregan 2027, 2028…
//
// PRIVACIDAD: el Excel se lee en la memoria del navegador, el PDF se arma ahí mismo y NADA se
// sube ni se guarda (ni en la base, ni en el navegador, ni en ningún servidor). Al cerrar la
// ventana todo se descarta. Solo se descargan las librerías (código) la primera vez.
//
// Este archivo también se puede cargar solo para probar:
//   WCReporteVentas.leerExcel(arrayBuffer) → { filas, anios, avisos, … }
//   WCReporteVentas.crearPDF(filas, { anios, comparativo }) → Uint8Array
// ─────────────────────────────────────────────────────────────
(function () {
  'use strict';

  const LIBS = {
    xlsx: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
    pdf: 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
  };
  const cargarScript = src => new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => mal(new Error('No se pudo cargar una librería. Revisa el internet.'));
    document.head.appendChild(s);
  });
  async function libs() {
    if (!window.XLSX) await cargarScript(LIBS.xlsx);
    if (!window.PDFLib) await cargarScript(LIBS.pdf);
  }

  // ── Colores (paleta validada: categórica en orden fijo, texto en tintas neutras) ──
  const INK = '#191919', SEC = '#666666', GRID = '#e7e7e7', BASE = '#c2c2c2', TILE = '#f4f4f4';
  const CAT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
  const OTROS = '#b5b5b5', POS = '#257de0', NEG = '#ec4647', UP = '#006c10', DOWN = '#c0262c';
  const W = 792, H = 612, M = 36;                      // carta horizontal
  const MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const MES3 = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  // ── Utilidades ───────────────────────────────────────────
  const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const RE_MES = /^(ENE(RO)?|FEB(RERO)?|MAR(ZO)?|ABR(IL)?|MAY(O)?|JUN(IO)?|JUL(IO)?|AGO(STO)?|SEP(T|TIEMBRE)?|SET(IEMBRE)?|OCT(UBRE)?|NOV(IEMBRE)?|DIC(IEMBRE)?)\.?$/;
  function mesNum(s) {
    const n = norm(s);
    if (!RE_MES.test(n)) return 0;
    const t = n.slice(0, 3);
    return ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'].indexOf(t === 'SET' ? 'SEP' : t) + 1;
  }
  function numero(v) {
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    if (v == null) return NaN;
    let s = String(v).replace(/[$\s]/g, '');
    if (!s) return NaN;
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');      // 1.234,56
    else s = s.replace(/,/g, '');                                                               // 1,234.56
    const n = parseFloat(s);
    return isFinite(n) ? n : NaN;
  }
  const fmtM = v => (v < 0 ? '-' : '') + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
  const fmtK = v => {
    const a = Math.abs(v), s = v < 0 ? '-' : '';
    if (a >= 1e6) return s + '$' + +(a / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return s + '$' + +(a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K';
    return s + '$' + Math.round(a);
  };
  const pctStr = (v, dec = 1) => (v * 100).toFixed(dec) + '%';
  const delta = (a, b) => (b ? (a - b) / b : null);
  const deltaStr = d => (d == null ? '—' : (d >= 0 ? '+' : '') + (d * 100).toFixed(1) + '%');
  const san = s => String(s == null ? '' : s).replace(/\s+/g, ' ').replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g, '?');
  const mediana = arr => { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  const suma = (arr, f) => arr.reduce((s, x) => s + (f ? f(x) : x), 0);

  // ── 1) Leer el Excel ─────────────────────────────────────
  // Año de cada renglón: los primeros datos son del año anterior al primer renglón que dice "2026";
  // cada renglón con un año nuevo lo cambia; y si pasa de Diciembre a Enero sin renglón de año, también.
  async function leerExcel(buf, opc = {}) {
    await libs();
    const wb = window.XLSX.read(buf, { type: 'array' });
    let hallado = null;
    for (const nombre of wb.SheetNames) {
      const filas = window.XLSX.utils.sheet_to_json(wb.Sheets[nombre], { header: 1, raw: true, defval: null, blankrows: true });
      for (let i = 0; i < Math.min(filas.length, 40) && !hallado; i++) {
        const ns = (filas[i] || []).map(norm);
        const iM = ns.indexOf('MES'), iC = ns.indexOf('CLIENTE'), iP = ns.indexOf('PRODUCTO');
        let iV = ns.findIndex(x => x.startsWith('PRECIO'));
        if (iV < 0) iV = ns.findIndex(x => x === 'MONTO' || x === 'VALOR' || x === 'VENTA' || x === 'IMPORTE');
        if (iM >= 0 && iC >= 0 && iP >= 0 && iV >= 0) hallado = { nombre, filas, hdr: i, iM, iC, iP, iV };
      }
      if (hallado) break;
    }
    if (!hallado) throw new Error('No encontré la tabla de ventas. Necesito una hoja con las columnas MES, CLIENTE, PRODUCTO y PRECIO DE VENTA.');
    const { filas, hdr, iM, iC, iP, iV } = hallado;
    const esAnio = r => { const v = r[iM]; const s = String(v == null ? '' : v).trim(); return /^20\d\d$/.test(s) && r.every((x, k) => k === iM || x == null || String(x).trim() === '') ? +s : 0; };
    let primera = 0;
    for (let i = hdr + 1; i < filas.length && !primera; i++) primera = esAnio(filas[i] || []);
    const inicial = opc.anioInicial || (primera ? primera - 1 : new Date().getFullYear());
    const avisos = [];
    const out = [];
    let anio = inicial, prev = 0, ignoradas = 0, autoCambio = 0;
    for (let i = hdr + 1; i < filas.length; i++) {
      const r = filas[i] || [];
      const marca = esAnio(r);
      if (marca) { anio = marca; prev = 0; continue; }
      const mes = mesNum(r[iM]);
      if (!mes) { if (r[iM] != null && String(r[iM]).trim() && !/^total/i.test(String(r[iM]).trim())) { ignoradas++; if (avisos.length < 4) avisos.push('Fila ' + (i + 1) + ': "' + String(r[iM]).trim().slice(0, 30) + '" no es un mes; se ignoró.'); } continue; }
      const monto = numero(r[iV]);
      if (!isFinite(monto) || monto === 0) { if (r[iV] != null && String(r[iV]).trim()) { ignoradas++; if (avisos.length < 4) avisos.push('Fila ' + (i + 1) + ': el precio "' + String(r[iV]).trim().slice(0, 20) + '" no es un número; se ignoró.'); } continue; }
      if (prev >= 11 && mes <= 2) { anio++; autoCambio++; }
      prev = mes;
      const cli = String(r[iC] == null ? '' : r[iC]).replace(/\s+/g, ' ').trim() || 'Sin cliente';
      const prod = String(r[iP] == null ? '' : r[iP]).replace(/\s+/g, ' ').trim() || 'Sin producto';
      out.push({ anio, mes, cli, cliKey: norm(cli), prod, prodKey: norm(prod), monto, fila: i + 1 });
    }
    if (!out.length) throw new Error('La tabla no tiene ventas con mes y precio.');
    if (autoCambio) avisos.push('Pasé a un año nuevo ' + autoCambio + ' vez/veces porque los meses volvieron a Enero sin un renglón con el año.');
    const anios = [...new Set(out.map(f => f.anio))].sort((a, b) => a - b);
    return { filas: out, anios, hoja: hallado.nombre, anioInicial: inicial, hayMarca: !!primera, avisos, ignoradas };
  }

  // ── 2) Calcular ──────────────────────────────────────────
  function calcular(filas, anios) {
    const todos = [...new Set(filas.map(f => f.anio))].sort((a, b) => a - b);
    // productos: los 5 de más monto en todo el archivo tienen color propio; el resto es "Otros"
    const pt = new Map();
    for (const f of filas) { const o = pt.get(f.prodKey) || { key: f.prodKey, nombre: f.prod, total: 0 }; o.total += f.monto; pt.set(f.prodKey, o); }
    const prods = [...pt.values()].sort((a, b) => b.total - a.total);
    const colorProd = new Map(prods.map((p, i) => [p.key, i < 5 ? CAT[i] : OTROS]));
    const nombreProd = new Map(prods.map(p => [p.key, p.nombre]));
    const principales = prods.slice(0, 5).map(p => p.key);
    const colorAnio = a => CAT[todos.indexOf(a) % CAT.length];

    const Y = anios.map(anio => {
      const fs = filas.filter(f => f.anio === anio);
      const total = suma(fs, f => f.monto), n = fs.length;
      const porMes = Array.from({ length: 12 }, () => ({ total: 0, n: 0 }));
      const porMesProd = Array.from({ length: 12 }, () => new Map());
      const cli = new Map(), prd = new Map();
      for (const f of fs) {
        const m = porMes[f.mes - 1]; m.total += f.monto; m.n++;
        porMesProd[f.mes - 1].set(f.prodKey, (porMesProd[f.mes - 1].get(f.prodKey) || 0) + f.monto);
        const c = cli.get(f.cliKey) || { key: f.cliKey, nombre: f.cli, total: 0, n: 0, prod: new Map() };
        c.total += f.monto; c.n++; c.prod.set(f.prodKey, (c.prod.get(f.prodKey) || 0) + 1); cli.set(f.cliKey, c);
        const p = prd.get(f.prodKey) || { key: f.prodKey, nombre: f.prod, total: 0, n: 0 };
        p.total += f.monto; p.n++; prd.set(f.prodKey, p);
      }
      const ultimoMes = Math.max(...fs.map(f => f.mes));
      const clientes = [...cli.values()].sort((a, b) => b.total - a.total);
      const productos = [...prd.values()].sort((a, b) => b.total - a.total);
      let mejor = 0, bajo = 0;
      for (let i = 0; i < ultimoMes; i++) { if (porMes[i].total > porMes[mejor].total) mejor = i; if (porMes[i].total < porMes[bajo].total) bajo = i; }
      let acc = 0;
      const acum = porMes.map((m, i) => (i < ultimoMes ? (acc += m.total) : null));
      const mayor = fs.reduce((a, f) => (!a || f.monto > a.monto ? f : a), null);
      return { anio, color: colorAnio(anio), filas: fs, total, n, ticket: total / n, mediana: mediana(fs.map(f => f.monto)), porMes, porMesProd, ultimoMes, clientes, productos, mejor, bajo, acum, mayor, top5: suma(clientes.slice(0, 5), c => c.total) / total };
    });
    return { Y, todos, prods, colorProd, nombreProd, principales, colorAnio };
  }

  // ── 3) Dibujo (pdf-lib, todo en vectores → nítido al imprimir y al acercar) ──
  const rgbH = h => { const n = parseInt(h.slice(1), 16); return window.PDFLib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
  const luz = h => { const n = parseInt(h.slice(1), 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
  const sobre = h => (luz(h) > 0.6 ? INK : '#ffffff');

  function pagina(D) {
    const page = D.doc.addPage([W, H]);
    const F = D.F;
    const P = {
      page,
      ancho(s, size, bold) { return (bold ? F.b : F.r).widthOfTextAtSize(san(s), size); },
      ajustar(s, size, bold, maxW) {
        let t = san(s); const f = bold ? F.b : F.r;
        if (f.widthOfTextAtSize(t, size) <= maxW) return t;
        while (t.length > 1 && f.widthOfTextAtSize(t + '…', size) > maxW) t = t.slice(0, -1);
        return t + '…';
      },
      text(s, x, y, o = {}) {
        const size = o.size || 9, bold = !!o.bold, f = bold ? F.b : F.r;
        const t = o.maxW ? P.ajustar(s, size, bold, o.maxW) : san(s);
        const w = f.widthOfTextAtSize(t, size);
        const xx = o.align === 'r' ? x - w : o.align === 'c' ? x - w / 2 : x;
        page.drawText(t, { x: xx, y: H - y, size, font: f, color: rgbH(o.color || INK) });
        return w;
      },
      rect(x, y, w, h, color) { page.drawRectangle({ x, y: H - y - h, width: w, height: h, color: rgbH(color) }); },
      line(x1, y1, x2, y2, color, th, dash) {
        page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: th || 0.5, color: rgbH(color || GRID), dashArray: dash });
      },
      path(d, fill, stroke, sw) {
        page.drawSvgPath(d, { x: 0, y: H, color: fill ? rgbH(fill) : undefined, borderColor: stroke ? rgbH(stroke) : undefined, borderWidth: stroke ? (sw || 1) : 0 });
      },
      circle(cx, cy, r, fill) { page.drawCircle({ x: cx, y: H - cy, size: r, color: rgbH(fill) }); },
      // barra con la punta redondeada del lado del dato (arriba o a la derecha), pegada a la línea base
      barraV(x, yTop, w, h, color, redondea = true) {
        if (h <= 0.3) return;
        const r = redondea ? Math.min(3, w / 2, h) : 0, yb = yTop + h;
        P.path(r ? `M${x},${yb} L${x},${yTop + r} Q${x},${yTop} ${x + r},${yTop} L${x + w - r},${yTop} Q${x + w},${yTop} ${x + w},${yTop + r} L${x + w},${yb} Z`
          : `M${x},${yb} L${x},${yTop} L${x + w},${yTop} L${x + w},${yb} Z`, color);
      },
      barraH(x, y, w, h, color, redondea = true) {
        if (w <= 0.3) return;
        const r = redondea ? Math.min(3, h / 2, w) : 0, xr = x + w;
        P.path(r ? `M${x},${y} L${xr - r},${y} Q${xr},${y} ${xr},${y + r} L${xr},${y + h - r} Q${xr},${y + h} ${xr - r},${y + h} L${x},${y + h} Z`
          : `M${x},${y} L${xr},${y} L${xr},${y + h} L${x},${y + h} Z`, color);
      },
    };
    return P;
  }

  function escala(max, n) {
    const raw = Math.max(max, 1) / (n || 4), mag = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / mag;
    const paso = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
    const top = Math.ceil(max / paso - 1e-9) * paso, ticks = [];
    for (let t = 0; t <= top + 1e-9; t += paso) ticks.push(t);
    return { max: top || paso, ticks };
  }

  function titulo(P, txt, x, y, sub) {
    P.text(txt, x, y, { size: 10.5, bold: true });
    if (sub) P.text(sub, x, y + 11, { size: 7.5, color: SEC });
  }
  function leyenda(P, x, y, items, maxW) {
    let cx = x, cy = y;
    for (const it of items) {
      const w = P.ancho(it.label, 8) + 16 + 12;
      if (maxW && cx + w > x + maxW) { cx = x; cy += 13; }
      P.rect(cx, cy - 6.5, 8, 8, it.color); P.text(it.label, cx + 12, cy, { size: 8, color: INK });
      cx += w;
    }
    return cy;
  }
  function cabecera(P, titulo1, sub, color) {
    P.rect(M, 28, 5, 24, color || INK);
    P.text(titulo1, M + 13, 47, { size: 22, bold: true });
    P.text(sub, M + 13 + P.ancho(titulo1, 22, true) + 12, 47, { size: 11, color: SEC });
    P.text('Wood Concept · Reporte de ventas', W - M, 40, { size: 8, color: SEC, align: 'r' });
  }
  function kpi(P, x, y, w, h, etiqueta, valor, nota) {
    P.path(`M${x + 6},${y} L${x + w - 6},${y} Q${x + w},${y} ${x + w},${y + 6} L${x + w},${y + h - 6} Q${x + w},${y + h} ${x + w - 6},${y + h} L${x + 6},${y + h} Q${x},${y + h} ${x},${y + h - 6} L${x},${y + 6} Q${x},${y} ${x + 6},${y} Z`, TILE);
    P.text(etiqueta, x + 10, y + 15, { size: 7, bold: true, color: SEC, maxW: w - 16 });
    P.text(valor, x + 10, y + 36, { size: 17, bold: true, maxW: w - 16 });
    if (nota) P.text(nota, x + 10, y + 50, { size: 7.5, color: SEC, maxW: w - 16 });
  }
  function envolver(P, texto, size, maxW) {
    const palabras = san(texto).split(' '), lineas = [];
    let cur = '';
    for (const p of palabras) {
      const t = cur ? cur + ' ' + p : p;
      if (P.ancho(t, size) > maxW && cur) { lineas.push(cur); cur = p; } else cur = t;
    }
    if (cur) lineas.push(cur);
    return lineas;
  }
  function viñetas(P, x, y, w, lineas, o = {}) {
    const size = o.size || 8.5, paso = size + 4;
    let cy = y;
    for (const t of lineas) {
      const ls = envolver(P, t, size, w - 10);
      P.text('•', x, cy, { size, color: SEC });
      ls.forEach((l, i) => { P.text(l, x + 9, cy + i * (size + 1.5), { size }); });
      cy += ls.length * (size + 1.5) + (paso - size - 1.5);
    }
    return cy;
  }

  // Tabla sencilla: cols [{t, w, a:'l'|'r'}], filas [[...]], o.negrita = Set de filas, o.delta = Set de columnas con ±%
  function tabla(P, x, y, cols, filas, o = {}) {
    const rh = o.rh || 15, size = o.size || 8;
    let cx = x;
    const xs = cols.map(c => { const v = cx; cx += c.w; return v; });
    cols.forEach((c, i) => {
      const tx = c.a === 'r' ? xs[i] + c.w - 4 : xs[i] + 3;
      P.text(c.t, tx, y + 9, { size: 7, bold: true, color: SEC, align: c.a === 'r' ? 'r' : 'l', maxW: c.w - 6 });
    });
    P.line(x, y + 14, cx, y + 14, BASE, 0.8);
    filas.forEach((f, r) => {
      const yy = y + 14 + rh * (r + 1) - 4.5, neg = o.negrita && o.negrita.has(r);
      f.forEach((v, i) => {
        const c = cols[i], tx = c.a === 'r' ? xs[i] + c.w - 4 : xs[i] + 3;
        let col = INK;
        if (o.delta && o.delta.has(i) && typeof v === 'string' && /^[+-]\d/.test(v)) col = v[0] === '+' ? UP : DOWN;
        P.text(v, tx, yy, { size, bold: neg || (o.delta && o.delta.has(i)), color: col, align: c.a === 'r' ? 'r' : 'l', maxW: c.w - 6 });
      });
      P.line(x, y + 14 + rh * (r + 1), cx, y + 14 + rh * (r + 1), GRID, 0.5);
    });
    return y + 14 + rh * filas.length;
  }

  // Columnas (una serie, varias agrupadas o apiladas)
  function colChart(P, b, cats, series, o = {}) {
    const padL = 40, padB = 15, padT = 12, padR = 6;
    const x0 = b.x + padL, y0 = b.y + padT, pw = b.w - padL - padR, ph = b.h - padT - padB;
    const tot = cats.map((_, i) => (o.stack ? suma(series, s => s.values[i] || 0) : Math.max(0, ...series.map(s => s.values[i] || 0))));
    const { max, ticks } = escala(Math.max(...tot, 1), 4);
    const Yv = v => y0 + ph - (v / max) * ph;
    ticks.forEach(t => { const yy = Yv(t); P.line(x0, yy, x0 + pw, yy, t === 0 ? BASE : GRID, t === 0 ? 0.9 : 0.5); P.text(fmtK(t), x0 - 5, yy + 2.5, { size: 7, color: SEC, align: 'r' }); });
    const gw = pw / cats.length, nS = o.stack ? 1 : series.length;
    const bw = Math.min(o.stack ? 30 : 30, (gw * 0.78 - (nS - 1) * 2) / nS);
    cats.forEach((c, i) => {
      const cx = x0 + gw * i + gw / 2;
      P.text(c, cx, y0 + ph + 11, { size: 7.5, color: SEC, align: 'c' });
      if (o.stack) {
        const vis = series.map((s, k) => ({ s, k, v: s.values[i] || 0 })).filter(z => z.v > 0);
        let acc = 0;
        vis.forEach((z, j) => {
          const yt = Yv(acc + z.v), yb = Yv(acc), gap = j ? 1.2 : 0;
          P.barraV(cx - bw / 2, yt + gap, bw, Math.max(0, yb - yt - gap), z.s.color, j === vis.length - 1);
          acc += z.v;
        });
      } else {
        const total = nS * bw + (nS - 1) * 2, ini = cx - total / 2;
        series.forEach((s, k) => {
          const v = s.values[i] || 0, yt = Yv(v), bx = ini + k * (bw + 2);
          P.barraV(bx, yt, bw, Yv(0) - yt, (o.colorPorCat && o.colorPorCat[i]) || s.color);
          if (o.marcas && o.marcas.has(i) && k === 0) P.text(o.marcas.get(i), bx + bw / 2, yt - 3, { size: 7, bold: true, align: 'c' });
        });
      }
    });
    if (o.promedio) { const yy = Yv(o.promedio); P.line(x0, yy, x0 + pw, yy, SEC, 0.8, [3, 2]); }
  }

  // Barras horizontales ordenadas, con monto y % al lado
  function barH(P, b, items, color, o = {}) {
    const n = items.length, rowH = Math.min(o.rowH || 26, b.h / n), labW = o.labW || 135;
    const rw = Math.max(...items.map(it => P.ancho(it.val, 8, true) + 6 + P.ancho(it.pct || '', 7.5)), 20);
    const x0 = b.x + labW + 6, maxBar = b.w - labW - 6 - rw - 8, max = Math.max(...items.map(i => i.value), 1);
    P.line(x0, b.y, x0, b.y + rowH * n, BASE, 0.9);
    items.forEach((it, i) => {
      const yc = b.y + rowH * i + rowH / 2, bh = Math.min(13, rowH * 0.62), w = Math.max(1.5, it.value / max * maxBar);
      P.text(it.label, b.x + labW, yc + 2.8, { size: 8, align: 'r', maxW: labW - 2, color: it.gris ? SEC : INK });
      P.barraH(x0, yc - bh / 2, w, bh, it.color || color);
      const tw = P.text(it.val, x0 + w + 5, yc + 2.8, { size: 8, bold: true });
      if (it.pct) P.text(it.pct, x0 + w + 5 + tw + 5, yc + 2.8, { size: 7.5, color: SEC });
    });
    return rowH;
  }
  // Barras horizontales apiladas (cantidad de ventas por producto), alineadas con barH de al lado
  function stackH(P, b, rows, keys, colorOf, o = {}) {
    const n = rows.length, rowH = Math.min(o.rowH || 26, b.h / n), labW = o.labW || 0, x0 = b.x + labW + (labW ? 6 : 4);
    const fm = o.fmt || (v => String(v)), minW = o.fmt ? 30 : 11;
    const max = Math.max(...rows.map(r => suma(keys, k => r.parts.get(k) || 0)), 1), maxBar = b.w - labW - (labW ? 6 : 4) - (o.fmt ? 52 : 30);
    P.line(x0, b.y, x0, b.y + rowH * n, BASE, 0.9);
    rows.forEach((r, i) => {
      const yc = b.y + rowH * i + rowH / 2, bh = Math.min(13, rowH * 0.62);
      if (labW) P.text(r.label, b.x + labW, yc + 2.8, { size: 8, align: 'r', maxW: labW - 2 });
      let cx = x0, total = 0;
      const vis = keys.filter(k => (r.parts.get(k) || 0) > 0);
      vis.forEach((k, j) => {
        const v = r.parts.get(k), w = v / max * maxBar - (j ? 1.2 : 0), c = colorOf(k);
        P.barraH(cx + (j ? 1.2 : 0), yc - bh / 2, Math.max(w, 1), bh, c, j === vis.length - 1);
        if (w >= minW) P.text(fm(v), cx + (j ? 1.2 : 0) + w / 2, yc + 2.6, { size: 7, bold: true, align: 'c', color: sobre(c) });
        cx += v / max * maxBar; total += v;
      });
      P.text(fm(total), cx + 5, yc + 2.8, { size: 8, bold: true });
    });
  }
  // Una barra 100% dividida en partes, con el % dentro
  function segBar(P, b, partes, o = {}) {
    const total = suma(partes, p => p.value) || 1, bh = o.h || 20;
    if (o.titulo) P.text(o.titulo, b.x, b.y + 7, { size: 8.5, bold: true });
    const y = b.y + (o.titulo ? 13 : 0);
    let cx = b.x;
    const vis = partes.filter(p => p.value > 0);
    vis.forEach((p, j) => {
      const w = p.value / total * b.w - (j ? 1.5 : 0);
      P.rect(cx + (j ? 1.5 : 0), y, Math.max(w, 1), bh, p.color);
      if (w >= 34) P.text(pctStr(p.value / total, 0), cx + (j ? 1.5 : 0) + w / 2, y + bh / 2 + 3, { size: 8, bold: true, align: 'c', color: sobre(p.color) });
      cx += p.value / total * b.w;
    });
    return y + bh;
  }
  // Líneas por año (acumulado), con el nombre al final de cada línea
  function lineas(P, b, series, o = {}) {
    const padL = 40, padB = 15, padT = 12, padR = o.padR || 74;
    const x0 = b.x + padL, y0 = b.y + padT, pw = b.w - padL - padR, ph = b.h - padT - padB;
    const maxV = Math.max(1, ...series.map(s => Math.max(...s.values.filter(v => v != null))));
    const { max, ticks } = escala(maxV, 4), Yv = v => y0 + ph - (v / max) * ph, gw = pw / 11;
    ticks.forEach(t => { const yy = Yv(t); P.line(x0, yy, x0 + pw, yy, t === 0 ? BASE : GRID, t === 0 ? 0.9 : 0.5); P.text(fmtK(t), x0 - 5, yy + 2.5, { size: 7, color: SEC, align: 'r' }); });
    MES3.forEach((m, i) => P.text(gw < 24 ? m[0] : m, x0 + gw * i, y0 + ph + 11, { size: 7.5, color: SEC, align: 'c' }));
    const fines = [];
    series.forEach(s => {
      let d = '', ult = -1;
      s.values.forEach((v, i) => { if (v == null) return; d += (d ? ' L' : 'M') + (x0 + gw * i) + ',' + Yv(v); ult = i; });
      P.path(d, null, s.color, 2);
      if (ult >= 0) { P.circle(x0 + gw * ult, Yv(s.values[ult]), 4, '#ffffff'); P.circle(x0 + gw * ult, Yv(s.values[ult]), 3, s.color); fines.push({ s, x: x0 + gw * ult, y: Yv(s.values[ult]), v: s.values[ult] }); }
    });
    fines.sort((a, c) => a.y - c.y);
    for (let i = 1; i < fines.length; i++) if (fines[i].y - fines[i - 1].y < 11) fines[i].y = fines[i - 1].y + 11;
    fines.forEach(f => {
      P.circle(f.x + 9, f.y - 0.5, 3, f.s.color);
      P.text(f.s.name + '  ' + fmtK(f.v), f.x + 15, f.y + 2.5, { size: 7.5, bold: true, maxW: padR + 8 });
    });
  }
  // Columnas hacia arriba (más) y hacia abajo (menos) alrededor del cero
  function divCols(P, b, cats, valores, etiquetas) {
    const padL = 40, padB = 15, padT = 22, padR = 6;
    const x0 = b.x + padL, y0 = b.y + padT, pw = b.w - padL - padR, ph = b.h - padT - padB;
    const mx = Math.max(1, ...valores.map(v => Math.abs(v || 0)));
    const { max, ticks } = escala(mx, 2), Yv = v => y0 + ph / 2 - (v / max) * (ph / 2);
    const todos = [...ticks.map(t => -t).reverse(), ...ticks.slice(1)];
    todos.forEach(t => { const yy = Yv(t); P.line(x0, yy, x0 + pw, yy, t === 0 ? BASE : GRID, t === 0 ? 0.9 : 0.5); P.text(fmtK(t), x0 - 5, yy + 2.5, { size: 7, color: SEC, align: 'r' }); });
    const gw = pw / cats.length, bw = Math.min(24, gw * 0.7);
    cats.forEach((c, i) => {
      const cx = x0 + gw * i + gw / 2, v = valores[i];
      P.text(c, cx, y0 + ph + 11, { size: 7.5, color: SEC, align: 'c' });
      if (!v) return;
      if (v > 0) P.barraV(cx - bw / 2, Yv(v), bw, Yv(0) - Yv(v), POS);
      else { const h = Yv(v) - Yv(0); P.rect(cx - bw / 2, Yv(0), bw, h, NEG); }
      if (etiquetas && etiquetas[i] && Math.abs(v) >= mx * 0.18) P.text(etiquetas[i], cx, v > 0 ? Yv(v) - 3 : Yv(v) + 8, { size: 6.5, bold: true, align: 'c' });
    });
  }

  // ── Páginas ──────────────────────────────────────────────
  function paginaResumen(D, A) {
    const P = pagina(D);
    cabecera(P, 'Ventas ' + A.anio, 'Resumen del año', A.color);
    const parcial = A.ultimoMes < 12, tx = 36, tw = 136, th = 60, gap = 10;
    const mejorM = A.porMes[A.mejor], bajoM = A.porMes[A.bajo];
    const tiles = [
      ['TOTAL VENDIDO', fmtM(A.total), A.n + ' ventas' + (parcial ? ' · hasta ' + MES[A.ultimoMes - 1] : '')],
      ['VENTA PROMEDIO', fmtM(A.ticket), 'Mediana ' + fmtM(A.mediana)],
      ['CLIENTES / PROYECTOS', String(A.clientes.length), 'Promedio ' + fmtK(A.total / A.clientes.length) + ' por cliente'],
      ['MEJOR MES', MES[A.mejor], fmtM(mejorM.total) + ' · ' + pctStr(mejorM.total / A.total, 0) + ' del año'],
      ['MES MÁS BAJO', MES[A.bajo], fmtM(bajoM.total) + ' · ' + pctStr(bajoM.total / A.total, 0) + ' del año'],
    ];
    tiles.forEach((t, i) => kpi(P, tx + i * (tw + gap), 78, tw, th, t[0], t[1], t[2]));
    const prom = A.total / A.ultimoMes;
    const top3 = A.porMes.map((m, i) => ({ i, v: m.total })).sort((a, b) => b.v - a.v).slice(0, 3).filter(x => x.v > 0);
    titulo(P, 'Ventas por mes', 36, 168, 'La línea punteada es el promedio mensual: ' + fmtM(prom));
    colChart(P, { x: 36, y: 186, w: 450, h: 372 }, MES3, [{ name: 'Ventas', color: A.color, values: A.porMes.map(m => m.total) }],
      { promedio: prom, marcas: new Map(top3.map(x => [x.i, fmtK(x.v)])) });
    titulo(P, 'Acumulado en el año', 516, 168, 'Cuánto llevamos vendido mes a mes');
    lineas(P, { x: 506, y: 186, w: 250, h: 180 }, [{ name: String(A.anio), color: A.color, values: A.acum }], { padR: 66 });
    const sobreProm = A.porMes.slice(0, A.ultimoMes).filter(m => m.total > prom).length;
    const pp = A.productos[0], tc = A.clientes[0];
    const L = [
      'El mejor mes fue ' + MES[A.mejor] + ' con ' + fmtM(mejorM.total) + ' (' + pctStr(mejorM.total / A.total, 0) + ' del año).',
      sobreProm + ' de ' + A.ultimoMes + ' meses estuvieron por encima del promedio mensual.',
      'La venta individual más grande fue ' + fmtM(A.mayor.monto) + ' (' + A.mayor.cli + ').',
      pp.nombre + ' es el producto principal: ' + pctStr(pp.total / A.total, 0) + ' del monto vendido.',
      'Los 5 clientes más grandes concentran el ' + pctStr(A.top5, 0) + ' de las ventas; el mayor es ' + tc.nombre + ' (' + pctStr(tc.total / A.total, 0) + ').',
    ];
    titulo(P, 'Lectura rápida', 516, 396);
    viñetas(P, 516, 414, 240, L, { size: 8.5 });
  }

  function paginaClientes(D, A) {
    const P = pagina(D);
    cabecera(P, 'Ventas ' + A.anio, 'Clientes y proyectos', A.color);
    const N = 15, top = A.clientes.slice(0, N), resto = A.clientes.slice(N);
    const items = top.map(c => ({ label: c.nombre, value: c.total, val: fmtM(c.total), pct: pctStr(c.total / A.total) }));
    const rows = top.map(c => ({ parts: c.prod }));
    const keys = [...D.principales, 'OTROS'], colorOf = k => (k === 'OTROS' ? OTROS : D.colorProd.get(k));
    // los productos que no son de los 5 principales se juntan en "Otros"
    rows.forEach(r => { let o = 0; const m = new Map(); r.parts.forEach((v, k) => { if (D.principales.includes(k)) m.set(k, v); else o += v; }); if (o) m.set('OTROS', o); r.parts = m; });
    titulo(P, 'Los ' + items.length + ' clientes o proyectos con más ventas', 36, 78, 'Monto vendido en el año y qué parte del total representa');
    const rowH = Math.min(30, 396 / items.length);
    barH(P, { x: 36, y: 108, w: 440, h: rowH * items.length }, items, A.color, { rowH, labW: 150 });
    titulo(P, 'Cantidad de ventas por producto', 506, 78, 'Cada barra es el mismo cliente de la izquierda');
    stackH(P, { x: 506, y: 108, w: 250, h: rowH * items.length }, rows, keys, colorOf, { rowH });
    const usados = keys.filter(k => rows.some(r => (r.parts.get(k) || 0) > 0));
    leyenda(P, 506, 108 + rowH * items.length + 26, usados.map(k => ({ label: k === 'OTROS' ? 'Otros' : D.nombreProd.get(k), color: colorOf(k) })), 250);
    const cf = A.clientes.filter(c => c.n >= 2).length, sr = suma(resto, c => c.total);
    const notas = [A.clientes.length + ' clientes o proyectos compraron este año; ' + cf + ' de ellos lo hicieron más de una vez.'];
    if (resto.length) notas.unshift('Los otros ' + resto.length + ' clientes suman ' + fmtM(sr) + ' (' + pctStr(sr / A.total) + ' del año), con ventas más chicas.');
    viñetas(P, 36, 108 + rowH * items.length + 24, 450, notas, { size: 8.5 });
  }

  function paginaProductos(D, A) {
    const P = pagina(D);
    cabecera(P, 'Ventas ' + A.anio, 'Productos', A.color);
    const colorOf = k => D.colorProd.get(k) || OTROS;
    titulo(P, 'Total vendido por producto', 36, 78, 'Monto del año y su parte del total');
    const items = A.productos.map(p => ({ label: p.nombre, value: p.total, val: fmtM(p.total), pct: pctStr(p.total / A.total), color: colorOf(p.key) }));
    const rowH = 24;
    barH(P, { x: 36, y: 108, w: 330, h: rowH * items.length }, items, A.color, { rowH, labW: 80 });
    const yt = 108 + rowH * items.length + 26;
    titulo(P, 'Ventas, monto y venta promedio', 36, yt);
    tabla(P, 36, yt + 8, [{ t: 'PRODUCTO', w: 100 }, { t: 'VENTAS', w: 50, a: 'r' }, { t: 'MONTO', w: 90, a: 'r' }, { t: 'PROMEDIO', w: 90, a: 'r' }],
      A.productos.map(p => [p.nombre, String(p.n), fmtM(p.total), fmtM(p.total / p.n)]).concat([['Total', String(A.n), fmtM(A.total), fmtM(A.ticket)]]),
      { negrita: new Set([A.productos.length]) });
    // partes de cada producto (los 5 principales + Otros)
    const agr = (get) => { const m = new Map(); A.productos.forEach(p => { const k = D.principales.includes(p.key) ? p.key : 'OTROS'; m.set(k, (m.get(k) || 0) + get(p)); }); return [...D.principales, 'OTROS'].filter(k => m.get(k)).map(k => ({ label: k === 'OTROS' ? 'Otros' : D.nombreProd.get(k), value: m.get(k), color: colorOf(k === 'OTROS' ? '' : k) })); };
    titulo(P, 'Qué parte es cada producto', 396, 78, 'Mismo año, medido de dos formas');
    segBar(P, { x: 396, y: 104, w: 360 }, agr(p => p.total), { titulo: 'Por monto vendido' });
    const y2 = segBar(P, { x: 396, y: 148, w: 360 }, agr(p => p.n), { titulo: 'Por cantidad de ventas' });
    leyenda(P, 396, y2 + 16, agr(p => p.total), 360);
    titulo(P, 'Ventas por mes y producto', 396, 236, 'Cuánto aportó cada producto en cada mes');
    const keys = [...D.principales, 'OTROS'];
    const series = keys.map(k => ({ name: k, color: k === 'OTROS' ? OTROS : colorOf(k), values: A.porMesProd.map(m => { if (k !== 'OTROS') return m.get(k) || 0; let o = 0; m.forEach((v, kk) => { if (!D.principales.includes(kk)) o += v; }); return o; }) }));
    colChart(P, { x: 396, y: 256, w: 360, h: 300 }, MES3, series.filter(s => suma(s.values) > 0), { stack: true });
  }

  const leyAnios = (P, D, x, y, Ys) => leyenda(P, x, y, Ys.map(a => ({ label: String(a.anio), color: a.color })), 300);

  // Si el último año todavía no termina (por ejemplo, solo hasta Mayo), los cambios se miden contra el
  // mismo período del año anterior (Enero–Mayo contra Enero–Mayo), no contra el año completo.
  function recortar(a, c) {
    const fs = a.filas.filter(f => f.mes <= c), total = suma(fs, f => f.monto), n = fs.length, por = new Map();
    fs.forEach(f => por.set(f.cliKey, (por.get(f.cliKey) || 0) + f.monto));
    return {
      anio: a.anio, porMes: a.porMes, total, n, ticket: n ? total / n : 0, mediana: mediana(fs.map(f => f.monto)), clientes: { length: por.size },
      mayor: fs.reduce((m, f) => (!m || f.monto > m.monto ? f : m), null) || { monto: 0 },
      top5: total ? suma([...por.values()].sort((x, y) => y - x).slice(0, 5)) / total : 0,
    };
  }
  const montoCorte = (a, key, c) => suma(a.filas.filter(f => f.prodKey === key && f.mes <= c), f => f.monto);

  function paginaComparaMeses(D, Ys) {
    const P = pagina(D), ult = Ys[Ys.length - 1], pre = Ys[Ys.length - 2];
    cabecera(P, 'Comparativo', Ys.map(a => a.anio).join(' · '), INK);
    const corte0 = ult.ultimoMes, parcial = corte0 < 12, U = ult, Pq = parcial ? recortar(pre, corte0) : pre;
    const d = delta(U.total, Pq.total);
    P.text(ult.anio + ' vs ' + pre.anio + (parcial ? ' (mismo período, Ene–' + MES3[corte0 - 1] + ')' : '') + ': ' + deltaStr(d) + ' (' + (U.total >= Pq.total ? '+' : '-') + fmtM(Math.abs(U.total - Pq.total)) + ')' + (parcial ? ' · ' + ult.anio + ' llega hasta ' + MES[corte0 - 1] : ''), 36, 74, { size: 9.5, bold: true });
    titulo(P, 'Ventas por mes', 36, 98); leyAnios(P, D, 130, 98, Ys);
    colChart(P, { x: 36, y: 108, w: 470, h: 250 }, MES3, Ys.map(a => ({ name: String(a.anio), color: a.color, values: a.porMes.map((m, i) => (i < a.ultimoMes ? m.total : 0)) })), {});
    titulo(P, 'Total vendido por año', 536, 98, ult.ultimoMes < 12 ? '(' + ult.anio + ': hasta ' + MES[ult.ultimoMes - 1] + ')' : '');
    colChart(P, { x: 536, y: 112, w: 220, h: 246 }, Ys.map(a => String(a.anio)), [{ name: 'Total', color: INK, values: Ys.map(a => a.total) }],
      { colorPorCat: Ys.map(a => a.color), marcas: new Map(Ys.map((a, i) => [i, fmtK(a.total)])) });
    const corte = ult.ultimoMes;
    const fila = (nombre, f, fmt, dl) => [nombre].concat(Ys.map(a => fmt(f(a)))).concat([dl ? deltaStr(delta(f(U), f(Pq))) : '']);
    const filas = [
      fila('Total vendido', a => a.total, fmtM, true),
      fila('Número de ventas', a => a.n, v => String(v), true),
      fila('Venta promedio', a => a.ticket, fmtM, true),
      fila('Venta mediana', a => a.mediana, fmtM, true),
      fila('Clientes o proyectos', a => a.clientes.length, v => String(v), true),
      fila('Mejor mes', a => a.porMes[a.mejor].total, v => fmtK(v), false).map((v, i) => (i >= 1 && i <= Ys.length ? MES3[Ys[i - 1].mejor] + ' ' + v : v)),
      fila('Venta individual más grande', a => a.mayor.monto, fmtM, true),
      fila('Los 5 clientes más grandes (% del total)', a => a.top5, v => pctStr(v, 0), false),
    ];
    if (corte < 12) filas.splice(1, 0, fila('Acumulado a ' + MES[corte - 1], a => suma(a.porMes.slice(0, corte), m => m.total), fmtM, true));
    const wl = 190, wd = 120, wy = (720 - wl - wd) / Ys.length;
    tabla(P, 36, 388, [{ t: 'INDICADOR', w: wl }].concat(Ys.map(a => ({ t: String(a.anio), w: wy, a: 'r' }))).concat([{ t: ult.anio + ' vs ' + pre.anio + (parcial ? ' *' : ''), w: wd, a: 'r' }]), filas,
      { delta: new Set([Ys.length + 1]), rh: 16, size: 8.5, negrita: new Set([0]) });
    if (parcial) P.text('* ' + ult.anio + ' va hasta ' + MES[corte0 - 1] + ': el cambio compara contra el mismo período de ' + pre.anio + ' (Enero–' + MES[corte0 - 1] + '), no contra el año completo.', 36, 388 + 14 + 16 * filas.length + 16, { size: 7.5, color: SEC });
  }

  function paginaComparaRitmo(D, Ys) {
    const P = pagina(D), ult = Ys[Ys.length - 1], pre = Ys[Ys.length - 2], corte = ult.ultimoMes;
    cabecera(P, 'Comparativo', 'Ritmo de ventas', INK);
    titulo(P, 'Acumulado del año', 36, 78, 'Quién va adelante a medida que pasan los meses'); leyAnios(P, D, 230, 78, Ys);
    lineas(P, { x: 36, y: 100, w: 430, h: 270 }, Ys.map(a => ({ name: String(a.anio), color: a.color, values: a.acum })), { padR: 84 });
    const n = Math.min(corte, 12);
    const dif = [], et = [];
    for (let i = 0; i < n; i++) { const v = ult.porMes[i].total - pre.porMes[i].total; dif.push(v); et.push((v >= 0 ? '+' : '') + (pre.porMes[i].total ? Math.round(v / pre.porMes[i].total * 100) + '%' : '')); }
    titulo(P, 'Diferencia mes a mes: ' + ult.anio + ' vs ' + pre.anio, 496, 78, 'Azul = se vendió más que el año anterior · Rojo = menos');
    divCols(P, { x: 496, y: 100, w: 260, h: 270 }, MES3.slice(0, n), dif, et);
    const mas = dif.filter(v => v > 0).length;
    P.text(ult.anio + ' superó a ' + pre.anio + ' en ' + mas + ' de ' + n + ' meses.', 496, 388, { size: 8.5, bold: true });
    const Q = [[0, 3, 'Trimestre 1 (Ene–Mar)'], [3, 6, 'Trimestre 2 (Abr–Jun)'], [6, 9, 'Trimestre 3 (Jul–Sep)'], [9, 12, 'Trimestre 4 (Oct–Dic)']];
    const q = (a, [i0, i1]) => (a.ultimoMes < i0 + 1 ? null : suma(a.porMes.slice(i0, Math.min(i1, a.ultimoMes)), m => m.total));
    // el cambio compara los mismos meses (si el último año va hasta Mayo, el trimestre 2 es Abr–May en los dos años)
    const qc = (a, [i0, i1]) => (corte < i0 + 1 ? null : suma(a.porMes.slice(i0, Math.min(i1, corte)), m => m.total));
    const filas = Q.map(t => [t[2]].concat(Ys.map(a => { const v = q(a, t); return v == null ? '—' : fmtM(v); })).concat([(() => { const u = qc(ult, t), p = qc(pre, t); return u == null || p == null ? '—' : deltaStr(delta(u, p)); })()]));
    titulo(P, 'Ventas por trimestre', 36, 400);
    const wl = 190, wd = 120, wy = (720 - wl - wd) / Ys.length;
    const yTab = tabla(P, 36, 408, [{ t: 'PERIODO', w: wl }].concat(Ys.map(a => ({ t: String(a.anio), w: wy, a: 'r' }))).concat([{ t: ult.anio + ' vs ' + pre.anio, w: wd, a: 'r' }]), filas, { delta: new Set([Ys.length + 1]), rh: 16, size: 8.5 });
    const conc = a => suma(a.porMes.map(m => m.total).sort((x, y) => y - x).slice(0, 3)) / a.total;
    const fuerte = a => { let mj = 0, v = -1; Q.forEach((t, i) => { const x = q(a, t); if (x != null && x > v) { v = x; mj = i; } }); return 'T' + (mj + 1); };
    titulo(P, 'Lectura rápida', 36, yTab + 22);
    viñetas(P, 36, yTab + 38, 720, [
      'Los 3 mejores meses de cada año juntos: ' + Ys.map(a => a.anio + ': ' + pctStr(conc(a), 0) + ' del año').join(' · ') + '. Entre más alto, más depende el año de pocos meses grandes.',
      'Trimestre más fuerte: ' + Ys.map(a => a.anio + ': ' + fuerte(a)).join(' · ') + '.',
    ], { size: 8.5 });
  }

  function paginaComparaMezcla(D, Ys) {
    const P = pagina(D), ult = Ys[Ys.length - 1], pre = Ys[Ys.length - 2];
    cabecera(P, 'Comparativo', 'Productos y clientes', INK);
    const colorOf = k => D.colorProd.get(k) || OTROS, keys = [...D.principales];
    titulo(P, 'Qué parte del monto es cada producto', 36, 78, 'Una barra por año');
    let y = 98;
    const usados = new Set();
    Ys.forEach(a => {
      const m = new Map(); a.productos.forEach(p => { const k = D.principales.includes(p.key) ? p.key : 'OTROS'; m.set(k, (m.get(k) || 0) + p.total); });
      const partes = [...keys, 'OTROS'].filter(k => m.get(k)).map(k => { usados.add(k); return { label: k, value: m.get(k), color: k === 'OTROS' ? OTROS : colorOf(k) }; });
      P.text(String(a.anio), 36, y + 16, { size: 9.5, bold: true });
      segBar(P, { x: 70, y: y, w: 300 }, partes, { h: 24 });
      y += 34;
    });
    leyenda(P, 70, y + 6, [...keys, 'OTROS'].filter(k => usados.has(k)).map(k => ({ label: k === 'OTROS' ? 'Otros' : D.nombreProd.get(k), color: k === 'OTROS' ? OTROS : colorOf(k) })), 290);
    // tabla de productos por año
    const todosP = [...D.prods].filter(p => Ys.some(a => a.productos.some(q => q.key === p.key)));
    const corteP = ult.ultimoMes;       // el cambio se mide en los mismos meses
    const monto = (a, k) => { const p = a.productos.find(q => q.key === k); return p ? p.total : 0; };
    const montoC = (a, k) => montoCorte(a, k, corteP);
    const filas = todosP.map(p => [p.nombre].concat(Ys.map(a => (monto(a, p.key) ? fmtK(monto(a, p.key)) : '—'))).concat([montoC(pre, p.key) ? deltaStr(delta(montoC(ult, p.key), montoC(pre, p.key))) : (montoC(ult, p.key) ? 'nuevo' : '—')]));
    const yt = y + 40;
    titulo(P, 'Monto por producto y año', 36, yt);
    const wl = 90, wd = 62, wy = Math.min(66, (360 - wl - wd) / Ys.length);
    const yTabP = tabla(P, 36, yt + 8, [{ t: 'PRODUCTO', w: wl }].concat(Ys.map(a => ({ t: String(a.anio), w: wy, a: 'r' }))).concat([{ t: 'CAMBIO', w: wd, a: 'r' }]), filas, { delta: new Set([Ys.length + 1]), size: 8.5, rh: 18 });
    const cam = todosP.map(p => ({ p, a: montoC(pre, p.key), b: montoC(ult, p.key) })).filter(z => z.a > 0 && Math.max(z.a, z.b) >= 20000).map(z => ({ ...z, d: z.b - z.a }));
    const sube = cam.slice().sort((x, y) => y.d - x.d)[0], baja = cam.slice().sort((x, y) => x.d - y.d)[0];
    const clientesPre = new Set(pre.clientes.map(c => c.key)), nuevos = ult.clientes.filter(c => !clientesPre.has(c.key));
    const L = [];
    if (corteP < 12) L.push(ult.anio + ' va hasta ' + MES[corteP - 1] + ': la columna CAMBIO compara solo Enero–' + MES[corteP - 1] + ' de ' + pre.anio + ' y de ' + ult.anio + '.');
    if (sube && sube.d > 0) L.push(sube.p.nombre + ' fue el que más subió: de ' + fmtK(sube.a) + ' a ' + fmtK(sube.b) + ' (' + deltaStr(delta(sube.b, sube.a)) + ').');
    if (baja && baja.d < 0) L.push(baja.p.nombre + ' fue el que más bajó: de ' + fmtK(baja.a) + ' a ' + fmtK(baja.b) + ' (' + deltaStr(delta(baja.b, baja.a)) + ').');
    L.push('De los ' + ult.clientes.length + ' clientes de ' + ult.anio + ', ' + nuevos.length + ' son nuevos (no compraron en ' + pre.anio + ') y suman ' + pctStr(suma(nuevos, c => c.total) / ult.total, 0) + ' de sus ventas.');
    titulo(P, 'Lectura rápida', 36, yTabP + 24);
    viñetas(P, 36, yTabP + 40, 340, L, { size: 8.5 });
    // clientes que repiten: barras con un tramo de color por año
    const mapa = new Map();
    Ys.forEach(a => a.clientes.forEach(c => { const o = mapa.get(c.key) || { nombre: c.nombre, total: 0, por: new Map() }; o.total += c.total; o.por.set(String(a.anio), c.total); mapa.set(c.key, o); }));
    const lista = [...mapa.values()].sort((a, b) => b.total - a.total);
    const repiten = lista.filter(c => c.por.size >= 2);
    const deRepet = suma(repiten, c => c.por.get(String(ult.anio)) || 0) / ult.total;
    titulo(P, 'Clientes con más ventas, todos los años juntos', 410, 78, repiten.length + ' clientes compraron en 2 o más años; en ' + ult.anio + ' aportaron ' + pctStr(deRepet, 0) + ' de las ventas.');
    leyAnios(P, D, 410, 106, Ys);
    const top = lista.slice(0, 16), rh = Math.min(25, 410 / top.length);
    stackH(P, { x: 410, y: 118, w: 346, h: rh * top.length }, top.map(c => ({ label: c.nombre, parts: c.por })), Ys.map(a => String(a.anio)), k => D.colorAnio(+k), { rowH: rh, labW: 130, fmt: fmtK });
  }

  // ── 4) Crear el PDF ──────────────────────────────────────
  async function crearPDF(filas, opc = {}) {
    await libs();
    const { PDFDocument, StandardFonts } = window.PDFLib;
    const todos = [...new Set(filas.map(f => f.anio))].sort((a, b) => a - b);
    const anios = (opc.anios && opc.anios.length ? opc.anios : todos).filter(a => todos.includes(a)).sort((a, b) => a - b);
    const D = calcular(filas, anios);
    D.doc = await PDFDocument.create();
    D.F = { r: await D.doc.embedFont(StandardFonts.Helvetica), b: await D.doc.embedFont(StandardFonts.HelveticaBold) };
    D.doc.setTitle('Reporte de ventas ' + anios.join(', '));
    D.doc.setProducer('Wood Concept'); D.doc.setCreator('Wood Concept');
    for (const A of D.Y) { paginaResumen(D, A); paginaClientes(D, A); paginaProductos(D, A); }
    if (opc.comparativo !== false && D.Y.length >= 2) { paginaComparaMeses(D, D.Y); paginaComparaRitmo(D, D.Y); paginaComparaMezcla(D, D.Y); }
    const pags = D.doc.getPages(), hoy = new Date();
    const fecha = String(hoy.getDate()).padStart(2, '0') + '/' + String(hoy.getMonth() + 1).padStart(2, '0') + '/' + hoy.getFullYear();
    pags.forEach((pg, i) => {
      const P = { page: pg };
      const t = (s, x, y, a) => { const f = D.F.r, w = f.widthOfTextAtSize(san(s), 7.5); pg.drawText(san(s), { x: a === 'r' ? x - w : x, y: H - y, size: 7.5, font: f, color: rgbH(SEC) }); };
      pg.drawLine({ start: { x: M, y: H - 578 }, end: { x: W - M, y: H - 578 }, thickness: 0.5, color: rgbH(GRID) });
      t('Confidencial · Wood Concept · generado el ' + fecha + ' · no se guarda en la bitácora', M, 592);
      t('Página ' + (i + 1) + ' de ' + pags.length, W - M, 592, 'r');
    });
    return await D.doc.save();
  }

  window.WCReporteVentas = { leerExcel, calcular, crearPDF, libs, _t: { mesNum, numero, norm } };
})();

// ─────────────────────────────────────────────────────────────
// La ventana dentro de la bitácora de Ventas (botón "📊 Reporte de ventas").
// Solo se activa en ventas.html. Solo para administradores: son números de la empresa.
// Nada se guarda: el Excel y el PDF viven solo en la memoria de esta pestaña hasta que se cierra la ventana.
// ─────────────────────────────────────────────────────────────
(function () {
  'use strict';
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
  if (!V || typeof V.dibujar !== 'function' || typeof PV_CONFIG === 'undefined' || PV_CONFIG.bitacora !== 'ventas') return;
  const R = window.WCReporteVentas;
  const SOLO_ADMIN = true;
  const puede = () => !SOLO_ADMIN || !!(V.yo && V.yo.es_admin);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const MES3 = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const dinero = v => '$' + Math.round(v).toLocaleString('en-US');
  let host = null, S = null;

  const st = document.createElement('style');
  st.textContent = [
    '.rv-nueva { background: var(--text, #2b2622); color: #fff; border-color: transparent; font-weight: 600; }',
    '.rv-nueva:hover { background: #4a413a; }',
    '.rv-modal .pv-modal-c { width: min(640px, 96vw); max-height: 92vh; display: flex; flex-direction: column; }',
    '.rv-cuerpo { overflow: auto; flex: 1; padding: 0 4px 4px 0; }',
    '.rv-drop { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 38px 16px; border: 2px dashed var(--border, #d8cfc2); border-radius: 14px; cursor: pointer; text-align: center; }',
    '.rv-drop:hover, .rv-drop.sobre { border-color: var(--text, #2b2622); background: #faf7f2; }',
    '.rv-drop b { font-size: 15px; } .rv-drop span { color: var(--muted, #7a7068); }',
    '.rv-ayuda { color: var(--muted, #7a7068); line-height: 1.5; margin: 12px 0 0; font-size: 12.5px; }',
    '.rv-msg { margin: 12px 0 0; } .rv-msg.err { color: #b42318; }',
    '.rv-leyendo { padding: 40px 0; text-align: center; color: var(--muted, #7a7068); }',
    '.rv-tabla { width: 100%; border-collapse: collapse; margin: 10px 0; }',
    '.rv-tabla th { text-align: left; font-size: 11px; color: var(--muted, #7a7068); font-weight: 600; padding: 4px 8px; border-bottom: 1px solid #ece5da; }',
    '.rv-tabla td { padding: 7px 8px; border-bottom: 1px solid #f1ece4; } .rv-tabla td.n, .rv-tabla th.n { text-align: right; }',
    '.rv-aviso { background: #fbf3e4; border: 1px solid #efd9a8; color: #6b4e0f; border-radius: 10px; padding: 8px 12px; margin: 8px 0; line-height: 1.45; font-size: 12.5px; }',
    '.rv-priv { background: #eef6ee; border: 1px solid #c7e0c7; color: #1f5a2a; border-radius: 10px; padding: 8px 12px; margin: 12px 0 0; line-height: 1.45; font-size: 12.5px; }',
    '.rv-fila { display: flex; align-items: center; gap: 8px; margin: 10px 0 0; }',
    '.rv-fila input[type=number] { width: 78px; padding: 4px 6px; }',
    '.rv-go { background: var(--text, #2b2622); color: #fff; border: 0; border-radius: 10px; padding: 9px 16px; font-weight: 600; cursor: pointer; }',
    '.rv-go:disabled { opacity: .5; cursor: default; }',
  ].join('\n');
  document.head.appendChild(st);

  // ── Botón en la barra ──
  function decorar() {
    if (!V.raiz || !puede()) return;
    const barra = V.raiz.querySelector('.pv-barra');
    if (!barra || barra.querySelector('#rv-reporte')) return;
    const b = document.createElement('button');
    b.id = 'rv-reporte'; b.type = 'button'; b.className = 'pv-btn-sec rv-nueva';
    b.textContent = '📊 Reporte de ventas';
    b.title = 'Sube el Excel de ventas y baja un PDF con los gráficos de cada año y el comparativo';
    const r = barra.querySelector('#pv-recargar');
    if (r) r.before(b); else barra.appendChild(b);
  }
  const dibujarOriginal = V.dibujar;
  V.dibujar = function () {
    const r = dibujarOriginal.apply(this, arguments);
    try { decorar(); } catch (e) { console.warn('reporte_ventas:', e); }
    return r;
  };
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#rv-reporte')) { e.preventDefault(); abrir(); } });

  // ── La ventana ──
  const caja = () => host.querySelector('.pv-modal-c');
  function limpiar() {
    if (S && S.url) URL.revokeObjectURL(S.url);
    S = null;                                  // el Excel y el PDF se sueltan de la memoria
  }
  function cerrar() {
    document.removeEventListener('keydown', tecla, true);
    limpiar();
    if (host) { host.remove(); host = null; }
  }
  function tecla(e) { if (e.key === 'Escape' && host) { e.stopPropagation(); cerrar(); } }

  function abrir() {
    if (!puede()) { V._toast('Por ahora solo los administradores pueden sacar el reporte de ventas.', true); return; }
    cerrar();
    host = document.createElement('div');
    host.className = 'pv-modal rv-modal';
    host.innerHTML = '<div class="pv-modal-c" role="dialog" aria-label="Reporte de ventas"></div>';
    document.body.appendChild(host);
    document.addEventListener('keydown', tecla, true);
    host.addEventListener('click', alClic);
    host.addEventListener('change', alCambiar);
    host.addEventListener('dragover', e => { e.preventDefault(); const d = e.target.closest && e.target.closest('.rv-drop'); if (d) d.classList.add('sobre'); });
    host.addEventListener('dragleave', e => { const d = e.target.closest && e.target.closest('.rv-drop'); if (d) d.classList.remove('sobre'); });
    host.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) leer(f); });
    S = { buf: null, info: null, url: null, nombre: '' };
    pintarArchivo();
  }

  function pintarArchivo(msg, err) {
    caja().innerHTML = '<h3>Reporte de ventas</h3><div class="rv-cuerpo">'
      + '<label class="rv-drop"><input type="file" id="rv-file" accept=".xlsx,.xlsm,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" hidden>'
      + '<b>Arrastra aquí el Excel de ventas</b><span>o haz clic para elegirlo</span></label>'
      + (msg ? '<p class="rv-msg' + (err ? ' err' : '') + '">' + esc(msg) + '</p>' : '')
      + '<p class="rv-ayuda">Necesito la hoja con las columnas MES, CLIENTE, PRODUCTO y PRECIO DE VENTA. Cada año nuevo empieza con un renglón que dice el año (por ejemplo 2026).</p>'
      + '<p class="rv-priv">🔒 El archivo se lee en tu computadora y el PDF se arma ahí mismo. <b>No se sube ni se guarda</b> en la bitácora ni en ningún servidor; al cerrar esta ventana se borra de la memoria.</p></div>'
      + '<div class="pv-modal-pie"><button class="pv-btn-sec" data-rv="cerrar">Cancelar</button></div>';
  }

  async function leer(f, anioInicial) {
    if (!/\.(xlsx|xlsm|xls)$/i.test(f.name)) { pintarArchivo('Ese archivo no es un Excel.', true); return; }
    if (f.size > 30 * 1024 * 1024) { pintarArchivo('El archivo pesa más de 30 MB.', true); return; }
    caja().querySelector('.rv-cuerpo').innerHTML = '<p class="rv-leyendo">Leyendo el Excel…</p>';
    try {
      const buf = await f.arrayBuffer();
      const info = await R.leerExcel(buf, { anioInicial });
      if (!S) return;
      S.buf = buf; S.nombre = f.name; S.info = info;
      pintarOpciones();
    } catch (e) { if (S) pintarArchivo(e.message || 'No pude leer el archivo.', true); }
  }

  function resumenAnios() {
    const out = new Map();
    for (const f of S.info.filas) { const o = out.get(f.anio) || { n: 0, total: 0, min: 13, max: 0 }; o.n++; o.total += f.monto; o.min = Math.min(o.min, f.mes); o.max = Math.max(o.max, f.mes); out.set(f.anio, o); }
    return [...out.entries()].sort((a, b) => a[0] - b[0]);
  }

  function pintarOpciones() {
    const I = S.info, filas = resumenAnios();
    caja().innerHTML = '<h3>Reporte de ventas</h3><div class="rv-cuerpo">'
      + '<p style="margin:0">Leí <b>' + I.filas.length + ' ventas</b> de la hoja «' + esc(I.hoja) + '».</p>'
      + '<table class="rv-tabla"><thead><tr><th>Incluir</th><th>Año</th><th class="n">Ventas</th><th class="n">Total vendido</th><th>Meses</th></tr></thead><tbody>'
      + filas.map(([a, o]) => '<tr><td><input type="checkbox" data-rv-anio="' + a + '" checked></td><td><b>' + a + '</b></td><td class="n">' + o.n + '</td><td class="n">' + dinero(o.total) + '</td><td>' + MES3[o.min - 1] + '–' + MES3[o.max - 1] + (o.max < 12 ? ' (año en curso)' : '') + '</td></tr>').join('')
      + '</tbody></table>'
      + (filas.length >= 2 ? '<label class="rv-fila" style="margin-top:0"><input type="checkbox" id="rv-comp" checked> Agregar el comparativo entre años (3 páginas)</label>' : '')
      + (I.hayMarca ? '<div class="rv-fila">Lo que está antes del renglón de año lo tomé como el año <input type="number" id="rv-ini" value="' + I.anioInicial + '" min="2000" max="2100"> <span class="rv-ayuda" style="margin:0">(cámbialo si no es ese)</span></div>' : '<div class="rv-aviso">No vi ningún renglón con el año, así que tomé los primeros datos como ' + I.anioInicial + '. Puedes corregirlo: <input type="number" id="rv-ini" value="' + I.anioInicial + '" min="2000" max="2100" style="width:78px"></div>')
      + (I.avisos.length ? '<div class="rv-aviso">' + I.avisos.map(esc).join('<br>') + (I.ignoradas > 4 ? '<br>…y ' + (I.ignoradas - 4) + ' filas más ignoradas.' : '') + '</div>' : '')
      + '<p class="rv-priv">🔒 Nada se sube ni se guarda. El PDF queda solo en esta pestaña hasta que lo descargues o cierres la ventana.</p></div>'
      + '<div class="pv-modal-pie"><button class="pv-btn-sec" data-rv="otro">Elegir otro archivo</button><button class="pv-btn-sec" data-rv="cerrar">Cancelar</button><button class="rv-go" data-rv="generar">Generar PDF</button></div>';
  }

  async function generar() {
    const anios = [...host.querySelectorAll('[data-rv-anio]')].filter(c => c.checked).map(c => +c.dataset.rvAnio);
    if (!anios.length) { V._toast('Marca al menos un año.', true); return; }
    const comp = !!(host.querySelector('#rv-comp') && host.querySelector('#rv-comp').checked);
    const cuerpo = caja().querySelector('.rv-cuerpo');
    cuerpo.innerHTML = '<p class="rv-leyendo">Armando el PDF…</p>';
    caja().querySelector('.pv-modal-pie').innerHTML = '';
    try {
      const bytes = await R.crearPDF(S.info.filas, { anios, comparativo: comp });
      if (!S) return;
      if (S.url) URL.revokeObjectURL(S.url);
      S.url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      S.pdfNombre = 'Reporte de ventas ' + (anios.length > 1 ? anios[0] + '-' + anios[anios.length - 1] : anios[0]) + '.pdf';
      pintarListo(anios, comp);
    } catch (e) {
      if (!S) return;
      console.error('reporte_ventas:', e);
      pintarOpciones();
      cuerpo.insertAdjacentHTML('afterbegin', '<p class="rv-msg err">No pude armar el PDF: ' + esc(e.message || e) + '</p>');
    }
  }

  function pintarListo(anios, comp) {
    caja().innerHTML = '<h3>Reporte de ventas</h3><div class="rv-cuerpo">'
      + '<p style="margin:0">✅ Listo: <b>' + esc(S.pdfNombre) + '</b> (' + anios.length + (anios.length === 1 ? ' año' : ' años') + (comp && anios.length > 1 ? ' y el comparativo' : '') + ').</p>'
      + '<p class="rv-ayuda">Puedes verlo sin guardarlo, o descargarlo. Si lo descargas queda en la carpeta de Descargas de esta computadora: bórralo de ahí cuando ya no lo necesites.</p>'
      + '<p class="rv-priv">🔒 En la bitácora no quedó nada guardado. Al cerrar esta ventana el PDF y el Excel se borran de la memoria.</p></div>'
      + '<div class="pv-modal-pie"><button class="pv-btn-sec" data-rv="otro">Hacer otro</button><button class="pv-btn-sec" data-rv="ver">👁 Verlo</button><a class="rv-go" data-rv="bajar" href="' + S.url + '" download="' + esc(S.pdfNombre) + '" style="text-decoration:none">⬇ Descargar PDF</a><button class="pv-btn-sec" data-rv="cerrar">Cerrar</button></div>';
  }

  function alClic(e) {
    const b = e.target.closest && e.target.closest('[data-rv]');
    if (!b) return;
    const a = b.dataset.rv;
    if (a === 'cerrar') cerrar();
    else if (a === 'otro') { limpiar(); S = { buf: null, info: null, url: null, nombre: '' }; pintarArchivo(); }
    else if (a === 'generar') generar();
    else if (a === 'ver') { if (S && S.url) window.open(S.url, '_blank', 'noopener'); }
  }
  function alCambiar(e) {
    const t = e.target;
    if (t.id === 'rv-file' && t.files && t.files[0]) leer(t.files[0]);
    else if (t.id === 'rv-ini' && S && S.buf) {
      const n = parseInt(t.value, 10);
      if (n >= 2000 && n <= 2100) {
        const f = new File([S.buf], S.nombre);
        leer(f, n);
      }
    }
  }
})();
