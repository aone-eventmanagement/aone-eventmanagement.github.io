/* A One Admin Dashboard: CRM, quotes/invoices (PDF), calendar, checklists */
(() => {
'use strict';
const CFG = window.AONE || {};
const API = (CFG.API_BASE || '').replace(/\/$/, '');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => '\u20B9' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const STATUSES = ['NEW', 'CONTACTED', 'QUOTED', 'CONFIRMED', 'COMPLETED', 'LOST'];
const CK_CATS = ['Flowers & Garlands', 'Structure & Fabric', 'Lighting & SFX', 'Crew & Transport'];

let token = sessionStorage.getItem('aone-token') || '';
const S = {
  leads: [], packages: [], filter: 'ALL', q: '', tab: 'leads',
  qb: { items: [], advManual: false, leadId: '' },
  cal: { y: new Date().getFullYear(), m: new Date().getMonth(), bookings: [], sel: null },
};

/* ---------------- utilities ---------------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

async function api(path, method = 'GET', body) {
  if (!API || API.includes('YOUR-SUBDOMAIN')) throw new Error('Set API_BASE in config.js first');
  const r = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/admin/login') { logout(); throw new Error('Session expired. Please log in again.'); }
  if (!r.ok) throw Object.assign(new Error(data.error || 'Error ' + r.status), { status: r.status, data });
  return data;
}

const waPhone = (p) => '91' + String(p || '').replace(/\D/g, '').slice(-10);
const waUrl = (phone, text) => `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(text)}`;
const openUrl = (u) => { const w = window.open(u, '_blank'); if (w) w.opener = null; else location.href = u; };
const fmtDate = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Date not set';
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const todayStr = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const leadById = (id) => S.leads.find((l) => l.lead_id === id);

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------------- auth ---------------- */
function showApp(on) { $('#login').hidden = on; $('#app').hidden = !on; }
function logout() { token = ''; sessionStorage.removeItem('aone-token'); showApp(false); }

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#loginBtn'); const err = $('#loginErr');
  err.textContent = ''; btn.disabled = true;
  try {
    const r = await api('/api/admin/login', 'POST', { pin: $('#pin').value });
    token = r.token; sessionStorage.setItem('aone-token', token);
    $('#pin').value = ''; showApp(true); await boot();
  } catch (ex) { err.textContent = ex.message; }
  finally { btn.disabled = false; }
});
$('#logoutBtn').addEventListener('click', logout);
$('#refreshBtn').addEventListener('click', () => boot().then(() => toast('Refreshed')).catch((e) => toast(e.message)));

/* ---------------- tabs ---------------- */
function setTab(name) {
  S.tab = name;
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === name));
  ['leads', 'quote', 'cal', 'check'].forEach((t) => { $('#tab-' + t).hidden = t !== name; });
  if (name === 'quote') renderQuoteTab();
  if (name === 'cal') loadCalendar();
  if (name === 'check') loadChecklistList();
  window.scrollTo(0, 0);
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

async function boot() {
  const [l, p] = await Promise.all([api('/api/leads'), api('/api/packages')]);
  S.leads = l.leads; S.packages = p.packages;
  renderLeads();
  if (S.tab !== 'leads') setTab(S.tab);
}

/* ================= LEADS / CRM ================= */
function followUpText(l) {
  const ev = l.event_type, when = l.event_date ? fmtDate(l.event_date) : 'your event date';
  const sign = '\n\nTeam A One Event & Decoration\nCurated to Perfection';
  const hi = `Namaste ${l.name} ji,`;
  switch (l.status) {
    case 'NEW': return `${hi}\nThank you for enquiring about ${ev} with A One Event & Decoration (Ref: ${l.lead_id}).\nWe would love to plan ${when} with you. Could we know your venue, guest count and preferred theme or colours?${sign}`;
    case 'CONTACTED': return `${hi}\nFollowing up on your ${ev} enquiry (Ref: ${l.lead_id}) for ${when}. Shall we share design ideas and a quotation? Please tell us a convenient time to talk.${sign}`;
    case 'QUOTED': return `${hi}\nHope you liked the quotation for your ${ev} (Ref: ${l.lead_id}) on ${when}. We are holding the date for you. A small advance confirms your booking. Happy to answer any questions or adjust the package.${sign}`;
    case 'CONFIRMED': return `${hi}\nYour ${ev} booking is CONFIRMED for ${when} (Ref: ${l.lead_id}). Our team will contact you a few days before for final venue and timing details. Thank you for choosing us!${sign}`;
    case 'COMPLETED': return `${hi}\nThank you for letting us decorate your ${ev} (Ref: ${l.lead_id}). It was a pleasure. We would love to hear your feedback.${sign}`;
    default: return `${hi}\nThank you for your interest in A One Event & Decoration (Ref: ${l.lead_id}). Whenever you plan an event, we are happy to help.${sign}`;
  }
}

