// office.js — the console inside each walk-in studio. Missions, decisions and lessons for that office, completed in the
// room. Every action writes to the app's real data (tasks, venture stages, business plans, assumptions, the decision
// journal, compliance, the research queue, net-worth snapshots), so progress in the game is progress in the business.
// XP is never self-reported: it comes from the events those records produce (see empire-game.js).
import * as store from './store.js';
import * as K from './knowledge.js';
import { esc, today, uid, fmtDate } from './ui.js';
import * as GW from './game-world.js';
import { FLOW, readiness, nextStage } from './gates.js';

/** One check question per lesson: [question, options, index of the right answer]. Answer it right to learn the lesson. */
export const QUIZ = {
  'hq.bets': ['Which assumption should you test first?', ['The riskiest one, with the cheapest possible test', 'The easiest one to prove', 'The one you are most sure of'], 0],
  'hq.onepage': ['When is a plan ready for more detail?', ['When it has a full financial model', 'When the one-page version survives conversations with real customers', 'When the brand is designed'], 1],
  'hq.gates': ['When should capital move a venture to its next stage?', ['At the start of each quarter', 'When you feel confident about it', 'When the evidence for that stage is in'], 2],
  'wiki.tiers': ['A service provider’s own website quotes its success rate. How should you treat it?', ['As a lead to verify against primary sources', 'As a fact', 'As worthless'], 0],
  'wiki.date': ['Why does every figure in the wiki carry a date?', ['It looks more professional', 'Fees, prices and laws change, so undated figures go stale without anyone noticing', 'Dates are required by law'], 1],
  'wiki.compound': ['You find new information on a topic the wiki already covers. What do you do?', ['Write a new article', 'Keep it in a separate note', 'Update the existing article'], 2],
  'claude.decision': ['Which request gets the most useful research?', ['“Should DCS Golf source leather from Italy or Pakistan for the first 50 bags?”', '“Tell me about leather.”', '“What is the leather industry like?”'], 0],
  'claude.approve': ['How should you handle the research Claude proposes?', ['Approve everything automatically', 'A short weekly review that keeps the queue on your real priorities', 'Only look when the queue is empty'], 1],
  'claude.bottom': ['Before acting on a number in an article, what do you check?', ['Its word count', 'Who asked the question', 'Its confidence label and the tier of its source'], 2],
  'math.ev': ['Option A pays AED 1,000 for certain. Option B has a 20% chance of AED 10,000 and otherwise nothing. Which has the higher expected value?', ['Option B: AED 2,000', 'Option A: AED 1,000', 'They are equal'], 0],
  'math.journal': ['Why write a decision down before you know the outcome?', ['It is a legal requirement', 'So you do not judge a good decision by a bad outcome later', 'To share it with others'], 1],
  'math.sens': ['Which input deserves research before you commit?', ['The largest number in the model', 'The one that is easiest to look up', 'The one that turns a yes into a no'], 2],
  'legal.entity': ['Who should sign the warehouse lease for a new venture?', ['The company that will carry the business', 'You personally, and move it across later', 'Whoever has the best credit'], 0],
  'legal.diary': ['Where does a licence renewal date belong?', ['In your memory', 'In the compliance list, with its due date', 'In an email folder'], 1],
  'legal.exit': ['What do you read first in a contract?', ['The price', 'The signature page', 'How it ends: notice, termination and who owns what afterwards'], 2],
  'treasury.tiers': ['Which cash tier funds a new venture?', ['Strategic', 'Reserve', 'Operating'], 0],
  'treasury.runway': ['Liquid cash is AED 120,000 and monthly outgoings are AED 30,000. What is the runway, and what follows?', ['12 months, so commit freely', 'Four months: new commitments should wait', 'Six months exactly'], 1],
  'treasury.fx': ['A supplier quotes in euros, payable in 60 days. What is the risk?', ['None: the dirham is pegged to the euro', 'Only the bank’s fee', 'The euro can move against the dirham before you pay'], 2],
  'finance.double': ['Why does double-entry bookkeeping catch errors?', ['Every transaction records both sides, so the books must balance', 'It doubles every amount', 'It needs two people to sign'], 0],
  'finance.separate': ['Why keep separate books for each entity?', ['Banks insist on it', 'Mixing money hides whether a venture works and complicates tax', 'It saves time'], 1],
  'finance.cash': ['A profitable month emptied the bank account. The most likely cause?', ['The ledger is wrong', 'Profit always equals cash', 'Stock paid for upfront, or customers paying late'], 2],
  'investments.fees': ['Why does a 1% yearly fee matter so much over the long run?', ['It compounds against you every year', 'It is charged only once', 'It is tax-deductible'], 0],
  'investments.diversify': ['Which of these is real diversification?', ['Ten technology shares', 'Assets that respond differently to the same news', 'Two funds tracking the same index'], 1],
  'investments.thesis': ['What do you write down before buying an investment?', ['Only the target profit', 'Nothing: follow the momentum', 'Why, what would prove you wrong, and when you would sell'], 2],
  'property.yield': ['How should you compare two rental properties?', ['On net yield, after service charges, maintenance, vacancy and fees', 'On gross yield', 'On price per square foot alone'], 0],
  'property.demand': ['What mostly drives a property’s rent and resale value?', ['The kitchen finish', 'Demand in the area: transport, schools, jobs and new supply', 'The developer’s brochure'], 1],
  'property.vacancy': ['A plan only works at 100% occupancy. It is…', ['Conservative', 'Ideal', 'Fragile: model empty months and repairs'], 2],
  'procure.landed': ['Quote A is AED 40 a unit plus 25% for freight, duty and handling. Quote B is AED 47 delivered. Which is cheaper landed?', ['Quote B: A lands at AED 50', 'Quote A', 'They cost the same'], 0],
  'procure.three': ['Why send the same written specification to three suppliers?', ['Three quotes are a legal minimum', 'Different specifications make quotes impossible to compare', 'To keep suppliers guessing'], 1],
  'procure.deposit': ['What is the safest payment structure for a first order?', ['Everything upfront for a discount', 'Pay after you have sold the goods', 'A small deposit, with the balance after an independent inspection'], 2],
  'commerce.seller': ['On Amazon, who must be the seller of record for your private-label product?', ['Your company', 'The factory', 'The freight forwarder'], 0],
  'commerce.maths': ['A product lands at AED 20. Roughly what price does it need to pay after Amazon fees and ads?', ['About AED 25', 'About AED 60, three times landed cost', 'About AED 30'], 1],
  'commerce.fail': ['How should you treat each product launch?', ['As an all-in commitment', 'As a guaranteed win if well researched', 'As a small, killable bet, with cash kept for several attempts'], 2],
};

