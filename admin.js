/* A One Admin Dashboard: CRM, quotes/invoices (A4 PDF + UPI QR), calendar, checklists, packages, expenses */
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
const EVENT_TYPES = ['Wedding Decoration', 'Ring Ceremony', 'Haldi Decoration', 'Shreemant Decoration', 'Couple Entry', 'Room Decoration', 'Birthday Decoration', 'Opening Decoration', 'All Event Orders'];

let token = sessionStorage.getItem('aone-token') || '';
const S = {
  leads: [], packages: [], settings: { upi_id: '', upi_name: 'A One Event', terms: '' },
  filter: 'ALL', q: '', tab: 'leads',
  qb: { items: [], advManual: false, leadId: '' },
  cal: { y: new Date().getFullYear(), m: new Date().getMonth(), bookings: [], sel: null },
};

/* ---------------- utilities ---------------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3400);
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
async function guarded(btn, fn, errEl) {
  btn.disabled = true; const old = btn.textContent; btn.textContent = 'Working...';
  try { await fn(); } catch (e) { if (errEl) errEl.textContent = e.message; else toast(e.message); }
  finally { btn.disabled = false; btn.textContent = old; }
}

/* ---------------- auth ---------------- */
function showApp(on) { $('#login').hidden = on; $('#app').hidden = !on; }
function logout() { token = ''; sessionStorage.removeItem('aone-token'); showApp(false); }
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#loginBtn'), err = $('#loginErr');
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
  ['leads', 'quote', 'cal', 'check', 'pkg'].forEach((t) => { $('#tab-' + t).hidden = t !== name; });
  if (name === 'quote') renderQuoteTab();
  if (name === 'cal') loadCalendar();
  if (name === 'check') loadChecklistList();
  if (name === 'pkg') renderPackages();
  window.scrollTo(0, 0);
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

async function boot() {
  const [l, p, s] = await Promise.all([api('/api/leads'), api('/api/packages'), api('/api/settings').catch(() => null)]);
  S.leads = l.leads; S.packages = p.packages;
  if (s) S.settings = s.settings;
  renderLeads();
  if (S.tab !== 'leads') setTab(S.tab);
}