function renderLeads() {
  const counts = { ALL: S.leads.length };
  STATUSES.forEach((s) => { counts[s] = S.leads.filter((l) => l.status === s).length; });
  $('#chips').innerHTML = ['ALL', ...STATUSES].map((s) =>
    `<button class="chip" data-f="${s}" aria-pressed="${S.filter === s}">${s === 'ALL' ? 'All' : s[0] + s.slice(1).toLowerCase()}<i>${counts[s]}</i></button>`).join('');
  const q = S.q.toLowerCase();
  const list = S.leads.filter((l) => (S.filter === 'ALL' || l.status === S.filter) &&
    (!q || [l.name, l.phone, l.lead_id].some((x) => String(x).toLowerCase().includes(q))));
  $('#leadList').innerHTML = list.length ? list.map(leadCard).join('') : '<p class="muted" style="text-align:center;padding:30px">No leads here yet.</p>';
}

function leadCard(l) {
  const opts = STATUSES.map((s) => `<option ${s === l.status ? 'selected' : ''}>${s}</option>`).join('');
  return `<article class="card lead" data-id="${esc(l.lead_id)}">
    <div class="row"><h3>${esc(l.name)}</h3><span class="spacer"></span><span class="badge s-${esc(l.status)}">${esc(l.status)}</span></div>
    <div class="muted">${esc(l.lead_id)} &middot; ${esc(new Date(l.created_at.replace(' ', 'T') + 'Z').toLocaleDateString('en-IN'))}</div>
    <div class="meta">
      <span>Event: <b>${esc(l.event_type)}</b></span><span>Date: <b>${esc(fmtDate(l.event_date))}</b></span>
      <span>Phone: <b>${esc(l.phone)}</b></span><span>Venue: <b>${esc(l.venue || '-')}</b></span>
      <span style="grid-column:1/-1">Guests / Budget: <b>${esc(l.guests_budget || '-')}</b></span>
      ${l.notes ? `<span style="grid-column:1/-1">Notes: <b>${esc(l.notes)}</b></span>` : ''}
      ${l.admin_notes ? `<span style="grid-column:1/-1">Internal: <b>${esc(l.admin_notes)}</b></span>` : ''}
    </div>
    <div class="acts">
      <select data-act="status" aria-label="Change status">${opts}</select>
      <button class="btn sm wa" data-act="wa">WhatsApp follow-up</button>
      <a class="btn sm line" href="tel:+${waPhone(l.phone)}">Call</a>
      ${l.event_date ? `<button class="btn sm line" data-act="gcal">+ Google Calendar</button><button class="btn sm line" data-act="ics">.ics</button>` : ''}
      <button class="btn sm" data-act="quote">Quote / Invoice</button>
      ${l.status === 'COMPLETED' ? `<button class="btn sm gold" data-act="review">${l.review_sent ? 'Resend ' : ''}Balance &amp; Review</button>` : ''}
      <button class="btn sm line" data-act="edit">Edit</button>
    </div></article>`;
}

$('#search').addEventListener('input', (e) => { S.q = e.target.value.trim(); renderLeads(); });
$('#chips').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { S.filter = b.dataset.f; renderLeads(); } });

async function changeStatus(leadId, status, force) {
  try {
    const r = await api('/api/leads/' + encodeURIComponent(leadId), 'PATCH', { status, force: !!force });
    Object.assign(leadById(leadId), r.lead);
    toast(`${leadId} is now ${status}` + (r.checklist_created ? ' (checklist created)' : ''));
  } catch (e) {
    if (e.status === 409) {
      const names = (e.data.conflicts || []).map((c) => c.name || c.title).join(', ');
      if (confirm(`Double-booking warning!\nThis date is already taken by: ${names}.\n\nConfirm anyway?`)) return changeStatus(leadId, status, true);
    } else toast(e.message);
  }
  renderLeads();
}

