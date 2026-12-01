// De Castro OS — shell, router and event delegation.
import * as store from './store.js';
import { icon, esc, toast } from './ui.js';
import * as K from './knowledge.js';
import { personaHeader } from './personas.js';

import dashboard from './views/dashboard.js';
import ideas from './views/ideas.js';
import commerce from './views/commerce.js';
import procure, { procureCount } from './views/procure.js';
import ventures from './views/ventures.js';
import engine from './views/engine3d.js';
import wiki from './views/wiki.js';
import claude from './views/claude.js';
import finance from './views/finance.js';
import treasury from './views/treasury.js';
import property from './views/property.js';
import investments from './views/investments.js';
import legal from './views/legal.js';
import mathlab from './views/mathlab.js';
import settings from './views/settings.js';
import art from './views/art.js';
import dynasty, { dynastyCount } from './views/dynasty.js';
import life, { lifeCount } from './views/lifeadmin.js';

const ROUTES = { dashboard, ideas, commerce, procure, ventures, engine, art, wiki, claude, finance, treasury, property, investments, legal, dynasty, life, math: mathlab, settings };
const NAV = [
  ['Command', [['dashboard', 'Command Centre', 'dashboard']]],
  ['Build', [['ideas', 'Idea Scout', 'bulb'], ['ventures', 'Venture Engine', 'ventures'], ['commerce', 'Commerce Lab', 'cart'], ['procure', 'Procurement', 'box'], ['engine', 'Nature Farm', 'tower'], ['art', 'Art Studio', 'spark'], ['wiki', 'Knowledge Wiki', 'wiki'], ['claude', 'Claude Desk', 'claude']]],
  ['Wealth', [['treasury', 'Treasury', 'treasury'], ['life', 'Life Admin', 'file'], ['investments', 'Investments', 'investments'], ['property', 'Property', 'property'], ['finance', 'Accounting', 'finance'], ['dynasty', 'Dynasty', 'crown']]],
  ['Govern', [['legal', 'Legal & Entities', 'legal'], ['math', 'Mastermind Lab', 'math']]],
];

const $nav = document.getElementById('nav');
const $top = document.getElementById('top');
const $view = document.getElementById('view');
let current = { mod: null, name: '', params: [] };
let renderToken = 0;

function parseHash() {
  const h = decodeURI(location.hash.replace(/^#\/?/, '')) || 'dashboard';
  const [name, ...params] = h.split('/');
  return { name: ROUTES[name] ? name : 'dashboard', params };
}

function renderNav(active) {
  const s = store.get();
  const counts = { procure: procureCount(s), dynasty: dynastyCount(s), life: lifeCount(s), ideas: s.ideas.filter((i) => i.status === 'new' && i.source === 'claude').length, ventures: s.ventures.filter((v) => !['Parked'].includes(v.stage)).length, claude: s.queue.filter((q) => ['queued', 'proposed', 'in-progress'].includes(q.status)).length };
  $nav.innerHTML = `
    <div class="brand"><div class="mark">DC</div><div><div class="name">${esc(s.settings.empire)} OS</div><div class="sub">Wealth · Trust · Legacy</div></div></div>
    ${NAV.map(([group, items]) => `<div class="nav-group">${group}</div>${items.map(([k, label, ic]) => `
      <a class="nav-link ${k === active ? 'active' : ''}" href="#/${k}">${icon(ic)}<span>${label}</span>${counts[k] ? `<span class="count">${counts[k]}</span>` : ''}</a>`).join('')}`).join('')}
    <div class="nav-group">System</div>
    <a class="nav-link ${active === 'settings' ? 'active' : ''}" href="#/settings">${icon('settings')}<span>Settings & Sync</span></a>
    <div class="nav-foot"><span class="sync-dot ${K.mode() === 'connected' ? 'on' : ''}"></span>${K.mode() === 'connected' ? `Vault: ${esc(s.settings.github.owner)}/${esc(s.settings.github.repo)}` : 'Local mode — connect your vault in Settings'}</div>`;
}

function renderTop(title) {
  const theme = store.get().settings.theme;
  $top.innerHTML = `
    <button class="btn ghost icon-btn menu-btn" data-shell="menu" aria-label="Menu">${icon('menu')}</button>
    <div class="crumb">${esc(store.get().settings.empire)} OS / <b>${esc(title)}</b></div>
    <div class="spacer"></div>
    <button class="btn sm" data-shell="ask">${icon('spark')} Ask the wiki</button>
    ${K.mode() === 'connected' ? `<button class="btn sm ghost" data-shell="sync" title="Sync queue with your vault">${icon('sync')} Sync</button>` : ''}
    <button class="btn ghost icon-btn" data-shell="theme" aria-label="Toggle theme">${icon(theme === 'light' ? 'moon' : 'sun')}</button>`;
}

async function render() {
  const token = ++renderToken;
  const { name, params } = parseHash();
  const mod = ROUTES[name];
  const same = current.name === name && JSON.stringify(current.params) === JSON.stringify(params);
  const scroll = same ? window.scrollY : 0;
  current = { mod, name, params };
  document.body.classList.remove('nav-open');
  renderNav(name);
  renderTop(mod.title);
  try {
    const html = await mod.render(store.get(), params);
    if (token !== renderToken) return;
    $view.innerHTML = (name === 'engine' ? '' : personaHeader(name)) + html;
    mod.mount?.($view, params);
    window.scrollTo(0, scroll);
  } catch (e) {
    console.error(e);
    $view.innerHTML = `<div class="callout red">Something went wrong rendering this page: ${esc(e.message)}</div>`;
  }
}
export const rerender = render;

// ---------- Event delegation ----------
function dispatch(kind, e) {
  const attr = kind === 'click' ? 'act' : kind;
  const el = e.target.closest(`[data-${attr}]`);
  if (!el || !$view.contains(el)) return;
  const fn = current.mod?.actions?.[el.dataset[attr]];
  if (fn) { if (kind === 'click' && el.tagName === 'A' && !el.getAttribute('href')?.startsWith('#/')) e.preventDefault(); fn(el, e, current.params); }
}
$view.addEventListener('click', (e) => dispatch('click', e));
$view.addEventListener('change', (e) => dispatch('change', e));
$view.addEventListener('input', (e) => dispatch('input', e));

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-shell]');
  if (!b) { if (document.body.classList.contains('nav-open') && !e.target.closest('#nav')) document.body.classList.remove('nav-open'); return; }
  const a = b.dataset.shell;
  if (a === 'menu') { e.stopPropagation(); document.body.classList.toggle('nav-open'); }
  if (a === 'theme') { store.update((s) => { s.settings.theme = s.settings.theme === 'light' ? 'dark' : 'light'; }); applyTheme(); }
  if (a === 'ask') wiki.ask();
  if (a === 'sync') {
    try { const r = await K.syncQueue(); await K.syncIdeas().catch((e) => console.warn(e)); await K.syncBrief().catch((e) => console.warn(e)); K.clearCache(); toast(`Synced ${r.items} queue items${r.pushed ? ' and pushed changes' : ''}`, 'ok'); render(); }
    catch (err) { toast(err.message, 'error'); }
  }
});

