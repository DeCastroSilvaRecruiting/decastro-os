// Life Admin — documents and renewals, spending, subscriptions, assets, tax and connections.
// The Life Admin OS engines folded into De Castro OS. Metadata only: scans stay in your own storage.
import * as store from '../store.js';
import { esc, icon, money, compact, num, fmtDate, tableHTML, tabsHTML, lineChart, barsHTML, openForm, confirmBox, toast, uid, today, copyText } from '../ui.js';
import { crudActions, crudRows } from '../schemas.js';
import * as L from '../lifeadmin.js';

let tab = 'renewals';
let month = null;           // spending month on view
let pending = null;         // parsed CSV waiting for column mapping
const B = () => store.base();
const tb = (a, c) => store.toBase(a, c);
const la = (s) => s.settings.lifeAdmin || {};
const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };

export const lifeCount = (s) => L.docAlerts(s).filter((a) => a.sev >= 2).length;

// ---------------------------------------------------------------- renewals
function urgBadge(d) { const u = L.urgency(d); return `<span class="badge ${u.tone}">${esc(u.label)}</span>`; }
function daysTxt(d) { const u = L.urgency(d); if (u.days == null) return '<span class="muted">—</span>'; return u.days < 0 ? `<span class="neg">${-u.days}d ago</span>` : `${u.days}d`; }

function renewalsTab(s) {
  const docs = (s.documents || []).filter((d) => d.status !== 'Archived');
  const order = { EXPIRED: 0, CRITICAL: 1, URGENT: 2, WARNING: 3, NODATE: 4, SAFE: 5, NONE: 6 };
  const sorted = docs.slice().sort((a, b) => (order[L.urgency(a).key] - order[L.urgency(b).key]) || String(a.expiry || '9').localeCompare(String(b.expiry || '9')));
  const tr = L.tracked(s), cnt = (k) => tr.filter((d) => L.urgency(d).key === k).length;
  const active = tr.filter((d) => d.expiry && (L.renewalStart(d) <= today() || L.urgency(d).days <= 30)).sort((a, b) => a.expiry.localeCompare(b.expiry));
  const missing = L.missingDocs(s), expected = la(s).expected || [];
  const archived = (s.documents || []).filter((d) => d.status === 'Archived').length;
  return `
  <div class="grid g4">
    <div class="card kpi hero"><div class="label">Tracked documents</div><div class="value gold">${tr.length}</div><div class="delta">${docs.length} in the register${archived ? `, ${archived} archived` : ''}</div></div>
    <div class="card kpi"><div class="label">Expired or critical</div><div class="value ${cnt('EXPIRED') + cnt('CRITICAL') ? 'neg' : ''}">${cnt('EXPIRED') + cnt('CRITICAL')}</div><div class="delta">expired, or 14 days or less</div></div>
    <div class="card kpi"><div class="label">Urgent or warning</div><div class="value">${cnt('URGENT') + cnt('WARNING')}</div><div class="delta">within 90 days</div></div>
    <div class="card kpi"><div class="label">Dates needed</div><div class="value">${cnt('NODATE')}</div><div class="delta">tracked, no expiry entered</div></div>
  </div>
  <div class="row mt" style="gap:6px;flex-wrap:wrap">
    <button class="btn primary sm" data-act="crudNew" data-coll="documents" data-defaults='{"category":"Identity","country":"UAE","tracked":true,"status":"Current"}'>${icon('plus')} Document</button>
    <label class="btn sm">${icon('upload')} Import tracker (CSV)<input type="file" accept=".csv,text/csv" data-change="importTracker" hidden></label>
    <button class="btn sm" data-act="ics">${icon('download')} Add to calendar</button>
    <button class="btn sm" data-act="waDigest">WhatsApp digest ${icon('arrow')}</button>
    <button class="btn sm ghost" data-act="copyDigest">${icon('copy')} Copy digest</button>
  </div>
  ${active.length ? `<div class="card mt"><div class="card-head"><h3>Renewing now</h3><div class="right"><span class="badge gold">${active.length}</span></div></div><div class="grid g2">
    ${active.map((d) => { const steps = L.checklistFor(d), done = steps.filter((_, i) => d.checks?.[i]).length; return `<div class="la-renew"><div class="row" style="justify-content:space-between;gap:8px"><b>${esc(d.title)}${d.holder ? ` <span class="muted small">· ${esc(d.holder)}</span>` : ''}</b>${urgBadge(d)}</div>
      <div class="small muted">Expires ${fmtDate(d.expiry)} · ${daysTxt(d)} · ${done}/${steps.length} done</div>
      ${steps.map((st, i) => `<label class="dy-step ${d.checks?.[i] ? 'done' : ''}"><input type="checkbox" ${d.checks?.[i] ? 'checked' : ''} data-change="docCheck" data-id="${d.id}" data-i="${i}"><span>${esc(st)}</span></label>`).join('')}
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px"><button class="btn sm" data-act="renewed" data-id="${d.id}">${icon('sync')} Renewed: new expiry</button><a class="btn sm ghost" href="${esc(L.whatsappLink(`Reminder: ${d.title}${d.holder ? ` (${d.holder})` : ''} expires ${d.expiry}. Next step: ${steps[done] || 'file the new copy'}.`, la(s).whatsapp))}" target="_blank" rel="noopener">WhatsApp ${icon('arrow')}</a></div></div>`; }).join('')}
  </div></div>` : ''}
  <div class="card flush mt"><div class="card-head"><h3>Document register</h3><div class="right small muted">tap a row to edit</div></div>
    ${crudRows(tableHTML([
      { k: 'title', label: 'Document', fmt: (r) => `<b>${esc(r.title)}</b>${r.stale ? ' <span class="badge gold">check</span>' : ''}<div class="small muted">${esc([r.category, r.country, r.holder].filter(Boolean).join(' · '))}</div>` },
      { k: 'expiry', label: 'Expires', fmt: (r) => (r.expiry ? fmtDate(r.expiry) : r.tracked === false ? '<span class="muted small">no expiry</span>' : '<span class="badge">add date</span>') },
      { k: 'days', label: 'Days left', num: true, fmt: daysTxt },
      { k: 'status', label: 'Status', fmt: (r) => (r.tracked === false ? '<span class="badge">Not tracked</span>' : urgBadge(r)) },
      { k: 'location', label: 'File', fmt: (r) => (r.location ? (/^https?:\/\//.test(r.location) ? `<a href="${esc(r.location)}" target="_blank" rel="noopener" class="small">Open</a>` : `<span class="small muted">${esc(r.location)}</span>`) : '') },
    ], sorted, { act: 'crudEdit', empty: 'Add your documents: passports, IDs, residency, licences, vehicle papers, insurance, tenancy. Or import the Renewal Tracker sheet of your Life Admin workbook as CSV. Store the expiry and where the file lives, never the scan or a full document number.' }), 'documents')}</div>
  <div class="grid g2 mt">
    <div class="card"><div class="card-head"><h3>Expected documents</h3><div class="right"><button class="btn sm" data-act="expectedAdd">${icon('plus')} Expected</button></div></div>
      <p class="small muted" style="margin:0 0 8px">The documents you should hold. Anything not in the register shows as missing, so gaps are visible rather than assumed.</p>
      ${expected.length ? `<div class="la-chips">${expected.map((e, i) => { const miss = missing.includes(e); return `<span class="la-chip ${miss ? 'miss' : 'have'}">${miss ? '○' : '✓'} ${esc(e.title)}${e.country ? ` · ${esc(e.country)}` : ''}${miss ? ` <button class="link" data-act="expectedToDoc" data-i="${i}">add</button>` : ''} <button class="link muted" data-act="expectedDel" data-i="${i}" aria-label="Remove">×</button></span>`; }).join('')}</div>` : '<div class="small muted">None yet. Add each document you expect to hold, with its country.</div>'}
      ${missing.length ? `<p class="small" style="margin:10px 0 0"><b>${missing.length} missing.</b> Once Microsoft 365 is connected, Claude can look for these in your email and propose them by name before anything is filed.</p>` : ''}</div>
    <div class="card"><div class="card-head"><h3>How urgency works</h3></div>
      <div class="la-bands">${L.URGENCY.map((u) => `<div><span class="badge ${u.tone}">${u.label}</span><span class="small muted">${u.key === 'EXPIRED' ? 'past the expiry date' : u.key === 'SAFE' ? 'more than 90 days left' : `${u.max} days or less`}</span></div>`).join('')}</div>
      <p class="small muted" style="margin:10px 0 0">Each category has a notice period for starting the renewal (passports and IDs 120 days, residency and licences 60, insurance and vehicles 30); change it per document. Expiries and renewal starts appear on your Command Centre and in the calendar file.</p></div>
  </div>`;
}

