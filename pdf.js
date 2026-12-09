/* A One luxury A4 quotation / invoice builder (runs fully in the browser).
 * AonePDF.buildPages(doc, lead, settings, cfg) -> array of page HTML strings (794x1123 px each)
 * AonePDF.toBlob(doc, lead, settings, cfg)     -> Promise<Blob> (multi-page A4 PDF)
 */
(function () {
  'use strict';
  const NAVY = '#071120', NAVY2 = '#0D1C33', GOLD = '#D4AF37', GOLDL = '#F3E5AB', GOLDD = '#AA821E', IVORY = '#FAF8F2';
  const GRAD = 'linear-gradient(135deg,#F3E5AB 0%,#D4AF37 50%,#AA821E 100%)';
  const PW = 794, PH = 1123;
  const FONT = "'Plus Jakarta Sans','Noto Sans Gujarati','Noto Sans Devanagari',Arial,sans-serif";
  const SERIF = "'Playfair Display','Noto Serif Gujarati','Noto Serif Devanagari',Georgia,serif";
  const DISPLAY = "'Cinzel','Noto Serif Gujarati','Noto Serif Devanagari',serif";

  const DEFAULT_TERMS = [
    '50% advance is required to lock the event date. The balance is payable before setup begins.',
    'This quotation is valid until the date mentioned above. Rates may change after that.',
    'Final design, colours and materials are shared and approved with you before setup.',
    'Venue permission, electricity and generator charges are not included unless mentioned.',
    'Any change of date, venue or design after confirmation may change the final amount.',
  ];

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => '\u20B9' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const fmtDate = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '-';
  const qty = (n) => (Number.isInteger(+n) ? String(+n) : String(+(+n).toFixed(2)));

  function upiUri(S, amount, note) {
    if (!S || !S.upi_id || !(amount > 0)) return null;
    return 'upi://pay?pa=' + S.upi_id + '&pn=' + encodeURIComponent(S.upi_name || 'A One Event') +
      '&am=' + Number(amount).toFixed(2) + '&cu=INR&tn=' + encodeURIComponent(note);
  }
  function qrDataUrl(text) {
    if (!window.qrcode) return null;
    const qr = window.qrcode(0, 'M');
    qr.addData(text); qr.make();
    return qr.createDataURL(6, 0);
  }

  /* ---------- page pieces ---------- */
  function footer(n, total) {
    return `<div style="position:absolute;left:0;right:0;bottom:0;height:40px;background:${NAVY};border-top:2px solid ${GOLD};display:flex;align-items:center;justify-content:space-between;padding:0 40px;color:${GOLDL};font:500 10px ${FONT};letter-spacing:.6px">
      <span style="font-family:${DISPLAY};letter-spacing:2px">A ONE EVENT &amp; DECORATION</span><span>Curated to Perfection</span><span>Page ${n} of ${total}</span></div>`;
  }

  function bigHeader(cfg, logo) {
    const phones = (cfg.PHONES || []).slice(0, 2).map(esc).join(' &nbsp;|&nbsp; ');
    return `<div style="background:${NAVY};height:150px;padding:0 40px;display:flex;align-items:center;justify-content:space-between">
      <div style="display:flex;align-items:center;gap:20px">
        <img src="${logo}" style="width:112px;height:112px;border-radius:50%;border:2px solid ${GOLD};display:block">
        <div><div style="font:700 25px ${DISPLAY};color:${GOLDL};letter-spacing:3px;line-height:1.15">A ONE</div>
          <div style="font:600 12px ${DISPLAY};color:${GOLD};letter-spacing:3px;margin-top:2px">EVENT &amp; DECORATION</div>
          <div style="font:italic 500 12px ${SERIF};color:#c3cde0;margin-top:6px">Curated to Perfection</div></div></div>
      <div style="text-align:right;color:#dfe6f2;font:400 11px/1.75 ${FONT}">
        <div style="color:${GOLDL};font-weight:600">A One Event &amp; Decoration</div>
        <div>${esc(cfg.ADDRESS || 'Ghanchi Dhal, Dholka - 382225')}</div>
        <div>${phones}</div><div>${esc(cfg.EMAIL || '')}</div></div></div>
      <div style="height:5px;background:${GRAD}"></div>`;
  }

  function miniHeader(doc, logo) {
    return `<div style="background:${NAVY};height:64px;padding:0 40px;display:flex;align-items:center;justify-content:space-between">
      <div style="display:flex;align-items:center;gap:12px"><img src="${logo}" style="width:44px;height:44px;border-radius:50%;border:1.5px solid ${GOLD}">
        <span style="font:700 14px ${DISPLAY};color:${GOLDL};letter-spacing:2px">A ONE EVENT &amp; DECORATION</span></div>
      <span style="font:500 11px ${FONT};color:${GOLD}">${esc(doc.quote_no)}</span></div><div style="height:4px;background:${GRAD}"></div>`;
  }

  function titleStrip(doc, isInv) {
    const created = doc.created_at ? new Date(String(doc.created_at).replace(' ', 'T') + 'Z') : new Date();
    const date = created.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    return `<div style="margin:22px 40px 0;display:flex;align-items:center;justify-content:space-between">
      <div style="background:${NAVY};color:${GOLD};font:700 15px ${DISPLAY};letter-spacing:3px;padding:10px 24px;border-radius:6px;border:1.5px solid ${GOLD}">${isInv ? 'FINAL INVOICE' : 'QUOTATION'}</div>
      <div style="text-align:right;font:500 11.5px/1.6 ${FONT};color:${NAVY}">
        <div><span style="color:${GOLDD};font-weight:700">No.</span> <b>${esc(doc.quote_no)}</b></div>
        <div><span style="color:${GOLDD};font-weight:700">Date</span> ${esc(date)}</div></div></div>`;
  }

  function metaGrid(doc, lead) {
    const box = (title, lines) => `<div style="flex:1;background:${IVORY};border-left:4px solid ${GOLD};padding:12px 16px;border-radius:0 6px 6px 0">
      <div style="font:700 9.5px ${FONT};letter-spacing:2px;color:${GOLDD};margin-bottom:5px">${title}</div>${lines}</div>`;
    const ln = (l, v) => v ? `<div style="font:400 11.5px/1.7 ${FONT};color:${NAVY}"><span style="color:#6b7488">${l}</span> <b>${esc(v)}</b></div>` : '';
    return `<div style="margin:16px 40px 0;display:flex;gap:16px">
      ${box('BILLED TO', `<div style="font:700 17px ${SERIF};color:${NAVY};margin-bottom:2px">${esc(lead.name)}</div>` + ln('Phone', '+91 ' + lead.phone) + ln('Lead ID', lead.lead_id))}
      ${box('EVENT DETAILS', ln('Event', lead.event_type) + ln('Event date', fmtDate(lead.event_date)) + ln('Venue', lead.venue) + ln('Package', doc.package_name))}
    </div>`;
  }

  function tableHead() {
    const th = (t, w, al) => `<th style="padding:9px 10px;text-align:${al};width:${w};font:700 10px ${FONT};letter-spacing:1px;color:${GOLDL}">${t}</th>`;
    return `<thead><tr style="background:${NAVY}">${th('#', '34px', 'center')}${th('DECORATION ITEM / SERVICE DESCRIPTION', 'auto', 'left')}${th('QTY / SIZE', '72px', 'center')}${th('RATE (\u20B9)', '96px', 'right')}${th('AMOUNT (\u20B9)', '110px', 'right')}</tr></thead>`;
  }

  function rowHtml(it, i) {
    const bg = i % 2 === 0 ? IVORY : '#ffffff';
    const num = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    return `<tr style="background:${bg}">
      <td style="padding:9px 10px;text-align:center;color:${GOLDD};font:700 11px ${FONT};border-bottom:1px solid #eadfc0;vertical-align:top">${i + 1}</td>
      <td style="padding:9px 10px;border-bottom:1px solid #eadfc0;color:${NAVY};font:500 11.5px/1.45 ${FONT};vertical-align:top">${esc(it.description || it.category)}
        <div style="font:600 8.5px ${FONT};letter-spacing:1.2px;color:${GOLDD};margin-top:2px;text-transform:uppercase">${esc(it.category)}</div></td>
      <td style="padding:9px 10px;text-align:center;border-bottom:1px solid #eadfc0;color:${NAVY};font:500 11.5px ${FONT};vertical-align:top">${qty(it.qty)}</td>
      <td style="padding:9px 10px;text-align:right;border-bottom:1px solid #eadfc0;color:${NAVY};font:500 11.5px ${FONT};vertical-align:top">${num(it.rate)}</td>
      <td style="padding:9px 10px;text-align:right;border-bottom:1px solid #eadfc0;color:${NAVY};font:700 11.5px ${FONT};vertical-align:top">${num(it.qty * it.rate)}</td></tr>`;
  }
  const rowHeight = (it) => 22 + 16 * Math.max(1, Math.ceil(String(it.description || it.category).length / 52)) + 12;

  function summaryAndFooterBlock(doc, lead, S, cfg, isInv) {
    const amount = isInv ? doc.balance : doc.advance_paid;
    const uri = upiUri(S, amount, doc.quote_no + (isInv ? ' Balance' : ' Advance'));
    const qr = uri ? qrDataUrl(uri) : null;
    const terms = (S && S.terms && S.terms.trim() ? S.terms.trim().split(/\r?\n/).map((x) => x.replace(/^\s*\d+[.)]\s*/, '')).filter(Boolean) : DEFAULT_TERMS);
    const sRow = (l, v, strong) => `<tr><td style="padding:6px 0;font:${strong ? 700 : 500} 12px ${FONT};color:${NAVY};${strong ? `border-top:2px solid ${GOLD};padding-top:9px;` : ''}">${l}</td>
      <td style="padding:6px 0;text-align:right;font:${strong ? 700 : 600} ${strong ? 14 : 12}px ${FONT};color:${NAVY};${strong ? `border-top:2px solid ${GOLD};padding-top:9px;` : ''}">${v}</td></tr>`;
    const advLabel = isInv ? 'Advance Paid (\u20B9)' : `Advance Required (${qty(doc.advance_percent)}%)`;
    return `<div style="margin:16px 40px 0;display:flex;gap:26px;align-items:flex-start">
        <div style="flex:1">
          <div style="font:700 10px ${FONT};letter-spacing:2px;color:${GOLDD};margin-bottom:6px">TERMS &amp; CONDITIONS</div>
          <ol style="margin:0;padding-left:16px;font:400 10.5px/1.6 ${FONT};color:#2b3650">${terms.map((t) => `<li style="margin-bottom:3px">${esc(t)}</li>`).join('')}</ol>
          ${doc.notes ? `<div style="font:700 10px ${FONT};letter-spacing:2px;color:${GOLDD};margin:10px 0 4px">NOTES</div><div style="font:400 10.5px/1.6 ${FONT};color:#2b3650;white-space:pre-wrap">${esc(doc.notes)}</div>` : ''}
          ${!isInv && doc.valid_until ? `<div style="margin-top:8px;font:600 10.5px ${FONT};color:${NAVY}">Valid until ${esc(fmtDate(doc.valid_until))}</div>` : ''}
        </div>
        <div style="width:290px;flex:none">
          <table style="width:100%;border-collapse:collapse">
            ${sRow('Subtotal', inr(doc.subtotal))}
            ${doc.discount > 0 ? sRow('Discount', '- ' + inr(doc.discount)) : ''}
            ${sRow('Grand Total', inr(doc.total), true)}
            ${sRow(advLabel, inr(doc.advance_paid))}
          </table>
          <div style="margin-top:8px;background:${NAVY};border:1.5px solid ${GOLD};border-radius:8px;padding:11px 14px;display:flex;justify-content:space-between;align-items:center">
            <span style="font:700 12px ${FONT};color:${GOLDL};letter-spacing:.5px">BALANCE DUE (\u20B9)</span>
            <span style="font:700 19px ${SERIF};color:${GOLD}">${Number(doc.balance || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span></div>
        </div></div>
      <div style="margin:18px 40px 0;display:flex;gap:26px;align-items:flex-end;justify-content:space-between">
        <div style="display:flex;gap:14px;align-items:center;min-height:120px">
          ${qr ? `<div style="padding:7px;border:2px solid ${GOLD};border-radius:10px;background:#fff"><img src="${qr}" style="width:100px;height:100px;display:block"></div>
            <div style="font:400 10.5px/1.6 ${FONT};color:${NAVY}"><b style="font-size:11.5px">Scan to pay ${isInv ? 'balance' : 'advance'}</b><br><span style="font:700 15px ${SERIF};color:${GOLDD}">${inr(amount)}</span><br>UPI: <b>${esc(S.upi_id)}</b><br><span style="color:#6b7488">Any UPI app</span></div>`
            : `<div style="font:400 10.5px/1.6 ${FONT};color:#6b7488;max-width:260px">Thank you for choosing A One Event &amp; Decoration. We look forward to making your celebration unforgettable.</div>`}
        </div>
        <div style="text-align:center;width:210px;flex:none">
          <div style="height:46px"></div><div style="border-top:1.5px solid ${NAVY};padding-top:5px;font:700 11px ${FONT};color:${NAVY}">Authorized Signatory</div>
          <div style="font:400 10px ${FONT};color:#6b7488">For A One Event &amp; Decoration</div></div></div>`;
  }

  /* ---------- pagination ---------- */
  function buildPages(doc, lead, S, cfg) {
    cfg = cfg || {}; S = S || {};
    const isInv = doc.kind === 'INVOICE';
    const logo = cfg.LOGO || 'assets/logo-pdf.png';
    const items = Array.isArray(doc.items) ? doc.items : JSON.parse(doc.items_json || '[]');
    const FIRST = PH - 150 - 5 - 22 - 44 - 16 - 96 - 16 - 34 - 56;   // rows area on page 1
    const NEXT = PH - 64 - 4 - 22 - 34 - 56;                        // rows area on later pages
    const FINAL = 430;                                              // summary + terms + QR + signature
    const chunks = [[]]; let used = 0, cap = FIRST;
    items.forEach((it) => {
      const h = rowHeight(it);
      if (used + h > cap) { chunks.push([]); used = 0; cap = NEXT; }
      chunks[chunks.length - 1].push(it); used += h;
    });
    let finalFits = (cap - used) >= FINAL;
    const total = chunks.length + (finalFits ? 0 : 1);
    let n = 0, idx = 0;
    const wrap = (inner, num) => `<div class="aone-page" style="position:relative;width:${PW}px;height:${PH}px;overflow:hidden;background:#fff;color:${NAVY};font-family:${FONT}">${inner}${footer(num, total)}</div>`;
    const pages = [];
    chunks.forEach((rows, ci) => {
      n++;
      const head = ci === 0 ? bigHeader(cfg, logo) + titleStrip(doc, isInv) + metaGrid(doc, lead) : miniHeader(doc, logo);
      const body = rows.length ? `<div style="margin:${ci === 0 ? 16 : 22}px 40px 0"><table style="width:100%;border-collapse:collapse">${tableHead()}<tbody>${rows.map((it) => rowHtml(it, idx++)).join('')}</tbody></table></div>` : '';
      const isLast = ci === chunks.length - 1;
      pages.push(wrap(head + body + (isLast && finalFits ? summaryAndFooterBlock(doc, lead, S, cfg, isInv) : ''), n));
    });
    if (!finalFits) { n++; pages.push(wrap(miniHeader(doc, logo) + `<div style="height:8px"></div>` + summaryAndFooterBlock(doc, lead, S, cfg, isInv), n)); }
    return pages;
  }

  /* ---------- rendering ---------- */
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = src; s.onload = res;
      s.onerror = () => rej(new Error('Could not load PDF library. Check your internet connection.')); document.head.appendChild(s);
    });
  }
  async function ensureLibs() {
    const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
    if (!window.qrcode) await loadScript(CDN + 'qrcode-generator/1.4.4/qrcode.min.js').catch(() => {});   // QR is optional
    if (!window.html2canvas) await loadScript(CDN + 'html2canvas/1.4.1/html2canvas.min.js');
    if (!window.jspdf) await loadScript(CDN + 'jspdf/2.5.1/jspdf.umd.min.js');
  }

  async function toBlob(doc, lead, S, cfg) {
    await ensureLibs();
    const pages = buildPages(doc, lead, S, cfg);
    const root = document.createElement('div');
    root.style.cssText = `position:fixed;left:-10000px;top:0;width:${PW}px;`;
    root.innerHTML = pages.join('');
    document.body.appendChild(root);
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await Promise.all([...root.querySelectorAll('img')].map((im) => im.complete ? 1 : new Promise((r) => { im.onload = im.onerror = r; })));
      const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
      const els = [...root.querySelectorAll('.aone-page')];
      for (let i = 0; i < els.length; i++) {
        const canvas = await window.html2canvas(els[i], { scale: 2, useCORS: true, backgroundColor: '#ffffff', width: PW, height: PH, windowWidth: PW });
        if (i) pdf.addPage('a4', 'portrait');
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, 297);
      }
      return pdf.output('blob');
    } finally { root.remove(); }
  }

  window.AonePDF = { buildPages, toBlob, upiUri, DEFAULT_TERMS };
})();
