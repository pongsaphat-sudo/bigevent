// A book drawn with WebGL 2. Pages bend along a curve and follow the finger; no library.
// Units are CSS pixels: x to the right from the spine, y down, z towards the reader.
// It only draws while something moves, so an open book at rest costs nothing.

const COLS = 56;
const ROWS = 12;
const EDGE_STEPS = 24;
const REST = [0, 0, 0];

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const smooth = (value) => { const a = clamp(value, 0, 1); return a * a * (3 - 2 * a); };

// How far the paper has turned at distance s from the spine. The outer edge leads (lag), and the corner
// that was grabbed leads the other one (skew). The shader below uses the same formula.
function angleAt(s, v, t, lag, skew) {
  const local = clamp(t + skew * v * t * (1 - t), 0, 1);
  return Math.PI * smooth(local * (1 + lag) - lag * (1 - s));
}

// A page lies on the stiff back cover (under) when that comes up below it.
function outline(v, t, lag, skew, under = REST) {
  let x = 0, z = 0, min = 0, max = 0, top = 0;
  for (let i = 0; i < EDGE_STEPS; i += 1) {
    const s = (i + 0.5) / EDGE_STEPS, angle = Math.max(angleAt(s, v, t, lag, skew), angleAt(s, v, ...under));
    x += Math.cos(angle) / EDGE_STEPS;
    z += Math.sin(angle) / EDGE_STEPS;
    min = Math.min(min, x); max = Math.max(max, x); top = Math.max(top, z);
  }
  return { x, z, min, max, top };
}

const PLACE = `
uniform vec2 uView; uniform float uDistance; uniform vec4 uPlace; uniform vec2 uTilt;
vec4 place(vec3 p) {
  p.x += uPlace.w;
  p = vec3(p.x * cos(uTilt.y) + p.z * sin(uTilt.y), p.y, p.z * cos(uTilt.y) - p.x * sin(uTilt.y));
  p = vec3(p.x, p.y * cos(uTilt.x) - p.z * sin(uTilt.x), p.y * sin(uTilt.x) + p.z * cos(uTilt.x)) * uPlace.z;
  float w = 1.0 - p.z / uDistance;
  vec2 q = p.xy + uPlace.xy * w;
  return vec4(q.x * 2.0 / uView.x, -q.y * 2.0 / uView.y, -p.z / (uDistance * 1.2) * w, w);
}`;

const PAGE_VERTEX = `#version 300 es
precision highp float;
in vec2 aPos;
uniform vec2 uPage; uniform vec3 uTurn, uUnder; uniform float uRank;   // turn: how far, lag, skew
${PLACE}
out vec2 vUv; out vec3 vNormal;
const float PI = 3.14159265;
float turned(float s, float v, vec3 t) {
  float local = clamp(t.x + t.z * v * t.x * (1.0 - t.x), 0.0, 1.0);
  return clamp(local * (1.0 + t.y) - t.y * (1.0 - s), 0.0, 1.0);
}
float angleAt(float s, float v) {
  float a = max(turned(s, v, uTurn), turned(s, v, uUnder));
  return PI * a * a * (3.0 - 2.0 * a);
}
void main() {
  float s = aPos.x, v = aPos.y, x = s, z = 0.0;
  vNormal = vec3(0.0, 0.0, 1.0);
  if (uTurn.x >= 1.0) { x = -s; vNormal.z = -1.0; }
  else if (uTurn.x > 0.0) {
    x = 0.0;
    for (int i = 0; i < 20; i++) { float a = angleAt(s * (float(i) + 0.5) / 20.0, v); x += cos(a); z += sin(a); }
    x *= s / 20.0; z *= s / 20.0;
    float a = angleAt(s, v);
    vNormal = vec3(-sin(a), 0.0, cos(a));
  }
  vUv = vec2(s, v * 0.5 + 0.5);
  gl_Position = place(vec3(x * uPage.x, v * uPage.y * 0.5, z * uPage.x + uRank));
}`;