function gcalUrl(l) {
  const d = l.event_date.replace(/-/g, ''), end = addDays(l.event_date, 1).replace(/-/g, '');
  const details = `Lead ${l.lead_id}\nClient: ${l.name} (${l.phone})\nGuests / Budget: ${l.guests_budget || '-'}\nStatus: ${l.status}`;
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
    `&text=${encodeURIComponent(`${l.event_type} - ${l.name}`)}&dates=${d}/${end}` +
    `&details=${encodeURIComponent(details)}&location=${encodeURIComponent(l.venue || '')}`;
}
function icsFor(l) {
  const e = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//A One Event & Decoration//Admin//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${l.lead_id}@aone-eventmanagement.github.io`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${l.event_date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(l.event_date, 1).replace(/-/g, '')}`,
    `SUMMARY:${e(`${l.event_type} - ${l.name}`)}`, `LOCATION:${e(l.venue)}`,
    `DESCRIPTION:${e(`Lead ${l.lead_id}\nClient: ${l.name} (${l.phone})\nStatus: ${l.status}`)}`,
    'BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', 'DESCRIPTION:Event prep starts (T-3 days)', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

async function balanceReviewMessage(l) {
  const { quotes } = await api('/api/quotes?lead_id=' + encodeURIComponent(l.lead_id));
  const q = quotes.find((x) => x.kind === 'INVOICE') || quotes[0];
  const bal = q ? q.balance : 0;
  const lines = [`Dear ${l.name} ji,`, `Thank you for choosing A One Event & Decoration for your ${l.event_type}. It was a joy to be part of your celebration!`, ''];
  if (bal > 0) lines.push(`Kindly note the pending balance for ${q.quote_no}: ${inr(bal)}. You can pay by UPI / cash and share the confirmation here.`, '');
  lines.push('We would be grateful for your feedback:');
  lines.push(`Google Review: ${CFG.GOOGLE_REVIEW_URL || ''}`);
  lines.push(`Please also tag us on Instagram ${CFG.INSTAGRAM || '@aone.event_management'} when you post your photos.`, '', 'Team A One Event & Decoration');
  return lines.join('\n');
}

$('#leadList').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]'); if (!btn || btn.tagName === 'SELECT') return;
  const l = leadById(btn.closest('.lead').dataset.id); if (!l) return;
  const act = btn.dataset.act;
  if (act === 'wa') openUrl(waUrl(l.phone, followUpText(l)));
  else if (act === 'gcal') openUrl(gcalUrl(l));
  else if (act === 'ics') download(new Blob([icsFor(l)], { type: 'text/calendar' }), l.lead_id + '.ics');
  else if (act === 'quote') { if (S.qb.leadId !== l.lead_id) S.qb.items = []; S.qb.leadId = l.lead_id; setTab('quote'); }
  else if (act === 'edit') openEdit(l);
  else if (act === 'review') {
    btn.disabled = true;
    try {
      const msg = await balanceReviewMessage(l);
      openUrl(waUrl(l.phone, msg));
      const r = await api('/api/leads/' + encodeURIComponent(l.lead_id), 'PATCH', { review_sent: true });
      Object.assign(l, r.lead); renderLeads();
    } catch (ex) { toast(ex.message); btn.disabled = false; }
  }
});
$('#leadList').addEventListener('change', (e) => {
  if (e.target.dataset.act === 'status') changeStatus(e.target.closest('.lead').dataset.id, e.target.value);
});

/* ---- edit dialog ---- */
let editing = null;
function openEdit(l) {
  editing = l;
  $('#editId').textContent = l.lead_id; $('#eName').value = l.name; $('#ePhone').value = l.phone;
  $('#eDate').value = l.event_date || ''; $('#eVenue').value = l.venue || ''; $('#eNotes').value = l.admin_notes || '';
  $('#eSlot').value = 'Full Day';
  $('#editDlg').showModal();
}
$('#eCancel').addEventListener('click', () => $('#editDlg').close());
$('#editForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { name: $('#eName').value, phone: $('#ePhone').value, event_date: $('#eDate').value || null, venue: $('#eVenue').value, admin_notes: $('#eNotes').value };
  if ($('#eDate').value) body.slot = $('#eSlot').value;
  try {
    const r = await api('/api/leads/' + encodeURIComponent(editing.lead_id), 'PATCH', body);
    Object.assign(editing, r.lead); $('#editDlg').close(); renderLeads(); toast('Saved');
  } catch (ex) {
    if (ex.status === 409 && confirm('That date/slot is already confirmed for another event. Save anyway?')) {
      try { const r = await api('/api/leads/' + encodeURIComponent(editing.lead_id), 'PATCH', { ...body, force: true }); Object.assign(editing, r.lead); $('#editDlg').close(); renderLeads(); } catch (e2) { toast(e2.message); }
    } else toast(ex.message);
  }
});
$('#eDelete').addEventListener('click', async () => {
  if (!confirm(`Delete ${editing.lead_id} and all its quotes and checklist? This cannot be undone.`)) return;
  try { await api('/api/leads/' + encodeURIComponent(editing.lead_id), 'DELETE'); S.leads = S.leads.filter((x) => x !== editing); $('#editDlg').close(); renderLeads(); toast('Deleted'); }
  catch (ex) { toast(ex.message); }
});

/* ================= QUOTE / INVOICE BUILDER ================= */
function renderQuoteTab() {
  const eligible = S.leads.filter((l) => l.status !== 'LOST');
  $('#qLead').innerHTML = '<option value="">Select a lead...</option>' + eligible.map((l) =>
    `<option value="${esc(l.lead_id)}" ${l.lead_id === S.qb.leadId ? 'selected' : ''}>${esc(l.lead_id)} - ${esc(l.name)} (${esc(l.event_type)})</option>`).join('');
  $('#qPackage').innerHTML = '<option value="">Custom (blank)</option>' + S.packages.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  if (!$('#qValid').value) $('#qValid').value = addDays(todayStr(), 15);
  if (S.qb.leadId && !S.qb.items.length) autoPackage();
  renderItems(); calc(); loadHistory();
}
function autoPackage() {
  const l = leadById(S.qb.leadId); if (!l) return;
  const p = S.packages.find((x) => x.event_type === l.event_type);
  if (p) { $('#qPackage').value = p.id; S.qb.items = JSON.parse(JSON.stringify(p.items)); }
}
$('#qLead').addEventListener('change', (e) => { S.qb.leadId = e.target.value; S.qb.items = []; autoPackage(); renderItems(); calc(); loadHistory(); });
$('#qPackage').addEventListener('change', (e) => {
  const p = S.packages.find((x) => String(x.id) === e.target.value);
  S.qb.items = p ? JSON.parse(JSON.stringify(p.items)) : [];
  renderItems(); calc();
});
$('#addItem').addEventListener('click', () => { S.qb.items.push({ category: 'Other', description: '', qty: 1, rate: 0 }); renderItems(); calc(); });

