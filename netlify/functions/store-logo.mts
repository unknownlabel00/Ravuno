// The seller's logo on the shop's dark background: a wide card for link previews (share.png) a square
// home-screen icon (icon.png, solid because iPhones turn see-through icons black) and a see-through tab icon (tab.png).
// It always follows whatever logo is set in the dashboard.
import { PNG } from "pngjs";

const SUPABASE_URL = "https://qixrcxwinvcwqddnvowq.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_2LdyldgK6bdhssGp_Kz3JQ_7f4GcRAg"; // the public key the shop itself uses
const PHOTOS = `${SUPABASE_URL}/storage/v1/object/public/product-photos/`;
const BG = [12, 12, 12]; // the shop's background, #0C0C0C

type Pic = { width: number; height: number; data: Uint8Array };

// the part of the logo that isn't see-through, so empty margins don't make it tiny
function bounds(p: Pic) {
  let x0 = p.width, y0 = p.height, x1 = -1, y1 = -1;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (p.data[(y * p.width + x) * 4 + 3] > 12) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? { x: 0, y: 0, w: p.width, h: p.height } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function compose(logo: Pic, W: number, H: number, boxW: number, boxH: number, clear = false): Buffer {
  const b = bounds(logo), scale = Math.min(boxW / b.w, boxH / b.h);
  const w = Math.max(1, Math.round(b.w * scale)), h = Math.max(1, Math.round(b.h * scale));
  const left = Math.round((W - w) / 2), top = Math.round((H - h) / 2);
  const out = new PNG({ width: W, height: H, colorType: 2 });
  for (let i = 0; i < W * H; i++) { out.data[i * 4] = BG[0]; out.data[i * 4 + 1] = BG[1]; out.data[i * 4 + 2] = BG[2]; out.data[i * 4 + 3] = clear ? 0 : 255; }
  const n = Math.max(2, Math.min(6, Math.ceil(1 / scale))); // samples per side: smooth when shrinking and when enlarging
  const at = (x: number, y: number) => (Math.min(b.h - 1, Math.max(0, y)) + b.y) * logo.width * 4 + (Math.min(b.w - 1, Math.max(0, x)) + b.x) * 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, bl = 0, a = 0;
    for (let sy = 0; sy < n; sy++) for (let sx = 0; sx < n; sx++) {
      const fx = (x + (sx + 0.5) / n) / scale - 0.5, fy = (y + (sy + 0.5) / n) / scale - 0.5;
      const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      for (const [dx, dy, k] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
        const i = at(ix + dx, iy + dy), al = (logo.data[i + 3] / 255) * k;
        r += logo.data[i] * al; g += logo.data[i + 1] * al; bl += logo.data[i + 2] * al; a += al;
      }
    }
    const c = n * n, rest = 1 - a / c, o = ((top + y) * W + left + x) * 4;
    if (clear) { if (a > 0) { out.data[o] = Math.round(r / a); out.data[o + 1] = Math.round(g / a); out.data[o + 2] = Math.round(bl / a); } out.data[o + 3] = Math.round((a / c) * 255); continue; }
    out.data[o] = Math.round(r / c + BG[0] * rest); out.data[o + 1] = Math.round(g / c + BG[1] * rest); out.data[o + 2] = Math.round(bl / c + BG[2] * rest);
  }
  return PNG.sync.write(out, { colorType: clear ? 6 : 2 });
}

export default async (req: Request, context: any) => {
  const { slug, kind } = context.params;
  if (!/^[a-zA-Z0-9-]+$/.test(slug) || !["share.png", "icon.png", "tab.png"].includes(kind)) return new Response("Not found", { status: 404 });
  const read = async (path: string) => { const r = await fetch(`${SUPABASE_URL}/rest/v1${path}`, { headers: { apikey: SUPABASE_ANON_KEY } }); if (!r.ok) throw new Error(`database ${r.status}`); return r.json(); };
  try {
    const [store] = await read(`/storefronts?select=user_id&slug=eq.${slug}`);
    const logoUrl = store ? (await read(`/branding?select=logo_url&user_id=eq.${store.user_id}`))[0]?.logo_url || "" : "";
    if (!logoUrl.startsWith(PHOTOS)) return new Response("Not found", { status: 404 });
    const file = await fetch(logoUrl);
    if (!file.ok) throw new Error(`logo ${file.status}`);
    const logo = PNG.sync.read(Buffer.from(await file.arrayBuffer()));
    const png = kind === "share.png" ? compose(logo, 1200, 630, 1000, 510) : kind === "tab.png" ? compose(logo, 96, 96, 96, 96, true) : compose(logo, 180, 180, 160, 160);
    return new Response(png, { headers: {
      "Content-Type": "image/png", "Cache-Control": "public, max-age=86400",
      "Netlify-CDN-Cache-Control": "public, s-maxage=604800", "Netlify-Vary": "query=v", // a new logo has a new v
    } });
  } catch (e) {
    console.error("store logo", (e as Error).message);
    return new Response("Unavailable", { status: 502 });
  }
};

export const config = { path: "/store-logo/:slug/:kind" };
