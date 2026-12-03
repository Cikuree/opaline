// Visualiseur 3D d'un skin Minecraft (WebGL 1, sans dépendance) : cliquer-glisser pour tourner autour,
// flèches du clavier, double-clic ou Origine pour revenir à la vue de départ.
// Un seul contexte WebGL par conteneur (réutilisé à chaque changement de skin) : les navigateurs en limitent le nombre.

const VS = `attribute vec3 p;attribute vec2 uv;attribute vec3 n;attribute float o;
uniform vec2 rot;uniform float aspect;
varying vec2 vUv;varying float vL;varying float vO;
vec3 turn(vec3 q){float cy=cos(rot.x),sy=sin(rot.x),cp=cos(rot.y),sp=sin(rot.y);
 q=vec3(cy*q.x+sy*q.z,q.y,-sy*q.x+cy*q.z);return vec3(q.x,cp*q.y-sp*q.z,sp*q.y+cp*q.z);}
void main(){vec3 q=turn(p-vec3(0.,16.,0.));vec3 m=turn(n);
 vL=.62+.38*max(dot(m,normalize(vec3(-.35,.55,.75))),0.);vUv=uv;vO=o;
 float w=60.-q.z;gl_Position=vec4(q.x*2.9/aspect,q.y*2.9,-q.z/40.*w,w);}`;
const FS = `precision mediump float;uniform sampler2D t;varying vec2 vUv;varying float vL;varying float vO;
void main(){vec4 c=texture2D(t,vUv);if(vO>.5&&c.a<.5)discard;gl_FragColor=vec4(c.rgb*vL,1.);}`;

// Faces d'un pavé : [rectangle de texture, 4 coins (haut-gauche, haut-droit, bas-droit, bas-gauche), normale].
// Le joueur regarde vers +Z ; son côté droit est en -X.
function faces(u, v, w, h, d) {
  return {
    top: [[u + d, v, w, d], [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]], [0, 1, 0]],
    bottom: [[u + d + w, v, w, d], [[-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1]], [0, -1, 0]],
    right: [[u, v + d, d, h], [[-1, 1, -1], [-1, 1, 1], [-1, -1, 1], [-1, -1, -1]], [-1, 0, 0]],
    front: [[u + d, v + d, w, h], [[-1, 1, 1], [1, 1, 1], [1, -1, 1], [-1, -1, 1]], [0, 0, 1]],
    left: [[u + d + w, v + d, d, h], [[1, 1, 1], [1, 1, -1], [1, -1, -1], [1, -1, 1]], [1, 0, 0]],
    back: [[u + 2 * d + w, v + d, w, h], [[1, 1, -1], [-1, 1, -1], [-1, -1, -1], [1, -1, -1]], [0, 0, -1]],
  };
}

function box(out, [cx, cy, cz], [w, h, d], [u, v], grow, texH, overlay, mirror) {
  const f = faces(u, v, w, h, d), half = [w / 2 + grow, h / 2 + grow, d / 2 + grow], e = 0.02;
  if (mirror) [f.left[0], f.right[0]] = [f.right[0], f.left[0]];
  for (const [[ru, rv, rw, rh], corners, nrm] of Object.values(f)) {
    let u0 = (ru + e) / 64, u1 = (ru + rw - e) / 64;
    if (mirror) [u0, u1] = [u1, u0];
    const v0 = (rv + e) / texH, v1 = (rv + rh - e) / texH;
    const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const k = corners[i];
      out.push(cx + k[0] * half[0], cy + k[1] * half[1], cz + k[2] * half[2], ...uvs[i], ...nrm, overlay ? 1 : 0);
    }
  }
}

