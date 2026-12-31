// Fills in the page title, link preview (WhatsApp, Threads, Facebook...) and tab icon for shop pages.
// Those apps read only the first HTML and never run the shop's code, so it has to be done here.
// If anything goes wrong the visitor simply gets the normal page.
import { fmtRM, productTitle, saleFor } from "../../src/pricing.ts";

const SUPABASE_URL = "https://qixrcxwinvcwqddnvowq.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_2LdyldgK6bdhssGp_Kz3JQ_7f4GcRAg"; // the public key the shop itself uses
const SITE = "https://ravuno.netlify.app";

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function read(path: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1${path}`, { headers: { apikey: SUPABASE_ANON_KEY }, signal: AbortSignal.timeout(2500) });
  if (!res.ok) throw new Error(`database ${res.status}`);
  return res.json();
}

export function buildHead(slug: string, store: any, logoUrl: string, item: any, collections: any[]): string {
  const name = store.name || `@${slug}`;
  const base = `${SITE}/store/${slug}`;
  const version = (logoUrl.match(/[?&]v=(\d+)/) || [])[1] || "1";
  let title = name, url = base, extra = "";
  let description = store.intro || "Hand-picked second-hand pieces. Once they're gone, they're gone.";
  let image = logoUrl ? `${SITE}/store-logo/${slug}/share.png?v=${version}` : "";
  let imageAlt = name;
  // a store can set its own 1200x630 share picture (storefronts.share_image_url); clearing it brings back the logo card
  const shareImage = String(store.share_image_url || "");
  if (/^https:\/\/[^\s"<>]+$/.test(shareImage)) { image = shareImage; imageAlt = name; }
  let imageSize = image ? `<meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" />` : "";

  if (item) {
    const model = { id: item.id, title: item.title, brand: item.brand, itemType: item.item_type, price: item.price, sale: item.sale, showOnStorefront: true };
    const sold = item.status === "sold";
    const sale: any = saleFor(model, { store: store.sale, collections: collections.map((c) => ({ sale: c.sale, itemIds: (c.item_ids || []).map(String) })) });
    const what = productTitle(model), a = item.attributes || {};
    url = `${base}/item/${item.id}`;
    title = `${what} | ${sold ? "Sold" : fmtRM(sale.price)}`;
    description = [
      sale.off > 0 && !sold ? `Was ${fmtRM(Number(item.price))}` : "",
      a.size ? `Size ${a.size}` : "",
      item.condition ? `Condition ${item.condition}/10` : "",
      item.colour || "",
      `From ${name}`,
    ].filter(Boolean).join(" · ");
    if (item.photos && item.photos[0]) {
      image = `${SITE}/.netlify/images?url=${encodeURIComponent(item.photos[0])}&w=1080&fm=jpg&q=78`;
      imageAlt = what; imageSize = "";
    }
    const product = {
      "@context": "https://schema.org", "@type": "Product", name: what, image: item.photos || [], description, url,
      ...(item.brand ? { brand: { "@type": "Brand", name: item.brand } } : {}),
      offers: { "@type": "Offer", url, price: Number(sale.price).toFixed(2), priceCurrency: "MYR", itemCondition: "https://schema.org/UsedCondition", availability: `https://schema.org/${sold ? "SoldOut" : "InStock"}` },
    };
    extra = `<meta property="product:price:amount" content="${esc(Number(sale.price).toFixed(2))}" /><meta property="product:price:currency" content="MYR" />
    <script type="application/ld+json">${JSON.stringify(product).replace(/</g, "\\u003c")}</script>`;
  }
  const icon = logoUrl ? `${SITE}/store-logo/${slug}/icon.png?v=${version}`.replace(SITE, "") : "";
  return `<title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${esc(url)}" />
    <meta property="og:type" content="${item ? "product" : "website"}" />
    <meta property="og:site_name" content="${esc(name)}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${esc(url)}" />
    ${image ? `<meta property="og:image" content="${esc(image)}" /><meta property="og:image:alt" content="${esc(imageAlt)}" />${imageSize}<meta name="twitter:card" content="summary_large_image" />` : ""}
    ${icon ? `<link rel="icon" type="image/png" href="${esc(icon.replace("/icon.png", "/tab.png"))}" /><link rel="apple-touch-icon" href="${esc(icon)}" />` : ""}
    ${extra}`;
}

export function fillPage(html: string, head: string, hasIcon: boolean): string {
  let page = html.replace(/<title>[\s\S]*?<\/title>/i, "");
  if (hasIcon) page = page.replace(/<link[^>]*rel="(?:icon|apple-touch-icon)"[^>]*>/gi, "");
  return page.replace(/<\/head>/i, () => `${head}\n  </head>`);
}

export default async (request: Request, context: any) => {
  const page = await context.next();
  if (request.method !== "GET" || !(page.headers.get("content-type") || "").includes("text/html")) return page;
  const html = await page.text();
  const headers = new Headers(page.headers);
  headers.delete("content-length"); headers.delete("etag"); headers.delete("content-encoding");
  headers.set("cache-control", "public, max-age=0, must-revalidate");
  const plain = () => { headers.set("netlify-cdn-cache-control", "no-store"); return new Response(html, { status: page.status, headers }); };
  try {
    const m = new URL(request.url).pathname.match(/^\/store\/([a-zA-Z0-9-]+)(?:\/item\/([0-9a-f-]{36}))?\/?$/i);
    if (!m) return plain();
    const [store] = await read(`/storefronts?select=user_id,name,intro,sale,share_image_url&slug=eq.${m[1]}`);
    if (!store) return plain();
    const [logo, items, collections] = await Promise.all([
      read(`/branding?select=logo_url&user_id=eq.${store.user_id}`),
      m[2] ? read(`/items?select=id,title,brand,item_type,price,status,condition,colour,attributes,photos,sale&id=eq.${m[2]}&user_id=eq.${store.user_id}`) : [],
      m[2] ? read(`/collections?select=item_ids,sale&user_id=eq.${store.user_id}`) : [],
    ]);
    const logoUrl = logo[0]?.logo_url || "";
    // the same page for everyone, so Netlify keeps it for 5 minutes; ?src=... doesn't change it
    headers.set("netlify-cdn-cache-control", "public, s-maxage=300, stale-while-revalidate=300");
    headers.set("netlify-vary", "query=none");
    return new Response(fillPage(html, buildHead(m[1], store, logoUrl, items[0], collections), !!logoUrl), { status: page.status, headers });
  } catch (e) {
    console.error("store preview", (e as Error).message);
    return plain();
  }
};

export const config = { path: ["/store/:slug", "/store/:slug/", "/store/:slug/item/:id"], cache: "manual", onError: "bypass" };