/* ================= LEADS / CRM ================= */
const SIGN = '\n\nTeam A One Event & Decoration\nCurated to Perfection';
function followUpText(l) {
  const ev = l.event_type, when = l.event_date ? fmtDate(l.event_date) : 'your event date', hi = `Namaste ${l.name} ji,`;
  switch (l.status) {
    case 'NEW': return `${hi}\nThank you for enquiring about ${ev} with A One Event & Decoration (Ref: ${l.lead_id}).\nWe would love to plan ${when} with you. Could we know your venue, guest count and preferred theme or colours?${SIGN}`;
    case 'CONTACTED': return `${hi}\nFollowing up on your ${ev} enquiry (Ref: ${l.lead_id}) for ${when}. Shall we share design ideas and a quotation? Please tell us a convenient time to talk.${SIGN}`;
    case 'QUOTED': return `${hi}\nHope you liked the quotation for your ${ev} (Ref: ${l.lead_id}) on ${when}. We are holding the date for you. A small advance confirms your booking.${SIGN}`;
    case 'CONFIRMED': return `${hi}\nYour ${ev} booking is CONFIRMED for ${when} (Ref: ${l.lead_id}). Our team will contact you a few days before for final venue and timing details.${SIGN}`;
    case 'COMPLETED': return `${hi}\nThank you for letting us decorate your ${ev} (Ref: ${l.lead_id}). We would love to hear your feedback.${SIGN}`;
    default: return `${hi}\nThank you for your interest in A One Event & Decoration (Ref: ${l.lead_id}). Whenever you plan an event, we are happy to help.${SIGN}`;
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
  const money = ['CONFIRMED', 'COMPLETED'].includes(l.status);
  return `<article class="card lead" data-id="${esc(l.lead_id)}">
    <div class="row"><h3>${esc(l.name)}</h3><span class="spacer"></span><span class="badge s-${esc(l.status)}">${esc(l.status)}</span></div>
    <div class="muted">${esc(l.lead_id)} &middot; ${esc(new Date(l.created_at.replace(' ', 'T') + 'Z').toLocaleDateString('en-IN'))}</div>
    <div class="meta">
      <span>Event: <b>${esc(l.event_type)}</b></span><span>Date: <b>${esc(fmtDate(l.event_date))}</b></span>
      <span>Phone: <b>${esc(l.phone)}</b></span><span>Venue: <b>${esc(l.venue || '-')}</b></span>
      <span class="full">Guests / Budget: <b>${esc(l.guests_budget || '-')}</b></span>
      ${l.notes ? `<span class="full">Notes: <b>${esc(l.notes)}</b></span>` : ''}
      ${l.admin_notes ? `<span class="full">Internal: <b>${esc(l.admin_notes)}</b></span>` : ''}
    </div>
    <div class="acts">
      <select data-act="status" aria-label="Change status">${opts}</select>
      <button class="btn sm wa" data-act="wa">WhatsApp</button>
      <button class="btn sm" data-act="tpl">Templates</button>
      <a class="btn sm" href="tel:+${waPhone(l.phone)}">Call</a>
      <button class="btn sm gold" data-act="quote">Quote / Invoice</button>
      ${money ? '<button class="btn sm" data-act="exp">Expenses &amp; Profit</button>' : ''}
      ${l.event_date ? '<button class="btn sm" data-act="gcal">+ Google Calendar</button><button class="btn sm" data-act="ics">.ics</button>' : ''}
      ${l.status === 'COMPLETED' ? `<button class="btn sm gold" data-act="review">${l.review_sent ? 'Resend ' : ''}Balance &amp; Review</button>` : ''}
      <button class="btn sm" data-act="edit">Edit</button>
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
    `&text=${encodeURIComponent(`${l.event_type} - ${l.name}`)}&dates=${d}/${end}&details=${encodeURIComponent(details)}&location=${encodeURIComponent(l.venue || '')}`;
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

async function latestDoc(leadId) {
  const { quotes } = await api('/api/quotes?lead_id=' + encodeURIComponent(leadId));
  return quotes.find((x) => x.kind === 'INVOICE') || quotes[0] || null;
}
async function balanceReviewMessage(l) {
  const q = await latestDoc(l.lead_id);
  const lines = [`Dear ${l.name} ji,`, `Thank you for choosing A One Event & Decoration for your ${l.event_type}. It was a joy to be part of your celebration!`, ''];
  if (q && q.balance > 0) lines.push(`Kindly note the pending balance for ${q.quote_no}: ${inr(q.balance)}.` + (S.settings.upi_id ? ` You can pay by UPI to ${S.settings.upi_id}.` : '') + ' Please share the confirmation here.', '');
  lines.push('We would be grateful for your feedback:', `Google Review: ${CFG.GOOGLE_REVIEW_URL || ''}`,
    `Please also tag us on Instagram ${CFG.INSTAGRAM || '@aone.event_management'} when you post your photos.`, '', 'Team A One Event & Decoration');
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
  else if (act === 'tpl') openTemplates(l);
  else if (act === 'exp') openExpenses(l);
  else if (act === 'review') {
    btn.disabled = true;
    try {
      openUrl(waUrl(l.phone, await balanceReviewMessage(l)));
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
  $('#eSlot').value = 'Full Day'; $('#editDlg').showModal();
}
$('#eCancel').addEventListener('click', () => $('#editDlg').close());
$('#editForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { name: $('#eName').value, phone: $('#ePhone').value, event_date: $('#eDate').value || null, venue: $('#eVenue').value, admin_notes: $('#eNotes').value };
  if ($('#eDate').value) body.slot = $('#eSlot').value;
  const url = '/api/leads/' + encodeURIComponent(editing.lead_id);
  try {
    let r;
    try { r = await api(url, 'PATCH', body); }
    catch (ex) { if (ex.status === 409 && confirm('That date/slot is already confirmed for another event. Save anyway?')) r = await api(url, 'PATCH', { ...body, force: true }); else throw ex; }
    Object.assign(editing, r.lead); $('#editDlg').close(); renderLeads(); toast('Saved');
  } catch (ex) { toast(ex.message); }
});
$('#eDelete').addEventListener('click', async () => {
  if (!confirm(`Delete ${editing.lead_id} and all its quotes, expenses and checklist? This cannot be undone.`)) return;
  try { await api('/api/leads/' + encodeURIComponent(editing.lead_id), 'DELETE'); S.leads = S.leads.filter((x) => x !== editing); $('#editDlg').close(); renderLeads(); toast('Deleted'); }
  catch (ex) { toast(ex.message); }
});

/* ================= WHATSAPP TEMPLATES ================= */
let tplLead = null, tplDoc = null;
const TPL = {
  consult: {
    en: (c) => `Namaste ${c.name} ji,\nThank you for contacting A One Event & Decoration for your ${c.event} (Ref: ${c.id}).\nYou can see our work here: https://www.instagram.com/aone.event_management\nTo plan ${c.date}, please share your venue, guest count and preferred colours or theme. We can also arrange a free consultation call.${SIGN}`,
    gu: (c) => `નમસ્તે ${c.name},\nતમારા ${c.event} (Ref: ${c.id}) માટે A One Event & Decoration નો સંપર્ક કરવા બદલ આભાર.\nઅમારું કામ અહીં જુઓ: https://www.instagram.com/aone.event_management\n${c.date} માટે કૃપા કરીને સ્થળ, મહેમાનોની સંખ્યા અને પસંદગીના રંગ કે થીમ જણાવશો. અમે મફત પરામર્શ માટે કૉલ પણ ગોઠવી શકીએ છીએ.\n\nટીમ A One Event & Decoration`,
  },
  quote: {
    en: (c) => `Namaste ${c.name} ji,\nYour quotation for ${c.event} on ${c.date} has been shared (Ref: ${c.id}).\n${c.docLine('en')}We are holding your date for now. An advance confirms the booking.\n${c.upiLine('en')}Please tell us if you would like any changes.${SIGN}`,
    gu: (c) => `નમસ્તે ${c.name},\n${c.date} ના તમારા ${c.event} માટેનું કોટેશન મોકલ્યું છે (Ref: ${c.id}).\n${c.docLine('gu')}હાલ અમે તમારી તારીખ રોકી રાખી છે. બુકિંગ પાકું કરવા માટે એડવાન્સ જરૂરી છે.\n${c.upiLine('gu')}કોઈ ફેરફાર કરવો હોય તો જણાવશો.\n\nટીમ A One Event & Decoration`,
  },
  setup: {
    en: (c) => `Namaste ${c.name} ji,\nYour ${c.event} is on ${c.date} (Ref: ${c.id}).\nOur team will reach ${c.venue} for setup. Please confirm:\n1) Setup start time and venue entry time\n2) Contact person and number at the venue\n3) Any last-minute changes\nThe balance payment is due before setup.${SIGN}`,
    gu: (c) => `નમસ્તે ${c.name},\nતમારો ${c.event} ${c.date} ના રોજ છે (Ref: ${c.id}).\nઅમારી ટીમ સેટઅપ માટે ${c.venue} પહોંચશે. કૃપા કરીને જણાવશો:\n1) સેટઅપ શરૂ કરવાનો સમય અને સ્થળે પ્રવેશનો સમય\n2) સ્થળ પરના સંપર્ક વ્યક્તિનું નામ અને નંબર\n3) છેલ્લી ઘડીનો કોઈ ફેરફાર\nબાકી રકમ સેટઅપ પહેલાં ચૂકવવાની રહેશે.\n\nટીમ A One Event & Decoration`,
  },
  thanks: {
    en: (c) => `Dear ${c.name} ji,\nThank you for letting us decorate your ${c.event}. It was a pleasure!\nWe would love your feedback: ${CFG.GOOGLE_REVIEW_URL || ''}\nPlease tag us on Instagram ${CFG.INSTAGRAM || '@aone.event_management'} when you share your photos.${SIGN}`,
    gu: (c) => `પ્રિય ${c.name},\nતમારા ${c.event} ની સજાવટ અમને સોંપવા બદલ આભાર. અમને ખૂબ આનંદ થયો!\nઅમને તમારો પ્રતિસાદ ગમશે: ${CFG.GOOGLE_REVIEW_URL || ''}\nફોટા શેર કરતી વખતે Instagram પર ${CFG.INSTAGRAM || '@aone.event_management'} ને ટૅગ કરશો.\n\nટીમ A One Event & Decoration`,
  },
};
function tplContext(l, doc) {
  const word = { en: ['Total', 'Advance', 'Balance'], gu: ['કુલ', 'એડવાન્સ', 'બાકી'] };
  return {
    name: l.name, event: l.event_type, id: l.lead_id, date: l.event_date ? fmtDate(l.event_date) : 'your event date', venue: l.venue || 'the venue',
    docLine: (lang) => doc ? `${word[lang][0]}: ${inr(doc.total)} | ${word[lang][1]}: ${inr(doc.advance_paid)} | ${word[lang][2]}: ${inr(doc.balance)}\n` : '',
    upiLine: (lang) => S.settings.upi_id ? `${lang === 'gu' ? 'UPI થી ચુકવણી' : 'Pay by UPI'}: ${S.settings.upi_id}\n` : '',
  };
}
function fillTemplate() { $('#tplText').value = TPL[$('#tplSel').value][$('#tplLang').value](tplContext(tplLead, tplDoc)); }
async function openTemplates(l) {
  tplLead = l; tplDoc = null;
  $('#tplId').textContent = l.lead_id;
  $('#tplSel').value = { NEW: 'consult', CONTACTED: 'consult', QUOTED: 'quote', CONFIRMED: 'setup', COMPLETED: 'thanks' }[l.status] || 'consult';
  try { tplDoc = await latestDoc(l.lead_id); } catch (_) { /* template still works without the amounts */ }
  fillTemplate(); $('#tplDlg').showModal();
}
$('#tplSel').addEventListener('change', fillTemplate);
$('#tplLang').addEventListener('change', fillTemplate);
$('#tplClose').addEventListener('click', () => $('#tplDlg').close());
$('#tplSend').addEventListener('click', () => openUrl(waUrl(tplLead.phone, $('#tplText').value)));
$('#tplCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#tplText').value); toast('Copied'); } catch (_) { $('#tplText').select(); toast('Select and copy the text'); }
});

