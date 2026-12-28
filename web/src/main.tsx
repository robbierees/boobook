import { createRoot } from 'react-dom/client';
import { App } from './App';
import { connect } from './api';
import { boot } from './store';
import './styles.css';

boot().then(connect).catch((e) => { document.body.textContent = `Could not reach the local server: ${e.message}`; });
createRoot(document.getElementById('root')!).render(<App />);
