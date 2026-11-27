// lifeadmin.js — Life Admin OS folded into De Castro OS.
// Document controller and renewal engine, spending (bank statement import, categories, forecast), subscription
// price tracking, asset depreciation and the UAE Corporate Tax estimate. Pure functions of state, no DOM.
// Privacy by design: the app keeps metadata only (never document scans or full ID/account numbers), stays in this
// browser, and syncs to GitHub only inside the encrypted vault file.

const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[,\s]/g, '').replace(/[^\d.\-eE]/g, '')); return Number.isFinite(n) ? n : 0; };
const pad = (n) => String(n).padStart(2, '0');
export const isoToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const daysBetween = (a, b) => Math.round((new Date(`${a}T00:00:00`) - new Date(`${b}T00:00:00`)) / 86400000);
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const monthOf = (d) => String(d || '').slice(0, 7);
export const monthsBack = (n, from = isoToday()) => { const out = []; const [y, m] = from.split('-').map(Number); for (let i = n - 1; i >= 0; i--) { const d = new Date(y, m - 1 - i, 1); out.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); } return out; };

// ---------------------------------------------------------------- documents and renewals
export const DOC_CATEGORIES = ['Identity', 'Residency & work', 'Driving', 'Vehicle', 'Insurance', 'Property & tenancy', 'Financial', 'Education & certificates', 'Health', 'Business & licences', 'Other'];
/** Days of notice to start a renewal, per category (editable on each document). */
export const LEAD_DAYS = { Identity: 120, 'Residency & work': 60, Driving: 60, Vehicle: 30, Insurance: 30, 'Property & tenancy': 90, Financial: 30, 'Education & certificates': 60, Health: 30, 'Business & licences': 60, Other: 30 };
/** Default renewal checklist per category: generic steps, never country rules (confirm those with the issuing authority). */
export const CHECKLISTS = {
  Identity: ['Check the issuing authority\'s current renewal requirements and fees', 'Book the appointment (or start the online application)', 'Prepare photos, copies and supporting documents', 'Submit and pay; keep the receipt', 'Collect the new document, file a copy in your documents folder and update the expiry here'],
  'Residency & work': ['Confirm with your employer or sponsor who starts the renewal and when', 'Medical test and biometrics booked if required', 'Insurance in force for the new period', 'Application submitted and fees paid', 'New residency and ID received; copies filed; expiry updated here'],
  Driving: ['Check eligibility and any eye test needed', 'Renew online or book the service centre', 'Pay fees and fines outstanding', 'New licence received; copy filed; expiry updated here'],
  Vehicle: ['Insurance renewed or quotes compared first', 'Vehicle test or service booked', 'Fines cleared', 'Registration renewed; copy filed; expiry updated here'],
  Insurance: ['Compare at least two renewal quotes', 'Check cover, excess and named persons still right', 'Renew or switch before the end date', 'New schedule filed; expiry updated here'],
  'Property & tenancy': ['Decide: renew, renegotiate or move (notice periods in the contract)', 'Agree terms in writing', 'Register the renewal where required and pay fees', 'New contract filed; expiry updated here'],
  Financial: ['Review the terms before they roll over', 'Compare alternatives', 'Renew, switch or close', 'Confirmation filed; date updated here'],
  'Education & certificates': ['Check renewal or continuing-education requirements', 'Complete hours or exams', 'Renew and pay', 'Certificate filed; expiry updated here'],
  Health: ['Book the appointment', 'Attend and collect results or certificate', 'File it; update the next date here'],
  'Business & licences': ['Check renewal requirements and outstanding obligations', 'Prepare documents (lease, approvals, insurance)', 'Submit renewal and pay fees', 'New licence filed; expiry updated here'],
  Other: ['Check what renewal needs', 'Do it', 'File the new copy and update the date here'],
};
/** Suggestions for the "expected documents" checklist. The owner sets countries and which apply. */
export const EXPECTED_SUGGESTIONS = [
  ['Passport', 'Identity'], ['National ID card', 'Identity'], ['Birth certificate', 'Identity'], ['Residence visa', 'Residency & work'], ['Emirates ID', 'Residency & work'],
  ['Employment contract', 'Residency & work'], ['ILOE insurance', 'Insurance'], ['Health insurance', 'Insurance'], ['Driving licence', 'Driving'], ['Vehicle registration', 'Vehicle'],
  ['Vehicle insurance', 'Vehicle'], ['Vehicle service', 'Vehicle'], ['Tenancy contract', 'Property & tenancy'], ['Marriage certificate', 'Identity'], ['Will', 'Identity'],
];