const PAGE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv; in vec3 vNormal;
uniform sampler2D uFront, uBack;
uniform vec2 uPage; uniform vec2 uReady; uniform float uSingle, uGutter, uHinge, uAlpha;
out vec4 color;
const vec3 PAPER = vec3(0.976, 0.966, 0.945);
void main() {
  bool front = gl_FrontFacing;
  vec3 ink = PAPER;
  if (front) { if (uReady.x > 0.5) ink = texture(uFront, vUv, -0.5).rgb; }
  else if (uSingle > 0.5) { if (uReady.x > 0.5) ink = mix(PAPER, texture(uFront, vUv, 1.0).rgb, 0.14); }
  else if (uReady.y > 0.5) ink = texture(uBack, vec2(1.0 - vUv.x, vUv.y), -0.5).rgb;
  vec3 n = normalize(front ? vNormal : -vNormal);
  vec3 light = normalize(vec3(-0.42, -0.3, 1.0));
  float lit = dot(n, light) / light.z;                       // 1.0 for a page lying flat
  float shade = clamp(0.36 + 0.64 * lit, 0.3, 1.1);
  if (!front && uSingle > 0.5) shade = 0.5 + 0.5 * shade;     // a phone shows mostly the back of the sheet
  shade += 0.1 * (1.0 - abs(n.z)) * step(uHinge, 0.5);       // light through thin paper
  float px = vUv.x * uPage.x;
  shade *= 1.0 - uGutter * (0.2 * exp(-px / 8.0) + 0.09 * exp(-px / 48.0));
  shade *= 1.0 - uHinge * (0.17 * smoothstep(0.011, 0.0, abs(vUv.x - 0.038)) + 0.1 * exp(-px / 7.0));
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;  // hides banding in the soft shadows
  color = vec4(ink * shade + grain * step(0.0005, 1.0 - shade) / 160.0, 1.0) * uAlpha;
}`;

const FLAT_VERTEX = `#version 300 es
precision highp float;
in vec2 aPos;
uniform vec4 uRect; uniform float uRank;
${PLACE}
out vec2 vAt;
void main() {
  vAt = mix(uRect.xy, uRect.zw, vec2(aPos.x, aPos.y * 0.5 + 0.5));
  gl_Position = place(vec3(vAt, uRank));
}`;

const FLAT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
uniform int uMode; uniform vec4 uShape; uniform vec3 uSoft;
out vec4 color;
void main() {
  if (uMode == 0) {                                          // shadow of the whole book
    vec2 q = abs(vAt - uShape.xy) - uShape.zw;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float a = 1.0 - smoothstep(-uSoft.x, uSoft.x, d);
    color = vec4(0.0, 0.0, 0.0, a * a * uSoft.y);
  } else if (uMode == 1) {                                   // shadow of a lifted page on the pages below
    float v = clamp(vAt.y / uSoft.z * 0.5 + 0.5, 0.0, 1.0);
    float l = mix(uShape.x, uShape.y, v), r = mix(uShape.z, uShape.w, v), b = uSoft.x;
    float a = smoothstep(l - b, l + b * 0.35, vAt.x) * (1.0 - smoothstep(r - b * 0.35, r + b, vAt.x));
    color = vec4(0.0, 0.0, 0.0, a * uSoft.y);
  } else {                                                   // the block of pages seen at the side
    float line = 0.5 + 0.5 * sin(vAt.x * 4.2);
    color = vec4(vec3(0.84, 0.81, 0.75) * (0.72 + 0.24 * line), 1.0);
  }
}`;

// Starts and lands softly. At ring 1 it never overshoots; below 1 it bounces a little before it rests.
class Spring {
  constructor(value, speed) { this.x = value; this.v = 0; this.goal = value; this.speed = speed; this.ring = 1; }
  set(value) { this.x = value; this.goal = value; this.v = 0; }
  step(dt, near) {
    if (this.x === this.goal && this.v === 0) return false;
    const d = this.x - this.goal, pull = this.speed * this.ring, e = Math.exp(-pull * dt);
    if (this.ring < 1) {
      const swing = this.speed * Math.sqrt(1 - this.ring ** 2), c = (this.v + pull * d) / swing, cos = Math.cos(swing * dt), sin = Math.sin(swing * dt);
      this.x = this.goal + (d * cos + c * sin) * e;
      this.v = ((c * swing - pull * d) * cos - (d * swing + pull * c) * sin) * e;
    } else {
      const c = this.v + pull * d;
      this.x = this.goal + (d + c * dt) * e;
      this.v = (c - pull * (d + c * dt)) * e;
    }
    if (Math.abs(this.x - this.goal) < near && Math.abs(this.v) < near * 12) { this.x = this.goal; this.v = 0; }
    return true;
  }
}

// Page size for a given window. Two pages side by side when that does not make the text much smaller.
export function layoutBook(width, height, ratio) {
  const phone = width < 700 || height < 480;
  const top = phone ? 60 : 72, bottom = phone ? 84 : 92, side = phone ? 14 : 64;
  const roomX = width - side * 2, roomY = height - top - bottom;
  const one = Math.min(roomX, roomY / ratio), two = Math.min(roomX / 2, roomY / ratio);
  const single = two < one * 0.75;
  const pageWidth = Math.max(80, Math.floor(single ? one : two));
  return { single, width: pageWidth, height: Math.round(pageWidth * ratio), y: Math.round((top - bottom) / 2) };
}

export const pixelRatio = (width, height) => Math.min(window.devicePixelRatio || 1, width * height < 500000 ? 3 : 2);

