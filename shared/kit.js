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

  /* ---------- the 3D-printed look ----------
     Every lit, solid material becomes matte plastic while it is compiled, so the demos keep their own colours and logic.
     Greys turn into cream, blue or navy filament. Coloured parts keep their hue, because the captions name them by colour. */
  const toy = has3 && typeof Look !== 'undefined' && Look.toy;
  if (toy) {
    const K = THREE.ShaderChunk, lit = code => `\n#ifdef STANDARD\n${code}\n#endif\n`;
    K.clipping_planes_pars_vertex += lit('varying float vLayer; varying vec3 vLayerUp;');
    K.clipping_planes_pars_fragment += lit(`varying float vLayer; varying vec3 vLayerUp;
      vec3 filament(vec3 linear) {
        vec3 c = pow(max(linear, 0.0), vec3(1.0 / 2.2));
        float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), sat = (hi - lo) / max(hi, 0.001);
        float v = dot(c, vec3(0.3, 0.59, 0.11));
        vec3 grey = mix(vec3(0.12, 0.14, 0.20), vec3(0.17, 0.24, 0.44), smoothstep(0.22, 0.32, v));
        grey = mix(grey, vec3(0.95, 0.91, 0.82), smoothstep(0.62, 0.70, v));
        float want = mix(sat, max(sat, 0.86), smoothstep(0.45, 0.62, sat)), top = mix(hi, 0.92, 0.3);
        vec3 tint = top * (1.0 - want * (hi - c) / max(hi - lo, 0.001));
        float leaf = smoothstep(0.0, 0.16, c.g - max(c.r, c.b));
        tint = mix(tint, vec3(0.06, 0.60, 0.42) * (0.55 + 0.6 * hi), leaf * 0.72);
        float blue = step(c.r, c.b) * step(c.g, c.b);   // tinted steel is bluish, so blue needs more colour to count
        return pow(mix(grey, tint, smoothstep(mix(0.24, 0.44, blue), mix(0.5, 0.62, blue), sat)), vec3(2.2));
      }`);
    K.project_vertex += lit(`{
      mat4 toWorld = modelMatrix;
      #ifdef USE_INSTANCING
        toWorld = toWorld * instanceMatrix;
      #endif
      vLayer = transformed.y * length(toWorld[1].xyz);
      vLayerUp = normalize((viewMatrix * vec4(toWorld[1].xyz, 0.0)).xyz);
    }`);
    K.color_fragment += lit(`if (opacity > 0.99) {
      #ifndef USE_MAP
        diffuseColor.rgb = filament(diffuseColor.rgb);
      #endif
    }`);
    K.metalnessmap_fragment += lit('if (opacity > 0.99) metalnessFactor = 0.0;');
    K.roughnessmap_fragment += lit('if (opacity > 0.99) roughnessFactor = 0.56;');
    // Fine ridges where one printed layer meets the next. They fade out before they get too small to draw cleanly.
    K.normal_fragment_maps += lit(`if (opacity > 0.99) {
      float layer = vLayer / 0.04;
      normal = normalize(normal + vLayerUp * sin(layer * 6.2832) * 0.13 * (1.0 - smoothstep(0.2, 0.5, fwidth(layer))));
    }`);
    // Keeps saturated plastic saturated, where the film curve would wash it out.
    K.tonemapping_pars_fragment = K.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `
      vec3 CustomToneMapping(vec3 color) {
        color *= toneMappingExposure;
        float peak = max(color.r, max(color.g, color.b));
        if (peak < 0.76) return color;
        float to = 1.0 - 0.0576 / (peak - 0.52);
        return mix(vec3(to), color * to / peak, 1.0 / (0.15 * (peak - to) + 1.0));
      }`);
  }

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
    const n = 2 * s + 1, g = new THREE.BoxGeometry(w, h, d, n, n, n), p = g.attributes.position, q = g.attributes.normal, uv = g.attributes.uv;
    r = Math.min(r, w / 2, h / 2, d / 2);
    const at = (v, L) => { const i = Math.round((v / L + .5) * n), c = k => r * (1 - Math.tan(Math.PI / 4 * (1 - k / s))); return i <= s ? -L / 2 + c(i) : L / 2 - c(n - i); };
    for (let i = 0; i < p.count; i++) {
      const v = [at(p.getX(i), w), at(p.getY(i), h), at(p.getZ(i), d)], c = [w, h, d].map((L, k) => clamp(v[k], -(L / 2 - r), L / 2 - r));
      const e = v.map((a, k) => a - c[k]), l = Math.hypot(...e) || 1;
      const [x, y, z] = c.map((a, k) => a + e[k] / l * r);
      // Project each face back into its original rectangle after moving the vertices to the bevel.
      if (q.getX(i)) uv.setXY(i, .5 - q.getX(i) * z / d, .5 + y / h);
      else if (q.getY(i)) uv.setXY(i, .5 + x / w, .5 - q.getY(i) * z / d);
      else uv.setXY(i, .5 + q.getZ(i) * x / w, .5 + y / h);
      p.setXYZ(i, x, y, z); q.setXYZ(i, ...e.map(a => a / l));
    }
    return g;
  }
  const axisTurn = (g, axis) => axis === 'x' ? g.rotateZ(-Math.PI / 2) : axis === 'z' ? g.rotateX(Math.PI / 2) : g;
  const cyl = (r, len, axis = 'y', seg = 40, r2 = r) => axisTurn(new THREE.CylinderGeometry(r2, r, len, seg), axis);           // r = start end, r2 = far end
  const ring = (ro, ri, len, axis = 'y', seg = 48) => {                                                                            // hollow tube with crisp, slightly bevelled edges
    const c = Math.min(.025, (ro - ri) / 3, len / 3), h = len / 2;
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
  // One turn of wire around a rectangular iron core, in the xz plane.
  function winding(x, z, corner, wire) {
    const a = x - corner, b = z - corner;
    const loop = curve([[-a, 0, -z], [a, 0, -z], [x, 0, -b], [x, 0, b],
      [a, 0, z], [-a, 0, z], [-x, 0, b], [-x, 0, -b]], .18, true);
    return new THREE.TubeGeometry(loop, 48, wire, 8, true);
  }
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
  function glass(color = 0xbfd6e6, opacity = .28) {
    const m = new THREE.MeshStandardMaterial({ color, metalness: .1, roughness: .15, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
    // More reflection at grazing angles, clear down the middle so you can follow the moving parts.
    m.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        float edge = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        diffuseColor.a = min(1.0, diffuseColor.a * (0.58 + 2.1 * edge * edge));
        #include <opaque_fragment>
      `);
    };
    return m;
  }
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

  // Fixed copies share a single draw call. The callback places one copy in the parent's local coordinates.
  function repeat(parent, geometry, material, count, place) {
    const m = new THREE.InstancedMesh(geometry, material, count), o = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
      place(o, i, i * TAU / count); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
    }
    m.receiveShadow = true; parent.add(m); return m;
  }

  function texture(w, h, paint, repeat = [1, 1]) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
    return t;
  }

  // Engineering section lines in model units. They stay the same width on thin and thick cuts.
  function section(color, pitch) {
    const mat = metal(color, .22, .46);
    mat.map = texture(64, 64, c => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, 64, 64);
      c.strokeStyle = '#c3cbd1'; c.lineWidth = 5;
      for (const x of [-64, 0, 64]) { c.beginPath(); c.moveTo(x - 1, 65); c.lineTo(x + 65, -1); c.stroke(); }
    });
    mat.map.repeat.set(1 / pitch, 1 / pitch);
    mat.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
        #include <uv_vertex>
        vMapUv = (mapTransform * vec3(position.xy, 1.0)).xy;
      `);
    };
    return mat;
  }

  // Soft light falloff at a point of contact. Keep the moving cast shadows separate.
  function contact(parent, x, y, z, w, d, opacity = .35) {
    const map = contact.map ||= texture(128, 128, c => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      for (const [t, a] of [[0, 1], [.28, .8], [.6, .32], [.85, .06], [1, 0]]) g.addColorStop(t, 'rgba(255,255,255,' + a + ')');
      c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    });
    const m = mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map, color: 0x182b40, opacity, transparent: true, depthWrite: false, toneMapped: false }), parent, x, y, z);
    m.receiveShadow = false; m.renderOrder = -1; m.raycast = () => {};
    return m;
  }

  // An axial fan spins around x. Pitch decreases from the hub towards the faster moving tip.
  function fanBlade(radius) {
    const g = roundBox(.065, .9, .6, .031, 3), p = g.attributes.position, scale = radius / 1.1;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), t = y / .9 + .5, z = p.getZ(i) * (.48 + .62 * t), a = .8 - .46 * t;
      p.setXYZ(i, x * Math.cos(a) + z * Math.sin(a) + .46 * z * z,
        y + .65 - .58 * z * z, z * Math.cos(a) - x * Math.sin(a) - .21 * t * t);
    }
    g.computeVertexNormals();
    return g.scale(scale, scale, scale);
  }

  // Tyre, cast rim and lug nuts, with the outside face pointing along +z.
  function wheel(parent, radius, tyre, alloy, hub) {
    const w = group(parent); w.scale.setScalar(radius);
    const profile = [[.59, -.22], [.66, -.26], [.83, -.265], [.92, -.24], [.972, -.19], [.985, -.12],
      [.985, .12], [.972, .19], [.92, .24], [.83, .265], [.66, .26], [.59, .22], [.59, -.22]];
    mesh(lathe(profile, 64).rotateX(Math.PI / 2), tyre, w).renderOrder = 4;
    // Offset the two tread rows by half a pitch.
    repeat(w, box(.117, .028, .17), tyre, 80, (o, i, a) => {
      const side = i % 2 ? 1 : -1;
      o.position.set(-.98 * Math.sin(a), .98 * Math.cos(a), side * .095);
      o.rotation.set(0, side * .28, a, 'ZXY');
    }).renderOrder = 4;
    for (const r of [.705, .86]) mesh(new THREE.TorusGeometry(r, .011, 6, 64), tyre, w, 0, 0, .265).renderOrder = 4;
    mesh(ring(.633, .54, .45, 'z'), alloy, w);
    mesh(ring(.65, .59, .045, 'z'), alloy, w, 0, 0, .236);
    repeat(w, roundBox(.099, .47, .097, .025, 2), alloy, 10, (o, i) => {
      const a = Math.floor(i / 2) * TAU / 5, s = i % 2 ? 1 : -1;
      o.position.set(-.36 * Math.sin(a) + .072 * s * Math.cos(a), .36 * Math.cos(a) + .072 * s * Math.sin(a), .153);
      o.rotation.set(-.13, 0, a - s * .21, 'ZXY');
    });
    mesh(cyl(.185, .4, 'z'), alloy, w, 0, 0, .02);
    mesh(cyl(.088, .045, 'z'), hub, w, 0, 0, .235);
    repeat(w, cyl(.029, .04, 'z', 6), hub, 5, (o, i, a) => o.position.set(.132 * Math.sin(a), .132 * Math.cos(a), .233));
    return w;
  }

  // Keep names near the projected parts as the camera turns. Leave space for the
  // other visible names, and connect a displaced label back to its part.
  function placeTags(tags, camera, { w, h }, names) {
    const placed = [], visible = [], row = [];
    for (const q of tags) {
      const show = q.show && (q.cls !== 'part' || names);
      const p = show && q.at().clone().project(camera);
      const fit = /^(part|place|always|tip|pill)$/.test(q.cls);
      const hide = !show || (fit && (Math.abs(p.x) > 1.04 || Math.abs(p.y) > 1.04 || Math.abs(p.z) > 1));
      if (q.el.hidden !== hide) q.el.hidden = hide;
      if (hide) { if (q.line && !q.line.hidden) q.line.hidden = true; continue; }
      visible.push({ q, fit, x: (1 + p.x) * w / 2, y: (1 - p.y) * h / 2 });
    }
    // Batch the size reads before writing transforms. Text and font sizes can change.
    for (const t of visible) if (t.fit) {
      t.a = t.q.el.offsetWidth / 2; t.b = t.q.el.offsetHeight / 2;
      if (t.q.cls === 'pill') row.push(t);
    }
    // Keep the order of a row of buttons even when viewed nearly end-on.
    if (row.length > 1) {
      const pitch = 2 * Math.max(...row.map(t => t.a)) + 5, half = row.length * pitch / 2;
      if (half < w / 2 && row.some((t, i) => i && t.x - row[i - 1].x < pitch)) {
        const mid = clamp((row[0].x + row[row.length - 1].x) / 2, half, w - half);
        row.forEach((t, i) => { t.x = mid - half + (i + .5) * pitch; });
      }
    }
    for (const t of visible) {
      const { q, a, b } = t;
      let { x, y } = t;
      if (t.fit) {
        const gap = 4, left = a + gap, top = b + gap;
        if (q.side) x += q.side * (a + Math.min(24, h * .044));
        x = clamp(x, left, w - left); y = clamp(y, top, h - top);
        const free = (u, v) => !placed.some(r => Math.abs(r.x - u) < a + r.a + gap && Math.abs(r.y - v) < b + r.b + gap);
        if (!free(x, y)) {
          // The nearest opening along either axis starts at another label's edge.
          const cx = x, cy = y;
          let best = Infinity;
          const tryAt = (u, v) => {
            const d = (u - cx) ** 2 + (v - cy) ** 2;
            if (d < best && u >= left && u <= w - left && v >= top && v <= h - top && free(u, v)) {
              x = u; y = v; best = d;
            }
          };
          for (const r of placed) {
            tryAt(cx, r.y - r.b - top); tryAt(cx, r.y + r.b + top);
            tryAt(r.x - r.a - left, cy); tryAt(r.x + r.a + left, cy);
          }
        }
        placed.push({ x, y, a, b });
        if (q.cls === 'part') {
          const dx = t.x - x, dy = t.y - y, len = Math.hypot(dx, dy);
          const draw = Math.abs(dx) > a + 4 || Math.abs(dy) > b + 4;
          if (draw) {
            if (!q.line) {
              q.line = document.createElement('span');
              q.line.style.cssText = 'position:absolute;left:0;top:0;height:1.5px;background:#40566e;box-shadow:0 0 0 1px #fff9;transform-origin:left center;pointer-events:none';
              q.el.parentNode.querySelector('.tag').before(q.line);
            }
            q.line.style.width = len.toFixed(1) + 'px';
            q.line.style.transform = `translate(${x}px,${y}px) rotate(${Math.atan2(dy, dx)}rad)`;
          }
          if (q.line && q.line.hidden !== !draw) q.line.hidden = !draw;
        }
      }
      q.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  /* ---------- the 3D view ----------
     const V = Kit.stage({ view: 'view', az, el, azLim, elLim, zoomLim, fov, frame: () => boxes, shadow, build(V) { ... } });
     frame() returns the boxes that must stay visible, [{ x: [a, b], y: [a, b], z: [a, b] }]; return a smaller box to move in closer.
     If WebGL is missing, V.ok is false, build() is skipped and V.render() does nothing, so guard 3D-only updates with V.ok. */
  function studio(renderer, scene, span, rim = true) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;  // PCF respects the light's filter radius
    renderer.toneMapping = toy ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Bright strips against a grey surround define both edges of curved metal and glass.
    const room = new THREE.Scene(); room.background = new THREE.Color(toy ? 0x8a847a : 0x555f70);
    const lamp = (color, power, w, h, x, y, z) => {
      const panel = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide
      }), room, x, y, z);
      panel.lookAt(0, 0, 0);
    };
    lamp(0xfff6eb, 6, 13, 6, -3, 9, 3);
    lamp(0xe2f2ff, 4, 3, 12, 9, 2, 5);
    lamp(0xf3f9ff, 2.4, 5, 8, -9, 1, 5);
    lamp(0xe0f1ff, 5, 14, 3, 1, 4, -9);
    lamp(toy ? 0x8a7f70 : 0x455465, 1, 22, 20, 0, -9, 0);
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(room, .025).texture; pm.dispose();
    for (const m of room.children) { m.geometry.dispose(); m.material.dispose(); }

    const sun = new THREE.DirectionalLight(0xfff7eb, toy ? 1.9 : 2.15);
    sun.position.set(-5, 10, 7).multiplyScalar(span / 8); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = toy ? 5 : 2.4;
    sun.shadow.bias = -.00025; sun.shadow.normalBias = span * .002;
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: .1, far: span * 4 });
    scene.add(sun);
    if (rim) {
      const edge = new THREE.DirectionalLight(toy ? 0xfff0dc : 0xc2dfff, 1.05);
      edge.position.set(5, 4, -7); scene.add(edge);
    }
    return sun;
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
      const pointer = new THREE.Vector2(), targets = [], hits = [];
      const collectPart = m => { if (m.userData.part) targets.push(m); };
      const under = e => {
        const r = cv.getBoundingClientRect();
        pointer.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
        ray.setFromCamera(pointer, V.camera);
        // Parts can appear or be rebuilt. Skip hidden assemblies and decorative geometry before raycasting.
        V.scene.traverseVisible(collectPart);
        const h = ray.intersectObjects(targets, false, hits)[0];
        targets.length = hits.length = 0;
        return h && { name: h.object.userData.part, point: h.point };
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
      el.prepend(r.domElement);
      V.scene = new THREE.Scene();
      V.sun = studio(r, V.scene, o.shadow || 8, o.rim);
      V.camera = new THREE.PerspectiveCamera(o.fov || 26, 1, o.near || 1, o.far || 100);
      o.build(V);
      look(r.domElement); resize(); new ResizeObserver(() => { resize(); V.render(0); }).observe(el);   // a new size wipes the canvas, so repaint at once
      V.ok = true;
      V.render = dt => {
        aim(dt); r.render(V.scene, V.camera);
        placeTags(tags, V.camera, V.size, V.names);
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

  return { toy, $, clamp, lerp, ease, wrap, TAU, has3, calm, put, say, toggle, hold, slider, box, roundBox, cyl, ring, lathe, slab, curve, pipe, winding, creased, metal, matte, glass, glow, mesh, group, dots, repeat, texture, section, contact, fanBlade, wheel, studio, placeTags, stage, loop };
})();
