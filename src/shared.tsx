import React from "react";
import { useRef } from "react";
import { ChevronRight, ChevronLeft, X, Download } from "lucide-react";
import { fmtRM, productTitle } from "./pricing";
export { applySale, fmtRM, productTitle, saleFor } from "./pricing";

// ---------- Supabase backend (plain REST — the supabase-js SDK isn't available in this sandbox) ----------
export const SUPABASE_URL = "https://qixrcxwinvcwqddnvowq.supabase.co";

export const SUPABASE_ANON_KEY = "sb_publishable_2LdyldgK6bdhssGp_Kz3JQ_7f4GcRAg";

export const AUTH_URL = `${SUPABASE_URL}/auth/v1`;

export const REST_URL = `${SUPABASE_URL}/rest/v1`;

// ---------- Small photo copies ----------
// The shop grid shows a small square copy of each product photo; the product page shows the full photo.
// The copy sits next to the original as <name>_s480.jpg (max 480px, same shape as the original).
// The dashboard makes it on every new upload; older photos got theirs from a one-off job.
// Anything that isn't one of our product photos is returned unchanged, so it never points at a missing file.
export const SMALL_PHOTO_SIZE = 480;
export const SMALL_PHOTO_SUFFIX = "_s480.jpg";
export function smallPhoto(url) {
  return typeof url === "string" && url.includes("/storage/v1/object/public/product-photos/") && /\.(jpe?g|png)$/i.test(url)
    ? url.replace(/\.(jpe?g|png)$/i, SMALL_PHOTO_SUFFIX)
    : url;
}

export const SESSION_KEY = "ravuno_session";

export function loadStoredSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch (e) { return null; }
}

export async function authRequest(path, body) {
  const res = await fetch(`${AUTH_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.msg || data.error || "Something went wrong. Please try again.");
  return data;
}

export const signInRequest = (email, password) => authRequest("/token?grant_type=password", { email, password });

export const refreshSessionRequest = (refresh_token) => authRequest("/token?grant_type=refresh_token", { refresh_token });

export async function updatePasswordRequest(accessToken, newPassword) {
  const res = await fetch(`${AUTH_URL}/user`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ password: newPassword }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.msg || data.error || "Couldn't update password.");
  return data;
}

export async function signOutRequest(session) {
  try {
    await fetch(`${AUTH_URL}/logout`, { method: "POST", headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` } });
  } catch (e) { /* best effort — clearing local session is what actually matters */ }
}

export async function checkoutIsOpen() {
  try {
    const res = await fetch(`${REST_URL}/rpc/checkout_is_open`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY }, body: "{}" });
    if (!res.ok) return false;
    return (await res.json()) === true;
  } catch (e) { return false; }
}

// generic REST call to a Postgres table, with a single retry after refreshing an expired session
export async function apiRequest(path, options, session, onSession) {
  const run = (s) => fetch(`${REST_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${s.access_token}`,
      Prefer: "return=representation",
      ...(options?.headers || {}),
    },
  });
  let res = await run(session);
  if (res.status === 401 && session?.refresh_token) {
    const refreshed = await refreshSessionRequest(session.refresh_token);
    onSession?.(refreshed);
    session = refreshed;
    res = await run(session);
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || "Request failed");
  }
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// row <-> app-model mapping (DB uses snake_case; the app's components use camelCase)
export function rowToItem(row) {
  return {
    id: row.id, title: row.title || "", category: row.category || "", itemType: normalizeItemType(row.item_type),
    brand: row.brand || "", condition: row.condition || "", colour: row.colour || "", colourCondition: row.colour_condition || "", remark: row.remark || "", pattern: row.pattern || "",
    cost: row.cost ?? "", price: row.price ?? "", sku: row.sku || "", status: row.status || "listed",
    attributes: row.attributes || {}, customAttributes: row.custom_attributes || [], photos: row.photos || [],
    addedOn: row.added_on, listedOn: row.listed_on, soldOn: row.sold_on,
    showOnStorefront: row.show_on_storefront ?? false,
    featured: row.featured ?? false,
    sale: row.sale || null, reservedUntil: row.reserved_until || null, reservedOrder: row.reserved_order || null,
    listedPlatforms: row.listed_platforms || {},
    purchaseId: row.purchase_id || null, costBeforeLink: row.cost_before_link ?? null, costLinkedAt: row.cost_linked_at || null,
  };
}

