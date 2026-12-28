/**
 * Touch screens have no right-click. Holding a finger still for a moment opens the same menu instead.
 * Some phones already do this by themselves; when they do, this stays out of the way.
 */
export function longPressMenus(): void {
  let timer = 0, sx = 0, sy = 0, target: EventTarget | null = null, fired = 0;
  const stop = () => { clearTimeout(timer); timer = 0; target = null; };
  window.addEventListener('pointerdown', (e) => {
    stop();
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    sx = e.clientX; sy = e.clientY; target = e.target;
    timer = window.setTimeout(() => {
      const t = target; stop();
      if (!(t instanceof Element) || !t.isConnected || t.closest('input, textarea, select, .menu-list')) return;
      fired = Date.now();
      t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: sx, clientY: sy, view: window }));
    }, 600);
  }, true);
  window.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) stop(); }, true);
  window.addEventListener('pointerup', stop, true);
  window.addEventListener('pointercancel', stop, true);
  // the phone opened its own menu first: ours is not needed
  window.addEventListener('contextmenu', (e) => { if (e.isTrusted) stop(); }, true);
  // lifting the finger after a hold must not also count as a tap on whatever is underneath
  window.addEventListener('click', (e) => { if (Date.now() - fired < 700) { e.stopPropagation(); e.preventDefault(); fired = 0; } }, true);
}
