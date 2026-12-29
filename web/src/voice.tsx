// Voice: talk instead of typing, and have text read out. Uses what the browser has built in (Chrome, Edge, Safari on
// iPhone and Android). Nothing is recorded by Boobook; the browser turns speech into text, usually with its maker's service.
import { useEffect, useRef, useState } from 'react';

const Recogniser: any = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null;
export const canListen = !!Recogniser;
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

/** A microphone button. Each finished phrase is handed to `onText`. Shows nothing where the browser cannot listen. */
export function MicButton({ onText, title = 'Speak instead of typing' }: { onText: (text: string) => void; title?: string }) {
  const [on, setOn] = useState(false);
  const [err, setErr] = useState('');
  const rec = useRef<any>(null), give = useRef(onText);
  give.current = onText;
  useEffect(() => () => { try { rec.current?.abort(); } catch { /* not running */ } }, []);
  if (!canListen) return null;
  const toggle = () => {
    if (on) { rec.current?.stop(); return; }
    setErr('');
    const r = new Recogniser();
    r.lang = navigator.language || 'en-AU'; r.interimResults = false; r.continuous = false;
    r.onresult = (e: any) => { const t = Array.from(e.results as ArrayLike<any>).map((x: any) => x[0]?.transcript || '').join(' ').trim(); if (t) give.current(t); };
    r.onerror = (e: any) => setErr(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Microphone blocked: allow it for this site in the browser.' : e.error === 'no-speech' ? 'Heard nothing.' : 'Could not listen.');
    r.onend = () => setOn(false);
    rec.current = r;
    try { r.start(); setOn(true); } catch { setErr('Could not listen.'); }
  };
  return <button type="button" className={`mic${on ? ' on' : ''}`} aria-pressed={on} aria-label={title} title={err || (on ? 'Listening… tap to stop' : title)} onClick={toggle}>{on ? '● Listening' : err ? '🎤 !' : '🎤'}</button>;
}

/** A "Read aloud" button for a block of text. Shows nothing where the browser cannot speak. */
export function SpeakButton({ text }: { text: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => () => { if (canSpeak) window.speechSynthesis.cancel(); }, []);
  if (!canSpeak) return null;
  const toggle = () => {
    window.speechSynthesis.cancel();
    if (on) { setOn(false); return; }
    const u = new SpeechSynthesisUtterance(text.replace(/[#*_`>|]/g, ' ').replace(/\s+/g, ' ').trim());
    u.lang = navigator.language || 'en-AU'; u.onend = () => setOn(false); u.onerror = () => setOn(false);
    window.speechSynthesis.speak(u); setOn(true);
  };
  return <button type="button" className={on ? 'on' : ''} onClick={toggle}>{on ? '■ Stop reading' : '▶ Read aloud'}</button>;
}