/** Sommets du personnage (base opaque, puis seconde couche). Skins 64×32 : membres gauches en miroir, chapeau seul. */
function geometry(slim, legacy) {
  const a = slim ? 3 : 4, texH = legacy ? 32 : 64, out = [];
  const parts = [
    [[0, 28, 0], [8, 8, 8], [0, 0], [32, 0], 0.5],
    [[0, 18, 0], [8, 12, 4], [16, 16], [16, 32], 0.25],
    [[-(4 + a / 2), 18, 0], [a, 12, 4], [40, 16], [40, 32], 0.25],
    [[4 + a / 2, 18, 0], [a, 12, 4], legacy ? [40, 16] : [32, 48], [48, 48], 0.25, legacy],
    [[-2, 6, 0], [4, 12, 4], [0, 16], [0, 32], 0.25],
    [[2, 6, 0], [4, 12, 4], legacy ? [0, 16] : [16, 48], [0, 48], 0.25, legacy],
  ];
  for (const [c, s, uv, , , mirror] of parts) box(out, c, s, uv, 0, texH, false, mirror);
  parts.forEach(([c, s, , ov, grow], i) => { if (!legacy || i === 0) box(out, c, s, ov, grow, texH, true, false); });
  return new Float32Array(out);
}

const START = { yaw: 0.5, pitch: 0.12 };
const views = new WeakMap();

/** Visualiseur attaché à `host` (créé au premier appel), ou `null` si WebGL est indisponible. */
export function skinViewer(host) {
  if (views.has(host)) return views.get(host);
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl', { antialias: true, premultipliedAlpha: false });
  if (!gl) { views.set(host, null); return null; }
  c.tabIndex = 0; c.setAttribute('role', 'img');
  let prog, buf, tex, count = 0, img = null, slim = false, yaw = START.yaw, pitch = START.pitch, frame = 0, drag = null, label = 'Skin';

  const init = () => {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    gl.useProgram(prog);
    buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    [['p', 3, 0], ['uv', 2, 3], ['n', 3, 5], ['o', 1, 8]].forEach(([name, size, off]) => {
      const at = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, 36, off * 4);
    });
    tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
    gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);
    count = 0; if (img) upload();
  };
  const upload = () => {
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    const g = geometry(slim, img.height === 32); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, g, gl.STATIC_DRAW); count = g.length / 9;
  };
  const draw = () => {
    frame = 0;
    const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (!W || !H || gl.isContextLost()) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    gl.viewport(0, 0, W, H); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!count) return;
    gl.uniform2f(gl.getUniformLocation(prog, 'rot'), yaw, pitch); gl.uniform1f(gl.getUniformLocation(prog, 'aspect'), W / H);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  };
  const redraw = () => { if (!frame) frame = requestAnimationFrame(draw); };
  const turn = (dy, dp) => { yaw += dy; pitch = Math.max(-0.7, Math.min(0.7, pitch + dp)); redraw(); };
  const reset = () => { yaw = START.yaw; pitch = START.pitch; redraw(); };

  c.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY }; c.setPointerCapture(e.pointerId); c.classList.add('grab'); });
  c.addEventListener('pointermove', (e) => { if (!drag) return; turn((e.clientX - drag.x) * 0.012, (e.clientY - drag.y) * 0.008); drag = { x: e.clientX, y: e.clientY }; });
  const end = () => { drag = null; c.classList.remove('grab'); };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  c.addEventListener('dblclick', reset);
  c.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [-0.25, 0], ArrowRight: [0.25, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
    if (k) { e.preventDefault(); turn(...k); } else if (e.key === 'Home') { e.preventDefault(); reset(); }
  });
  c.addEventListener('webglcontextlost', (e) => e.preventDefault());
  c.addEventListener('webglcontextrestored', () => { init(); redraw(); });
  new ResizeObserver(redraw).observe(c);
  init(); host.replaceChildren(c);

  const view = {
    /** Affiche la texture `dataUrl` (PNG 64×64 ou 64×32) ; `null` vide la vue. */
    set(dataUrl, isSlim, name) {
      label = name || 'Skin'; slim = !!isSlim;
      c.setAttribute('aria-label', `${label} en 3D, bras ${slim ? 'fins' : 'classiques'}. Glisse ou utilise les flèches pour tourner autour.`);
      if (!dataUrl) { img = null; count = 0; return redraw(); }
      if (img && img.dataset.src === dataUrl) { upload(); return redraw(); }
      const im = new Image();
      im.onload = () => { if (im !== pendingImg) return; img = im; img.dataset.src = dataUrl; upload(); redraw(); };
      pendingImg = im; im.src = dataUrl;
    },
    reset,
  };
  let pendingImg = null;
  views.set(host, view);
  return view;
}
