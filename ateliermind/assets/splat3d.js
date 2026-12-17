/* AtelierMind WebGL2 Real-Time Multi-Style 3D Gaussian Splatting Engine (60 FPS, zero dependencies).
 * Binary .am3d format:
 *   [0..3]   magic "AM3D"
 *   [4..7]   uint32 header_json_len (padded to 4-byte boundary)
 *   [8..8+L] UTF-8 JSON header: { count, styles:[{id,label_zh,label_en}], focal_ratio, center:[x,y,z], dist, min_z, max_z, aspect }
 *   then Float32Array positions (count * 3) — right-handed Y-up (+X right, +Y up, -Z forward)
 *   then Float32Array covA      (count * 3) — (c00, c01, c02)
 *   then Float32Array covB      (count * 3) — (c11, c12, c22)
 *   then Uint8Array   opacity   (count)     — 0..255
 *   then for each style k: Uint8Array rgb_k (count * 3) — 0..255 sRGB
 */
(function (global) {
  'use strict';

  const VS_SRC = `#version 300 es
  precision highp float;

  in vec2 aQuad;
  in vec3 aPos;
  in vec3 aCovA;
  in vec3 aCovB;
  in float aOpacity;
  in vec3 aColA;
  in vec3 aColB;

  uniform mat4 uView;
  uniform mat4 uProj;
  uniform vec2 uViewport;
  uniform vec2 uFocal;
  uniform float uMix;
  uniform float uScaleMul;

  out vec2 vLocal;
  out vec3 vColor;
  out float vAlpha;

  void main() {
    vec4 cam = uView * vec4(aPos, 1.0);
    if (cam.z > -0.08) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAlpha = 0.0;
      return;
    }

    vec4 clip = uProj * cam;
    if (clip.w <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAlpha = 0.0;
      return;
    }
    vec3 ndc = clip.xyz / clip.w;
    if (abs(ndc.x) > 1.35 || abs(ndc.y) > 1.35 || ndc.z < -1.0 || ndc.z > 1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAlpha = 0.0;
      return;
    }

    float s2 = uScaleMul * uScaleMul;
    mat3 Vrk = mat3(
      aCovA.x, aCovA.y, aCovA.z,
      aCovA.y, aCovB.x, aCovB.y,
      aCovA.z, aCovB.y, aCovB.z
    ) * s2;

    float d = -cam.z;
    float limX = 1.3 * (0.5 * uViewport.x / uFocal.x);
    float limY = 1.3 * (0.5 * uViewport.y / uFocal.y);
    float tx = clamp(cam.x / d, -limX, limX) * d;
    float ty = clamp(cam.y / d, -limY, limY) * d;

    float invD = 1.0 / d;
    float invD2 = invD * invD;
    mat3 J = mat3(
      uFocal.x * invD, 0.0, 0.0,
      0.0, uFocal.y * invD, 0.0,
      uFocal.x * tx * invD2, uFocal.y * ty * invD2, 0.0
    );
    mat3 W = mat3(uView);
    mat3 T = J * W;
    mat3 cov = T * Vrk * transpose(T);

    float a = cov[0][0] + 0.35;
    float b = cov[0][1];
    float c = cov[1][1] + 0.35;

    float det = max(0.05, a * c - b * b);
    float mid = 0.5 * (a + c);
    float disc = sqrt(max(0.0, mid * mid - det));
    float l1 = mid + disc;
    float l2 = max(0.1, mid - disc);

    vec2 diag1 = (abs(b) > 1e-6 || a < c) ? normalize(vec2(b, l1 - a + 1e-7)) : vec2(1.0, 0.0);
    if (length(diag1) < 0.5) diag1 = vec2(1.0, 0.0);
    vec2 diag2 = vec2(-diag1.y, diag1.x);

    float r1 = min(3.0 * sqrt(l1), 420.0);
    float r2 = min(3.0 * sqrt(l2), 420.0);

    vec2 pxOff = aQuad.x * r1 * diag1 + aQuad.y * r2 * diag2;
    vec2 ndcOff = (2.0 * pxOff) / uViewport;

    gl_Position = vec4(ndc.xy + ndcOff, ndc.z, 1.0);
    vLocal = aQuad * 3.0;
    vColor = mix(aColA, aColB, uMix);
    vAlpha = aOpacity;
  }
  `;

  const FS_SRC = `#version 300 es
  precision mediump float;

  in vec2 vLocal;
  in vec3 vColor;
  in float vAlpha;

  out vec4 outColor;

  void main() {
    float r2 = dot(vLocal, vLocal);
    if (r2 > 9.0) discard;
    float a = vAlpha * exp(-0.5 * r2);
    if (a < 0.004) discard;
    outColor = vec4(vColor * a, a);
  }
  `;

  function compileShader(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error('Shader compile error: ' + gl.getShaderInfoLog(s));
    }
    return s;
  }

  function createProgram(gl) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, VS_SRC));
    gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, FS_SRC));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('Program link error: ' + gl.getProgramInfoLog(p));
    }
    return p;
  }

  function makePerspective(fovY, aspect, near, far) {
    const f = 1.0 / Math.tan(fovY * 0.5);
    const nf = 1.0 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  }

  function makeLookAt(eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    let zl = Math.hypot(zx, zy, zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    let xl = Math.hypot(xx, xy, xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1
    ]);
  }

  function parseAM3D(buf) {
    const dv = new DataView(buf);
    const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
    if (magic !== 'AM3D') throw new Error('Invalid AM3D header');
    const hdrLen = dv.getUint32(4, true);
    const hdrText = new TextDecoder().decode(new Uint8Array(buf, 8, hdrLen));
    const meta = JSON.parse(hdrText);
    const n = meta.count;
    let off = 8 + hdrLen;
    if (off % 4 !== 0) off += (4 - (off % 4));

    const pos = new Float32Array(buf, off, n * 3); off += n * 12;
    const covA = new Float32Array(buf, off, n * 3); off += n * 12;
    const covB = new Float32Array(buf, off, n * 3); off += n * 12;
    const opacity = new Uint8Array(buf, off, n); off += n;

    const styleColors = [];
    for (let s = 0; s < meta.styles.length; s++) {
      styleColors.push(new Uint8Array(buf, off, n * 3));
      off += n * 3;
    }
    return { meta, count: n, pos, covA, covB, opacity, styleColors };
  }

  class AtelierSplatViewer {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.opts = opts || {};
      const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 is required for real-time 3D Gaussian Splatting');
      this.gl = gl;
      this.prog = createProgram(gl);
      this.uView = gl.getUniformLocation(this.prog, 'uView');
      this.uProj = gl.getUniformLocation(this.prog, 'uProj');
      this.uViewport = gl.getUniformLocation(this.prog, 'uViewport');
      this.uFocal = gl.getUniformLocation(this.prog, 'uFocal');
      this.uMix = gl.getUniformLocation(this.prog, 'uMix');
      this.uScaleMul = gl.getUniformLocation(this.prog, 'uScaleMul');

      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);

      // Quad corners (-1,-1), (1,-1), (-1,1), (1,1)
      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const locQuad = gl.getAttribLocation(this.prog, 'aQuad');
      gl.enableVertexAttribArray(locQuad);
      gl.vertexAttribPointer(locQuad, 2, gl.FLOAT, false, 0, 0);

      this.posBuf = gl.createBuffer();
      this.covABuf = gl.createBuffer();
      this.covBBuf = gl.createBuffer();
      this.opBuf = gl.createBuffer();
      this.colABuf = gl.createBuffer();
      this.colBBuf = gl.createBuffer();

      this._bindInstanced(this.posBuf, 'aPos', 3, gl.FLOAT, false);
      this._bindInstanced(this.covABuf, 'aCovA', 3, gl.FLOAT, false);
      this._bindInstanced(this.covBBuf, 'aCovB', 3, gl.FLOAT, false);
      this._bindInstanced(this.opBuf, 'aOpacity', 1, gl.UNSIGNED_BYTE, true);
      this._bindInstanced(this.colABuf, 'aColA', 3, gl.UNSIGNED_BYTE, true);
      this._bindInstanced(this.colBBuf, 'aColB', 3, gl.UNSIGNED_BYTE, true);

      gl.bindVertexArray(null);

      this.scene = null;
      this.styleA = 0;
      this.styleB = 0;
      this.mix = 0.0;
      this.targetStyle = 0;
      this.morphStart = 0;
      this.morphDur = 550;
      this.scaleMul = 1.0;

      // Camera orbit state around scene focal target (default slight zoom-in keeps frustum edges solid!)
      this.yaw = 0.0;
      this.pitch = 0.0;
      this.zoom = 0.88;
      this.panX = 0.0;
      this.panY = 0.0;
      this.autoOrbit = true;
      this.time = 0.0;
      this.lastSortKey = '';
      this.sortedIdx = null;
      this.sortOrder = null;

      this._setupInput();
      this._raf = requestAnimationFrame(t => this._loop(t));
    }

    _bindInstanced(buf, name, size, type, norm) {
      const gl = this.gl;
      const loc = gl.getAttribLocation(this.prog, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, norm, 0, 0);
      gl.vertexAttribDivisor(loc, 1);
    }

    _setupInput() {
      const c = this.canvas;
      let dragMode = null;
      let lx = 0, ly = 0;
      c.addEventListener('pointerdown', e => {
        dragMode = (e.button === 2 || e.shiftKey) ? 'pan' : 'orbit';
        this.autoOrbit = false;
        if (this.opts.onUserInteract) this.opts.onUserInteract();
        lx = e.clientX; ly = e.clientY;
        c.setPointerCapture && c.setPointerCapture(e.pointerId);
      });
      c.addEventListener('pointermove', e => {
        if (!dragMode) return;
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        if (dragMode === 'orbit') {
          this.yaw = Math.max(-0.34, Math.min(0.34, this.yaw - dx * 0.0036));
          this.pitch = Math.max(-0.22, Math.min(0.22, this.pitch + dy * 0.0030));
        } else {
          this.panX = Math.max(-0.45, Math.min(0.45, this.panX - dx * 0.0018));
          this.panY = Math.max(-0.35, Math.min(0.35, this.panY + dy * 0.0018));
        }
      });
      const stop = () => { dragMode = null; };
      c.addEventListener('pointerup', stop);
      c.addEventListener('pointercancel', stop);
      c.addEventListener('contextmenu', e => e.preventDefault());
      c.addEventListener('wheel', e => {
        e.preventDefault();
        this.autoOrbit = false;
        if (this.opts.onUserInteract) this.opts.onUserInteract();
        this.zoom = Math.max(0.38, Math.min(1.18, this.zoom * (1 + Math.sign(e.deltaY) * 0.06)));
      }, { passive: false });
    }

    resetCamera() {
      this.yaw = 0.0;
      this.pitch = 0.0;
      const isPort = this.scene && this.scene.meta && this.scene.meta.aspect < 0.95;
      this.zoom = isPort ? 0.78 : 0.86;
      this.panX = 0.0;
      this.panY = 0.0;
    }

    async loadURL(url, initialStyleIdx) {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('Failed to load 3D scene: ' + resp.status);
      const buf = await resp.arrayBuffer();
      this.scene = parseAM3D(buf);
      const n = this.scene.count;
      this._sPos = new Float32Array(n * 3);
      this._sCovA = new Float32Array(n * 3);
      this._sCovB = new Float32Array(n * 3);
      this._sOp = new Uint8Array(n);
      this._sColA = new Uint8Array(n * 3);
      this._sColB = new Uint8Array(n * 3);
      this._depths = new Float32Array(n);
      this._counts = new Int32Array(65536);
      this._order = new Int32Array(n);

      this.resetCamera();
      const s0 = Math.max(0, Math.min(this.scene.styleColors.length - 1, initialStyleIdx || 0));
      this.styleA = s0;
      this.styleB = s0;
      this.mix = 0.0;
      this.lastSortKey = '';
      this._sortAndUpload(this._getViewMatrix());
      return this.scene.meta;
    }

    setStyle(idx, instant) {
      if (!this.scene) return;
      idx = Math.max(0, Math.min(this.scene.styleColors.length - 1, idx));
      if (instant) {
        this.styleA = idx;
        this.styleB = idx;
        this.mix = 0.0;
        this._uploadStyleBuffers();
        return;
      }
      if (this.mix > 0.5) this.styleA = this.styleB;
      this.styleB = idx;
      this.mix = 0.0;
      this.morphStart = performance.now();
      this._uploadStyleBuffers();
    }

    setScaleMul(v) {
      this.scaleMul = Math.max(0.4, Math.min(1.8, v));
    }

    _getViewMatrix() {
      const m = this.scene ? this.scene.meta : { center: [0, 0, -2.5], dist: 2.5 };
      const cx = m.center[0] + this.panX * m.dist * 0.35;
      const cy = m.center[1] + this.panY * m.dist * 0.35;
      const cz = m.center[2];
      const d = m.dist * this.zoom;
      const yw = this.autoOrbit ? Math.sin(this.time * 0.65) * 0.075 : this.yaw;
      const pt = this.autoOrbit ? Math.sin(this.time * 0.40) * 0.028 : this.pitch;
      const ex = cx + Math.sin(yw) * Math.cos(pt) * d;
      const ey = cy + Math.sin(pt) * d;
      const ez = cz + Math.cos(yw) * Math.cos(pt) * d;
      return makeLookAt([ex, ey, ez], [cx, cy, cz], [0, 1, 0]);
    }

    _uploadStyleBuffers() {
      if (!this.scene || !this._order) return;
      const gl = this.gl;
      const n = this.scene.count;
      const ord = this._order;
      const srcA = this.scene.styleColors[this.styleA];
      const srcB = this.scene.styleColors[this.styleB];
      const dstA = this._sColA;
      const dstB = this._sColB;
      for (let i = 0; i < n; i++) {
        const j3 = ord[i] * 3;
        const i3 = i * 3;
        dstA[i3] = srcA[j3]; dstA[i3 + 1] = srcA[j3 + 1]; dstA[i3 + 2] = srcA[j3 + 2];
        dstB[i3] = srcB[j3]; dstB[i3 + 1] = srcB[j3 + 1]; dstB[i3 + 2] = srcB[j3 + 2];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.colABuf);
      gl.bufferData(gl.ARRAY_BUFFER, dstA, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.colBBuf);
      gl.bufferData(gl.ARRAY_BUFFER, dstB, gl.DYNAMIC_DRAW);
    }

    _sortAndUpload(view) {
      const sc = this.scene;
      if (!sc) return;
      const n = sc.count;
      const pos = sc.pos;
      const depths = this._depths;
      // Camera forward z in OpenGL view space: cam.z = view[2]*x + view[6]*y + view[10]*z + view[14]
      const m2 = view[2], m6 = view[6], m10 = view[10], m14 = view[14];
      let minL = 1e9, maxL = -1e9;
      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        const dist = -(m2 * pos[i3] + m6 * pos[i3 + 1] + m10 * pos[i3 + 2] + m14);
        const ld = dist > 0.05 ? Math.log(dist) : -3.0;
        depths[i] = ld;
        if (ld < minL) minL = ld;
        if (ld > maxL) maxL = ld;
      }
      const counts = this._counts;
      counts.fill(0);
      const span = Math.max(1e-5, maxL - minL);
      const invSpan = 65535.0 / span;
      // Larger log(dist) = farther away -> bucket 0 drawn FIRST (back-to-front!)
      for (let i = 0; i < n; i++) {
        const b = 65535 - Math.max(0, Math.min(65535, ((depths[i] - minL) * invSpan) | 0));
        counts[b]++;
      }
      let sum = 0;
      for (let b = 0; b < 65536; b++) {
        const c = counts[b];
        counts[b] = sum;
        sum += c;
      }
      const ord = this._order;
      for (let i = 0; i < n; i++) {
        const b = 65535 - Math.max(0, Math.min(65535, ((depths[i] - minL) * invSpan) | 0));
        ord[counts[b]++] = i;
      }

      const sPos = this._sPos, sCovA = this._sCovA, sCovB = this._sCovB, sOp = this._sOp;
      const covA = sc.covA, covB = sc.covB, op = sc.opacity;
      for (let i = 0; i < n; i++) {
        const j = ord[i];
        const j3 = j * 3, i3 = i * 3;
        sPos[i3] = pos[j3]; sPos[i3 + 1] = pos[j3 + 1]; sPos[i3 + 2] = pos[j3 + 2];
        sCovA[i3] = covA[j3]; sCovA[i3 + 1] = covA[j3 + 1]; sCovA[i3 + 2] = covA[j3 + 2];
        sCovB[i3] = covB[j3]; sCovB[i3 + 1] = covB[j3 + 1]; sCovB[i3 + 2] = covB[j3 + 2];
        sOp[i] = op[j];
      }

      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, sPos, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.covABuf);
      gl.bufferData(gl.ARRAY_BUFFER, sCovA, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.covBBuf);
      gl.bufferData(gl.ARRAY_BUFFER, sCovB, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.opBuf);
      gl.bufferData(gl.ARRAY_BUFFER, sOp, gl.DYNAMIC_DRAW);
      this._uploadStyleBuffers();
    }

    _loop(now) {
      this._raf = requestAnimationFrame(t => this._loop(t));
      if (!this.scene) return;
      this.time = now * 0.001;

      if (this.styleA !== this.styleB) {
        const p = Math.min(1.0, (now - this.morphStart) / this.morphDur);
        this.mix = p * p * (3 - 2 * p);
        if (p >= 1.0) {
          this.styleA = this.styleB;
          this.mix = 0.0;
        }
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(2, Math.floor(this.canvas.clientWidth * dpr));
      const ch = Math.max(2, Math.floor(this.canvas.clientHeight * dpr));
      if (this.canvas.width !== cw || this.canvas.height !== ch) {
        this.canvas.width = cw;
        this.canvas.height = ch;
      }

      const view = this._getViewMatrix();
      const key = view[2].toFixed(3) + ',' + view[6].toFixed(3) + ',' + view[10].toFixed(3);
      if (key !== this.lastSortKey) {
        this.lastSortKey = key;
        this._sortAndUpload(view);
      }

      const gl = this.gl;
      gl.viewport(0, 0, cw, ch);
      gl.clearColor(0.08, 0.085, 0.095, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const fovY = this.scene.meta.fov_y || 0.72;
      const aspect = cw / ch;
      const proj = makePerspective(fovY, aspect, 0.05, 50000.0);
      const fy = ch / (2.0 * Math.tan(fovY * 0.5));
      const fx = fy;

      gl.useProgram(this.prog);
      gl.bindVertexArray(this.vao);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.uniformMatrix4fv(this.uView, false, view);
      gl.uniformMatrix4fv(this.uProj, false, proj);
      gl.uniform2f(this.uViewport, cw, ch);
      gl.uniform2f(this.uFocal, fx, fy);
      gl.uniform1f(this.uMix, this.mix);
      gl.uniform1f(this.uScaleMul, this.scaleMul);

      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.scene.count);
      gl.bindVertexArray(null);
    }
  }

  global.AtelierSplatViewer = AtelierSplatViewer;
})(window);
