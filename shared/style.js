'use strict';
/* Two looks for the whole site: 'classic' and 'toy' (3D-printed coloured plastic).
   Loaded in <head> so the right colours are there from the first paint. kit.js reads Look.toy for the 3D part.
   ?style=toy or ?style=classic in the address picks a look; otherwise the last choice is remembered. */
const Look = (() => {
  const KEY = 'how-things-work-style', root = document.documentElement;
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const save = v => { try { localStorage.setItem(KEY, v); } catch { /* private window: the address carries it */ } };
  const asked = new URLSearchParams(location.search).get('style');
  const known = v => v === 'toy' || v === 'classic';
  if (known(asked)) save(asked);
  const name = known(asked) ? asked : known(saved()) ? saved() : 'classic', toy = name === 'toy';
  if (known(asked) && saved() === asked) {   // once remembered, drop it from the address so Back can't bring an old choice back
    const u = new URL(location.href); u.searchParams.delete('style'); history.replaceState(history.state, '', u);
  }
  root.dataset.style = name;
  root.dataset.page = location.pathname.replace(/index\.html$/, '').split('/').filter(Boolean).pop() || '';

  const go = v => {                       // materials are built once per page, so changing the look reloads it
    save(v);
    const u = new URL(location.href); u.searchParams.set('style', v); location.replace(u);
  };
  addEventListener('pageshow', e => { if (e.persisted && known(saved()) && saved() !== name) go(saved()); });

  addEventListener('DOMContentLoaded', () => {
    const home = document.querySelector('.lead'), tools = document.querySelector('.tools');
    if (home) {
      const box = document.createElement('div'); box.className = 'looks'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Style');
      for (const [v, text] of [['classic', 'Classic'], ['toy', '3D printed']]) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = text;
        b.setAttribute('aria-pressed', v === name); b.addEventListener('click', () => { if (v !== name) go(v); }); box.append(b);
      }
      home.after(box);
      if (toy) for (const a of document.querySelectorAll('a.card')) {
        const i = new Image(); i.className = 'shot'; i.alt = ''; i.width = 640; i.height = 420; i.loading = 'lazy';
        i.src = 'shared/toy/' + a.getAttribute('href').replace(/\/.*$/, '') + '.webp'; a.prepend(i);
      }
    } else if (tools) {
      const b = document.createElement('button'); b.type = 'button'; b.id = 'lookBtn'; b.title = b.ariaLabel = '3D printed look';
      b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="m12 2.5 8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3ZM3.5 7.3 12 12l8.5-4.7M12 12v9.5"/></svg><span>3D printed</span>';
      b.setAttribute('aria-pressed', toy); b.addEventListener('click', () => go(toy ? 'classic' : 'toy'));
      const own = document.createElement('div'); own.className = 'tools look'; own.append(b); tools.after(own);
    }
  });
  return { name, toy };
})();
