// The colours of the sky per pixel, as text both GPUs take: WebGL in the browser (src/sky-gl.js, GLSL)
// and Skia on the phone (mobile/src/sky/shader.ts, SkSL, which knows vec2 and vec3 as well). What
// differs stays there: reading the texture, and which way up a pixel is counted.
import { TEX } from './sky-color.js';

// Screen to direction, the inverse of projection.js. look() takes pixels right of and above the
// centre; texRow() the row of an elevation in the texture sky-color.js makes, in texels.
export const LOOK = `
uniform vec2 uCenter; uniform float uScale, uK; uniform vec3 uF, uR, uU;
vec3 look(vec2 px) {
  vec2 q = px / uScale / (1.0 + uK);
  float rho2 = dot(q, q);
  float cz = (-rho2 * uK + sqrt(1.0 + rho2 * (1.0 - uK * uK))) / (rho2 + 1.0);
  return normalize(q.x * (cz + uK) * uR + q.y * (cz + uK) * uU + cz * uF);
}
float elevation(vec3 d) { return degrees(asin(clamp(d.z, -1.0, 1.0))); }
float azimuth(vec3 d) { float a = degrees(atan(d.x, d.y)); return a < 0.0 ? a + 360.0 : a; }
float texCol(float az) { return az / 360.0 * ${TEX.W.toFixed(1)} + 0.5; }
float texRow(float el) {
  return pow(clamp((el - ${TEX.lo.toFixed(1)}) / ${TEX.span.toFixed(1)}, 0.0, 1.0), ${(1 / TEX.pow).toFixed(6)}) * ${(TEX.H - 1).toFixed(1)} + 0.5;
}
float grain(vec2 p) { return (fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; } // against banding
`;

// The sun's disc and its glow over the colour c in direction d.
export const SUN = `
uniform vec3 uSun, uSunColor; uniform float uSunR, uSunOn;
vec3 withSun(vec3 c, vec3 d) {
  float a = acos(clamp(dot(d, uSun), -1.0, 1.0));
  c = mix(c, uSunColor, uSunOn * smoothstep(uSunR * 1.15, uSunR * 0.85, a));
  return c + uSunColor * uSunOn * 0.22 * exp(-a / (uSunR * 3.0));
}
`;
