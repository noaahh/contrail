// What the app has to know of a MapLibre style before it can write on it: a font its glyph server
// has, and whom to credit, as plain text and links (never the style's HTML).
export type Credit = { text: string; url: string | null };
export type Basemap = { fonts: string[]; credits: Credit[] };
const OSM: Credit = { text: '© OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' };
export const UNKNOWN: Basemap = { fonts: ['Noto Sans Regular'], credits: [OSM] };

const plain = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&copy;/g, '©').replace(/&amp;/g, '&').replace(/&(nbsp|#160);/g, ' ').replace(/&[a-z#0-9]+;/gi, '').replace(/\s+/g, ' ').trim();
export function creditsIn(html: string): Credit[] {
  const links = [...html.matchAll(/<a\b[^>]*?href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ text: plain(m[2]), url: /^https:\/\/[^\s]+$/.test(m[1]) ? m[1] : null }));
  return (links.length ? links : [{ text: plain(html), url: null }]).filter((c) => c.text);
}
const isOsm = (c: Credit) => /openstreetmap/i.test(c.text);

export async function readBasemap(url: string, get: (url: string) => Promise<any> = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })): Promise<Basemap> {
  const style = await get(url), out = new Map<string, Credit>([[OSM.text, OSM]]);
  const html = await Promise.all(Object.values(style.sources ?? {}).map(async (s: any) => s.attribution ?? (typeof s.url === 'string' && /^https?:/.test(s.url) ? await get(s.url).then((t) => t.attribution, () => null) : null)));
  for (const h of html) if (typeof h === 'string') for (const c of creditsIn(h)) if (!isOsm(c) && !out.has(c.text)) out.set(c.text, c);
  const font = (style.layers ?? []).map((l: any) => l.layout?.['text-font']).find((x: any) => Array.isArray(x) && x.length && x.every((n: any) => typeof n === 'string') && x[0] !== 'literal');
  return { fonts: font ?? UNKNOWN.fonts, credits: [...out.values()] };
}
