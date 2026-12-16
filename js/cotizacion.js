// ─────────────────────────────────────────────────────────────
// js/cotizacion.js — Crear el proyecto de Ventas desde el PDF de la cotización.
//
// 4) Con el mismo PDF arma el "PDF de producción": sin precios y con el N.º de
//    OP donde estaba la cantidad. Sale como imagen, así los precios no quedan
//    escondidos debajo. Se descarga en la computadora; tampoco se sube.
//
// 1) Lee el PDF en el navegador (el archivo NUNCA sale de tu computadora y NO
//    se guarda en ningún lado, por privacidad de los precios): cliente, N.º de
//    cotización, fecha, dirección, correo y cada ítem con su precio.
// 2) Calcula el NIVEL de cada ítem con la tabla de rangos de precio
//    (portal.config → rangos_nivel) y propone el ACABADO con lo que dice la
//    descripción ("MUF con chapa de madera, acabado natural mate").
// 3) Muestra todo para revisar y corregir. Al confirmar, crea el proyecto y
//    sus OPs de una vez. Los precios solo se usan para calcular el nivel: no se
//    guardan (solo queda el nivel) y el archivo se descarta.
//
// Este archivo también se puede cargar solo (sin la bitácora) para probar el
// lector: window.WCCotizacion.leerPDF(arrayBuffer).
// ─────────────────────────────────────────────────────────────
(function () {
  'use strict';

  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
  const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };

  // Tabla de rangos de precio → nivel (la de Wood Concept). La que vale es la de la base
  // (config.rangos_nivel); esta es solo por si todavía no se ha creado.
  const RANGOS_BASE = {
    tope: 40000,
    rangos: [[0, 1], [2500, 1.5], [5000, 2], [7000, 2.5], [9000, 3], [11000, 3.5], [13000, 4], [15000, 4.5], [17000, 5], [19000, 5.5],
             [21000, 6], [23000, 6.5], [25000, 7], [27000, 7.5], [29000, 8], [31000, 8.5], [33000, 9], [35000, 9.5], [37000, 10]]
      .map(([desde, nivel]) => ({ desde, nivel })),
  };

  function nivelPorMonto(monto, cfg) {
    const t = ((cfg && cfg.rangos && cfg.rangos.length) ? cfg : RANGOS_BASE).rangos.slice().sort((a, b) => a.desde - b.desde);
    let n = null;
    for (const r of t) if (monto >= r.desde) n = r.nivel;
    return n;
  }

  // ── Leer el PDF ───────────────────────────────────────────

  let pdfjsP = null;
  function cargarPdfjs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfjsP) return pdfjsP;
    pdfjsP = new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = PDFJS + 'pdf.min.js';
      s.onload = () => { try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(window.pdfjsLib); } catch (e) { mal(e); } };
      s.onerror = () => { pdfjsP = null; mal(new Error('No se pudo cargar el lector de PDF. Revisa el internet.')); };
      document.head.appendChild(s);
    });
    return pdfjsP;
  }

  async function leerTokens(buffer) {
    const lib = await cargarPdfjs();
    // (se le pasa una copia: pdf.js se queda con el archivo que recibe)
    const pdf = await lib.getDocument({ data: new Uint8Array(buffer.slice(0)) }).promise;
    const paginas = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const p = await pdf.getPage(n);
      const vp = p.getViewport({ scale: 1 });
      const tc = await p.getTextContent();
      const toks = tc.items.filter(i => i.str && i.str.trim() !== '').map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width }));
      paginas.push({ n, W: vp.width, H: vp.height, toks });
    }
    return paginas;
  }

  // Junta los pedacitos de texto que están a la misma altura en renglones
  function lineas(toks, tol) {
    tol = tol || 2.5;
    const t = toks.slice().sort((a, b) => b.y - a.y || a.x - b.x);
    const out = [];
    for (const k of t) {
      const l = out.find(L => Math.abs(L.y - k.y) <= tol);
      if (l) l.t.push(k); else out.push({ y: k.y, t: [k] });
    }
    for (const l of out) {
      l.t.sort((a, b) => a.x - b.x);
      let s = '', fin = null;
      for (const k of l.t) {
        if (fin !== null && !(s.endsWith(' ') || k.s.startsWith(' ')) && k.x - fin > 1) s += ' ';
        s += k.s; fin = k.x + k.w;
      }
      l.txt = s.replace(/\s+/g, ' ').trim();
      l.x = l.t[0].x;
    }
    return out.sort((a, b) => b.y - a.y);
  }

  function num(s) {
    s = String(s).trim();
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');   // 14.800,50
    else s = s.replace(/,/g, '');                                                           // 14,800.50
    const n = parseFloat(s);
    return isFinite(n) ? n : null;
  }

  const FIN_TABLA = /^(TOTAL ITEMS|SUBTOTAL|FORMA DE PAGO|ELABOR|Para todo pago|NOTA:|TIEMPO DE ENTREGA|MUEBLES Y REVESTIMIENTOS SE ENTREGAN)/i;

  // "MUEBLE TV RECÁMARA #2 | Mueble compuesto por:" → "MUEBLE TV RECÁMARA #2"
  function tituloDe(txt) {
    const m = txt.match(/^([^|*]{3,}?)\s*\|/);
    if (!m) return null;
    const t = m[1].trim();
    if (t !== t.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]{3}/.test(t)) return null;
    return t;
  }

  function itemsDePagina(P) {
    const W = P.W;
    const lD = lineas(P.toks.filter(k => k.x >= 0.115 * W && k.x < 0.62 * W));       // columna "Descripción"
    const lP = lineas(P.toks.filter(k => k.x >= 0.68 * W));                          // columnas de precio
    const precios = [];
    for (const l of lP) {
      const m = [...l.txt.matchAll(/USD\s*([\d.,]+)/g)];
      if (m.length >= 2) precios.push({ y: l.y, unit: num(m[0][1]), total: num(m[m.length - 1][1]), usado: false });
    }
    const tit = [];
    lD.forEach((l, i) => { const t = tituloDe(l.txt); if (t) tit.push({ i, y: l.y, titulo: t }); });
    return tit.map((t, j) => {
      const fin = j + 1 < tit.length ? tit[j + 1].i : lD.length;
      const txt = [];
      for (let i = t.i; i < fin; i++) {
        if (i > t.i && FIN_TABLA.test(lD[i].txt)) break;
        txt.push(lD[i].txt);
      }
      // el precio está en la misma fila: el renglón de precios más cercano por encima del título
      let mejor = null;
      for (const p of precios) {
        const d = p.y - t.y;
        if (!p.usado && d >= -4 && (!mejor || d < mejor.y - t.y)) mejor = p;
      }
      if (mejor) mejor.usado = true;
      const desc = txt.join(' ').replace(/\s+/g, ' ').trim();
      return {
        titulo: t.titulo,
        desc: desc.slice(desc.indexOf('|') + 1).trim(),
        unit: mejor ? mejor.unit : null,
        total: mejor ? mejor.total : null,
        cantidad: mejor && mejor.unit ? Math.max(1, Math.round(mejor.total / mejor.unit)) : 1,
        pagina: P.n,
        y: t.y,
      };
    });
  }

  // Frases como "MUF con chapa de madera, acabado natural mate" o "melamina AGLO U750"
  function acabadoDe(desc) {
    const frases = String(desc || '').replace(/\*/g, '. ').replace(/\s+/g, ' ').split(/\.\s+(?=[A-ZÁÉÍÓÚÑ])/).map(f => f.trim().replace(/\.$/, ''));
    const claves = [/\b(MUF|melamina)\b/i, /\b(acabado|laca|laqueado|chapa)\b/i];
    for (const re of claves) {
      for (let i = frases.length - 1; i >= 0; i--) {
        const f = frases[i];
        if (/^(no incluye|incluye)\b/i.test(f)) continue;
        const m = f.match(re);
        if (m) return f.slice(m.index).replace(/\s+/g, ' ').trim();
      }
    }
    return '';
  }

  function fechaDe(txt) {
    const m = String(txt || '').match(/([A-Za-zñÑáéíóú]+)\s+(\d{1,2})\s+de\s+(\d{4})/);
    if (m && MESES[m[1].toLowerCase()]) return m[3] + '-' + String(MESES[m[1].toLowerCase()]).padStart(2, '0') + '-' + String(m[2]).padStart(2, '0');
    const n = String(txt || '').match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
    return n ? n[3] + '-' + String(n[2]).padStart(2, '0') + '-' + String(n[1]).padStart(2, '0') : null;
  }

  // mallolarquitectos.com → "Mallol" (solo es una sugerencia)
  function arquitectoDe(email) {
    const m = String(email || '').toLowerCase().match(/@([a-z0-9-]+)\./);
    if (!m) return '';
    let d = m[1];
    if (/^(gmail|hotmail|outlook|yahoo|icloud|live|msn|me|protonmail|cwpanama|cableonda)$/.test(d)) return '';
    if (!/(arq|studio|estudio|design|diseno)/.test(d)) return '';           // solo si el correo es de una firma de arquitectos
    d = d.replace(/(arquitectos|arquitecto|arquitectura|arquitect|arq|asociados|studio|estudio|design|diseno|group)$/, '').replace(/^[-.]+|[-.]+$/g, '');
    return d ? d.charAt(0).toUpperCase() + d.slice(1) : '';
  }

  const nombreOP = t => t.replace(/\bRECÁMARA\b/g, 'REC.').replace(/\s+/g, ' ').trim();

  async function leerPDF(buffer, nombreArchivo) {
    const paginas = await leerTokens(buffer);
    if (!paginas.length) throw new Error('El PDF está vacío.');
    const todas = paginas.flatMap(P => lineas(P.toks).map(l => ({ ...l, p: P.n })));
    const total = paginas.reduce((s, P) => s + P.toks.length, 0);
    if (total < 20) throw new Error('Este PDF no tiene texto (parece una foto escaneada). Pásalo por el sistema de cotizaciones para que salga con texto, o llena el formulario a mano.');

    // Encabezado
    const cab = {};
    const reCab = /(Cliente|Nit o c\.c\.|Dirección|E-mail|Teléfono|Fecha|Ciudad|Vencimiento)\s*:/gi;
    for (const l of lineas(paginas[0].toks)) {
      const m = [...l.txt.matchAll(reCab)];
      m.forEach((x, i) => {
        const v = l.txt.slice(x.index + x[0].length, i + 1 < m.length ? m[i + 1].index : undefined).trim();
        const k = x[1].toLowerCase();
        if (!(k in cab)) cab[k] = v;
      });
    }
    let numero = null;
    for (const l of todas) { const m = l.txt.match(/N\s*[°º]\s*(\d{4,})/); if (m) { numero = m[1]; break; } }
    if (!numero && nombreArchivo) { const m = String(nombreArchivo).match(/^\s*(\d{4,})/); if (m) numero = m[1]; }

    // Ítems
    const items = paginas.flatMap(itemsDePagina);

    // Totales de la cotización (para comprobar que la suma cuadra)
    const tot = {};
    const reT = { subtotal: /^SUBTOTAL\s+USD\s*([\d.,]+)$/i, descuento: /^DESCUENTO\s+USD\s*([\d.,]+)$/i, itbms: /^ITBMS\s+USD\s*([\d.,]+)$/i, total: /^TOTAL\s+USD\s*([\d.,]+)$/i };
    for (const P of paginas) {
      for (const l of lineas(P.toks.filter(k => k.x >= 0.68 * P.W))) {
        for (const k in reT) { const m = l.txt.match(reT[k]); if (m) tot[k] = num(m[1]); }
      }
    }
    let entrega = '';
    for (const l of todas) { const m = l.txt.match(/TIEMPO DE ENT\w*\s*:?\s*(.*)$/i); if (m && m[1]) { entrega = m[1].trim(); break; } }   // (la plantilla dice "ENTEGA")

    return resultado({ cab, numero, items, tot, entrega, paginas: paginas.length, fuente: 'pdf' });
  }

  // Lo que sale de leer una cotización, venga de PDF o de Excel
  function resultado(o) {
    const cab = o.cab, tot = o.tot;
    const items = o.items.map((it, i) => Object.assign({}, it, { pos: i + 1, nombre: nombreOP(it.titulo), acabado: acabadoDe(it.desc) }));
    const suma = items.reduce((s, i) => s + (i.total || 0), 0);
    const avisos = [];
    if (!o.numero) avisos.push('No encontré el número de la cotización.');
    if (!items.length) avisos.push('No pude encontrar los ítems de la cotización: agrégalos a mano.');
    if (items.some(i => i.total == null)) avisos.push('A algún ítem no le encontré el precio: escríbelo para calcular su nivel.');
    if (items.length && tot.subtotal != null && Math.abs(suma - tot.subtotal) > 1) {
      avisos.push('La suma de los ítems (' + suma.toLocaleString('en-US') + ') no coincide con el subtotal de la cotización (' + tot.subtotal.toLocaleString('en-US') + '): revisa los montos.');
    }
    return {
      numero: o.numero,
      fecha: fechaDe(cab.fecha),
      cliente: (cab.cliente || '').trim(),
      direccion: (cab.dirección || '').trim(),
      email: (cab['e-mail'] || '').trim(),
      telefono: (cab.teléfono || '').trim(),
      vencimiento: (cab.vencimiento || '').trim(),
      entrega: o.entrega,
      arquitecto: arquitectoDe(cab['e-mail']),
      items, totales: tot, suma, avisos, paginas: o.paginas, fuente: o.fuente,
    };
  }

  // ── Leer el Excel de la cotización (hojas A, B, C… = las páginas; la hoja APU, que trae costos, no se lee) ──

  const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
  let xlsxP = null;
  function cargarXlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (xlsxP) return xlsxP;
    xlsxP = new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = XLSX_URL;
      s.onload = () => ok(window.XLSX);
      s.onerror = () => { xlsxP = null; mal(new Error('No se pudo cargar el lector de Excel. Revisa el internet.')); };
      document.head.appendChild(s);
    });
    return xlsxP;
  }

  async function leerExcel(buffer, nombreArchivo) {
    const X = await cargarXlsx();
    const wb = X.read(new Uint8Array(buffer), { type: 'array' });
    const txt = x => String(x.v).replace(/\s+/g, ' ').trim();
    const hojas = [];
    for (const nombre of wb.SheetNames) {
      const ws = wb.Sheets[nombre], mapa = new Map();
      for (const k of Object.keys(ws)) {
        if (k[0] === '!') continue;
        const c = ws[k];
        if (c == null || c.v === undefined || c.v === null || String(c.v).trim() === '') continue;
        const a = X.utils.decode_cell(k);
        if (!mapa.has(a.r)) mapa.set(a.r, []);
        mapa.get(a.r).push({ c: a.c, v: c.v, t: typeof c.v === 'number' ? 'n' : 's' });
      }
      const filas = [...mapa.entries()].sort((p, q) => p[0] - q[0]).map(([r, cs]) => ({ r, cs: cs.sort((p, q) => p.c - q.c) }));
      if (filas.some(f => f.cs.some(x => x.t === 's' && /^COTIZACI[OÓ]N$/i.test(txt(x))))) hojas.push({ nombre, filas });
    }
    if (!hojas.length) throw new Error('No encontré hojas de cotización en este Excel.');

    // Encabezado (primera hoja): cada etiqueta trae su valor en la celda de al lado
    const cab = {};
    const reL = /^(cliente|nit o c\.c\.|dirección|e-mail|teléfono|fecha|ciudad|vencimiento)\s*:?\s*$/i;
    for (const f of hojas[0].filas) {
      f.cs.forEach((x, i) => {
        if (x.t !== 's') return;
        const m = txt(x).match(reL);
        if (!m) return;
        const sig = f.cs[i + 1];
        const k = m[1].toLowerCase();
        if (!(k in cab)) cab[k] = sig && !reL.test(txt(sig)) ? txt(sig) : '';
      });
    }
    let numero = null;
    for (const h of hojas) {
      for (const f of h.filas) for (const x of f.cs) { if (!numero && x.t === 's') { const m = txt(x).match(/N\s*[°º]\s*(\d{4,})/); if (m) numero = m[1]; } }
    }
    if (!numero && nombreArchivo) { const m = String(nombreArchivo).match(/^\s*(\d{4,})/); if (m) numero = m[1]; }

    // Ítems: la descripción empieza con "TÍTULO |"; el precio unitario y el total van en las celdas siguientes
    const items = [];
    hojas.forEach((h, hi) => {
      for (const f of h.filas) {
        const d = f.cs.find(x => x.t === 's' && x.c <= 3 && tituloDe(txt(x)));
        if (!d) continue;
        const t = txt(d), nums = f.cs.filter(x => x.t === 'n' && x.c > d.c), cant = f.cs.find(x => x.t === 'n' && x.c < d.c);
        items.push({
          titulo: tituloDe(t), desc: t.slice(t.indexOf('|') + 1).trim(),
          unit: nums.length ? nums[0].v : null, total: nums.length ? (nums[1] ? nums[1].v : nums[0].v) : null,
          cantidad: cant ? cant.v : 1, pagina: hi + 1,
        });
      }
    });

    // Totales y tiempo de entrega
    const tot = {};
    const reT = { subtotal: /^SUBTOTAL$/i, descuento: /^DESCUENTO$/i, itbms: /^ITBMS$/i, total: /^TOTAL$/i };
    let entrega = '';
    for (const h of hojas) {
      for (const f of h.filas) {
        f.cs.forEach((x, i) => {
          if (x.t !== 's') return;
          const s = txt(x);
          for (const k in reT) { if (reT[k].test(s)) { const n = f.cs.slice(i + 1).find(y => y.t === 'n'); if (n) tot[k] = n.v; } }
          if (!entrega && /^TIEMPO DE ENT/i.test(s)) { const n = f.cs.slice(i + 1).find(y => y.t === 's'); if (n) entrega = txt(n); }
        });
      }
    }
    return resultado({ cab, numero, items, tot, entrega, paginas: hojas.length, fuente: 'excel' });
  }

  // PDF o Excel
  async function leerArchivo(f) {
    const buf = await f.arrayBuffer();
    return /\.xls[xm]?$/i.test(f.name) ? leerExcel(buf, f.name) : leerPDF(buf, f.name);
  }

  // ── El PDF de producción ──────────────────────────────────

  const PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
  let pdflibP = null;
  function cargarPdflib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (pdflibP) return pdflibP;
    pdflibP = new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = PDFLIB;
      s.onload = () => ok(window.PDFLib);
      s.onerror = () => { pdflibP = null; mal(new Error('No se pudo cargar el generador de PDF. Revisa el internet.')); };
      document.head.appendChild(s);
    });
    return pdflibP;
  }

  // marcas: [{ pagina, y, grupo, texto }] una por ítem del PDF. Los ítems con el mismo grupo son una sola OP;
  // texto = lo que se escribe en la celda de la cantidad ('' = se deja en blanco).
  async function pdfProduccion(buffer, marcas) {
    const [lib, PL] = await Promise.all([cargarPdfjs(), cargarPdflib()]);
    const pdf = await lib.getDocument({ data: new Uint8Array(buffer.slice(0)) }).promise;
    const doc = await PL.PDFDocument.create();
    const Z = 4, avisos = [], imagenes = [];

    for (let n = 1; n <= pdf.numPages; n++) {
      const p = await pdf.getPage(n);
      const v1 = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: Z });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await p.render({ canvasContext: g, viewport: vp, intent: 'print' }).promise;
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const oscuro = (x, y) => { const i = (y * c.width + x) * 4; return px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11 < 150; };

      const tc = await p.getTextContent();
      const toks = tc.items.filter(i => i.str && i.str.trim() !== '')
        .map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height || Math.abs(i.transform[3]) || 8 }));
      const W = v1.width;

      // 1. Dónde hay precios
      const tapar = new Set();
      const soloPrecio = /^(\s|USD|US|\$|B\/\.|[\d.,()\-])+$/i;
      const huelePrecio = /(USD|US\$|\$|B\/\.)\s*\d|\b\d{1,3}(,\d{3})+(\.\d+)?\b/i;
      for (const l of lineas(toks.filter(k => k.x >= 0.64 * W))) {
        const conMoneda = /USD|\$|B\/\./.test(l.txt);
        for (const k of l.t) {
          if ((conMoneda && soloPrecio.test(k.s)) || huelePrecio.test(k.s)) tapar.add(k);
        }
      }
      for (const k of toks) {
        if (tapar.has(k)) continue;
        if (/(USD|US\$|B\/\.)\s*\d/i.test(k.s)) avisos.push('Página ' + n + ': hay un monto escrito fuera de la columna de precios ("' + k.s.trim().slice(0, 70) + '"). Lo tapé completo; revisa que no falte texto.');
        if (/(USD|US\$|B\/\.)\s*\d/i.test(k.s)) tapar.add(k);
      }

      // 2. Las celdas de la columna de cantidad (se buscan sus bordes en el dibujo)
      const celdaEn = (cx, cy) => {
        const media = Math.round(11 * Z);
        const rayaH = y => { let d = 0; for (let x = cx - media; x <= cx + media; x++) if (oscuro(x, y)) d++; return d >= (2 * media + 1) * 0.92; };
        let t = cy; while (t > 0 && !rayaH(t)) t--;
        let b = cy; while (b < c.height - 1 && !rayaH(b)) b++;
        if (t <= 0 || b >= c.height - 1 || b - t < 8) return null;
        const rayaV = x => { let d = 0, N = 0; for (let y = t + 3; y <= b - 3; y++) { N++; if (oscuro(x, y)) d++; } return N > 0 && d >= N * 0.92; };
        let l = cx; while (l > 0 && !rayaV(l)) l--;
        let r = cx; while (r < c.width - 1 && !rayaV(r)) r++;
        if (l <= 0 || r >= c.width - 1 || r - l > c.width * 0.2) return null;
        return { t, b, l, r };
      };
      const cants = toks.filter(k => /^\s*\d{1,3}\s*$/.test(k.s) && k.x + k.w / 2 < 0.19 * W).map(k => {
        const [vx, vy] = vp.convertToViewportPoint(k.x + k.w / 2, k.y + k.h * 0.35);
        return { k, celda: celdaEn(Math.round(vx), Math.round(vy)) };
      }).filter(q => q.celda);

      const enPagina = [];
      for (const m of marcas.filter(m => m.pagina === n)) {
        const ty = vp.convertToViewportPoint(0, m.y + 3)[1];
        let q = cants.find(q => ty > q.celda.t && ty < q.celda.b);
        if (!q && cants.length) {
          const ref = cants[0].celda, celda = celdaEn(Math.round((ref.l + ref.r) / 2), Math.round(ty));
          if (celda) q = { k: cants[0].k, celda };
        }
        if (!q) { avisos.push('Página ' + n + ': no encontré la casilla para escribir ' + (m.texto || 'un ítem') + '.'); continue; }
        enPagina.push({ grupo: m.grupo, texto: m.texto, celda: q.celda, fs: q.k.h });
      }

      // 3. Tapar precios
      g.fillStyle = '#fff';
      for (const k of tapar) {
        const [x0, y0] = vp.convertToViewportPoint(k.x - 0.8, k.y + k.h * 1.0);
        const [x1, y1] = vp.convertToViewportPoint(k.x + k.w + 0.8, k.y - k.h * 0.28);
        const X0 = Math.max(0, Math.floor(x0)), X1 = Math.min(c.width - 1, Math.ceil(x1));
        let Y0 = Math.floor(y0), Y1 = Math.ceil(y1);
        // sin comerse las rayas de la tabla: el tapado se detiene en la primera raya hacia arriba y hacia abajo
        const esRaya = y => { let d = 0; for (let x = X0; x <= X1; x++) if (oscuro(x, y)) d++; return d >= (X1 - X0 + 1) * 0.97; };
        const medio = Math.round((Y0 + Y1) / 2);
        for (let y = medio; y >= Y0; y--) if (esRaya(y)) { Y0 = y + 1; break; }
        for (let y = medio; y <= Y1; y++) if (esRaya(y)) { Y1 = y; break; }
        g.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
      }

      // 4. Escribir las OPs. Si dos ítems de la misma OP están seguidos, sus celdas se vuelven una.
      enPagina.sort((a, b) => a.celda.t - b.celda.t);
      const tramos = [];
      for (const e of enPagina) {
        const u = tramos[tramos.length - 1];
        if (u && u.grupo === e.grupo && e.celda.t - u.b < 4 * Z) u.b = e.celda.b;
        else tramos.push({ grupo: e.grupo, texto: e.texto, fs: e.fs, t: e.celda.t, b: e.celda.b, l: e.celda.l, r: e.celda.r });
      }
      for (const u of tramos) {
        g.fillStyle = '#fff';
        g.fillRect(u.l + 1, u.t + 1, u.r - u.l - 1, u.b - u.t - 1);
        if (!u.texto) continue;
        let fs = Math.max(u.fs, 6) * Z;
        const fuente = () => fs + 'px Calibri, Carlito, "Segoe UI", Arial, sans-serif';
        g.font = fuente();
        const ancho = g.measureText(u.texto).width, max = (u.r - u.l) * 0.88;
        if (ancho > max) { fs = fs * max / ancho; g.font = fuente(); }
        g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(u.texto, (u.l + u.r) / 2, (u.t + u.b) / 2);
      }

      const url = c.toDataURL('image/jpeg', 0.93);
      imagenes.push(url);
      const pag = doc.addPage([v1.width, v1.height]);
      pag.drawImage(await doc.embedJpg(url), { x: 0, y: 0, width: v1.width, height: v1.height });
      c.width = c.height = 0;
    }
    return { bytes: await doc.save(), imagenes, avisos };
  }

  window.WCCotizacion = { leerPDF, leerExcel, leerArchivo, nivelPorMonto, acabadoDe, arquitectoDe, fechaDe, pdfProduccion, RANGOS_BASE };

  // ─────────────────────────────────────────────────────────────
  // La pantalla (solo en la bitácora de Ventas)
  // ─────────────────────────────────────────────────────────────
  const V = typeof VistaProyectos !== 'undefined' ? VistaProyectos : null;
  if (!V || typeof V.dibujar !== 'function' || typeof PV_CONFIG === 'undefined' || PV_CONFIG.bitacora !== 'ventas') return;

  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const usd = n => (n == null || n === '' || isNaN(n)) ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const baseNombre = s => norm(String(s || '').split('/')[0]).replace(/^familia /, '');     // "FAMILIA X" y "X" son el mismo cliente
  const slugArchivo = n => {
    const i = n.lastIndexOf('.');
    const base = i > 0 ? n.slice(0, i) : n, ext = i > 0 ? n.slice(i).toLowerCase().replace(/[^a-z0-9.]/g, '') : '';
    return (base.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'archivo') + ext;
  };

  let oficial = false, cfgNivel = null, cfgLeida = false, S = null, host = null, buscaT = null, buscaN = 0;
  const esAdm = () => !!(V.yo && V.yo.es_admin);
  const puede = () => V.nivel === 'editar';   // la base decide qué le toca a cada quien; ya no hace falta ser administrador

  async function leerConfig() {
    if (cfgLeida) return;
    cfgLeida = true;
    try {
      const r = await V.sb.from('config').select('clave,valor').in('clave', ['portal_oficial', 'rangos_nivel']);
      for (const x of (r.data || [])) {
        if (x.clave === 'portal_oficial') oficial = x.valor === true;
        if (x.clave === 'rangos_nivel') cfgNivel = x.valor;
      }
    } catch (e) { /* queda la tabla incluida en este archivo y el modo prueba */ }
  }
  const tope = () => (cfgNivel && cfgNivel.tope) || RANGOS_BASE.tope;
  const nivelCalc = m => (m === '' || m == null || isNaN(m)) ? '' : nivelPorMonto(Number(m), cfgNivel);
  // El nivel sale del precio de UNA unidad: si la línea trae varias (p. ej. 2 puertas), se divide el total entre la cantidad
  const base = (monto, cant) => (monto === '' || monto == null || isNaN(monto)) ? '' : (Number(cant) > 1 ? Number(monto) / Number(cant) : Number(monto));
  let uidN = 0;
  const juntasDe = o => (S ? S.ops.filter(x => x.inc && x.con === o.uid) : []);
  const baseOP = o => {
    const partes = [o].concat(juntasDe(o)).map(x => base(x.monto, x.cant)).filter(v => v !== '');
    return partes.length ? partes.reduce((s, v) => s + v, 0) : '';
  };
  const nivelOP = o => nivelCalc(baseOP(o));

  // ── Estilo ──────────────────────────────────────────────
  const st = document.createElement('style');
  st.textContent = [
    '.cz-nueva { background: var(--text, #2b2622); color: #fff; border-color: transparent; font-weight: 600; }',
    '.cz-nueva:hover { background: #4a413a; }',
    '.cz-modal .pv-modal-c { width: min(1220px, 97vw); max-height: 92vh; display: flex; flex-direction: column; }',
    '.cz-tabla .cz-con { width: 150px; }',
    '.cz-tabla tr.junta td { background: #f6f1e8; } .cz-tabla tr.junta [data-f="nombre"] { padding-left: 22px; }',
    '.cz-tabla .pf-in:disabled { opacity: .55; }',
    '.cz-prev { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: rgba(30, 26, 22, .72); padding: 18px; }',
    '.cz-prev-c { flex: 1; min-height: 0; width: min(900px, 100%); margin: 0 auto; background: #fff; border-radius: 14px; display: flex; flex-direction: column; overflow: hidden; }',
    '.cz-prev-h { padding: 12px 16px; border-bottom: 1px solid #ece5da; line-height: 1.45; } .cz-prev-h b { display: block; }',
    '.cz-prev-p { flex: 1; min-height: 0; overflow: auto; background: #e9e4dc; padding: 12px; }',
    '.cz-prev-p img { display: block; width: 100%; margin: 0 auto 12px; background: #fff; box-shadow: 0 1px 6px rgba(0, 0, 0, .18); }',
    '.cz-prev-f { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px; border-top: 1px solid #ece5da; }',
    '.cz-cuerpo { overflow: auto; flex: 1; padding: 0 4px 4px 0; }',
    '.cz-drop { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 38px 16px; border: 2px dashed var(--border, #d8cfc2); border-radius: 14px; cursor: pointer; text-align: center; }',
    '.cz-drop:hover, .cz-drop.sobre { border-color: var(--text, #2b2622); background: #faf7f2; }',
    '.cz-drop b { font-size: 15px; } .cz-drop span { color: var(--muted, #7a7068); }',
    '.cz-ayuda { color: var(--muted, #7a7068); line-height: 1.5; margin: 12px 0 0; }',
    '.cz-msg { margin: 12px 0 0; } .cz-msg.err { color: #b42318; }',
    '.cz-leyendo { padding: 40px 0; text-align: center; color: var(--muted, #7a7068); }',
    '.cz-prueba, .cz-aviso { border-radius: 10px; padding: 9px 12px; margin: 0 0 10px; line-height: 1.45; font-size: 12.5px; }',
    '.cz-prueba { background: #fbf3e4; border: 1px solid #efd9a8; color: #6b4e0f; }',
    '.cz-aviso { background: #fdecea; border: 1px solid #f3b8b1; color: #8a1f17; }',
    '.cz-chip { display: inline-block; background: #f1ece4; border-radius: 999px; padding: 4px 11px; font-weight: 500; margin: 0 8px 8px 0; }',
    '.cz-sec { font-weight: 700; margin: 14px 0 8px; display: flex; align-items: baseline; gap: 8px; } .cz-sec small { font-weight: 400; color: var(--muted, #7a7068); }',
    '.cz-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px 12px; }',
    '.cz-grid label { display: flex; flex-direction: column; gap: 4px; font-weight: 600; font-size: 12px; min-width: 0; }',
    '.cz-grid label small { font-weight: 400; color: var(--muted, #7a7068); }',
    '.cz-grid .cz-2 { grid-column: span 2; } .cz-grid .cz-3 { grid-column: span 3; }',
    '.cz-grid .pf-in, .cz-tabla .pf-in { width: 100%; flex: none; box-sizing: border-box; }',
    '.cz-off { opacity: .4; pointer-events: none; }',
    '.cz-dest { border: 1px solid #efd9a8; background: #fbf3e4; border-radius: 12px; padding: 10px 14px; margin: 0 0 6px; display: flex; flex-direction: column; gap: 6px; }',
    '.cz-dest.fuerte { border-color: #f3b8b1; background: #fdecea; }',
    '.cz-dest p { margin: 0; line-height: 1.45; } .cz-dest label { display: flex; align-items: center; gap: 8px; cursor: pointer; }',
    '.cz-dest select { flex: 1; min-width: 0; }',
    '.cz-tabla-w { overflow-x: auto; border: 1px solid var(--border, #e6dfd5); border-radius: 10px; }',
    '.cz-tabla { width: 100%; border-collapse: collapse; }',
    '.cz-tabla th { text-align: left; font-size: 11.5px; color: var(--muted, #7a7068); padding: 7px 8px; background: #faf7f2; position: sticky; top: 0; }',
    '.cz-tabla td { padding: 4px 6px; border-top: 1px solid #f0eae0; vertical-align: middle; }',
    '.cz-tabla tr.off td { opacity: .45; }',
    '.cz-noop { white-space: nowrap; color: var(--muted, #7a7068); font-variant-numeric: tabular-nums; }',
    '.cz-tabla .cz-sfx { width: 54px; display: inline-block; } .cz-cant { color: var(--muted, #7a7068); white-space: nowrap; text-align: right; }',
    '.cz-tabla .cz-num { width: 92px; } .cz-tabla .cz-niv { width: 70px; }',
    '.cz-warn { color: #b54708; cursor: help; margin-left: 4px; }',
    '.cz-x { border: 0; background: none; cursor: pointer; color: var(--muted, #7a7068); padding: 2px 6px; border-radius: 6px; } .cz-x:hover { background: #efe9e1; }',
    '.cz-resumen { margin-left: 12px; color: var(--muted, #7a7068); } .cz-resumen.mal { color: #b54708; font-weight: 600; }',
    '.cz-err { color: #b42318; margin-right: auto; align-self: center; font-weight: 500; }',
    '@media (max-width: 760px) { .cz-grid { grid-template-columns: 1fr; } .cz-grid .cz-2, .cz-grid .cz-3 { grid-column: auto; } }',
  ].join('\n');
  document.head.appendChild(st);

  // ── Botón en la barra ───────────────────────────────────
  function decorar() {
    if (!V.raiz || !puede()) return;
    const barra = V.raiz.querySelector('.pv-barra');
    if (!barra || barra.querySelector('#cz-nueva')) return;
    const b = document.createElement('button');
    b.id = 'cz-nueva'; b.type = 'button'; b.className = 'pv-btn-sec cz-nueva';
    b.textContent = '📄 Nueva cotización';
    b.title = 'Crear el proyecto y sus OPs desde el PDF de la cotización';
    const r = barra.querySelector('#pv-recargar');
    if (r) r.before(b); else barra.appendChild(b);
  }
  const dibujarOriginal = V.dibujar;
  V.dibujar = function () {
    const r = dibujarOriginal.apply(this, arguments);
    try { if (cfgLeida) decorar(); else leerConfig().then(decorar); } catch (e) { console.warn('cotizacion:', e); }
    return r;
  };
  document.addEventListener('click', e => {
    if (e.target.closest && e.target.closest('#cz-nueva')) { e.preventDefault(); abrir(); }
  });

  // ── La ventana ──────────────────────────────────────────
  const caja = () => host.querySelector('.pv-modal-c');

  function abrir(archivo) {
    if (!puede()) { V._toast('Por ahora solo los administradores pueden crear proyectos aquí.', true); return; }
    cerrar(true);
    S = { paso: 'archivo', arch: null, paginas: 0, datos: null, p: null, ops: [], dest: { modo: 'nuevo', id: null }, exist: [], destTocado: false, buscando: false, inicioOP: 0 };
    host = document.createElement('div');
    host.className = 'pv-modal cz-modal';
    host.innerHTML = '<div class="pv-modal-c" role="dialog" aria-label="Nueva cotización"></div>';
    document.body.appendChild(host);
    host.addEventListener('click', alClic);
    host.addEventListener('input', alEscribir);
    host.addEventListener('change', alCambiar);
    host.addEventListener('dragover', e => { e.preventDefault(); const d = e.target.closest && e.target.closest('.cz-drop'); if (d) d.classList.add('sobre'); });
    host.addEventListener('dragleave', e => { const d = e.target.closest && e.target.closest('.cz-drop'); if (d) d.classList.remove('sobre'); });
    host.addEventListener('drop', e => { e.preventDefault(); if (S.paso === 'archivo' && e.dataTransfer.files[0]) leer(e.dataTransfer.files[0]); });
    document.addEventListener('keydown', tecla, true);
    pintarArchivo();
    if (archivo) leer(archivo);
  }

  function cerrar(sinPreguntar) {
    if (!host) return;
    if (!sinPreguntar && S && S.paso === 'form' && !confirm('¿Descartar esta cotización sin crear nada?')) return;
    document.removeEventListener('keydown', tecla, true);
    host.remove(); host = null; S = null;
  }
  function tecla(e) { if (e.key === 'Escape' && host) { e.stopPropagation(); cerrar(); } }

  function pintarArchivo(msg, err) {
    S.paso = 'archivo';
    caja().innerHTML = '<h3>Nueva cotización</h3><div class="cz-cuerpo">'
      + '<label class="cz-drop"><input type="file" id="cz-file" accept="application/pdf,.pdf,.xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>'
      + '<b>Arrastra aquí la cotización (PDF o Excel)</b><span>o haz clic para elegirla</span></label>'
      + (msg ? '<p class="cz-msg' + (err ? ' err' : '') + '">' + esc(msg) + '</p>' : '')
      + '<p class="cz-ayuda">Leo el archivo en tu computadora y saco el cliente, el número, la fecha y cada ítem con su precio. El archivo no se sube ni se guarda en ningún lado, y los precios tampoco: solo queda el nivel de cada OP. Antes de crear nada tú lo revisas y lo corriges.</p>'
      + '<p class="cz-ayuda"><a href="#" data-cz="manual">Prefiero llenarlo a mano</a></p></div>'
      + '<div class="pv-modal-pie"><button class="pv-btn-sec" data-cz="cerrar">Cancelar</button></div>';
  }

  async function leer(f) {
    if (!/\.(pdf|xls|xlsx|xlsm)$/i.test(f.name) && f.type !== 'application/pdf') { pintarArchivo('Ese archivo no es un PDF ni un Excel.', true); return; }
    if (f.size > 30 * 1024 * 1024) { pintarArchivo('El archivo pesa más de 30 MB.', true); return; }
    caja().querySelector('.cz-cuerpo').innerHTML = '<p class="cz-leyendo">Leyendo la cotización…</p>';
    try {
      const buf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? await f.arrayBuffer() : null;
      const d = await leerArchivo(f);
      S.buf = buf;          // solo en memoria, para armar el PDF de producción
      armar(d, f);
    } catch (e) {
      console.warn('cotizacion:', e);
      pintarArchivo((e && e.message) || String(e), true);
    }
  }

  const compNombre = p => [String(p.cliente || '').trim().toUpperCase(), String(p.numero || '').trim(), String(p.arq || '').trim()].filter(Boolean).join(' / ');

  // El cierre de venta es el día en que se sube el proyecto (se puede cambiar antes de crear)
  const hoyPanama = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Panama' }).format(new Date());

  function armar(d, f) {
    const p = {
      cliente: String(d ? d.cliente : '').trim().toUpperCase(),
      numero: d && d.numero ? d.numero : '', arq: d ? d.arquitecto : '', ubic: d ? d.direccion : '',
      cierre: hoyPanama(), fechaCot: d && d.fecha ? d.fecha : '', entrega: '', prioridad: '', coment: '', nombre: '', nombreManual: false,
    };
    p.nombre = compNombre(p);
    // Privacidad: NINGÚN archivo de cotización se guarda (ni PDF ni Excel): solo se lee aquí y se descarta.
    S.excel = !!(d && d.fuente === 'excel');
    S.fuente = f ? f.name : null;
    S.arch = null; S.paginas = d ? d.paginas : 0; S.datos = d; S.p = p;
    // El N.º de OP sigue la posición del ítem en la cotización (25294-01, -02…); se puede cambiar
    if (!d) S.buf = null;
    S.ops = d ? d.items.map(i => ({ inc: true, sfx: '', sfxManual: false, pag: i.pagina, y: i.y, cant: i.cantidad || 1, nombre: i.nombre, monto: i.total == null ? '' : i.total, nivel: nivelCalc(base(i.total, i.cantidad || 1)), nivelManual: false, acabado: i.acabado || '' }))
              : [{ inc: true, sfx: '', sfxManual: false, cant: 1, nombre: '', monto: '', nivel: '', nivelManual: false, acabado: '', manual: true }];
    pintarForm();
    buscar();
  }

  // ── El formulario ───────────────────────────────────────
  function lab(txt, html, cls) { return '<label class="' + (cls || '') + '">' + txt + html + '</label>'; }
  function inp(k, attrs) { return '<input class="pf-in" type="text" data-p="' + k + '" value="' + esc(S.p[k]) + '" autocomplete="off" ' + (attrs || '') + '>'; }

  function filaOP(o, i) {
    if (!o.uid) o.uid = 'op' + (++uidN);
    if (o.con === undefined) o.con = '';
    return '<tr data-i="' + i + '"' + (o.inc ? '' : ' class="off"') + '>'
      + '<td><input type="checkbox" data-f="inc"' + (o.inc ? ' checked' : '') + ' title="Crear esta OP"></td>'
      + '<td class="cz-noop"><span class="cz-pre"></span><input class="pf-in cz-sfx" type="text" data-f="sfx" value="' + esc(o.sfx) + '" maxlength="4" autocomplete="off" title="Se numera solo en orden. Si juntas OPs (desmarcas una), las siguientes se recorren. Si escribes un número, se respeta y la cuenta sigue desde ahí; borra el número para volver a numerar solo."></td>'
      + '<td><input class="pf-in" type="text" data-f="nombre" value="' + esc(o.nombre) + '" autocomplete="off"></td>'
      + '<td class="cz-cant" title="Cantidad en la cotización">' + (o.cant > 1 ? '×' + esc(o.cant) + '<br><small>' + usd(base(o.monto, o.cant)) + ' c/u</small>' : '') + '</td>'
      + '<td><input class="pf-in cz-num" type="number" min="0" step="any" data-f="monto" value="' + esc(o.monto) + '"></td>'
      + '<td><input class="pf-in cz-niv" type="number" min="0" step="0.5" data-f="nivel" value="' + esc(o.nivel) + '" title="Sale de la tabla de rangos; puedes cambiarlo"><span class="cz-warn" hidden title="Pasa del tope de la tabla de rangos: se puso el nivel más alto">⚠</span></td>'
      + '<td><input class="pf-in" type="text" data-f="acabado" value="' + esc(o.acabado) + '" autocomplete="off"></td>'
      + '<td><select class="pf-in cz-con" data-f="con" title="Para que este ítem quede dentro de otra OP, elige cuál"></select></td>'
      + '<td>' + (o.manual ? '<button type="button" class="cz-x" data-cz="quitar" title="Quitar esta fila">✕</button>' : '') + '</td></tr>';
  }

  function pintarForm() {
    S.paso = 'form';
    const d = S.datos;
    const avisos = (d && d.avisos || []).map(a => '<div class="cz-aviso">⚠ ' + esc(a) + '</div>').join('');
    caja().innerHTML = '<h3>Nueva cotización</h3><div class="cz-cuerpo">'
      + (!oficial ? '<div class="cz-prueba">Modo prueba: ClickUp sigue siendo el sistema oficial, así que lo que crees aquí no llega a ClickUp. Úsalo para probar; después un administrador lo puede borrar.</div>' : '')
      + '<span class="cz-chip">' + (S.fuente ? (S.excel ? '📊 ' : '📄 ') + esc(S.fuente) + (S.paginas ? (S.excel ? ' · ' + S.paginas + ' hoja' + (S.paginas === 1 ? '' : 's') : ' · ' + S.paginas + ' pág.') : '') : 'Sin archivo · llenado a mano') + '</span>'
      + '<span class="cz-chip">🔒 El archivo no se guarda: los precios solo se usan aquí para calcular el nivel</span>'
      + avisos
      + '<div id="cz-destino"></div>'
      + '<div class="cz-sec">Proyecto</div><div class="cz-grid" id="cz-proy">'
      + lab('Cliente', inp('cliente'), 'cz-solo-nuevo')
      + lab('N.º de cotización', inp('numero'))
      + lab('Arquitecto <small>opcional</small>', inp('arq'), 'cz-solo-nuevo')
      + lab('Ubicación <small>va en la descripción</small>', inp('ubic'), 'cz-2 cz-solo-nuevo')
      + lab('Prioridad', '<select class="pf-in" data-p="prioridad"><option value="">—</option><option value="urgente">Urgente</option><option value="alta">Alta</option><option value="normal">Normal</option><option value="baja">Baja</option></select>', 'cz-solo-nuevo')
      + lab('Cierre de venta <small>se pone hoy; si fue otro día, cámbiala</small>', '<input class="pf-in" type="date" data-p="cierre" value="' + esc(S.p.cierre) + '">')
      + lab('Entrega estimada' + (d && d.entrega ? ' <small>cotización: ' + esc(d.entrega) + '</small>' : ''), '<input class="pf-in" type="date" data-p="entrega" value="' + esc(S.p.entrega) + '">', 'cz-solo-nuevo')
      + lab('Comentarios / pendiente', inp('coment'), 'cz-solo-nuevo')
      + lab('Nombre del proyecto <small>se arma solo: CLIENTE / N.º / Arquitecto; puedes cambiarlo</small>', inp('nombre'), 'cz-3 cz-solo-nuevo')
      + '</div>'
      + '<div class="cz-sec">OPs de la cotización <small>una por ítem; el nivel sale del precio de una unidad (si hay varias, se divide entre la cantidad) y el acabado de la descripción</small></div>'
      + '<div class="cz-tabla-w"><table class="cz-tabla"><thead><tr><th></th><th>N.º OP</th><th>Nombre de la OP</th><th>Cant.</th><th>Monto USD <small>(total de la línea)</small></th><th>Nivel</th><th>Acabado</th><th>Juntar con</th><th></th></tr></thead><tbody id="cz-ops">'
      + S.ops.map(filaOP).join('') + '</tbody></table></div>'
      + '<p style="margin:10px 0 0"><button type="button" class="pv-btn-sec" data-cz="agregar">＋ Agregar OP</button><span class="cz-resumen" id="cz-resumen"></span></p>'
      + '</div>'
      + '<div class="pv-modal-pie"><span class="cz-err" id="cz-err"></span><button class="pv-btn-sec" data-cz="cerrar">Cancelar</button>'
      + (S.buf ? '<button class="pv-btn-sec" data-cz="pdf" id="cz-pdf" title="Ver el PDF sin precios y con los números de OP">👁 PDF de producción</button>' : '')
      + '<button class="pv-m-ok" data-cz="crear" id="cz-crear">Crear</button></div>';
    caja().querySelector('select[data-p="prioridad"]').value = S.p.prioridad;
    refrescar();
    pintarDestino();
  }

  // N.º OP de cada fila, resumen y botón
  function refrescar() {
    if (!host || S.paso !== 'form') return;
    const num = String(S.p.numero || '').trim() || '?????';
    const filas = host.querySelectorAll('#cz-ops tr');
    // Los N.º de OP se numeran solos en orden entre las OPs que se van a crear: si una se junta con otra
    // (se desmarca), las siguientes se recorren. Un número escrito a mano se respeta y la cuenta sigue desde ahí.
    // Un ítem solo puede estar junto a una OP que exista, se vaya a crear y no esté a su vez junta con otra
    S.ops.forEach(o => {
      if (!o.con) return;
      const c = S.ops.find(x => x.uid === o.con);
      if (!o.inc || !c || c === o || !c.inc || c.con) o.con = '';
    });
    let cuenta = 0;
    S.ops.forEach(o => {
      if (!o.inc || o.con) return;
      if (o.sfxManual && String(o.sfx).trim() !== '') { const k = parseInt(o.sfx, 10); cuenta = isNaN(k) ? cuenta + 1 : k; }
      else { cuenta++; o.sfx = String(cuenta).padStart(2, '0'); }
    });
    const cabezas = S.ops.filter(o => o.inc && !o.con);
    S.ops.forEach((o, i) => {
      const tr = filas[i]; if (!tr) return;
      tr.classList.toggle('off', !o.inc);
      tr.classList.toggle('junta', !!o.con);
      const cab = o.con ? S.ops.find(x => x.uid === o.con) : o;
      const si = tr.querySelector('.cz-sfx'), v = o.inc ? cab.sfx : '';
      if (si.value !== v) si.value = v;
      si.disabled = !o.inc || !!o.con;
      tr.querySelector('.cz-pre').textContent = num + '-';
      for (const f of ['nombre', 'nivel', 'acabado']) tr.querySelector('[data-f="' + f + '"]').disabled = !!o.con;
      if (!o.con && !o.nivelManual) {
        o.nivel = nivelOP(o);
        const ni = tr.querySelector('[data-f="nivel"]');
        if (ni !== document.activeElement) ni.value = o.nivel;
      }
      tr.querySelector('.cz-warn').hidden = !!o.con || !(Number(baseOP(o)) > tope());
      const sel = tr.querySelector('.cz-con');
      const html = '<option value="">—</option>' + cabezas.filter(x => x !== o).map(x => '<option value="' + esc(x.uid) + '">' + esc(x.sfx + ' · ' + (x.nombre || 'sin nombre')) + '</option>').join('');
      if (sel !== document.activeElement && sel._html !== html) { sel.innerHTML = html; sel._html = html; }
      sel.value = o.con;
      sel.disabled = !o.inc;
    });
    const inc = cabezas, suma = S.ops.filter(o => o.inc).reduce((s, o) => s + (Number(o.monto) || 0), 0);
    const sub = S.datos && S.datos.totales && S.datos.totales.subtotal;
    const r = host.querySelector('#cz-resumen');
    const nJ = S.ops.filter(o => o.con).length;
    let t = inc.length + ' OP' + (inc.length === 1 ? '' : 's') + ' de ' + S.ops.length + ' ítems' + (nJ ? ' (' + nJ + ' junto' + (nJ === 1 ? '' : 's') + ' con otra)' : '') + ' · suma USD ' + usd(suma);
    let mal = false;
    if (sub != null) {
      const todas = S.ops.every(o => o.inc);
      if (todas && Math.abs(suma - sub) <= 1) t += ' · coincide con el subtotal de la cotización ✓';
      else if (todas) { t += ' · el subtotal de la cotización es USD ' + usd(sub) + ' ⚠'; mal = true; }
      else t += ' · (subtotal de la cotización: USD ' + usd(sub) + ')';
    }
    r.textContent = t; r.classList.toggle('mal', mal);
    const ex = S.dest.modo === 'existente' && S.dest.id;
    host.querySelector('#cz-crear').textContent = ex
      ? 'Agregar ' + inc.length + ' OP' + (inc.length === 1 ? '' : 's') + ' al proyecto'
      : 'Crear proyecto' + (inc.length ? ' con ' + inc.length + ' OP' + (inc.length === 1 ? '' : 's') : '');
  }

  function pintarDestino() {
    const el = host && host.querySelector('#cz-destino');
    if (!el) return;
    const ex = S.dest.modo === 'existente' && S.dest.id;
    host.querySelectorAll('.cz-solo-nuevo').forEach(x => x.classList.toggle('cz-off', !!ex));
    if (S.buscando && !S.exist.length) { el.innerHTML = '<div class="cz-dest">Buscando si el proyecto ya existe…</div>'; return; }
    if (!S.exist.length) { el.innerHTML = ''; return; }
    const fuerte = S.exist.some(x => x.mismoNumero);
    const opts = S.exist.map(x => '<option value="' + esc(x.id) + '"' + (S.dest.id === x.id ? ' selected' : '') + '>' + esc(x.nombre) + ' · ' + esc(x.estado) + ' · ' + x.nops + ' OPs</option>').join('');
    el.innerHTML = '<div class="cz-dest' + (fuerte ? ' fuerte' : '') + '">'
      + '<b>' + (fuerte ? 'Esta cotización ya está en el portal' : 'Ya hay proyectos de este cliente') + '</b>'
      + '<p>' + (fuerte ? 'Probablemente se copió de ClickUp. Si le agregas las OPs, pueden quedar repetidas: revisa antes.'
                        : 'Si esta cotización amplía uno de esos proyectos, agrégala ahí y queda todo junto en vez de crear otro.') + '</p>'
      + '<label><input type="radio" name="cz-dest" value="existente"' + (ex ? ' checked' : '') + '> Agregar estas OPs al proyecto: <select class="pf-in" id="cz-dest-sel">' + opts + '</select></label>'
      + '<label><input type="radio" name="cz-dest" value="nuevo"' + (!ex ? ' checked' : '') + '> Crear un proyecto nuevo</label></div>';
  }

  // ── ¿Ya existe el proyecto? ─────────────────────────────
  function buscar() {
    clearTimeout(buscaT);
    buscaT = setTimeout(buscarYa, 450);
  }
  async function buscarYa() {
    if (!S || S.paso !== 'form') return;
    const mi = ++buscaN, num = String(S.p.numero || '').trim(), cli = String(S.p.cliente || '').trim().replace(/^FAMILIA\s+/i, '').replace(/[,()*%]/g, ' ').trim(), base = baseNombre(S.p.cliente);
    S.buscando = true; pintarDestino();
    const col = 'id,nombre,estado,valores';
    const f = [];
    if (cli.length >= 3) f.push('nombre.ilike.*' + cli + '*');
    if (num.length >= 4) f.push('nombre.ilike.*' + num + '*');
    try {
      const [a, b] = await Promise.all([
        f.length ? V.sb.from('items').select(col).eq('tipo', 'proyecto').is('unido_a', null).or(f.join(',')).limit(30) : Promise.resolve({ data: [] }),
        num.length >= 4 ? V.sb.from('items').select(col).eq('tipo', 'proyecto').is('unido_a', null).eq('valores->>no_op', num).limit(10) : Promise.resolve({ data: [] }),
      ]);
      if (mi !== buscaN || !S) return;
      const mapa = new Map();
      for (const x of [].concat(a.data || [], b.data || [])) {
        const mismoNumero = num.length >= 4 && ((x.valores && x.valores.no_op === num) || x.nombre.indexOf(num) >= 0);
        const mismoCliente = base.length >= 3 && baseNombre(x.nombre) === base;
        if (mismoNumero || mismoCliente) mapa.set(x.id, { id: x.id, nombre: x.nombre, estado: x.estado, mismoNumero, mismoCliente, nops: 0 });
      }
      const lista = [...mapa.values()].sort((p, q) => (q.mismoNumero - p.mismoNumero) || (q.mismoCliente - p.mismoCliente) || p.nombre.localeCompare(q.nombre)).slice(0, 8);
      await Promise.all(lista.map(async x => {
        const c = await V.sb.from('items').select('id', { count: 'exact', head: true }).eq('padre_id', x.id);
        x.nops = c.count || 0;
      }));
      if (mi !== buscaN || !S) return;
      S.exist = lista; S.buscando = false;
      if (!lista.length) S.dest = { modo: 'nuevo', id: null };
      else if (!S.destTocado || !lista.some(x => x.id === S.dest.id)) S.dest = { modo: 'existente', id: lista[0].id };
      pintarDestino(); refrescar();
    } catch (e) {
      console.warn('cotizacion: buscar', e);
      if (mi === buscaN && S) { S.buscando = false; S.exist = []; pintarDestino(); }
    }
  }
  // ── Eventos ─────────────────────────────────────────────
  function alEscribir(e) {
    const t = e.target;
    if (t.dataset && t.dataset.p) {
      const k = t.dataset.p; S.p[k] = t.value;
      if (k === 'nombre') { S.p.nombreManual = t.value.trim() !== ''; if (!S.p.nombreManual) { S.p.nombre = compNombre(S.p); t.value = S.p.nombre; } }
      else if (k === 'cliente' || k === 'numero' || k === 'arq') {
        if (!S.p.nombreManual) { S.p.nombre = compNombre(S.p); const n = host.querySelector('[data-p="nombre"]'); if (n) n.value = S.p.nombre; }
      }
      if (k === 'cliente' || k === 'numero') buscar();
      if (k === 'numero') refrescar();
      return;
    }
    const tr = t.closest && t.closest('tr[data-i]');
    if (!tr || !t.dataset.f) return;
    const o = S.ops[+tr.dataset.i], f = t.dataset.f;
    if (f === 'nombre' || f === 'acabado') o[f] = t.value;
    else if (f === 'sfx') { o.sfx = t.value; o.sfxManual = t.value.trim() !== ''; }   // vacío = vuelve a numerarse solo
    else if (f === 'monto') {
      o.monto = t.value;
    } else if (f === 'nivel') {
      o.nivel = t.value; o.nivelManual = t.value !== '';
      if (!o.nivelManual) { o.nivel = nivelOP(o); t.value = o.nivel; }
    }
    refrescar();
  }

  async function alCambiar(e) {
    const t = e.target;
    if (t.id === 'cz-file') { if (t.files[0]) leer(t.files[0]); return; }
    if (t.dataset && t.dataset.p === 'prioridad') { S.p.prioridad = t.value; return; }
    if (t.dataset && t.dataset.p) { S.p[t.dataset.p] = t.value; return; }
    if (t.dataset && t.dataset.f === 'inc') { S.ops[+t.closest('tr').dataset.i].inc = t.checked; refrescar(); return; }
    if (t.dataset && t.dataset.f === 'con') {
      const o = S.ops[+t.closest('tr').dataset.i], destino = t.value;
      if (destino) S.ops.forEach(x => { if (x.con === o.uid) x.con = destino; });   // lo que ya tenía junto se va con él
      o.con = destino;
      t.blur(); refrescar(); return;
    }
    if (t.name === 'cz-dest' || t.id === 'cz-dest-sel') {
      S.destTocado = true;
      const sel = host.querySelector('#cz-dest-sel'), radio = host.querySelector('input[name="cz-dest"]:checked');
      S.dest = { modo: radio ? radio.value : 'nuevo', id: sel ? sel.value : null };
      if (t.id === 'cz-dest-sel') S.dest.modo = 'existente';
      pintarDestino(); refrescar();
    }
  }
  function pintarFormConservando() { pintarForm(); }

  function alClic(e) {
    const b = e.target.closest && e.target.closest('[data-cz]');
    if (!b) return;
    const a = b.dataset.cz;
    if (a === 'cerrar') cerrar();
    else if (a === 'manual') { e.preventDefault(); armar(null, null); }
    else if (a === 'agregar') {
      S.ops.push({ inc: true, sfx: '', sfxManual: false, cant: 1, nombre: '', monto: '', nivel: '', nivelManual: false, acabado: '', manual: true });
      host.querySelector('#cz-ops').insertAdjacentHTML('beforeend', filaOP(S.ops[S.ops.length - 1], S.ops.length - 1));
      refrescar();
      const u = host.querySelectorAll('#cz-ops tr'); const l = u[u.length - 1]; if (l) l.querySelector('[data-f="nombre"]').focus();
    }
    else if (a === 'quitar') {
      const i = +b.closest('tr').dataset.i;
      S.ops.splice(i, 1);
      host.querySelector('#cz-ops').innerHTML = S.ops.map(filaOP).join('');
      refrescar();
    }
    else if (a === 'crear') crear();
    else if (a === 'pdf') verPDF();
    else if (a === 'pdf-cerrar') { const x = host.querySelector('.cz-prev'); if (x) x.remove(); }
    else if (a === 'pdf-bajar') { if (S.prod) bajar(S.prod.bytes, S.prod.nombre); }
  }

  // ── PDF de producción ───────────────────────────────────
  function bajar(bytes, nombre) {
    const u = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = u; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  }

  async function hacerPDF() {
    refrescar();
    const num = String(S.p.numero || '').trim();
    const marcas = S.ops.filter(o => o.pag).map(o => {
      const cab = o.con ? S.ops.find(x => x.uid === o.con) : o;
      return { pagina: o.pag, y: o.y, grupo: cab.uid, texto: o.inc ? num + '-' + String(cab.sfx).trim() : '' };
    });
    const r = await window.WCCotizacion.pdfProduccion(S.buf, marcas);
    const cli = String(S.p.cliente || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
    r.nombre = (num || 'COTIZACION') + '_ ' + (cli || 'PROYECTO') + ' - PRODUCCION.pdf';
    return r;
  }

  async function verPDF() {
    const b = host.querySelector('#cz-pdf'), txt = b.textContent;
    b.disabled = true; b.textContent = 'Armando el PDF…';
    const yo = S;
    try {
      const r = await hacerPDF();
      if (S !== yo || !host) return;
      S.prod = r;
      const d = document.createElement('div');
      d.className = 'cz-prev';
      d.innerHTML = '<div class="cz-prev-c"><div class="cz-prev-h"><b>PDF de producción</b>Revisa que no se vea ningún precio y que las OPs estén bien. Cuando le des a Crear también se descarga solo.'
        + r.avisos.map(a => '<div class="cz-aviso" style="margin:8px 0 0">⚠ ' + esc(a) + '</div>').join('') + '</div>'
        + '<div class="cz-prev-p">' + r.imagenes.map((u, i) => '<img alt="Página ' + (i + 1) + '" src="' + u + '">').join('') + '</div>'
        + '<div class="cz-prev-f"><button type="button" class="pv-btn-sec" data-cz="pdf-cerrar">Volver</button><button type="button" class="pv-m-ok" data-cz="pdf-bajar">⬇ Descargar</button></div></div>';
      host.appendChild(d);
    } catch (e) {
      console.warn('cotizacion: pdf', e);
      const x = host && host.querySelector('#cz-err');
      if (x) x.textContent = 'No pude armar el PDF de producción: ' + ((e && e.message) || e);
    }
    b.disabled = false; b.textContent = txt;
  }

  // ── Crear ───────────────────────────────────────────────
  async function crear() {
    const err = m => { const x = host && host.querySelector('#cz-err'); if (x) x.textContent = m || ''; return false; };
    err('');
    refrescar();
    const p = S.p, ops = S.ops.filter(o => o.inc && !o.con), ex = S.dest.modo === 'existente' && S.dest.id;
    if (!String(p.numero).trim()) return err('Falta el número de la cotización.');
    if (!ex) {
      if (!String(p.nombre).trim() && !String(p.cliente).trim()) return err('Falta el cliente.');
      if (!String(p.nombre).trim()) return err('Falta el nombre del proyecto.');
    }
    if (ops.some(o => !String(o.nombre).trim())) return err('Hay una OP sin nombre.');
    const sfx = ops.map(o => String(o.sfx || '').trim()).filter(Boolean);
    if (sfx.length !== ops.length) return err('Hay una OP sin número.');
    if (new Set(sfx).size !== sfx.length) return err('Hay dos OPs con el mismo número.');
    if (!ex && S.exist.some(x => x.mismoNumero) && !confirm('Esta cotización ya está en el portal. ¿Crear otro proyecto igualmente?')) return;
    const sinNivel = ops.filter(o => o.nivel === '' || o.nivel == null).length;
    if (sinNivel && !confirm(sinNivel + ' OP' + (sinNivel === 1 ? '' : 's') + ' sin nivel (falta el monto). ¿Crear de todos modos?')) return;

    const fecha = v => v + 'T09:00:00.000Z';
    const valores = {};
    valores.cierre_de_venta = fecha(p.cierre || hoyPanama());
    if (p.entrega) valores.entrega_estimada = fecha(p.entrega);
    if (String(p.coment).trim()) valores.comentarios_pendiente = String(p.coment).trim();
    const payload = {
      proyecto_id: ex ? S.dest.id : null,
      forzar: !ex && S.exist.some(x => x.mismoNumero),
      proyecto: { nombre: String(p.nombre).trim(), descripcion: String(p.ubic).trim(), prioridad: p.prioridad || null, valores },
      cotizacion: { numero: String(p.numero).trim(), fecha: p.fechaCot || null },
      ops: ops.map(o => ({ no_op: String(p.numero).trim() + '-' + String(o.sfx).trim(), nombre: String(o.nombre).trim(), nivel: o.nivel === '' || o.nivel == null ? null : Number(o.nivel), acabado: String(o.acabado || '').trim() })),
    };
    const boton = host.querySelector('#cz-crear'), txt = boton.textContent;
    boton.disabled = true;
    // El PDF se arma antes de crear nada: si falla, todavía se puede decidir
    let prod = null;
    if (S.buf) {
      boton.textContent = 'Armando el PDF…';
      try { prod = await hacerPDF(); }
      catch (e) {
        console.warn('cotizacion: pdf', e);
        if (!confirm('No pude armar el PDF de producción (' + ((e && e.message) || e) + '). ¿Crear el proyecto igual, sin el PDF?')) { boton.disabled = false; boton.textContent = txt; return; }
      }
      if (!host) return;
    }
    boton.textContent = 'Creando…';
    let res;
    try {
      const r = await V.sb.rpc('crear_desde_cotizacion', { p: payload });
      if (r.error) throw new Error(r.error.message);
      res = r.data;
    } catch (e) {
      boton.disabled = false; boton.textContent = txt;
      const m = String((e && e.message) || e);
      return err(/crear_desde_cotizacion/.test(m) && /(not find|schema cache|does not exist)/i.test(m)
        ? 'Falta correr 18_cotizaciones.sql en Supabase (el administrador de la base).' : m);
    }
    let aviso = '';
    if (prod) {
      try {
        bajar(prod.bytes, prod.nombre);
        aviso = prod.avisos.length ? ' Se descargó el PDF de producción, pero revísalo: ' + prod.avisos[0] : ' Se descargó el PDF de producción.';
      } catch (e) { aviso = ' No se pudo descargar el PDF de producción.'; }
    }
    const n = (res.ops || []).length;
    cerrar(true);
    V._toast((res.nuevo ? 'Proyecto creado' : 'OPs agregadas') + ' con ' + n + ' OP' + (n === 1 ? '' : 's') + '.' + aviso);
    try { V.cargar(); } catch (e) { /* se actualiza solo */ }
    if (typeof V.abrirFicha === 'function') { try { V.abrirFicha(res.proyecto_id); } catch (e) { /* sin ficha */ } }
  }

  window.WCCotizacion.abrir = abrir;
})();