export class Book {
  constructor(canvas, { still = false, onTurn = () => {}, onSettle = () => {}, onZoom = () => {}, onTouch = () => {} } = {}) {
    Object.assign(this, { canvas, still, onTurn, onSettle, onZoom, onTouch });
    this.count = 1; this.ratio = 1.414; this.position = 0;
    this.pages = new Map();
    this.leaves = [];
    this.skipped = new Set();
    this.view = { x: new Spring(0, 14), y: new Spring(0, 14), zoom: new Spring(1, 14) };
    this.flight = new Spring(1, 10.5);   // 0 = on the shelf, 1 = open in front of the reader
    this.from = null; this.landing = null;
    this.pointers = new Map();
    this.raf = 0; this.last = 0;
    this.gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
    if (this.gl) this.setup(); else this.flat = canvas.getContext('2d');
    canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.pages.clear(); this.setup(); this.onSettle(); this.wake(); });
    this.listen();
    this.rebuild();
  }

  setup() {
    const gl = this.gl;
    const program = (vertex, fragment) => {
      const made = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(made, shader);
      }
      gl.bindAttribLocation(made, 0, 'aPos');
      gl.linkProgram(made);
      if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Book shader: ${gl.getProgramInfoLog(made)}`);
      const at = {};
      for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i += 1) {
        const { name } = gl.getActiveUniform(made, i);
        at[name] = gl.getUniformLocation(made, name);
      }
      return { made, at };
    };
    this.pageProgram = program(PAGE_VERTEX, PAGE_FRAGMENT);
    this.flatProgram = program(FLAT_VERTEX, FLAT_FRAGMENT);
    const points = [], order = [];
    for (let row = 0; row <= ROWS; row += 1) for (let col = 0; col <= COLS; col += 1) points.push(col / COLS, (row / ROWS) * 2 - 1);
    for (let row = 0; row < ROWS; row += 1) for (let col = 0; col < COLS; col += 1) {
      const a = row * (COLS + 1) + col, b = a + COLS + 1;
      order.push(a, a + 1, b, b, a + 1, b + 1);
    }
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(order), gl.STATIC_DRAW);
    this.indices = order.length;
    this.anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    this.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([249, 246, 241, 255]));
    gl.frontFace(gl.CW);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }

  /* ---- what is where ---- */

  get max() { return this.single ? this.count - 1 : Math.floor(this.count / 2); }
  get zoom() { return this.view.zoom.goal; }
  get page() { return this.single ? this.position + 1 : Math.max(1, this.position * 2); }

  pagesAt(position) {
    const list = this.single ? [position + 1] : [position * 2, position * 2 + 1];
    return list.filter((number) => number >= 1 && number <= this.count);
  }

  positionOf(page) { return this.single ? page - 1 : Math.floor(page / 2); }
  sides(leaf) { return this.single ? [leaf + 1, 0] : [leaf * 2 + 1, leaf * 2 + 2]; }
  stiff(leaf) { return !this.single && (leaf === 0 || (this.count % 2 === 0 && leaf === this.leaves.length - 1)); }
  lag(leaf) { return this.stiff(leaf) ? 0.14 : this.single ? 0.72 : 0.86; }

  shift(at = (leaf) => this.leaves[leaf]?.x ?? 0) {
    if (this.single) return -this.width / 2;
    const closed = 1 - smooth(at(0));
    const ended = this.count % 2 === 0 ? smooth(at(this.leaves.length - 1)) : 0;
    return (ended - closed) * this.width / 2;
  }

  rebuild() {
    this.leaves = Array.from({ length: this.single ? this.count : Math.ceil(this.count / 2) }, (_, leaf) => {
      const spring = new Spring(leaf < this.position ? 1 : 0, 7.4);
      return Object.assign(spring, { skew: 0.25, peek: 0, wait: 0, held: false });
    });
    this.leaves.forEach((leaf, index) => { if (this.stiff(index)) leaf.speed = 5.4; });
    this.skipped.clear();
    this.drag = null;
  }

  resize(width, height) {
    const page = this.page, before = `${this.single}|${this.width}|${this.count}`;
    const next = layoutBook(width, height, this.ratio);
    this.viewWidth = width; this.viewHeight = height; this.dpr = pixelRatio(width, height);
    Object.assign(this, { single: next.single, width: next.width, height: next.height, centre: next.y });
    const [w, h] = [Math.round(width * this.dpr), Math.round(height * this.dpr)];
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.position = clamp(this.positionOf(page), 0, this.max);
    if (before !== `${this.single}|${this.width}|${this.count}`) { this.rebuild(); this.setZoom(1, 0, 0, true); }
    this.draw();
  }

  describe(count, ratio) {
    const page = this.page, cover = this.leaves[0];
    this.count = count; this.ratio = ratio;
    this.position = this.positionOf(page);
    this.rebuild();
    if (this.viewWidth) this.resize(this.viewWidth, this.viewHeight);
    // The cover may be ajar already while the file arrives.
    if (cover?.peek && this.max > 0 && !this.single) { const { x, v, skew, peek } = cover; Object.assign(this.leaves[0], { x, v, skew, peek }); }
  }

  // Another book on the same canvas.
  reset(ratio) {
    this.keepOnly([]);
    this.count = 1; this.ratio = ratio; this.position = 0; this.inside = null; this.landing = null;
    this.from = null; this.flight.set(1);
    this.rebuild();
    if (this.viewWidth) this.setZoom(1, 0, 0, true);
  }

  /* ---- page pictures ---- */

  pixelWidth(zoom = 1) { return Math.round(this.width * this.dpr * zoom); }
  sharpness(number) { return this.pages.get(number)?.width ?? 0; }

  setPage(number, source, width = source.width, draft = false) {
    const old = this.pages.get(number);
    if (this.flat) { this.pages.set(number, { source, width: draft ? 1 : width }); this.wake(); return; }
    if (this.lost) return;
    const gl = this.gl, texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.anisotropy) gl.texParameterf(gl.TEXTURE_2D, this.anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    if (old) gl.deleteTexture(old.texture);
    this.pages.set(number, { texture, width: draft ? 1 : width });
    this.wake();
  }

  keepOnly(numbers) {
    const keep = new Set(numbers);
    for (const [number, page] of this.pages) {
      if (keep.has(number)) continue;
      if (page.texture) this.gl.deleteTexture(page.texture);
      this.pages.delete(number);
    }
  }

  /* ---- turning ---- */

  go(position) {
    const target = clamp(position, 0, this.max), start = this.position;
    if (target === start) return false;
    this.position = target;
    const forward = target > start;
    const changed = [];
    for (let leaf = Math.min(start, target); leaf < Math.max(start, target); leaf += 1) changed.push(leaf);
    if (!forward) changed.reverse();
    this.leaves.forEach((leaf) => { leaf.peek = 0; });
    // Back and forth in long jumps: a page still landing from the last jump lands now, or it would hide this one.
    const stuck = this.leaves.filter((leaf, i) => !this.skipped.has(i) && !leaf.held && (forward ? i > changed.at(-1) && leaf.x > 0 : i < changed.at(-1) && leaf.x < 1));
    if (stuck.length && changed.some((index) => this.leaves[index].x === (forward ? 0 : 1))) {
      stuck.forEach((leaf) => { leaf.x = leaf.goal; leaf.v = 0; leaf.wait = 0; });
      this.skipped.clear();
    }
    const skew = this.lean(0.25);
    changed.forEach((index, order) => {
      const leaf = this.leaves[index];
      leaf.goal = forward ? 1 : 0;
      leaf.held = false;
      if (leaf.x === 0 || leaf.x === 1) leaf.skew = skew;
      // A long jump riffles a few pages instead of turning every one of them.
      const flying = ({ x }, i) => !this.skipped.has(i) && (forward ? i > index && x > 0 : i < index && x < 1);
      const late = leaf.x === (forward ? 0 : 1) && this.leaves.some(flying);
      const seen = !late && (changed.length <= 5 || order === 0 || order >= changed.length - 3);
      this.skipped.delete(index);
      if (this.still || !seen) { leaf.x = leaf.goal; leaf.v = 0; if (!this.still) this.skipped.add(index); }
      const slot = changed.length <= 5 ? order : Math.max(0, order - (changed.length - 4));
      leaf.wait = this.still ? 0 : slot * 0.075;
    });
    if (this.zoom > 1) this.setZoom(this.zoom, 0, this.panLimit(this.zoom).y);
    this.onTurn();
    this.wake();
    return true;
  }

  next() { return this.go(this.position + 1); }
  previous() { return this.go(this.position - 1); }

  // Lift the corner of the next page a little to show that it turns.
  hint() {
    if (this.still || this.position !== 0 || this.max < 1 || this.drag) return;
    const leaf = this.leaves[0];
    leaf.skew = 0.9; leaf.peek = 0.27; this.wake();
    window.setTimeout(() => { if (leaf.peek === 0.27) { leaf.peek = 0; this.wake(); } }, 560);
  }

  shelf(box) {
    return {
      x: box.left + box.width / 2 - this.viewWidth / 2,
      y: box.top + box.height / 2 - this.viewHeight / 2,
      scale: box.height / this.height,
      tilt: box.tilt ?? 0, pitch: box.pitch ?? 0,
    };
  }

  // Off the shelf and into the reader's hands. The cover keeps the gap (ajar) it had on the shelf.
  flyFrom(box) {
    this.landing = null;
    if (this.still || !box) { this.from = null; this.flight.set(1); this.draw(); return; }
    this.from = this.shelf(box);
    Object.assign(this.flight, { x: 0, v: 0, goal: 1, speed: 10.5, ring: 0.66 });
    if (box.ajar > 0.02 && !this.single && this.position === 0) {
      let low = 0, high = 0.5;
      for (let i = 0; i < 14; i += 1) { const t = (low + high) / 2, { x, z } = outline(0, t, this.lag(0), 0); if (Math.atan2(z, x) < box.ajar) low = t; else high = t; }
      Object.assign(this.leaves[0], { x: low, v: 0, skew: 0, peek: low });
    }
    this.draw(); this.wake();
  }

  // Close the book and put it back. All pages come over as one block: the cover, lined with the page that lay open.
  flyTo(box, landed) {
    const last = this.leaves.length - 1, place = this.position;
    this.landing = landed;
    this.drag = null; this.pinch = null; this.pointers.clear();
    this.leaves.forEach((leaf, i) => {
      Object.assign(leaf, { goal: 0, peek: 0, wait: 0, held: false });
      if (i > 0 && i < place && !(i === last && leaf.x === 1)) { leaf.x = 0; leaf.v = 0; this.skipped.add(i); }
      leaf.speed = 13;
    });
    this.inside = place > 1 && !this.single && this.leaves[last].x < 1 ? place * 2 : null;
    this.position = 0;
    this.setZoom(1, 0, 0);
    this.from = this.shelf(box);
    Object.assign(this.flight, { goal: 0, speed: 14.5, ring: 1 });
    this.wake();
  }

  // Back on the shelf: ready to be taken off again.
  rest() {
    this.landing = null; this.inside = null; this.position = 0; this.from = null; this.flight.set(1);
    this.rebuild(); this.setZoom(1, 0, 0, true); this.onTurn();
  }

  /* ---- zoom ---- */

  panLimit(zoom) {
    const wide = this.width * (this.single ? 1 : 2) * zoom, tall = this.height * zoom;
    return { x: Math.max(0, (wide - this.viewWidth) / 2 + 24), y: Math.max(0, (tall - this.viewHeight) / 2 + 96) };
  }

  setZoom(zoom, x, y, now = false) {
    const next = clamp(zoom, 1, 4), limit = next <= 1.001 ? { x: 0, y: 0 } : this.panLimit(next);
    const values = { zoom: next, x: clamp(x, -limit.x, limit.x), y: clamp(y, -limit.y, limit.y) };
    for (const key of Object.keys(values)) {
      if (now || this.still) this.view[key].set(values[key]); else this.view[key].goal = values[key];
    }
    this.onZoom();
    this.wake();
  }

  // Keep the point under the finger or cursor where it is.
  zoomAt(zoom, clientX = this.viewWidth / 2, clientY = this.viewHeight / 2, now = false) {
    const next = clamp(zoom, 1, 4), ratio = next / this.view.zoom.goal;
    const px = clientX - this.viewWidth / 2, py = clientY - this.viewHeight / 2 - this.centre;
    this.setZoom(next, px - (px - this.view.x.goal) * ratio, py - (py - this.view.y.goal) * ratio, now);
  }

  /* ---- fingers and mouse ---- */

  listen() {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', (event) => this.down(event));
    canvas.addEventListener('pointermove', (event) => this.move(event));
    canvas.addEventListener('pointerup', (event) => this.up(event));
    canvas.addEventListener('pointercancel', (event) => this.up(event, true));
    canvas.addEventListener('pointerleave', () => this.peek(0));
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      if (event.ctrlKey) this.zoomAt(this.view.zoom.goal * Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY, true);
      else if (this.zoom > 1) this.setZoom(this.zoom, this.view.x.goal - event.deltaX, this.view.y.goal - event.deltaY, true);
    }, { passive: false });
  }

  edge(leafIndex, t) {
    const leaf = this.leaves[leafIndex];
    const x = outline(0, t, this.lag(leafIndex), leaf.skew).x * this.width;
    return x + this.shift((index) => (index === leafIndex ? t : this.leaves[index]?.x ?? 0));
  }

  down(event) {
    if (event.button !== 0 || this.flight.x < 0.9 || this.landing) return;
    this.onTouch();
    // The first finger down means that no other is: one whose end never arrived would turn every swipe into a pinch.
    if (event.isPrimary && this.pointers.size) {
      if (this.drag?.leaf !== undefined) this.release(true);
      this.pointers.clear(); this.pinch = null; this.drag = null;
    }
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try { this.canvas.setPointerCapture(event.pointerId); } catch { /* the finger is gone already */ }
    this.peek(0);
    if (this.pointers.size === 2) {
      if (this.drag?.leaf !== undefined) this.release(true);
      const [a, b] = [...this.pointers.values()];
      this.drag = null;
      this.pinch = { gap: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.view.zoom.x, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.view.zoom.set(this.view.zoom.x);
      return;
    }
    this.drag = { x: event.clientX, y: event.clientY, at: event.timeStamp, trail: [[event.timeStamp, event.clientX]], panX: this.view.x.goal, panY: this.view.y.goal };
  }

  move(event) {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) { if (event.pointerType === 'mouse') this.hover(event); return; }
    pointer.x = event.clientX; pointer.y = event.clientY;
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()], x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      this.view.x.set(this.view.x.goal + x - this.pinch.x); this.view.y.set(this.view.y.goal + y - this.pinch.y);
      this.pinch.x = x; this.pinch.y = y;
      this.zoomAt(this.pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(40, this.pinch.gap), x, y, true);
      return;
    }
    const drag = this.drag;
    if (!drag) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (this.zoom > 1.001) {
      if (Math.hypot(dx, dy) > 5) drag.panned = true;
      if (drag.panned) this.setZoom(this.zoom, drag.panX + dx, drag.panY + dy, true);
      return;
    }
    drag.trail.push([event.timeStamp, event.clientX]);
    while (drag.trail.length > 2 && event.timeStamp - drag.trail[0][0] > 90) drag.trail.shift();
    if (drag.leaf === undefined) {
      if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(dy) * 0.8) return;
      const forward = dx < 0, index = forward ? this.position : this.position - 1;
      if (index < 0 || (forward && this.position >= this.max)) return;
      const leaf = this.leaves[index], at = drag.x - this.viewWidth / 2 - this.shift();
      const low = this.single ? 0 : -this.width, reach = forward ? clamp(at, this.width * 0.4, this.width) - low : this.width - clamp(at, low, this.single ? this.width * 0.55 : -this.width * 0.4);
      Object.assign(drag, { leaf: index, forward, pull: (2 * this.width) / reach, startX: event.clientX });
      if (leaf.x === 0 || leaf.x === 1) leaf.skew = this.lean(clamp((drag.y - this.viewHeight / 2 - this.centre) / (this.height / 2), -1, 1) * 0.6);
      leaf.held = true; leaf.wait = 0; leaf.v = 0;
      drag.edge = this.edge(index, leaf.x);
    }
    const leaf = this.leaves[drag.leaf], target = drag.edge + (event.clientX - drag.startX) * drag.pull;
    let low = 0, high = 1;
    for (let i = 0; i < 16; i += 1) { const middle = (low + high) / 2; if (this.edge(drag.leaf, middle) > target) low = middle; else high = middle; }
    leaf.track = clamp((low + high) / 2, 0.002, 0.998);
    this.wake();
  }

  release(cancelled) {
    const { leaf: index, forward, trail, startX, pull } = this.drag, leaf = this.leaves[index];
    const [first, last] = [trail[0], trail.at(-1)];
    const speed = (last[1] - first[1]) / Math.max(8, last[0] - first[0]) * (forward ? -1 : 1);   // px per ms, positive = keeps going
    const done = (last[1] - startX) * pull / (this.width * 2) * (forward ? -1 : 1);   // share of the way the finger has gone
    const turn = !cancelled && speed > -0.2 && (speed > 0.3 || done > 0.4);
    leaf.held = false;
    leaf.goal = turn === forward ? 1 : 0;
    leaf.v = clamp(speed * 1000 / (this.width * 2), -4, 4) * (forward ? 1 : -1);
    if (turn) { this.position += forward ? 1 : -1; this.onTurn(); }
    this.wake();
  }

  up(event, cancelled = false) {
    if (!this.pointers.delete(event.pointerId)) return;
    if (this.pinch) {
      if (this.pointers.size === 0) { this.pinch = null; if (this.view.zoom.x < 1.2) this.setZoom(1, 0, 0); }
      return;
    }
    const drag = this.drag;
    if (!drag) return;
    if (drag.leaf !== undefined) {
      // A finger that stopped before letting go has no speed left.
      drag.trail.push([event.timeStamp, cancelled ? drag.trail.at(-1)[1] : event.clientX]);
      while (drag.trail.length > 2 && event.timeStamp - drag.trail[0][0] > 90) drag.trail.shift();
      this.release(cancelled);
    } else if (!cancelled && drag.panned) {
      // Zoomed in, a swipe moves the page; one that goes well past its edge turns it.
      const dx = event.clientX - drag.x, past = Math.abs(drag.panX + dx) - this.panLimit(this.zoom).x;
      if (past > 60 && Math.abs(dx) > Math.abs(event.clientY - drag.y) * 1.5) { if (dx < 0) this.next(); else this.previous(); }
    } else if (!cancelled && !drag.panned && this.zoom <= 1.001 && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 9) {
      const x = event.clientX - this.viewWidth / 2;
      if (this.single ? x < -this.viewWidth * 0.18 : x < this.shift()) this.previous(); else this.next();
    }
    this.drag = null;
  }

  hover(event) {
    if (this.still || this.zoom > 1.001 || this.flight.x < 0.97 || this.landing) return;
    const x = event.clientX - this.viewWidth / 2 - this.shift(), y = event.clientY - this.viewHeight / 2 - this.centre;
    const near = Math.min(110, this.width * 0.24), inside = Math.abs(y) < this.height / 2 + 10;
    const right = inside && x > this.width - near && x < this.width + 24 && this.position < this.max;
    const left = inside && !this.single && x < -this.width + near && x > -this.width - 24 && this.position > 0;
    this.canvas.style.cursor = right || left ? 'grab' : 'default';
    this.peek(right ? 1 : left ? -1 : 0, clamp(y / (this.height / 2), -1, 1) < 0 ? -0.9 : 0.9);
  }

  peek(side, skew = 0.9) {
    const index = side > 0 ? this.position : side < 0 ? this.position - 1 : -1;
    let changed = false;
    this.leaves.forEach((leaf, i) => {
      const lift = i === index ? (this.stiff(i) ? 0.05 : 0.085) : 0;
      if (leaf.peek === lift || leaf.held) return;
      if (lift && leaf.x !== leaf.goal) return;
      leaf.peek = lift; if (lift) leaf.skew = skew;
      changed = true;
    });
    if (changed) this.wake();
  }

  /* ---- drawing ---- */

  get busy() { return this.raf !== 0; }

  wake() {
    if (this.raf || !this.viewWidth) return;
    this.raf = window.requestAnimationFrame((now) => this.frame(now));
  }

  frame(now) {
    const dt = this.last ? clamp((now - this.last) / 1000, 0.001, 0.034) : 0.016;
    this.last = now;
    const moving = this.step(dt);
    this.draw();
    if (this.landing && this.flight.x < 0.005 && this.leaves[0].x < 0.01) { const landed = this.landing; this.landing = null; landed(); }
    if (moving) { this.raf = window.requestAnimationFrame((next) => this.frame(next)); return; }
    this.raf = 0; this.last = 0;
    this.skipped.clear();
    this.onSettle();
  }

  step(dt) {
    let moving = false;
    this.leaves.forEach((leaf) => {
      if (leaf.held) {
        const before = leaf.x;
        leaf.x += ((leaf.track ?? leaf.x) - leaf.x) * (1 - Math.exp(-38 * dt));
        if (Math.abs(leaf.x - before) > 0.0002) moving = true;
        return;
      }
      if (leaf.wait > 0) { leaf.wait -= dt; moving = true; return; }
      const goal = leaf.goal;
      leaf.goal = goal ? 1 - leaf.peek : leaf.peek;
      if (leaf.step(dt, 0.002)) moving = true;
      leaf.goal = goal;
    });
    // Pages never pass through each other: a later leaf that comes over pushes the one before it along.
    // Pages that a long jump leaves out are not drawn, so they do not push.
    let after = -1;
    for (let i = this.leaves.length - 1; i >= 0; i -= 1) {
      if (this.skipped.has(i)) continue;
      const leaf = this.leaves[i];
      if (after >= 0 && this.leaves[after].x > 0 && leaf.x < 1) leaf.x = Math.max(leaf.x, this.clearance(i, after));
      after = i;
    }
    for (const key of ['x', 'y']) if (this.view[key].step(dt, 0.05)) moving = true;
    if (this.view.zoom.step(dt, 0.0005)) moving = true;
    if (this.flight.step(dt, 0.0015)) moving = true;
    return moving;
  }

  // The stiff back cover, when it is in the air below a soft page.
  under(index) {
    const last = this.leaves.length - 1, cover = this.leaves[last];
    return index < last && this.stiff(last) && !this.stiff(index) && cover.x < 1 ? [cover.x, this.lag(last), cover.skew] : REST;
  }

  // How far leaf i must be turned to stay above a later leaf everywhere: a stiff cover bends less than paper, and
  // the two may lean differently. Along the width both are straight lines cut off at 0 and 1, so the corners decide.
  clearance(i, after) {
    const own = this.lag(i), other = Math.max(own, this.lag(after)), leaf = this.leaves[i], { x, skew } = this.leaves[after];
    let least = 0;
    for (const v of [-1, -0.5, 0, 0.5, 1]) {
      const lead = clamp(x + skew * v * x * (1 - x), 0, 1) * (1 + other), k = leaf.skew * v;
      for (const inward of [0, 1, clamp(lead / other, 0, 1), clamp((lead - 1) / other, 0, 1)]) {
        const height = lead - other * inward;
        if (height < 0) continue;
        const local = clamp((Math.min(1, height) + own * inward) / (1 + own), 0, 1);
        least = Math.max(least, Math.abs(k) < 0.001 ? local : (1 + k - Math.sqrt((1 + k) ** 2 - 4 * k * local)) / (2 * k));
      }
    }
    return Math.min(1, least);
  }

  // Leaves in the air together lean the same way.
  lean(skew) { return this.leaves.find((leaf) => leaf.x > 0 && leaf.x < 1 && !leaf.peek)?.skew ?? skew; }

  scene() {
    const moving = [];
    this.leaves.forEach((leaf, index) => { if (leaf.x > 0 && leaf.x < 1) moving.push(index); });
    let left = -1, right = -1;
    this.leaves.forEach((leaf, index) => {
      if (this.skipped.has(index) && moving.length) return;
      if (leaf.x === 1 && (!moving.length || index < moving[0])) left = index;
      if (leaf.x === 0 && right < 0 && (!moving.length || index > moving.at(-1))) right = index;
    });
    return { moving, left: this.single ? -1 : left, right };
  }

  placing() {
    const flown = this.flight.x, from = this.from, zoom = this.view.zoom.x;
    const mix = (a, b) => a + (b - a) * flown;
    const at = { x: this.view.x.x, y: this.centre + this.view.y.x, scale: zoom, tilt: 0, pitch: 0 };
    if (from && flown !== 1) Object.assign(at, { x: mix(from.x, at.x), y: mix(from.y, at.y), scale: mix(from.scale, at.scale), tilt: from.tilt * (1 - flown), pitch: from.pitch * (1 - flown) });
    else { const snap = (value) => Math.round(value * this.dpr) / this.dpr; at.x = snap(at.x); at.y = snap(at.y); }
    return at;
  }

  draw() {
    if (!this.viewWidth || this.lost) return;
    if (this.flat) { this.drawFlat(); return; }
    const gl = this.gl, { width: W, height: H } = this, at = this.placing(), shift = this.shift();
    const { moving, left, right } = this.scene();
    const outlines = moving.map((index) => {
      const leaf = this.leaves[index], turn = [leaf.x, this.lag(index), leaf.skew], under = this.under(index);
      return { index, top: outline(-1, ...turn, under), bottom: outline(1, ...turn, under) };
    });
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const use = ({ made, at: uniform }) => {
      gl.useProgram(made);
      gl.uniform2f(uniform.uView, this.viewWidth, this.viewHeight);
      gl.uniform1f(uniform.uDistance, Math.max(W * 3.4, H * 2.4, 1200) * at.scale);
      gl.uniform4f(uniform.uPlace, at.x, at.y, at.scale, shift);
      gl.uniform2f(uniform.uTilt, at.pitch, at.tilt);
      return uniform;
    };
    const quad = (uniform, mode, rect, shape, soft, rank) => {
      gl.uniform1i(uniform.uMode, mode); gl.uniform4f(uniform.uRect, ...rect); gl.uniform4f(uniform.uShape, ...shape);
      gl.uniform3f(uniform.uSoft, ...soft); gl.uniform1f(uniform.uRank, rank);
      gl.drawElements(gl.TRIANGLES, this.indices, gl.UNSIGNED_SHORT, 0);
    };

    // The book's own shadow, as wide as the pages that lie open.
    let low = left >= 0 ? -1 : 0, high = right >= 0 ? 1 : 0;
    for (const { top, bottom } of outlines) { low = Math.min(low, (top.min + bottom.min) / 2); high = Math.max(high, (top.max + bottom.max) / 2); }
    if (this.single) low = 0;
    let uniform = use(this.flatProgram);
    gl.depthMask(false);
    const blur = 46, middle = (low + high) / 2 * W, half = (high - low) / 2 * W;
    quad(uniform, 0, [low * W - 90, -H / 2 - 60, high * W + 90, H / 2 + 110], [middle, 20, Math.max(1, half - 6), H / 2 - 8], [blur, 0.62, 0], -2);
    gl.depthMask(true);
    if (!this.single) {
      const block = (leaves) => (leaves > 0 ? Math.min(9, 1.5 + leaves * 0.5) : 0);
      const onRight = block(this.leaves.length - 1 - Math.max(right, this.position)), onLeft = block(this.position - 1);
      if (right >= 0 && onRight) quad(uniform, 2, [W, -H / 2 + 1.5, W + onRight, H / 2 - 0.5], [0, 0, 0, 0], [0, 0, 0], -1);
      if (left >= 0 && onLeft) quad(uniform, 2, [-W - onLeft, -H / 2 + 1.5, -W, H / 2 - 0.5], [0, 0, 0, 0], [0, 0, 0], -1);
    }

    const openness = this.single ? 0.35 : smooth(this.leaves[0].x) * (this.count % 2 === 0 ? 1 - smooth(this.leaves.at(-1).x) : 1);
    const page = (index, rank) => {
      const leaf = this.leaves[index], [front, back] = this.sides(index), a = this.pages.get(front), b = this.pages.get(index === 0 && this.inside ? this.inside : back);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b?.texture ?? this.blank);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a?.texture ?? this.blank);
      gl.uniform1i(uniform.uFront, 0); gl.uniform1i(uniform.uBack, 1);
      gl.uniform2f(uniform.uPage, W, H); gl.uniform2f(uniform.uReady, a ? 1 : 0, b ? 1 : 0);
      gl.uniform3f(uniform.uTurn, leaf.x, this.lag(index), leaf.skew); gl.uniform3f(uniform.uUnder, ...this.under(index));
      gl.uniform1f(uniform.uRank, rank); gl.uniform1f(uniform.uSingle, this.single ? 1 : 0);
      const stiff = this.stiff(index);
      gl.uniform1f(uniform.uGutter, openness); gl.uniform1f(uniform.uHinge, stiff ? 1 - openness * 0.8 : 0);
      gl.uniform1f(uniform.uAlpha, this.single ? 1 - smooth((leaf.x - 0.8) / 0.19) : 1);
      gl.drawElements(gl.TRIANGLES, this.indices, gl.UNSIGNED_SHORT, 0);
    };
    uniform = use(this.pageProgram);
    if (right >= 0) page(right, 0);
    if (left >= 0) page(left, 0);

    if (outlines.length) {
      uniform = use(this.flatProgram);
      gl.depthMask(false);
      const from = left >= 0 ? -W : 0, to = right >= 0 ? W : 0;
      for (const { top, bottom } of outlines) {
        const height = Math.max(top.top, bottom.top);
        const soft = W * (0.05 + 0.26 * height), strength = 0.44 * smooth(height * 2.6);
        if (to > from && strength > 0.002) quad(uniform, 1, [from, -H / 2, to, H / 2], [top.min * W, bottom.min * W, top.max * W, bottom.max * W], [soft, strength, H / 2], 0.15);
      }
      gl.depthMask(true);
      uniform = use(this.pageProgram);
      // Lowest first on both sides, so the resting order is right where pages overlap flat.
      moving.forEach((index, order) => {
        const rest = this.leaves[index].x;
        page(index, 0.3 + 0.25 * ((moving.length - order) * (1 - rest) + (order + 1) * rest));
      });
    }
  }

  // Browsers without WebGL 2: the same book with a simple turn.
  drawFlat() {
    const context = this.flat, { width: W, height: H, dpr } = this, at = this.placing(), { moving, left, right } = this.scene();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.setTransform(dpr * at.scale, 0, 0, dpr * at.scale, (this.viewWidth / 2 + at.x + this.shift() * at.scale) * dpr, (this.viewHeight / 2 + at.y) * dpr);
    const put = (number, x, width, mirrored) => {
      context.fillStyle = '#f9f6f1'; context.fillRect(x, -H / 2, width, H);
      const source = this.pages.get(number)?.source;
      if (source && !mirrored) context.drawImage(source, x, -H / 2, width, H);
    };
    if (right >= 0) put(this.sides(right)[0], 0, W);
    if (left >= 0) put(this.sides(left)[1], -W, W);
    for (const index of moving) {
      const reach = Math.cos(Math.PI * smooth(this.leaves[index].x)) * W, [front, back] = this.sides(index);
      if (reach > 0) put(front, 0, reach); else put(back, reach, -reach, this.single);
    }
  }
}
