/* AtelierMind WebGL2 Real-Time Multi-Style 3D Gaussian Splatting & 360° World Engine (60 FPS, zero dependencies).
 * Supports:
 *  - Binary .am3d multi-style 3DGS playback with 16-bit log-depth counting sort
 *  - 3D Spatial Style Portal (world-anchored vertical split plane across 3D volume)
 *  - 3D Depth-Split Genre Blending (near depth = Style A, far depth = Style B)
 *  - 3D Exploded Depth Layers (projective-ray-invariant 4-strata diorama separation)
 *  - Living 3D Canvas (water ripples & sky brushstroke breathing)
 *  - One-Click Fly-Into-Painting Cinematic Tour
 *  - Continuous Multi-Stop Timeline Scrubbing (24h sun progression)
 *  - Smooth Camera Glide (Dual-Easel 3D walk between Monet and Renoir)
 *  - AtelierPano360Viewer: True 360° seamless spherical panorama viewer with live style morph, portal split, living ripples & WebXR VR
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

  // Advanced 6-play + Mind Empathy uniforms
  uniform int uBlendMode;       // 0 = smooth mix, 1 = 3D spatial portal, 2 = 3D depth split, 3 = 4-step mind deconstructor, 4 = 3D mind X-Ray
  uniform float uSplitPos;      // 0..1 portal horizontal cut or depth cut
  uniform float uTanHalfX;      // tan(fovX / 2) for scale-invariant 3D ray portal
  uniform vec2 uLogZRange;      // (logZ_p08, logZ_p92) for normalized depth 0..1
  uniform float uExplode;       // 0..1 3D exploded depth strata
  uniform float uLiving;        // 0..1 water ripples & sky brushstroke breathing
  uniform float uTime;          // elapsed seconds
  uniform vec4 uDecon;          // (omit, tone, chroma, brush) 4-step mind deconstructor weights 0..1

  out vec2 vLocal;
  out vec3 vColor;
  out float vAlpha;

  void main() {
    float origDepth = max(0.12, -aPos.z);
    float normD = clamp((log(origDepth) - uLogZRange.x) / max(0.08, uLogZRange.y - uLogZRange.x), 0.0, 1.0);
    float rayX = aPos.x / origDepth;
    float rayY = aPos.y / origDepth;

    // 1. Projective-ray-invariant 3D Exploded Depth Strata (0 distortion head-on, jaw-dropping diorama when orbiting!)
    float depthScale = 1.0;
    if (uExplode > 0.001) {
      float stratum = floor(min(3.999, normD * 4.0)) / 3.0;
      float strataSmooth = mix(normD, stratum, 0.68);
      depthScale = max(0.55, 1.0 + uExplode * (strataSmooth - 0.25) * 1.45);
    }

    vec3 wPos = aPos * depthScale;
    float breathe = 1.0;

    // 2. Living 3D Canvas: gentle water ripple below horizon + slow painterly sky swirl above horizon
    float liveAmt = max(uLiving, (uBlendMode == 3) ? (uDecon.w * 0.72) : 0.0);
    if (liveAmt > 0.001) {
      float dCur = origDepth * depthScale;
      float waterMask = smoothstep(0.04, -0.10, rayY);
      float skyMask = smoothstep(-0.04, 0.14, rayY);

      float wRipX = sin(rayX * 26.0 + uTime * 2.1 + normD * 14.0) * cos(rayY * 18.0 - uTime * 1.45);
      float wRipY = cos(rayX * 19.0 - uTime * 1.65 + normD * 10.0);
      wPos.x += liveAmt * waterMask * wRipX * 0.0046 * dCur;
      wPos.y += liveAmt * waterMask * wRipY * 0.0020 * dCur;

      float sSwirlX = cos(rayX * 7.5 + rayY * 5.0 + uTime * 0.85);
      float sSwirlY = sin(rayY * 7.0 - rayX * 4.5 + uTime * 0.72);
      wPos.x += liveAmt * skyMask * sSwirlX * 0.0034 * dCur;
      wPos.y += liveAmt * skyMask * sSwirlY * 0.0028 * dCur;

      breathe = 1.0 + liveAmt * 0.055 * sin(uTime * 1.7 + rayX * 12.0 + rayY * 9.0 + normD * 6.0);
    }

    vec4 cam = uView * vec4(wPos, 1.0);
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
    if (abs(ndc.x) > 1.38 || abs(ndc.y) > 1.38 || ndc.z < -1.0 || ndc.z > 1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAlpha = 0.0;
      return;
    }

    float deconScale = 1.0;
    if (uBlendMode == 3) {
      float bgMask = smoothstep(0.20, 0.78, normD);
      deconScale = 1.0 + uDecon.x * bgMask * 0.24 + uDecon.w * 0.14;
    }
    float sc = uScaleMul * depthScale * breathe * deconScale;
    float s2 = sc * sc;
    mat3 Vrk = mat3(
      aCovA.x, aCovA.y, aCovA.z,
      aCovA.y, aCovB.x, aCovB.y,
      aCovA.z, aCovB.y, aCovB.z
    ) * s2;

    float d = -cam.z;
    float limX = 1.32 * (0.5 * uViewport.x / uFocal.x);
    float limY = 1.32 * (0.5 * uViewport.y / uFocal.y);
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

    // 3. Multi-Style Color Blend Modes + Mind Deconstructor + Mind X-Ray
    vec3 col;
    if (uBlendMode == 3) {
      // 4-Step Artist Mind Deconstructor: (aColA = Real S*, aColB = Masterpiece I)
      float lumA = dot(aColA, vec3(0.299, 0.587, 0.114));
      float lumB = dot(aColB, vec3(0.299, 0.587, 0.114));
      float satA = max(aColA.r, max(aColA.g, aColA.b)) - min(aColA.r, min(aColA.g, aColA.b));
      float satB = max(aColB.r, max(aColB.g, aColB.b)) - min(aColB.r, min(aColB.g, aColB.b));
      // Step 1 (uDecon.x): Dissolve background/clutter detail toward quiet atmospheric wash
      float omitW = clamp(smoothstep(0.20, 0.75, normD) * 0.65 + smoothstep(0.02, 0.24, satA - satB) * 0.55, 0.0, 1.0);
      vec3 quietWash = mix(vec3(mix(lumA, lumB, 0.45)), aColB, 0.32);
      vec3 c1 = mix(aColA, quietWash, uDecon.x * omitW * 0.72);
      // Step 2 (uDecon.y): Compress & reshape light/shadow luminance breath
      float lum1 = dot(c1, vec3(0.299, 0.587, 0.114));
      vec3 chr1 = c1 - vec3(lum1);
      float lum2 = mix(lum1, lumB, uDecon.y);
      // Step 3 (uDecon.z): Infuse emotional color palette & focal accents
      vec3 chrB = aColB - vec3(lumB);
      vec3 chr3 = mix(chr1, chrB, uDecon.z);
      vec3 c3 = clamp(vec3(lum2) + chr3, 0.0, 1.0);
      // Step 4 (uDecon.w): Release full expressive brushwork fidelity
      col = mix(c3, aColB, uDecon.w);
    } else if (uBlendMode == 4) {
      // 3D Artist Attention vs Omission X-Ray (aColA = Real S*, aColB = Masterpiece I)
      float lumA = dot(aColA, vec3(0.299, 0.587, 0.114));
      float lumB = dot(aColB, vec3(0.299, 0.587, 0.114));
      float satA = max(aColA.r, max(aColA.g, aColA.b)) - min(aColA.r, min(aColA.g, aColA.b));
      float satB = max(aColB.r, max(aColB.g, aColB.b)) - min(aColB.r, min(aColB.g, aColB.b));
      float colDelta = length(aColB - aColA);
      float satGain = satB - satA;

      // Focus = vibrant chromatic intensity amplified or strongly shifted by the artist
      float vibrant = smoothstep(0.16, 0.42, satB);
      float focus = clamp(vibrant * smoothstep(0.08, 0.34, colDelta + max(0.0, satGain) * 1.4), 0.0, 1.0);

      // Omission = quiet, low-chroma flat wash / mist / paper replacing richer real detail
      float lowChromaB = smoothstep(0.30, 0.12, satB);
      float quieted = smoothstep(0.05, 0.28, max(0.0, satA - satB) * 1.3 + max(0.0, lumB - lumA) * 0.65);
      float omit = clamp(lowChromaB * (quieted + smoothstep(0.45, 0.90, normD) * 0.25) * (1.0 - focus), 0.0, 1.0);

      vec3 slate = vec3(0.18, 0.20, 0.25) * (0.45 + 0.55 * lumA);
      vec3 omitCol = mix(slate, vec3(0.18, 0.62, 0.92), omit * 0.80);
      float pulse = 0.92 + 0.08 * sin(uTime * 2.4 + normD * 4.0);
      vec3 focusCol = mix(aColB, vec3(1.0, 0.48, 0.14), 0.50) * pulse;
      col = mix(omitCol, focusCol, focus);
    } else {
      float m = uMix;
      float rim = 0.0;
      if (uBlendMode == 1) {
        // 3D Spatial Portal slicing cleanly through world space
        float splitRay = (uSplitPos * 2.0 - 1.0) * uTanHalfX * 0.90;
        float soft = max(0.008, uTanHalfX * 0.015);
        m = smoothstep(splitRay - soft, splitRay + soft, rayX);
        rim = exp(-pow((rayX - splitRay) / (soft * 0.65), 2.0));
      } else if (uBlendMode == 2) {
        // 3D Depth-Split Genre Blend (foreground Style A -> background Style B)
        float softD = 0.045;
        m = smoothstep(uSplitPos - softD, uSplitPos + softD, normD);
        rim = exp(-pow((normD - uSplitPos) / 0.020, 2.0));
      }
      col = mix(aColA, aColB, m);
      if (rim > 0.03) {
        col = mix(col, vec3(0.99, 0.91, 0.72), rim * 0.22);
      }
    }
    vColor = col;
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

  // Fullscreen Equirectangular 360° Spherical Shaders (zero pole-mesh seam artifacts!)
  const PANO_VS = `#version 300 es
  precision highp float;
  out vec2 vNdc;
  void main() {
    vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
    vNdc = p;
    gl_Position = vec4(p, 0.0, 1.0);
  }
  `;

  const PANO_FS = `#version 300 es
  precision highp float;

  in vec2 vNdc;
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  uniform vec3 uCamFwd;
  uniform float uTanX;
  uniform float uTanY;
  uniform float uMix;
  uniform int uPortal;
  uniform float uSplit;
  uniform float uLiving;
  uniform float uTime;

  out vec4 outColor;

  const float PI = 3.14159265359;

  void main() {
    vec3 dir = normalize(uCamRight * (vNdc.x * uTanX) + uCamUp * (vNdc.y * uTanY) + uCamFwd);
    float lon = atan(dir.x, -dir.z);
    float lat = asin(clamp(dir.y, -1.0, 1.0));
    vec2 uv = vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI);

    if (uLiving > 0.001) {
      // Gentle living harbor ripples below horizon & subtle drifting atmospheric mist above
      float waterMask = smoothstep(0.50, 0.56, uv.y) * smoothstep(0.96, 0.80, uv.y);
      float skyMask = smoothstep(0.50, 0.40, uv.y) * smoothstep(0.04, 0.22, uv.y);
      uv.x += uLiving * waterMask * 0.0022 * sin(uv.y * 140.0 + uTime * 2.4 + uv.x * 42.0);
      uv.y += uLiving * waterMask * 0.0012 * cos(uv.x * 65.0 - uTime * 1.9);
      uv.x += uLiving * skyMask * 0.0015 * sin(uv.y * 18.0 + uTime * 0.7);
    }

    vec3 cA = texture(uTexA, uv).rgb;
    vec3 cB = texture(uTexB, uv).rgb;

    float m = uMix;
    float rim = 0.0;
    if (uPortal == 1) {
      float cut = uSplit * 2.0 - 1.0;
      m = smoothstep(cut - 0.015, cut + 0.015, vNdc.x);
      rim = exp(-pow((vNdc.x - cut) / 0.011, 2.0));
    }

    vec3 col = mix(cA, cB, m);
    if (rim > 0.02) {
      col = mix(col, vec3(0.99, 0.91, 0.72), rim * 0.45);
    }
    outColor = vec4(col, 1.0);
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

  function createProgram(gl, vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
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

    // Compute robust log-depth quantiles (p08..p92) for scale-invariant depth split & exploded layers
    const step = Math.max(1, Math.floor(n / 16000));
    const sampleLogs = [];
    for (let i = 0; i < n; i += step) {
      const z = -pos[i * 3 + 2];
      if (z > 0.12 && z < 800.0) sampleLogs.push(Math.log(z));
    }
    sampleLogs.sort((a, b) => a - b);
    const m = sampleLogs.length || 1;
    const logZMin = sampleLogs[Math.floor(m * 0.08)] ?? 0.0;
    const logZMax = sampleLogs[Math.min(m - 1, Math.floor(m * 0.92))] ?? 2.5;

    return { meta, count: n, pos, covA, covB, opacity, styleColors, logZMin, logZMax };
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  class AtelierSplatViewer {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.opts = opts || {};
      const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 is required for real-time 3D Gaussian Splatting');
      this.gl = gl;
      this.prog = createProgram(gl, VS_SRC, FS_SRC);
      this.uView = gl.getUniformLocation(this.prog, 'uView');
      this.uProj = gl.getUniformLocation(this.prog, 'uProj');
      this.uViewport = gl.getUniformLocation(this.prog, 'uViewport');
      this.uFocal = gl.getUniformLocation(this.prog, 'uFocal');
      this.uMix = gl.getUniformLocation(this.prog, 'uMix');
      this.uScaleMul = gl.getUniformLocation(this.prog, 'uScaleMul');
      this.uBlendMode = gl.getUniformLocation(this.prog, 'uBlendMode');
      this.uSplitPos = gl.getUniformLocation(this.prog, 'uSplitPos');
      this.uTanHalfX = gl.getUniformLocation(this.prog, 'uTanHalfX');
      this.uLogZRange = gl.getUniformLocation(this.prog, 'uLogZRange');
      this.uExplode = gl.getUniformLocation(this.prog, 'uExplode');
      this.uLiving = gl.getUniformLocation(this.prog, 'uLiving');
      this.uTime = gl.getUniformLocation(this.prog, 'uTime');
      this.uDecon = gl.getUniformLocation(this.prog, 'uDecon');

      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);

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
      this.morphStart = 0;
      this.morphDur = 550;
      this.morphActive = false;
      this.scaleMul = 1.0;

      // 6-Play + Mind Empathy interactive shader state
      this.blendMode = 0;     // 0=normal, 1=portal, 2=depth, 3=decon, 4=xray
      this.splitPos = 0.5;
      this.explode = 0.0;
      this.living = 0.0;
      this.deconCur = [0.0, 0.0, 0.0, 0.0];
      this.deconTarget = [0.0, 0.0, 0.0, 0.0];
      this.paused = false;

      // Camera state
      this.yaw = 0.0;
      this.pitch = 0.0;
      this.zoom = 0.86;
      this.panX = 0.0;
      this.panY = 0.0;
      this.autoOrbit = true;
      this.time = 0.0;
      this.lastSortKey = '';

      // Smooth camera glide / Fly-Into-Painting tour state
      this._camAnim = null;
      this._tour = null;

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
        this._camAnim = null;
        this.stopFlyTour();
        if (this.opts.onUserInteract) this.opts.onUserInteract();
        lx = e.clientX; ly = e.clientY;
        c.setPointerCapture && c.setPointerCapture(e.pointerId);
      });
      c.addEventListener('pointermove', e => {
        if (!dragMode) return;
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        if (dragMode === 'orbit') {
          this.yaw = Math.max(-0.42, Math.min(0.42, this.yaw - dx * 0.0036));
          this.pitch = Math.max(-0.24, Math.min(0.24, this.pitch + dy * 0.0030));
        } else {
          this.panX = Math.max(-0.50, Math.min(0.50, this.panX - dx * 0.0018));
          this.panY = Math.max(-0.38, Math.min(0.38, this.panY + dy * 0.0018));
        }
      });
      const stop = () => { dragMode = null; };
      c.addEventListener('pointerup', stop);
      c.addEventListener('pointercancel', stop);
      c.addEventListener('contextmenu', e => e.preventDefault());
      c.addEventListener('wheel', e => {
        e.preventDefault();
        this.autoOrbit = false;
        this._camAnim = null;
        this.stopFlyTour();
        if (this.opts.onUserInteract) this.opts.onUserInteract();
        this.zoom = Math.max(0.36, Math.min(1.22, this.zoom * (1 + Math.sign(e.deltaY) * 0.06)));
      }, { passive: false });
    }

    setPaused(p) {
      this.paused = !!p;
    }

    resetCamera() {
      this._camAnim = null;
      this.stopFlyTour();
      this.yaw = 0.0;
      this.pitch = 0.0;
      const isPort = this.scene && this.scene.meta && this.scene.meta.aspect < 0.95;
      this.zoom = isPort ? 0.78 : 0.86;
      this.panX = 0.0;
      this.panY = 0.0;
    }

    async loadURL(url, initialStyleIdx) {
      this.stopFlyTour();
      this._camAnim = null;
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
      this.blendMode = 0;
      this.splitPos = 0.5;
      this.explode = 0.0;
      const s0 = Math.max(0, Math.min(this.scene.styleColors.length - 1, initialStyleIdx || 0));
      this.styleA = s0;
      this.styleB = s0;
      this.mix = 0.0;
      this.morphActive = false;
      this.lastSortKey = '';
      this._sortAndUpload(this._getViewMatrix());
      return this.scene.meta;
    }

    setStyle(idx, instant) {
      if (!this.scene) return;
      idx = Math.max(0, Math.min(this.scene.styleColors.length - 1, idx));
      if (this.blendMode !== 0) {
        this.blendMode = 0;
      }
      if (instant) {
        this.styleA = idx;
        this.styleB = idx;
        this.mix = 0.0;
        this.morphActive = false;
        this._uploadStyleBuffers();
        return;
      }
      if (this.mix > 0.5) this.styleA = this.styleB;
      this.styleB = idx;
      this.mix = 0.0;
      this.morphStart = performance.now();
      this.morphActive = true;
      this._uploadStyleBuffers();
    }

    // Dual-style mode for Portal (1) or Depth-Split (2)
    setBlendMode(mode, idxA, idxB, splitVal) {
      if (!this.scene) return;
      const maxS = this.scene.styleColors.length - 1;
      const mCode = mode === 'portal' ? 1 : (mode === 'depth' ? 2 : 0);
      this.blendMode = mCode;
      this.morphActive = false;
      if (typeof splitVal === 'number') {
        this.splitPos = Math.max(0.0, Math.min(1.0, splitVal));
      }
      if (mCode !== 0) {
        const a = Math.max(0, Math.min(maxS, idxA ?? 0));
        const b = Math.max(0, Math.min(maxS, idxB ?? Math.min(1, maxS)));
        const changed = (a !== this.styleA || b !== this.styleB);
        this.styleA = a;
        this.styleB = b;
        this.mix = 0.0;
        if (changed) this._uploadStyleBuffers();
      }
    }

    setSplitPos(v) {
      this.splitPos = Math.max(0.0, Math.min(1.0, v));
    }

    setExplode(v) {
      this.explode = Math.max(0.0, Math.min(1.0, v));
    }

    setLiving(on) {
      this.living = on ? 1.0 : 0.0;
    }

    setScaleMul(v) {
      this.scaleMul = Math.max(0.4, Math.min(1.8, v));
    }

    // Empathy Mode 1: 4-Step Mind Deconstructor (realIdx = S*, artIdx = Masterpiece I, steps = [0/1, 0/1, 0/1, 0/1])
    setDeconState(realIdx, artIdx, steps, instant) {
      if (!this.scene) return;
      const maxS = this.scene.styleColors.length - 1;
      const a = Math.max(0, Math.min(maxS, realIdx ?? 0));
      const b = Math.max(0, Math.min(maxS, artIdx ?? Math.min(1, maxS)));
      const changed = (a !== this.styleA || b !== this.styleB);
      this.blendMode = 3;
      this.morphActive = false;
      this.styleA = a;
      this.styleB = b;
      this.mix = 0.0;
      this.deconTarget = [steps[0] ? 1.0 : 0.0, steps[1] ? 1.0 : 0.0, steps[2] ? 1.0 : 0.0, steps[3] ? 1.0 : 0.0];
      if (instant) this.deconCur = this.deconTarget.slice();
      if (changed) this._uploadStyleBuffers();
    }

    // Empathy Mode 2: 3D Artist Attention vs Omission X-Ray (realIdx = S*, artIdx = Masterpiece I)
    setXrayMode(realIdx, artIdx) {
      if (!this.scene) return;
      const maxS = this.scene.styleColors.length - 1;
      const a = Math.max(0, Math.min(maxS, realIdx ?? 0));
      const b = Math.max(0, Math.min(maxS, artIdx ?? Math.min(1, maxS)));
      const changed = (a !== this.styleA || b !== this.styleB);
      this.blendMode = 4;
      this.morphActive = false;
      this.styleA = a;
      this.styleB = b;
      this.mix = 0.0;
      if (changed) this._uploadStyleBuffers();
    }

    // Continuous multi-stop scrubbing (e.g., Rouen 6:00 -> 10:30 -> 13:00 -> 18:00 -> 22:00)
    setContinuousMix(val) {
      if (!this.scene) return;
      const maxS = this.scene.styleColors.length - 1;
      if (maxS <= 0) return;
      const clamped = Math.max(0, Math.min(maxS, val));
      const i0 = Math.min(maxS - 1, Math.floor(clamped));
      const i1 = Math.min(maxS, i0 + 1);
      const frac = clamped - i0;
      this.blendMode = 0;
      this.morphActive = false;
      const changed = (this.styleA !== i0 || this.styleB !== i1);
      this.styleA = i0;
      this.styleB = i1;
      this.mix = frac;
      if (changed) this._uploadStyleBuffers();
    }

    // Smooth camera glide (e.g., 1869 La Grenouillere Monet <-> Renoir dual easel step!)
    animateCameraTo(cfg) {
      if (!this.scene) return;
      this.autoOrbit = false;
      this.stopFlyTour();
      this._camAnim = {
        start: performance.now(),
        dur: cfg.durationMs || 1100,
        from: { yaw: this.yaw, pitch: this.pitch, zoom: this.zoom, panX: this.panX, panY: this.panY },
        to: {
          yaw: cfg.yaw ?? this.yaw,
          pitch: cfg.pitch ?? this.pitch,
          zoom: cfg.zoom ?? this.zoom,
          panX: cfg.panX ?? this.panX,
          panY: cfg.panY ?? this.panY,
        },
      };
      if (typeof cfg.styleIdx === 'number') {
        this.morphDur = Math.max(600, cfg.durationMs || 1100);
        this.setStyle(cfg.styleIdx, false);
      }
    }

    // Play 2: Automated "Fly Into Painting" 13-second choreographed 3D showcase tour
    startFlyTour(callbacks) {
      if (!this.scene) return;
      this.autoOrbit = false;
      this._camAnim = null;
      const nStyles = this.scene.styleColors.length;
      const heroStyle = nStyles > 2 ? 2 : Math.min(1, nStyles - 1);
      const endStyle = nStyles - 1;
      const baseZoom = (this.scene.meta && this.scene.meta.aspect < 0.95) ? 0.78 : 0.86;
      this._tour = {
        start: performance.now(),
        dur: 13500,
        baseZoom,
        heroStyle,
        endStyle,
        nStyles,
        prevPhase: -1,
        callbacks: callbacks || {},
      };
      this.living = 1.0;
      if (this._tour.callbacks.onState) {
        this._tour.callbacks.onState({ active: true, living: true });
      }
    }

    stopFlyTour() {
      if (!this._tour) return;
      const cb = this._tour.callbacks;
      this._tour = null;
      if (cb && cb.onState) cb.onState({ active: false });
    }

    _updateTour(now) {
      const tr = this._tour;
      if (!tr || !this.scene) return;
      const t = (now - tr.start) / 1000.0;
      const dur = tr.dur / 1000.0;
      if (t >= dur) {
        this.explode = 0.0;
        this.blendMode = 0;
        this.yaw = 0.0;
        this.pitch = 0.0;
        this.zoom = tr.baseZoom;
        this.panX = 0.0;
        this.panY = 0.0;
        this.setStyle(tr.heroStyle, true);
        const cb = tr.callbacks;
        this._tour = null;
        if (cb && cb.onState) cb.onState({ active: false, phase: 'done', styleIdx: tr.heroStyle });
        return;
      }

      if (t < 2.6) {
        // Phase 0: Step forward into Real Reality S*
        const u = easeInOutCubic(t / 2.6);
        if (tr.prevPhase !== 0) {
          tr.prevPhase = 0;
          this.explode = 0.0;
          this.setStyle(0, true);
          if (tr.callbacks.onState) tr.callbacks.onState({ active: true, phase: 'step_in', styleIdx: 0 });
        }
        this.zoom = tr.baseZoom - u * 0.22;
        this.yaw = -0.14 * u;
        this.pitch = 0.03 * u;
      } else if (t < 6.2) {
        // Phase 1: Sweep 3D Spatial Style Portal across the scene (Real -> Masterpiece)
        const u = easeInOutCubic((t - 2.6) / 3.6);
        if (tr.prevPhase !== 1) {
          tr.prevPhase = 1;
          this.setBlendMode('portal', 0, tr.heroStyle, 0.98);
          if (tr.callbacks.onState) tr.callbacks.onState({ active: true, phase: 'portal', styleIdx: tr.heroStyle });
        }
        this.splitPos = 0.98 - u * 0.96;
        this.zoom = (tr.baseZoom - 0.22) - u * 0.10;
        this.yaw = -0.14 + u * 0.28;
        this.pitch = 0.03 - u * 0.05;
      } else if (t < 9.8) {
        // Phase 2: Morph smoothly across eras / Van Gogh inside the 3D world
        const u = easeInOutCubic((t - 6.2) / 3.6);
        if (tr.prevPhase !== 2) {
          tr.prevPhase = 2;
          if (tr.callbacks.onState) tr.callbacks.onState({ active: true, phase: 'morph', styleIdx: tr.endStyle });
        }
        if (tr.nStyles > 2) {
          this.setContinuousMix(tr.heroStyle + u * (tr.endStyle - tr.heroStyle));
        } else {
          this.blendMode = 0;
          this.setStyle(tr.endStyle, true);
        }
        this.yaw = 0.14 - u * 0.30;
        this.pitch = -0.02 + u * 0.04;
        this.zoom = (tr.baseZoom - 0.32) + u * 0.14;
      } else {
        // Phase 3: Exploded 3D Depth Diorama reveal, then settle cleanly back
        const u = (t - 9.8) / (dur - 9.8);
        if (tr.prevPhase !== 3) {
          tr.prevPhase = 3;
          if (tr.callbacks.onState) tr.callbacks.onState({ active: true, phase: 'explode', styleIdx: tr.endStyle });
        }
        this.explode = Math.sin(u * Math.PI) * 0.68;
        this.yaw = -0.16 + easeInOutCubic(u) * 0.16;
        this.pitch = 0.02 * (1 - u);
        this.zoom = (tr.baseZoom - 0.18) + easeInOutCubic(u) * 0.18;
      }
    }

    _getViewMatrix() {
      const m = this.scene ? this.scene.meta : { center: [0, 0, -2.5], dist: 2.5 };
      const cx = m.center[0] + this.panX * m.dist * 0.38;
      const cy = m.center[1] + this.panY * m.dist * 0.38;
      const cz = m.center[2];
      const d = m.dist * this.zoom;
      // When exploded > 0 and autoOrbit is on, amplify orbit slightly so diorama strata shine!
      const orbitAmp = 0.075 + this.explode * 0.11;
      const yw = this.autoOrbit ? Math.sin(this.time * 0.65) * orbitAmp : this.yaw;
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
      if (!this.scene || this.paused) return;
      this.time = now * 0.001;

      if (this._tour) {
        this._updateTour(now);
      } else if (this._camAnim) {
        const a = this._camAnim;
        const p = Math.min(1.0, (now - a.start) / a.dur);
        const e = easeInOutCubic(p);
        this.yaw = a.from.yaw + (a.to.yaw - a.from.yaw) * e;
        this.pitch = a.from.pitch + (a.to.pitch - a.from.pitch) * e;
        this.zoom = a.from.zoom + (a.to.zoom - a.from.zoom) * e;
        this.panX = a.from.panX + (a.to.panX - a.from.panX) * e;
        this.panY = a.from.panY + (a.to.panY - a.from.panY) * e;
        if (p >= 1.0) this._camAnim = null;
      }

      if (this.blendMode === 3) {
        for (let k = 0; k < 4; k++) {
          this.deconCur[k] += (this.deconTarget[k] - this.deconCur[k]) * 0.12;
        }
      }

      if (this.morphActive && this.blendMode === 0 && this.styleA !== this.styleB) {
        const p = Math.min(1.0, (now - this.morphStart) / this.morphDur);
        this.mix = p * p * (3 - 2 * p);
        if (p >= 1.0) {
          this.styleA = this.styleB;
          this.mix = 0.0;
          this.morphActive = false;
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
      const tanHalfX = Math.tan(fovY * 0.5) * (this.scene.meta.aspect || aspect);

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
      gl.uniform1i(this.uBlendMode, this.blendMode);
      gl.uniform1f(this.uSplitPos, this.splitPos);
      gl.uniform1f(this.uTanHalfX, tanHalfX);
      gl.uniform2f(this.uLogZRange, this.scene.logZMin, this.scene.logZMax);
      gl.uniform1f(this.uExplode, this.explode);
      gl.uniform1f(this.uLiving, this.living);
      gl.uniform1f(this.uTime, this.time);
      gl.uniform4f(this.uDecon, this.deconCur[0], this.deconCur[1], this.deconCur[2], this.deconCur[3]);

      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.scene.count);
      gl.bindVertexArray(null);
    }
  }

  /* =========================================================================
   * Play 6: True 360° Equirectangular Spherical World Viewer + WebXR VR Mode
   * ========================================================================= */
  class AtelierPano360Viewer {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.opts = opts || {};
      const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, xrCompatible: true });
      if (!gl) throw new Error('WebGL2 is required for 360° viewer');
      this.gl = gl;
      this.prog = createProgram(gl, PANO_VS, PANO_FS);
      this.vao = gl.createVertexArray();

      this.uTexA = gl.getUniformLocation(this.prog, 'uTexA');
      this.uTexB = gl.getUniformLocation(this.prog, 'uTexB');
      this.uCamRight = gl.getUniformLocation(this.prog, 'uCamRight');
      this.uCamUp = gl.getUniformLocation(this.prog, 'uCamUp');
      this.uCamFwd = gl.getUniformLocation(this.prog, 'uCamFwd');
      this.uTanX = gl.getUniformLocation(this.prog, 'uTanX');
      this.uTanY = gl.getUniformLocation(this.prog, 'uTanY');
      this.uMix = gl.getUniformLocation(this.prog, 'uMix');
      this.uPortal = gl.getUniformLocation(this.prog, 'uPortal');
      this.uSplit = gl.getUniformLocation(this.prog, 'uSplit');
      this.uLiving = gl.getUniformLocation(this.prog, 'uLiving');
      this.uTime = gl.getUniformLocation(this.prog, 'uTime');
      this.uDecon = gl.getUniformLocation(this.prog, 'uDecon');

      this.textures = [];
      this.styleA = 0;
      this.styleB = 0;
      this.mix = 0.0;
      this.morphStart = 0;
      this.morphDur = 600;
      this.morphActive = false;
      this.portal = false;
      this.split = 0.5;
      this.living = 1.0;

      this.yaw = 0.0;       // 0 = sunrise center, PI = Monet's easel directly behind!
      this.pitch = 0.0;
      this.fovDeg = 76.0;
      this.autoPan = true;
      this.paused = true;
      this._camAnim = null;
      this._xrSession = null;
      this._xrRefSpace = null;

      this._setupInput();
      this._raf = requestAnimationFrame(t => this._loop(t));
    }

    _setupInput() {
      const c = this.canvas;
      let dragging = false, lx = 0, ly = 0;
      c.addEventListener('pointerdown', e => {
        dragging = true;
        this.autoPan = false;
        this._camAnim = null;
        if (this.opts.onUserInteract) this.opts.onUserInteract();
        lx = e.clientX; ly = e.clientY;
        c.setPointerCapture && c.setPointerCapture(e.pointerId);
      });
      c.addEventListener('pointermove', e => {
        if (!dragging) return;
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        this.yaw -= dx * 0.0046;
        this.pitch = Math.max(-0.82, Math.min(0.95, this.pitch + dy * 0.0042));
      });
      const stop = () => { dragging = false; };
      c.addEventListener('pointerup', stop);
      c.addEventListener('pointercancel', stop);
      c.addEventListener('wheel', e => {
        e.preventDefault();
        this.fovDeg = Math.max(42, Math.min(105, this.fovDeg + Math.sign(e.deltaY) * 4));
      }, { passive: false });
    }

    setPaused(p) {
      this.paused = !!p;
    }

    async loadPanoramas(urls) {
      const gl = this.gl;
      this.textures.forEach(t => gl.deleteTexture(t));
      this.textures = [];
      const loadImg = url => new Promise((res, rej) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => res(img);
        img.onerror = () => rej(new Error('Failed to load 360° panorama: ' + url));
        img.src = url;
      });
      const imgs = await Promise.all(urls.map(loadImg));
      for (const img of imgs) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        // Linear filtering without mipmaps avoids the equirectangular atan(-pi..+pi) seam derivative line!
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        this.textures.push(tex);
      }
      this.styleA = 0;
      this.styleB = 0;
      this.mix = 0.0;
      this.yaw = 0.0;
      this.pitch = 0.0;
      this.fovDeg = 76.0;
    }

    setStyle(idx, instant) {
      if (!this.textures.length) return;
      idx = Math.max(0, Math.min(this.textures.length - 1, idx));
      this.portal = false;
      if (instant) {
        this.styleA = idx;
        this.styleB = idx;
        this.mix = 0.0;
        this.morphActive = false;
        return;
      }
      if (this.mix > 0.5) this.styleA = this.styleB;
      this.styleB = idx;
      this.mix = 0.0;
      this.morphStart = performance.now();
      this.morphActive = true;
    }

    setPortal(on, idxA, idxB, splitVal) {
      this.portal = !!on;
      this.morphActive = false;
      if (typeof idxA === 'number') this.styleA = Math.max(0, Math.min(this.textures.length - 1, idxA));
      if (typeof idxB === 'number') this.styleB = Math.max(0, Math.min(this.textures.length - 1, idxB));
      if (typeof splitVal === 'number') this.split = Math.max(0, Math.min(1, splitVal));
    }

    setSplit(v) {
      this.split = Math.max(0, Math.min(1, v));
    }

    setLiving(on) {
      this.living = on ? 1.0 : 0.0;
    }

    lookAtYaw(targetYaw, targetPitch, durMs) {
      this.autoPan = false;
      // Take shortest angular arc
      let diff = ((targetYaw - this.yaw + Math.PI) % (2 * Math.PI)) - Math.PI;
      if (diff < -Math.PI) diff += 2 * Math.PI;
      this._camAnim = {
        start: performance.now(),
        dur: durMs || 1200,
        fromYaw: this.yaw,
        toYaw: this.yaw + diff,
        fromPitch: this.pitch,
        toPitch: targetPitch ?? 0.0,
      };
    }

    async isVRSupported() {
      if (!navigator.xr) return false;
      try {
        return await navigator.xr.isSessionSupported('immersive-vr');
      } catch {
        return false;
      }
    }

    async enterVR() {
      if (!navigator.xr) return false;
      if (this._xrSession) {
        await this._xrSession.end();
        return false;
      }
      const session = await navigator.xr.requestSession('immersive-vr');
      this._xrSession = session;
      const gl = this.gl;
      await gl.makeXRCompatible();
      session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
      this._xrRefSpace = await session.requestReferenceSpace('local');
      session.addEventListener('end', () => {
        this._xrSession = null;
        this._xrRefSpace = null;
      });
      const onXRFrame = (t, frame) => {
        if (!this._xrSession) return;
        this._xrSession.requestAnimationFrame(onXRFrame);
        const pose = frame.getViewerPose(this._xrRefSpace);
        if (!pose) return;
        const layer = this._xrSession.renderState.baseLayer;
        gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
        for (const view of pose.views) {
          const vp = layer.getViewport(view);
          gl.viewport(vp.x, vp.y, vp.width, vp.height);
          const m = view.transform.matrix;
          const right = [m[0], m[1], m[2]];
          const up = [m[4], m[5], m[6]];
          const fwd = [-m[8], -m[9], -m[10]];
          const p = view.projectionMatrix;
          const tanX = 1.0 / (p[0] || 1.0);
          const tanY = 1.0 / (p[5] || 1.0);
          this._drawFrame(t * 0.001, right, up, fwd, tanX, tanY);
        }
      };
      session.requestAnimationFrame(onXRFrame);
      return true;
    }

    _drawFrame(timeSec, right, up, fwd, tanX, tanY) {
      const gl = this.gl;
      gl.useProgram(this.prog);
      gl.bindVertexArray(this.vao);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[this.styleA]);
      gl.uniform1i(this.uTexA, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[this.styleB]);
      gl.uniform1i(this.uTexB, 1);

      gl.uniform3fv(this.uCamRight, right);
      gl.uniform3fv(this.uCamUp, up);
      gl.uniform3fv(this.uCamFwd, fwd);
      gl.uniform1f(this.uTanX, tanX);
      gl.uniform1f(this.uTanY, tanY);
      gl.uniform1f(this.uMix, this.mix);
      gl.uniform1i(this.uPortal, this.portal ? 1 : 0);
      gl.uniform1f(this.uSplit, this.split);
      gl.uniform1f(this.uLiving, this.living);
      gl.uniform1f(this.uTime, timeSec);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    }

    _loop(now) {
      this._raf = requestAnimationFrame(t => this._loop(t));
      if (this.paused || !this.textures.length || this._xrSession) return;
      const timeSec = now * 0.001;

      if (this._camAnim) {
        const a = this._camAnim;
        const p = Math.min(1.0, (now - a.start) / a.dur);
        const e = easeInOutCubic(p);
        this.yaw = a.fromYaw + (a.toYaw - a.fromYaw) * e;
        this.pitch = a.fromPitch + (a.toPitch - a.fromPitch) * e;
        if (p >= 1.0) this._camAnim = null;
      } else if (this.autoPan) {
        this.yaw += 0.0022;
      }

      if (this.morphActive && !this.portal && this.styleA !== this.styleB) {
        const p = Math.min(1.0, (now - this.morphStart) / this.morphDur);
        this.mix = p * p * (3 - 2 * p);
        if (p >= 1.0) {
          this.styleA = this.styleB;
          this.mix = 0.0;
          this.morphActive = false;
        }
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(2, Math.floor(this.canvas.clientWidth * dpr));
      const ch = Math.max(2, Math.floor(this.canvas.clientHeight * dpr));
      if (this.canvas.width !== cw || this.canvas.height !== ch) {
        this.canvas.width = cw;
        this.canvas.height = ch;
      }

      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, cw, ch);

      const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const fwd = [sy * cp, sp, -cy * cp];
      const right = [cy, 0, sy];
      const up = [-sy * sp, cp, cy * sp];
      const tanY = Math.tan((this.fovDeg * Math.PI / 180) * 0.5);
      const tanX = tanY * (cw / ch);

      this._drawFrame(timeSec, right, up, fwd, tanX, tanY);
    }
  }

  /* =========================================================================
   * Empathy Mode 3: Zero-Dependency Procedural Web Audio Mind Soundscape
   * Smoothly morphs environmental air & poetic tonal resonance per artist/world.
   * ========================================================================= */
  class AtelierMindAudio {
    constructor() {
      this.ctx = null;
      this.enabled = false;
      this.mood = 'real';
      this.master = null;
      this.noiseFilter = null;
      this.noiseGain = null;
      this.lfo = null;
      this.lfoDepth = null;
      this.oscs = [];
      this.oscGain = null;
    }

    _init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = 0.0001;
      master.connect(ctx.destination);
      this.master = master;

      // 4-second looping pink noise buffer for organic wind, mist, and ocean surf
      const len = ctx.sampleRate * 4;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.04;
        b6 = w * 0.115926;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 340;
      filter.Q.value = 0.8;

      const nGain = ctx.createGain();
      nGain.gain.value = 0.35;

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.14;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 90;
      lfo.connect(lfoDepth);
      lfoDepth.connect(filter.frequency);
      lfo.start();

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(master);
      noise.start();

      this.noiseFilter = filter;
      this.noiseGain = nGain;
      this.lfo = lfo;
      this.lfoDepth = lfoDepth;

      // Soft warm tonal pad (3 sine oscillators through gentle lowpass)
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 620;
      const oGain = ctx.createGain();
      oGain.gain.value = 0.08;
      padFilter.connect(oGain);
      oGain.connect(master);
      this.oscGain = oGain;

      const freqs = [146.83, 220.0, 329.63];
      for (const f of freqs) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = 0.33;
        o.connect(g);
        g.connect(padFilter);
        o.start();
        this.oscs.push(o);
      }
    }

    toggle() {
      this._init();
      if (!this.ctx) return false;
      if (this.ctx.state === 'suspended') this.ctx.resume();
      this.enabled = !this.enabled;
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(this.enabled ? 0.24 : 0.0001, t, 0.28);
      if (this.enabled) this.setMood(this.mood);
      return this.enabled;
    }

    setMood(mood) {
      this.mood = mood || 'real';
      if (!this.ctx || !this.enabled) return;
      const t = this.ctx.currentTime;
      const presets = {
        real:       { f: 420, q: 0.65, ng: 0.42, lfo: 0.14, d: 120, og: 0.025, notes: [146.83, 220.0, 293.66] },
        monet:      { f: 310, q: 0.90, ng: 0.28, lfo: 0.10, d:  70, og: 0.14,  notes: [146.83, 220.0, 329.63] },
        vangogh:    { f: 520, q: 1.90, ng: 0.40, lfo: 0.34, d: 210, og: 0.16,  notes: [110.00, 164.81, 261.63] },
        renoir:     { f: 380, q: 0.80, ng: 0.25, lfo: 0.16, d:  90, og: 0.14,  notes: [196.00, 246.94, 293.66] },
        qianli:     { f: 460, q: 1.10, ng: 0.24, lfo: 0.09, d:  80, og: 0.15,  notes: [146.83, 220.00, 293.66] },
        wave:       { f: 240, q: 0.70, ng: 0.68, lfo: 0.19, d: 130, og: 0.09,  notes: [ 82.41, 123.47, 164.81] },
        nighthawks: { f: 180, q: 1.40, ng: 0.20, lfo: 0.06, d:  30, og: 0.13,  notes: [130.81, 196.00, 233.08] },
      };
      const p = presets[this.mood] || presets.real;
      this.noiseFilter.frequency.setTargetAtTime(p.f, t, 0.45);
      this.noiseFilter.Q.setTargetAtTime(p.q, t, 0.45);
      this.noiseGain.gain.setTargetAtTime(p.ng, t, 0.45);
      this.lfo.frequency.setTargetAtTime(p.lfo, t, 0.45);
      this.lfoDepth.gain.setTargetAtTime(p.d, t, 0.45);
      this.oscGain.gain.setTargetAtTime(p.og, t, 0.45);
      for (let i = 0; i < this.oscs.length; i++) {
        this.oscs[i].frequency.setTargetAtTime(p.notes[i], t, 0.45);
      }
    }
  }

  global.AtelierSplatViewer = AtelierSplatViewer;
  global.AtelierPano360Viewer = AtelierPano360Viewer;
  global.AtelierMindAudio = AtelierMindAudio;
})(window);
