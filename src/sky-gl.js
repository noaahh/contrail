// The sky itself on the GPU: one full-screen pass for the colours (looked up per pixel from the
// texture sky-color.js makes, so the model lives in one place, dithered against banding), the sun
// disc, and the stars as points. A few hundred bytes of shader instead of a 3D engine; it draws
// only when the view or the sky changed. Returns null without WebGL (sky-view.js then paints a
// plain gradient).
import { TEX } from '../core/sky-color.js';

const VS_QUAD = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';

// Screen pixel -> direction, the inverse of projection.js (gl_FragCoord is from the bottom left).
const FS_SKY = `precision highp float;
uniform vec2 uCenter; uniform float uScale, uK; uniform vec3 uF, uR, uU;
uniform sampler2D uSky; uniform vec3 uSun, uSunColor; uniform float uSunR, uSunOn;
const float PI = 3.14159265;
void main() {
  vec2 q = (gl_FragCoord.xy - uCenter) / uScale / (1.0 + uK);
  float rho2 = dot(q, q);
  float cz = (-rho2 * uK + sqrt(1.0 + rho2 * (1.0 - uK * uK))) / (rho2 + 1.0);
  vec3 d = normalize(q.x * (cz + uK) * uR + q.y * (cz + uK) * uU + cz * uF);
  float el = degrees(asin(clamp(d.z, -1.0, 1.0)));
  float az = degrees(atan(d.x, d.y));
  float v = pow(clamp((el - ${TEX.lo.toFixed(1)}) / ${TEX.span.toFixed(1)}, 0.0, 1.0), ${(1 / TEX.pow).toFixed(6)});
  vec2 uv = vec2(az / 360.0 + ${(0.5 / TEX.W).toFixed(6)}, (v * ${(TEX.H - 1).toFixed(1)} + 0.5) / ${TEX.H.toFixed(1)});
  vec3 c = texture2D(uSky, uv).rgb;
  float a = acos(clamp(dot(d, uSun), -1.0, 1.0));
  c = mix(c, uSunColor, uSunOn * smoothstep(uSunR * 1.15, uSunR * 0.85, a));
  c += uSunColor * uSunOn * 0.22 * exp(-a / (uSunR * 3.0));
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
}`;

// Stars: J2000 unit vectors turned to east, north, up by uStar (astro.js starMatrix), lifted by
// refraction, projected like everything else. Size and brightness by magnitude, faded by the
// twilight (uLim: the faintest magnitude you could see now) and low over the horizon.
const VS_STARS = `precision highp float;
attribute vec3 aPos; attribute float aMag, aBV;
uniform mat3 uStar; uniform vec2 uCenter, uRes; uniform float uScale, uK, uLim, uDpr, uAlpha; uniform vec3 uF, uR, uU;
varying vec4 vColor;
void main() {
  vec3 d = uStar * aPos;
  float el = degrees(asin(clamp(d.z, -1.0, 1.0)));
  float lift = el > -2.0 ? 1.02 / tan(radians(el + 10.3 / (el + 5.11))) / 60.0 : 0.0;
  float h = length(d.xy), e2 = radians(el + lift);
  if (h > 0.0) d = vec3(d.xy / h * cos(e2), sin(e2));
  float cz = dot(d, uF), den = cz + uK;
  float a = smoothstep(uLim + 0.4, uLim - 1.4, aMag) * mix(0.42, 1.0, clamp((4.2 - aMag) / 5.0, 0.0, 1.0)) * smoothstep(-0.5, 7.0, el) * uAlpha;
  if (den < 0.05 || a < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec2 s = uCenter + vec2(dot(d, uR), dot(d, uU)) * (1.0 + uK) * uScale / den;
  gl_Position = vec4(s / uRes * 2.0 - 1.0, 0.0, 1.0);
  float size = max(2.4, 5.6 - 0.8 * aMag);
  gl_PointSize = size * uDpr;
  vec3 warm = vec3(1.0, 0.82, 0.62), cool = vec3(0.78, 0.86, 1.0), white = vec3(1.0, 0.98, 0.95);
  vec3 col = aBV < 0.4 ? mix(cool, white, clamp((aBV + 0.2) / 0.6, 0.0, 1.0)) : mix(white, warm, clamp((aBV - 0.4) / 1.2, 0.0, 1.0));
  vColor = vec4(col, a);
}`;
const FS_STARS = `precision mediump float;
varying vec4 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float k = exp(-r * r * 5.0) * (1.0 - smoothstep(0.85, 1.0, r));
  gl_FragColor = vec4(vColor.rgb, vColor.a * k);
}`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
    gl.deleteShader(s); // goes with the program
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const loc = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p, i).name; loc[u] = gl.getUniformLocation(p, u); }
  return { p, loc: new Proxy(loc, { get: (t, k) => t[k] ?? null }) }; // uniforms the compiler dropped: null, a no-op
}