/** Urgency bands. */
export const URGENCY = [
  { key: 'EXPIRED', max: -1, tone: 'red', label: 'Expired' },
  { key: 'CRITICAL', max: 14, tone: 'red', label: 'Critical' },
  { key: 'URGENT', max: 30, tone: 'gold', label: 'Urgent' },
  { key: 'WARNING', max: 90, tone: 'gold', label: 'Warning' },
  { key: 'SAFE', max: Infinity, tone: 'green', label: 'Safe' },
];
export function urgency(doc, today = isoToday()) {
  if (!doc.expiry) return { key: doc.tracked === false ? 'NONE' : 'NODATE', tone: '', label: doc.tracked === false ? 'No expiry' : 'Date needed', days: null };
  const d = daysBetween(doc.expiry, today);
  const u = URGENCY.find((x) => d <= x.max);
  return { ...u, days: d };
}
export const checklistFor = (doc) => CHECKLISTS[doc.category] || CHECKLISTS.Other;
export const leadDays = (doc) => (num(doc.lead) > 0 ? num(doc.lead) : LEAD_DAYS[doc.category] || 30);
export const renewalStart = (doc) => (doc.expiry ? addDays(doc.expiry, -leadDays(doc)) : null);
export const tracked = (s) => (s.documents || []).filter((d) => d.tracked !== false && d.status !== 'Archived');

export function docAlerts(s, today = isoToday()) {
  const out = [];
  for (const d of tracked(s)) {
    const u = urgency(d, today);
    if (u.key === 'EXPIRED') out.push({ sev: 3, text: `${d.title}${d.holder ? ` (${d.holder})` : ''} expired ${-u.days} days ago`, href: '#/life' });
    else if (u.key === 'CRITICAL') out.push({ sev: 3, text: `${d.title}${d.holder ? ` (${d.holder})` : ''} expires in ${u.days} days`, href: '#/life' });
    else if (u.key === 'URGENT') out.push({ sev: 2, text: `${d.title}${d.holder ? ` (${d.holder})` : ''} expires in ${u.days} days`, href: '#/life' });
    else if (d.expiry && renewalStart(d) <= today) out.push({ sev: 1, text: `Start renewing ${d.title}: expires ${d.expiry}`, href: '#/life' });
    if (d.stale) out.push({ sev: 2, text: `${d.title} may be out of date: confirm it is still valid`, href: '#/life' });
  }
  return out;
}
export function docDeadlines(s) {
  const out = [];
  for (const d of tracked(s)) {
    if (!d.expiry) continue;
    out.push({ date: d.expiry, title: `${d.title}${d.holder ? ` (${d.holder})` : ''} expires`, kind: 'Document', href: '#/life' });
    const st = renewalStart(d); if (st) out.push({ date: st, title: `Start renewal: ${d.title}`, kind: 'Document', href: '#/life' });
  }
  return out;
}
/** Expected documents not yet in the register (match on title words + country). */
export function missingDocs(s) {
  const docs = s.documents || [];
  const norm = (x) => String(x || '').toLowerCase();
  return (s.settings?.lifeAdmin?.expected || []).filter((e) => !docs.some((d) => norm(d.title).includes(norm(e.title)) && (!e.country || !d.country || norm(d.country) === norm(e.country))));
}

