'use strict';
/* Helpers shared by the 3D demos. Needs three.min.js first. Everything hangs off one global: Kit. */
const Kit = (() => {
  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const wrap = (v, p) => ((v % p) + p) % p;
  const TAU = Math.PI * 2;
  const has3 = typeof THREE !== 'undefined';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- page helpers ---------- */
  const old = new Map();
  const put = (id, prop, val) => { const k = id + '.' + prop; if (old.get(k) !== val) { old.set(k, val); $(id)[prop] = val; } };   // write only when it changed
  const say = (title, html) => { put('sayH', 'textContent', title); put('sayP', 'innerHTML', html); };
  const toggle = (id, fn) => {            // aria-pressed button; returns a function that sets (or flips) it
    const b = $(id), set = v => { v = v === undefined ? b.getAttribute('aria-pressed') !== 'true' : !!v; b.setAttribute('aria-pressed', v); fn(v); };
    b.addEventListener('click', () => set()); return set;
  };
  const hold = (id, set) => {             // press-and-hold button that also works from the keyboard
    const b = $(id);
    b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); set(true); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) b.addEventListener(n, () => set(false));
    b.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { set(true); e.preventDefault(); } });
    b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') set(false); });
    b.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('blur', () => set(false));
  };
  const slider = (id, fn) => {            // <input type=range class=slide>; returns a function that moves it from code
    const s = $(id), paint = () => s.style.setProperty('--fill', (s.value - s.min) / (s.max - s.min) * 100 + '%');
    s.addEventListener('input', () => { paint(); fn(+s.value); }); paint();
    return v => { if (+s.value !== v) { s.value = v; paint(); } };
  };

  /* ---------- shapes ---------- */
  const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
  function roundBox(w, h, d, r = .08, s = 4) {
    const n = 2 * s + 1, g = new THREE.BoxGeometry(w, h, d, n, n, n), p = g.attributes.position, q = g.attributes.normal;
    r = Math.min(r, w / 2, h / 2, d / 2);
    const at = (v, L) => { const i = Math.round((v / L + .5) * n), c = k => r * (1 - Math.tan(Math.PI / 4 * (1 - k / s))); return i <= s ? -L / 2 + c(i) : L / 2 - c(n - i); };
    for (let i = 0; i < p.count; i++) {
      const v = [at(p.getX(i), w), at(p.getY(i), h), at(p.getZ(i), d)], c = [w, h, d].map((L, k) => clamp(v[k], -(L / 2 - r), L / 2 - r));
      const e = v.map((a, k) => a - c[k]), l = Math.hypot(...e) || 1;
      p.setXYZ(i, ...c.map((a, k) => a + e[k] / l * r)); q.setXYZ(i, ...e.map(a => a / l));
    }
    return g;
  }
  const axisTurn = (g, axis) => axis === 'x' ? g.rotateZ(-Math.PI / 2) : axis === 'z' ? g.rotateX(Math.PI / 2) : g;
  const cyl = (r, len, axis = 'y', seg = 40, r2 = r) => axisTurn(new THREE.CylinderGeometry(r2, r, len, seg), axis);           // r = start end, r2 = far end
  const ring = (ro, ri, len, axis = 'y', seg = 48) => {                                                                            // hollow tube with crisp, slightly bevelled edges
    const c = Math.min(.025, (ro - ri) / 3), h = len / 2;
    return axisTurn(lathe([[ri, -h], [ro - c, -h], [ro, -h + c], [ro, h - c], [ro - c, h], [ri, h], [ri, -h]], seg), axis);
  };
  // spin a [radius, height] outline round the y axis. from/sweep cut it open; keep profile counter-clockwise (outside going up)
  const lathe = (pts, seg = 48, from = 0, sweep = TAU) => creased(new THREE.LatheGeometry(pts.map(q => new THREE.Vector2(q[0], q[1])), seg, from, sweep));
  const slab = (pts, depth, holes = []) => {                                                                                        // flat [x, y] outline given a thickness, centred on z
    const s = new THREE.Shape(pts.map(q => new THREE.Vector2(q[0], q[1]))); for (const h of holes) s.holes.push(new THREE.Path(h.map(q => new THREE.Vector2(q[0], q[1]))));
    return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
  };
  const curve = (pts, tension = .5, closed = false) => new THREE.CatmullRomCurve3(pts.map(q => q.isVector3 ? q : new THREE.Vector3(...q)), closed, 'catmullrom', tension);
  const pipe = (c, r, seg = 80, round = 16) => new THREE.TubeGeometry(c.getPointAt ? c : curve(c), seg, r, round, false);
  function creased(g, limit = .8) {       // smooth round faces, keep crisp edges
    g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals();
    const p = g.attributes.position, n = g.attributes.normal, map = new Map(), out = new Float32Array(n.count * 3);
    const key = i => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    for (let i = 0; i < p.count; i++) { const k = key(i); (map.get(k) || map.set(k, []).get(k)).push(i); }
    const a = new THREE.Vector3(), b = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      a.fromBufferAttribute(n, i); s.set(0, 0, 0);
      for (const j of map.get(key(i))) { b.fromBufferAttribute(n, j); if (a.dot(b) > limit) s.add(b); }
      s.normalize(); out.set([s.x, s.y, s.z], i * 3);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
    return g;
  }

  /* ---------- materials ---------- */
  const metal = (color, metalness = .55, roughness = .36) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
  const matte = (color, roughness = .7) => metal(color, 0, roughness);
  const glass = (color = 0xbfd6e6, opacity = .28) => new THREE.MeshStandardMaterial({ color, metalness: .1, roughness: .1, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
  const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1, toneMapped: false });

  const mesh = (geo, mat, parent, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
    m.castShadow = !mat.transparent; m.receiveShadow = true; if (parent) parent.add(m); return m;
  };
  const group = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

  /* many small copies of one shape: d.begin(); d.add(x, y, z, scale, color); d.end() */
  function dots(parent, max, geo, mat, { seeThrough = false } = {}) {
    const m = new THREE.InstancedMesh(geo, mat, max), t = new THREE.Matrix4(), c = new THREE.Color(); let n = 0;
    m.frustumCulled = false; m.count = 0; if (seeThrough) { mat.depthTest = false; mat.transparent = true; m.renderOrder = 10; }
    parent.add(m);
    return {
      mesh: m, begin() { n = 0; },
      add(x, y, z, s = 1, color) { if (n >= max) return; t.makeScale(s, s, s).setPosition(x, y, z); m.setMatrixAt(n, t); if (color !== undefined) m.setColorAt(n, c.set(color)); n++; },
      addMatrix(mx, color) { if (n >= max) return; m.setMatrixAt(n, mx); if (color !== undefined) m.setColorAt(n, c.set(color)); n++; },
      end() { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; },
    };
  }

  /* ---------- the 3D view ----------
     const V = Kit.stage({ view: 'view', az, el, azLim, elLim, zoomLim, fov, frame: () => boxes, shadow, build(V) { ... } });
     frame() returns the boxes that must stay visible, [{ x: [a, b], y: [a, b], z: [a, b] }]; return a smaller box to move in closer.
     If WebGL is missing, V.ok is false, build() is skipped and V.render() does nothing, so guard 3D-only updates with V.ok. */
  function studio(renderer) {             // soft light boxes for shiny things to reflect
    const s = new THREE.Scene(); s.background = new THREE.Color(0x8795a3);
    const lamp = (c, i, w, h, x, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
    };
    lamp(0xffffff, 7, 12, 5, 0, 9, 3); lamp(0xfff4e4, 3.2, 4, 9, -9, 2, 6); lamp(0xe6f2ff, 3.4, 4, 9, 9, 2, 6); lamp(0x43505e, 1, 20, 20, 0, -9, 0);
    const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(s, .03).texture; pm.dispose(); return t;
  }
  function stage(o) {
    const el = $(o.view || 'view'), hint = el.querySelector('.hint'), tags = [];
    const azLim = o.azLim || [-1.25, 1.35], elLim = o.elLim || [-.1, 1.2], zoomLim = o.zoomLim || [.8, 3];
    const V = { ok: false, el, names: false, onTap: null, cam: { az: o.az ?? .33, el: o.el ?? .24, zoom: 1, now: null }, size: { w: 1, h: 1 }, tags };
    const cam = V.cam, hideHint = () => { if (hint) hint.style.opacity = 0; };

    V.tag = (cls, text, at, color, click) => {        // at(): THREE.Vector3 in the scene. 'part' tags show only while V.names is true
      const t = document.createElement(click ? 'button' : 'div'); t.className = 'tag ' + cls; t.textContent = text;
      if (color) t.style.setProperty('--c', color); if (click) t.addEventListener('click', click);
      el.appendChild(t); const q = { el: t, at, cls, show: true }; tags.push(q); return q;    // set q.show = false to hide one
    };
    V.part = (obj, name) => { obj.traverse(m => { m.userData.part = name; }); return obj; };   // makes an object tappable: V.onTap(name)
    V.floor = (y, opacity = .16) => { const f = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity })); f.rotation.x = -Math.PI / 2; f.position.y = y; f.receiveShadow = true; V.scene.add(f); return f; };
    V.render = () => {};

    function resize() {
      V.size = { w: el.clientWidth || 1, h: el.clientHeight || 1 };
      V.renderer.setSize(V.size.w, V.size.h, false); V.camera.aspect = V.size.w / V.size.h; V.camera.updateProjectionMatrix();
    }
    function aim(dt) {                    // smallest camera distance that keeps every box in view
      const bs = o.frame(), dir = new THREE.Vector3(Math.sin(cam.az) * Math.cos(cam.el), Math.sin(cam.el), Math.cos(cam.az) * Math.cos(cam.el));
      const fwd = dir.clone().negate(), right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, fwd);
      const ty = Math.tan(V.camera.fov * Math.PI / 360) * .95, tx = ty * V.camera.aspect, pts = [];
      for (const b of bs) for (const x of b.x) for (const y of b.y) for (const z of b.z) pts.push(new THREE.Vector3(x, y, z));
      const mid = pts.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(pts.length); let D = 5;
      for (let pass = 0; pass < 4; pass++) {
        const cs = pts.map(q => q.clone().sub(mid));
        D = Math.max(...cs.map(q => Math.max(Math.abs(q.dot(right)) / tx, Math.abs(q.dot(up)) / ty) - q.dot(fwd)));
        const px = cs.map(q => q.dot(right) / (D + q.dot(fwd))), py = cs.map(q => q.dot(up) / (D + q.dot(fwd)));
        mid.addScaledVector(right, (Math.max(...px) + Math.min(...px)) / 2 * D).addScaledVector(up, (Math.max(...py) + Math.min(...py)) / 2 * D);
      }
      D /= cam.zoom;
      if (!cam.now) cam.now = { mid: mid.clone(), D, dir: dir.clone() };
      const f = calm.matches ? 1 : 1 - Math.exp(-5 * dt), n = cam.now;
      n.mid.lerp(mid, f); n.D += (D - n.D) * f; n.dir.lerp(dir, Math.min(1, f * 2.5)).normalize();
      V.camera.position.copy(n.mid).addScaledVector(n.dir, n.D); V.camera.lookAt(n.mid); V.camera.updateMatrixWorld();
    }
    function look(cv) {                   // drag to turn, pinch or scroll to zoom, tap a part
      const pts = new Map(), ray = new THREE.Raycaster(); let gap = 0, travel = 0, many = false;
      const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
      const under = e => {
        const r = cv.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), V.camera);
        const seen = m => { for (; m; m = m.parent) if (!m.visible) return false; return true; };
        const h = ray.intersectObjects(V.scene.children, true).find(q => q.object.userData.part && seen(q.object)); return h && { name: h.object.userData.part, point: h.point };
      };
      cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 1) { travel = 0; many = false; } if (pts.size === 2) { gap = spread(); many = true; } });
      cv.addEventListener('pointermove', e => {
        const p = pts.get(e.pointerId);
        if (!p) { if (V.onTap && e.pointerType === 'mouse') cv.classList.toggle('can-tap', !!under(e)); return; }
        const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; travel += Math.hypot(dx, dy);
        if (pts.size === 2) { const s = spread(); if (gap) cam.zoom = clamp(cam.zoom * s / gap, ...zoomLim); gap = s; return; }
        if (travel < 6) return; hideHint();
        cam.az = clamp(cam.az - dx * .006, ...azLim); cam.el = clamp(cam.el + dy * .005, ...elLim);
      });
      cv.addEventListener('pointerup', e => { if (V.onTap && travel < 6 && !many) { const h = under(e); if (h) V.onTap(h.name, h.point); } });
      for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, e => { pts.delete(e.pointerId); gap = 0; });
      cv.addEventListener('wheel', e => { if (innerWidth <= 900 && !e.ctrlKey) return; e.preventDefault(); cam.zoom = clamp(cam.zoom * Math.exp(-e.deltaY * .0012), ...zoomLim); }, { passive: false });
    }

    try {
      const r = V.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
      r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1;
      el.prepend(r.domElement);
      V.scene = new THREE.Scene(); V.scene.environment = studio(r);
      V.camera = new THREE.PerspectiveCamera(o.fov || 26, 1, o.near || 1, o.far || 100);
      const s = o.shadow || 8, sun = V.sun = new THREE.DirectionalLight(0xffffff, 1.9);     // shadow = half the width the sun's shadow must cover
      sun.position.set(3, 9, 9).multiplyScalar(s / 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
      Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: .1, far: s * 4 }); V.scene.add(sun);
      o.build(V); look(r.domElement); resize(); new ResizeObserver(() => { resize(); V.render(0); }).observe(el);   // a new size wipes the canvas, so repaint at once
      V.ok = true;
      V.render = dt => {
        aim(dt); r.render(V.scene, V.camera);
        for (const q of tags) {
          const show = q.show && (q.cls !== 'part' || V.names); q.el.hidden = !show; if (!show) continue;
          const p = q.at().clone().project(V.camera);
          q.el.style.transform = `translate(${((p.x + 1) / 2 * V.size.w).toFixed(1)}px, ${((1 - p.y) / 2 * V.size.h).toFixed(1)}px) translate(-50%, -50%)`;
        }
      };
      V.sharp = k => { r.setPixelRatio(k); resize(); V.render(0); };
    } catch (err) {
      console.error(err);
      if (V.renderer) V.renderer.domElement.remove();
      const d = document.createElement('p'); d.className = 'nogl'; d.textContent = o.sorry || 'This browser can’t show the 3D picture. The buttons and explanations still work.'; el.appendChild(d); if (hint) hint.hidden = true;
    }
    views.push(V);
    return V;
  }
  const views = [];

  /* ---------- animation loop: step(dt) moves the world, draw(realDt) shows it ---------- */
  function loop(step, draw, rate = () => 1) {
    let last = performance.now(), slow = 0, n = 0, sharp = Math.min(devicePixelRatio || 1, 2);
    const frame = now => {
      const gapMs = now - last, real = clamp(gapMs / 1000, 0, .05); last = now;
      const dt = real * rate(); step(dt / 2); step(dt / 2); draw(real);
      if (gapMs < 250) { slow += gapMs; if (++n === 90) { if (slow / n > 30 && sharp > 1) { sharp = Math.max(1, sharp - .5); for (const v of views) if (v.ok) v.sharp(sharp); } slow = n = 0; } }   // too choppy: draw fewer pixels
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  return { $, clamp, lerp, ease, wrap, TAU, has3, calm, put, say, toggle, hold, slider, box, roundBox, cyl, ring, lathe, slab, curve, pipe, creased, metal, matte, glass, glow, mesh, group, dots, stage, loop };
})();
