// The "More" button at the end of the pages along the top. It shows only when they do not all fit, and lists the ones out of sight.
import { useEffect, useRef, useState } from 'react';
import { openMenu } from './store';

export function TabsMore() {
  const [over, setOver] = useState(false), me = useRef<HTMLButtonElement>(null), bar = () => document.querySelector<HTMLElement>('.topbar .wsbar');
  useEffect(() => {
    const b = bar(); if (!b) return;
    const look = () => setOver(b.scrollWidth > b.clientWidth + (me.current?.offsetWidth ?? 0) + 1);   // the button's own width counts as room, or it would come and go for ever
    const size = new ResizeObserver(look), kids = new MutationObserver(look); size.observe(b); if (b.parentElement) size.observe(b.parentElement); kids.observe(b, { childList: true, characterData: true, subtree: true }); look();
    return () => { size.disconnect(); kids.disconnect(); };
  }, []);
  useEffect(() => { bar()?.querySelector('[role=tab].on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [over]);   // the page you are on stays in sight when the window narrows
  if (!over) return null;
  const open = () => {
    const b = bar(), at = me.current?.getBoundingClientRect(); if (!b || !at) return; const box = b.getBoundingClientRect();
    const out = [...b.querySelectorAll<HTMLButtonElement>(':scope > button, :scope > .menu > button')].filter((x) => { const r = x.getBoundingClientRect(); return r.left < box.left - 4 || r.right > box.right + 4; });
    openMenu(at.left, at.bottom + 2, out.map((x) => ({ label: x.getAttribute('role') === 'tab' ? (x.textContent || '').trim() : 'New workspace', fn: () => { x.scrollIntoView({ inline: 'nearest', block: 'nearest' }); x.click(); } })));
  };
  return <button ref={me} className="tabs-more" aria-haspopup="menu" title="The pages that do not fit along the top" onClick={open}>More ▾</button>;
}