export function createSkyGL(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
  if (!gl) return null;
  let sky, stars;
  try { sky = program(gl, VS_QUAD, FS_SKY); stars = program(gl, VS_STARS, FS_STARS); } catch (e) { console.warn('sky shaders', e); return null; }
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let starBuf = null, starCount = 0;

  return {
    gl,
    setSky(bytes) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, TEX.W, TEX.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    },
    // cat: astro.js parseStars(). Faintest drawn last so the bright ones sit on top.
    setStars(cat) {
      const data = new Float32Array(cat.n * 5);
      for (let i = 0; i < cat.n; i++) {
        const j = cat.n - 1 - i;
        data.set([cat.xyz[j * 3], cat.xyz[j * 3 + 1], cat.xyz[j * 3 + 2], cat.mag[j], cat.bv[j]], i * 5);
      }
      starBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      starCount = cat.n;
    },
    // cam: projection.js camera (CSS px); dpr: device px per CSS px of this canvas.
    // s: { sun: unit ENU, sunR (rad), sunColor [r,g,b], sunOn, starMatrix (rows), lim, starAlpha }
    draw(cam, dpr, s) {
      const w = canvas.width, h = canvas.height;
      gl.viewport(0, 0, w, h);
      const center = [cam.cx * dpr, h - cam.cy * dpr], scale = cam.scale * dpr;
      gl.useProgram(sky.p);
      const L = sky.loc;
      gl.uniform2f(L.uCenter, ...center); gl.uniform1f(L.uScale, scale); gl.uniform1f(L.uK, cam.k);
      gl.uniform3fv(L.uF, cam.f); gl.uniform3fv(L.uR, cam.r); gl.uniform3fv(L.uU, cam.u);
      gl.uniform3fv(L.uSun, s.sun); gl.uniform3fv(L.uSunColor, s.sunColor); gl.uniform1f(L.uSunR, s.sunR); gl.uniform1f(L.uSunOn, s.sunOn);
      gl.uniform1i(L.uSky, 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      const pa = gl.getAttribLocation(sky.p, 'p');
      gl.enableVertexAttribArray(pa);
      gl.vertexAttribPointer(pa, 2, gl.FLOAT, false, 0, 0);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disableVertexAttribArray(pa);
      if (!starCount || s.starAlpha <= 0) return;
      gl.useProgram(stars.p);
      const S = stars.loc, m = s.starMatrix;
      // mat3 uniforms are column-major: column j holds row entries m[0][j], m[1][j], m[2][j].
      gl.uniformMatrix3fv(S.uStar, false, [m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]);
      gl.uniform2f(S.uCenter, ...center); gl.uniform2f(S.uRes, w, h); gl.uniform1f(S.uScale, scale); gl.uniform1f(S.uK, cam.k);
      gl.uniform1f(S.uLim, s.lim); gl.uniform1f(S.uDpr, dpr); gl.uniform1f(S.uAlpha, s.starAlpha);
      gl.uniform3fv(S.uF, cam.f); gl.uniform3fv(S.uR, cam.r); gl.uniform3fv(S.uU, cam.u);
      gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
      const attrs = [['aPos', 3, 0], ['aMag', 1, 12], ['aBV', 1, 16]].map(([name, size, off]) => {
        const a = gl.getAttribLocation(stars.p, name);
        gl.enableVertexAttribArray(a);
        gl.vertexAttribPointer(a, size, gl.FLOAT, false, 20, off);
        return a;
      });
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, starCount);
      for (const a of attrs) gl.disableVertexAttribArray(a);
    },
    // Not the context itself: the canvas stays, and the next scene on it (another place) gets the same one back.
    dispose() {
      for (const x of [sky.p, stars.p]) gl.deleteProgram(x);
      for (const b of [quad, starBuf]) gl.deleteBuffer(b);
      gl.deleteTexture(tex);
    },
  };
}