/* ================= EXPENSES & PROFIT ================= */
let exLead = null;
async function openExpenses(l) { exLead = l; $('#exId').textContent = l.lead_id + ' \u00B7 ' + l.name; $('#exErr').textContent = ''; await loadExpenses(); $('#exDlg').showModal(); }
async function loadExpenses() {
  try {
    const r = await api('/api/expenses?lead_id=' + encodeURIComponent(exLead.lead_id));
    $('#exSrc').textContent = r.revenue_source ? `Revenue is the total of ${r.revenue_source}.` : 'No quote or invoice yet. Create one so revenue can be counted.';
    const pct = r.revenue > 0 ? Math.round((r.profit / r.revenue) * 100) : 0;
    $('#exTotals').innerHTML = `<div><small>Final amount</small><b>${inr(r.revenue)}</b></div><div><small>Expenses</small><b>${inr(r.total_expenses)}</b></div>
      <div class="net"><small>Net profit${r.revenue > 0 ? ` (${pct}%)` : ''}</small><b class="${r.profit < 0 ? 'neg' : 'pos'}">${inr(r.profit)}</b></div>`;
    $('#exList').innerHTML = r.items.length ? r.items.map((x) => `<div class="ex"><div><b>${esc(x.category)}</b>${x.description ? `<div class="muted">${esc(x.description)}</div>` : ''}</div>
      <b>${inr(x.amount)}</b><button class="btn sm danger ic" data-del="${x.id}" aria-label="Delete expense">&times;</button></div>`).join('') : '<p class="muted" style="padding:8px 0">No expenses added yet.</p>';
  } catch (e) { toast(e.message); }
}
$('#exList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  try { await api('/api/expenses/' + b.dataset.del, 'DELETE'); loadExpenses(); } catch (ex) { toast(ex.message); }
});
$('#exForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#exErr').textContent = '';
  try {
    await api('/api/expenses', 'POST', { lead_id: exLead.lead_id, category: $('#exCat').value, amount: $('#exAmt').value, description: $('#exDesc').value });
    $('#exCat').value = ''; $('#exAmt').value = ''; $('#exDesc').value = ''; loadExpenses();
  } catch (ex) { $('#exErr').textContent = ex.message; }
});
$('#exClose').addEventListener('click', () => $('#exDlg').close());