function renderItems() {
  $('#itemRows').innerHTML = S.qb.items.length ? S.qb.items.map((it, i) => `
    <div class="item" data-i="${i}">
      <div><label>Category</label><input list="catList" data-k="category" value="${esc(it.category)}"></div>
      <div class="full"><label>Description</label><input data-k="description" value="${esc(it.description)}" maxlength="160"></div>
      <div><label>Qty</label><input data-k="qty" type="number" min="0" step="1" inputmode="decimal" value="${esc(it.qty)}"></div>
      <div><label>Rate (&#8377;)</label><input data-k="rate" type="number" min="0" step="1" inputmode="decimal" value="${esc(it.rate)}"></div>
      <div class="amt"><span data-amt>${inr(it.qty * it.rate)}</span> <button type="button" class="btn sm danger" data-del="${i}" aria-label="Remove line">&times;</button></div>
    </div>`).join('') : '<p class="muted" style="padding:14px 0">Pick a preset package or add a line.</p>';
}
$('#itemRows').addEventListener('input', (e) => {
  const row = e.target.closest('.item'); if (!row) return;
  const it = S.qb.items[+row.dataset.i], k = e.target.dataset.k;
  it[k] = (k === 'qty' || k === 'rate') ? Math.max(0, parseFloat(e.target.value) || 0) : e.target.value;
  $('[data-amt]', row).textContent = inr(it.qty * it.rate); calc();
});
$('#itemRows').addEventListener('click', (e) => {
  const d = e.target.closest('[data-del]'); if (!d) return;
  S.qb.items.splice(+d.dataset.del, 1); renderItems(); calc();
});

function totals() {
  const sub = S.qb.items.reduce((s, i) => s + i.qty * i.rate, 0);
  const disc = Math.min(sub, Math.max(0, parseFloat($('#qDiscount').value) || 0));
  const total = sub - disc;
  const pct = Math.min(100, Math.max(0, parseFloat($('#qAdvPct').value) || 0));
  if (!S.qb.advManual) $('#qAdvAmt').value = Math.round(total * pct / 100);
  const adv = Math.min(total, Math.max(0, parseFloat($('#qAdvAmt').value) || 0));
  return { sub, disc, total, pct, adv, bal: total - adv };
}
function calc() {
  const t = totals(), inv = $('#qKind').value === 'INVOICE';
  $('#tSub').textContent = inr(t.sub); $('#tDisc').textContent = '-' + inr(t.disc); $('#tTotal').textContent = inr(t.total);
  $('#tAdvLbl').textContent = inv ? 'Advance paid' : `Advance to confirm (${t.pct}%)`;
  $('#tAdv').textContent = inr(t.adv); $('#tBal').textContent = inr(t.bal);
}
['qDiscount', 'qAdvPct', 'qKind'].forEach((id) => $('#' + id).addEventListener('input', () => { if (id === 'qAdvPct') S.qb.advManual = false; calc(); }));
$('#qAdvAmt').addEventListener('input', () => { S.qb.advManual = true; calc(); });

async function saveQuote() {
  const err = $('#qErr'); err.textContent = '';
  if (!S.qb.leadId) { err.textContent = 'Select a lead first.'; return null; }
  const items = S.qb.items.filter((i) => i.description.trim() || i.rate > 0);
  if (!items.length) { err.textContent = 'Add at least one line item.'; return null; }
  const t = totals(); const pkg = S.packages.find((p) => String(p.id) === $('#qPackage').value);
  const r = await api('/api/quotes', 'POST', {
    lead_id: S.qb.leadId, kind: $('#qKind').value, package_name: pkg ? pkg.name : null, items,
    discount: t.disc, advance_percent: t.pct, advance_paid: t.adv, valid_until: $('#qValid').value || null, notes: $('#qNotes').value,
  });
  Object.assign(leadById(S.qb.leadId), r.lead); renderLeads(); loadHistory();
  return r.quote;
}
async function guarded(btn, fn) {
  btn.disabled = true; const old = btn.textContent; btn.textContent = 'Working...';
  try { await fn(); } catch (e) { $('#qErr').textContent = e.message; } finally { btn.disabled = false; btn.textContent = old; }
}
$('#qSave').addEventListener('click', (e) => guarded(e.currentTarget, async () => {
  const q = await saveQuote(); if (!q) return;
  download(await quoteBlob(q, leadById(q.lead_id)), q.quote_no + '.pdf'); toast(q.quote_no + ' saved');
}));
$('#qShare').addEventListener('click', (e) => guarded(e.currentTarget, async () => {
  const q = await saveQuote(); if (q) await shareQuote(q, leadById(q.lead_id));
}));