// ---------------------------------------------------------------- spending
function spendingTab(s) {
  const txns = s.transactions || [];
  const months = [...new Set(txns.map((t) => t.date.slice(0, 7)))].sort().reverse();
  if (!month || !months.includes(month)) month = months[0] || today().slice(0, 7);
  const sum = L.monthSummary(txns, month, tb), f = L.forecast(txns, tb), rec = L.detectRecurring(txns);
  const last12 = L.monthsBack(12, months[0] ? `${months[0]}-28` : today()).map((m) => L.monthSummary(txns, m, tb));
  const cats = Object.entries(sum.byCat).sort((a, b) => b[1] - a[1]);
  const rows = txns.filter((t) => t.date.slice(0, 7) === month).sort((a, b) => b.date.localeCompare(a.date));
  const subRx = (s.recurring || []).filter((r) => L.isSub(r) && r.match).map((r) => { try { return new RegExp(r.match, 'i'); } catch { return null; } }).filter(Boolean);
  const isKnown = (g) => subRx.some((re) => re.test(g.last.description || ''));
  const allCats = [...L.SPEND_CATEGORIES, ...L.INCOME_CATEGORIES];
  const importBtn = `<label class="btn primary sm">${icon('upload')} Import bank statement (CSV)<input type="file" accept=".csv,text/csv,.txt" data-change="importBank" hidden></label>`;
  if (!txns.length) return `<div class="card"><div class="empty"><h3>Bring in your bank statements</h3><div>Download a statement as CSV from your bank's online banking and import it here. The app reads the date, description and amount, categorises each line, and builds your income, spending and forecast. It stays in this browser and your encrypted vault.</div><div class="mt">${importBtn}</div></div></div>
    <div class="callout small mt">A live bank feed needs a bank-data aggregator and a server to hold its keys safely, which a static app cannot do. That is the job of the Life Admin OS backend once it is deployed; until then, monthly CSV imports give you the same analytics.</div>`;
  return `
  <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
    <select class="inline-input" data-change="month" style="max-width:180px">${months.map((m) => `<option value="${m}" ${m === month ? 'selected' : ''}>${fmtDate(`${m}-01`, { month: 'long', year: 'numeric' })}</option>`).join('')}</select>
    ${importBtn}<button class="btn sm" data-act="crudNew" data-coll="transactions" data-defaults='${esc(JSON.stringify({ date: today(), ccy: B(), category: 'Other' }))}'>${icon('plus')} Transaction</button>
    <button class="btn sm ghost" data-act="rulesEdit">Category rules (${(la(s).rules || []).length})</button>
  </div>
  <div class="grid g4 mt">
    <div class="card kpi hero"><div class="label">Income</div><div class="value pos">${compact(sum.income, B())}</div><div class="delta">${sum.count} transactions</div></div>
    <div class="card kpi"><div class="label">Spending</div><div class="value neg">${compact(sum.spend, B())}</div><div class="delta">transfers excluded</div></div>
    <div class="card kpi"><div class="label">Net</div><div class="value ${sum.net >= 0 ? 'pos' : 'neg'}">${compact(sum.net, B())}</div><div class="delta">saving rate ${sum.income > 0 ? Math.round((sum.net / sum.income) * 100) + '%' : '—'}</div></div>
    <div class="card kpi"><div class="label">Next month, forecast</div><div class="value">${f.haveData ? compact(f.spend, B()) : '—'}</div><div class="delta">${f.haveData ? `spend; income ${compact(f.income, B())}` : 'needs a full month of data'}</div></div>
  </div>
  <div class="grid g-main mt">
    <div class="card"><div class="card-head"><h3>Last 12 months</h3></div>${lineChart([{ name: 'Income', cls: 'g', points: last12.map((x) => ({ x: x.month.slice(2), y: x.income })) }, { name: 'Spending', cls: 'r', points: last12.map((x) => ({ x: x.month.slice(2), y: x.spend })) }], { height: 220, area: false })}</div>
    <div class="card"><div class="card-head"><h3>Where it went</h3></div>${cats.length ? barsHTML(cats.slice(0, 10).map(([c, v]) => ({ label: c, value: v, display: compact(v, B()) }))) : '<div class="small muted">No spending this month.</div>'}</div>
  </div>
  <div class="grid g2 mt">
    <div class="card flush"><div class="card-head"><h3>Forecast by category</h3><div class="right small muted">weighted last 3 months</div></div>
      ${f.rows.length ? tableHTML([
        { k: 'category', label: 'Category', fmt: (r) => `${esc(r.category)}${r.unusual ? ' <span class="badge gold">running high</span>' : ''}` },
        { k: 'expected', label: 'Expected', num: true, fmt: (r) => compact(r.expected, B()) },
        { k: 'soFar', label: 'This month so far', num: true, fmt: (r) => compact(r.soFar, B()) },
        { k: 'pace', label: 'On pace for', num: true, fmt: (r) => (r.pace == null ? '—' : compact(r.pace, B())) },
      ], f.rows.slice(0, 12).map((r) => ({ ...r, id: r.category }))) : '<div class="empty small">The forecast needs at least one full month of transactions.</div>'}</div>
    <div class="card"><div class="card-head"><h3>Looks recurring</h3></div>
      <p class="small muted" style="margin:0 0 8px">Charged in 3 or more of the last 6 months at a steady amount. Track it as a subscription to catch price rises.</p>
      ${rec.length ? rec.slice(0, 8).map((g) => `<div class="dy-alert"><span><b>${esc(g.last.description)}</b><div class="small muted">${g.months} months · about ${money(g.avg, g.ccy, 2)} · last ${fmtDate(g.last.date)}</div></span>${isKnown(g) ? '<span class="badge green">tracked</span>' : `<button class="btn sm" data-act="trackSub" data-key="${esc(g.key.split(' ').find((w) => w.length >= 4) || g.key)}" data-amt="${(-num(g.last.amount)).toFixed(2)}" data-ccy="${esc(g.ccy)}" data-name="${esc(g.last.description.slice(0, 40))}">Track</button>`}</div>`).join('') : '<div class="small muted">Nothing yet. Import three or more months of statements.</div>'}</div>
  </div>
  <div class="card flush mt"><div class="card-head"><h3>Transactions · ${fmtDate(`${month}-01`, { month: 'long', year: 'numeric' })}</h3><div class="right"><button class="btn sm ghost" data-act="clearMonth">${icon('trash')} Remove this month</button></div></div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Description</th><th>Category</th><th class="num">Amount</th></tr></thead><tbody>
    ${rows.slice(0, 300).map((t) => `<tr><td class="small">${fmtDate(t.date, { day: 'numeric', month: 'short' })}</td><td class="click" data-act="crudEdit" data-coll="transactions" data-id="${t.id}" style="cursor:pointer">${esc(t.description)}<div class="small muted">${esc(t.account || '')}</div></td>
      <td><select class="inline-input" data-change="setCat" data-id="${t.id}" style="max-width:150px">${allCats.map((c) => `<option ${c === t.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></td>
      <td class="num ${t.amount >= 0 ? 'pos' : ''}">${money(t.amount, t.ccy, 2)}</td></tr>`).join('')}</tbody></table></div>
    ${rows.length > 300 ? `<p class="small muted" style="padding:0 16px">Showing 300 of ${rows.length}.</p>` : ''}
    <p class="small muted" style="padding:8px 16px 12px;margin:0">Change a category and the app offers to remember it for that merchant.</p></div>`;
}

// ---------------------------------------------------------------- subscriptions
function subsTab(s) {
  const subs = (s.recurring || []).filter(L.isSub), txns = s.transactions || [];
  const live = subs.filter((r) => !r.end || r.end >= today());
  const yearly = live.reduce((t, r) => t + tb(L.annualCost(r), r.ccy), 0);
  const checks = Object.fromEntries(subs.map((r) => [r.id, L.subscriptionCheck(r, txns)]));
  const changed = subs.filter((r) => checks[r.id].changed);
  return `<div class="grid g4">
    <div class="card kpi hero"><div class="label">Subscriptions</div><div class="value gold">${live.length}</div></div>
    <div class="card kpi"><div class="label">A month</div><div class="value">${compact(yearly / 12, B())}</div></div>
    <div class="card kpi"><div class="label">A year</div><div class="value neg">${compact(yearly, B())}</div></div>
    <div class="card kpi"><div class="label">Price changes</div><div class="value ${changed.length ? 'neg' : ''}">${changed.length}</div><div class="delta">from your bank statements</div></div></div>
  <div class="card flush mt"><div class="card-head"><h3>Subscriptions</h3><div class="right"><button class="btn sm" data-act="crudNew" data-coll="recurring" data-defaults='${esc(JSON.stringify({ direction: 'out', category: 'Subscription', frequency: 'Monthly', ccy: B(), start: today() }))}'>${icon('plus')} Subscription</button></div></div>
    ${subs.length ? `<div class="table-wrap"><table><thead><tr><th>Service</th><th class="num">Price</th><th class="num">A year</th><th>Next renewal</th><th>Last charge</th><th></th></tr></thead><tbody>
    ${subs.slice().sort((a, b) => L.annualCost(b) - L.annualCost(a)).map((r) => { const c = checks[r.id], nr = L.nextRenewal(r), ended = r.end && r.end < today(); return `<tr class="${ended ? 'muted' : ''}">
      <td class="click" data-act="crudEdit" data-coll="recurring" data-id="${r.id}" style="cursor:pointer"><b>${esc(r.name)}</b>${ended ? ' <span class="badge">cancelled</span>' : ''}<div class="small muted">${r.match ? `matches “${esc(r.match)}”` : 'no statement keyword'}${(r.priceHistory || []).length ? ` · ${(r.priceHistory || []).length} price change${(r.priceHistory || []).length > 1 ? 's' : ''}` : ''}</div></td>
      <td class="num">${money(num(r.amount), r.ccy, 2)}<div class="small muted">${esc(r.frequency)}</div></td><td class="num">${money(L.annualCost(r), r.ccy)}</td>
      <td>${nr ? fmtDate(nr) : '<span class="muted small">—</span>'}</td>
      <td>${c.last ? `${money(c.charged, c.last.ccy, 2)} <span class="small muted">${fmtDate(c.last.date, { day: 'numeric', month: 'short' })}</span>${c.changed ? ` <span class="badge red">${c.pct > 0 ? '+' : ''}${Math.round(c.pct * 100)}%</span>` : ' <span class="badge green">same</span>'}` : '<span class="muted small">no match yet</span>'}</td>
      <td class="row" style="gap:4px">${c.changed ? `<button class="btn sm" data-act="acceptPrice" data-id="${r.id}">Update price</button>` : ''}${ended ? '' : `<button class="btn sm ghost" data-act="cancelSub" data-id="${r.id}">Cancelled</button>`}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">Add your subscriptions, or import bank statements and use “Track” on the Spending tab. Give each one the keyword that appears on your statement so price rises are spotted automatically.</div>'}</div>
  <p class="small muted mt">Subscriptions are recurring outflows, so they also feed the cash forecast in Treasury.</p>`;
}

// ---------------------------------------------------------------- assets
function assetsTab(s) {
  const assets = (s.others || []).filter((o) => o.kind === 'asset');
  const t = today(), inYears = (o, y) => { const d = new Date(); d.setFullYear(d.getFullYear() + y); return L.bookValue(o, d.toISOString().slice(0, 10)); };
  const dep = assets.filter((o) => L.bookValue(o) != null);
  const cost = dep.reduce((a, o) => a + tb(o.cost, o.ccy), 0), book = dep.reduce((a, o) => a + tb(L.bookValue(o), o.ccy), 0);
  return `<div class="grid g4">
    <div class="card kpi hero"><div class="label">Physical assets</div><div class="value gold">${compact(assets.reduce((a, o) => a + tb(L.assetValue(o), o.ccy), 0), B())}</div><div class="delta">on the balance sheet</div></div>
    <div class="card kpi"><div class="label">Bought for</div><div class="value">${compact(cost, B())}</div><div class="delta">${dep.length} depreciating</div></div>
    <div class="card kpi"><div class="label">Worth now (book)</div><div class="value">${compact(book, B())}</div></div>
    <div class="card kpi"><div class="label">Lost to depreciation</div><div class="value neg">${compact(cost - book, B())}</div></div></div>
  <div class="card flush mt"><div class="card-head"><h3>Assets</h3><div class="right"><button class="btn sm" data-act="crudNew" data-coll="others" data-defaults='${esc(JSON.stringify({ kind: 'asset', category: 'Vehicle', ccy: B(), purchased: t, deprRate: 15, autoValue: true }))}'>${icon('plus')} Asset</button></div></div>
    ${crudRows(tableHTML([
      { k: 'name', label: 'Asset', fmt: (r) => `<b>${esc(r.name)}</b><div class="small muted">${esc(r.category || '')}${r.purchased ? ` · bought ${fmtDate(r.purchased)}` : ''}</div>` },
      { k: 'cost', label: 'Cost', num: true, fmt: (r) => (num(r.cost) ? money(num(r.cost), r.ccy) : '—') },
      { k: 'deprRate', label: 'Rate', num: true, fmt: (r) => (num(r.deprRate) ? `${num(r.deprRate)}%` : '—') },
      { k: 'book', label: 'Book value', num: true, fmt: (r) => { const v = L.bookValue(r); return v == null ? '—' : money(v, r.ccy); } },
      { k: 'y3', label: 'In 3 years', num: true, fmt: (r) => { const v = inYears(r, 3); return v == null ? '—' : money(v, r.ccy); } },
      { k: 'value', label: 'On balance sheet', num: true, fmt: (r) => `${money(L.assetValue(r), r.ccy)}${r.autoValue ? '' : ' <span class="small muted">typed</span>'}` },
    ], assets, { act: 'crudEdit', empty: 'Add your car, watches, golf equipment and other valuables. With a purchase price, date and yearly rate, the value updates itself.' }), 'others')}</div>
  <p class="small muted mt">Reducing-balance depreciation: value = cost × (1 − rate)<sup>years</sup>. The rate is your estimate: check resale prices for the same model and age now and then. Vehicle registration, insurance and service dates belong in the document register so they get renewal reminders.</p>`;
}

// ---------------------------------------------------------------- tax
function periodBooks(s, entity, start, end) {
  const type = Object.fromEntries((s.coa || []).map((a) => [a.code, a.type]));
  let rev = 0, exp = 0;
  for (const j of s.journal || []) { if (j.entity !== entity || j.date < start || j.date > end) continue; for (const l of j.lines || []) { if (type[l.account] === 'income') rev += num(l.credit) - num(l.debit); if (type[l.account] === 'expense') exp += num(l.debit) - num(l.credit); } }
  return { rev, exp };
}
function taxTab(s) {
  const year = la(s).taxYear || new Date().getFullYear();
  const ents = (s.entities || []).filter((e) => !/individual|personal|foundation|trust/i.test(`${e.type} ${e.name}`));
  const ct = la(s).ct || {};
  const rows = ents.map((e) => {
    const c = ct[e.id] || {}, end = c.yearEnd ? `${year}-${c.yearEnd}` : `${year}-12-31`;
    const st = new Date(`${end}T00:00:00`); st.setFullYear(st.getFullYear() - 1); st.setDate(st.getDate() + 1);
    const start = st.toISOString().slice(0, 10);
    const bk = periodBooks(s, e.name, start, end);
    const rev = c.revenue !== undefined && c.revenue !== '' ? num(c.revenue) : bk.rev, exp = c.expenses !== undefined && c.expenses !== '' ? num(c.expenses) : bk.exp;
    return { e, start, end, src: c.revenue !== undefined && c.revenue !== '' ? 'typed' : 'books', est: L.ctEstimate({ revenue: rev, expenses: exp, adjustments: num(c.adjust), periodEnd: end, toAED: (a) => (B() === 'AED' ? a : a * (s.fx[B()] || 1)) }), c };
  });
  const tot = rows.reduce((t, r) => t + r.est.taxWithSbr, 0);
  return `<div class="callout small mb">UAE Corporate Tax, as of ${L.CT.asOf}: <b>0% on taxable income up to AED 375,000 and 9% above</b>. Small Business Relief (revenue of AED 3m or less) can treat taxable income as zero for tax periods ending on or before 31 Dec 2029, but registration, a return and records are still required. Returns and payment are due 9 months after the period ends; keep records 7 years. Wages and personal investment income are outside Corporate Tax. An estimate to plan with, not tax advice: confirm with a licensed UAE tax adviser. <a href="#/wiki/uae-corporate-tax-essentials">The full article</a></div>
  <div class="row" style="gap:8px;align-items:center"><span class="small">Tax year ending in</span><input class="inline-input" type="number" style="max-width:100px" value="${year}" data-change="taxYear"></div>
  <div class="grid g4 mt"><div class="card kpi hero"><div class="label">Estimated Corporate Tax</div><div class="value gold">${money(tot, 'AED')}</div><div class="delta">after Small Business Relief where eligible</div></div>
    <div class="card kpi"><div class="label">Companies</div><div class="value">${rows.length}</div></div>
    <div class="card kpi"><div class="label">Eligible for relief</div><div class="value">${rows.filter((r) => r.est.sbr).length}</div></div>
    <div class="card kpi"><div class="label">Next return due</div><div class="value" style="font-size:20px">${rows.map((r) => r.est.due).filter((d) => d && d >= today()).sort()[0] ? fmtDate(rows.map((r) => r.est.due).filter((d) => d && d >= today()).sort()[0]) : '—'}</div></div></div>
  ${rows.length ? `<div class="card flush mt"><div class="table-wrap"><table><thead><tr><th>Entity</th><th class="num">Revenue</th><th class="num">Expenses</th><th class="num">Adjustments</th><th class="num">Taxable profit</th><th class="num">CT at 9% above 375k</th><th>Relief</th><th>Return due</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td><b>${esc(r.e.name)}</b><div class="small muted">${fmtDate(r.start)} – ${fmtDate(r.end)} · ${r.src === 'books' ? 'from your books' : 'typed'}</div>
      <div class="row small" style="gap:4px;margin-top:4px">Year end <input class="inline-input" style="max-width:70px" placeholder="12-31" value="${esc(r.c.yearEnd || '')}" data-change="ctSet" data-id="${r.e.id}" data-k="yearEnd"></div></td>
      <td class="num"><input class="inline-input" style="max-width:110px;text-align:right" type="number" placeholder="${Math.round(r.src === 'books' ? r.est.revenue : 0)}" value="${esc(r.c.revenue ?? '')}" data-change="ctSet" data-id="${r.e.id}" data-k="revenue"></td>
      <td class="num"><input class="inline-input" style="max-width:110px;text-align:right" type="number" placeholder="from books" value="${esc(r.c.expenses ?? '')}" data-change="ctSet" data-id="${r.e.id}" data-k="expenses"></td>
      <td class="num"><input class="inline-input" style="max-width:90px;text-align:right" type="number" placeholder="0" value="${esc(r.c.adjust ?? '')}" data-change="ctSet" data-id="${r.e.id}" data-k="adjust"></td>
      <td class="num">${money(r.est.taxable, 'AED')}</td><td class="num">${money(r.est.tax, 'AED')}</td>
      <td>${r.est.sbr ? `<span class="badge green">SBR: AED 0</span>` : '<span class="badge">not eligible</span>'}</td><td>${r.est.due ? fmtDate(r.est.due) : '—'}</td></tr>`).join('')}</tbody></table></div>
    <p class="small muted" style="padding:8px 16px 12px;margin:0">Revenue and expenses come from Accounting journal entries for each entity; type figures to override. Adjustments cover non-deductible costs (add) or exempt income (subtract), as your adviser tells you.</p></div>` : '<div class="empty mt">Add your companies in Legal &amp; Entities to estimate their Corporate Tax.</div>'}
  <div class="card mt"><div class="card-head"><h3>Quick calculator</h3></div><div class="form" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr))">
    <div class="field"><label>Revenue (AED)</label><input type="number" id="ctq-rev" data-input="ctQuick" value="${esc(la(s).ctq?.rev ?? 1200000)}"></div>
    <div class="field"><label>Profit (AED)</label><input type="number" id="ctq-pro" data-input="ctQuick" value="${esc(la(s).ctq?.pro ?? 500000)}"></div></div>
    <div id="ctq-out" class="mt">${quickOut(num(la(s).ctq?.rev ?? 1200000), num(la(s).ctq?.pro ?? 500000))}</div></div>`;
}
const quickOut = (rev, pro) => { const e = L.ctEstimate({ revenue: rev, expenses: rev - pro, periodEnd: `${new Date().getFullYear()}-12-31` }); return `<div class="row" style="gap:16px;flex-wrap:wrap"><div><div class="small muted">Corporate Tax</div><b style="font-size:20px">${money(e.tax, 'AED')}</b></div><div><div class="small muted">With Small Business Relief</div><b style="font-size:20px">${e.sbr ? 'AED 0 (eligible)' : 'not eligible: revenue above AED 3m'}</b></div><div><div class="small muted">Effective rate on profit</div><b style="font-size:20px">${(e.effective * 100).toFixed(1)}%</b></div></div>`; };