// ---------------------------------------------------------------- calendar and WhatsApp
const icsEsc = (t) => String(t).replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, '\\n');
/** An .ics calendar of every expiry and renewal start, for Outlook, Google or Apple Calendar. */
export function renewalsICS(s) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ev = [];
  for (const d of tracked(s)) {
    if (!d.expiry) continue;
    const st = renewalStart(d);
    for (const [date, what] of [[st, `Start renewal: ${d.title}`], [d.expiry, `${d.title} expires`]]) {
      if (!date) continue;
      const day = date.replace(/-/g, '');
      ev.push(['BEGIN:VEVENT', `UID:${d.id}-${day}@decastro-os`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, `SUMMARY:${icsEsc(what)}`, `DESCRIPTION:${icsEsc(`${d.category}${d.holder ? ` · ${d.holder}` : ''}. Checklist in De Castro OS → Life Admin.`)}`, 'BEGIN:VALARM', 'TRIGGER:-P7D', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(what)}`, 'END:VALARM', 'END:VEVENT'].join('\r\n'));
    }
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//De Castro OS//Life Admin//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Renewals', ...ev, 'END:VCALENDAR'].join('\r\n');
}
/** WhatsApp click-to-chat link with the text prefilled: the owner picks the chat and taps send. */
export const whatsappLink = (text, phone = '') => `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
export function renewalDigest(s, days = 90, today = isoToday()) {
  const items = tracked(s).filter((d) => d.expiry && daysBetween(d.expiry, today) <= days).sort((a, b) => a.expiry.localeCompare(b.expiry));
  if (!items.length) return `Renewals: nothing expires in the next ${days} days.`;
  return [`Renewals in the next ${days} days:`, ...items.map((d) => { const u = urgency(d, today); return `• ${d.title}${d.holder ? ` (${d.holder})` : ''}: ${u.days < 0 ? `EXPIRED ${-u.days}d ago` : `${u.days}d left`} (${d.expiry})`; })].join('\n');
}

// ---------------------------------------------------------------- CSV parsing (bank statements, the tracker workbook)
export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  const t = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x.trim() !== '')) rows.push(row.map((x) => x.trim())); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x.trim() !== '')) rows.push(row.map((x) => x.trim()));
  return rows;
}
/** Dates as banks write them: 2026-11-03, 03/11/2026 (day first, the UAE default), 03-Nov-2026, 3 Nov 2026, Nov 3, 2026. */
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
export function parseDate(v, dayFirst = true) {
  const s = String(v || '').trim(); if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return ok(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/); if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return dayFirst ? ok(y, +m[2], +m[1]) : ok(y, +m[1], +m[2]); }
  m = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,})[-\s/,]+(\d{2,4})/); if (m && MON[m[2].slice(0, 3).toLowerCase()]) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return ok(y, MON[m[2].slice(0, 3).toLowerCase()], +m[1]); }
  m = s.match(/^([A-Za-z]{3,})\s+(\d{1,2}),?\s+(\d{4})/); if (m && MON[m[1].slice(0, 3).toLowerCase()]) return ok(+m[3], MON[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return null;
}
function ok(y, mo, d) { if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900) return null; return `${y}-${pad(mo)}-${pad(d)}`; }