/* ================= QUOTE / INVOICE BUILDER ================= */
function renderQuoteTab() {
  const eligible = S.leads.filter((l) => l.status !== 'LOST');
  $('#qLead').innerHTML = '<option value="">Select a lead...</option>' + eligible.map((l) =>
    `<option value="${esc(l.lead_id)}" ${l.lead_id === S.qb.leadId ? 'selected' : ''}>${esc(l.lead_id)} - ${esc(l.name)} (${esc(l.event_type)})</option>`).join('');
  $('#qPackage').innerHTML = '<option value="">Custom (blank)</option>' + S.packages.map((p) => `<option value="${p.id}">${esc(p.name)}${p.tier ? ' [' + esc(p.tier) + ']' : ''}</option>`).join('');
  if (!$('#qValid').value) $('#qValid').value = addDays(todayStr(), 15);
  if (S.qb.leadId && !S.qb.items.length) autoPackage();
  $('#upiHint').innerHTML = S.settings.upi_id ? `UPI QR will be printed for <b>${esc(S.settings.upi_id)}</b>.` : 'No UPI ID saved yet, so no payment QR will be printed. Add it with the &#9881; button at the top.';
  renderItems(); calc(); loadHistory();
}
function autoPackage() {
  const l = leadById(S.qb.leadId); if (!l) return;
  const p = S.packages.find((x) => x.event_type === l.event_type && !x.tier) || S.packages.find((x) => x.event_type === l.event_type && x.tier === 'Silver');
  if (p) { $('#qPackage').value = p.id; S.qb.items = JSON.parse(JSON.stringify(p.items)); }
}
$('#qLead').addEventListener('change', (e) => { S.qb.leadId = e.target.value; S.qb.items = []; autoPackage(); renderItems(); calc(); loadHistory(); });
$('#qPackage').addEventListener('change', (e) => {
  const p = S.packages.find((x) => String(x.id) === e.target.value);
  S.qb.items = p ? JSON.parse(JSON.stringify(p.items)) : []; renderItems(); calc();
});
$('#addItem').addEventListener('click', () => { S.qb.items.push({ category: 'Other', description: '', qty: 1, rate: 0 }); renderItems(); calc(); });