async function loadHistory() {
  const card = $('#qHistoryCard');
  if (!S.qb.leadId) { card.hidden = true; return; }
  try {
    const { quotes } = await api('/api/quotes?lead_id=' + encodeURIComponent(S.qb.leadId));
    card.hidden = !quotes.length;
    $('#qHistory').innerHTML = quotes.map((q) => `
      <div class="row" style="padding:10px 0;border-bottom:1px solid var(--line)" data-qid="${q.id}">
        <div style="flex:1;min-width:180px"><b>${esc(q.quote_no)}</b><div class="muted">${esc(q.package_name || 'Custom')} &middot; Total ${inr(q.total)} &middot; Balance ${inr(q.balance)}</div></div>
        <button class="btn sm line" data-h="pdf">PDF</button><button class="btn sm wa" data-h="wa">Share</button><button class="btn sm danger" data-h="del">Delete</button>
      </div>`).join('');
    $('#qHistory')._q = quotes;
  } catch (e) { card.hidden = true; }
}
$('#qHistory').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-h]'); if (!b) return;
  const id = +b.closest('[data-qid]').dataset.qid; const q = $('#qHistory')._q.find((x) => x.id === id);
  const lead = leadById(q.lead_id);
  try {
    if (b.dataset.h === 'pdf') download(await quoteBlob(q, lead), q.quote_no + '.pdf');
    else if (b.dataset.h === 'wa') await shareQuote(q, lead);
    else if (confirm('Delete ' + q.quote_no + '?')) { await api('/api/quotes/' + id, 'DELETE'); loadHistory(); }
  } catch (ex) { toast(ex.message); }
});

/* ---- PDF generation (html2pdf.js loaded on demand, runs fully in the browser) ---- */
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load PDF library. Check your internet connection.')); document.head.appendChild(s); }); }

