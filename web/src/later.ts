// Loads a window's code only when it is first opened.
// If the app was updated while this page was open, the old file is gone: reload once to pick up the new version.
import { lazy, type ComponentType } from 'react';
const KEY = 'boobook-reloaded';
export function later<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(async () => {
    try { const m = await load(); try { sessionStorage.removeItem(KEY); } catch { /* private browsing */ } return { default: m[name] as ComponentType<any> }; }
    catch (e) {
      let again = false; try { again = !sessionStorage.getItem(KEY); sessionStorage.setItem(KEY, '1'); } catch { /* private browsing */ }
      if (again) { location.reload(); return new Promise<{ default: ComponentType<any> }>(() => undefined); }
      throw e;
    }
  });
}