function itemRowsHtml(items) {
  return items.map((it, i) => `
    <div class="item" data-i="${i}">
      <div><label>Category</label><input list="catList" data-k="category" value="${esc(it.category)}"></div>
      <div class="full"><label>Description</label><input data-k="description" value="${esc(it.description)}" maxlength="160"></div>
      <div><label>Qty / Size</label><input data-k="qty" type="number" min="0" step="any" inputmode="decimal" value="${esc(it.qty)}"></div>
      <div><label>Rate (&#8377;)</label><input data-k="rate" type="number" min="0" step="any" inputmode="decimal" value="${esc(it.rate)}"></div>
      <div class="amt"><span data-amt>${inr(it.qty * it.rate)}</span><button type="button" class="btn sm danger ic" data-del="${i}" aria-label="Remove line">&times;</button></div>
    </div>`).join('');
}
function bindItemEditor(container, getItems, onChange, rerender) {
  container.addEventListener('input', (e) => {
    const row = e.target.closest('.item'); if (!row || !e.target.dataset.k) return;
    const it = getItems()[+row.dataset.i], k = e.target.dataset.k;
    it[k] = (k === 'qty' || k === 'rate') ? Math.max(0, parseFloat(e.target.value) || 0) : e.target.value;
    $('[data-amt]', row).textContent = inr(it.qty * it.rate); onChange();
  });
  container.addEventListener('click', (e) => {
    const d = e.target.closest('[data-del]'); if (!d) return;
    getItems().splice(+d.dataset.del, 1); rerender(); onChange();
  });
}
function renderItems() {
  $('#itemRows').innerHTML = S.qb.items.length ? itemRowsHtml(S.qb.items) : '<p class="muted" style="padding:14px 0">Pick a preset package or add a line.</p>';
}
bindItemEditor($('#itemRows'), () => S.qb.items, () => calc(), renderItems);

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
  $('#tAdvLbl').textContent = inv ? 'Advance paid' : `Advance required (${t.pct}%)`;
  $('#tAdv').textContent = inr(t.adv); $('#tBal').textContent = inr(t.bal);
}
['qDiscount', 'qAdvPct', 'qKind'].forEach((id) => $('#' + id).addEventListener('input', () => { if (id === 'qAdvPct') S.qb.advManual = false; calc(); }));
$('#qAdvAmt').addEventListener('input', () => { S.qb.advManual = true; calc(); });

async function saveQuote() {
  const err = $('#qErr'); err.textContent = '';
  if (!S.qb.leadId) { err.textContent = 'Select a lead first.'; return null; }
  const items = S.qb.items.filter((i) => i.description.trim() || i.rate > 0);
  if (!items.length) { err.textContent = 'Add at least one line item.'; return null; }
  const t = totals(), pkg = S.packages.find((p) => String(p.id) === $('#qPackage').value);
  const r = await api('/api/quotes', 'POST', {
    lead_id: S.qb.leadId, kind: $('#qKind').value, package_name: pkg ? pkg.name : null, items,
    discount: t.disc, advance_percent: t.pct, advance_paid: t.adv, valid_until: $('#qValid').value || null, notes: $('#qNotes').value,
  });
  Object.assign(leadById(S.qb.leadId), r.lead); renderLeads(); loadHistory();
  return r.quote;
}
const makePdf = (q, lead) => window.AonePDF.toBlob(q, lead, S.settings, CFG);
$('#qSave').addEventListener('click', (e) => guarded(e.currentTarget, async () => {
  const q = await saveQuote(); if (!q) return;
  download(await makePdf(q, leadById(q.lead_id)), q.quote_no + '.pdf'); toast(q.quote_no + ' saved');
}, $('#qErr')));
$('#qShare').addEventListener('click', (e) => guarded(e.currentTarget, async () => {
  const q = await saveQuote(); if (q) await shareQuote(q, leadById(q.lead_id));
}, $('#qErr')));