function quoteHtml(q, lead) {
  const isInv = q.kind === 'INVOICE';
  const items = q.items || JSON.parse(q.items_json || '[]');
  const groups = {};
  items.forEach((i) => { (groups[i.category] = groups[i.category] || []).push(i); });
  const rows = Object.entries(groups).map(([cat, list]) =>
    `<tr><td colspan="4" style="background:#f3e5ab55;color:#0A1628;font-weight:600;padding:6px 10px;font-size:11px;letter-spacing:.5px;text-transform:uppercase">${esc(cat)}</td></tr>` +
    list.map((i) => `<tr style="page-break-inside:avoid"><td style="padding:8px 10px;border-bottom:1px solid #e3e7ef">${esc(i.description)}</td>
      <td style="padding:8px 10px;text-align:center;border-bottom:1px solid #e3e7ef">${esc(i.qty)}</td>
      <td style="padding:8px 10px;text-align:right;border-bottom:1px solid #e3e7ef">${inr(i.rate)}</td>
      <td style="padding:8px 10px;text-align:right;border-bottom:1px solid #e3e7ef">${inr(i.qty * i.rate)}</td></tr>`).join('')).join('');
  const created = (q.created_at ? new Date(q.created_at.replace(' ', 'T') + 'Z') : new Date()).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const totalRow = (l, v, strong) => `<tr><td style="padding:5px 0;${strong ? 'font-weight:700;border-top:2px solid #D4AF37;padding-top:8px' : ''}">${l}</td><td style="padding:5px 0;text-align:right;${strong ? 'font-weight:700;border-top:2px solid #D4AF37;padding-top:8px' : ''}">${v}</td></tr>`;
  return `<div style="width:794px;background:#fff;font:400 12px Poppins,Arial,sans-serif;color:#1c2638">
    <div style="background:#0A1628;padding:26px 40px;display:flex;align-items:center;justify-content:space-between;border-bottom:4px solid #D4AF37">
      <img src="assets/logo-gold-md.png" style="height:86px">
      <div style="text-align:right;color:#F3E5AB">
        <div style="font:700 30px 'Cormorant Garamond',serif;letter-spacing:3px;color:#D4AF37">${isInv ? 'INVOICE' : 'QUOTATION'}</div>
        <div style="font-size:11px;margin-top:4px">${esc(q.quote_no)}</div><div style="font-size:11px">${esc(created)}</div>
      </div></div>
    <div style="padding:26px 40px 10px;display:flex;justify-content:space-between;gap:20px">
      <div><div style="font-size:10px;letter-spacing:2px;color:#D4AF37;font-weight:600">PREPARED FOR</div>
        <div style="font:700 20px 'Cormorant Garamond',serif;color:#0A1628;margin:2px 0">${esc(lead.name)}</div>
        <div>+91 ${esc(lead.phone)}</div><div>Ref: ${esc(lead.lead_id)}</div></div>
      <div style="text-align:right"><div style="font-size:10px;letter-spacing:2px;color:#D4AF37;font-weight:600">EVENT</div>
        <div style="font:700 20px 'Cormorant Garamond',serif;color:#0A1628;margin:2px 0">${esc(lead.event_type)}</div>
        <div>${esc(fmtDate(lead.event_date))}</div><div>${esc(lead.venue || '')}</div>
        ${q.package_name ? `<div style="color:#5b6678">Package: ${esc(q.package_name)}</div>` : ''}</div></div>
    <div style="padding:10px 40px"><table style="width:100%;border-collapse:collapse">
      <thead><tr style="background:#0A1628;color:#F3E5AB;font-size:11px;letter-spacing:.5px">
        <th style="padding:9px 10px;text-align:left">DESCRIPTION</th><th style="padding:9px 10px;width:50px">QTY</th>
        <th style="padding:9px 10px;text-align:right;width:90px">RATE</th><th style="padding:9px 10px;text-align:right;width:100px">AMOUNT</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div style="padding:6px 40px 10px;display:flex;justify-content:space-between;gap:24px;align-items:flex-start;page-break-inside:avoid">
      <div style="flex:1;font-size:11px;color:#5b6678;line-height:1.6">
        ${q.notes ? `<div style="color:#0A1628;font-weight:600">Notes</div><div style="white-space:pre-wrap">${esc(q.notes)}</div>` : ''}
        ${!isInv && q.valid_until ? `<div style="margin-top:6px">Valid until ${esc(fmtDate(q.valid_until))}</div>` : ''}
        <div style="margin-top:6px">${isInv ? 'Balance is payable on or before the event day.' : `An advance of ${esc(q.advance_percent)}% confirms the booking and blocks your date.`}</div></div>
      <table style="width:260px;border-collapse:collapse">
        ${totalRow('Subtotal', inr(q.subtotal))}${q.discount > 0 ? totalRow('Discount', '-' + inr(q.discount)) : ''}
        ${totalRow('Total', inr(q.total), true)}
        ${totalRow(isInv ? 'Advance paid' : `Advance to confirm (${esc(q.advance_percent)}%)`, inr(q.advance_paid))}
        <tr><td style="padding:8px 10px;background:#0A1628;color:#F3E5AB;font-weight:700">Balance due</td><td style="padding:8px 10px;background:#0A1628;color:#D4AF37;font-weight:700;text-align:right">${inr(q.balance)}</td></tr></table></div>
    <div style="margin:18px 40px 0;border-top:2px solid #D4AF37;padding:12px 0 24px;text-align:center;font-size:10.5px;color:#5b6678;line-height:1.7;page-break-inside:avoid">
      <b style="color:#0A1628;font-size:12px">A One Event &amp; Decoration &middot; Curated to Perfection</b><br>
      ${esc(CFG.ADDRESS || '')}<br>${(CFG.PHONES || []).map(esc).join(' &nbsp;|&nbsp; ')}<br>${esc(CFG.EMAIL || '')} &nbsp;|&nbsp; Instagram ${esc(CFG.INSTAGRAM || '')}</div></div>`;
}

async function quoteBlob(q, lead) {
  if (!window.html2pdf) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js');
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;';
  root.innerHTML = quoteHtml(q, lead);
  document.body.appendChild(root);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await Promise.all($$('img', root).map((im) => im.complete ? 1 : new Promise((r) => { im.onload = im.onerror = r; })));
    return await window.html2pdf().set({
      margin: 0, filename: q.quote_no + '.pdf', image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2.5, useCORS: true, windowWidth: 794, backgroundColor: '#ffffff' },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }, pagebreak: { mode: ['css'] },
    }).from(root.firstElementChild).outputPdf('blob');
  } finally { root.remove(); }
}