// attribute definitions per category (apparel and "other" are handled specially)
export const CATEGORY_DEFS = {
  footwear: {
    attributes: [
      { id: "shoeType", label: "Shoe Type" },
      { id: "size", label: "Size" },
      { id: "usSize", label: "US Size" },
      { id: "ukSize", label: "UK Size" },
      { id: "euSize", label: "EU Size" },
      { id: "footLength", label: "Foot Length (cm)", type: "number" },
      { id: "material", label: "Material" },
    ],
  },
  bags: {
    attributes: [
      { id: "bagType", label: "Bag Type" },
      { id: "material", label: "Material" },
      { id: "width", label: "Width (cm)", type: "number" },
      { id: "height", label: "Height (cm)", type: "number" },
      { id: "depth", label: "Depth (cm)", type: "number" },
      { id: "strapLength", label: "Strap Length (cm)", type: "number" },
      { id: "closureType", label: "Closure Type" },
    ],
  },
  watches: {
    attributes: [
      { id: "watchType", label: "Watch Type" },
      { id: "model", label: "Model" },
      { id: "movement", label: "Movement" },
      { id: "caseSize", label: "Case Size (mm)", type: "number" },
      { id: "caseMaterial", label: "Case Material" },
      { id: "strapMaterial", label: "Strap Material" },
      { id: "dialColour", label: "Dial Colour" },
      { id: "waterResistance", label: "Water Resistance" },
      { id: "serialNumber", label: "Serial / Model Number" },
    ],
  },
  electronics: {
    attributes: [
      { id: "deviceType", label: "Device Type" },
      { id: "model", label: "Model" },
      { id: "serialNumber", label: "Serial Number" },
      { id: "workingCondition", label: "Function / Working Condition" },
      { id: "accessories", label: "Accessories Included" },
      { id: "storage", label: "Storage / Capacity" },
      { id: "batteryCondition", label: "Battery Condition" },
      { id: "connectivity", label: "Connectivity" },
    ],
  },
  home: {
    attributes: [
      { id: "material", label: "Material" },
      { id: "dimensions", label: "Dimensions" },
      { id: "weight", label: "Weight" },
      { id: "includedItems", label: "Included Items" },
    ],
  },
  books: {
    attributes: [
      { id: "author", label: "Author" },
      { id: "publisher", label: "Publisher" },
      { id: "isbn", label: "ISBN" },
      { id: "edition", label: "Edition" },
      { id: "language", label: "Language" },
      { id: "publicationYear", label: "Publication Year", type: "number" },
      { id: "format", label: "Format" },
    ],
  },
  games: {
    attributes: [
      { id: "platform", label: "Platform" },
      { id: "edition", label: "Edition" },
      { id: "manufacturer", label: "Manufacturer" },
      { id: "year", label: "Year", type: "number" },
      { id: "region", label: "Region" },
      { id: "includedItems", label: "Included Items" },
      { id: "authenticity", label: "Authenticity / Notes" },
    ],
  },
};

export const APPAREL_BOTTOM_TYPES = ["Jeans", "Pants", "Shorts", "Skirt", "Dress", "Other bottomwear"];

// "Crewneck" and "Sweater" are just a "Sweatshirt"; anything still saved or imported under an old name is read as the new one
export const normalizeItemType = (t) => (["crewneck", "sweater"].includes(String(t || "").trim().toLowerCase()) ? "Sweatshirt" : String(t || "").trim());

