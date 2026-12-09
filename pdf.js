/* A One Event & Decoration: programmatic A4 PDFs (jsPDF + jspdf-autotable).
 *
 * Everything is DRAWN with jsPDF commands, never screenshotted from the page, so a PDF can not come out
 * blank because of hidden elements, scroll position, fonts or CSS.
 *
 *   AonePDF.lookbook(data, brand)                          enquiry receipt + service lookbook (website)
 *   AonePDF.quote(doc, lead, settings, payments, brand)    quotation / final invoice (admin)
 *   AonePDF.report(report, brand)                          business report (admin)
 * Each returns Promise<Blob>.
 *
 * Standard PDF fonts have no Rupee sign or Gujarati/Hindi glyphs, so amounts are printed as "Rs." and
 * any non-Latin characters in client-entered text are replaced with "?".
 */
(function () {
  'use strict';
  const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
  const NAVY = [7, 17, 32], NAVY2 = [13, 28, 51], GOLD = [212, 175, 55], GOLDL = [243, 229, 171], GOLDD = [170, 130, 30];
  const IVORY = [250, 248, 242], INK = [7, 17, 32], GREY = [100, 110, 128], LINE = [234, 223, 192], WHITE = [255, 255, 255];
  const PW = 210, PH = 297, MX = 12;

  const SERVICES = [
    ['Wedding Decoration', 'Majestic mandaps, stage backdrops and floral entrances for your big day.'],
    ['Ring Ceremony', 'Elegant engagement setups that frame the moment you say yes.'],
    ['Haldi Decoration', 'Vibrant marigold themes full of colour, joy and tradition.'],
    ['Shreemant Decoration', 'Graceful baby shower decor to bless the new journey ahead.'],
    ['Couple Entry', 'Show-stopping grand entries with lights, fog and floral pathways.'],
    ['Room Decoration', 'Romantic room surprises with petals, candles and balloons.'],
    ['Birthday Decoration', 'Fun, themed birthday setups for kids and adults alike.'],
    ['Opening Decoration', 'Grand inaugurations for shops, offices and new homes.'],
    ['All Event Orders', 'Any celebration, any size. Tell us your idea and we will bring it to life.'],
  ];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /* ---------------- helpers ---------------- */
  const MAP = { '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u2022': '-', '\u20B9': 'Rs.', '\u00A0': ' ' };
  function safe(s, fallback) {
    let out = '';
    for (const ch of String(s == null ? '' : s)) {
      if (MAP[ch] !== undefined) out += MAP[ch];
      else if (ch === '\n') out += '\n';
      else if ((ch >= ' ' && ch <= '~') || (ch >= '\u00A1' && ch <= '\u00FF')) out += ch;
      else if (/\s/.test(ch)) out += ' ';
      else out += '?';
    }
    out = out.replace(/\?{2,}/g, '?').trim();
    return (!out || /^[?\s]+$/.test(out)) && fallback !== undefined ? fallback : out;
  }
  function fmtNum(n) {
    n = Number(n) || 0;
    const neg = n < 0; n = Math.abs(n);
    const parts = (Math.round(n * 100) / 100).toFixed(2).split('.');
    let i = parts[0];
    if (i.length > 3) i = i.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + i.slice(-3);
    return (neg ? '-' : '') + i + (parts[1] === '00' ? '' : '.' + parts[1]);
  }
  const rs = (n) => 'Rs. ' + fmtNum(n);
  function fmtDate(d) {
    if (!d) return '-';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d));
    return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : safe(d, '-');
  }
  function parseDbDate(s) {
    const t = s ? new Date(String(s).replace(' ', 'T') + (String(s).includes('T') ? '' : 'Z')) : new Date();
    return isNaN(t) ? new Date() : t;
  }
  const dateOf = (dt) => `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = src; s.onload = res;
      s.onerror = () => rej(new Error('Could not load the PDF library. Check your internet connection and try again.'));
      document.head.appendChild(s);
    });
  }
  let libsPromise = null;
  function loadLibs() {
    if (!libsPromise) {
      libsPromise = (async () => {
        if (!window.jspdf) await loadScript(CDN + 'jspdf/2.5.1/jspdf.umd.min.js');
        const J = window.jspdf.jsPDF;
        if (!J.API.autoTable) await loadScript(CDN + 'jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
        if (!window.qrcode) { try { await loadScript(CDN + 'qrcode-generator/1.4.4/qrcode.min.js'); } catch (_) { /* QR is optional */ } }
      })().catch((e) => { libsPromise = null; throw e; });
    }
    return libsPromise;
  }

  /* Logo is fetched and converted to a data URL BEFORE any drawing starts. Returns null if offline. */
  const logoCache = {};
  function loadLogoBase64(url) {
    if (logoCache[url] !== undefined) return Promise.resolve(logoCache[url]);
    return fetch(url, { cache: 'force-cache' })
      .then((r) => { if (!r.ok) throw new Error('logo ' + r.status); return r.blob(); })
      .then((blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); }))
      .then((d) => (logoCache[url] = d))
      .catch(() => null);
  }
  async function newDoc() {
    await loadLibs();
    const logo = await loadLogoBase64('assets/logo-pdf.png');
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    doc.setProperties({ title: 'A One Event & Decoration', author: 'A One Event & Decoration' });
    return { doc, logo };
  }

  const fill = (d, c) => d.setFillColor(c[0], c[1], c[2]);
  const stroke = (d, c) => d.setDrawColor(c[0], c[1], c[2]);
  const ink = (d, c) => d.setTextColor(c[0], c[1], c[2]);
  /* Draws text. Letter spacing is applied with setCharSpace and always reset, because passing
   * charSpace as a text() option can leak into later text and change how lines wrap. */
  function text(d, str, x, y, o) {
    const cs = o && o.charSpace ? o.charSpace : 0;
    if (!cs) { d.text(Array.isArray(str) ? str : String(str), x, y, o); return; }
    const s = String(str), w = d.getTextWidth(s) + cs * s.length;
    const align = o.align || 'left';
    const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    d.setCharSpace(cs); d.text(s, x0, y); d.setCharSpace(0);
  }

  /* ---------------- page furniture ---------------- */
  function drawLogo(d, logo, x, y, size) {
    if (logo) {
      try { d.addImage(logo, 'PNG', x, y, size, size); return; } catch (_) { /* fall through to the drawn mark */ }
    }
    stroke(d, GOLD); d.setLineWidth(0.8); d.circle(x + size / 2, y + size / 2, size / 2 - 1, 'S');
    d.setFont('times', 'bold'); d.setFontSize(size * 0.62); ink(d, GOLD);
    text(d, 'A ONE', x + size / 2, y + size / 2 + 2, { align: 'center' });
  }

  function bigHeader(d, logo, brand) {
    fill(d, NAVY); d.rect(0, 0, PW, 42, 'F');
    fill(d, GOLD); d.rect(0, 42, PW, 1.6, 'F');
    drawLogo(d, logo, MX, 5, 32);
    d.setFont('times', 'bold'); d.setFontSize(24); ink(d, GOLDL);
    text(d, 'A ONE', 48, 21, { charSpace: 1.5 });
    d.setFont('times', 'bold'); d.setFontSize(10.5); ink(d, GOLD);
    text(d, 'EVENT & DECORATION', 48, 28.5, { charSpace: 1.2 });
    d.setFont('times', 'italic'); d.setFontSize(9.5); ink(d, [195, 205, 224]);
    text(d, 'Curated to Perfection', 48, 35);
    d.setFont('helvetica', 'normal'); d.setFontSize(8.5); ink(d, [223, 230, 242]);
    const lines = [safe(brand.address)].concat(
      (brand.phones || []).length ? [(brand.phones || []).slice(0, 2).map((p) => safe(p)).join('  |  ')] : [],
      brand.email ? [safe(brand.email)] : [], brand.instagram ? [safe(brand.instagram)] : []);
    lines.filter(Boolean).slice(0, 4).forEach((l, i) => text(d, l, PW - MX, 14 + i * 5.4, { align: 'right' }));
    d.setFont('helvetica', 'bold'); ink(d, GOLDL);
    text(d, 'A One Event & Decoration', PW - MX, 8.5, { align: 'right' });
  }
  function miniHeader(d, logo, label) {
    fill(d, NAVY); d.rect(0, 0, PW, 16, 'F'); fill(d, GOLD); d.rect(0, 16, PW, 1, 'F');
    drawLogo(d, logo, MX, 2, 12);
    d.setFont('times', 'bold'); d.setFontSize(11); ink(d, GOLDL);
    text(d, 'A ONE EVENT & DECORATION', 27, 10, { charSpace: 0.8 });
    d.setFont('helvetica', 'normal'); d.setFontSize(8.5); ink(d, GOLD);
    text(d, safe(label), PW - MX, 10, { align: 'right' });
  }
  function footers(d) {
    const n = d.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      d.setPage(i);
      fill(d, NAVY); d.rect(0, 288, PW, 9, 'F'); fill(d, GOLD); d.rect(0, 288, PW, 0.7, 'F');
      d.setFont('times', 'bold'); d.setFontSize(8); ink(d, GOLDL);
      text(d, 'A ONE EVENT & DECORATION', MX, 293.6, { charSpace: 0.6 });
      d.setFont('times', 'italic'); ink(d, GOLD);
      text(d, 'Curated to Perfection', PW / 2, 293.6, { align: 'center' });
      d.setFont('helvetica', 'normal'); ink(d, GOLDL);
      text(d, `Page ${i} of ${n}`, PW - MX, 293.6, { align: 'right' });
    }
  }
  function badge(d, label, x, y) {
    d.setFont('times', 'bold'); d.setFontSize(13);
    const w = d.getTextWidth(label) + label.length * 1.4 + 12;
    fill(d, NAVY); stroke(d, GOLD); d.setLineWidth(0.5); d.roundedRect(x, y, w, 10, 2, 2, 'FD');
    ink(d, GOLD); text(d, label, x + 6, y + 6.9, { charSpace: 1.4 });
  }
  function infoBox(d, x, y, w, h, title, lines) {
    fill(d, IVORY); d.rect(x, y, w, h, 'F'); fill(d, GOLD); d.rect(x, y, 1.3, h, 'F');
    d.setFont('helvetica', 'bold'); d.setFontSize(7.5); ink(d, GOLDD); text(d, title, x + 5, y + 5.5, { charSpace: 0.9 });
    let yy = y + 11;
    lines.forEach((l, i) => {
      if (l.big) { d.setFont('times', 'bold'); d.setFontSize(13); ink(d, INK); text(d, d.splitTextToSize(l.v, w - 9)[0], x + 5, yy); yy += 6; return; }
      d.setFont('helvetica', 'normal'); d.setFontSize(8.5); ink(d, GREY); text(d, l.k, x + 5, yy);
      d.setFont('helvetica', 'bold'); ink(d, INK);
      const val = d.splitTextToSize(l.v, w - 34);
      text(d, val[0], x + 28, yy); yy += 5;
    });
  }
  function ensure(d, y, need, logo, label) {
    if (y + need <= 280) return y;
    d.addPage(); miniHeader(d, logo, label); return 26;
  }
  function tableHooks(d, logo, label) {
    return { didDrawPage: (data) => { if (data.pageNumber > 1) miniHeader(d, logo, label); } };
  }
  const THEAD = { fillColor: NAVY, textColor: GOLD, fontStyle: 'bold', fontSize: 8, cellPadding: 2.6, lineWidth: 0 };

  /* UPI QR drawn as vector squares (no images, so it can never be blank) */
  function upiUri(S, amount, note) {
    if (!S || !S.upi_id || !(amount > 0)) return null;
    return 'upi://pay?pa=' + S.upi_id + '&pn=' + encodeURIComponent(S.upi_name || 'A One Event') +
      '&am=' + Number(amount).toFixed(2) + '&cu=INR&tn=' + encodeURIComponent(note);
  }
  function drawQr(d, uri, x, y, size) {
    if (!uri || !window.qrcode) return false;
    const qr = window.qrcode(0, 'M'); qr.addData(uri); qr.make();
    const n = qr.getModuleCount(), cell = size / n;
    fill(d, WHITE); stroke(d, GOLD); d.setLineWidth(0.6); d.roundedRect(x - 2.5, y - 2.5, size + 5, size + 5, 1.5, 1.5, 'FD');
    d.setFillColor(0, 0, 0);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d.rect(x + c * cell, y + r * cell, cell + 0.04, cell + 0.04, 'F');
    return true;
  }

  const defaultTerms = (pct) => [
    `${fmtNum(pct)}% advance is required to lock the event date. The balance is payable before setup begins.`,
    'This quotation is valid until the date mentioned. Rates may change after that.',
    'Final design, colours and materials are shared and approved with you before setup.',
    'Venue permission, electricity and generator charges are not included unless mentioned.',
    'Any change of date, venue or design after confirmation may change the final amount.',
  ];

  /* ================= QUOTATION / INVOICE ================= */
  async function quote(q, lead, S, payments, brand) {
    S = S || {}; payments = payments || []; brand = brand || {};
    const { doc: d, logo } = await newDoc();
    const isInv = q.kind === 'INVOICE';
    const items = Array.isArray(q.items) ? q.items : JSON.parse(q.items_json || '[]');
    const paid = isInv && payments.length ? payments.reduce((s, p) => s + Number(p.amount || 0), 0) : Number(q.advance_paid || 0);
    const total = Number(q.total || 0);
    const balance = isInv && payments.length ? Math.max(0, total - paid) : Math.max(0, Number(q.balance || 0));
    const label = (isInv ? 'Invoice ' : 'Quotation ') + safe(q.quote_no);

    bigHeader(d, logo, brand);
    badge(d, isInv ? 'FINAL INVOICE' : 'QUOTATION', MX, 49);
    const created = parseDbDate(q.created_at);
    d.setFont('helvetica', 'bold'); d.setFontSize(9.5); ink(d, INK); text(d, 'No. ' + safe(q.quote_no), PW - MX, 53, { align: 'right' });
    d.setFont('helvetica', 'normal'); d.setFontSize(9); ink(d, GREY);
    text(d, 'Date: ' + dateOf(created) + (!isInv && q.valid_until ? '   |   Valid until: ' + fmtDate(q.valid_until) : ''), PW - MX, 58.5, { align: 'right' });

    const clientName = safe(lead.name, 'Valued Client');
    infoBox(d, MX, 65, 90, 30, 'BILLED TO', [{ big: true, v: clientName }, { k: 'Phone', v: '+91 ' + safe(lead.phone) }, { k: 'Lead ID', v: safe(lead.lead_id) }]);
    infoBox(d, 108, 65, 90, 30, 'EVENT DETAILS', [
      { k: 'Event', v: safe(lead.event_type, '-') }, { k: 'Event date', v: fmtDate(lead.event_date) },
      { k: 'Venue', v: safe(lead.venue, '-') }, { k: 'Package', v: safe(q.package_name, '-') }]);

    /* items table, grouped by category */
    const body = []; let n = 0, lastCat = null;
    items.forEach((it) => {
      const cat = safe(it.category, 'General');
      if (cat !== lastCat) {
        body.push([{ content: cat.toUpperCase(), colSpan: 5, styles: { fillColor: [243, 229, 171], textColor: NAVY, fontStyle: 'bold', fontSize: 7.5, cellPadding: 1.8 } }]);
        lastCat = cat;
      }
      const bg = n % 2 === 0 ? IVORY : WHITE; n++;
      body.push([
        { content: String(n), styles: { halign: 'center', textColor: GOLDD, fontStyle: 'bold', fillColor: bg } },
        { content: safe(it.description, cat), styles: { fillColor: bg } },
        { content: fmtNum(it.qty), styles: { halign: 'center', fillColor: bg } },
        { content: fmtNum(it.rate), styles: { halign: 'right', fillColor: bg } },
        { content: fmtNum(it.qty * it.rate), styles: { halign: 'right', fontStyle: 'bold', fillColor: bg } },
      ]);
    });
    d.autoTable({
      startY: 101, margin: { left: MX, right: MX, top: 22, bottom: 16 }, theme: 'plain', rowPageBreak: 'avoid',
      head: [['#', 'ITEM / SERVICE DESCRIPTION', 'QTY / SIZE', 'RATE (Rs.)', 'AMOUNT (Rs.)']],
      headStyles: THEAD, body,
      styles: { font: 'helvetica', fontSize: 9, textColor: INK, cellPadding: 2.6, lineColor: LINE, lineWidth: { bottom: 0.2 }, overflow: 'linebreak' },
      columnStyles: { 0: { cellWidth: 10 }, 2: { cellWidth: 24 }, 3: { cellWidth: 30 }, 4: { cellWidth: 32 } },
      ...tableHooks(d, logo, label),
    });
    let y = d.lastAutoTable.finalY + 7;

    /* payments received (invoice) */
    if (isInv && payments.length) {
      y = ensure(d, y, 16 + payments.length * 7, logo, label);
      d.setFont('helvetica', 'bold'); d.setFontSize(7.5); ink(d, GOLDD); text(d, 'PAYMENTS RECEIVED', MX, y, { charSpace: 0.9 });
      d.autoTable({
        startY: y + 2, margin: { left: MX, right: MX, top: 22, bottom: 16 }, theme: 'plain', rowPageBreak: 'avoid',
        head: [['DATE', 'DESCRIPTION', 'MODE', 'AMOUNT (Rs.)']], headStyles: { ...THEAD, fillColor: NAVY2 },
        body: payments.map((p, i) => [fmtDate(p.paid_on), safe(p.label, 'Payment') + (p.note ? ' - ' + safe(p.note) : ''), safe(p.mode), { content: fmtNum(p.amount), styles: { halign: 'right', fontStyle: 'bold' } }]
          .map((c) => (typeof c === 'string' ? { content: c, styles: { fillColor: i % 2 ? WHITE : IVORY } } : { ...c, styles: { ...c.styles, fillColor: i % 2 ? WHITE : IVORY } }))),
        styles: { font: 'helvetica', fontSize: 8.5, textColor: INK, cellPadding: 2.2, lineColor: LINE, lineWidth: { bottom: 0.2 } },
        columnStyles: { 0: { cellWidth: 32 }, 2: { cellWidth: 30 }, 3: { cellWidth: 32 } },
        ...tableHooks(d, logo, label),
      });
      y = d.lastAutoTable.finalY + 7;
    }

    /* terms (left) and totals (right) */
    const pct = Number(q.advance_percent != null ? q.advance_percent : S.advance_percent || 50);
    const terms = (S.terms && S.terms.trim() ? S.terms.trim().split(/\r?\n/).map((x) => x.replace(/^\s*\d+[.)]\s*/, '')).filter(Boolean) : defaultTerms(pct)).map((t) => safe(t));
    d.setFont('helvetica', 'normal'); d.setFontSize(7.5);
    const termLines = terms.map((t, i) => d.splitTextToSize(`${i + 1}. ${t}`, 96));
    const noteLines = q.notes ? d.splitTextToSize(safe(q.notes), 96) : [];
    const leftH = 6 + termLines.reduce((s, l) => s + l.length * 3.3 + 0.8, 0) + (noteLines.length ? 7 + noteLines.length * 3.3 : 0);
    const uri = upiUri(S, isInv ? balance : paid, safe(q.quote_no) + (isInv ? ' Balance' : ' Advance'));
    const qrH = uri ? 40 : 28;
    y = ensure(d, y, Math.max(leftH, 40) + qrH, logo, label);

    let ly = y;
    d.setFont('helvetica', 'bold'); d.setFontSize(7.5); ink(d, GOLDD); text(d, 'TERMS & CONDITIONS', MX, ly, { charSpace: 0.9 }); ly += 5;
    d.setFont('helvetica', 'normal'); d.setFontSize(7.5); ink(d, [43, 54, 80]);
    termLines.forEach((ls) => { text(d, ls, MX, ly); ly += ls.length * 3.3 + 0.8; });
    if (noteLines.length) {
      ly += 2; d.setFont('helvetica', 'bold'); d.setFontSize(7.5); ink(d, GOLDD); text(d, 'NOTES', MX, ly, { charSpace: 0.9 }); ly += 4.5;
      d.setFont('helvetica', 'normal'); d.setFontSize(7.5); ink(d, [43, 54, 80]); text(d, noteLines, MX, ly); ly += noteLines.length * 3.3;
    }

    const rx = 112, rw = PW - MX - rx;
    let ry = y;
    const row = (l, v, o) => {
      o = o || {};
      d.setFont('helvetica', o.bold ? 'bold' : 'normal'); d.setFontSize(o.bold ? 10 : 9); ink(d, INK);
      if (o.line) { stroke(d, GOLD); d.setLineWidth(0.5); d.line(rx, ry - 4.2, rx + rw, ry - 4.2); }
      text(d, l, rx, ry); text(d, v, rx + rw, ry, { align: 'right' }); ry += o.bold ? 7 : 6;
    };
    row('Subtotal', rs(q.subtotal));
    if (q.discount > 0) row('Discount', '- ' + rs(q.discount));
    row('Grand Total', rs(total), { bold: true, line: true });
    row(isInv ? 'Advance / Paid' : `Advance Required (${fmtNum(pct)}%)`, rs(paid));
    ry += 0.5;
    fill(d, NAVY); stroke(d, GOLD); d.setLineWidth(0.5); d.roundedRect(rx, ry - 4, rw, 12, 2, 2, 'FD');
    d.setFont('helvetica', 'bold'); d.setFontSize(9); ink(d, GOLDL); text(d, 'BALANCE DUE', rx + 4, ry + 3.4, { charSpace: 0.5 });
    d.setFont('times', 'bold'); d.setFontSize(13); ink(d, GOLD); text(d, rs(balance), rx + rw - 4, ry + 3.9, { align: 'right' });
    ry += 14;

    /* QR + signature */
    y = Math.max(ly, ry) + 5;
    if (uri && drawQr(d, uri, MX + 2.5, y + 2.5, 28)) {
      d.setFont('helvetica', 'bold'); d.setFontSize(9.5); ink(d, INK); text(d, 'Scan to pay ' + (isInv ? 'balance' : 'advance'), MX + 38, y + 7);
      d.setFont('times', 'bold'); d.setFontSize(13); ink(d, GOLDD); text(d, rs(isInv ? balance : paid), MX + 38, y + 14);
      d.setFont('helvetica', 'normal'); d.setFontSize(8.5); ink(d, GREY);
      text(d, 'UPI ID: ' + safe(S.upi_id), MX + 38, y + 20); text(d, 'Works with any UPI app', MX + 38, y + 25);
    } else {
      d.setFont('helvetica', 'normal'); d.setFontSize(8.5); ink(d, GREY);
      text(d, d.splitTextToSize('Thank you for choosing A One Event & Decoration. We look forward to making your celebration unforgettable.', 95), MX, y + 6);
    }
    stroke(d, INK); d.setLineWidth(0.3); d.line(PW - MX - 58, y + 22, PW - MX, y + 22);
    d.setFont('helvetica', 'bold'); d.setFontSize(9); ink(d, INK); text(d, 'Authorized Signatory', PW - MX - 29, y + 27, { align: 'center' });
    d.setFont('helvetica', 'normal'); d.setFontSize(7.5); ink(d, GREY); text(d, 'For A One Event & Decoration', PW - MX - 29, y + 31, { align: 'center' });

    footers(d);
    return d.output('blob');
  }

  /* ================= ENQUIRY RECEIPT + SERVICE LOOKBOOK ================= */
  async function lookbook(data, brand) {
    brand = brand || {};
    const { doc: d, logo } = await newDoc();
    const label = 'Enquiry ' + safe(data.lead_id);
    bigHeader(d, logo, brand);
    badge(d, 'ENQUIRY RECEIPT', MX, 49);
    d.setFont('helvetica', 'normal'); d.setFontSize(9); ink(d, GREY); text(d, 'Date: ' + dateOf(new Date()), PW - MX, 56, { align: 'right' });

    fill(d, NAVY); stroke(d, GOLD); d.setLineWidth(0.6); d.roundedRect(MX, 66, PW - 2 * MX, 24, 3, 3, 'FD');
    d.setFont('helvetica', 'bold'); d.setFontSize(8); ink(d, GOLDL); text(d, 'YOUR REFERENCE NUMBER', PW / 2, 74, { align: 'center', charSpace: 1.2 });
    d.setFont('times', 'bold'); d.setFontSize(25); ink(d, GOLD); text(d, safe(data.lead_id, '-'), PW / 2, 85, { align: 'center', charSpace: 1.5 });

    const rows = [['Client name', safe(data.name, 'Valued Client')], ['Event type', safe(data.event_type, '-')], ['Event date', data.event_date ? fmtDate(data.event_date) : 'To be confirmed'],
      ['Venue / city', safe(data.venue, '-')], ['Guests / budget', safe(data.guests_budget, '-')]];
    if (data.notes) rows.push(['Your notes', safe(data.notes, '-')]);
    d.autoTable({
      startY: 97, margin: { left: MX, right: MX, top: 22, bottom: 16 }, theme: 'plain', rowPageBreak: 'avoid',
      body: rows.map((r, i) => [{ content: r[0].toUpperCase(), styles: { fontStyle: 'bold', fontSize: 7.5, textColor: GOLDD, cellWidth: 40, fillColor: i % 2 ? WHITE : IVORY } },
        { content: r[1], styles: { fontStyle: 'bold', fillColor: i % 2 ? WHITE : IVORY } }]),
      styles: { font: 'helvetica', fontSize: 9.5, textColor: INK, cellPadding: 2.8, lineColor: LINE, lineWidth: { bottom: 0.2 } },
      ...tableHooks(d, logo, label),
    });
    let y = d.lastAutoTable.finalY + 6;

    y = ensure(d, y, 20, logo, label);
    d.setFont('times', 'bold'); d.setFontSize(15); ink(d, INK); text(d, 'Our Signature Services', MX, y, { charSpace: 0.4 });
    fill(d, GOLD); d.rect(MX, y + 2, 28, 0.8, 'F');
    d.autoTable({
      startY: y + 6, margin: { left: MX, right: MX, top: 22, bottom: 16 }, theme: 'plain', rowPageBreak: 'avoid',
      body: SERVICES.map((s, i) => [
        { content: String(i + 1).padStart(2, '0'), styles: { halign: 'center', textColor: GOLDD, fontStyle: 'bold', fontSize: 11, cellWidth: 14, fillColor: i % 2 ? WHITE : IVORY } },
        { content: s[0], styles: { fontStyle: 'bold', cellWidth: 48, fillColor: i % 2 ? WHITE : IVORY } },
        { content: s[1], styles: { textColor: [43, 54, 80], fontSize: 8.5, fillColor: i % 2 ? WHITE : IVORY } }]),
      styles: { font: 'helvetica', fontSize: 9.5, textColor: INK, cellPadding: 2.8, valign: 'middle', lineColor: LINE, lineWidth: { bottom: 0.2 } },
      ...tableHooks(d, logo, label),
    });
    y = d.lastAutoTable.finalY + 8;

    y = ensure(d, y, 62, logo, label);
    d.setFont('times', 'bold'); d.setFontSize(15); ink(d, INK); text(d, 'What happens next', MX, y);
    fill(d, GOLD); d.rect(MX, y + 2, 28, 0.8, 'F');
    d.setFont('helvetica', 'normal'); d.setFontSize(9); ink(d, [43, 54, 80]);
    ['1.  Our team contacts you to understand your theme, venue and guest count.',
      '2.  We share design ideas and a clear quotation.',
      '3.  A small advance confirms your date. We take care of everything else.'].forEach((t, i) => text(d, t, MX, y + 9 + i * 5.6));
    y += 30;
    fill(d, NAVY); stroke(d, GOLD); d.setLineWidth(0.5); d.roundedRect(MX, y, PW - 2 * MX, 38, 3, 3, 'FD');
    d.setFont('helvetica', 'bold'); d.setFontSize(8); ink(d, GOLD); text(d, 'CONTACT US', MX + 6, y + 7, { charSpace: 1 });
    d.setFont('helvetica', 'normal'); d.setFontSize(9); ink(d, [223, 230, 242]);
    const c = [(brand.phones || []).length ? 'Phone / WhatsApp:  ' + brand.phones.map((p) => safe(p)).join('   |   ') : '', brand.email ? 'Email:  ' + safe(brand.email) : '',
      brand.instagram ? 'Instagram:  ' + safe(brand.instagram) : '', brand.address ? 'Address:  ' + safe(brand.address) : ''].filter(Boolean);
    c.forEach((l, i) => text(d, d.splitTextToSize(l, PW - 2 * MX - 12)[0], MX + 6, y + 13 + i * 5.2));
    d.setFont('helvetica', 'italic'); d.setFontSize(8); ink(d, GOLDL);
    text(d, 'Track your booking any time on our website with your Lead ID and phone number.', MX + 6, y + 13 + c.length * 5.2 + 3);

    footers(d);
    return d.output('blob');
  }

  /* ================= BUSINESS REPORT ================= */
  async function report(r, brand) {
    brand = brand || {};
    const { doc: d, logo } = await newDoc();
    const label = 'Business Report';
    const t = r.totals || {};
    bigHeader(d, logo, brand);
    badge(d, 'BUSINESS REPORT', MX, 49);
    d.setFont('helvetica', 'bold'); d.setFontSize(9.5); ink(d, INK); text(d, safe(r.label || 'All time'), PW - MX, 53, { align: 'right' });
    d.setFont('helvetica', 'normal'); d.setFontSize(8.5); ink(d, GREY); text(d, 'Generated ' + dateOf(new Date()), PW - MX, 58.5, { align: 'right' });

    const kp = [['ENQUIRIES', String(t.enquiries || 0)], ['CONFIRMED BOOKINGS', String(t.bookings || 0)], ['TOTAL REVENUE', rs(t.revenue)], ['COLLECTED', rs(t.collected)],
      ['PENDING BALANCE', rs(t.pending)], ['EVENT EXPENSES', rs(t.expenses)], ['NET PROFIT', rs(t.profit)],
      ['PROFIT MARGIN', (t.revenue > 0 ? Math.round((t.profit / t.revenue) * 100) : 0) + '%']];
    const bw = (PW - 2 * MX - 9) / 4;
    kp.forEach((k, i) => {
      const x = MX + (i % 4) * (bw + 3), y = 65 + Math.floor(i / 4) * 21, hot = k[0] === 'NET PROFIT';
      fill(d, hot ? NAVY : IVORY); stroke(d, hot ? GOLD : LINE); d.setLineWidth(hot ? 0.6 : 0.3); d.roundedRect(x, y, bw, 18, 2, 2, 'FD');
      d.setFont('helvetica', 'bold'); d.setFontSize(6.8); ink(d, hot ? GOLDL : GOLDD); text(d, k[0], x + 3.5, y + 6, { charSpace: 0.5 });
      d.setFont('times', 'bold'); d.setFontSize(k[1].length > 13 ? 11 : 13); ink(d, hot ? GOLD : INK); text(d, k[1], x + 3.5, y + 14);
    });

    let y = 111;
    d.setFont('times', 'bold'); d.setFontSize(14); ink(d, INK); text(d, 'Bookings', MX, y);
    fill(d, GOLD); d.rect(MX, y + 2, 20, 0.8, 'F');
    const bk = r.bookings || [];
    const num = (v, o) => ({ content: fmtNum(v), styles: { halign: 'right', ...(o || {}) } });
    d.autoTable({
      startY: y + 5, margin: { left: MX, right: MX, top: 22, bottom: 16 }, theme: 'plain', rowPageBreak: 'avoid',
      head: [['LEAD ID', 'CLIENT', 'EVENT', 'DATE', 'BILLED', 'PAID', 'EXPENSES', 'PROFIT']],
      headStyles: { ...THEAD, fontSize: 7 },
      body: bk.length ? bk.map((b, i) => {
        const bg = i % 2 ? WHITE : IVORY;
        return [safe(b.lead_id), safe(b.name, 'Client'), safe(b.event_type), fmtDate(b.event_date).replace(/ (\d{4})$/, ' $1'),
          num(b.billed), num(b.paid), num(b.expenses), num(b.profit, { fontStyle: 'bold', textColor: b.profit < 0 ? [190, 40, 40] : INK })]
          .map((c) => (typeof c === 'string' ? { content: c, styles: { fillColor: bg } } : { ...c, styles: { ...c.styles, fillColor: bg } }));
      }) : [[{ content: 'No confirmed bookings in this period.', colSpan: 8, styles: { halign: 'center', textColor: GREY, cellPadding: 6 } }]],
      foot: bk.length ? [[{ content: 'TOTAL', colSpan: 4, styles: { halign: 'right' } }, num(t.revenue), num(t.collected), num(t.expenses), num(t.profit)]] : undefined,
      footStyles: { fillColor: NAVY, textColor: GOLD, fontStyle: 'bold', fontSize: 8 },
      styles: { font: 'helvetica', fontSize: 7.8, textColor: INK, cellPadding: 2.2, lineColor: LINE, lineWidth: { bottom: 0.2 } },
      columnStyles: { 0: { cellWidth: 25 }, 3: { cellWidth: 31 } },
      ...tableHooks(d, logo, label),
    });
    y = d.lastAutoTable.finalY + 9;

    const pend = (r.pending_all || []).filter((b) => b.balance > 0);
    y = ensure(d, y, 30, logo, label);
    d.setFont('times', 'bold'); d.setFontSize(14); ink(d, INK); text(d, 'Pending Balances (all events)', MX, y);
    fill(d, GOLD); d.rect(MX, y + 2, 20, 0.8, 'F');
    d.autoTable({
      startY: y + 5, margin: { left: MX, right: MX, top: 22, bottom: 16 }, theme: 'plain', rowPageBreak: 'avoid',
      head: [['CLIENT', 'EVENT', 'DATE', 'BILLED', 'PAID', 'BALANCE DUE']], headStyles: { ...THEAD, fontSize: 7 },
      body: pend.length ? pend.map((b, i) => {
        const bg = i % 2 ? WHITE : IVORY;
        return [safe(b.name, 'Client') + '  (' + safe(b.lead_id) + ')', safe(b.event_type), fmtDate(b.event_date), num(b.billed), num(b.paid), num(b.balance, { fontStyle: 'bold', textColor: [150, 60, 20] })]
          .map((c) => (typeof c === 'string' ? { content: c, styles: { fillColor: bg } } : { ...c, styles: { ...c.styles, fillColor: bg } }));
      }) : [[{ content: 'No pending balances. Everything is settled.', colSpan: 6, styles: { halign: 'center', textColor: GREY, cellPadding: 6 } }]],
      foot: pend.length ? [[{ content: 'TOTAL PENDING', colSpan: 5, styles: { halign: 'right' } }, num(pend.reduce((s, b) => s + b.balance, 0))]] : undefined,
      footStyles: { fillColor: NAVY, textColor: GOLD, fontStyle: 'bold', fontSize: 8 },
      styles: { font: 'helvetica', fontSize: 7.8, textColor: INK, cellPadding: 2.2, lineColor: LINE, lineWidth: { bottom: 0.2 } },
      ...tableHooks(d, logo, label),
    });
    d.setFont('helvetica', 'italic'); d.setFontSize(7.5); ink(d, GREY);
    const ny = Math.min(d.lastAutoTable.finalY + 6, 282);
    text(d, 'Revenue = latest invoice (or quotation) of each confirmed / completed booking. Profit = revenue minus recorded event expenses.', MX, ny);

    footers(d);
    return d.output('blob');
  }

  window.AonePDF = { lookbook, quote, report, loadLibs, loadLogoBase64, safe, fmtNum, upiUri, defaultTerms };
})();