/** Guess which columns hold date, description, amount (or debit/credit) from the header row. */
export function guessColumns(header) {
  const h = header.map((x) => x.toLowerCase());
  const find = (...keys) => h.findIndex((x) => keys.some((k) => x.includes(k)));
  return {
    date: find('transaction date', 'posting date', 'value date', 'date'),
    description: find('description', 'details', 'narrative', 'particulars', 'merchant', 'payee', 'remarks'),
    amount: h.findIndex((x) => /^amount|amount \(|^amt|transaction amount/.test(x)),
    debit: find('debit', 'withdrawal', 'money out', 'paid out'),
    credit: find('credit', 'deposit', 'money in', 'paid in'),
  };
}
/** Rows → transactions. map: {date, description, amount, debit, credit} column indexes; flip: amounts are positive for spending. */
export function rowsToTransactions(rows, map, { account = '', ccy = 'AED', dayFirst = true, flip = false } = {}) {
  const out = [], bad = [];
  for (const r of rows) {
    const date = parseDate(r[map.date], dayFirst);
    let amt = null;
    if (map.amount >= 0 && r[map.amount] !== undefined && r[map.amount] !== '') { const raw = String(r[map.amount]); amt = num(raw) * (/\(.*\)|\bdr\b|-$/i.test(raw) && num(raw) > 0 ? -1 : 1); if (flip) amt = -amt; }
    else if (map.debit >= 0 || map.credit >= 0) { const d = num(r[map.debit]), c = num(r[map.credit]); if (d || c) amt = c - Math.abs(d); }
    const desc = (r[map.description] || '').replace(/\s+/g, ' ').trim();
    if (!date || amt === null || !Number.isFinite(amt) || amt === 0) { bad.push(r); continue; }
    out.push({ date, description: desc, amount: Math.round(amt * 100) / 100, ccy, account });
  }
  return { txns: out, skipped: bad.length };
}
export const txnKey = (t) => `${t.date}|${Math.round(num(t.amount) * 100)}|${String(t.description || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40)}|${t.account || ''}`;

// ---------------------------------------------------------------- categories
export const SPEND_CATEGORIES = ['Groceries', 'Dining', 'Transport', 'Fuel', 'Utilities', 'Telecom', 'Housing', 'Subscriptions', 'Shopping', 'Health', 'Insurance', 'Travel', 'Education', 'Golf & sport', 'Fees & charges', 'Debt payments', 'Transfers', 'Cash', 'Business', 'Other'];
export const INCOME_CATEGORIES = ['Salary', 'Business income', 'Rental', 'Investment', 'Refund', 'Transfers in', 'Other income'];
/** Generic keyword rules (common UAE merchants and bank wording). Owner rules are applied first. */
export const DEFAULT_RULES = [
  ['carrefour|lulu|spinneys|waitrose|choithrams|union coop|kibsons|grandiose|viva supermarket|al maya', 'Groceries'],
  ['talabat|deliveroo|careem food|noon food|restaurant|cafe|coffee|starbucks|costa|mcdonald|kfc|tim hortons', 'Dining'],
  ['careem|uber|salik|rta|nol|metro|parking|mawaqif|darb|taxi', 'Transport'],
  ['enoc|adnoc|eppco|emarat|petrol|fuel', 'Fuel'],
  ['dewa|sewa|addc|aadc|fewa|empower|district cooling|lootah|gas', 'Utilities'],
  ['etisalat|e&|\\bdu\\b|virgin mobile|emirates integrated', 'Telecom'],
  ['netflix|spotify|apple\\.com|itunes|google \\*|youtube|amazon prime|disney|shahid|osn|anthropic|openai|chatgpt|claude\\.ai|microsoft|adobe|icloud|dropbox|github', 'Subscriptions'],
  ['amazon|noon|namshi|ikea|ace hardware|sharaf dg|virgin megastore|centrepoint|h&m|zara|mall', 'Shopping'],
  ['pharmacy|clinic|hospital|aster|mediclinic|nmc|boots|life pharmacy|dental', 'Health'],
  ['insurance|takaful|axa|oman insurance|sukoon|orient|gig|adnic', 'Insurance'],
  ['emirates airline|flydubai|etihad|air arabia|booking\\.com|airbnb|hotel|expedia|agoda', 'Travel'],
  ['school|university|tuition|course|udemy|coursera', 'Education'],
  ['golf|golfzon|topgolf|club|gym|fitness', 'Golf & sport'],
  ['fee|charge|commission|vat on|interest charged|late payment', 'Fees & charges'],
  ['loan|instalment|installment|emi|murabaha|credit card payment|card payment', 'Debt payments'],
  ['atm|cash withdrawal', 'Cash'],
  ['transfer|trf|ipi|aani|remittance', 'Transfers'],
  ['rent|ejari|tenancy|service charge|dewa deposit', 'Housing'],
];
export const DEFAULT_INCOME_RULES = [['salary|payroll|wps|sal ', 'Salary'], ['refund|reversal|cashback', 'Refund'], ['dividend|interest earned|profit paid', 'Investment'], ['rent received', 'Rental'], ['transfer|trf|ipi|aani', 'Transfers in']];
const rx = (p) => { try { return new RegExp(p, 'i'); } catch { return new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); } };
export function categorize(t, rules = []) {
  const d = String(t.description || '');
  for (const r of rules) if (r.match && rx(r.match).test(d)) return r.category;
  const list = num(t.amount) >= 0 ? DEFAULT_INCOME_RULES : DEFAULT_RULES;
  for (const [p, c] of list) if (rx(p).test(d)) return c;
  return num(t.amount) >= 0 ? 'Other income' : 'Other';
}
export const isTransfer = (c) => c === 'Transfers' || c === 'Transfers in';