async function shareQuote(q, lead) {
  const label = q.kind === 'INVOICE' ? 'invoice' : 'quotation';
  const text = `Dear ${lead.name} ji,\nPlease find your ${label} ${q.quote_no} for ${lead.event_type} on ${fmtDate(lead.event_date)}.\n` +
    `Total: ${inr(q.total)}\nAdvance${q.kind === 'INVOICE' ? ' paid' : ' to confirm'}: ${inr(q.advance_paid)}\nBalance: ${inr(q.balance)}\n\nTeam A One Event & Decoration`;
  const blob = await quoteBlob(q, lead);
  const file = new File([blob], q.quote_no + '.pdf', { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text, title: q.quote_no }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  download(blob, q.quote_no + '.pdf');
  toast('PDF downloaded. Attach it in the WhatsApp chat.');
  openUrl(waUrl(lead.phone, text));
}

/* ================= CALENDAR ================= */
const pad = (n) => String(n).padStart(2, '0');
async function loadCalendar() {
  const { y, m } = S.cal;
  const from = `${y}-${pad(m + 1)}-01`, to = `${y}-${pad(m + 1)}-${pad(new Date(y, m + 1, 0).getDate())}`;
  $('#calTitle').textContent = new Date(y, m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  try { S.cal.bookings = (await api(`/api/bookings?from=${from}&to=${to}`)).bookings; } catch (e) { toast(e.message); S.cal.bookings = []; }
  drawCalendar();
}
function drawCalendar() {
  const { y, m, bookings, sel } = S.cal;
  const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(), today = todayStr();
  let h = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < first; i++) h += '<div class="day off"></div>';
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${pad(m + 1)}-${pad(d)}`;
    const bs = bookings.filter((b) => b.event_date === ds);
    const hard = bs.filter((b) => b.status === 'CONFIRMED' || b.status === 'BLOCKED').length;
    h += `<button class="day ${ds === today ? 'today' : ''} ${ds === sel ? 'sel' : ''} ${hard > 1 ? 'clash' : ''}" data-d="${ds}"><b>${d}</b>` +
      bs.slice(0, 2).map((b) => `<span class="dot ${esc(b.status)}">${esc((b.name || b.title || '').split(' ')[0])}</span>`).join('') +
      (bs.length > 2 ? `<span class="muted">+${bs.length - 2}</span>` : '') + '</button>';
  }
  $('#calGrid').innerHTML = h;
  drawDay();
}
function drawDay() {
  const ds = S.cal.sel, card = $('#dayCard');
  card.hidden = !ds; if (!ds) return;
  $('#dayTitle').textContent = fmtDate(ds);
  const bs = S.cal.bookings.filter((b) => b.event_date === ds);
  $('#dayList').innerHTML = bs.length ? bs.map((b) => `
    <div class="row" style="padding:8px 0;border-bottom:1px solid var(--line)">
      <span class="badge s-${esc(b.status)}">${esc(b.status)}</span>
      <div style="flex:1;min-width:150px"><b>${esc(b.title || b.name)}</b><div class="muted">${esc(b.slot)}${b.lead_id ? ' &middot; ' + esc(b.lead_id) : ''}${b.venue ? ' &middot; ' + esc(b.venue) : ''}</div></div>
      ${b.lead_id ? '' : `<button class="btn sm danger" data-unblock="${b.id}">Remove</button>`}
    </div>`).join('') : '<p class="muted" style="padding:8px 0">Free. Nothing booked on this date.</p>';
}
$('#calGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b) { S.cal.sel = b.dataset.d; drawCalendar(); } });
$('#calPrev').addEventListener('click', () => { S.cal.m--; if (S.cal.m < 0) { S.cal.m = 11; S.cal.y--; } S.cal.sel = null; loadCalendar(); });
$('#calNext').addEventListener('click', () => { S.cal.m++; if (S.cal.m > 11) { S.cal.m = 0; S.cal.y++; } S.cal.sel = null; loadCalendar(); });
$('#dayList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-unblock]'); if (!b) return;
  try { await api('/api/bookings/' + b.dataset.unblock, 'DELETE'); loadCalendar(); } catch (ex) { toast(ex.message); }
});
$('#blockForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { event_date: S.cal.sel, slot: $('#blockSlot').value, title: $('#blockTitle').value || 'Blocked' };
  try {
    try { await api('/api/bookings', 'POST', body); }
    catch (ex) { if (ex.status === 409 && confirm('This slot already has a confirmed event. Block anyway?')) await api('/api/bookings', 'POST', { ...body, force: true }); else throw ex; }
    $('#blockTitle').value = ''; loadCalendar(); toast('Date blocked');
  } catch (ex) { toast(ex.message); }
});

/* ================= CHECKLIST ================= */
let ckLead = null;
async function loadChecklistList() {
  $('#ckDetail').hidden = true; $('#ckList').hidden = false;
  try {
    const { events } = await api('/api/checklists/summary');
    const today = todayStr();
    $('#ckList').innerHTML = events.length ? events.map((ev) => {
      const pct = ev.total ? Math.round(ev.done / ev.total * 100) : 0;
      const prep = ev.event_date ? addDays(ev.event_date, -3) : null;
      const due = prep && today >= prep && ev.event_date >= today && pct < 100;
      return `<button class="card" style="width:100%;text-align:left;cursor:pointer" data-ck="${esc(ev.lead_id)}">
        <div class="row"><b style="font:700 1.25rem 'Cormorant Garamond',serif;color:var(--navy)">${esc(ev.name)}</b><span class="spacer"></span>${due ? '<span class="badge pill">PREP NOW</span>' : ''}</div>
        <div class="muted">${esc(ev.event_type)} &middot; ${esc(fmtDate(ev.event_date))} &middot; ${esc(ev.venue || '')}</div>
        <div class="prog"><i style="width:${pct}%"></i></div><div class="muted" style="margin-top:3px">${ev.done}/${ev.total} done</div></button>`;
    }).join('') : '<p class="muted" style="text-align:center;padding:30px">No confirmed events yet. Confirm a lead to auto-create its checklist.</p>';
  } catch (e) { toast(e.message); }
}
$('#ckList').addEventListener('click', (e) => { const b = e.target.closest('[data-ck]'); if (b) openChecklist(b.dataset.ck); });

async function openChecklist(leadId) {
  ckLead = leadId;
  try {
    let r = await api('/api/checklists?lead_id=' + encodeURIComponent(leadId));
    if (!r.items.length) { await api('/api/checklists/generate', 'POST', { lead_id: leadId }); r = await api('/api/checklists?lead_id=' + encodeURIComponent(leadId)); }
    drawChecklist(r);
  } catch (e) { toast(e.message); }
}
function drawChecklist(r) {
  const l = r.lead, groups = {};
  r.items.forEach((i) => { (groups[i.category] = groups[i.category] || []).push(i); });
  const done = r.items.filter((i) => i.done).length, pct = r.items.length ? Math.round(done / r.items.length * 100) : 0;
  const today = todayStr(); const prepNow = r.prep_date && today >= r.prep_date && l.event_date >= today;
  $('#ckList').hidden = true;
  const d = $('#ckDetail'); d.hidden = false;
  d.innerHTML = `<button class="btn sm line" data-back>&larr; All events</button>
    <div class="card" style="margin-top:10px"><h2 style="color:var(--navy)">${esc(l.name)}</h2>
      <div class="muted">${esc(l.event_type)} &middot; ${esc(fmtDate(l.event_date))} &middot; ${esc(l.venue || '')}</div>
      ${r.prep_date ? `<div class="warn">${prepNow ? 'Prep window is open. ' : ''}T-3 prep date: <b>${esc(fmtDate(r.prep_date))}</b></div>` : ''}
      <div class="prog"><i style="width:${pct}%"></i></div><div class="muted" id="ckCount" style="margin-top:3px">${done}/${r.items.length} done</div>
      ${Object.entries(groups).map(([cat, list]) => `<div class="ck-cat">${esc(cat)}</div>` + list.map((i) => `
        <label class="ck ${i.done ? 'done' : ''}" style="margin:0"><input type="checkbox" data-id="${i.id}" ${i.done ? 'checked' : ''}><span>${esc(i.item)}</span>
        <button type="button" class="btn sm danger" data-rm="${i.id}" aria-label="Remove item" style="min-height:32px;padding:2px 10px">&times;</button></label>`).join('')).join('')}
      <form id="ckAdd" class="row" style="margin-top:16px">
        <select id="ckCat" style="width:auto">${CK_CATS.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
        <input id="ckItem" placeholder="Add custom item" maxlength="160" style="flex:1;min-width:160px" required>
        <button class="btn sm">Add</button></form>
      <div class="row" style="margin-top:14px"><button class="btn sm line" data-regen>Reset to default checklist</button>
        <button class="btn sm wa" data-share>Share progress on WhatsApp</button></div>
    </div>`;
  d._r = r;
}
$('#ckDetail').addEventListener('click', async (e) => {
  const d = $('#ckDetail');
  if (e.target.closest('[data-back]')) return loadChecklistList();
  const rm = e.target.closest('[data-rm]');
  if (rm) { e.preventDefault(); try { await api('/api/checklists/' + rm.dataset.rm, 'DELETE'); openChecklist(ckLead); } catch (ex) { toast(ex.message); } return; }
  if (e.target.closest('[data-regen]') && confirm('Replace all items with the default checklist? Ticks will be lost.')) {
    try { await api('/api/checklists/generate', 'POST', { lead_id: ckLead, reset: true }); openChecklist(ckLead); } catch (ex) { toast(ex.message); }
  }
  if (e.target.closest('[data-share]')) {
    const r = d._r, left = r.items.filter((i) => !i.done);
    const txt = `Checklist ${r.lead.name} - ${r.lead.event_type} (${fmtDate(r.lead.event_date)})\n${r.items.length - left.length}/${r.items.length} done.\nPending:\n` + left.map((i) => `- [${i.category}] ${i.item}`).join('\n');
    openUrl('https://wa.me/?text=' + encodeURIComponent(txt));
  }
});
$('#ckDetail').addEventListener('change', async (e) => {
  const cb = e.target.closest('input[data-id]'); if (!cb) return;
  const row = cb.closest('.ck'); row.classList.toggle('done', cb.checked);
  const all = $$('input[data-id]', $('#ckDetail')), done = all.filter((x) => x.checked).length;
  $('#ckCount').textContent = `${done}/${all.length} done`; $('.prog i', $('#ckDetail')).style.width = Math.round(done / all.length * 100) + '%';
  try { await api('/api/checklists/' + cb.dataset.id, 'PATCH', { done: cb.checked }); }
  catch (ex) { cb.checked = !cb.checked; row.classList.toggle('done', cb.checked); toast('Could not save: ' + ex.message); }
});
$('#ckDetail').addEventListener('submit', async (e) => {
  if (e.target.id !== 'ckAdd') return; e.preventDefault();
  try { await api('/api/checklists', 'POST', { lead_id: ckLead, category: $('#ckCat').value, item: $('#ckItem').value }); openChecklist(ckLead); } catch (ex) { toast(ex.message); }
});

/* ---------------- start ---------------- */
if (token) { showApp(true); boot().catch((e) => { toast(e.message); }); } else showApp(false);
})();
