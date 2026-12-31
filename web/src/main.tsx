import { createRoot } from 'react-dom/client';
import { App } from './App';
import { connect } from './api';
import { IS_DEMO } from './backend';
import { boot } from './store';
import { warmCharts } from './warm';
import { longPressMenus } from './touch';
import './styles.css';
import './terminal.css';
import './pages.css';

longPressMenus();
boot().then(() => { connect(); if (!IS_DEMO) warmCharts(); }).catch((e) => { document.body.textContent = `Could not reach the local server: ${e.message}`; });
// The charts measure their text once, so the fonts must be there first. A slow line waits 1.5 seconds at most.
const fonts = Promise.all(['500 13px "Boobook Sans"', '600 13px "Boobook Sans"'].map((f) => document.fonts.load(f))).catch(() => {});
Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]).then(() => createRoot(document.getElementById('root')!).render(<App />));