function applyTheme() { document.documentElement.dataset.theme = store.get().settings.theme === 'light' ? 'light' : 'dark'; }

// ---------- Boot ----------
store.load();
applyTheme();
store.subscribe(() => render());
window.addEventListener('hashchange', render);
store.maybeSnapshot();
render();
if (K.mode() === 'connected') K.syncQueue().then(() => K.syncIdeas()).then(() => K.syncBrief()).catch((e) => console.warn('Initial sync failed', e));
else if (!store.get().settings.starterQueueLoaded) {
  // First run in local mode: load the starter research questions so the Claude Desk isn't empty.
  fetch('starter/queue/queue.json').then((r) => (r.ok ? r.json() : null)).then((q) => {
    store.update((s) => { s.settings.starterQueueLoaded = true; if (q?.items && !s.queue.length) s.queue = q.items; });
  }).catch(() => {});
}

// Embedded fullscreen fallback also exits with Escape.
document.addEventListener('keydown', e => {
  if(e.key==='Escape'&&!e.repeat&&!document.querySelector('#modal-root')?.childElementCount){const close=document.querySelector('.farm-immersive [data-act="fullScreen"]')||document.querySelector('.character-return')||document.querySelector('.estate-tour [data-act="estateView"]');close?.click();}
});

// ---- Stay current: a tab left open keeps the code it loaded, so watch for new releases and offer (or make) the reload.
(() => {
  let mine = null, shown = false;
  const check = async () => {
    try {
      const v = String((await (await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })).json()).v || '');
      if (!v) return;
      if (mine === null) { mine = v; return; }
      if (v === mine) return;
      const busy = document.querySelector('#modal-root')?.childElementCount || document.querySelector('.office-console textarea:focus, input:focus, textarea:focus');
      if (document.visibilityState === 'hidden' && !busy) { location.reload(); return; }   // nobody is looking: refresh quietly
      if (shown) return; shown = true;
      const bar = document.createElement('div');
      bar.className = 'update-bar';
      bar.innerHTML = '<span>A new version of De Castro OS is ready.</span><button class="btn sm primary">Reload now</button>';
      bar.querySelector('button').onclick = () => location.reload();
      document.body.append(bar);
    } catch { /* offline: try again later */ }
  };
  check();
  setInterval(check, 120000);
  addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
})();
