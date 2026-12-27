import { Skia } from '@shopify/react-native-skia';
import { TEX } from '@core/sky-color.js';

// The sky on the GPU, two passes over the same projection (core/projection.js, inverted per pixel):
// the colours with sun and moon behind the planes' trails, the hills in front of them.
const HEAD = `
uniform float2 uCenter; uniform float uScale, uK; uniform float3 uF, uR, uU;
uniform shader uSky;
const float PI = 3.14159265;
float3 look(float2 xy) {
  float2 q = float2(xy.x - uCenter.x, uCenter.y - xy.y) / uScale / (1.0 + uK);
  float rho2 = dot(q, q);
  float cz = (-rho2 * uK + sqrt(1.0 + rho2 * (1.0 - uK * uK))) / (rho2 + 1.0);
  return normalize(q.x * (cz + uK) * uR + q.y * (cz + uK) * uU + cz * uF);
}
float elevation(float3 d) { return degrees(asin(clamp(d.z, -1.0, 1.0))); }
float azimuth(float3 d) { float a = degrees(atan(d.x, d.y)); return a < 0.0 ? a + 360.0 : a; }
float3 skyAt(float az, float el) {
  float v = pow(clamp((el - ${TEX.lo.toFixed(1)}) / ${TEX.span.toFixed(1)}, 0.0, 1.0), ${(1 / TEX.pow).toFixed(6)});
  return uSky.eval(float2(az / 360.0 * ${TEX.W.toFixed(1)} + 0.5, v * ${(TEX.H - 1).toFixed(1)} + 0.5)).rgb;
}
float noise(float2 p) { return (fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; }
`;

const SKY = `${HEAD}
uniform float3 uSun, uSunColor, uMoon; uniform float uSunR, uSunOn, uMoonR, uLit, uDark;
half4 main(float2 xy) {
  float3 d = look(xy);
  float3 c = skyAt(azimuth(d), elevation(d));
  float a = acos(clamp(dot(d, uSun), -1.0, 1.0));
  c = mix(c, uSunColor, uSunOn * smoothstep(uSunR * 1.15, uSunR * 0.85, a));
  c += uSunColor * uSunOn * 0.22 * exp(-a / (uSunR * 3.0));
  // The moon: a ball lit from where the sun is, drawn a little larger than it is.
  float cm = dot(d, uMoon), m = acos(clamp(cm, -1.0, 1.0));
  if (m < uMoonR * 7.0) {
    c += float3(0.86, 0.89, 0.94) * 0.16 * uDark * uLit * pow(clamp(1.0 - m / (uMoonR * 7.0), 0.0, 1.0), 2.0) * step(uMoonR, m);
    float edge = 1.0 - smoothstep(uMoonR * 0.93, uMoonR * 1.05, m);
    float3 o = (d - uMoon * cm) / sin(uMoonR);
    float3 n = o - uMoon * sqrt(max(0.0, 1.0 - dot(o, o)));
    float lit = smoothstep(-0.08, 0.1, dot(n, uSun));
    float3 disc = mix(float3(0.94, 0.957, 0.98), float3(0.957, 0.945, 0.9), uDark);
    c = mix(c, disc, edge * lit * (0.55 + 0.45 * uDark));
    c = mix(c, float3(0.59, 0.63, 0.7), edge * (1.0 - lit) * 0.1 * uDark);
  }
  return half4(half3(c + noise(xy)), 1.0);
}`;

// Distance bands from far and pale to near and dark, then the trees and roofs of blocked sectors.
const HILLS = `${HEAD}
uniform shader uNow, uNext; uniform float uBlend, uNight, uDim, uCols; uniform float3 uGround;
`;
const top = (s: string) => `float top_${s}(float az, float row) {
  float f = az / 360.0 * uCols, i = floor(f), a = code_${s}(i, row), b = code_${s}(i + 1.0, row);
  return abs(a - b) > 25.0 ? max(a, b) : mix(a, b, f - i);
}
`;
// SkSL takes no shader as an argument, so the lookup is written out for each of the two pictures.
const codeOf = (s: string) => `float code_${s}(float col, float row) {
  half4 t = ${s}.eval(float2(mod(col, uCols) + 0.5, row + 0.5));
  return (floor(t.r * 255.0 + 0.5) * 256.0 + floor(t.g * 255.0 + 0.5)) / 65535.0 * 180.0 - 90.0;
}
`;
const HILLS_SRC = HILLS + ['uNow', 'uNext'].map((s) => codeOf(s) + top(s)).join('') + `
float ridge(float az, float row) { return uBlend <= 0.0 ? top_uNow(az, row) : mix(top_uNow(az, row), top_uNext(az, row), uBlend); }
half4 main(float2 xy) {
  float3 d = look(xy);
  float el = elevation(d), az = azimuth(d), px = degrees(1.0 / uScale) * 0.7;
  if (el > 75.0) return half4(0.0);
  float3 sky = skyAt(az, 0.5);
  float4 c = float4(0.0);
  for (int k = 0; k < 5; k++) {
    float b = float(4 - k), t = b > 3.5 ? 0.77 : b > 2.5 ? 0.65 : b > 1.5 ? 0.5 : b > 0.5 ? 0.3 : 0.0;
    float a = 1.0 - smoothstep(-px, px, el - ridge(az, b));
    float3 land = mix(uGround, sky, mix(t * (1.0 - 0.25 * uNight), 0.85, uDim * 0.45));
    c = mix(c, float4(land, 1.0), a);
  }
  for (int k = 0; k < 2; k++) {
    float h = ridge(az, 5.0 + float(k)), a = 1.0 - smoothstep(-px, px, el - h);
    float down = clamp((h - el) / (h + 4.0), 0.0, 1.0), dark = (k == 0 ? 0.3 : 0.42) * mix(1.0, 0.45, down);
    c = mix(c, float4(uGround * (1.0 - dark), 1.0), h > 0.0 ? a : 0.0);
  }
  return half4(half4(float4((c.rgb + noise(xy)) * c.a, c.a)));
}`;

const compile = (name: string, src: string) => {
  const e = Skia.RuntimeEffect.Make(src);
  if (!e) throw new Error(`${name} shader did not compile`);
  return e;
};
export const skyEffect = () => compile('sky', SKY);
export const hillsEffect = () => compile('hills', HILLS_SRC);