// CATEGORY-LOGIC-START
// Customers browse by "shop category". Apparel stays the internal parent category: each apparel piece's shop category
// is worked out from its item type, so nothing stored in the database has to change.
export const SHOP_CATEGORIES = [
  { id: "tshirts", label: "T-Shirts", parent: "apparel", types: ["T-Shirt"] },
  { id: "shirts", label: "Shirts", parent: "apparel", types: ["Shirt", "Polo"] },
  { id: "hoodies", label: "Hoodies", parent: "apparel", types: ["Hoodie"] },
  { id: "sweatshirts", label: "Sweatshirts", parent: "apparel", types: ["Sweatshirt"] },
  { id: "jackets", label: "Jackets", parent: "apparel", types: ["Jacket"] },
  { id: "pants", label: "Pants", parent: "apparel", types: ["Pants"] },
  { id: "jeans", label: "Jeans", parent: "apparel", types: ["Jeans"] },
  { id: "shorts", label: "Shorts", parent: "apparel", types: ["Shorts"] },
  { id: "other-clothing", label: "Other Clothing", parent: "apparel", types: [] }, // everything else that is apparel
  { id: "footwear", label: "Footwear", parent: "footwear" },
  { id: "bags", label: "Bags", parent: "bags" },
  { id: "watches", label: "Watches", parent: "watches" },
  { id: "electronics", label: "Electronics", parent: "electronics" },
  { id: "home", label: "Home & Living", parent: "home" },
  { id: "books", label: "Books", parent: "books" },
  { id: "games", label: "Games & Collectibles", parent: "games" },
  { id: "other", label: "Other", parent: "other" },
];

export const shopKey = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function shopCategoryOf(item) {
  const cat = String((item && item.category) || "").toLowerCase();
  if (cat === "apparel") {
    const type = shopKey(normalizeItemType(item.itemType));
    const hit = SHOP_CATEGORIES.find((c) => c.parent === "apparel" && (c.types || []).some((t) => shopKey(t) === type));
    return hit ? hit.id : "other-clothing";
  }
  const hit = SHOP_CATEGORIES.find((c) => c.id === cat && c.parent !== "apparel");
  return hit ? hit.id : "other";
}

export const shopCategoryLabel = (id) => { const c = SHOP_CATEGORIES.find((x) => x.id === id); return c ? c.label : ""; };