// ---------------------------------------------------------------- connections and privacy
function connectTab(s) {
  const C = (title, status, tone, text, action = '') => `<div class="card"><div class="card-head"><h3>${title}</h3><div class="right"><span class="badge ${tone}">${status}</span></div></div><p class="small" style="margin:0">${text}</p>${action ? `<div class="mt">${action}</div>` : ''}</div>`;
  return `<div class="grid g3">
    ${C('Bank statements', 'Working', 'green', 'Import CSV statements on the Spending tab. Duplicates are skipped, so overlapping downloads are safe.', '<a class="btn sm" href="#/life/spending">Open Spending</a>')}
    ${C('Calendar', 'Working', 'green', 'Download renewals as a calendar file for Outlook, Google or Apple Calendar, with a reminder 7 days before each date.', `<button class="btn sm" data-act="ics">${icon('download')} Calendar file</button>`)}
    ${C('WhatsApp', 'Click to send', 'gold', 'Reminders and the renewal digest open WhatsApp with the message written; you pick the chat and tap send. A two-way WhatsApp bot (“what expires this month?”) needs the Life Admin OS backend running on a server with a WhatsApp Business number.', `<div class="field" style="max-width:260px"><label>Send reminders to (optional)</label><input class="inline-input" placeholder="+971 5x xxx xxxx" value="${esc(la(s).whatsapp || '')}" data-change="waNumber"></div>`)}
    ${C('Email and OneDrive (Microsoft 365)', 'Waiting', '', 'Planned once your connector is set up on your laptop: find documents and invoices in email and OneDrive, propose each one by name, and add it to the register only after you say yes.')}
    ${C('Live bank feed', 'Needs a server', '', 'Bank aggregators issue secret keys that cannot live in a public web app. It belongs in the Life Admin OS backend (Azure), which then hands the app read-only data.')}
    ${C('Reading documents (OCR)', 'Later', '', 'Pulling expiry dates out of scanned documents needs a document-intelligence service on the backend. Until then, type the expiry once; the app does the rest.')}
  </div>
  <div class="card mt"><div class="card-head"><h3>Privacy and your data</h3></div>
    <div class="grid g2"><div class="small">
      <p style="margin-top:0"><b>Where it lives.</b> In this browser, and in your private vault repository only inside the encrypted vault file. The app's own code is public; your data never is.</p>
      <p><b>What never goes in.</b> Document scans, full passport, ID, card or account numbers, and passwords. Keep scans in OneDrive and store a link; keep at most the last four characters of a reference.</p>
      <p style="margin-bottom:0"><b>Retention.</b> Keep tax and accounting records 7 years (UAE). Everything else is yours to export or erase at any time.</p></div>
      <div><div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sm" data-act="exportLife">${icon('download')} Export Life Admin data</button><button class="btn sm danger" data-act="eraseTxns">${icon('trash')} Erase all transactions</button><button class="btn sm danger" data-act="eraseDocs">${icon('trash')} Erase all documents</button></div>
      <p class="small muted">Erasing here removes it from this browser; the next vault sync removes it from the encrypted copy. Full backup and reset are in <a href="#/settings">Settings &amp; Sync</a>.</p></div></div></div>
  <p class="small muted mt">The Life Admin OS backend (multi-user, Microsoft sign-in, Postgres, Azure) is a separate track. When it is deployed, this page is where its live connections will plug in.</p>`;
}

