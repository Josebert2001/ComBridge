// TRACK B. Hash router. Pure helpers are exported for tests; initRouter touches the DOM.
export const ROUTES = ['landing', 'use', 'teach', 'contribute', 'about', 'settings'];

export const routeOf = hash => {
  if (typeof hash !== 'string') return 'landing';
  const r = hash.replace(/^#\/?/, '').toLowerCase();
  return ROUTES.includes(r) ? r : 'landing';
};

export const needsApp = r => r === 'use' || r === 'teach';

export const ROUTE_TITLES = {
  landing: 'ComBridge — Bridging Communication Gaps',
  use: 'Use — ComBridge',
  teach: 'Teach — ComBridge',
  contribute: 'Teach & Contribute — ComBridge',
  about: 'About — ComBridge',
  settings: 'Settings — ComBridge',
};

export function initRouter({ loadApp } = {}) {
  const $ = id => document.getElementById(id);
  const tabUse = $('tabUse'), tabTeach = $('tabTeach');
  let current = null;

  const syncTabs = () => {
    if (current === 'use') tabUse.click();
    else if (current === 'teach') tabTeach.click();
  };

  const syncNav = r => {
    document.querySelectorAll('a.tab[href]').forEach(a => {
      const here = a.getAttribute('href').toLowerCase() === '#/' + r;
      if (here) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    // The two tabs that are buttons (they also drive main.js's teach state).
    [[tabUse, 'use'], [tabTeach, 'teach']].forEach(([b, name]) => {
      if (r === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  };

  const render = () => {
    const r = routeOf(location.hash);
    current = r;
    document.body.dataset.route = r;
    document.title = ROUTE_TITLES[r];
    $('app').classList.toggle('teaching', r === 'teach');
    syncTabs();
    syncNav(r);
    if (needsApp(r) && loadApp) Promise.resolve(loadApp()).then(() => { if (current === r) syncTabs(); }).catch(() => {});
  };

  // tabUse/tabTeach are also wired by main.js (teach state); the router adds navigation on top.
  tabUse.addEventListener('click', () => { if (routeOf(location.hash) !== 'use') location.hash = '#/use'; });
  tabTeach.addEventListener('click', () => { if (routeOf(location.hash) !== 'teach') location.hash = '#/teach'; });

  // Keep main.js's global Space shortcut off screens where the stage is hidden.
  document.addEventListener('keydown', e => { if (e.code === 'Space' && !needsApp(current)) e.stopPropagation(); }, true);

  addEventListener('hashchange', render);
  render();
}