// ---------------------------------------------------------------- spending analytics and the forecast
export function monthSummary(txns, month, toBase = (a) => num(a)) {
  const inMonth = txns.filter((t) => monthOf(t.date) === month);
  const byCat = {}; let income = 0, spend = 0, transfers = 0;
  for (const t of inMonth) {
    const a = toBase(t.amount, t.ccy);
    if (isTransfer(t.category)) { transfers += a; continue; }
    if (a >= 0) income += a; else { spend += -a; byCat[t.category] = (byCat[t.category] || 0) + -a; }
  }
  return { month, income, spend, net: income - spend, transfers, byCat, count: inMonth.length };
}
/** Forecast next month per category: weighted average of the last three complete months (3:2:1), and flags. */
export function forecast(txns, toBase = (a) => num(a), today = isoToday()) {
  const months = monthsBack(4, today); const cur = months[3], prev = months.slice(0, 3);
  const sums = prev.map((m) => monthSummary(txns, m, toBase));
  const w = [1, 2, 3], wsum = 6;
  const cats = new Set(sums.flatMap((x) => Object.keys(x.byCat)));
  const now = monthSummary(txns, cur, toBase);
  const dayOfMonth = +today.slice(8, 10), daysIn = new Date(+today.slice(0, 4), +today.slice(5, 7), 0).getDate();
  const rows = [...cats].map((c) => {
    const vals = sums.map((x) => x.byCat[c] || 0);
    const exp = vals.reduce((t, v, i) => t + v * w[i], 0) / wsum;
    const soFar = now.byCat[c] || 0;
    const pace = dayOfMonth >= 7 ? soFar / dayOfMonth * daysIn : null;
    return { category: c, last3: vals, expected: exp, soFar, pace, unusual: pace != null && exp > 0 && pace > exp * 1.3 && pace - exp > 200 };
  }).sort((a, b) => b.expected - a.expected);
  const incomeExp = sums.reduce((t, x, i) => t + x.income * w[i], 0) / wsum;
  const spendExp = rows.reduce((t, r) => t + r.expected, 0);
  const haveData = sums.filter((x) => x.count > 0).length;
  return { rows, income: incomeExp, spend: spendExp, net: incomeExp - spendExp, months: prev, current: now, haveData };
}
/** Merchants charged in 3+ of the last 6 months at a steady amount: likely subscriptions or direct debits. */
export function detectRecurring(txns, today = isoToday()) {
  const since = monthsBack(6, today)[0];
  const groups = {};
  for (const t of txns) {
    if (num(t.amount) >= 0 || monthOf(t.date) < since || isTransfer(t.category)) continue;
    const k = String(t.description || '').toLowerCase().replace(/\d{3,}/g, '').replace(/[^a-z& ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
    if (k.length < 3) continue; (groups[k] ||= []).push(t);
  }
  return Object.entries(groups).map(([k, ts]) => {
    const months = new Set(ts.map((t) => monthOf(t.date)));
    const amts = ts.map((t) => -num(t.amount)); const avg = amts.reduce((a, b) => a + b, 0) / amts.length;
    const steady = amts.every((a) => Math.abs(a - avg) <= Math.max(5, avg * 0.15));
    const last = ts.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
    return { key: k, months: months.size, avg, steady, last, ccy: last.ccy };
  }).filter((g) => g.months >= 3 && g.steady).sort((a, b) => b.avg - a.avg);
}

// ---------------------------------------------------------------- subscriptions and price tracking
export const isSub = (r) => r.direction === 'out' && r.category === 'Subscription';
const perYear = (r) => ({ Monthly: 12, Weekly: 52, Quarterly: 4, Annual: 1 }[r.frequency] || 0);
export const annualCost = (r) => num(r.amount) * perYear(r);
/** Latest bank charge matching the subscription's keyword, and whether the price moved. */
export function subscriptionCheck(r, txns) {
  if (!r.match) return { last: null, changed: false };
  const re = rx(r.match);
  const hits = txns.filter((t) => num(t.amount) < 0 && re.test(t.description || '')).sort((a, b) => b.date.localeCompare(a.date));
  const last = hits[0] || null;
  if (!last) return { last: null, changed: false, hits: 0 };
  const charged = -num(last.amount);
  const changed = (last.ccy || r.ccy) === r.ccy && Math.abs(charged - num(r.amount)) > Math.max(1, num(r.amount) * 0.02);
  return { last, charged, changed, hits: hits.length, pct: num(r.amount) ? (charged - num(r.amount)) / num(r.amount) : 0 };
}
export function nextRenewal(r, today = isoToday()) {
  if (r.renews) { let d = r.renews; const step = { Monthly: 1, Quarterly: 3, Annual: 12 }[r.frequency]; if (step) { let guard = 0; while (d < today && guard++ < 600) { const x = new Date(`${d}T00:00:00`); x.setMonth(x.getMonth() + step); d = `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; } } return d; }
  return null;
}
export function subAlerts(s, today = isoToday()) {
  const out = [], txns = s.transactions || [];
  for (const r of (s.recurring || []).filter(isSub)) {
    const c = subscriptionCheck(r, txns);
    if (c.changed) out.push({ sev: 1, text: `${r.name} charged ${c.charged.toFixed(2)} ${r.ccy}, you have ${num(r.amount).toFixed(2)} on record (${c.pct > 0 ? '+' : ''}${Math.round(c.pct * 100)}%)`, href: '#/life/subscriptions' });
    const nr = nextRenewal(r, today);
    if (nr && r.frequency === 'Annual' && daysBetween(nr, today) <= 14 && daysBetween(nr, today) >= 0) out.push({ sev: 1, text: `${r.name} renews on ${nr}: keep or cancel?`, href: '#/life/subscriptions' });
  }
  return out;
}

// ---------------------------------------------------------------- assets and depreciation
/** Reducing-balance depreciation: value = cost × (1 − rate)^years since purchase. */
export function bookValue(o, today = isoToday()) {
  const cost = num(o.cost), rate = num(o.deprRate) / 100;
  if (!(cost > 0) || !o.purchased || !(rate > 0)) return null;
  const years = Math.max(0, daysBetween(today, o.purchased) / 365.25);
  return cost * (1 - rate) ** years;
}
/** Value used on the balance sheet: depreciated book value when the asset tracks depreciation, else the typed value. */
export const assetValue = (o, today) => (o.kind === 'asset' && o.autoValue ? bookValue(o, today) ?? num(o.value) : num(o.value));

// ---------------------------------------------------------------- UAE Corporate Tax estimate (per entity)
// 0% on taxable income up to AED 375,000 and 9% above (Federal Decree-Law 47/2022 with Cabinet Decision 116/2022).
// Small Business Relief: revenue ≤ AED 3m can elect zero taxable income for tax periods ending on or before 31 Dec 2029
// (Ministerial Decision 131 of 2026). Return and payment due 9 months after the period end; records kept 7 years.
// Figures as of Nov 2026 from the vault article "UAE Corporate Tax Essentials". Not advice.
export const CT = { band: 375000, rate: 0.09, sbrRevenue: 3000000, sbrUntil: '2029-12-31', dueMonths: 9, retainYears: 7, asOf: 'Nov 2026' };
export function ctEstimate({ revenue = 0, expenses = 0, adjustments = 0, periodEnd = '', toAED = (a) => a }) {
  const rev = toAED(revenue), profit = toAED(revenue - expenses + adjustments);
  const sbr = rev <= CT.sbrRevenue && (!periodEnd || periodEnd <= CT.sbrUntil);
  const taxable = Math.max(0, profit);
  const tax = Math.max(0, taxable - CT.band) * CT.rate;
  let due = null; if (periodEnd) { const [y, m, d] = periodEnd.split('-').map(Number); const last = (yy, mm) => new Date(yy, mm, 0).getDate(); const tm = m + CT.dueMonths, ty = y + Math.floor((tm - 1) / 12), mo = ((tm - 1) % 12) + 1; const day = d === last(y, m) ? last(ty, mo) : Math.min(d, last(ty, mo)); due = `${ty}-${pad(mo)}-${pad(day)}`; }
  return { revenue: rev, profit, taxable, tax, sbr, taxWithSbr: sbr ? 0 : tax, due, effective: profit > 0 ? tax / profit : 0 };
}

// ---------------------------------------------------------------- everything for the dashboard
export function lifeAlerts(s, toBase) {
  const out = [...docAlerts(s), ...subAlerts(s)];
  const f = forecast(s.transactions || [], toBase);
  for (const r of f.rows.filter((x) => x.unusual).slice(0, 3)) out.push({ sev: 1, text: `${r.category} spending is running ${Math.round((r.pace / r.expected - 1) * 100)}% above your usual month`, href: '#/life/spending' });
  return out.sort((a, b) => b.sev - a.sev);
}