// ---------------------------------------------------------------- imports
function importTransactions(txns, { account, ccy }) {
  const s = store.get(), seen = new Set((s.transactions || []).map(L.txnKey)), rules = la(s).rules || [];
  let added = 0, dup = 0;
  store.update((st) => {
    for (const t of txns) { const k = L.txnKey({ ...t, account }); if (seen.has(k)) { dup++; continue; } seen.add(k); st.transactions.push({ id: uid('tx'), ...t, account, ccy, category: L.categorize(t, rules), source: 'csv' }); added++; }
  });
  return { added, dup };
}

export default {
  title: 'Life Admin',
  render(s, params) {
    tab = params[0] || 'renewals';
    const n = lifeCount(s);
    const body = tab === 'spending' ? spendingTab(s) : tab === 'subscriptions' ? subsTab(s) : tab === 'assets' ? assetsTab(s) : tab === 'tax' ? taxTab(s) : tab === 'connect' ? connectTab(s) : renewalsTab(s);
    return `<div class="page-head"><div><div class="eyebrow">Wealth</div><h1>Life Admin</h1><p>Documents and renewals, where the money goes, subscriptions, physical assets and tax: the everyday admin behind the empire, in one place.</p></div></div>
      ${tabsHTML([['renewals', `Documents${n ? ` · ${n}` : ''}`], ['spending', 'Spending'], ['subscriptions', 'Subscriptions'], ['assets', 'Assets'], ['tax', 'Tax'], ['connect', 'Connections & privacy']], tab)}${body}`;
  },
  actions: {
    ...crudActions,
    tab(el) { location.hash = `#/life/${el.dataset.tab}`; },
    docCheck(el) { store.update((s) => { const d = s.documents.find((x) => x.id === el.dataset.id); d.checks ||= {}; if (el.checked) d.checks[el.dataset.i] = today(); else delete d.checks[el.dataset.i]; if (Object.keys(d.checks).length && d.status === 'Current') d.status = 'Renewing'; }); },
    renewed(el) {
      const d = store.byId('documents', el.dataset.id);
      openForm({ title: `Renewed: ${d.title}`, fields: [{ k: 'expiry', label: 'New expiry date', type: 'date', required: true }, { k: 'issued', label: 'Issued', type: 'date', default: today() }, { k: 'location', label: 'Where the new file lives', default: d.location || '' }],
        onSave: (v) => { if (v.expiry <= (d.expiry || '')) { toast('The new expiry should be after the old one', 'error'); return false; } store.update((s) => { const x = s.documents.find((y) => y.id === d.id); x.history = [...(x.history || []), { expiry: x.expiry, issued: x.issued, replaced: today() }]; Object.assign(x, v, { checks: {}, status: 'Current', stale: false }); }); toast('Renewed: next reminder set', 'ok'); } });
    },
    ics() { download('renewals.ics', L.renewalsICS(store.get()), 'text/calendar'); toast('Calendar file downloaded: open it to add the dates', 'ok'); },
    waDigest() { window.open(L.whatsappLink(L.renewalDigest(store.get()), la(store.get()).whatsapp), '_blank', 'noopener'); },
    copyDigest() { copyText(L.renewalDigest(store.get())); toast('Digest copied', 'ok'); },
    waNumber(el) { store.update((s) => { s.settings.lifeAdmin.whatsapp = el.value.trim(); }, { render: false }); toast('Saved', 'ok'); },
    expectedAdd() {
      openForm({ title: 'Expected document', fields: [{ k: 'title', label: 'Document', type: 'select', options: [...L.EXPECTED_SUGGESTIONS.map(([t]) => t), 'Other…'] }, { k: 'other', label: 'If other, its name' }, { k: 'country', label: 'Country', placeholder: 'UAE' }],
        onSave: (v) => { const title = v.title === 'Other…' ? v.other : v.title; if (!title) { toast('Name the document', 'error'); return false; } const cat = (L.EXPECTED_SUGGESTIONS.find(([t]) => t === title) || [])[1] || 'Other'; store.update((s) => { s.settings.lifeAdmin.expected = [...(s.settings.lifeAdmin.expected || []), { title, country: v.country, category: cat }]; }); } });
    },
    expectedDel(el) { store.update((s) => { s.settings.lifeAdmin.expected.splice(+el.dataset.i, 1); }); },
    expectedToDoc(el) { const e = la(store.get()).expected[+el.dataset.i]; crudActions.crudNew({ dataset: { coll: 'documents', defaults: JSON.stringify({ title: e.title, country: e.country, category: e.category, tracked: true, status: 'Current' }) } }); },
    async importTracker(el) {
      const f = el.files[0]; el.value = ''; if (!f) return;
      const rows = L.parseCSV(await f.text()); if (rows.length < 2) { toast('No rows found in that file', 'error'); return; }
      const hi = rows.findIndex((r) => r.some((c) => /expir/i.test(c))); if (hi < 0) { toast('Could not find an "Expiry" column. Export the Renewal Tracker sheet as CSV', 'error'); return; }
      const h = rows[hi].map((x) => x.toLowerCase()), col = (...k) => h.findIndex((x) => k.some((y) => x.includes(y)));
      const ci = { title: col('document', 'item', 'name', 'file'), cat: col('category'), country: col('country'), exp: col('expir'), notes: col('note'), holder: col('holder', 'owner', 'whose') };
      if (ci.title < 0) ci.title = 0;
      const docs = rows.slice(hi + 1).map((r) => ({ title: r[ci.title], category: L.DOC_CATEGORIES.find((c) => c.toLowerCase().startsWith(String(r[ci.cat] || '').toLowerCase().slice(0, 5))) || (/passport|id|birth/i.test(r[ci.title]) ? 'Identity' : /visa|permit|residen|emirates id|contract/i.test(r[ci.title]) ? 'Residency & work' : /licen/i.test(r[ci.title]) ? 'Driving' : /insur/i.test(r[ci.title]) ? 'Insurance' : 'Other'), country: ci.country >= 0 ? r[ci.country] : '', expiry: L.parseDate(r[ci.exp], la(store.get()).dayFirst !== false), notes: ci.notes >= 0 ? r[ci.notes] : '', holder: ci.holder >= 0 ? r[ci.holder] : '' })).filter((d) => d.title);
      if (!docs.length) { toast('No documents found under the header row', 'error'); return; }
      const existing = new Set(store.get().documents.map((d) => `${d.title}|${d.expiry}`.toLowerCase()));
      const fresh = docs.filter((d) => !existing.has(`${d.title}|${d.expiry}`.toLowerCase()));
      if (!(await confirmBox(`Import ${fresh.length} document${fresh.length === 1 ? '' : 's'} (${docs.length - fresh.length} already here)? ${docs.filter((d) => !d.expiry).length} have no readable expiry date and will show "add date".`, 'Import'))) return;
      store.update((s) => { for (const d of fresh) s.documents.push({ id: uid('doc'), ...d, expiry: d.expiry || '', tracked: true, status: 'Current', checks: {} }); });
      toast(`Imported ${fresh.length} documents`, 'ok');
    },
    async importBank(el) {
      const f = el.files[0]; el.value = ''; if (!f) return;
      const rows = L.parseCSV(await f.text());
      const hi = rows.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /amount|debit|credit|withdraw|deposit/i.test(c)));
      if (hi < 0) { toast('Could not find a header row with Date and Amount (or Debit/Credit)', 'error'); return; }
      const header = rows[hi], data = rows.slice(hi + 1), g = L.guessColumns(header);
      pending = { header, data };
      const opts = [{ v: '-1', l: '— none —' }, ...header.map((h, i) => ({ v: String(i), l: h || `Column ${i + 1}` }))];
      const fields = [
        { k: 'account', label: 'Account name', required: true, placeholder: 'ENBD current', default: f.name.replace(/\.[^.]+$/, '').slice(0, 30) },
        { k: 'ccy', label: 'Currency', type: 'select', options: store.currencies(), default: B() },
        { k: 'date', label: 'Date column', type: 'select', options: opts, default: String(g.date) },
        { k: 'description', label: 'Description column', type: 'select', options: opts, default: String(g.description) },
        { k: 'amount', label: 'Amount column (signed)', type: 'select', options: opts, default: String(g.amount) },
        { k: 'debit', label: 'Or: debit column', type: 'select', options: opts, default: String(g.amount >= 0 ? -1 : g.debit) },
        { k: 'credit', label: 'And: credit column', type: 'select', options: opts, default: String(g.amount >= 0 ? -1 : g.credit) },
        { k: 'dayFirst', label: 'Dates', type: 'select', options: [{ v: '1', l: 'Day first (31/12/2026)' }, { v: '0', l: 'Month first (12/31/2026)' }], default: la(store.get()).dayFirst === false ? '0' : '1' },
        { k: 'flip', label: 'Amounts', type: 'checkbox', text: 'Spending appears as positive numbers in the amount column' },
      ];
      const prev = data.slice(0, 3).map((r) => `<tr>${r.map((c) => `<td class="small">${esc(c)}</td>`).join('')}</tr>`).join('');
      openForm({ title: `Import ${data.length} rows`, wide: true, fields, saveLabel: 'Import',
        intro: `<div class="table-wrap" style="margin-bottom:12px"><table><thead><tr>${header.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${prev}</tbody></table></div>`,
        onSave: (v) => {
          const map = { date: +v.date, description: +v.description, amount: +v.amount, debit: +v.debit, credit: +v.credit };
          if (map.date < 0 || (map.amount < 0 && map.debit < 0 && map.credit < 0)) { toast('Pick the date column and an amount (or debit and credit) column', 'error'); return false; }
          const { txns, skipped } = L.rowsToTransactions(pending.data, map, { dayFirst: v.dayFirst !== '0', flip: !!v.flip, ccy: v.ccy });
          if (!txns.length) { toast('No rows could be read with those columns', 'error'); return false; }
          store.update((s) => { s.settings.lifeAdmin.dayFirst = v.dayFirst !== '0'; }, { render: false });
          const r = importTransactions(txns, { account: v.account, ccy: v.ccy });
          month = txns.map((t) => t.date.slice(0, 7)).sort().pop();
          pending = null;
          toast(`Imported ${r.added} transactions${r.dup ? `, ${r.dup} duplicates skipped` : ''}${skipped ? `, ${skipped} rows unreadable` : ''}`, 'ok');
          if (location.hash !== '#/life/spending') location.hash = '#/life/spending';
        } });
    },
    month(el) { month = el.value; store.update(() => {}); },
    async setCat(el) {
      const t = store.byId('transactions', el.dataset.id), cat = el.value;
      store.update((s) => { s.transactions.find((x) => x.id === t.id).category = cat; }, { render: false });
      const key = String(t.description || '').toLowerCase().replace(/\d{3,}/g, '').replace(/[^a-z& ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 2).join(' ');
      if (key.length >= 3 && (await confirmBox(`Always put “${key}” in ${cat}? Applies to existing and future transactions.`, 'Remember'))) {
        store.update((s) => { const rules = (s.settings.lifeAdmin.rules ||= []).filter((r) => r.match !== key); rules.unshift({ match: key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), category: cat }); s.settings.lifeAdmin.rules = rules; for (const x of s.transactions) if (new RegExp(rules[0].match, 'i').test(x.description || '')) x.category = cat; });
        toast('Rule saved', 'ok');
      } else store.update(() => {});
    },
    rulesEdit() {
      const rules = la(store.get()).rules || [];
      openForm({ title: 'Category rules', fields: [{ k: 'text', label: 'One rule per line: keyword = Category', type: 'textarea', default: rules.map((r) => `${r.match} = ${r.category}`).join('\n'), hint: `Your rules run before the built-in ones. Categories: ${[...L.SPEND_CATEGORIES, ...L.INCOME_CATEGORIES].join(', ')}` }, { k: 'reapply', label: 'Apply', type: 'checkbox', text: 'Re-categorise every transaction now', default: true }],
        onSave: (v) => { const next = String(v.text || '').split('\n').map((l) => l.split('=')).filter((p) => p.length === 2 && p[0].trim() && p[1].trim()).map(([m, c]) => ({ match: m.trim(), category: c.trim() })); store.update((s) => { s.settings.lifeAdmin.rules = next; if (v.reapply) for (const t of s.transactions) t.category = L.categorize(t, next); }); toast('Rules saved', 'ok'); } });
    },
    async clearMonth() { if (await confirmBox(`Remove all transactions in ${month}?`, 'Remove')) store.update((s) => { s.transactions = s.transactions.filter((t) => t.date.slice(0, 7) !== month); }); },
    trackSub(el) {
      store.update((s) => { s.recurring.push({ id: uid('rc'), name: el.dataset.name, direction: 'out', amount: +el.dataset.amt, ccy: el.dataset.ccy, frequency: 'Monthly', category: 'Subscription', start: today(), match: el.dataset.key, entity: 'Personal' }); });
      toast('Tracked as a subscription: check the name and frequency on the Subscriptions tab', 'ok');
    },
    acceptPrice(el) {
      store.update((s) => { const r = s.recurring.find((x) => x.id === el.dataset.id); const c = L.subscriptionCheck(r, s.transactions); r.priceHistory = [...(r.priceHistory || []), { date: c.last.date, from: num(r.amount), to: c.charged }]; r.amount = c.charged; });
      toast('Price updated and logged', 'ok');
    },
    cancelSub(el) { store.update((s) => { s.recurring.find((x) => x.id === el.dataset.id).end = today(); }); toast('Marked cancelled from today', 'ok'); },
    taxYear(el) { store.update((s) => { s.settings.lifeAdmin.taxYear = Math.round(num(el.value)) || new Date().getFullYear(); }); },
    ctSet(el) { store.update((s) => { const ct = (s.settings.lifeAdmin.ct ||= {}); const e = (ct[el.dataset.id] ||= {}); if (el.value === '') delete e[el.dataset.k]; else e[el.dataset.k] = el.dataset.k === 'yearEnd' ? el.value.trim() : num(el.value); }); },
    ctQuick() { const rev = num(document.getElementById('ctq-rev').value), pro = num(document.getElementById('ctq-pro').value); document.getElementById('ctq-out').innerHTML = quickOut(rev, pro); store.update((s) => { s.settings.lifeAdmin.ctq = { rev, pro }; }, { render: false }); },
    exportLife() { const s = store.get(); download(`life-admin-${today()}.json`, JSON.stringify({ exported: new Date().toISOString(), documents: s.documents, transactions: s.transactions, subscriptions: s.recurring.filter(L.isSub), assets: s.others.filter((o) => o.kind === 'asset'), settings: s.settings.lifeAdmin }, null, 2), 'application/json'); },
    async eraseTxns() { if (await confirmBox(`Erase all ${store.get().transactions.length} transactions? This cannot be undone.`, 'Erase')) { store.update((s) => { s.transactions = []; }); toast('Transactions erased', 'ok'); } },
    async eraseDocs() { if (await confirmBox(`Erase all ${store.get().documents.length} documents from the register? This cannot be undone.`, 'Erase')) { store.update((s) => { s.documents = []; s.settings.lifeAdmin.expected = []; }); toast('Documents erased', 'ok'); } },
  },
};
