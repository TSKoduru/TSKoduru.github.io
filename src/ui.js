const PAGES = new Set(['projects', 'writing', 'reading', 'work', 'contact']);

export function parsePath(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'index.html') parts.shift();
  if (!parts.length) return { page: null, slug: null, known: true };
  if (!PAGES.has(parts[0])) return { page: null, slug: null, known: false };
  return { page: parts[0], slug: parts[1] ? decodeURIComponent(parts[1]) : null, known: true };
}

function pathFor(page, slug) {
  if (!page) return '/';
  return slug ? `/${page}/${encodeURIComponent(slug)}` : `/${page}`;
}

const TITLES = {
  projects: 'Projects',
  writing: 'Writing',
  reading: 'Reading',
  work: 'Work',
  contact: 'Contact',
};

export function createUI(site, ctx) {
  const sections = Object.fromEntries([...PAGES].map((id) => [id, document.getElementById(id)]));
  let current = null;

  function select(page, slug) {
    const root = sections[page];
    if (!root) return null;
    const items = [...root.querySelectorAll('[data-slug]')].filter((el) => el.matches('article'));
    if (!items.length) return null;
    const active = items.find((el) => el.dataset.slug === slug) || items[0];
    items.forEach((el) => el.classList.toggle('is-active', el === active));
    root.querySelectorAll('.chooser a').forEach((a) => {
      const on = a.dataset.slug === active.dataset.slug;
      a.classList.toggle('is-current', on);
      if (on) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
    return active;
  }

  function titleFor(page, slug) {
    if (!page) return site.name;
    if (page === 'projects' && slug) {
      const project = site.projects.find((p) => p.slug === slug);
      if (project) return `${project.title} — ${site.name}`;
    }
    if (page === 'writing' && slug) {
      const essay = site.writing.find((w) => w.slug === slug);
      if (essay) return `${essay.title} — ${site.name}`;
    }
    return `${TITLES[page]} — ${site.name}`;
  }

  function show(page, slug, opts = {}) {
    const known = !page || PAGES.has(page);
    if (!known) page = null;
    const url = pathFor(page, slug);
    if (!opts.silent && location.pathname !== url) {
      history.pushState({ page, slug }, '', url);
    }
    const scene = document.body.classList.contains('scene');
    if (!scene) {
      document.title = titleFor(page, slug);
      if (page) document.getElementById(page)?.scrollIntoView({ behavior: ctx.reduced() ? 'auto' : 'smooth' });
      else window.scrollTo({ top: 0, behavior: ctx.reduced() ? 'auto' : 'smooth' });
      return;
    }
    const same = page === current && page != null;
    current = page;
    document.body.classList.toggle('page-open', !!page);
    for (const [id, el] of Object.entries(sections)) {
      const on = id === page;
      el.classList.toggle('open', on);
      if (!on) continue;
      if (id === 'projects' || id === 'writing') select(id, slug);
      if (!opts.silent) el.querySelector('.back')?.focus();
    }
    document.title = titleFor(page, slug);
    if (!same && ctx.controls) {
      const instant = !!(opts.instant || ctx.reduced());
      if (page) ctx.controls.focus(page, instant);
      else ctx.controls.home(instant);
    }
  }

  document.addEventListener('click', (e) => {
    const button = e.target.closest?.('.back');
    if (button) {
      e.preventDefault();
      ctx.onInteract?.();
      show(null, null);
      return;
    }
    const a = e.target.closest?.('a');
    if (!a) return;
    const href = a.getAttribute('href');
    if (!href || href.startsWith('mailto:') || a.hasAttribute('download')) return;
    let url;
    try { url = new URL(a.href, location.origin); } catch { return; }
    if (url.origin !== location.origin) return;
    if (url.pathname.endsWith('.pdf')) return;
    const route = parsePath(url.pathname);
    if (!route.known) return;
    e.preventDefault();
    ctx.onInteract?.();
    show(route.page, route.slug);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('page-open')) {
      e.preventDefault();
      ctx.onInteract?.();
      show(null, null);
    }
    if (!ctx.controls || document.body.classList.contains('page-open')) return;
    const step = e.shiftKey ? 0.18 : 0.09;
    if (e.key === 'ArrowLeft') { ctx.controls.nudge(-step, 0); e.preventDefault(); }
    if (e.key === 'ArrowRight') { ctx.controls.nudge(step, 0); e.preventDefault(); }
    if (e.key === 'ArrowUp') { ctx.controls.nudge(0, 0.06); e.preventDefault(); }
    if (e.key === 'ArrowDown') { ctx.controls.nudge(0, -0.06); e.preventDefault(); }
  });

  window.addEventListener('popstate', () => {
    const route = parsePath(location.pathname);
    show(route.page, route.slug, { silent: true });
  });

  return { show, select };
}