async function loadHistory() {
  const card = $('#qHistoryCard');
  if (!S.qb.leadId) { card.hidden = true; return; }
  try {
    const { quotes } = await api('/api/quotes?lead_id=' + encodeURIComponent(S.qb.leadId));
    card.hidden = !quotes.length;
    $('#qHistory').innerHTML = quotes.map((q) => `
      <div class="h" data-qid="${q.id}">
        <div style="flex:1;min-width:180px"><b>${esc(q.quote_no)}</b><div class="muted">${esc(q.package_name || 'Custom')} &middot; Total ${inr(q.total)} &middot; Balance ${inr(q.balance)}</div></div>
        <button class="btn sm" data-h="pdf">PDF</button><button class="btn sm wa" data-h="wa">Share</button><button class="btn sm danger" data-h="del">Delete</button>
      </div>`).join('');
    $('#qHistory')._q = quotes;
  } catch (e) { card.hidden = true; }
}
$('#qHistory').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-h]'); if (!b) return;
  const id = +b.closest('[data-qid]').dataset.qid, q = $('#qHistory')._q.find((x) => x.id === id), lead = leadById(q.lead_id);
  await guarded(b, async () => {
    if (b.dataset.h === 'pdf') download(await makePdf(q, lead), q.quote_no + '.pdf');
    else if (b.dataset.h === 'wa') await shareQuote(q, lead);
    else if (confirm('Delete ' + q.quote_no + '?')) { await api('/api/quotes/' + id, 'DELETE'); loadHistory(); }
  });
});

async function shareQuote(q, lead) {
  const label = q.kind === 'INVOICE' ? 'invoice' : 'quotation';
  const text = `Dear ${lead.name} ji,\nPlease find your ${label} ${q.quote_no} for ${lead.event_type} on ${fmtDate(lead.event_date)}.\n` +
    `Total: ${inr(q.total)}\nAdvance${q.kind === 'INVOICE' ? ' paid' : ' required'}: ${inr(q.advance_paid)}\nBalance: ${inr(q.balance)}` +
    (S.settings.upi_id ? `\n\nUPI: ${S.settings.upi_id} (QR is printed on the PDF)` : '') + '\n\nTeam A One Event & Decoration';
  const blob = await makePdf(q, lead);
  const file = new File([blob], q.quote_no + '.pdf', { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text, title: q.quote_no }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  download(blob, q.quote_no + '.pdf');
  toast('PDF downloaded. Attach it in the WhatsApp chat.');
  openUrl(waUrl(lead.phone, text));
}

/* ================= PACKAGES (full CRUD) ================= */
const pkgTotal = (items) => items.reduce((s, i) => s + i.qty * i.rate, 0);
function renderPackages() {
  $('#pkgList').innerHTML = S.packages.length ? S.packages.map((p) => `
    <article class="card pkg" data-id="${p.id}">
      <div class="row"><h3>${esc(p.name)}</h3><span class="spacer"></span>${p.tier ? `<span class="badge s-${esc(p.tier)}">${esc(p.tier)}</span>` : '<span class="badge s-BLOCKED">Hidden on website</span>'}</div>
      <div class="muted">${esc(p.event_type || 'Any event')} &middot; ${p.items.length} items</div>
      <div class="row" style="margin-top:8px"><b style="font:700 1.25rem var(--serif);color:var(--gold)">${inr(pkgTotal(p.items))}</b><span class="spacer"></span>
        <button class="btn sm" data-p="edit">Edit</button><button class="btn sm" data-p="dup">Duplicate</button><button class="btn sm danger" data-p="del">Delete</button></div>
    </article>`).join('') : '<p class="muted" style="text-align:center;padding:30px">No packages yet.</p>';
}
let pEd = null;
function openPkg(p) {
  pEd = p ? { id: p.id, items: JSON.parse(JSON.stringify(p.items)) } : { id: null, items: [{ category: 'Mandap / Stage', description: '', qty: 1, rate: 0 }] };
  $('#pkgTitle').textContent = p ? 'Edit package' : 'New package';
  $('#pName').value = p ? p.name : '';
  $('#pEvent').innerHTML = EVENT_TYPES.map((t) => `<option ${p && p.event_type === t ? 'selected' : ''}>${esc(t)}</option>`).join('');
  $('#pTier').value = p && p.tier ? p.tier : ''; $('#pErr').textContent = '';
  drawPkgItems(); $('#pkgDlg').showModal();
}
function drawPkgItems() {
  $('#pItems').innerHTML = itemRowsHtml(pEd.items); $('#pTotal').textContent = inr(pkgTotal(pEd.items));
}
bindItemEditor($('#pItems'), () => pEd.items, () => { $('#pTotal').textContent = inr(pkgTotal(pEd.items)); }, drawPkgItems);
$('#pAdd').addEventListener('click', () => { pEd.items.push({ category: 'Other', description: '', qty: 1, rate: 0 }); drawPkgItems(); });
$('#pCancel').addEventListener('click', () => $('#pkgDlg').close());
$('#pkgNew').addEventListener('click', () => openPkg(null));
$('#pkgList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  const p = S.packages.find((x) => x.id === +b.closest('[data-id]').dataset.id);
  if (b.dataset.p === 'edit') openPkg(p);
  else if (b.dataset.p === 'dup') { openPkg({ ...p, id: null, name: p.name + ' (copy)', tier: null }); pEd.id = null; }
  else if (confirm(`Delete package "${p.name}"? Old quotes are not affected.`)) {
    try { await api('/api/packages/' + p.id, 'DELETE'); await reloadPackages(); toast('Deleted'); } catch (ex) { toast(ex.message); }
  }
});
async function reloadPackages() { S.packages = (await api('/api/packages')).packages; renderPackages(); }
$('#pkgForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#pErr').textContent = '';
  const items = pEd.items.filter((i) => i.description.trim() || i.rate > 0);
  const body = { name: $('#pName').value, event_type: $('#pEvent').value, tier: $('#pTier').value || null, items };
  try {
    if (pEd.id) await api('/api/packages/' + pEd.id, 'PUT', body); else await api('/api/packages', 'POST', body);
    $('#pkgDlg').close(); await reloadPackages(); toast('Package saved');
  } catch (ex) { $('#pErr').textContent = ex.message; }
});

