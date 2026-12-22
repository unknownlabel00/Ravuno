// Tells Google about every shop and every piece that is still for sale
const SUPABASE_URL = "https://qixrcxwinvcwqddnvowq.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_2LdyldgK6bdhssGp_Kz3JQ_7f4GcRAg"; // the public key the shop itself uses
const SITE = "https://ravuno.netlify.app";

export default async () => {
  const read = async (path: string) => { const r = await fetch(`${SUPABASE_URL}/rest/v1${path}`, { headers: { apikey: SUPABASE_ANON_KEY } }); if (!r.ok) throw new Error(`database ${r.status}`); return r.json(); };
  try {
    const urls: string[] = [];
    for (const s of await read("/storefronts?select=user_id,slug")) {
      urls.push(`${SITE}/store/${s.slug}`);
      for (const i of await read(`/items?select=id&user_id=eq.${s.user_id}&status=eq.listed&show_on_storefront=eq.true&order=created_at.desc&limit=1000`)) urls.push(`${SITE}/store/${s.slug}/item/${i.id}`);
    }
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${u}</loc></url>`).join("\n")}\n</urlset>\n`,
      { headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=0, must-revalidate", "Netlify-CDN-Cache-Control": "public, s-maxage=3600" } });
  } catch (e) {
    console.error("sitemap", (e as Error).message);
    return new Response("Unavailable", { status: 503 });
  }
};

export const config = { path: "/sitemap.xml" };