/** Console state that survives re-renders (the room is rebuilt if the page redraws). */
export const ui = { tab: 'missions', open: true, wrong: {}, open2: {} };

const DAY = 864e5;
const daysSince = (d) => (d ? Math.floor((Date.now() - new Date(`${String(d).slice(0, 10)}T00:00:00`)) / DAY) : Infinity);
const addMonths = (d, n) => { const x = new Date(`${d}T00:00:00`); const day = x.getDate(); x.setMonth(x.getMonth() + n); if (x.getDate() < day) x.setDate(0); return x.toISOString().slice(0, 10); };
const STEP = { Monthly: 1, Quarterly: 3, Annual: 12 };

// ---------------------------------------------------------------- decisions: real choices that move the business
export function decisionsFor(k, s) {
  const out = [], live = (s.ventures || []).filter((v) => v.stage !== 'Parked'), skipped = ui.skipped || new Set();
  const add = (c) => { if (!skipped.has(c.id)) out.push(c); };
  if (k === 'hq') {
    // One decision per venture at a time, the most important first: advance, then test results, then the plan, then stalls.
    for (const v of live) {
      const before = out.length, one = (c) => { if (out.length === before) add(c); };
      const r = readiness(v), nx = nextStage(v.stage);
      if (nx && r.pct >= 1) one({ id: `adv.${v.id}`, kicker: `${v.name} · ${v.stage}`, title: `Every gate for ${nx} is met. Advance ${v.name}?`, body: 'Capital and effort move up a floor only on evidence. The evidence is in.', xp: 100 * (FLOW.indexOf(nx) + 1), options: [{ op: 'advance', id: v.id, label: `Advance to ${nx}`, primary: true }, { op: 'skip', id: `adv.${v.id}`, label: 'Not yet' }] });
      const as = (v.assumptions || []).filter((a) => !a.status || a.status === 'Untested').sort((a, b) => (b.risk || 0) - (a.risk || 0))[0];
      if (as) one({ id: `as.${v.id}.${as.id}`, kicker: `${v.name} · riskiest assumption`, title: as.text, body: as.test ? `Cheapest test: ${as.test}` : 'What did you see when you tested it?', xp: 30, input: { kind: 'text', placeholder: 'Evidence: what happened, with numbers' },
        options: [{ op: 'assume', id: v.id, a: as.id, status: 'Validated', label: 'It held up', primary: true }, { op: 'assume', id: v.id, a: as.id, status: 'Invalidated', label: 'It was wrong' }, { op: 'skip', id: `as.${v.id}.${as.id}`, label: 'Still testing' }] });
      const sec = GW.PLAN.find(([key]) => ((v.plan || {})[key]?.text || '').trim().length < 20);
      if (sec) one({ id: `plan.${v.id}.${sec[0]}`, kicker: `${v.name} · business plan ${GW.planProgress(v).done + 1}/${GW.PLAN.length}`, title: sec[1], body: sec[2], xp: GW.PLAN_XP, input: { kind: 'textarea', placeholder: 'Be specific: names, numbers, dates.', value: (v.plan || {})[sec[0]]?.text || '' },
        options: [{ op: 'plan', id: v.id, key: sec[0], label: 'Save this section', primary: true }, { op: 'skip', id: `plan.${v.id}.${sec[0]}`, label: 'Later' }] });
      const stale = daysSince(v.updated);
      if (stale > 21 && stale < Infinity) one({ id: `stale.${v.id}`, kicker: `${v.name} · untouched ${stale} days`, title: `Move ${v.name} forward, or park it?`, body: 'Parking a venture that has stalled is discipline, not failure. It rests in the seed vault until you revive it.', xp: 20,
        options: [{ op: 'park', id: v.id, label: 'Park it' }, { op: 'touch', id: v.id, label: 'Keep it: I am on it', primary: true }] });
    }
  }
  if (k === 'claude') for (const q of (s.queue || []).filter((x) => x.status === 'proposed').slice(0, 6)) add({ id: `q.${q.id}`, kicker: `Proposed research · ${q.domain || 'General'}`, title: q.title, body: (q.question || '').slice(0, 220), options: [{ op: 'queue', id: q.id, status: 'queued', label: 'Approve', primary: true }, { op: 'queue', id: q.id, status: 'rejected', label: 'Reject' }] });
  if (k === 'math') {
    for (const d of (s.decisions || []).filter((x) => (!x.outcome || x.outcome === 'Pending') && x.reviewDate && x.reviewDate <= today()).slice(0, 4))
      add({ id: `rev.${d.id}`, kicker: `Decision review · logged ${fmtDate(d.date)}`, title: `How did “${d.title}” turn out?`, body: `${d.choice ? `You chose: ${d.choice}. ` : ''}${d.probability ? `You gave it ${d.probability}%.` : ''}`, xp: 40, input: { kind: 'text', placeholder: 'The lesson, in one line' },
        options: [{ op: 'review', id: d.id, outcome: 'Success', label: 'It worked', primary: true }, { op: 'review', id: d.id, outcome: 'Failure', label: 'It did not' }] });
    add({ id: 'newdecision', kicker: 'Decision journal', title: 'Log a decision you are making', body: 'Write it before you know the outcome. The console works out the expected value from your numbers.', xp: 25, form: 'decision', options: [{ op: 'decide', label: 'Log the decision', primary: true }] });
  }
  if (k === 'treasury' && (s.cash || []).length) {
    const last = (s.snapshots || []).map((x) => x.date).sort().pop();
    if (daysSince(last) > 25) add({ id: 'snap', kicker: 'Net worth', title: last ? `Last snapshot ${fmtDate(last)}. Record this month’s?` : 'Record your first net-worth snapshot?', body: 'A monthly snapshot is how the empire sees its own growth.', xp: 20, options: [{ op: 'snapshot', label: 'Record snapshot', primary: true }] });
  }
  if (k === 'legal') {
    const open = (s.compliance || []).filter((c) => c.status !== 'Done').sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')));
    for (const c of open.slice(0, 5)) {
      if (!c.due) add({ id: `due.${c.id}`, kicker: 'Compliance · no due date', title: c.title, body: 'An obligation without a date is one you will miss.', input: { kind: 'date' }, options: [{ op: 'due', id: c.id, label: 'Set the date', primary: true }] });
      else add({ id: `cmp.${c.id}`, kicker: `Compliance · due ${fmtDate(c.due)}`, title: c.title, body: c.recurrence && STEP[c.recurrence] ? `Recurs ${c.recurrence.toLowerCase()}: marking it done moves the due date forward.` : 'Mark it done once it is filed or renewed.', xp: 30, options: [{ op: 'comply', id: c.id, label: 'Done', primary: true }, { op: 'skip', id: `cmp.${c.id}`, label: 'Not yet' }] });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the console
const bar = (p, c) => `<div class="oc-bar"><i style="width:${Math.round(Math.max(0, Math.min(1, p)) * 100)}%;background:${c}"></i></div>`;

/** deps: { sc, stat, tasks, accent, articles, level } */
export function consoleHTML(k, deps) {
  const W = GW.WORKSHOPS[k], s = store.get(), learned = s.settings?.game?.learned || {};
  const lessons = W.lessons.map(([id, title, text]) => ({ id, key: `${k}.${id}`, title, text, done: !!learned[`${k}.${id}`] }));
  const mastery = lessons.filter((l) => l.done).length / Math.max(1, lessons.length);
  const decisions = decisionsFor(k, s), tasks = deps.tasks, open = tasks.filter((x) => !x.done), needs = deps.stat.needs || [];
  const tab = (id, label, n) => `<button class="oc-tab ${ui.tab === id ? 'on' : ''}" data-act="oc" data-op="tab" data-tab="${id}">${label}${n ? `<span>${n}</span>` : ''}</button>`;
  const lv = deps.level;
  let body = '';
  if (ui.tab === 'missions') {
    body = `${needs.length ? `<h5>Needs you</h5>${needs.slice(0, 6).map((n) => `<div class="oc-need sev${n.sev}"><span class="dot"></span><span class="grow">${esc(n.text)}</span>${n.xp ? `<em>+${n.xp}</em>` : ''}${n.href && n.href !== '#/engine' ? `<a class="oc-mini" href="${esc(n.href)}" title="Opens in the app">Open</a>` : ''}</div>`).join('')}` : ''}
      <h5>Missions here <small>+10 XP each</small></h5>
      <div class="oc-add"><input class="oc-in" id="oc-new" placeholder="New mission for this office…" maxlength="160"><input class="oc-in oc-date" id="oc-new-due" type="date" aria-label="Due date"><button class="btn sm primary" data-act="oc" data-op="addTask">Add</button></div>
      ${tasks.length ? tasks.slice(0, 14).map((x) => `<label class="oc-task ${x.done ? 'done' : ''}"><input type="checkbox" ${x.done ? 'checked' : ''} data-act="oc" data-op="taskDone" data-id="${esc(x.id)}" data-src="${esc(x.src)}"><span class="grow">${esc(x.text)}<small>${x.vname ? `${esc(x.vname)} · ` : ''}${x.due ? `due ${fmtDate(x.due)}` : 'no date'}</small></span></label>`).join('') : '<p class="oc-empty">No missions yet. Add the next concrete step for this office.</p>'}`;
  } else if (ui.tab === 'decide') {
    body = decisions.length ? decisions.map((c) => `<div class="oc-card" data-card="${esc(c.id)}"><div class="oc-kick">${esc(c.kicker)}${c.xp ? `<em>+${c.xp} XP</em>` : ''}</div><b>${esc(c.title)}</b>${c.body ? `<p>${esc(c.body)}</p>` : ''}
        ${c.input ? (c.input.kind === 'textarea' ? `<textarea class="oc-in" rows="3" placeholder="${esc(c.input.placeholder || '')}">${esc(c.input.value || '')}</textarea>` : `<input class="oc-in" type="${c.input.kind}" placeholder="${esc(c.input.placeholder || '')}">`) : ''}
        ${c.form === 'decision' ? `<input class="oc-in" data-f="title" placeholder="The decision, e.g. Order 50 bags from the Pakistan tannery?"><input class="oc-in" data-f="choice" placeholder="What you chose"><div class="oc-row"><label>Chance it works<input class="oc-in" data-f="p" type="number" min="0" max="100" placeholder="%"></label><label>If it works (AED)<input class="oc-in" data-f="up" type="number" placeholder="gain"></label><label>If it fails (AED)<input class="oc-in" data-f="down" type="number" placeholder="loss, e.g. -5000"></label></div><label class="oc-lbl">Review on<input class="oc-in" data-f="review" type="date"></label>` : ''}
        <div class="oc-opts">${c.options.map((o) => `<button class="btn sm ${o.primary ? 'primary' : ''}" data-act="oc" data-op="${o.op}" data-card="${esc(c.id)}"${Object.entries(o).filter(([key]) => !['op', 'label', 'primary'].includes(key)).map(([key, v]) => ` data-${key}="${esc(v)}"`).join('')}>${esc(o.label)}</button>`).join('')}</div></div>`).join('')
      : `<p class="oc-empty">No decisions waiting in this office. ${k === 'hq' ? 'Plant a venture to start making them.' : 'Missions and lessons are the way forward here.'}</p>`;
    const gates = (deps.sc?.ventures || []).flatMap((x) => (x.ready?.gates || []).filter((g) => g.module === k && !g.ok).map((g) => ({ x, g })));
    if (gates.length) body += `<h5>Gates this office can open</h5>${gates.slice(0, 5).map(({ x, g }) => `<div class="oc-need sev1"><span class="dot"></span><span class="grow"><b>${esc(x.v.name)}</b>: ${esc(g.label)}</span><a class="oc-mini" href="${esc(g.href)}">Open</a></div>`).join('')}`;
  } else {
    body = lessons.map((l) => {
      const q = QUIZ[l.key], wrong = ui.wrong[l.key];
      return `<div class="oc-card ${l.done ? 'done' : ''}"><div class="oc-kick">${l.done ? `Learned ${fmtDate(learned[l.key])}` : 'Lesson'}${l.done ? '<em>✓</em>' : `<em>+${GW.LESSON_XP} XP</em>`}</div><b>${esc(l.title)}</b><p>${esc(l.text)}</p>
        ${!l.done && q ? `<div class="oc-quiz"><div class="oc-q">${esc(q[0])}</div>${q[1].map((opt, i) => `<button class="oc-ans ${wrong === i ? 'wrong' : ''}" data-act="oc" data-op="answer" data-key="${l.key}" data-i="${i}">${esc(opt)}</button>`).join('')}${wrong != null ? '<div class="oc-hint">Not quite. Re-read the lesson and try again.</div>' : ''}</div>` : ''}</div>`;
    }).join('') + (deps.articles?.length ? `<h5>From the wiki</h5>${deps.articles.slice(0, 4).map((a) => `<a class="oc-need sev0" href="#/wiki/${esc(a.slug)}"><span class="dot"></span><span class="grow">${esc(a.title)}</span></a>`).join('')}` : '');
  }
  return `<div class="oc-head" style="--acc:${deps.accent}"><div class="oc-title"><div class="oc-eyebrow">${k === 'hq' ? 'VENTURE HQ' : 'OFFICE CONSOLE'}</div><b>${esc(W.title.split(' · ')[0])}</b></div>
      <button class="oc-out" data-act="leaveStudio">Step outside</button><button class="oc-fold" data-act="oc" data-op="fold" aria-label="${ui.open ? 'Hide' : 'Show'} the console">${ui.open ? '▾' : '▴'}</button></div>
    ${ui.open ? `<div class="oc-stats"><div><small>Level ${lv.n} · ${esc(lv.title)}</small>${bar(lv.p, 'linear-gradient(90deg,#c9a54c,#ffe39a)')}</div><div><small>Office mastery ${Math.round(mastery * 100)}%</small>${bar(mastery, deps.accent)}</div></div>
    <div class="oc-tabs">${tab('missions', 'Missions', open.length + needs.length)}${tab('decide', 'Decisions', decisions.length)}${tab('learn', 'Learn', lessons.filter((l) => !l.done).length)}</div>
    <div class="oc-body">${body}</div>` : ''}`;
}

// ---------------------------------------------------------------- actions (write real data; never re-render the page)
const save = (fn) => store.update(fn, { render: false });
/** Returns { xp, msg } for the room to celebrate, or null. */
export function act(op, el, k) {
  const d = el.dataset, card = el.closest('.oc-card'), val = () => (card?.querySelector('.oc-in:not([data-f])')?.value || '').trim();
  const skip = (id) => { (ui.skipped ||= new Set()).add(id); };
  switch (op) {
    case 'tab': ui.tab = d.tab; return null;
    case 'fold': ui.open = !ui.open; return null;
    case 'skip': skip(d.id || d.card); return null;
    case 'addTask': {
      const box = el.closest('.oc-add'), text = box.querySelector('#oc-new').value.trim(), due = box.querySelector('#oc-new-due').value;
      if (!text) return null;
      save((s) => { (s.gameTasks ||= []).push({ id: uid('t'), text, due: due || '', done: false, doneOn: '', ws: k, created: today() }); });
      return { msg: 'Mission added' };
    }
    case 'taskDone': {
      const on = el.checked;
      save((s) => { const list = d.src === 'g' ? s.gameTasks : s.ventures.find((v) => v.id === d.src)?.tasks; const x = (list || []).find((y) => y.id === d.id); if (x) { x.done = on; x.doneOn = on ? today() : ''; } });
      return on ? { xp: 10, msg: 'Mission complete' } : null;
    }
    case 'answer': {
      const q = QUIZ[d.key], i = Number(d.i);
      if (!q) return null;
      if (i !== q[2]) { ui.wrong[d.key] = i; return { msg: 'Not quite', bad: true }; }
      delete ui.wrong[d.key];
      save((s) => { s.settings.game = { ...(s.settings.game || {}) }; s.settings.game.learned = { ...(s.settings.game.learned || {}), [d.key]: today() }; });
      return { xp: GW.LESSON_XP, msg: 'Lesson learned' };
    }
    case 'advance': {
      let to = null;
      save((s) => { const v = s.ventures.find((x) => x.id === d.id); const nx = v && nextStage(v.stage); if (!nx) return; (v.history ||= []).push({ date: today(), from: v.stage, to: nx }); v.stage = nx; v.updated = today(); to = nx; });
      return to ? { xp: 100 * (FLOW.indexOf(to) + 1), msg: `Rose to ${to}`, big: true } : null;
    }
    case 'park': save((s) => { const v = s.ventures.find((x) => x.id === d.id); if (!v) return; (v.history ||= []).push({ date: today(), from: v.stage, to: 'Parked' }); v.stage = 'Parked'; v.updated = today(); }); return { xp: 20, msg: 'Parked: discipline over sunk cost' };
    case 'touch': save((s) => { const v = s.ventures.find((x) => x.id === d.id); if (v) v.updated = today(); }); skip(d.card); return { msg: 'Back on it' };
    case 'assume': {
      const ev = val();
      save((s) => { const v = s.ventures.find((x) => x.id === d.id), a = v?.assumptions?.find((y) => y.id === d.a); if (!a) return; a.status = d.status; if (ev) a.evidence = ev; v.updated = today(); });
      return { xp: 30, msg: d.status === 'Validated' ? 'Assumption validated' : 'Assumption invalidated: you learned cheaply' };
    }
    case 'plan': {
      const text = card?.querySelector('textarea')?.value.trim() || '';
      if (text.length < 20) return { msg: 'Write at least a few specific sentences', bad: true };
      save((s) => { const v = s.ventures.find((x) => x.id === d.id); if (!v) return; v.plan = { ...(v.plan || {}), [d.key]: { text, on: today() } }; v.updated = today(); });
      return { xp: GW.PLAN_XP, msg: 'Plan section written' };
    }
    case 'queue': {
      save((s) => { const q = s.queue.find((x) => x.id === d.id); if (q) Object.assign(q, { status: d.status, updated: new Date().toISOString() }); });
      if (K.mode() === 'connected') K.syncQueue().catch(() => {});
      return { msg: d.status === 'queued' ? 'Approved: Claude picks it up on the next run' : 'Rejected' };
    }
    case 'review': {
      const lesson = val();
      save((s) => { const x = (s.decisions || []).find((y) => y.id === d.id); if (x) { x.outcome = d.outcome; if (lesson) x.lesson = lesson; } });
      return { xp: 40, msg: 'Decision reviewed' };
    }
    case 'decide': {
      const f = (n) => card.querySelector(`[data-f="${n}"]`)?.value.trim() || '';
      const title = f('title'); if (!title) return { msg: 'Name the decision first', bad: true };
      const p = Math.max(0, Math.min(100, Number(f('p')) || 0)), up = Number(f('up')) || 0, down = Number(f('down')) || 0;
      const expected = f('p') ? Math.round((p / 100) * up + (1 - p / 100) * down) : '';
      save((s) => { (s.decisions ||= []).push({ id: uid('d'), title, date: today(), reviewDate: f('review') || '', context: '', options: '', choice: f('choice'), probability: f('p') ? p : '', expected, killCriteria: '', outcome: 'Pending', lesson: '' }); });
      return { xp: 25, msg: expected !== '' ? `Logged. Expected value AED ${expected.toLocaleString()}` : 'Decision logged' };
    }
    case 'snapshot': {
      const w = store.wealth();
      save((s) => { const ym = today().slice(0, 7); s.snapshots = (s.snapshots || []).filter((x) => x.date.slice(0, 7) !== ym); s.snapshots.push({ date: today(), netWorth: Math.round(w.netWorth), liquid: Math.round(w.liquid), assets: Math.round(w.assets), liabilities: Math.round(w.liabilities) }); s.snapshots.sort((a, b) => a.date.localeCompare(b.date)); });
      return { xp: 20, msg: 'Snapshot recorded' };
    }
    case 'due': {
      const v = val(); if (!v) return { msg: 'Pick a date', bad: true };
      save((s) => { const c = (s.compliance || []).find((x) => x.id === d.id); if (c) c.due = v; });
      return { msg: 'Due date set' };
    }
    case 'comply': {
      save((s) => { const c = (s.compliance || []).find((x) => x.id === d.id); if (!c) return; c.lastDone = today(); const step = STEP[c.recurrence]; if (step && c.due) { c.due = addMonths(c.due, step); c.status = 'Open'; } else c.status = 'Done'; });
      return { xp: 30, msg: 'Obligation met' };
    }
    default: return null;
  }
}