/* ================= SETTINGS & BACKUP ================= */
$('#settingsBtn').addEventListener('click', () => {
  $('#sUpi').value = S.settings.upi_id || ''; $('#sName').value = S.settings.upi_name || 'A One Event';
  $('#sTerms').value = S.settings.terms || ''; $('#sTerms').placeholder = window.AonePDF.DEFAULT_TERMS.join('\n');
  $('#sErr').textContent = ''; $('#setDlg').showModal();
});
$('#sClose').addEventListener('click', () => $('#setDlg').close());
$('#setForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#sErr').textContent = '';
  try {
    S.settings = (await api('/api/settings', 'PUT', { upi_id: $('#sUpi').value, upi_name: $('#sName').value, terms: $('#sTerms').value })).settings;
    $('#setDlg').close(); toast('Settings saved'); if (S.tab === 'quote') renderQuoteTab();
  } catch (ex) { $('#sErr').textContent = ex.message; }
});

function csv(rows, cols) {
  const cell = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;          // stop spreadsheet formula injection
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '\uFEFF' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
}
const csvBlob = (rows, cols) => new Blob([csv(rows, cols)], { type: 'text/csv;charset=utf-8' });
async function exportData() { return api('/api/export'); }
$('#expCsv').addEventListener('click', (e) => guarded(e.currentTarget, async () => {
  const d = await exportData(), stamp = todayStr();
  download(csvBlob(d.leads, ['lead_id', 'name', 'phone', 'event_type', 'event_date', 'venue', 'guests_budget', 'notes', 'status', 'admin_notes', 'created_at', 'updated_at']), `aone-leads-${stamp}.csv`);
  setTimeout(() => download(csvBlob(d.bookings, ['id', 'lead_id', 'title', 'event_date', 'slot', 'status', 'created_at']), `aone-bookings-${stamp}.csv`), 400);
  toast(`Exported ${d.leads.length} leads and ${d.bookings.length} bookings`);
}));
$('#expOther').addEventListener('click', (e) => guarded(e.currentTarget, async () => {
  const d = await exportData(), stamp = todayStr();
  download(csvBlob(d.quotes, ['quote_no', 'lead_id', 'kind', 'package_name', 'subtotal', 'discount', 'total', 'advance_paid', 'balance', 'valid_until', 'created_at']), `aone-quotes-${stamp}.csv`);
  setTimeout(() => download(csvBlob(d.expenses, ['lead_id', 'category', 'description', 'amount', 'created_at']), `aone-expenses-${stamp}.csv`), 400);
}));
$('#expJson').addEventListener('click', (e) => guarded(e.currentTarget, async () => {
  download(new Blob([JSON.stringify(await exportData(), null, 2)], { type: 'application/json' }), `aone-backup-${todayStr()}.json`);
}));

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
    const ds = `${y}-${pad(m + 1)}-${pad(d)}`, bs = bookings.filter((b) => b.event_date === ds);
    const hard = bs.filter((b) => b.status === 'CONFIRMED' || b.status === 'BLOCKED').length;
    h += `<button class="day ${ds === today ? 'today' : ''} ${ds === sel ? 'sel' : ''} ${hard > 1 ? 'clash' : ''}" data-d="${ds}"><b>${d}</b>` +
      bs.slice(0, 2).map((b) => `<span class="dot ${esc(b.status)}">${esc((b.name || b.title || '').split(' ')[0])}</span>`).join('') +
      (bs.length > 2 ? `<span class="muted">+${bs.length - 2}</span>` : '') + '</button>';
  }
  $('#calGrid').innerHTML = h; drawDay();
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
    const { events } = await api('/api/checklists/summary'), today = todayStr();
    $('#ckList').innerHTML = events.length ? events.map((ev) => {
      const pct = ev.total ? Math.round(ev.done / ev.total * 100) : 0;
      const prep = ev.event_date ? addDays(ev.event_date, -3) : null;
      const due = prep && today >= prep && ev.event_date >= today && pct < 100;
      return `<button class="card" style="width:100%;text-align:left;display:block" data-ck="${esc(ev.lead_id)}">
        <div class="row"><b style="font:600 1.2rem var(--serif);color:#fff">${esc(ev.name)}</b><span class="spacer"></span>${due ? '<span class="badge pill">PREP NOW</span>' : ''}</div>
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
  const prepNow = r.prep_date && todayStr() >= r.prep_date && l.event_date >= todayStr();
  $('#ckList').hidden = true;
  const d = $('#ckDetail'); d.hidden = false;
  d.innerHTML = `<button class="btn sm" data-back>&larr; All events</button>
    <div class="card" style="margin-top:10px"><h2 class="sec-title">${esc(l.name)}</h2>
      <div class="muted">${esc(l.event_type)} &middot; ${esc(fmtDate(l.event_date))} &middot; ${esc(l.venue || '')}</div>
      ${r.prep_date ? `<div class="warn">${prepNow ? 'Prep window is open. ' : ''}T-3 prep date: <b>${esc(fmtDate(r.prep_date))}</b></div>` : ''}
      <div class="prog"><i style="width:${pct}%"></i></div><div class="muted" id="ckCount" style="margin-top:3px">${done}/${r.items.length} done</div>
      ${Object.entries(groups).map(([cat, list]) => `<div class="ck-cat">${esc(cat)}</div>` + list.map((i) => `
        <label class="ck ${i.done ? 'done' : ''}"><input type="checkbox" data-id="${i.id}" ${i.done ? 'checked' : ''}><span>${esc(i.item)}</span>
        <button type="button" class="btn sm danger ic" data-rm="${i.id}" aria-label="Remove item" style="min-height:32px">&times;</button></label>`).join('')).join('')}
      <form id="ckAdd" class="row" style="margin-top:16px">
        <select id="ckCat" style="width:auto">${CK_CATS.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
        <input id="ckItem" placeholder="Add custom item" maxlength="160" style="flex:1;min-width:160px" required>
        <button class="btn sm gold">Add</button></form>
      <div class="row" style="margin-top:14px"><button class="btn sm" data-regen>Reset to default</button><button class="btn sm wa" data-share>Share progress on WhatsApp</button></div>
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
    openUrl('https://wa.me/?text=' + encodeURIComponent(`Checklist ${r.lead.name} - ${r.lead.event_type} (${fmtDate(r.lead.event_date)})\n${r.items.length - left.length}/${r.items.length} done.\nPending:\n` + left.map((i) => `- [${i.category}] ${i.item}`).join('\n')));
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
if (token) { showApp(true); boot().catch((e) => toast(e.message)); } else showApp(false);
})();
