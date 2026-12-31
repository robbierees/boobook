// A field of solid bars seen from above: across, deep and tall each mean something. Drag to turn it. Loaded only when a 3D view is opened.
// Drawn with three.js (MIT licence, copyright 2010-2026 three.js authors). It draws only while something moves, so a still view costs nothing.
import { useEffect, useRef, useState } from 'react';
import { AmbientLight, BoxGeometry, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, MeshLambertMaterial, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from 'three';

export interface Blocks {
  cols: number; rows: number; /** 0 to 1, row by row from the back */ tall: ArrayLike<number>; /** colour of each bar */ tint: (i: number) => string;
  /** goes up by one each time a new row arrives at the front; the field then slides back one row */ flow?: number;
  /** words standing on the floor: col and row can sit outside the field */ words: { text: string; col: number; row: number; cls?: string }[];
  /** what to say about the bar under the pointer */ read: (i: number) => string | null; label: string; height: number; deep?: number; turn?: number;
}
const WIDE = 10, TALL = 2.9;
export function Blocks3D(p: Blocks) {
  const box = useRef<HTMLDivElement>(null), now = useRef(p), poke = useRef<() => void>(() => undefined), [say, setSay] = useState<string | null>(null), [bad, setBad] = useState(false); now.current = p;
  const names = p.words.map((w) => w.text).join('|');
  useEffect(() => {
    const el = box.current!; let gl: WebGLRenderer; try { gl = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' }); } catch { setBad(true); return; }
    let wide = WIDE, sx = WIDE / p.cols; const n = p.cols * p.rows, deep = p.deep ?? 6, sz = deep / p.rows, calm = matchMedia('(prefers-reduced-motion: reduce)').matches, scene = new Scene(), cam = new PerspectiveCamera(30, 1, 0.1, 100), field = new Group();
    gl.setPixelRatio(Math.min(2, devicePixelRatio)); gl.setClearColor(0x000000); el.prepend(gl.domElement);
    const geo = new BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0); const mat = new MeshLambertMaterial(), bars = new InstancedMesh(geo, mat, n); bars.frustumCulled = false; field.add(bars); scene.add(field);
    const sun = new DirectionalLight(0xffffff, 2.1); sun.position.set(-4, 9, 6); scene.add(sun, new AmbientLight(0xffffff, 1.25));
    const ends: number[] = []; for (let c = 0; c <= 10; c++) { const x = (c / 10 - 0.5) * WIDE; ends.push(x, 0, -deep / 2, x, 0, deep / 2); } for (let r = 0; r <= 6; r++) { const z = (r / 6 - 0.5) * deep; ends.push(-WIDE / 2, 0, z, WIDE / 2, 0, z); }
    const floorGeo = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(ends, 3)), floorMat = new LineBasicMaterial({ color: 0x2b3342 }); const floor = new LineSegments(floorGeo, floorMat); scene.add(floor);
    const h = new Float32Array(n), m = new Matrix4(), col = new Color(), v = new Vector3(), ray = new Raycaster(), at = new Vector2(); let turn = p.turn ?? -0.5, tilt = 0.62, raf = 0, born = 0, slid = 0, flow = p.flow, hot = -1, seen = true, w = 0, H = p.height;
    const place = (t: number) => {
      const q = now.current; if (!born) born = t; let busy = false;
      if (q.flow !== flow) { flow = q.flow; slid = t; }
      const age = calm ? 1 : Math.min(1, (t - born) / 900), slide = q.flow === undefined || calm ? 1 : Math.min(1, (t - slid) / 850); if (age < 1 || slide < 1) busy = true;
      for (let i = 0; i < n; i++) {
        const c = i % q.cols, r = Math.floor(i / q.cols), want = q.tall[i] || 0, up = Math.max(0, Math.min(1, age * 1.7 - (c / q.cols) * 0.7)), ease = 1 - (1 - up) ** 3;
        h[i] = q.flow === undefined ? h[i] + (want * ease - h[i]) * (calm ? 1 : 0.35) : want * ease * (r === q.rows - 1 ? slide : 1); if (q.flow === undefined && Math.abs(want * ease - h[i]) > 0.002) busy = true;
        const y = Math.max(h[i] * TALL, want > 0 ? 0.02 : 0); m.makeScale(y ? sx * 0.82 : 0, y, y ? sz * 0.82 : 0); m.setPosition((c + 0.5) * sx - wide / 2, 0, (r + 0.5) * sz - deep / 2); bars.setMatrixAt(i, m); bars.setColorAt(i, col.set(i === hot ? '#ffffff' : q.tint(i)));
      }
      field.position.z = q.flow === undefined ? 0 : (1 - slide) * sz; bars.instanceMatrix.needsUpdate = true; if (bars.instanceColor) bars.instanceColor.needsUpdate = true; bars.boundingSphere = null; return busy;
    };
    const draw = (t: number) => {
      raf = 0; if (!seen || document.hidden || !w) return; const busy = place(t);
      const look = (far: number) => { cam.position.set(Math.sin(turn) * Math.cos(tilt) * far, 1.1 + Math.sin(tilt) * far, Math.cos(turn) * Math.cos(tilt) * far); cam.lookAt(0, 1.1, 0); cam.updateMatrixWorld(); };
      const fits = () => [-1, 1].every((a) => [-1, 1].every((b) => [0, TALL].every((y) => { v.set(a * (wide / 2 + (y ? 0 : 0.9)), y, b * (deep / 2 + (y ? 0 : 0.5))).project(cam); return Math.abs(v.x) < 0.97 && Math.abs(v.y) < 0.95; }))); // the whole field and the words round it stay in the picture however it is turned
      let far = 7; look(far); while (!fits() && far < 60) look(far *= 1.03); gl.render(scene, cam);
      const tags = el.querySelectorAll<HTMLElement>('.b3-w'); now.current.words.forEach((x, i) => { const e = tags[i]; if (!e) return; v.set((x.col + 0.5) * sx - wide / 2, 0, (x.row + 0.5) * sz - deep / 2).project(cam); e.style.transform = `translate(-50%, -50%) translate(${Math.max(e.offsetWidth / 2 + 4, Math.min(w - e.offsetWidth / 2 - 4, ((v.x + 1) / 2) * w))}px, ${((1 - v.y) / 2) * H}px)`; });
      if (busy) ask();
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(draw); }; poke.current = ask;
    const fit = () => { w = el.clientWidth; H = now.current.height; if (!w) return; gl.setSize(w, H); cam.aspect = w / H; wide = WIDE * Math.max(1, Math.min(2.8, cam.aspect / 1.9)); sx = wide / p.cols; floor.scale.x = wide / WIDE; cam.updateProjectionMatrix(); ask(); }, ro = new ResizeObserver(fit); ro.observe(el);
    const io = new IntersectionObserver((e) => { seen = e.some((x) => x.isIntersecting); if (seen) ask(); }); io.observe(el);
    let held: { x: number; y: number } | null = null;
    const point = (e: PointerEvent) => { const b = gl.domElement.getBoundingClientRect(); at.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); ray.setFromCamera(at, cam); const hit = ray.intersectObject(bars, false)[0]?.instanceId ?? -1; if (hit !== hot) { hot = hit; setSay(hit < 0 ? null : now.current.read(hit)); ask(); } };
    const down = (e: PointerEvent) => { held = { x: e.clientX, y: e.clientY }; point(e); el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => { if (!held) { if (e.pointerType === 'mouse') point(e); return; } turn = Math.max(-1.35, Math.min(1.35, turn - (e.clientX - held.x) * 0.007)); if (e.pointerType === 'mouse') tilt = Math.max(0.2, Math.min(1.45, tilt + (e.clientY - held.y) * 0.006)); held = { x: e.clientX, y: e.clientY }; ask(); };
    const up = () => { held = null; }, out = () => { if (!held && hot >= 0) { hot = -1; setSay(null); ask(); } }, key = (e: KeyboardEvent) => { const d = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); turn = Math.max(-1.35, Math.min(1.35, turn + d[0])); tilt = Math.max(0.2, Math.min(1.45, tilt + d[1])); ask(); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', out); el.addEventListener('keydown', key); document.addEventListener('visibilitychange', ask);
    return () => { cancelAnimationFrame(raf); raf = -1; ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', ask); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('pointerleave', out); el.removeEventListener('keydown', key); bars.dispose(); geo.dispose(); mat.dispose(); floorGeo.dispose(); floorMat.dispose(); gl.dispose(); gl.forceContextLoss(); gl.domElement.remove(); };
  }, [p.cols, p.rows, p.deep]); // everything else is read fresh at each drawing
  useEffect(() => { poke.current(); }, [p.tall, p.flow, names, p.height]);
  if (bad) return <p className="b3-off">This device cannot draw 3D. Switch back to the flat view: it shows the same figures.</p>;
  return <div ref={box} className="b3" style={{ height: p.height }} tabIndex={0} role="img" aria-label={`${p.label} Drag, or use the arrow keys, to turn it.`}>{p.words.map((w, i) => <span key={i} className={`b3-w ${w.cls ?? ''}`}>{w.text}</span>)}<span className="b3-say">{say ?? 'Drag to turn it'}</span></div>;
}