// TAG-LOGIC-START
export const tagNorm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/['’`]/g, "").replace(/[^a-z0-9& ]+/g, " ").replace(/\s+/g, " ").trim();

export function rowToTag(r) {
  const eras = Array.isArray(r.eras) ? r.eras : [];
  return {
    id: r.id, brand: r.brand || "", founded: r.founded || "", origin: r.origin || "", about: r.about || "",
    foundOn: Array.isArray(r.found_on) ? r.found_on : [], aliases: Array.isArray(r.aliases) ? r.aliases : [], published: r.published !== false,
    eras: eras.map((e) => ({ start: Number(e.start) || 0, end: Number(e.end) || Number(e.start) || 0, label: String(e.label || ""), clue: String(e.clue || ""), photo: String(e.photo || "") })),
  };
}

// how well a brand matches what the visitor typed: 0 = exact, 1 = starts with, 2 = a word starts with, 3 = contains, null = no match
export function tagMatchRank(tag, q) {
  const n = tagNorm(q);
  if (!n) return 0;
  const names = [tag.brand, ...(tag.aliases || [])].map(tagNorm);
  let best = null;
  for (const name of names) {
    let r = null;
    if (name === n) r = 0;
    else if (name.startsWith(n)) r = 1;
    else if (name.split(" ").some((w) => w.startsWith(n))) r = 2;
    else if (n.length >= 3 && name.includes(n)) r = 3;
    if (r !== null && (best === null || r < best)) best = r;
  }
  return best;
}

// unclear/other apparel item types default to "top" unless explicitly a bottom type
export function getApparelSubcategory(itemType) {
  return APPAREL_BOTTOM_TYPES.includes(itemType) ? "bottom" : "top";
}

// approximate vintage/second-hand sizing — a suggestion only, never overwrites a manually entered size
export function computeSuggestedSize(a, sub) {
  if (sub === "bottom") {
    const w = parseFloat(a.waist);
    return w ? `W${w}` : "";
  }
  const c = parseFloat(a.chest);
  if (!c) return "";
  if (c <= 19) return "XS";
  if (c <= 20) return "S";
  if (c <= 22) return "M";
  if (c <= 24) return "L";
  if (c <= 26) return "XL";
  if (c <= 28) return "XXL";
  return "XXXL";
}

export function getFilledAttrLines(p) {
  if (p.category === "other") {
    return (p.customAttributes || []).filter((c) => c.label && c.value).map((c) => `${c.label}: ${c.value}`);
  }
  const defs = CATEGORY_DEFS[p.category]?.attributes || [];
  return defs.filter((d) => p.attributes?.[d.id]).map((d) => `${d.label}: ${p.attributes[d.id]}`);
}

export function apparelMeasureParts(a, sub) {
  const parts = sub === "bottom"
    ? [["Waist", a.waist], ["Length", a.length], ["Front Rise", a.frontRise], ["Thigh", a.thigh], ["Leg Opening", a.legOpening]]
    : [["Chest", a.chest], ["Length", a.length], ["Shoulder", a.shoulder], ["Sleeve", a.sleeve]];
  return parts.filter(([, v]) => v).map(([label, v]) => `${label}: ${v}"`);
}

// FIT-LOGIC-START
// Fit from the two flat measurements of a top (length vs armpit-to-armpit chest), picked from the shop's own stock (Jan 2027):
//   Crop  = length 24" or less AND length no more than the chest (ratio <= 1.00)
//   Boxy  = any other top with length at most 1.10 x chest (wide and short)
//   Regular = everything longer than that (no chip)
// A manual pick saved in attributes.fit ("crop" | "boxy" | "regular") wins over the worked-out one.
export const FIT_LABELS = { crop: "Crop", boxy: "Boxy", regular: "Regular" };
export function autoFit(a, itemType, category) {
  if (category && category !== "apparel") return null;
  if (getApparelSubcategory(itemType) !== "top") return null;
  const num = (v) => parseFloat(String(v ?? "").replace(/[^0-9.]/g, ""));
  const c = num(a && a.chest), l = num(a && a.length);
  if (!(c > 0) || !(l > 0)) return null;
  const r = l / c;
  if (l <= 24 && r <= 1.0) return "crop";
  if (r <= 1.1) return "boxy";
  return "regular";
}
// { fit, manual } or null. fit is "crop" | "boxy" | "regular"
export function fitOf(p) {
  if (!p || p.category !== "apparel" || getApparelSubcategory(p.itemType) !== "top") return null;
  const a = p.attributes || {};
  if (FIT_LABELS[a.fit]) return { fit: a.fit, manual: true };
  const f = autoFit(a, p.itemType, p.category);
  return f ? { fit: f, manual: false } : null;
}
// the word to show on a chip or in a listing: only Crop and Boxy get one
export function fitTag(p) {
  const f = fitOf(p);
  return f && f.fit !== "regular" ? FIT_LABELS[f.fit] : "";
}
// FIT-LOGIC-END

// tokens available to a custom template: {title} {brand} {category} {condition} {colour} {remark} {price} {sku} {size} {measurements}
export function getDisplaySize(p) {
  if (p.category !== "apparel") return "";
  const a = p.attributes || {};
  const sub = getApparelSubcategory(p.itemType);
  return a.size || computeSuggestedSize(a, sub) || "";
}

// fullscreen photo viewer with prev/next and touch-swipe support
// SALE-LOGIC-START
// a sale rule is { kind: "percent" | "off" | "price", value }. "off" and "price" only touch pieces that cost more than the value,
// so a piece that is already at or below the sale price is left alone.
export const ruleText = (r) => (r.kind === "percent" ? `${r.value}% off` : r.kind === "off" ? `RM${r.value} off` : `RM${r.value} each`);

// CUSTOMER-LOGIC-START
// Phone numbers are stored as digits with the country code (Malaysia by default): "011-5635 8946" -> "601156358946"
export function normalizePhone(input) {
  let d = String(input || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "60" + d.slice(1);
  else if (d.startsWith("1") && d.length <= 10) d = "60" + d;
  return /^[0-9]{9,15}$/.test(d) ? d : "";
}

export const formatPhone = (d) => (d ? `+${d}` : "");

// a piece another customer is holding for an unpaid order
export const isReserved = (item, now) => !!(item && item.reservedUntil && new Date(item.reservedUntil).getTime() > (now == null ? Date.now() : now));

export function orderLabel(o) {
  if (!o) return "";
  if (o.status === "cancelled") return o.payment_status === "expired" ? "Expired" : "Cancelled";
  if (o.payment_status === "pending") return "Awaiting payment";
  if (o.payment_status === "claimed") return "Payment being checked";
  if (o.payment_status === "refunded") return "Refunded";
  return { placed: "Paid", processing: "Processing", shipped: "Shipped", delivered: "Delivered", completed: "Completed" }[o.status] || "Order placed";
}

export function timeLeft(expiresAt, now) {
  const ms = new Date(expiresAt).getTime() - (now == null ? Date.now() : now);
  if (!(ms > 0)) return "Expired";
  const mins = Math.floor(ms / 60000), h = Math.floor(mins / 60), m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// one plain sentence on what the shipping did to your profit
export function shippingNote(o, cost) {
  const fee = Number(o.shipping_fee || 0);
  if (cost === "" || cost == null || isNaN(Number(cost))) {
    return o.free_shipping || fee === 0 ? "Free shipping order: enter what the courier charged so your profit stays right." : `Customer paid ${fmtRM(fee)}. Leave the cost blank if the courier charged the same.`;
  }
  const c = Number(cost), gap = Math.round((fee - c) * 100) / 100;
  if (gap === 0) return `Customer paid ${fmtRM(fee)}, courier ${fmtRM(c)}: no difference.`;
  return gap > 0 ? `Customer paid ${fmtRM(fee)}, courier ${fmtRM(c)}: +${fmtRM(gap)} for you.` : `Customer paid ${fmtRM(fee)}, courier ${fmtRM(c)}: ${fmtRM(-gap)} out of your pocket.`;
}

export function rowToCollection(r) {
  return { id: r.id, sale: r.sale || null, title: r.title || "", description: r.description || "", coverUrl: r.cover_url || "", itemIds: Array.isArray(r.item_ids) ? r.item_ids.map(String) : [] };
}

export const rm = (n) => fmtRM(Number(n || 0));

export const fmtWhen = (d) => new Date(d).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function Lightbox({ photos, index, onIndexChange, onClose, onDownload }) {
  const touchStartX = useRef(null);
  if (!photos || photos.length === 0) return null;
  const next = () => onIndexChange((index + 1) % photos.length);
  const prev = () => onIndexChange((index - 1 + photos.length) % photos.length);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ background: "rgba(20,17,14,0.9)" }} onClick={onClose}>
      <button onClick={onClose} className="absolute top-4 right-4 w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "#17171A", color: "#F2F0EA" }} aria-label="Close">
        <X size={16} />
      </button>
      {photos.length > 1 && (
        <button onClick={(e) => { e.stopPropagation(); prev(); }} className="absolute left-2 sm:left-6 w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "#17171A", color: "#F2F0EA" }} aria-label="Previous photo">
          <ChevronLeft size={18} />
        </button>
      )}
      <img
        src={photos[index]}
        alt=""
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touchStartX.current == null) return;
          const dx = e.changedTouches[0].clientX - touchStartX.current;
          if (dx > 50) prev(); else if (dx < -50) next();
          touchStartX.current = null;
        }}
        className="max-h-[80vh] max-w-full object-contain rounded-lg"
      />
      {photos.length > 1 && (
        <button onClick={(e) => { e.stopPropagation(); next(); }} className="absolute right-2 sm:right-6 w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "#17171A", color: "#F2F0EA" }} aria-label="Next photo">
          <ChevronRight size={18} />
        </button>
      )}
      {onDownload && (
        <button onClick={(e) => { e.stopPropagation(); onDownload(index); }}
          className="absolute bottom-6 flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg"
          style={{ background: "#17171A", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
          <Download size={13} /> Download this photo
        </button>
      )}
    </div>
  );
}
