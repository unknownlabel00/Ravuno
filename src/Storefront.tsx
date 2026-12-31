import React from "react";
import { useState, useEffect, useRef } from "react";
import { ChevronRight, ChevronLeft, Image as ImageIcon, Search, ShoppingBag, User, ArrowRight, Shirt, Recycle, ShieldCheck, Truck, SlidersHorizontal } from "lucide-react";
import { ProductPage } from "./ProductPage";
import { DealSection, PromoBar, PromoHero, activePromo, dealPieces } from "./Promo";
import { AUTH_URL, Lightbox, REST_URL, SHOP_CATEGORIES, SUPABASE_ANON_KEY, apiRequest, authRequest, checkoutIsOpen, fmtRM, fmtWhen, formatPhone, getDisplaySize, isReserved, loadStoredSession, normalizeItemType, normalizePhone, orderLabel, productTitle, rm, rowToCollection, rowToItem, rowToTag, ruleText, saleFor, shippingNote, shopCategoryLabel, shopCategoryOf, signInRequest, signOutRequest, smallPhoto, tagMatchRank, tagNorm, timeLeft, updatePasswordRequest } from "./shared";

// customers (shoppers) get their own session slot, so a customer login can never overwrite or become an admin login
const SHOPPER_SESSION_KEY = "ravuno_shopper_session";

function loadShopperSession() {
  try { return JSON.parse(localStorage.getItem(SHOPPER_SESSION_KEY)); } catch (e) { return null; }
}

function saveShopperSession(session) {
  if (session) localStorage.setItem(SHOPPER_SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SHOPPER_SESSION_KEY);
}

const shopperSessionFrom = (d) => ({ access_token: d.access_token, refresh_token: d.refresh_token, user: d.user });

// are customer accounts open yet? (a yes/no flag the database exposes without revealing any settings)
async function shopperAccountsOpen() {
  try {
    const res = await fetch(`${REST_URL}/rpc/shopper_accounts_open`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY }, body: "{}" });
    if (!res.ok) return false;
    return (await res.json()) === true;
  } catch (e) { return false; }
}

async function authUserRequest(accessToken) {
  const res = await fetch(`${AUTH_URL}/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.msg || "invalid link");
  return data;
}

// for the public storefront — no logged-in session exists, relies entirely on
// the public RLS policies on storefronts/items for anonymous visitors
async function publicApiRequest(path) {
  const res = await fetch(`${REST_URL}${path}`, { headers: { apikey: SUPABASE_ANON_KEY } });
  if (!res.ok) throw new Error("Request failed");
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// the shop categories that have at least one piece, in the order above
function shopCategoriesPresent(items) {
  const seen = new Set((items || []).map(shopCategoryOf));
  return SHOP_CATEGORIES.map((c) => c.id).filter((id) => seen.has(id));
}

// what the product page shows: "Hoodies", or "Shirts · Polo" when the exact type adds something
function categoryLine(item) {
  const id = shopCategoryOf(item);
  const c = SHOP_CATEGORIES.find((x) => x.id === id);
  const type = normalizeItemType(item.itemType);
  const parts = [c ? c.label : ""];
  if (type && String(item.category).toLowerCase() === "apparel" && !(c && (c.types || [])[0] === type)) parts.push(type);
  else if (type && String(item.category).toLowerCase() !== "apparel") parts.push(type);
  return parts.filter(Boolean).join(" · ");
}

// SHOP-FILTER-START
const PRICE_BANDS = [
  { id: "", label: "Any price" },
  { id: "u30", label: "Under RM30", min: 0, max: 30 },
  { id: "30-60", label: "RM30 to RM60", min: 30, max: 60 },
  { id: "60-100", label: "RM60 to RM100", min: 60, max: 100 },
  { id: "100", label: "RM100 and up", min: 100, max: Infinity },
];

const priceInBand = (price, bandId) => {
  const b = PRICE_BANDS.find((x) => x.id === bandId);
  if (!b || !b.id) return true;
  const n = Number(price);
  return Number.isFinite(n) && n >= b.min && n < b.max;
};

const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];

const sizeRank = (s) => { const i = SIZE_ORDER.indexOf(String(s).toUpperCase()); return i === -1 ? 100 : i; };

const sortSizes = (list) => [...list].sort((a, b) => sizeRank(a) - sizeRank(b) || String(a).localeCompare(String(b), undefined, { numeric: true }));

// the filters on top of category/search: sizes (any of), one brand, one price band
function passesShopFilters(item, f, effectivePrice, size) {
  if (f.sizes && f.sizes.length && !f.sizes.some((x) => String(x).toLowerCase() === String(size || "").toLowerCase())) return false;
  if (f.brand && String(item.brand || "").trim().toLowerCase() !== String(f.brand).toLowerCase()) return false;
  if (f.colour && String(item.colour || "").trim().toLowerCase() !== String(f.colour).toLowerCase()) return false;
  if (!priceInBand(effectivePrice, f.price)) return false;
  return true;
}

// TAG-CHARTS-START
// Reference charts shipped with the site (public/tag-charts). Compiled by third parties; the sites credited on each original are listed under it.
const TAG_CHARTS = {"hanes": [{"file": "hanes-1.jpg","credits": ["redcloud.co.jp"]},{"file": "hanes-2.jpg","credits": []}],"fruit-of-the-loom": [{"file": "fruit-of-the-loom-1.jpg","credits": ["vintagefashionguild.org","feeet2.sblo.jp","facebook.com/usedplay"]}],"healthknit": [{"file": "healthknit-1.jpg","credits": ["vintagematome.com","defunkd.com"]}],"screen-stars": [{"file": "screen-stars-1.jpg","credits": ["feeet2.sblo.jp","rewarevintage.com","defunkd.com"]}],"giant": [{"file": "giant-1.jpg","credits": []}],"gildan": [{"file": "gildan-1.jpg","credits": []}],"levis": [{"file": "levis-1.jpg","credits": ["vintagefashionguild.org","rewarevintage.com"]}],"adidas": [{"file": "adidas-1.jpg","credits": ["feeet2.sblo.jp","fashion-basics.com"]}],"nike": [{"file": "nike-1.jpg","credits": ["vintagefashionguild.org","labels-creative.com"]}],"puma": [{"file": "puma-1.jpg","credits": ["vintagematome.com"]}],"champion": [{"file": "champion-1.jpg","credits": ["redcloud.co.jp","e-begin.jp","vintagematome.com"]},{"file": "champion-2.jpg","credits": ["redcloud.co.jp","e-begin.jp"]}],"patagonia": [{"file": "patagonia-1.jpg","credits": ["blog.livedoor.jp","feeet2.sblo.jp"]}],"russell-athletic": [{"file": "russell-athletic-1.jpg","credits": ["defunkd.com","redcloud.co.jp"]}],"stussy": [{"file": "stussy-1.jpg","credits": ["feeet2.sblo.jp","vintagefashionguild.org"]}],"lacoste": [{"file": "lacoste-1.jpg","credits": ["vintagefashionguild.org","leahdeleon.com"]}],"new-balance": [{"file": "new-balance-1.jpg","credits": ["grailed.com","classicfootballshirts.co.uk"]}],"givenchy": [{"file": "givenchy-1.jpg","credits": ["vintagefashionguild.org"]},{"file": "givenchy-2.jpg","credits": ["vintagefashionguild.org"]}],"louis-feraud": [{"file": "louis-feraud-1.jpg","credits": ["vintagefashionguild.org"]}],"bullocks-wilshire": [{"file": "bullocks-wilshire-1.jpg","credits": ["vintagefashionguild.org"]}],"bally": [{"file": "bally-1.jpg","credits": ["vintagefashionguild.org"]}],"christian-dior": [{"file": "christian-dior-1.jpg","credits": ["flavialafer.com","vintagefashionguild.org"]},{"file": "christian-dior-2.jpg","credits": ["flavialafer.com","vintagefashionguild.org"]}],"banana-republic": [{"file": "banana-republic-1.jpg","credits": ["vintagefashionguild.org"]}],"mcgregor": [{"file": "mcgregor-1.jpg","credits": ["vintagefashionguild.org","fuzzylizzie.com"]}],"bvd": [{"file": "bvd-1.jpg","credits": ["vintagefashionguild.org","vintagematome.com"]}],"geoffrey-beene": [{"file": "geoffrey-beene-1.jpg","credits": ["vintagefashionguild.org"]}],"bill-blass": [{"file": "bill-blass-1.jpg","credits": ["vintagefashionguild.org","fuzzylizzie.com"]}],"jantzen": [{"file": "jantzen-1.jpg","credits": ["vintagefashionguild.org","glamoursurf.com"]}],"white-stag": [{"file": "white-stag-1.jpg","credits": ["vintagefashionguild.org"]}],"woolrich": [{"file": "woolrich-1.jpg","credits": ["thefedoralounge.com"]}],"j-c-penney": [{"file": "j-c-penney-1.jpg","credits": ["vintagefashionguild.org"]}],"lee": [{"file": "lee-1.jpg","credits": ["redcloud.co.jp"]},{"file": "lee-2.jpg","credits": ["redcloud.co.jp"]}],"big-mac": [{"file": "big-mac-1.jpg","credits": ["redcloud.co.jp"]}],"carhartt": [{"file": "carhartt-1.jpg","credits": ["redcloud.co.jp"]}],"wrangler": [{"file": "wrangler-1.jpg","credits": ["redcloud.co.jp"]}],"ralph-lauren": [{"file": "ralph-lauren-1.jpg","credits": ["vintagefashionguild.org","feeet2.sblo.jp","youtube.com"]}],"guy-laroche": [{"file": "guy-laroche-1.jpg","credits": ["vintagefashionguild.org","fuzzylizzie.com"]}],"courreges": [{"file": "courreges-1.jpg","credits": ["vintagefashionguild.org","fuzzylizzie.com"]}],"oscar-de-la-renta": [{"file": "oscar-de-la-renta-1.jpg","credits": ["vintagefashionguild.org"]}],"calvin-klein": [{"file": "calvin-klein-1.jpg","credits": ["vintagefashionguild.org","coutureallure.blogspot.com"]}],"yves-saint-laurent": [{"file": "yves-saint-laurent-1.jpg","credits": ["flavialafer.com"]}],"versace": [{"file": "versace-1.jpg","credits": ["vintagefashionguild.org"]}],"chanel": [{"file": "chanel-1.jpg","credits": ["flavialafer.com","vintagefashionguild.org"]}],"burberry": [{"file": "burberry-1.jpg","credits": ["vintagefashionguild.org"]}],"dolce-and-gabbana": [{"file": "dolce-and-gabbana-1.jpg","credits": ["vintagefashionguild.org"]}],"kenzo": [{"file": "kenzo-1.jpg","credits": ["vintagefashionguild.org"]}],"valentino": [{"file": "valentino-1.jpg","credits": ["vintagefashionguild.org"]}],"hermes": [{"file": "hermes-1.jpg","credits": ["vintagefashionguild.org"]}],"moschino": [{"file": "moschino-1.jpg","credits": ["vintagefashionguild.org"]}]};

const tagSlug = (s) => tagNorm(s).replace(/&/g, "and").replace(/ /g, "-");

function tagSearch(list, q) {
  const out = [];
  for (const t of list) { const r = tagMatchRank(t, q); if (r !== null) out.push([r, t]); }
  out.sort((a, b) => a[0] - b[0] || a[1].brand.localeCompare(b[1].brand));
  return out.map((x) => x[1]);
}

const eraTouchesDecade = (e, decade) => e.start <= decade + 9 && e.end >= decade;

function tagByDecade(list, decade) { return decade ? list.filter((t) => t.eras.some((e) => eraTouchesDecade(e, decade))) : list; }

function tagDecades(list) {
  const set = new Set();
  for (const t of list) for (const e of t.eras) { for (let d = Math.floor(e.start / 10) * 10; d <= e.end; d += 10) if (d >= 1920 && d <= 2020) set.add(d); }
  return [...set].sort((a, b) => a - b);
}

// store items that belong to this brand (matches the brand name or any alias on whole words)
function tagItemsForBrand(items, tag) {
  const names = [tag.brand, ...(tag.aliases || [])].map(tagNorm).filter(Boolean);
  return items.filter((it) => {
    const b = tagNorm(it.brand);
    if (!b) return false;
    return names.some((n) => b === n || (n.length >= 4 && (` ${b} `.includes(` ${n} `) || ` ${n} `.includes(` ${b} `) && b.length >= 4)));
  });
}

// SHOPPER-LOGIC-START
const MY_STATES = ["Johor", "Kedah", "Kelantan", "Melaka", "Negeri Sembilan", "Pahang", "Perak", "Perlis", "Pulau Pinang", "Sabah", "Sarawak", "Selangor", "Terengganu", "Kuala Lumpur", "Labuan", "Putrajaya"];

// Pulls name, phone and address out of a pasted block (e.g. copied from a courier or chat app). Returns only the fields it found; the form still lets the shopper check and edit each box.
function parseAddressPaste(text) {
  let parts = String(text || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 1 && parts[0].includes(",")) parts = parts[0].split(",").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return {};
  const out = {};
  const aliases = { penang: "Pulau Pinang", kl: "Kuala Lumpur", "wp kuala lumpur": "Kuala Lumpur", "w.p. kuala lumpur": "Kuala Lumpur", "negri sembilan": "Negeri Sembilan", malacca: "Melaka" };
  let rest = parts.slice();
  // phone: a line that is mostly digits
  const phoneIdx = rest.findIndex((s) => { const d = s.replace(/\D/g, ""); return d.length >= 9 && d.length <= 13 && /^[+\d\s()-]+$/.test(s); });
  if (phoneIdx >= 0) { out.phone = rest[phoneIdx]; rest.splice(phoneIdx, 1); }
  // state (full name, or a known alias) anywhere in the block
  const blob = rest.join(" ").toLowerCase();
  let state = MY_STATES.find((st) => new RegExp(`(^|[^a-z])${st.toLowerCase()}([^a-z]|$)`).test(blob));
  if (!state) { const key = Object.keys(aliases).find((k) => new RegExp(`(^|[^a-z])${k.replace(".", "\\.")}([^a-z]|$)`).test(blob)); if (key) state = aliases[key]; }
  if (state) out.state = state;
  if (/(^|[^a-z])malaysia([^a-z]|$)/i.test(blob)) out.country = "Malaysia";
  // postcode: five digits on a line
  const pcLine = rest.findIndex((s) => /\b\d{5}\b/.test(s));
  let cityFromLine = "";
  if (pcLine >= 0) {
    const m = rest[pcLine].match(/\b(\d{5})\b/);
    out.postcode = m[1];
    cityFromLine = rest[pcLine].replace(/\b\d{5}\b/, " ");
    rest.splice(pcLine, 1);
  }
  const stripWords = (s) => { let t = s; if (state) t = t.replace(new RegExp(state, "ig"), " "); return t.replace(/malaysia/ig, " ").replace(/[,;]+/g, " ").replace(/\s+/g, " ").trim(); };
  // on the postcode line the state is only dropped when it trails the city ("50450 Kuala Lumpur Selangor"); "81100 Johor Bahru" keeps its city name
  cityFromLine = cityFromLine.replace(/malaysia/ig, " ").replace(/[,;]+/g, " ").replace(/\s+/g, " ").trim();
  if (state && cityFromLine.toLowerCase().endsWith(state.toLowerCase()) && cityFromLine.length > state.length) cityFromLine = cityFromLine.slice(0, -state.length).trim();
  // name: first short line with no digits and no state/postcode words
  const nameIdx = rest.findIndex((s) => s.length >= 2 && s.length <= 60 && !/\d/.test(s) && !MY_STATES.some((st) => s.toLowerCase().includes(st.toLowerCase())));
  if (nameIdx >= 0) { out.fullName = rest[nameIdx]; rest.splice(nameIdx, 1); }
  // what is left are address lines, plus the city if it sat on its own line
  let addr = rest.map(stripWords).filter(Boolean);
  if (cityFromLine) out.city = cityFromLine;
  else if (addr.length > 1 && out.postcode) { out.city = addr.pop(); }
  if (addr.length) out.address1 = addr[0];
  if (addr.length > 1) out.address2 = addr.slice(1).join(", ");
  // a name or phone alone is not an address: only report a result when there is a postcode or an address line
  if (!out.postcode && !out.address1) return {};
  return out;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function passwordProblem(pw) {
  const p = String(pw || "");
  if (p.length < 10) return "Use at least 10 characters.";
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return "Include at least one letter and one number.";
  return "";
}

function validateAddress(f) {
  const e = {};
  const line1 = String(f.address1 || "").trim(), country = String(f.country || "").trim(), pc = String(f.postcode || "").trim();
  if (!line1) e.address1 = "Enter your street address."; else if (line1.length > 120) e.address1 = "That address line is too long.";
  if (String(f.address2 || "").trim().length > 120) e.address2 = "That address line is too long.";
  if (!String(f.city || "").trim()) e.city = "Enter your city.";
  if (!String(f.state || "").trim()) e.state = "Select your state.";
  if (!country) e.country = "Enter your country.";
  const isMY = country.toLowerCase() === "malaysia";
  if (!pc) e.postcode = "Enter your postcode.";
  else if (isMY ? !/^[0-9]{5}$/.test(pc) : !/^[A-Za-z0-9 -]{3,10}$/.test(pc)) e.postcode = isMY ? "Malaysian postcodes have 5 digits." : "Enter a valid postcode.";
  return e;
}

function validateSignup(f) {
  const e = {};
  const name = String(f.fullName || "").trim();
  if (name.length < 2) e.fullName = "Enter your full name."; else if (name.length > 80) e.fullName = "That name is too long.";
  if (!normalizePhone(f.phone)) e.phone = "Enter a valid phone number, e.g. 011-2345 6789.";
  if (!EMAIL_RE.test(String(f.email || "").trim())) e.email = "Enter a valid email address.";
  const pp = passwordProblem(f.password);
  if (pp) e.password = pp;
  if (!f.confirmPassword) e.confirmPassword = "Confirm your password.";
  else if (!pp && f.password !== f.confirmPassword) e.confirmPassword = "The passwords don't match.";
  Object.assign(e, validateAddress(f));
  if (!f.agree) e.agree = "Please agree to continue.";
  return e;
}

// what the sign-up form sends to Supabase Auth; a database trigger turns it into the shopper's profile
function signupPayload(f) {
  return {
    full_name: String(f.fullName || "").trim(), phone: normalizePhone(f.phone),
    address_line1: String(f.address1 || "").trim(), address_line2: String(f.address2 || "").trim(),
    city: String(f.city || "").trim(), state: String(f.state || "").trim(), postcode: String(f.postcode || "").trim(),
    country: String(f.country || "").trim(), marketing_opt_in: !!f.marketing,
  };
}

function friendlySignupError(msg) {
  const m = String(msg || "").toLowerCase();
  if (m.includes("already registered") || m.includes("already been registered")) return "We couldn't create that account. If you already have one, log in or reset your password.";
  if (m.includes("database error") || m.includes("not allowed") || m.includes("closed") || m.includes("disabled")) return "Sign-ups aren't open right now. Please try again later.";
  if (m.includes("rate limit") || m.includes("too many") || m.includes("seconds")) return "Too many attempts. Please wait a few minutes and try again.";
  if (m.includes("password")) return "That password isn't accepted. Try a longer one with letters and numbers.";
  return "We couldn't create your account. Please check your details and try again.";
}

function friendlyLoginError(msg) {
  const m = String(msg || "").toLowerCase();
  if (m.includes("invalid login") || m.includes("invalid credentials")) return "Email or password is incorrect.";
  if (m.includes("not confirmed")) return "Please confirm your email first (check your inbox), then log in.";
  if (m.includes("rate limit") || m.includes("too many")) return "Too many attempts. Please wait a few minutes and try again.";
  return "We couldn't log you in. Please try again.";
}

// Supabase email links come back as #access_token=…&type=recovery|signup, or #error=…
function parseAuthHash(hash) {
  const h = String(hash || "").replace(/^#/, "");
  if (!h.includes("=")) return {};
  const p = new URLSearchParams(h);
  return { type: p.get("type") || "", accessToken: p.get("access_token") || "", refreshToken: p.get("refresh_token") || "", error: p.get("error") || p.get("error_description") ? "bad-link" : "" };
}

function validateCheckout(f) {
  const e = validateAddress(f);
  const name = String(f.fullName || "").trim();
  if (name.length < 2) e.fullName = "Enter your full name."; else if (name.length > 80) e.fullName = "That name is too long.";
  if (!normalizePhone(f.phone)) e.phone = "Enter a valid phone number, e.g. 011-2345 6789.";
  if (String(f.country || "").trim() && String(f.country).trim().toLowerCase() !== "malaysia") e.country = "We only ship within Malaysia for now.";
  if (String(f.note || "").length > 300) e.note = "Your note is too long.";
  return e;
}

// ---------- guest checkout: no account needed ----------
// The bag is a list of piece ids on the shopper's own phone, and an order is opened with a private code instead of a login.
const GUEST_BAG_KEY = "ravuno_guest_bag", GUEST_ORDERS_KEY = "ravuno_guest_orders";
const guestMemory = {}; // stands in when the browser blocks storage
function guestList(key) {
  try { const v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v : []; } catch (e) { return guestMemory[key] || []; }
}
function saveGuestList(key, list) {
  guestMemory[key] = list;
  try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) { /* kept in memory for this visit */ }
}
async function guestRpc(name, args) {
  const res = await fetch(`${REST_URL}/rpc/${name}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY }, body: JSON.stringify(args) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.message) || "Something went wrong. Please try again.");
  return data;
}

// columns the public storefront is allowed to read — deliberately excludes cost and SKU
const STOREFRONT_ITEM_COLUMNS = "id,user_id,title,category,item_type,brand,condition,colour,colour_condition,remark,price,status,attributes,custom_attributes,photos,show_on_storefront,featured,sale,reserved_until,created_at";

// ---------- storefront v5: routes, banner slideshow, and the owner's editors for banners / FAQ / collections ----------
// A product has its own address, /store/<name>/item/<id>, so a shared link can show its photo and price
// (a # never reaches the server). Every other page stays a # on /store/<name>. Old #item= links still open.
const storeBase = () => { const m = window.location.pathname.match(/^\/store\/[a-zA-Z0-9-]+/); return m ? m[0] : window.location.pathname; };
const itemPath = (id) => `${storeBase()}/item/${id}`;

function parseStoreHash() {
  const h = typeof window !== "undefined" ? window.location.hash : "";
  let m;
  if (!h && typeof window !== "undefined" && (m = window.location.pathname.match(/^\/store\/[a-zA-Z0-9-]+\/item\/([A-Za-z0-9-]+)/))) return { page: "home", item: m[1], collection: null };
  if ((m = h.match(/^#item=([A-Za-z0-9-]+)/))) return { page: "home", item: m[1], collection: null };
  if ((m = h.match(/^#collection=([A-Za-z0-9-]+)/))) return { page: "collection", item: null, collection: m[1] };
  if (h === "#sale") return { page: "sale", item: null, collection: null };
  if (h === "#faq") return { page: "faq", item: null, collection: null };
  if ((m = h.match(/^#tags(?:=([a-z0-9-]+))?$/))) return { page: "tags", item: null, collection: null, tag: m[1] || "" };
  if (h === "#collections") return { page: "collections", item: null, collection: null };
  if ((m = h.match(/^#track=([0-9a-f-]{36})$/i))) return { page: "order", item: null, collection: null, order: m[1], guest: true };
  if (["#login", "#signup", "#forgot", "#reset", "#account", "#bag", "#checkout"].includes(h)) return { page: h.slice(1), item: null, collection: null };
  if ((m = h.match(/^#order=([A-Za-z0-9-]+)/))) return { page: "order", item: null, collection: null, order: m[1] };
  return { page: "home", item: null, collection: null }; // includes #shop
}

// ---------- V4.21 Tag Guide: the visitor page (search a brand, see its tags by era) and the owner's editor ----------
function TagGuidePage({ C, serif, tags, loadError, onRetry, q, setQ, decade, setDecade, sel, go, items, renderCard }) {
  const list = tags || [];
  const selected = sel ? list.find((t) => tagSlug(t.brand) === sel) : null;
  const decades = tagDecades(list);
  const shown = tagByDecade(tagSearch(list, q), decade);
  const chip = (on) => ({ background: on ? C.ink : "transparent", color: on ? C.bg : C.ink, border: `1px solid ${on ? C.ink : C.line}`, borderRadius: 999 });
  const disclaimer = "Eras are estimates. Tags overlap between years and factories, so use this as a guide, not proof.";

  if (selected) {
    const mine = tagItemsForBrand(items || [], selected).filter((i) => i.status !== "sold");
    const facts = [selected.founded && `Founded ${selected.founded}`, selected.origin].filter(Boolean);
    const eras = [...selected.eras].sort((a, b) => a.start - b.start || a.end - b.end);
    return (
      <main className="max-w-3xl mx-auto px-5 py-8" data-tag-detail="">
        <button data-tag-back="" onClick={() => go("#tags")} className="text-[11px] tracking-[0.14em] uppercase mb-5 inline-flex items-center gap-1.5" style={{ color: C.muted }}>← All brands</button>
        <h1 className="text-4xl md:text-5xl leading-none mb-3" style={serif}>{selected.brand}</h1>
        {facts.length > 0 && <p data-tag-facts="" className="text-xs tracking-[0.08em] uppercase mb-3" style={{ color: C.muted }}>{facts.join("  ·  ")}</p>}
        {selected.about && <p data-tag-about="" className="text-sm leading-relaxed mb-4 max-w-xl" style={{ color: C.ink }}>{selected.about}</p>}
        {selected.foundOn.length > 0 && (
          <div className="mb-6">
            <p className="text-[10px] tracking-[0.16em] uppercase mb-2" style={{ color: C.muted }}>Often found on</p>
            <div className="flex flex-wrap gap-2" data-tag-foundon="">{selected.foundOn.map((x) => <span key={x} className="text-xs px-3 py-1.5" style={{ border: `1px solid ${C.line}`, borderRadius: 999 }}>{x}</span>)}</div>
          </div>
        )}
        <h2 className="text-2xl mb-1" style={serif}>Tags by era</h2>
        <p className="text-[11px] mb-4" style={{ color: C.muted }}>{disclaimer}</p>
        <div className="space-y-3" data-tag-eras="">
          {eras.map((e, i) => {
            const hit = decade && eraTouchesDecade(e, decade);
            return (
              <div key={i} data-tag-era="" data-hit={hit ? "1" : "0"} className="p-4 flex gap-4 min-w-0" style={{ background: C.panel, border: `1px solid ${hit ? C.red : C.line}`, borderRadius: 6 }}>
                {e.photo && <img data-tag-photo="" src={e.photo} alt={`${selected.brand} tag, ${e.label}`} loading="lazy" className="shrink-0 object-contain" style={{ width: 96, height: 96, background: C.tile, borderRadius: 4 }} />}
                <div className="min-w-0 flex-1">
                  <p className="text-lg leading-none mb-1.5" style={serif}>{e.label}</p>
                  <p className="text-sm leading-relaxed" style={{ color: C.muted }}>{e.clue}</p>
                </div>
              </div>
            );
          })}
          {eras.length === 0 && <p className="text-sm" style={{ color: C.muted }}>Eras for this brand are coming soon.</p>}
        </div>
        {(TAG_CHARTS[tagSlug(selected.brand)] || []).length > 0 && (
          <div className="mt-10" data-tag-charts="">
            <h2 className="text-2xl mb-1" style={serif}>Reference chart</h2>
            <p className="text-[11px] mb-4" style={{ color: C.muted }}>Real tags by year. Tap a chart to zoom in.</p>
            <div className="space-y-5">
              {TAG_CHARTS[tagSlug(selected.brand)].map((c, i) => (
                <figure key={c.file} data-tag-chart="" className="m-0 min-w-0">
                  <a href={`/tag-charts/${c.file}`} target="_blank" rel="noreferrer"><img src={`/tag-charts/${c.file}`} alt={`${selected.brand} tags by year, chart ${i + 1}`} loading="lazy" className="block w-full h-auto" style={{ background: "#fff", borderRadius: 4 }} /></a>
                  {c.credits.length > 0 && <figcaption data-tag-credit="" className="text-[11px] mt-2 leading-relaxed" style={{ color: C.muted }}>Chart sources, as credited on the original: {c.credits.join(", ")}</figcaption>}
                </figure>
              ))}
            </div>
          </div>
        )}
        <div className="mt-10" data-tag-items="">
          <h2 className="text-2xl mb-4" style={serif}>{mine.length ? `Our ${selected.brand} pieces` : `No ${selected.brand} in stock right now`}</h2>
          {mine.length > 0 ? <div className="grid grid-cols-2 md:grid-cols-3 gap-3">{mine.map((it) => renderCard(it))}</div>
            : <button onClick={() => go("")} className="text-[11px] font-semibold tracking-[0.14em] uppercase px-5 py-3" style={{ background: C.ink, color: C.bg, borderRadius: 3 }}>Browse the shop</button>}
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-5xl mx-auto px-5 py-8" data-tag-guide="">
      <h1 className="text-4xl md:text-5xl leading-none mb-3" style={serif}>Tag Guide</h1>
      <p className="text-sm mb-5 max-w-xl" style={{ color: C.muted }}>Check a vintage tag. Search a brand to see what its tags looked like in each era, and what that brand is usually found on.</p>
      <input data-tag-search="" value={q} onChange={(e) => setQ(e.target.value)} type="search" placeholder="Search a brand, e.g. Champion, Nike, Levi's" aria-label="Search a brand" className="w-full px-4 py-3 text-base outline-none mb-3" style={{ background: C.panel, color: C.ink, border: `1px solid ${C.line}`, borderRadius: 4 }} />
      {decades.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-2 mb-4" data-tag-decades="" style={{ scrollbarWidth: "none" }}>
          <button data-tag-decade="all" onClick={() => setDecade(0)} className="text-xs px-3.5 py-1.5 shrink-0" style={chip(!decade)}>All years</button>
          {decades.map((d) => <button key={d} data-tag-decade={d} onClick={() => setDecade(decade === d ? 0 : d)} className="text-xs px-3.5 py-1.5 shrink-0" style={chip(decade === d)}>{d}s</button>)}
        </div>
      )}
      {tags === null && !loadError && <p data-tag-loading="" className="text-sm py-8" style={{ color: C.muted }}>Loading the guide…</p>}
      {loadError && <div className="py-8" data-tag-error=""><p className="text-sm mb-3" style={{ color: C.muted }}>Couldn't load the guide.</p><button onClick={onRetry} className="text-[11px] font-semibold tracking-[0.14em] uppercase px-5 py-3" style={{ background: C.ink, color: C.bg, borderRadius: 3 }}>Try again</button></div>}
      {tags !== null && (
        <>
          <p className="text-[11px] tracking-[0.12em] uppercase mb-3" style={{ color: C.muted }} data-tag-count="">{shown.length} brand{shown.length === 1 ? "" : "s"}{decade ? ` with ${decade}s tags` : ""}</p>
          {shown.length === 0 ? (
            <div data-tag-nomatch="" className="py-10 text-center">
              <p className="text-sm mb-3" style={{ color: C.muted }}>{q.trim() ? `No tag guide for “${q.trim()}” yet.` : "Nothing here yet."}</p>
              <button onClick={() => { setQ(""); setDecade(0); }} className="text-[11px] font-semibold tracking-[0.14em] uppercase px-5 py-3" style={{ border: `1px solid ${C.line}`, borderRadius: 3 }}>Clear search</button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {shown.map((t) => {
                const hits = decade ? t.eras.filter((e) => eraTouchesDecade(e, decade)) : [];
                return (
                  <button key={t.id} data-tag-brand-card={t.brand} onClick={() => go(`#tags=${tagSlug(t.brand)}`)} className="text-left p-4 min-w-0" style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 6 }}>
                    <span className="block text-xl leading-none mb-1.5" style={serif}>{t.brand}</span>
                    <span className="block text-[11px] tracking-[0.08em] uppercase mb-2" style={{ color: C.muted }}>{[t.founded && `Est. ${t.founded}`, t.origin].filter(Boolean).join("  ·  ")}</span>
                    {hits.length > 0 ? <span className="block text-xs leading-relaxed" style={{ color: C.ink }}>{hits[0].label}: {hits[0].clue}</span>
                      : t.foundOn.length > 0 ? <span className="block text-xs" style={{ color: C.muted }}>{t.foundOn.slice(0, 4).join(", ")}</span> : null}
                  </button>
                );
              })}
            </div>
          )}
          <p className="text-[11px] mt-8" style={{ color: C.muted }}>{disclaimer}</p>
        </>
      )}
    </main>
  );
}

function Marquee({ text, background, color }) {
  const wrapRef = useRef(null), trackRef = useRef(null), unitRef = useRef(null);
  const [reps, setReps] = useState(6);
  // how many copies of the text the screen needs: enough to cover its width plus one spare
  useEffect(() => {
    const measure = () => {
      const unit = unitRef.current ? unitRef.current.offsetWidth : 0;
      const w = wrapRef.current ? wrapRef.current.offsetWidth : (typeof window !== "undefined" ? window.innerWidth : 400);
      if (unit > 0) setReps(Math.max(3, Math.ceil(w / unit) + 2));
    };
    measure();
    const t = setTimeout(measure, 400); // web fonts finishing loading change the text width
    window.addEventListener("resize", measure);
    return () => { clearTimeout(t); window.removeEventListener("resize", measure); };
  }, [text]);
  // slide left one copy at a time, then loop; repainted on every frame so it can't stall or go blank
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf, last = null, x = 0;
    const tick = (now) => {
      if (last == null) last = now;
      const unit = unitRef.current ? unitRef.current.offsetWidth : 0;
      if (unit > 0 && trackRef.current) {
        x = (x + ((now - last) / 1000) * 60) % unit;
        trackRef.current.style.transform = `translate3d(${-x}px, 0, 0)`;
      }
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return (
    <div ref={wrapRef} data-marquee="" aria-label={text} style={{ background, color, overflow: "hidden" }}>
      <div ref={trackRef} data-marquee-track="" aria-hidden="true"
        style={{ display: "flex", width: "max-content", padding: "8px 0", whiteSpace: "nowrap", fontSize: 11, letterSpacing: "0.2em", textTransform: "uppercase", willChange: "transform" }}>
        {Array.from({ length: reps }).map((_, i) => <span key={i} ref={i === 0 ? unitRef : null} style={{ padding: "0 2rem", flexShrink: 0 }}>{text}</span>)}
      </div>
    </div>
  );
}

function BannerCarousel({ slides, target, alt = "" }) {
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchX = useRef(null);
  const n = slides.length;
  useEffect(() => {
    if (n < 2 || paused) return;
    if (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % n), 5000);
    return () => clearInterval(t);
  }, [n, paused]);
  useEffect(() => { if (idx >= n) setIdx(0); }, [n, idx]);
  if (n === 0) return null;
  const step = (d) => setIdx((i) => (i + d + n) % n);
  return (
    <div className="w-full relative overflow-hidden"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; setPaused(true); }}
      onTouchEnd={(e) => {
        const dx = touchX.current == null ? 0 : e.changedTouches[0].clientX - touchX.current;
        touchX.current = null; setPaused(false);
        if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
      }}>
      <div className="flex" style={{ transform: `translateX(-${idx * 100}%)`, transition: "transform 600ms ease" }}>
        {slides.map((s, i) => {
          const t = target(s.link);
          const img = <img src={s.url} alt={i === 0 ? alt : ""} className="w-full block object-cover aspect-[3/2] md:aspect-[21/9]" style={{ objectPosition: "center" }} draggable={false} />;
          return (
            <div key={i} className="w-full shrink-0" aria-hidden={i !== idx}>
              {t ? (
                <a href={t.href} onClick={t.onClick} target={t.external ? "_blank" : undefined} rel={t.external ? "noreferrer" : undefined} tabIndex={i === idx ? 0 : -1} className="block">{img}</a>
              ) : img}
            </div>
          );
        })}
      </div>
      {n > 1 && (
        <>
          <div data-slide-counter="" className="hidden md:flex absolute bottom-5 left-5 items-center gap-3 text-[12px] font-semibold tracking-[0.1em]" style={{ color: "#FFFFFF" }}>
            <span>{String(idx + 1).padStart(2, "0")}</span><span style={{ opacity: 0.6 }}>/ {String(n).padStart(2, "0")}</span>
          </div>
          <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-2">
            {slides.map((_, i) => (
              <button key={i} onClick={() => setIdx(i)} aria-label={`Slide ${i + 1}`} className="w-2 h-2 rounded-full" style={{ background: i === idx ? "#FFFFFF" : "rgba(255,255,255,0.5)" }} />
            ))}
          </div>
          <button onClick={() => step(-1)} aria-label="Previous slide" className="hidden md:flex absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full items-center justify-center" style={{ background: "rgba(20,20,20,0.5)", color: "#FFFFFF" }}><ChevronLeft size={18} /></button>
          <button onClick={() => step(1)} aria-label="Next slide" className="hidden md:flex absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full items-center justify-center" style={{ background: "rgba(20,20,20,0.5)", color: "#FFFFFF" }}><ChevronRight size={18} /></button>
        </>
      )}
    </div>
  );
}

function ShopperField({ label, error, ui, children }) {
  return (
    <label className="block">
      <span className="block text-[11px] tracking-[0.14em] uppercase mb-1.5" style={{ color: ui.C.muted }}>{label}</span>
      {children}
      {error && <span role="alert" className="block text-xs mt-1.5" style={{ color: "#B5472F" }}>{error}</span>}
    </label>
  );
}

function ShopperShell({ ui, page, title, intro, wide, children }) {
  return (
    <main data-shopper-page={page} className={`${wide ? "max-w-xl" : "max-w-md"} mx-auto px-5 py-10 sm:py-14`}>
      <h1 className="text-3xl mb-2" style={ui.serif}>{title}</h1>
      {intro && <p className="text-sm mb-7 leading-relaxed" style={{ color: ui.C.muted }}>{intro}</p>}
      {children}
    </main>
  );
}

function ShopperLink({ ui, hash, go, children }) {
  return <a href={hash} onClick={(e) => { e.preventDefault(); go(hash); }} className="text-sm" style={{ color: ui.C.ink, textDecoration: "underline", textUnderlineOffset: 3 }}>{children}</a>;
}

function ShopperButton({ ui, busy, children }) {
  return <button type="submit" disabled={busy} className="w-full text-[11px] tracking-[0.18em] uppercase" style={{ background: ui.C.ink, color: ui.C.bg, padding: "15px 0", opacity: busy ? 0.6 : 1 }}>{children}</button>;
}

function ShopperLogin({ ui, go, onSession, note, returnTo }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault(); setErr("");
    if (!EMAIL_RE.test(email.trim()) || !password) { setErr("Enter your email and password."); return; }
    setBusy(true);
    try { const d = await signInRequest(email.trim(), password); onSession(shopperSessionFrom(d)); go(returnTo && returnTo !== "#login" ? returnTo : "#account"); }
    catch (ex) { setErr(friendlyLoginError(ex.message)); }
    finally { setBusy(false); }
  }
  const waiting = guestList(GUEST_BAG_KEY).length > 0;
  return (
    <ShopperShell ui={ui} page="login" title="Log in" intro={waiting ? "Welcome back. Your bag comes with you when you log in." : "Welcome back."}>
      {note && <p data-shopper-note="" className="text-sm mb-5" style={{ color: ui.C.ink }}>{note}</p>}
      <form onSubmit={submit} noValidate className="space-y-4">
        <ShopperField ui={ui} label="Email"><input name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={ui.input} /></ShopperField>
        <ShopperField ui={ui} label="Password"><input name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={ui.input} /></ShopperField>
        {err && <p role="alert" data-form-error="" className="text-sm" style={{ color: "#B5472F" }}>{err}</p>}
        <ShopperButton ui={ui} busy={busy}>{busy ? "Logging in…" : "Log in"}</ShopperButton>
      </form>
      <p className="mt-5"><ShopperLink ui={ui} hash="#forgot" go={go}>Forgot password?</ShopperLink></p>
      <div className="mt-8 pt-6 border-t" style={{ borderColor: ui.C.line }}>
        <p className="text-sm mb-3" style={{ color: ui.C.muted }}>New here?</p>
        <a href="#signup" onClick={(e) => { e.preventDefault(); go("#signup"); }} className="block w-full text-center text-[11px] tracking-[0.18em] uppercase" style={{ border: `1px solid ${ui.C.ink}`, color: ui.C.ink, padding: "14px 0", textDecoration: "none" }}>Create an account</a>
        {waiting && <p className="text-sm mt-5 text-center"><ShopperLink ui={ui} hash="#checkout" go={go}>Check out without an account</ShopperLink></p>}
      </div>
      <GuestOrders ui={ui} go={go} />
    </ShopperShell>
  );
}

function ShopperSignup({ ui, slug, go, onSession }) {
  const [f, setF] = useState({ fullName: "", phone: "", email: "", password: "", confirmPassword: "", address1: "", address2: "", city: "", state: "", postcode: "", country: "Malaysia", agree: false, marketing: false });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [sent, setSent] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const isMY = f.country.trim().toLowerCase() === "malaysia";
  async function submit(e) {
    e.preventDefault(); setFormError("");
    const errs = validateSignup(f);
    setErrors(errs);
    if (Object.keys(errs).length) {
      const first = document.querySelector(`[data-shopper-page="signup"] [name="${Object.keys(errs)[0]}"]`);
      if (first && first.focus) first.focus();
      return;
    }
    setBusy(true);
    try {
      const redirect = `${window.location.origin}/store/${slug}`;
      const d = await authRequest(`/signup?redirect_to=${encodeURIComponent(redirect)}`, { email: f.email.trim(), password: f.password, data: signupPayload(f) });
      if (d.access_token && d.user) { onSession(shopperSessionFrom(d)); go("#account"); }
      else setSent(true);
    } catch (ex) { setFormError(friendlySignupError(ex.message)); }
    finally { setBusy(false); }
  }
  if (sent) {
    return (
      <ShopperShell ui={ui} page="signup-sent" title="Check your email" intro={`We've sent a confirmation link to ${f.email.trim()}. Open it to activate your account, then log in.`}>
        <p className="text-sm mb-6" style={{ color: ui.C.muted }}>Can't find it? Check your spam folder.</p>
        <ShopperLink ui={ui} hash="#login" go={go}>Go to log in</ShopperLink>
      </ShopperShell>
    );
  }
  const inp = (name, extra = {}) => <input name={name} value={f[name]} onChange={set(name)} style={ui.input} {...extra} />;
  const sectionLabel = (t) => <p className="text-[11px] tracking-[0.18em] uppercase pt-3 pb-1 border-b" style={{ color: ui.C.ink, borderColor: ui.C.line }}>{t}</p>;
  return (
    <ShopperShell ui={ui} page="signup" wide title="Create an account" intro="Save your details for faster checkout and track your orders.">
      <form onSubmit={submit} noValidate className="space-y-4">
        {sectionLabel("Your details")}
        <ShopperField ui={ui} label="Full name" error={errors.fullName}>{inp("fullName", { autoComplete: "name" })}</ShopperField>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ShopperField ui={ui} label="Phone number" error={errors.phone}>{inp("phone", { type: "tel", inputMode: "tel", autoComplete: "tel", placeholder: "011-2345 6789" })}</ShopperField>
          <ShopperField ui={ui} label="Email" error={errors.email}>{inp("email", { type: "email", autoComplete: "email" })}</ShopperField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ShopperField ui={ui} label="Password" error={errors.password}>{inp("password", { type: "password", autoComplete: "new-password" })}</ShopperField>
          <ShopperField ui={ui} label="Confirm password" error={errors.confirmPassword}>{inp("confirmPassword", { type: "password", autoComplete: "new-password" })}</ShopperField>
        </div>
        <p className="text-xs -mt-2" style={{ color: ui.C.muted }}>At least 10 characters, with a letter and a number.</p>

        {sectionLabel("Delivery address")}
        <ShopperField ui={ui} label="Address line 1" error={errors.address1}>{inp("address1", { autoComplete: "address-line1" })}</ShopperField>
        <ShopperField ui={ui} label="Address line 2 (optional)" error={errors.address2}>{inp("address2", { autoComplete: "address-line2" })}</ShopperField>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ShopperField ui={ui} label="City" error={errors.city}>{inp("city", { autoComplete: "address-level2" })}</ShopperField>
          <ShopperField ui={ui} label="State" error={errors.state}>
            {isMY ? (
              <select name="state" value={f.state} onChange={set("state")} style={ui.input}>
                <option value="">Select state</option>
                {MY_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            ) : inp("state", { autoComplete: "address-level1" })}
          </ShopperField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ShopperField ui={ui} label="Postcode" error={errors.postcode}>{inp("postcode", { inputMode: "numeric", autoComplete: "postal-code" })}</ShopperField>
          <ShopperField ui={ui} label="Country" error={errors.country}>{inp("country", { autoComplete: "country-name" })}</ShopperField>
        </div>

        <label className="flex items-start gap-3 text-sm pt-2" style={{ color: ui.C.ink }}>
          <input name="agree" type="checkbox" checked={f.agree} onChange={set("agree")} className="mt-1 shrink-0" style={{ width: 18, height: 18 }} />
          <span>I agree that my details are used to process my orders and deliveries.</span>
        </label>
        {errors.agree && <span role="alert" className="block text-xs -mt-2" style={{ color: "#B5472F" }}>{errors.agree}</span>}
        <label className="flex items-start gap-3 text-sm" style={{ color: ui.C.ink }}>
          <input name="marketing" type="checkbox" checked={f.marketing} onChange={set("marketing")} className="mt-1 shrink-0" style={{ width: 18, height: 18 }} />
          <span>Send me news about new drops (optional).</span>
        </label>
        {formError && <p role="alert" data-form-error="" className="text-sm" style={{ color: "#B5472F" }}>{formError}</p>}
        <ShopperButton ui={ui} busy={busy}>{busy ? "Creating account…" : "Create account"}</ShopperButton>
      </form>
      <p className="mt-6 text-sm" style={{ color: ui.C.muted }}>Already have an account? <ShopperLink ui={ui} hash="#login" go={go}>Log in</ShopperLink></p>
    </ShopperShell>
  );
}

function ShopperForgot({ ui, slug, go }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault(); setErr("");
    if (!EMAIL_RE.test(email.trim())) { setErr("Enter a valid email address."); return; }
    setBusy(true);
    try { await authRequest(`/recover?redirect_to=${encodeURIComponent(`${window.location.origin}/store/${slug}`)}`, { email: email.trim() }); }
    catch (ex) { /* never reveal whether an account exists */ }
    setBusy(false); setDone(true);
  }
  return (
    <ShopperShell ui={ui} page="forgot" title="Reset your password" intro={done ? "" : "Enter your email and we'll send you a link to choose a new password."}>
      {done ? (
        <p data-shopper-note="" className="text-sm mb-6" style={{ color: ui.C.ink }}>If an account exists for that email, we've sent a reset link. It can take a minute to arrive.</p>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <ShopperField ui={ui} label="Email" error={err}><input name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={ui.input} /></ShopperField>
          <ShopperButton ui={ui} busy={busy}>{busy ? "Sending…" : "Send reset link"}</ShopperButton>
        </form>
      )}
      <p className="mt-6"><ShopperLink ui={ui} hash="#login" go={go}>Back to log in</ShopperLink></p>
    </ShopperShell>
  );
}

function ShopperReset({ ui, recovery, go, onSession, onDone }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!recovery) {
    return (
      <ShopperShell ui={ui} page="reset" title="Link expired" intro="This reset link isn't valid any more. Request a new one.">
        <ShopperLink ui={ui} hash="#forgot" go={go}>Reset my password</ShopperLink>
      </ShopperShell>
    );
  }
  async function submit(e) {
    e.preventDefault(); setErr("");
    const problem = passwordProblem(pw);
    if (problem) { setErr(problem); return; }
    if (pw !== pw2) { setErr("The passwords don't match."); return; }
    setBusy(true);
    try {
      const user = await updatePasswordRequest(recovery.accessToken, pw);
      onSession({ access_token: recovery.accessToken, refresh_token: recovery.refreshToken, user });
      onDone(); go("#account");
    } catch (ex) { setErr("We couldn't update your password. The link may have expired, so request a new one."); }
    finally { setBusy(false); }
  }
  return (
    <ShopperShell ui={ui} page="reset" title="Choose a new password" intro="At least 10 characters, with a letter and a number.">
      <form onSubmit={submit} noValidate className="space-y-4">
        <ShopperField ui={ui} label="New password"><input name="password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} style={ui.input} /></ShopperField>
        <ShopperField ui={ui} label="Confirm new password"><input name="confirmPassword" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} style={ui.input} /></ShopperField>
        {err && <p role="alert" data-form-error="" className="text-sm" style={{ color: "#B5472F" }}>{err}</p>}
        <ShopperButton ui={ui} busy={busy}>{busy ? "Saving…" : "Update password"}</ShopperButton>
      </form>
    </ShopperShell>
  );
}

function ShopperRow({ ui, label, value }) {
  return (
    <div className="flex justify-between gap-4 py-2.5 border-b text-sm" style={{ borderColor: ui.C.line }}>
      <span className="shrink-0" style={{ color: ui.C.muted }}>{label}</span>
      <span className="text-right min-w-0 break-words" style={{ color: ui.C.ink }}>{value || "-"}</span>
    </div>
  );
}

function ShopperEditButton({ ui, kind, onClick }) {
  return <button type="button" data-edit={kind} onClick={onClick} className="mt-5 text-[11px] tracking-[0.18em] uppercase border" style={{ borderColor: ui.C.ink, color: ui.C.ink, padding: "12px 24px" }}>Edit</button>;
}

function ShopperActions({ ui, busy, onCancel, saveLabel }) {
  return (
    <div className="flex gap-3 pt-2">
      <button type="submit" disabled={busy} className="flex-1 text-[11px] tracking-[0.18em] uppercase" style={{ background: ui.C.ink, color: ui.C.bg, padding: "14px 0", opacity: busy ? 0.6 : 1 }}>{busy ? "Saving…" : saveLabel || "Save"}</button>
      {onCancel && <button type="button" onClick={onCancel} className="flex-1 text-[11px] tracking-[0.18em] uppercase border" style={{ borderColor: ui.C.line, color: ui.C.ink, padding: "14px 0" }}>Cancel</button>}
    </div>
  );
}

function ShopperProfileSection({ ui, profile, email, onSave, onFlash }) {
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ fullName: "", phone: "", marketing: false });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const start = () => { setF({ fullName: profile.full_name || "", phone: profile.phone ? formatPhone(profile.phone) : "", marketing: !!profile.marketing_opt_in }); setErrors({}); setFormError(""); setEditing(true); onFlash(""); };
  async function submit(e) {
    e.preventDefault(); setFormError("");
    const er = {}, name = f.fullName.trim(), phone = normalizePhone(f.phone);
    if (name.length < 2) er.fullName = "Enter your full name."; else if (name.length > 80) er.fullName = "That name is too long.";
    if (!phone) er.phone = "Enter a valid phone number, e.g. 011-2345 6789.";
    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try { await onSave({ full_name: name, phone, marketing_opt_in: !!f.marketing }); setEditing(false); onFlash("Profile saved."); }
    catch (ex) { setFormError("We couldn't save your changes. Please try again."); }
    finally { setBusy(false); }
  }
  if (!editing) {
    return (
      <div data-profile="">
        <ShopperRow ui={ui} label="Name" value={profile.full_name} />
        <ShopperRow ui={ui} label="Email" value={email} />
        <ShopperRow ui={ui} label="Phone" value={profile.phone ? formatPhone(profile.phone) : ""} />
        <ShopperRow ui={ui} label="News about new drops" value={profile.marketing_opt_in ? "Yes" : "No"} />
        <ShopperEditButton ui={ui} kind="profile" onClick={start} />
      </div>
    );
  }
  return (
    <form data-edit-form="profile" onSubmit={submit} noValidate className="space-y-4">
      <ShopperField ui={ui} label="Full name" error={errors.fullName}><input name="fullName" autoComplete="name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} style={ui.input} /></ShopperField>
      <ShopperField ui={ui} label="Phone number" error={errors.phone}><input name="phone" type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} style={ui.input} /></ShopperField>
      <p className="text-xs" style={{ color: ui.C.muted }}>Your email ({email}) can't be changed here.</p>
      <label className="flex items-start gap-3 text-sm" style={{ color: ui.C.ink }}>
        <input name="marketing" type="checkbox" checked={f.marketing} onChange={(e) => setF({ ...f, marketing: e.target.checked })} className="mt-1 shrink-0" style={{ width: 18, height: 18 }} />
        <span>Send me news about new drops.</span>
      </label>
      {formError && <p role="alert" data-form-error="" className="text-sm" style={{ color: "#B5472F" }}>{formError}</p>}
      <ShopperActions ui={ui} busy={busy} onCancel={() => setEditing(false)} />
    </form>
  );
}

function ShopperAddressSection({ ui, profile, onSave, onFlash }) {
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({});
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const start = () => { setF({ address1: profile.address_line1 || "", address2: profile.address_line2 || "", city: profile.city || "", state: profile.state || "", postcode: profile.postcode || "", country: profile.country || "Malaysia" }); setErrors({}); setFormError(""); setEditing(true); onFlash(""); };
  async function submit(e) {
    e.preventDefault(); setFormError("");
    const er = validateAddress(f);
    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      await onSave({ address_line1: f.address1.trim(), address_line2: f.address2.trim() || null, city: f.city.trim(), state: f.state.trim(), postcode: f.postcode.trim(), country: f.country.trim() });
      setEditing(false); onFlash("Address saved.");
    } catch (ex) { setFormError("We couldn't save your address. Please try again."); }
    finally { setBusy(false); }
  }
  if (!editing) {
    const lines = [profile.address_line1, profile.address_line2, [profile.postcode, profile.city].filter(Boolean).join(" "), profile.state, profile.country].filter(Boolean);
    return (
      <div data-address="">
        <p className="text-[11px] tracking-[0.14em] uppercase mb-2" style={{ color: ui.C.muted }}>Delivery address</p>
        {lines.length ? <p className="text-sm leading-relaxed" style={{ color: ui.C.ink }}>{lines.map((l, i) => <span key={i} className="block">{l}</span>)}</p> : <p className="text-sm" style={{ color: ui.C.muted }}>No address saved yet.</p>}
        <ShopperEditButton ui={ui} kind="address" onClick={start} />
      </div>
    );
  }
  const isMY = String(f.country || "").trim().toLowerCase() === "malaysia";
  const inp = (name, extra = {}) => <input name={name} value={f[name] || ""} onChange={set(name)} style={ui.input} {...extra} />;
  return (
    <form data-edit-form="address" onSubmit={submit} noValidate className="space-y-4">
      <ShopperField ui={ui} label="Address line 1" error={errors.address1}>{inp("address1", { autoComplete: "address-line1" })}</ShopperField>
      <ShopperField ui={ui} label="Address line 2 (optional)" error={errors.address2}>{inp("address2", { autoComplete: "address-line2" })}</ShopperField>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <ShopperField ui={ui} label="City" error={errors.city}>{inp("city", { autoComplete: "address-level2" })}</ShopperField>
        <ShopperField ui={ui} label="State" error={errors.state}>
          {isMY ? (
            <select name="state" value={f.state || ""} onChange={set("state")} style={ui.input}>
              <option value="">Select state</option>
              {MY_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          ) : inp("state", { autoComplete: "address-level1" })}
        </ShopperField>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <ShopperField ui={ui} label="Postcode" error={errors.postcode}>{inp("postcode", { inputMode: "numeric", autoComplete: "postal-code" })}</ShopperField>
        <ShopperField ui={ui} label="Country" error={errors.country}>{inp("country", { autoComplete: "country-name" })}</ShopperField>
      </div>
      {formError && <p role="alert" data-form-error="" className="text-sm" style={{ color: "#B5472F" }}>{formError}</p>}
      <ShopperActions ui={ui} busy={busy} onCancel={() => setEditing(false)} />
    </form>
  );
}

function ShopperPasswordSection({ ui, shopper, onSession, onFlash }) {
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault(); setFormError(""); onFlash("");
    const er = {}, problem = passwordProblem(f.next);
    if (!f.current) er.current = "Enter your current password.";
    if (problem) er.next = problem; else if (f.next === f.current) er.next = "Choose a different password from your current one.";
    if (!f.confirm) er.confirm = "Confirm your new password."; else if (!problem && f.next !== f.confirm) er.confirm = "The passwords don't match.";
    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      let d;
      try { d = await signInRequest(shopper.user.email, f.current); } // proves they know the current password
      catch (ex) { setErrors({ current: String(ex.message).toLowerCase().includes("invalid login") ? "Your current password is incorrect." : friendlyLoginError(ex.message) }); return; }
      const user = await updatePasswordRequest(d.access_token, f.next);
      onSession({ access_token: d.access_token, refresh_token: d.refresh_token, user });
      setF({ current: "", next: "", confirm: "" }); setErrors({});
      onFlash("Password updated.");
    } catch (ex) { setFormError("We couldn't update your password. Please try again."); }
    finally { setBusy(false); }
  }
  return (
    <form data-edit-form="password" onSubmit={submit} noValidate className="space-y-4">
      <p className="text-[11px] tracking-[0.14em] uppercase" style={{ color: ui.C.muted }}>Change password</p>
      <ShopperField ui={ui} label="Current password" error={errors.current}><input name="current" type="password" autoComplete="current-password" value={f.current} onChange={set("current")} style={ui.input} /></ShopperField>
      <ShopperField ui={ui} label="New password" error={errors.next}><input name="next" type="password" autoComplete="new-password" value={f.next} onChange={set("next")} style={ui.input} /></ShopperField>
      <ShopperField ui={ui} label="Confirm new password" error={errors.confirm}><input name="confirm" type="password" autoComplete="new-password" value={f.confirm} onChange={set("confirm")} style={ui.input} /></ShopperField>
      <p className="text-xs" style={{ color: ui.C.muted }}>At least 10 characters, with a letter and a number.</p>
      {formError && <p role="alert" data-form-error="" className="text-sm" style={{ color: "#B5472F" }}>{formError}</p>}
      <ShopperActions ui={ui} busy={busy} saveLabel="Update password" />
    </form>
  );
}

function ShopperAccount({ ui, shopper, onSession, onSignOut, note, checkoutOpen, go }) {
  const [profile, setProfile] = useState(undefined); // undefined = loading, null = no profile row
  const [err, setErr] = useState("");
  const [section, setSection] = useState("profile");
  const [flash, setFlash] = useState("");
  useEffect(() => {
    let on = true;
    (async () => {
      try {
        const rows = await apiRequest("/shopper_profiles?select=*", { method: "GET" }, shopper, onSession);
        if (on) setProfile(rows && rows[0] ? rows[0] : null);
      } catch (e) { if (on) setErr("We couldn't load your details. Please try again."); }
    })();
    return () => { on = false; };
  }, [shopper && shopper.access_token]);
  // saves only the columns passed in; the database lets a shopper change nothing else
  const save = async (patch) => {
    const rows = await apiRequest(`/shopper_profiles?user_id=eq.${shopper.user.id}`, { method: "PATCH", body: JSON.stringify(patch) }, shopper, onSession);
    setProfile((rows && rows[0]) || { ...profile, ...patch });
  };
  const tabs = [["profile", "Profile"], ["address", "Address"], ...(checkoutOpen ? [["orders", "Orders"]] : []), ["settings", "Settings"]];
  return (
    <ShopperShell ui={ui} page="account" wide title="My account" intro={shopper.user && shopper.user.email ? `Signed in as ${shopper.user.email}` : ""}>
      {note && <p data-shopper-note="" className="text-sm mb-5" style={{ color: ui.C.ink }}>{note}</p>}
      {err && <p role="alert" className="text-sm mb-4" style={{ color: ui.C.red }}>{err}</p>}
      {profile === undefined && !err && <p className="text-sm" style={{ color: ui.C.muted }}>Loading…</p>}
      {profile === null && <p data-no-profile="" className="text-sm leading-relaxed mb-4" style={{ color: ui.C.muted }}>This account doesn't have a shopper profile. If you manage this store, use the admin app instead.</p>}
      {profile && (
        <>
          <div role="tablist" className="flex gap-7 border-b mb-6 overflow-x-auto" style={{ borderColor: ui.C.line }}>
            {tabs.map(([k, label]) => {
              const on = section === k;
              return (
                <button key={k} role="tab" aria-selected={on} data-account-tab={k} onClick={() => { setSection(k); setFlash(""); }}
                  className="text-[11px] tracking-[0.18em] uppercase pb-3 whitespace-nowrap"
                  style={{ color: on ? ui.C.ink : ui.C.muted, borderBottom: on ? `2px solid ${ui.C.ink}` : "2px solid transparent", marginBottom: -1 }}>{label}</button>
              );
            })}
          </div>
          {flash && <p data-flash="" role="status" className="text-sm mb-4" style={{ color: ui.C.ink }}>✓ {flash}</p>}
          {section === "profile" && <ShopperProfileSection ui={ui} profile={profile} email={shopper.user && shopper.user.email} onSave={save} onFlash={setFlash} />}
          {section === "orders" && <ShopperOrdersSection ui={ui} shopper={shopper} onSession={onSession} go={go} />}
          {section === "address" && <ShopperAddressSection ui={ui} profile={profile} onSave={save} onFlash={setFlash} />}
          {section === "settings" && <ShopperPasswordSection ui={ui} shopper={shopper} onSession={onSession} onFlash={setFlash} />}
        </>
      )}
      <button onClick={onSignOut} className="mt-10 w-full text-[11px] tracking-[0.18em] uppercase border" style={{ borderColor: ui.C.ink, color: ui.C.ink, padding: "14px 0" }}>Log out</button>
    </ShopperShell>
  );
}

// Storefront photo: a soft tile shows first and the picture fades in once it has arrived, so a slow photo never looks like it is painting top to bottom
// small: show the small copy of the photo, and quietly switch to the full photo if that copy is missing
// eager: on-screen straight away (first row), so it loads first instead of waiting its turn
function ShopPhoto({ src, alt = "", eager = false, small = false, className = "absolute inset-0 w-full h-full object-cover", style }) {
  // State remembers WHICH address finished loading (not just true/false), so a new photo starts hidden
  // without a reset effect. A reset effect breaks cached photos: they finish loading before the effect
  // runs, the effect hides them again, and no second load signal ever comes.
  const imgRef = useRef(null);
  const [loadedSrc, setLoadedSrc] = useState(null);
  const [fullFor, setFullFor] = useState(null); // the photo whose small copy is missing
  const smallSrc = small ? smallPhoto(src) : src;
  const shown = fullFor === src ? src : smallSrc;
  const onFail = () => { if (shown !== src) setFullFor(src); };
  // a photo already in the phone's memory can be finished before React listens, so also ask the image itself
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) setLoadedSrc(shown);
  }, [shown]);
  const finalOpacity = style && style.opacity != null ? style.opacity : 1;
  return (
    <img ref={imgRef} src={shown} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async"
      onLoad={() => setLoadedSrc(shown)} onError={onFail} className={className}
      style={{ ...(style || {}), opacity: loadedSrc === shown ? finalOpacity : 0, transition: "opacity 300ms ease-out" }} />
  );
}

function ShopperThumb({ ui, src, size }) {
  return (
    <div className="relative shrink-0 overflow-hidden" style={{ width: size, height: size, background: ui.C.tile }}>
      {src ? <ShopPhoto src={src} small /> : null}
    </div>
  );
}

function ShopperTotals({ ui, quote, fallbackSubtotal, shippingNote }) {
  // every figure comes from the shop's database; until it answers we show "…" rather than a total that might be wrong
  const sub = quote ? quote.subtotal : fallbackSubtotal;
  const ship = quote ? (quote.free_shipping ? "Free" : rm(quote.shipping_fee)) : "…";
  const total = quote ? rm(quote.total) : "…";
  const remaining = quote && !quote.free_shipping && quote.free_ship_min != null ? Math.round((Number(quote.free_ship_min) - Number(quote.subtotal)) * 100) / 100 : 0;
  const row = (key, label, value, strong) => (
    <div className={`flex justify-between ${strong ? "pt-3 mt-1 border-t text-base" : ""}`} style={{ borderColor: ui.C.line, color: strong ? ui.C.ink : ui.C.muted }}>
      <span>{label}</span><span data-total-row={key} style={{ color: ui.C.ink }}>{value}</span>
    </div>
  );
  return (
    <div data-bag-summary="" className="space-y-2 text-sm">
      {row("Subtotal", "Subtotal", rm(sub))}
      {row("Shipping", shippingNote || "Shipping", ship)}
      {row("Total", "Total", total, true)}
      {remaining > 0 && (
        <div data-free-ship-hint="">
          <div className="h-1.5 rounded-full overflow-hidden mt-2" style={{ background: ui.C.line }} aria-hidden="true">
            <div data-free-ship-bar="" className="h-full rounded-full" style={{ width: `${Math.min(100, Math.round((Number(sub) / Number(quote.free_ship_min)) * 100))}%`, background: "#C9A567" }} />
          </div>
          <p className="text-xs pt-1" style={{ color: ui.C.muted }}>{rm(remaining)} more for free shipping</p>
        </div>
      )}
    </div>
  );
}

// orders placed without an account on this phone
function GuestOrders({ ui, go }) {
  const list = guestList(GUEST_ORDERS_KEY).filter((o) => o && o.token && o.number);
  if (!list.length) return null;
  return (
    <div data-guest-orders="" className="mt-10">
      <p className="text-sm pb-2 border-b" style={{ color: ui.C.muted, borderColor: ui.C.line }}>Your orders on this device</p>
      {list.map((o) => (
        <a key={o.token} href={`#track=${o.token}`} onClick={(e) => { e.preventDefault(); go(`#track=${o.token}`); }} className="flex justify-between py-3.5 border-b text-base" style={{ borderColor: ui.C.line, color: ui.C.ink, textDecoration: "none" }}><span>{o.number}</span><span style={{ color: ui.C.muted }}>View</span></a>
      ))}
    </div>
  );
}

function ShopperBag({ ui, shopper, bag, onReload, onRemove, onSession, onQuote, go }) {
  const [quote, setQuote] = useState(null);
  const [profileState, setProfileState] = useState(null); // null = not loaded yet
  useEffect(() => { onReload(); }, []);
  useEffect(() => {
    let on = true;
    if (!shopper) { setProfileState(""); return; }
    (async () => {
      try { const rows = await apiRequest("/shopper_profiles?select=state", { method: "GET" }, shopper, onSession); if (on) setProfileState((rows && rows[0] && rows[0].state) || ""); }
      catch (e) { if (on) setProfileState(""); }
    })();
    return () => { on = false; };
  }, []);
  const key = bag ? bag.map((b) => b.item_id + (b.available ? "1" : "0")).join(",") : "";
  useEffect(() => {
    if (profileState === null || !bag || bag.length === 0) return;
    let on = true;
    onQuote(profileState || null).then((q) => { if (on) setQuote(q); }).catch(() => {});
    return () => { on = false; };
  }, [profileState, key]);
  if (!bag) return <ShopperShell ui={ui} page="bag" title="Your bag"><p className="text-sm" style={{ color: ui.C.muted }}>Loading…</p></ShopperShell>;
  if (bag.length === 0) {
    return (
      <ShopperShell ui={ui} page="bag" title="Your bag" intro="Your bag is empty.">
        <ShopperLink ui={ui} hash="" go={go}>Continue shopping</ShopperLink>
        {!shopper && <GuestOrders ui={ui} go={go} />}
      </ShopperShell>
    );
  }
  const okAll = bag.every((b) => b.available);
  const fallback = bag.filter((b) => b.available).reduce((sum, b) => sum + Number(b.final_price || 0), 0);
  return (
    <ShopperShell ui={ui} page="bag" wide title="Your bag" intro={`${bag.length} piece${bag.length === 1 ? "" : "s"}. Every piece is one of a kind, and it's only held for you once you place your order.`}>
      <div className="mb-6">
        {bag.map((b) => (
          <div key={b.item_id} data-bag-line={b.item_id} className="flex gap-4 py-4 border-b" style={{ borderColor: ui.C.line }}>
            <ShopperThumb ui={ui} src={b.photo} size={84} />
            <div className="min-w-0 flex-1">
              {b.brand && <p className="text-[10px] tracking-[0.16em] uppercase truncate" style={{ color: ui.C.muted }}>{b.brand}</p>}
              <p className="text-sm leading-snug" style={{ color: ui.C.ink }}>{b.title}</p>
              {(b.size || b.colour) && <p className="text-xs mt-0.5" style={{ color: ui.C.muted }}>{[b.size && `Size ${b.size}`, b.colour].filter(Boolean).join(" · ")}</p>}
              {b.available ? (
                <p className="text-sm mt-1.5">
                  {Number(b.final_price) !== Number(b.price) ? (<><span style={{ color: ui.C.red }}>{rm(b.final_price)}</span> <span className="ml-1" style={{ color: ui.C.muted, textDecoration: "line-through" }}>{rm(b.price)}</span></>) : <span style={{ color: ui.C.ink }}>{rm(b.price)}</span>}
                </p>
              ) : (
                <p data-unavailable="" className="text-xs mt-1.5" style={{ color: ui.C.red }}>{b.reason === "sold" ? "Sorry, this piece has sold." : b.reason === "reserved" ? "Another customer is holding this piece." : "This piece is no longer available."}</p>
              )}
            </div>
            <button data-remove="" onClick={() => onRemove(b.item_id)} aria-label={`Remove ${b.title}`} className="self-start text-[11px] tracking-[0.14em] uppercase" style={{ color: ui.C.muted }}>Remove</button>
          </div>
        ))}
      </div>
      <ShopperTotals ui={ui} quote={quote} fallbackSubtotal={fallback} shippingNote={profileState ? "Shipping" : "Shipping (West Malaysia rate; confirmed at checkout)"} />
      {!okAll && <p role="alert" data-bag-blocked="" className="text-sm mt-5" style={{ color: ui.C.red }}>Please remove the unavailable pieces to continue.</p>}
      <button data-checkout-continue="" onClick={() => go("#checkout")} disabled={!okAll} className="mt-6 w-full text-[11px] tracking-[0.18em] uppercase" style={{ background: ui.C.ink, color: ui.C.bg, padding: "16px 0", opacity: okAll ? 1 : 0.4 }}>Checkout</button>
      <p className="mt-5 text-center"><ShopperLink ui={ui} hash="" go={go}>Continue shopping</ShopperLink></p>
    </ShopperShell>
  );
}

function ShopperCheckout({ ui, shopper, bag, onReload, onSession, onQuote, onGuestPlace, onPlaced, accountsOpen, go }) {
  const [f, setF] = useState(null); // null until the saved profile has loaded
  const [step, setStep] = useState("details");
  const [errors, setErrors] = useState({});
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [pasteMsg, setPasteMsg] = useState(null);
  useEffect(() => { onReload(); }, []);
  function fillFromPaste() {
    const got = parseAddressPaste(pasteText);
    if (!Object.keys(got).length) { setPasteMsg({ text: "Couldn't find an address in that. Check it and try again.", bad: true }); return; }
    setF((p) => ({ ...p, ...got }));
    setErrors({});
    setPasteMsg({ text: `Filled ${Object.keys(got).length} boxes. Check them before you continue.` });
  }
  useEffect(() => {
    let on = true;
    (async () => {
      let pr = null;
      if (shopper) try { const rows = await apiRequest("/shopper_profiles?select=*", { method: "GET" }, shopper, onSession); pr = rows && rows[0]; } catch (e) {}
      if (on) setF({ fullName: (pr && pr.full_name) || "", phone: pr && pr.phone ? formatPhone(pr.phone) : "", address1: (pr && pr.address_line1) || "", address2: (pr && pr.address_line2) || "", city: (pr && pr.city) || "", state: (pr && pr.state) || "", postcode: (pr && pr.postcode) || "", country: (pr && pr.country) || "Malaysia", note: "" });
    })();
    return () => { on = false; };
  }, []);
  const bagKey = bag ? bag.map((b) => b.item_id + (b.available ? "1" : "0")).join(",") : "";
  useEffect(() => {
    if (!f || !bag || bag.length === 0) return;
    let on = true;
    onQuote(f.state || null).then((q) => { if (on) setQuote(q); }).catch(() => {});
    return () => { on = false; };
  }, [f && f.state, bagKey]);
  if (!f || !bag) return <ShopperShell ui={ui} page="checkout" title="Checkout"><p className="text-sm" style={{ color: ui.C.muted }}>Loading…</p></ShopperShell>;
  if (bag.length === 0) {
    return (
      <ShopperShell ui={ui} page="checkout" title="Checkout" intro="Your bag is empty.">
        <ShopperLink ui={ui} hash="" go={go}>Continue shopping</ShopperLink>
      </ShopperShell>
    );
  }
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const isMY = f.country.trim().toLowerCase() === "malaysia";
  const inp = (name, extra = {}) => <input name={name} value={f[name]} onChange={set(name)} style={ui.input} {...extra} />;
  const allOk = !!quote && quote.all_available && bag.every((b) => b.available);
  function review(e) {
    e.preventDefault(); setFormError("");
    const er = validateCheckout(f);
    setErrors(er);
    if (Object.keys(er).length) { const first = document.querySelector(`[data-shopper-page="checkout"] [name="${Object.keys(er)[0]}"]`); if (first && first.focus) first.focus(); return; }
    setStep("review"); window.scrollTo(0, 0);
  }
  async function place() {
    setBusy(true); setFormError("");
    try {
      const details = { p_name: f.fullName.trim(), p_phone: normalizePhone(f.phone), p_line1: f.address1.trim(), p_line2: f.address2.trim() || null, p_city: f.city.trim(), p_state: f.state.trim(), p_postcode: f.postcode.trim(), p_country: f.country.trim(), p_note: f.note.trim() || null };
      let platform = "direct";
      try { platform = sessionStorage.getItem("ravuno_source") || "direct"; } catch (e) {}
      if (!shopper) {
        const placed = await onGuestPlace({ ...details, p_source: platform });
        onPlaced();
        try { sessionStorage.setItem("ravuno_just_placed", placed.token); } catch (e) {}
        go(`#track=${placed.token}`);
        return;
      }
      const res = await apiRequest("/rpc/place_order", { method: "POST", body: JSON.stringify(details) }, shopper, onSession);
      onPlaced();
      try { sessionStorage.setItem("ravuno_just_placed", res.order_id); } catch (e) {}
      try { await apiRequest("/rpc/set_order_source", { method: "POST", body: JSON.stringify({ p_order: res.order_id, p_source: platform }) }, shopper, onSession); } catch (e) { /* the order is placed either way */ }
      await onReload();
      go(`#order=${res.order_id}`);
    } catch (ex) {
      const msg = ex.message || "We couldn't place your order.";
      setFormError(msg);
      if (/no longer available/i.test(msg)) await onReload();
    } finally { setBusy(false); }
  }
  const lines = (
    <div className="mb-5">
      {bag.map((b) => (
        <div key={b.item_id} data-bag-line={b.item_id} className="flex gap-3 py-3 border-b items-center" style={{ borderColor: ui.C.line }}>
          <ShopperThumb ui={ui} src={b.photo} size={56} />
          <div className="min-w-0 flex-1"><p className="text-sm leading-snug truncate" style={{ color: ui.C.ink }}>{b.title}</p>{b.size && <p className="text-xs" style={{ color: ui.C.muted }}>Size {b.size}</p>}</div>
          <span className="text-sm" style={{ color: b.available ? ui.C.ink : "#B5472F" }}>{b.available ? rm(b.final_price) : "Unavailable"}</span>
        </div>
      ))}
    </div>
  );
  if (step === "review") {
    return (
      <ShopperShell ui={ui} page="checkout-review" wide title="Review your order" intro="Check everything before you place your order.">
        {lines}
        <ShopperTotals ui={ui} quote={quote} fallbackSubtotal={bag.filter((b) => b.available).reduce((sum, b) => sum + Number(b.final_price || 0), 0)} />
        <div className="mt-7 space-y-5 text-sm" style={{ color: ui.C.ink }}>
          <div data-review-contact=""><p className="text-[11px] tracking-[0.14em] uppercase mb-1.5" style={{ color: ui.C.muted }}>Contact</p>{f.fullName.trim()}<br />{formatPhone(normalizePhone(f.phone))}{shopper && shopper.user ? <><br />{shopper.user.email}</> : null}</div>
          <div data-review-address=""><p className="text-[11px] tracking-[0.14em] uppercase mb-1.5" style={{ color: ui.C.muted }}>Deliver to</p>{[f.address1.trim(), f.address2.trim(), `${f.postcode.trim()} ${f.city.trim()}`, f.state.trim(), f.country.trim()].filter(Boolean).map((l, i) => <span key={i} className="block">{l}</span>)}</div>
          {f.note.trim() && <div><p className="text-[11px] tracking-[0.14em] uppercase mb-1.5" style={{ color: ui.C.muted }}>Your note</p>{f.note.trim()}</div>}
          <p className="text-xs leading-relaxed" style={{ color: ui.C.muted }}>After you place your order we'll show you how to pay by DuitNow or bank transfer, and your pieces are held for you while you do.</p>
        </div>
        {formError && <p role="alert" data-form-error="" className="text-sm mt-5" style={{ color: ui.C.red }}>{formError}{/no longer available/i.test(formError) && <> <ShopperLink ui={ui} hash="#bag" go={go}>Review your bag</ShopperLink></>}</p>}
        {!allOk && !formError && <p role="alert" className="text-sm mt-5" style={{ color: ui.C.red }}>Some pieces are unavailable. <ShopperLink ui={ui} hash="#bag" go={go}>Review your bag</ShopperLink></p>}
        <div className="flex gap-3 pt-6">
          <button data-place-order="" onClick={place} disabled={busy || !allOk} className="flex-1 text-[11px] tracking-[0.18em] uppercase" style={{ background: ui.C.ink, color: ui.C.bg, padding: "16px 0", opacity: busy || !allOk ? 0.5 : 1 }}>{busy ? "Placing order…" : "Place order"}</button>
          <button type="button" onClick={() => setStep("details")} className="flex-1 text-[11px] tracking-[0.18em] uppercase border" style={{ borderColor: ui.C.line, color: ui.C.ink, padding: "16px 0" }}>Edit details</button>
        </div>
      </ShopperShell>
    );
  }
  return (
    <ShopperShell ui={ui} page="checkout" wide title="Checkout" intro={shopper ? "Delivery within Malaysia." : "No account needed. We deliver within Malaysia."}>
      {!shopper && accountsOpen && <p data-guest-login="" className="text-sm mb-5" style={{ color: ui.C.muted }}>Already have an account? <ShopperLink ui={ui} hash="#login" go={go}>Log in</ShopperLink></p>}
      {lines}
      <ShopperTotals ui={ui} quote={quote} fallbackSubtotal={bag.filter((b) => b.available).reduce((sum, b) => sum + Number(b.final_price || 0), 0)} />
      <form onSubmit={review} noValidate className="space-y-4 mt-8">
        <div data-address-paste-box="" className="border p-4" style={{ borderColor: ui.C.line }}>
          <p className="text-[11px] tracking-[0.14em] uppercase mb-2" style={{ color: ui.C.ink }}>Paste your address</p>
          <textarea data-address-paste="" rows={3} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder={"Name, phone, address, postcode city, state"} style={ui.input} className="w-full" />
          <div className="flex items-center gap-3 mt-2">
            <button type="button" data-address-paste-fill="" onClick={fillFromPaste} disabled={!pasteText.trim()} className="text-[11px] tracking-[0.14em] uppercase border px-4 py-2" style={{ borderColor: ui.C.ink, color: ui.C.ink, opacity: pasteText.trim() ? 1 : 0.4 }}>Fill the form</button>
            {pasteMsg && <p role="status" data-address-paste-msg="" className="text-xs" style={{ color: pasteMsg.bad ? ui.C.red : ui.C.muted }}>{pasteMsg.text}</p>}
          </div>
        </div>
        <p className="text-[11px] tracking-[0.18em] uppercase pt-1 pb-1 border-b" style={{ color: ui.C.ink, borderColor: ui.C.line }}>Contact</p>
        <ShopperField ui={ui} label="Full name" error={errors.fullName}>{inp("fullName", { autoComplete: "name" })}</ShopperField>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ShopperField ui={ui} label={shopper ? "Phone number" : "Phone number (WhatsApp)"} error={errors.phone}>{inp("phone", { type: "tel", inputMode: "tel", autoComplete: "tel" })}</ShopperField>
          {shopper && <ShopperField ui={ui} label="Email"><input value={(shopper.user && shopper.user.email) || ""} readOnly style={{ ...ui.input, color: ui.C.muted }} /></ShopperField>}
        </div>
        <p className="text-[11px] tracking-[0.18em] uppercase pt-3 pb-1 border-b" style={{ color: ui.C.ink, borderColor: ui.C.line }}>Delivery address</p>
        <ShopperField ui={ui} label="Address line 1" error={errors.address1}>{inp("address1", { autoComplete: "address-line1" })}</ShopperField>
        <ShopperField ui={ui} label="Address line 2 (optional)" error={errors.address2}>{inp("address2", { autoComplete: "address-line2" })}</ShopperField>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ShopperField ui={ui} label="City" error={errors.city}>{inp("city", { autoComplete: "address-level2" })}</ShopperField>
          <ShopperField ui={ui} label="State" error={errors.state}>
            {isMY ? (<select name="state" value={f.state} onChange={set("state")} style={ui.input}><option value="">Select state</option>{MY_STATES.map((st) => <option key={st} value={st}>{st}</option>)}</select>) : inp("state")}
          </ShopperField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ShopperField ui={ui} label="Postcode" error={errors.postcode}>{inp("postcode", { inputMode: "numeric", autoComplete: "postal-code" })}</ShopperField>
          <ShopperField ui={ui} label="Country" error={errors.country}>{inp("country", { autoComplete: "country-name" })}</ShopperField>
        </div>
        <ShopperField ui={ui} label="Note for the seller (optional)" error={errors.note}><textarea name="note" rows={2} maxLength={300} value={f.note} onChange={set("note")} style={ui.input} /></ShopperField>
        <ShopperButton ui={ui} busy={false}>Review order</ShopperButton>
      </form>
      <p className="mt-5 text-center"><ShopperLink ui={ui} hash="#bag" go={go}>Back to bag</ShopperLink></p>
    </ShopperShell>
  );
}

function ShopperOrder({ ui, shopper, orderId, guest, onSession, go }) {
  const [order, setOrder] = useState(undefined); // undefined = loading, null = not found
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [justPlaced, setJustPlaced] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const load = async () => {
    try {
      if (guest) { setOrder((await guestRpc("guest_order", { p_token: orderId })) || null); return; }
      await apiRequest("/rpc/refresh_orders", { method: "POST", body: "{}" }, shopper, onSession).catch(() => {});
      const rows = await apiRequest(`/orders?id=eq.${orderId}&select=*,order_items(*),order_events(*)`, { method: "GET" }, shopper, onSession);
      setOrder(rows && rows[0] ? rows[0] : null);
    } catch (e) { setErr("We couldn't load this order."); }
  };
  useEffect(() => {
    setOrder(undefined); setErr(""); setConfirmCancel(false); setJustPlaced(false);   // never show the previous order while the next one loads
    try { if (sessionStorage.getItem("ravuno_just_placed") === orderId) { setJustPlaced(true); sessionStorage.removeItem("ravuno_just_placed"); } } catch (e) {}
    load();
  }, [orderId]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  async function act(fn) {
    setBusy(true); setErr("");
    try { await (guest ? guestRpc(`guest_${fn}`, { p_token: orderId }) : apiRequest(`/rpc/${fn}`, { method: "POST", body: JSON.stringify({ p_order: orderId }) }, shopper, onSession)); setConfirmCancel(false); await load(); }
    catch (e) { setErr(e.message || "Something went wrong."); }
    finally { setBusy(false); }
  }
  const backLink = guest ? <ShopperLink ui={ui} hash="" go={go}>Continue shopping</ShopperLink> : <ShopperLink ui={ui} hash="#account" go={go}>Back to my account</ShopperLink>;
  const copyOrderLink = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}${storeBase()}#track=${orderId}`); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 2000); } catch (e) { setErr("Couldn't copy it. Bookmark this page instead."); }
  };
  if (order === undefined && !err) return <ShopperShell ui={ui} page="order" title="Your order"><p className="text-sm" style={{ color: ui.C.muted }}>Loading…</p></ShopperShell>;
  if (!order) {
    return (
      <ShopperShell ui={ui} page="order" title="Order not found" intro={err || "We couldn't find this order."}>
        {backLink}
      </ShopperShell>
    );
  }
  const lapsed = order.payment_status === "pending" && new Date(order.expires_at).getTime() <= now;
  const expired = lapsed || order.payment_status === "expired";
  const label = expired ? "Expired" : orderLabel(order);
  const awaiting = order.payment_status === "pending" && !lapsed && order.status === "placed";
  const events = [...(order.order_events || [])].sort((x, y) => new Date(x.created_at) - new Date(y.created_at));
  const lineItems = order.order_items || [];
  return (
    <ShopperShell ui={ui} page="order" wide title={`Order ${order.order_number}`} intro={`Placed ${fmtWhen(order.created_at)}`}>
      {justPlaced && <p data-shopper-note="" className="text-sm mb-5" style={{ color: ui.C.ink }}>Thank you! Your order is placed and your pieces are being held for you.</p>}
      {err && <p role="alert" className="text-sm mb-4" style={{ color: ui.C.red }}>{err}</p>}
      <p className="text-[11px] tracking-[0.18em] uppercase mb-5" style={{ color: ui.C.ink }}>Status: <span data-order-status="">{label}</span></p>

      {(awaiting || order.payment_status === "claimed") && (
        <div data-pay-box="" className="border p-5 mb-7" style={{ borderColor: ui.C.ink }}>
          {awaiting ? (
            <>
              <p className="text-sm mb-1" style={{ color: ui.C.ink }}>Please pay <strong data-pay-amount="">{rm(order.total)}</strong> within <strong data-time-left="">{timeLeft(order.expires_at, now)}</strong> to keep your pieces.</p>
              <p className="text-xs mb-4" style={{ color: ui.C.muted }}>Use <strong>{order.order_number}</strong> as the payment reference.</p>
              {order.payment_qr_url && <img data-pay-qr="" src={order.payment_qr_url} alt="Payment QR code" className="w-56 h-56 max-w-full object-contain mb-4 bg-white p-2" />}
              <pre data-pay-instructions="" className="whitespace-pre-wrap text-sm p-4 mb-4" style={{ background: ui.C.tile, color: ui.C.ink, fontFamily: "inherit" }}>{order.payment_instructions}</pre>
              <button data-ive-paid="" onClick={() => act("order_claim_paid")} disabled={busy} className="w-full text-[11px] tracking-[0.18em] uppercase" style={{ background: ui.C.ink, color: ui.C.bg, padding: "15px 0", opacity: busy ? 0.6 : 1 }}>I've paid</button>
              <p className="text-xs mt-3" style={{ color: ui.C.muted }}>Tap this once your transfer is done. We check our bank before processing your order.</p>
            </>
          ) : (
            <p data-claimed-note="" className="text-sm" style={{ color: ui.C.ink }}>Thanks! We'll check your payment of {rm(order.total)} and update this order. You'll see it change here.</p>
          )}
        </div>
      )}
      {guest && !expired && order.status !== "cancelled" && (
        <div data-save-link="" className="p-4 mb-7" style={{ background: ui.C.tile }}>
          <p className="text-sm mb-3" style={{ color: ui.C.ink }}>Save this page's link. It's how you come back to pay, or to check your order. Keep it private, because it shows your address.</p>
          <button onClick={copyOrderLink} className="w-full text-sm font-semibold border" style={{ borderColor: ui.C.ink, color: ui.C.ink, padding: "13px 0" }}>{linkCopied ? "Link copied" : "Copy my order link"}</button>
        </div>
      )}
      {expired && <p data-expired-note="" className="text-sm mb-6" style={{ color: ui.C.red }}>This order has expired because payment wasn't received in time, and the pieces went back on sale.</p>}

      <div className="mb-6">
        {lineItems.map((li) => (
          <div key={li.id} data-order-line="" className="flex gap-3 py-3 border-b items-center" style={{ borderColor: ui.C.line }}>
            <ShopperThumb ui={ui} src={li.photo_url} size={56} />
            <div className="min-w-0 flex-1"><p className="text-sm leading-snug" style={{ color: ui.C.ink }}>{li.title}</p>{li.size && <p className="text-xs" style={{ color: ui.C.muted }}>Size {li.size}</p>}</div>
            <span className="text-sm" style={{ color: ui.C.ink }}>{rm(li.price)}</span>
          </div>
        ))}
      </div>
      <div className="space-y-2 text-sm mb-7" data-order-totals="">
        <div className="flex justify-between" style={{ color: ui.C.muted }}><span>Subtotal</span><span style={{ color: ui.C.ink }}>{rm(order.subtotal)}</span></div>
        <div className="flex justify-between" style={{ color: ui.C.muted }}><span>Shipping</span><span style={{ color: ui.C.ink }}>{Number(order.shipping_fee) === 0 ? "Free" : rm(order.shipping_fee)}</span></div>
        <div className="flex justify-between pt-3 mt-1 border-t text-base" style={{ borderColor: ui.C.line, color: ui.C.ink }}><span>Total</span><span>{rm(order.total)}</span></div>
      </div>
      <div className="space-y-5 text-sm mb-8" style={{ color: ui.C.ink }}>
        <div data-order-address=""><p className="text-[11px] tracking-[0.14em] uppercase mb-1.5" style={{ color: ui.C.muted }}>Deliver to</p>
          {order.customer_name}<br />{[order.ship_line1, order.ship_line2, `${order.ship_postcode} ${order.ship_city}`, order.ship_state, order.ship_country].filter(Boolean).map((l, i) => <span key={i} className="block">{l}</span>)}</div>
        {(order.tracking_no || order.courier) && (
          <div data-tracking=""><p className="text-[11px] tracking-[0.14em] uppercase mb-1.5" style={{ color: ui.C.muted }}>Tracking</p>
            {order.courier ? <span className="block">Courier: {order.courier}</span> : null}{order.tracking_no ? <span className="block">Tracking number: <strong>{order.tracking_no}</strong></span> : null}</div>
        )}
        {order.customer_note && <div><p className="text-[11px] tracking-[0.14em] uppercase mb-1.5" style={{ color: ui.C.muted }}>Your note</p>{order.customer_note}</div>}
      </div>
      <p className="text-[11px] tracking-[0.18em] uppercase pb-2 border-b" style={{ color: ui.C.ink, borderColor: ui.C.line }}>Order history</p>
      <ol data-timeline="" className="mb-8">
        {events.map((ev) => (
          <li key={ev.id} className="flex justify-between gap-4 py-2.5 border-b text-sm" style={{ borderColor: ui.C.line }}>
            <span style={{ color: ui.C.ink }}>{ev.label}</span><span className="shrink-0 text-xs" style={{ color: ui.C.muted }}>{fmtWhen(ev.created_at)}</span>
          </li>
        ))}
      </ol>
      {awaiting && (
        <button data-cancel-order="" onClick={() => (confirmCancel ? act("order_cancel") : setConfirmCancel(true))} disabled={busy} className="w-full text-[11px] tracking-[0.18em] uppercase border mb-3" style={{ borderColor: ui.C.line, color: ui.C.red, padding: "14px 0" }}>{confirmCancel ? "Tap again to cancel this order" : "Cancel order"}</button>
      )}
      <p className="text-center">{backLink}</p>
    </ShopperShell>
  );
}

function ShopperOrdersSection({ ui, shopper, onSession, go }) {
  const [orders, setOrders] = useState(undefined);
  const [err, setErr] = useState("");
  useEffect(() => {
    let on = true;
    (async () => {
      try {
        await apiRequest("/rpc/refresh_orders", { method: "POST", body: "{}" }, shopper, onSession).catch(() => {});
        const rows = await apiRequest("/orders?select=id,order_number,status,payment_status,total,created_at,expires_at,courier,tracking_no,order_items(title)&order=created_at.desc", { method: "GET" }, shopper, onSession);
        if (on) setOrders(rows || []);
      } catch (e) { if (on) setErr("We couldn't load your orders."); }
    })();
    return () => { on = false; };
  }, []);
  if (err) return <p role="alert" className="text-sm" style={{ color: ui.C.red }}>{err}</p>;
  if (orders === undefined) return <p className="text-sm" style={{ color: ui.C.muted }}>Loading…</p>;
  if (orders.length === 0) return <div data-orders-empty=""><p className="text-sm mb-4" style={{ color: ui.C.muted }}>You haven't placed any orders yet.</p><ShopperLink ui={ui} hash="" go={go}>Start shopping</ShopperLink></div>;
  return (
    <div data-orders="">
      {orders.map((o) => (
        <a key={o.id} data-order-row={o.id} href={`#order=${o.id}`} onClick={(e) => { e.preventDefault(); go(`#order=${o.id}`); }} className="block py-4 border-b" style={{ borderColor: ui.C.line, color: "inherit", textDecoration: "none" }}>
          <div className="flex justify-between gap-4 text-sm"><span style={{ color: ui.C.ink }}>{o.order_number}</span><span style={{ color: ui.C.ink }}>{rm(o.total)}</span></div>
          <div className="flex justify-between gap-4 text-xs mt-1" style={{ color: ui.C.muted }}><span>{fmtWhen(o.created_at)} · {(o.order_items || []).length} piece{(o.order_items || []).length === 1 ? "" : "s"}</span><span data-order-label="">{o.payment_status === "pending" && o.status === "placed" && new Date(o.expires_at).getTime() <= Date.now() ? "Expired" : orderLabel(o)}</span></div>
          {o.tracking_no && <p className="text-xs mt-1" style={{ color: ui.C.muted }}>Tracking: {o.courier ? `${o.courier} ` : ""}{o.tracking_no}</p>}
        </a>
      ))}
    </div>
  );
}

function ShopperPages({ page, slug, C, serif, shopper, open, checkoutOpen, bag, onReloadBag, onRemoveFromBag, onQuote, onGuestPlace, onPlaced, orderId, guestOrder, recovery, note, onSession, onSignOut, onRecoveryDone, go }) {
  const ui = { C, serif, input: { border: `1px solid ${C.line}`, background: C.panel, color: C.ink, fontSize: 16, padding: "12px 14px", width: "100%", outline: "none", borderRadius: 0 } };
  const buying = page === "bag" || page === "checkout" || page === "order"; // open to everyone, with or without an account
  if (page === "order" && guestOrder) return <ShopperOrder key={orderId} ui={ui} shopper={null} guest orderId={orderId} onSession={onSession} go={go} />;
  if (!open && !shopper && !buying && !(page === "reset" && recovery)) {
    return (
      <ShopperShell ui={ui} page="closed" title="Accounts are opening soon" intro="Customer accounts aren't available just yet. You can still browse the shop and message us on WhatsApp to order.">
        <ShopperLink ui={ui} hash="" go={go}>Back to the shop</ShopperLink>
      </ShopperShell>
    );
  }
  if (buying) {
    if (!checkoutOpen) {
      return (
        <ShopperShell ui={ui} page="closed" title="Checkout isn't open yet" intro="You can still browse the shop and message us on WhatsApp to order.">
          <ShopperLink ui={ui} hash="" go={go}>Back to the shop</ShopperLink>
        </ShopperShell>
      );
    }
    if (!shopper && page === "order") return <ShopperLogin ui={ui} go={go} onSession={onSession} note="Log in to see this order." returnTo={window.location.hash} />;
    if (page === "bag") return <ShopperBag ui={ui} shopper={shopper} bag={bag} onReload={onReloadBag} onRemove={onRemoveFromBag} onSession={onSession} onQuote={onQuote} go={go} />;
    if (page === "checkout") return <ShopperCheckout key={shopper ? "account" : "guest"} ui={ui} shopper={shopper} bag={bag} onReload={onReloadBag} onSession={onSession} onQuote={onQuote} onGuestPlace={onGuestPlace} onPlaced={onPlaced} accountsOpen={open} go={go} />;
    return <ShopperOrder ui={ui} shopper={shopper} orderId={orderId} onSession={onSession} go={go} />;
  }
  const account = <ShopperAccount ui={ui} shopper={shopper} onSession={onSession} onSignOut={onSignOut} note={note} checkoutOpen={checkoutOpen} go={go} />;
  if (page === "account") return shopper ? account : <ShopperLogin ui={ui} go={go} onSession={onSession} note="Log in to see your account." returnTo="#account" />;
  if (page === "signup") return shopper ? account : <ShopperSignup ui={ui} slug={slug} go={go} onSession={onSession} />;
  if (page === "forgot") return <ShopperForgot ui={ui} slug={slug} go={go} />;
  if (page === "reset") return <ShopperReset ui={ui} recovery={recovery} go={go} onSession={onSession} onDone={onRecoveryDone} />;
  return shopper ? account : <ShopperLogin ui={ui} go={go} onSession={onSession} note={note} />;
}

// how many pieces the shop shows before "Load more"
const PAGE_SIZE = 24;

export function PublicStorefront({ slug }) {
  const [state, setState] = useState("loading"); // loading | ready | not-found | error
  const [store, setStore] = useState({ promo: null, name: "", whatsapp: "", banner: "", intro: "", logo: "", sale: null, banners: [], announcement: "", faq: [] });
  const [storeItems, setStoreItems] = useState([]);
  const [lightbox, setLightbox] = useState(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [fSizes, setFSizes] = useState([]);
  const [fBrand, setFBrand] = useState("");
  const [fColour, setFColour] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [fPrice, setFPrice] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [shipping, setShipping] = useState(null); // shipping prices and hold time, for the product page
  const [copied, setCopied] = useState(false);
  const gridRef = useRef(null);
  const searchRef = useRef(null);
  const trackRef = useRef({ userId: null, enabled: false });
  const track = (type, item) => { if (trackRef.current.enabled) trackStorefrontEvent(trackRef.current.userId, type, item); };
  const [route, setRoute] = useState(parseStoreHash);
  const itemId = route.item, page = route.page, collectionId = route.collection;
  const prevHashRef = useRef("");
  const [faqOpen, setFaqOpen] = useState(-1);
  const [tags, setTags] = useState(null); // null = not loaded yet
  const [tagsError, setTagsError] = useState(false);
  const [hasTags, setHasTags] = useState(false);
  const [tagQ, setTagQ] = useState("");
  const [tagDecade, setTagDecade] = useState(0);
  const tagOwnerRef = useRef(null);
  const [shopper, setShopper] = useState(loadShopperSession);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [recovery, setRecovery] = useState(null);
  const [authNote, setAuthNote] = useState("");
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [bag, setBag] = useState(null); // null = not loaded yet
  const [bagMsg, setBagMsg] = useState("");
  const [collections, setCollections] = useState([]);
  const saleCtx = { store: store.sale, collections };
  const storeName = store.name || `@${slug}`;

  // promo (off unless the seller turned it on)
  const promo = store.promo;
  const [dealGone, setDealGone] = useState(() => new Set()); // found out to be sold or held while adding
  const dealRef = useRef(null);
  const deals = promo ? dealPieces(storeItems, promo.price, saleCtx).filter((i) => !dealGone.has(String(i.id))) : [];
  const bagIds = new Set((bag || []).map((b) => String(b.item_id)));
  const bagTotal = (bag || []).filter((b) => b.available).reduce((n, b) => n + Number(b.final_price || 0), 0);
  const freeMin = shipping && shipping.free_ship_min != null ? Number(shipping.free_ship_min) : 0;
  const [dealMsg, setDealMsg] = useState("");
  const addDeal = async (item) => {
    setDealMsg("");
    const res = await addToBag(item);
    if (res === "gone") { setDealGone((cur) => new Set(cur).add(String(item.id))); setBagMsg(""); setDealMsg("Alamak, baju tu baru je diambil orang. Cuba pilih yang lain."); }
    else if (res === "error") setDealMsg("Tak dapat tambah. Cuba sekali lagi.");
  };
  const showPromoBar = !!promo && state === "ready" && checkoutOpen && !["bag", "checkout", "order", "login", "signup", "forgot", "reset", "account"].includes(itemId ? "home" : page) && ((bagTotal > 0 && freeMin > 0) || (!!dealMsg && !itemId));

  function loadTags() {
    setTagsError(false);
    publicApiRequest(`/tag_guide?select=*&user_id=eq.${tagOwnerRef.current}&published=eq.true&order=brand.asc`)
      .then((rows) => setTags((rows || []).map(rowToTag))).catch(() => setTagsError(true));
  }
  useEffect(() => { if (page === "tags" && state === "ready" && tags === null && tagOwnerRef.current) loadTags(); }, [page, state]);

  useEffect(() => {
    (async () => {
      try {
        const sfRows = await publicApiRequest(`/storefronts?select=user_id,name,whatsapp_number,banner_url,intro,sale,banners,announcement,faq,promo&slug=eq.${encodeURIComponent(slug)}`);
        const sf = sfRows && sfRows[0];
        if (!sf) { setState("not-found"); return; }
        const sess = loadStoredSession(); // your own signed-in visits are never counted
        trackRef.current = { userId: sf.user_id, enabled: !(sess && sess.user && sess.user.id === sf.user_id) };
        const [itemRows, brandingRows, collectionRows] = await Promise.all([
          publicApiRequest(`/items?select=${STOREFRONT_ITEM_COLUMNS}&user_id=eq.${sf.user_id}&show_on_storefront=eq.true&order=created_at.desc`),
          publicApiRequest(`/branding?select=logo_url&user_id=eq.${sf.user_id}`).catch(() => []),
          publicApiRequest(`/collections?select=id,title,description,cover_url,item_ids,position,sale&user_id=eq.${sf.user_id}&order=position.asc`).catch(() => []),
        ]);
        setStore({ promo: activePromo(sf.promo), name: sf.name || "", whatsapp: sf.whatsapp_number || "", banner: sf.banner_url || "", intro: sf.intro || "", logo: (brandingRows && brandingRows[0]?.logo_url) || "", sale: sf.sale || null, banners: Array.isArray(sf.banners) ? sf.banners : [], announcement: sf.announcement || "", faq: Array.isArray(sf.faq) ? sf.faq : [] });
        setCollections((collectionRows || []).map(rowToCollection));
        setStoreItems((itemRows || []).map(rowToItem));
        tagOwnerRef.current = sf.user_id;
        publicApiRequest(`/tag_guide?select=id&user_id=eq.${sf.user_id}&published=eq.true&limit=1`).then((r) => setHasTags(!!(r && r.length))).catch(() => {});
        publicApiRequest(`/rpc/shop_shipping_info?p_seller=${sf.user_id}`).then((d) => setShipping(d && d.ship_west != null ? d : null)).catch(() => {});
        try {
          const viewKey = `rvn_view_${slug}`;
          if (!sessionStorage.getItem(viewKey)) { sessionStorage.setItem(viewKey, "1"); track("view", null); }
        } catch (e) { /* storage blocked: skip */ }
        setState("ready");
      } catch (e) {
        setState("error");
      }
    })();
  }, [slug]);

  // keep the open product in sync with the URL hash, so product links are shareable and the back button works
  useEffect(() => {
    const sync = () => {
      const old = window.location.hash.match(/^#item=([A-Za-z0-9-]+)/); // an older link: move it to the product's own address
      if (old) window.history.replaceState(null, "", itemPath(old[1]) + window.location.search);
      setRoute(parseStoreHash());
    };
    if (window.location.hash.startsWith("#item=")) sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => { window.removeEventListener("popstate", sync); window.removeEventListener("hashchange", sync); };
  }, []);
  // Filtering hides the home sections above the grid (and bringing them back shows them again), so the page height jumps.
  // Without this the browser keeps the old scroll position and drops you at the bottom, so put the grid back at the top of the screen.
  const filteringNow = search.trim() !== "" || categoryFilter !== "all";
  const firstFilterRun = useRef(true);
  useEffect(() => {
    if (firstFilterRun.current) { firstFilterRun.current = false; return; }
    if (itemId || page !== "home") return;
    const id = requestAnimationFrame(() => { if (gridRef.current) gridRef.current.scrollIntoView({ behavior: "auto", block: "start" }); });
    return () => cancelAnimationFrame(id);
  }, [filteringNow]);

  const go = (hash) => {
    const m = hash.match(/^#item=(.+)$/);
    window.history.pushState(null, "", m ? itemPath(m[1]) + window.location.search : storeBase() + window.location.search + hash);
    setRoute(parseStoreHash());
    if (hash === "#shop") setTimeout(() => gridRef.current && gridRef.current.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    else window.scrollTo(0, 0);
  };
  const onShopperSession = (next) => { saveShopperSession(next); setShopper(next); };
  const onShopperSignOut = async () => {
    const s = shopper;
    saveShopperSession(null); setShopper(null); setRecovery(null); setAuthNote("");
    go("");
    if (s) await signOutRequest(s);
  };
  const rpc = (name, args) => apiRequest(`/rpc/${name}`, { method: "POST", body: JSON.stringify(args || {}) }, shopper, onShopperSession);
  const loadGuestBag = async (ids) => {
    if (!ids.length) { setBag([]); return []; }
    try { const items = (await guestRpc("guest_cart", { p_items: ids })) || []; setBag(items); return items; } catch (e) { setBag((cur) => cur || []); return null; }
  };
  const quoteBag = (state) => (shopper ? rpc("checkout_quote", { p_state: state }) : guestRpc("guest_quote", { p_items: guestList(GUEST_BAG_KEY), p_state: state }));
  const placeGuestOrder = async (details) => {
    const placed = await guestRpc("guest_place_order", { ...details, p_items: guestList(GUEST_BAG_KEY) });
    saveGuestList(GUEST_ORDERS_KEY, [{ token: placed.token, number: placed.order_number }, ...guestList(GUEST_ORDERS_KEY)].slice(0, 10));
    saveGuestList(GUEST_BAG_KEY, []); setBag([]);
    return placed;
  };
  // counted once per purchase, however often they go back and forth
  const CHECKOUT_KEY = `rvn_checkout_${slug}`;
  const orderPlaced = () => { track("order", null); try { sessionStorage.removeItem(CHECKOUT_KEY); } catch (e) {} };
  const bagSize = bag ? bag.length : 0;
  useEffect(() => {
    if (state !== "ready" || page !== "checkout" || !bagSize) return;
    try { if (sessionStorage.getItem(CHECKOUT_KEY)) return; sessionStorage.setItem(CHECKOUT_KEY, "1"); } catch (e) { /* storage blocked: still count it */ }
    track("checkout", null);
  }, [state, page, bagSize > 0]);
  const loadBag = async () => {
    if (!shopper) return loadGuestBag(guestList(GUEST_BAG_KEY));
    try { const items = await rpc("cart_get"); setBag(items || []); return items; } catch (e) { return null; }
  };
  const removeFromBag = async (id) => {
    if (!shopper) { const left = guestList(GUEST_BAG_KEY).filter((x) => x !== String(id)); saveGuestList(GUEST_BAG_KEY, left); await loadGuestBag(left); return; }
    try { setBag(await rpc("cart_remove", { p_item: id })); } catch (e) {}
  };
  // one at a time: quick taps on several pieces must not overwrite each other's bag. Resolves to "ok", "gone" or "error".
  const addQueue = useRef(Promise.resolve());
  const addToBag = (item) => { const run = addQueue.current.then(() => addOne(item)); addQueue.current = run.catch(() => {}); return run; };
  const addOne = async (item) => {
    setBagMsg("");
    const id = String(item.id);
    if (!shopper) {
      const before = guestList(GUEST_BAG_KEY);
      if (!before.includes(id) && before.length >= 20) { setBagMsg("Your bag is full (20 pieces max)."); return "error"; }
      const ids = before.includes(id) ? before : [...before, id];
      try {
        const items = (await guestRpc("guest_cart", { p_items: ids })) || [];
        const it = items.find((x) => String(x.item_id) === id);
        if (!it || !it.available) { setBagMsg(it && it.reason === "reserved" ? "Someone is holding this piece right now. It may come back if they don't pay." : it && it.reason === "sold" ? "Sorry, this piece has just sold." : "This piece isn't available."); return "gone"; }
        saveGuestList(GUEST_BAG_KEY, ids); setBag(items);
        if (!before.includes(id)) track("bag", item);
        return "ok";
      } catch (e) { setBagMsg(e.message || "We couldn't add that piece."); return "error"; }
    }
    try { setBag(await rpc("cart_add", { p_item: item.id })); track("bag", item); return "ok"; }
    catch (e) { const m = e.message || "We couldn't add that piece."; setBagMsg(m); return /sold|holding|available/i.test(m) ? "gone" : "error"; }
  };
  const shopperId = shopper && shopper.user ? shopper.user.id : null;
  // saved pieces: one row per shopper and piece; the database only lets each shopper see and change their own rows
  const [favIds, setFavIds] = useState(() => new Set());
  const loadFavs = async () => {
    if (!shopper) { setFavIds(new Set()); return; }
    try { const rows = await apiRequest("/favourites?select=item_id", { method: "GET" }, shopper, onShopperSession); setFavIds(new Set((rows || []).map((r) => String(r.item_id)))); } catch (e) {}
  };
  const toggleFav = async (id) => {
    if (!shopper) { go("#login"); return; }
    const key = String(id);
    const wasOn = favIds.has(key);
    const flip = (on) => setFavIds((cur) => { const n = new Set(cur); if (on) n.add(key); else n.delete(key); return n; });
    flip(!wasOn);
    try {
      if (wasOn) await apiRequest(`/favourites?shopper_id=eq.${shopper.user.id}&item_id=eq.${key}`, { method: "DELETE" }, shopper, onShopperSession);
      else await apiRequest("/favourites", { method: "POST", body: JSON.stringify({ shopper_id: shopper.user.id, item_id: key }) }, shopper, onShopperSession);
    } catch (e) { flip(wasOn); }
  };
  useEffect(() => { loadFavs(); }, [shopperId]);
  useEffect(() => { if (checkoutOpen) loadBag(); }, [shopperId, checkoutOpen]);
  // a bag filled before logging in moves into the account
  useEffect(() => {
    if (!shopperId || !checkoutOpen) return;
    const ids = guestList(GUEST_BAG_KEY);
    if (!ids.length) return;
    saveGuestList(GUEST_BAG_KEY, []);
    (async () => {
      let last = null;
      for (const id of ids) { try { last = await rpc("cart_add", { p_item: id }); } catch (e) { /* sold or held since: leave it out */ } }
      if (last) { setBag(last); go("#bag"); }
    })();
  }, [shopperId, checkoutOpen]);
  // are accounts open? and did the visitor arrive from an email link (confirm / reset password / expired)?
  useEffect(() => {
    shopperAccountsOpen().then(setAccountsOpen);
    checkoutIsOpen().then(setCheckoutOpen);
    const h = parseAuthHash(window.location.hash);
    const clean = (hash) => { window.history.replaceState(null, "", storeBase() + window.location.search + hash); setRoute(parseStoreHash()); };
    if (h.error) { setAuthNote("That link has expired or isn't valid. Please request a new one."); clean("#login"); return; }
    if (h.type === "recovery" && h.accessToken) { setRecovery({ accessToken: h.accessToken, refreshToken: h.refreshToken }); clean("#reset"); return; }
    if (h.accessToken && ["signup", "magiclink", "email_change", "invite"].includes(h.type)) {
      (async () => {
        try {
          const user = await authUserRequest(h.accessToken);
          const sess = { access_token: h.accessToken, refresh_token: h.refreshToken, user };
          saveShopperSession(sess); setShopper(sess); setAuthNote("Your email is confirmed. Welcome!");
        } catch (e) { setAuthNote("That link has expired. Please log in."); clean("#login"); return; }
        clean("#account");
      })();
    }
  }, []);
  const openItem = (id) => { if (!itemId) prevHashRef.current = window.location.hash; go(`#item=${id}`); };
  const closeItem = () => go(prevHashRef.current || "");
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(window.location.origin + itemPath(itemId)); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch (e) { /* ignore */ }
  };

  const waDigits = (store.whatsapp || "").replace(/[^0-9]/g, "");
  // make an offer: a popup where the buyer sets the amount and edits the text, then WhatsApp opens with it filled in
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerAmt, setOfferAmt] = useState("");
  const [offerText, setOfferText] = useState("");
  const offerMessage = (item, amt) => {
    const link = window.location.origin + itemPath(item.id);
    return `Hi! I'd like to offer RM${amt} for "${productTitle(item)}"${item.sku ? ` (SKU ${item.sku})` : ""}.\n${link}`;
  };
  const openOffer = (item) => {
    const price = Number(saleFor(item, saleCtx).price) || 0;
    setOfferAmt(String(price));
    setOfferText(offerMessage(item, price));
    setOfferOpen(true);
  };
  const changeOfferAmt = (v, item) => { setOfferAmt(v); const n = Number(v); if (n > 0) setOfferText(offerMessage(item, n)); };
  const waLink = (item) => {
    const sale = item && item.status !== "sold" ? saleFor(item, saleCtx) : null;
    const priceText = item ? (sale && sale.off > 0 ? `${fmtRM(sale.price)}, ${sale.offText}` : `RM${item.price || "?"}`) : "";
    const msg = item ? `Hi! I'm interested in "${productTitle(item)}" (${priceText}) from ${storeName}.\n${window.location.origin}${itemPath(item.id)}` : "Hi! I have a question about your store.";
    return `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
  };

  const available = storeItems.filter((i) => i.status !== "sold");
  const featured = available.filter((i) => i.featured).slice(0, 4);
  const newArrivals = available.slice(0, 8);
  const categories = shopCategoriesPresent(storeItems);
  const q = search.trim().toLowerCase();
  const isFiltering = !!q || categoryFilter !== "all";
  const sizeOptions = sortSizes(Array.from(new Set(available.map(getDisplaySize).filter(Boolean))));
  const brandOptions = Array.from(new Map(available.filter((i) => String(i.brand || "").trim()).map((i) => [String(i.brand).trim().toLowerCase(), String(i.brand).trim()])).values()).sort((a, b) => a.localeCompare(b));
  const colourOptions = Array.from(new Set(available.map((i) => String(i.colour || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const activeFilters = fSizes.length + (fBrand ? 1 : 0) + (fColour ? 1 : 0) + (fPrice ? 1 : 0);
  const clearFilters = () => { setFSizes([]); setFBrand(""); setFColour(""); setFPrice(""); };
  let shown = storeItems.filter((i) => {
    if (categoryFilter !== "all" && shopCategoryOf(i) !== categoryFilter) return false;
    if (!passesShopFilters(i, { sizes: fSizes, brand: fBrand, colour: fColour, price: fPrice }, saleFor(i, saleCtx).price, getDisplaySize(i))) return false;
    if (!q) return true;
    return [productTitle(i), i.brand, i.colour, i.itemType, shopCategoryLabel(shopCategoryOf(i))].some((v) => (v || "").toLowerCase().includes(q));
  });
  if (sort === "price-asc") shown = [...shown].sort((a, b) => saleFor(a, saleCtx).price - saleFor(b, saleCtx).price);
  if (sort === "price-desc") shown = [...shown].sort((a, b) => saleFor(b, saleCtx).price - saleFor(a, saleCtx).price);
  shown = [...shown.filter((i) => i.status !== "sold"), ...shown.filter((i) => i.status === "sold")];
  // start again from the first page whenever the shopper changes the search, category, sort or filters
  // (not when the list first loads, so a quick "Load more" tap is never undone)
  const listKey = [q, categoryFilter, sort, fSizes.join("|"), fBrand, fColour, fPrice].join("~");
  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [listKey]);

  const selected = itemId ? storeItems.find((i) => String(i.id) === String(itemId)) : null;
  useEffect(() => { if (state === "ready") document.title = selected ? `${productTitle(selected)} | ${storeName}` : storeName; }, [state, storeName, selected && selected.id]);
  const buyBarOnPhone = !!selected && selected.status !== "sold" && !isReserved(selected); // the product page's own bar at the bottom
  const promoBar = showPromoBar ? <PromoBar total={freeMin > 0 ? bagTotal : 0} min={freeMin} C={{ bg: "#0C0C0C", ink: "#F2F0EA", line: "#2B2B2B", red: "#E8694F" }} onBag={() => go("#bag")} message={itemId ? "" : dealMsg} /> : null;
  const selectedPhotos = (selected && selected.photos) || [];
  const specRows = selected ? [
    ["Colour", [selected.colour, selected.colourCondition ? `(${selected.colourCondition}/10)` : ""].filter(Boolean).join(" ")],
    ["Pattern", selected.pattern],
    ["Brand", selected.brand],
    ["Category", categoryLine(selected)],
  ].filter(([, v]) => v) : [];
  const related = selected ? [...available.filter((i) => i.id !== selected.id && shopCategoryOf(i) === shopCategoryOf(selected)), ...available.filter((i) => i.id !== selected.id && shopCategoryOf(i) !== shopCategoryOf(selected) && i.category === selected.category)].slice(0, 4) : [];
  const saleItems = available.map((i) => [i, saleFor(i, saleCtx)]).filter(([, x]) => x.off > 0).sort((x, y) => y[1].off / (Number(y[0].price) || 1) - x[1].off / (Number(x[0].price) || 1)).map(([i]) => i);
  const saleRest = saleItems.filter((i) => !deals.some((d) => d.id === i.id)); // marked down, but not at the deal price
  const itemById = new Map(storeItems.map((i) => [String(i.id), i]));
  const collectionPieces = (c) => {
    const list = (c.itemIds || []).map((id) => itemById.get(String(id))).filter(Boolean);
    return [...list.filter((i) => i.status !== "sold"), ...list.filter((i) => i.status === "sold")];
  };
  const collectionCover = (c) => c.coverUrl || ((collectionPieces(c).find((i) => i.photos && i.photos[0]) || {}).photos || [])[0] || "";
  const activeCollection = collectionId ? collections.find((c) => String(c.id) === String(collectionId)) : null;
  const slides = store.banners.length ? store.banners : store.banner ? [{ url: store.banner, link: "" }] : [];
  const slideTarget = (link) => {
    const l = String(link || "");
    let hash = null;
    if (l === "shop") hash = "#shop"; else if (l === "sale") hash = "#sale"; else if (l === "faq") hash = "#faq"; else if (l === "collections") hash = "#collections";
    else if (l.startsWith("collection:") && /^[A-Za-z0-9-]+$/.test(l.slice(11))) hash = `#collection=${l.slice(11)}`;
    else if (l.startsWith("item:") && /^[A-Za-z0-9-]+$/.test(l.slice(5))) hash = `#item=${l.slice(5)}`;
    if (hash) return { href: hash, onClick: (e) => { e.preventDefault(); if (hash.startsWith("#item=")) openItem(hash.slice(6)); else go(hash); } };
    if (l.startsWith("url:") && /^https:\/\/\S+$/.test(l.slice(4))) return { href: l.slice(4), external: true };
    return null;
  };
  const activeNav = itemId ? "" : page === "collection" ? "collections" : page;
  const navItems = [
    { key: "home", label: "Shop", hash: "" },
    ...(collections.length ? [{ key: "collections", label: "Collections", hash: "#collections" }] : []),
    { key: "sale", label: "Sale", hash: "#sale", hot: saleItems.length > 0 || deals.length > 0 },
    ...(hasTags || page === "tags" ? [{ key: "tags", label: "Tag Guide", hash: "#tags" }] : []),
    { key: "faq", label: "FAQ", hash: "#faq" },
  ];

  useEffect(() => {
    try {
      const tagged = /[?&](src|utm_source)=/.test(window.location.search);
      if (tagged || !sessionStorage.getItem("ravuno_source")) sessionStorage.setItem("ravuno_source", detectTrafficSource() || "direct");
    } catch (e) { /* storage blocked: checkout will just record direct */ }
  }, []);

  useEffect(() => {
    if (state !== "ready" || !selected) return;
    try {
      const key = `rvn_p_${selected.id}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch (e) { /* storage blocked: still count it */ }
    track("product", selected);
  }, [state, itemId]);

  const selSale = selected && selected.status !== "sold" ? saleFor(selected, saleCtx) : null;
  const selReserved = !!selected && selected.status !== "sold" && isReserved(selected);
  const selInBag = !!selected && !!bag && bag.some((b) => b.item_id === selected.id);
  const C = { bg: "#0C0C0C", ink: "#F2F0EA", muted: "#9C988F", line: "#2B2B2B", tile: "#171717", panel: "#141414", red: "#E8694F" };
  const serif = { fontFamily: "'Barlow Condensed', 'Inter', sans-serif", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.02em" };

  // idx comes from .map(renderCard): the first row of a grid loads first
  const renderCard = (item, idx) => {
    const firstRow = typeof idx === "number" && idx < 4;
    const sold = item.status === "sold";
    const reserved = !sold && isReserved(item);
    const sale = sold ? null : saleFor(item, saleCtx);
    const onSale = !!sale && sale.off > 0;
    return (
      <a key={item.id} href={itemPath(item.id)} onClick={(e) => { e.preventDefault(); openItem(item.id); }}
        className="block w-full" style={{ color: "inherit", textDecoration: "none" }}>
        <div className="relative overflow-hidden w-full" style={{ background: C.tile, aspectRatio: "1 / 1", border: `1px solid ${C.line}`, borderRadius: 6 }}>
          {item.photos && item.photos[0] ? (
            <ShopPhoto src={item.photos[0]} small alt={productTitle(item)} eager={firstRow} style={{ objectPosition: "center", opacity: sold || reserved ? 0.55 : 1 }} />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center"><ImageIcon size={22} style={{ color: C.muted }} /></div>
          )}
          {sold && <span className="absolute top-2 left-2 text-[10px] font-semibold tracking-[0.12em] uppercase px-2 py-1" style={{ background: C.ink, color: C.bg, borderRadius: 3 }}>Sold</span>}
          {reserved && <span data-reserved-badge="" className="absolute top-2 left-2 text-[10px] font-semibold tracking-[0.12em] uppercase px-2 py-1" style={{ background: C.muted, color: C.bg, borderRadius: 3 }}>Reserved</span>}
          {onSale && <span className="absolute top-2 right-2 text-[10px] font-semibold tracking-[0.1em] uppercase px-2 py-1" style={{ background: "#B5472F", color: "#FFFFFF", borderRadius: 3 }}>{onSale ? sale.badge : ""}</span>}
        </div>
        <div className="pt-3">
          <p className="text-[10px] tracking-[0.16em] uppercase mb-1 truncate" style={{ color: C.muted, minHeight: "1.5em" }}>{item.brand || "\u00A0"}</p>
          <p className="text-sm font-medium mb-1" style={{ color: C.ink, lineHeight: 1.35, minHeight: "2.7em", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{productTitle(item)}</p>
          {onSale ? (
            <p className="text-sm font-semibold"><span style={{ color: C.red }}>{fmtRM(sale.price)}</span> <span className="ml-1 font-normal" style={{ color: C.muted, textDecoration: "line-through" }}>RM{item.price}</span></p>
          ) : (
            <p className="text-sm font-semibold" style={{ color: sold ? C.muted : C.ink, textDecoration: sold ? "line-through" : "none" }}>RM{item.price || "?"}</p>
          )}
        </div>
      </a>
    );
  };

  const renderCollectionTile = (c) => (
    <a key={c.id} href={`#collection=${c.id}`} onClick={(e) => { e.preventDefault(); go(`#collection=${c.id}`); }} aria-label={c.title}
      className="relative overflow-hidden block w-full" style={{ display: "block", aspectRatio: "3 / 2", background: C.tile, color: "inherit", textDecoration: "none", border: `1px solid ${C.line}`, borderRadius: 6 }}>
      {collectionCover(c) && <ShopPhoto src={collectionCover(c)} small={!c.coverUrl} alt={c.title} />}
    </a>
  );

  const sectionTitle = (text, aside, action) => (
    <div className="flex items-end justify-between mb-5 gap-4">
      <h2 className="text-3xl leading-none" style={serif}>{text}</h2>
      {action ? (
        <button onClick={action.onClick} className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.12em] uppercase whitespace-nowrap">{action.label} <ArrowRight size={13} /></button>
      ) : aside ? <span className="text-[11px] tracking-[0.14em] uppercase" style={{ color: C.muted }}>{aside}</span> : null}
    </div>
  );
  const scrollToGrid = () => setTimeout(() => gridRef.current && gridRef.current.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  const pickCategory = (cat) => { setCategoryFilter(cat); scrollToGrid(); };

  const offerPopup = offerOpen && selected ? (
    <div data-offer-popup="" role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }} onClick={() => setOfferOpen(false)}>
      <div className="w-full max-w-md p-5 rounded-2xl" style={{ background: C.bg, border: `1px solid ${C.line}` }} onClick={(e) => e.stopPropagation()}>
        <p className="text-[11px] tracking-[0.18em] uppercase mb-1" style={{ color: C.muted }}>Make an offer</p>
        <p className="text-sm mb-4" style={{ color: C.ink }}>{productTitle(selected)}</p>
        <label className="block mb-3">
          <span className="block text-[11px] mb-1" style={{ color: C.muted }}>Your offer (RM)</span>
          <input data-offer-amount="" type="number" inputMode="decimal" min="1" step="1" value={offerAmt} onChange={(e) => changeOfferAmt(e.target.value, selected)} className="w-full px-3 py-3 text-sm outline-none" style={{ border: `1px solid ${C.line}`, background: C.tile, color: C.ink }} />
        </label>
        <label className="block mb-4">
          <span className="block text-[11px] mb-1" style={{ color: C.muted }}>Message (you can edit it)</span>
          <textarea data-offer-text="" value={offerText} onChange={(e) => setOfferText(e.target.value)} rows={4} maxLength={500} className="w-full px-3 py-2 text-sm outline-none" style={{ border: `1px solid ${C.line}`, background: C.tile, color: C.ink }} />
        </label>
        <a data-offer-send="" href={Number(offerAmt) > 0 && offerText.trim() ? `https://wa.me/${waDigits}?text=${encodeURIComponent(offerText.trim())}` : undefined} target="_blank" rel="noreferrer"
          onClick={(e) => { if (!(Number(offerAmt) > 0 && offerText.trim())) e.preventDefault(); else setOfferOpen(false); }}
          className="block w-full text-center text-[11px] tracking-[0.18em] uppercase py-4" style={{ background: C.ink, color: C.bg, opacity: Number(offerAmt) > 0 ? 1 : 0.4 }}>
          Send on WhatsApp
        </a>
        <button onClick={() => setOfferOpen(false)} className="block w-full text-center text-[11px] tracking-[0.16em] uppercase mt-3" style={{ color: C.muted }}>Cancel</button>
      </div>
    </div>
  ) : null;

  // the deal pieces: on the front page for the ad, and in the Sale tab
  const dealSection = deals.length > 0 ? <DealSection items={deals} price={promo.price} C={C} serif={serif} bagIds={bagIds} canAdd={checkoutOpen} onAdd={addDeal} onOpen={openItem} itemHref={itemPath} Photo={ShopPhoto} /> : null;
  return (
    <div className="min-h-screen w-full" style={{ background: C.bg, color: C.ink, fontFamily: "'Inter', sans-serif", overflowX: "clip" }}>
      {offerPopup}
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=Inter:wght@400;500;600;700&display=swap');
        html,body{background:#0C0C0C}
        .rv-bag::after{content:attr(data-count);position:absolute;top:-8px;right:-8px;min-width:16px;height:16px;padding:0 4px;border-radius:9999px;background:#F2F0EA;color:#0C0C0C;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center}
        .rv-bag[data-count="0"]::after{display:none}
        @media (min-width:640px){.rv-bag::after{display:none}}`}</style>

      {store.announcement && <div className={itemId ? "hidden md:block" : ""}><Marquee text={store.announcement} background="#000000" color="#F2F0EA" /></div>}

      <header className="sticky top-0 z-30 border-b" style={{ borderColor: C.line, background: C.bg }}>
        <div className="max-w-7xl mx-auto px-5 flex flex-wrap items-center">
          <a href={storeBase()} onClick={(e) => { e.preventDefault(); go(""); }} className="order-1 block py-3" style={{ color: "inherit", textDecoration: "none" }}>
            {store.logo ? <img src={store.logo} alt={storeName} className="h-9 object-contain" /> : <span className="text-2xl" style={serif}>@{slug}</span>}
          </a>
          <div className="order-2 ml-auto md:order-3 flex items-center gap-5">
            <button data-nav-search="" aria-label="Search" onClick={() => { if (itemId || page !== "home") go(""); setTimeout(() => { scrollToGrid(); if (searchRef.current) searchRef.current.focus(); }, 120); }}><Search size={18} /></button>
            {(accountsOpen || shopper) && (
              <a data-account-link="" href={shopper ? "#account" : "#login"} aria-label={shopper ? "My Account" : "Login / Sign up"} onClick={(e) => { e.preventDefault(); go(shopper ? "#account" : "#login"); }}
                className="inline-flex items-center gap-2 text-[11px] tracking-[0.12em] uppercase whitespace-nowrap" style={{ color: "inherit", textDecoration: "none" }}>
                <User size={18} /><span className="hidden sm:inline">{shopper ? "My Account" : "Login / Sign up"}</span>
              </a>
            )}
            {checkoutOpen && (
              <a data-bag-link="" href="#bag" aria-label={`Bag, ${bag ? bag.length : 0} items`} onClick={(e) => { e.preventDefault(); go("#bag"); }}
                data-count={bag ? bag.length : 0} className="rv-bag relative inline-flex items-center gap-2 text-[11px] tracking-[0.12em] uppercase whitespace-nowrap" style={{ color: "inherit", textDecoration: "none" }}>
                <ShoppingBag size={18} />
                <span className="hidden sm:inline">Bag ({bag ? bag.length : 0})</span>
              </a>
            )}
          </div>
          <nav className={`${itemId ? "hidden md:flex" : "flex"} order-3 w-full md:order-2 md:w-auto md:flex-1 md:justify-center items-center gap-7 overflow-x-auto pb-3 md:py-0 text-[12px] font-medium tracking-[0.06em] whitespace-nowrap`}>
            {navItems.map((n) => (
              <a key={n.key} href={storeBase() + n.hash} onClick={(e) => { e.preventDefault(); go(n.hash); }}
                style={{ color: n.hot ? C.red : "inherit", textDecoration: "none", paddingBottom: 3, borderBottom: `1px solid ${activeNav === n.key ? (n.hot ? C.red : C.ink) : "transparent"}` }}>{n.label}</a>
            ))}
            {waDigits && <a href={waLink(null)} onClick={() => track("whatsapp", null)} target="_blank" rel="noreferrer" style={{ color: "inherit", textDecoration: "none", paddingBottom: 3, borderBottom: "1px solid transparent" }}>Contact</a>}
          </nav>
        </div>
      </header>

      {state === "loading" && <p className="text-center text-sm py-32" style={{ color: C.muted }}>Loading…</p>}
      {state === "not-found" && <p className="text-center text-sm py-32" style={{ color: C.muted }}>This storefront doesn't exist.</p>}
      {state === "error" && <p className="text-center text-sm py-32" style={{ color: C.muted }}>Something went wrong loading this page.</p>}

      {state === "ready" && !itemId && ["login", "signup", "forgot", "reset", "account", "bag", "checkout", "order"].includes(page) && (
        <ShopperPages page={page} slug={slug} C={C} serif={serif} shopper={shopper} open={accountsOpen} recovery={recovery} note={authNote}
          checkoutOpen={checkoutOpen} bag={bag} onReloadBag={loadBag} onRemoveFromBag={removeFromBag} onQuote={quoteBag} onGuestPlace={placeGuestOrder} onPlaced={orderPlaced} orderId={route.order} guestOrder={!!route.guest}
          onSession={onShopperSession} onSignOut={onShopperSignOut} onRecoveryDone={() => setRecovery(null)} go={go} />
      )}

      {state === "ready" && !itemId && page === "home" && (
        <main>
          {promo && slides.length > 0 && <BannerCarousel slides={slides} target={slideTarget} alt={promo.headline} />}
          {promo && <PromoHero promo={promo} C={C} serif={serif} hasBanner={slides.length > 0} onClick={() => { if (deals.length && !isFiltering && dealRef.current) dealRef.current.scrollIntoView({ behavior: "smooth", block: "start" }); else scrollToGrid(); }} />}
          {promo && !isFiltering && (
            <div ref={dealRef} style={{ scrollMarginTop: 96 }}>
              {dealSection}
            </div>
          )}
          {!promo && <BannerCarousel slides={slides} target={slideTarget} />}
          {!promo && slides.length === 0 && (
            <section className="px-5 py-16 md:py-24 border-b" style={{ borderColor: C.line, background: "linear-gradient(135deg, #1b1b1b, #0c0c0c)" }}>
              <div className="max-w-7xl mx-auto">
                <h1 className="text-5xl md:text-7xl leading-none mb-4" style={serif}>{store.logo ? slug : `@${slug}`}</h1>
                <p className="text-base mb-6 max-w-md" style={{ color: C.muted }}>{store.intro || "Hand-picked second-hand pieces. Once they're gone, they're gone."}</p>
                <button onClick={scrollToGrid} className="inline-flex items-center gap-2 text-[12px] font-semibold tracking-[0.12em] uppercase px-6 py-3.5" style={{ background: C.ink, color: C.bg, borderRadius: 3 }}>Shop now <ArrowRight size={14} /></button>
              </div>
            </section>
          )}

          {hasTags && !isFiltering && (
            <section data-tag-teaser="" className="max-w-7xl mx-auto px-5 pt-8">
              <button onClick={() => go("#tags")} className="w-full flex items-center justify-between gap-4 text-left px-5 py-4" style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 6 }}>
                <span className="min-w-0"><span className="block text-xl leading-none mb-1" style={serif}>What year is your tag?</span><span className="block text-xs" style={{ color: C.muted }}>Search a brand in our Tag Guide and see how its tags changed over the years.</span></span>
                <ArrowRight size={18} className="shrink-0" />
              </button>
            </section>
          )}

          {!isFiltering && categories.length > 1 && (
            <section data-category-strip="" className="max-w-7xl mx-auto px-5 pt-8 pb-12">
              <div className="grid grid-flow-col gap-3 overflow-x-auto pb-1" style={{ gridAutoColumns: "minmax(138px, 1fr)" }}>
                {categories.map((cat) => {
                  const sample = storeItems.find((i) => shopCategoryOf(i) === cat && i.status !== "sold" && i.photos && i.photos[0]) || storeItems.find((i) => shopCategoryOf(i) === cat && i.photos && i.photos[0]);
                  return (
                    <button key={cat} data-shop-category={cat} onClick={() => pickCategory(cat)} aria-label={`Shop ${shopCategoryLabel(cat)}`}
                      className="relative overflow-hidden text-left" style={{ aspectRatio: "1 / 1.05", background: C.tile, border: `1px solid ${C.line}`, borderRadius: 6 }}>
                      {sample && <ShopPhoto src={sample.photos[0]} small eager={!promo} />}
                      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-3 py-2.5" style={{ background: "rgba(12,12,12,0.8)" }}>
                        <span className="text-[11px] font-semibold tracking-[0.1em] uppercase truncate">{shopCategoryLabel(cat)}</span>
                        <ArrowRight size={12} className="shrink-0" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {!isFiltering && (
            <section className="max-w-3xl mx-auto px-6 pb-14 text-center">
              <p className="text-lg sm:text-xl leading-relaxed font-light mb-7">
                {store.intro || "Hand-picked second-hand pieces. Once they're gone, they're gone."}
              </p>
              {waDigits && (
                <a href={waLink(null)} onClick={() => track("whatsapp", null)} target="_blank" rel="noreferrer" className="inline-block text-[11px] font-semibold tracking-[0.16em] uppercase px-7 py-3.5" style={{ border: `1px solid ${C.ink}`, borderRadius: 3 }}>
                  Enquire on WhatsApp
                </a>
              )}
            </section>
          )}

          {!isFiltering && featured.length > 0 && (
            <section className="max-w-7xl mx-auto px-5 pb-14">
              {sectionTitle("Featured drops", null, { label: "View all products", onClick: () => pickCategory("all") })}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-8">{featured.map(renderCard)}</div>
            </section>
          )}

          {!isFiltering && newArrivals.length > 0 && (
            <section className="max-w-7xl mx-auto px-5 pb-14">
              {sectionTitle("New arrivals")}
              <div className="flex gap-4 overflow-x-auto pb-2">
                {newArrivals.map((item, i) => <div key={item.id} className="w-40 sm:w-56 shrink-0">{renderCard(item, promo ? undefined : i)}</div>)}
              </div>
            </section>
          )}

          {!isFiltering && collections.length > 0 && (
            <section className="max-w-7xl mx-auto px-5 pb-14">
              {sectionTitle("Collections", null, { label: "All collections", onClick: () => go("#collections") })}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{collections.slice(0, 6).map(renderCollectionTile)}</div>
            </section>
          )}

          {!isFiltering && (
            <section data-promo-tiles="" className="max-w-7xl mx-auto px-5 pb-14 grid md:grid-cols-2 gap-4">
              {[
                accountsOpen && !shopper
                  ? { title: "Join the community", text: "Create an account to check out faster and track your orders.", cta: "Sign up", on: () => go("#signup"), pic: available[3] }
                  : saleItems.length > 0
                    ? { title: "On sale now", text: `${saleItems.length} piece${saleItems.length === 1 ? "" : "s"} marked down. Once they're gone, they're gone.`, cta: "Shop the sale", on: () => go("#sale"), pic: saleItems[0] }
                    : { title: "Browse everything", text: "Every piece is one of a kind.", cta: "Shop now", on: () => pickCategory("all"), pic: available[3] },
                waDigits
                  ? { title: "Looking for something?", text: "Tell us what you're after and we'll help you find it.", cta: "Message us", href: waLink(null), pic: available[5] }
                  : collections.length > 0 ? { title: "Collections", text: "Curated sets of pieces that go together.", cta: "View collections", on: () => go("#collections"), pic: available[5] } : null,
              ].filter(Boolean).map((t, i) => (
                <div key={i} className="relative overflow-hidden flex flex-col justify-end p-6" style={{ minHeight: 170, background: C.tile, border: `1px solid ${C.line}`, borderRadius: 6 }}>
                  {t.pic && t.pic.photos && t.pic.photos[0] && <ShopPhoto src={t.pic.photos[0]} small style={{ opacity: 0.35 }} />}
                  <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(12,12,12,0.85), rgba(12,12,12,0.25))" }} />
                  <div className="relative">
                    <h3 className="text-3xl leading-none mb-1.5" style={serif}>{t.title}</h3>
                    <p className="text-sm mb-4" style={{ color: "rgba(242,240,234,0.8)" }}>{t.text}</p>
                    {t.href
                      ? <a href={t.href} onClick={() => track("whatsapp", null)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] uppercase px-5 py-3" style={{ background: C.ink, color: C.bg, borderRadius: 3, textDecoration: "none" }}>{t.cta} <ArrowRight size={13} /></a>
                      : <button onClick={t.on} className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] uppercase px-5 py-3" style={{ background: C.ink, color: C.bg, borderRadius: 3 }}>{t.cta} <ArrowRight size={13} /></button>}
                  </div>
                </div>
              ))}
            </section>
          )}

          
          <section ref={gridRef} className="max-w-6xl mx-auto px-5 pb-20" style={{ scrollMarginTop: "124px" }}>
            {sectionTitle("All pieces", `${shown.length} item${shown.length === 1 ? "" : "s"}`)}
            <div className="relative mb-4">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: C.muted }} />
              <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, brand or colour…"
                className="w-full pl-9 pr-3 py-3 text-sm outline-none" style={{ border: `1px solid ${C.line}`, background: C.panel, color: C.ink }} />
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-4">
              {["all", ...categories].map((cat) => {
                const on = categoryFilter === cat;
                return (
                  <button key={cat} onClick={() => setCategoryFilter(cat)} className="shrink-0 text-[11px] font-semibold tracking-[0.1em] uppercase px-3.5 py-2"
                    style={{ border: `1px solid ${on ? C.ink : C.line}`, background: on ? C.ink : "transparent", color: on ? C.bg : C.ink, borderRadius: 3 }}>
                    {cat === "all" ? "All" : shopCategoryLabel(cat)}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
              <button data-filters-toggle="" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-[0.12em] uppercase px-3.5 py-2" style={{ border: `1px solid ${activeFilters ? C.ink : C.line}`, borderRadius: 3 }}>
                <SlidersHorizontal size={14} /> Filters{activeFilters ? ` (${activeFilters})` : ""}
              </button>
              <select data-sort="" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className="text-[11px] tracking-[0.12em] uppercase px-3 py-2 outline-none" style={{ border: `1px solid ${C.line}`, background: C.panel, color: C.ink, borderRadius: 3 }}>
                <option value="newest">Newest</option>
                <option value="price-asc">Price: low to high</option>
                <option value="price-desc">Price: high to low</option>
              </select>
            </div>
            {showFilters && (
              <div data-filters-panel="" className="mb-6 p-4 space-y-5" style={{ border: `1px solid ${C.line}`, background: C.panel, borderRadius: 6 }}>
                {sizeOptions.length > 0 && (
                  <div>
                    <p className="text-[11px] tracking-[0.16em] uppercase mb-2" style={{ color: C.muted }}>Size</p>
                    <div className="flex flex-wrap gap-2">
                      {sizeOptions.map((sz) => {
                        const on = fSizes.includes(sz);
                        return <button key={sz} data-filter-size={sz} aria-pressed={on} onClick={() => setFSizes((cur) => (cur.includes(sz) ? cur.filter((x) => x !== sz) : [...cur, sz]))}
                          className="text-xs font-semibold px-3.5 py-2 min-w-[44px]" style={{ border: `1px solid ${on ? C.ink : C.line}`, background: on ? C.ink : "transparent", color: on ? C.bg : C.ink, borderRadius: 3 }}>{sz}</button>;
                      })}
                    </div>
                  </div>
                )}
                {colourOptions.length > 0 && (
                  <div>
                    <p className="text-[11px] tracking-[0.16em] uppercase mb-2" style={{ color: C.muted }}>Colour</p>
                    <select data-filter-colour="" value={fColour} onChange={(e) => setFColour(e.target.value)} aria-label="Colour" className="w-full text-sm px-3 py-3 outline-none" style={{ border: `1px solid ${C.line}`, background: C.bg, color: C.ink, borderRadius: 3 }}>
                      <option value="">All colours</option>
                      {colourOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                )}
                {brandOptions.length > 0 && (
                  <div>
                    <p className="text-[11px] tracking-[0.16em] uppercase mb-2" style={{ color: C.muted }}>Brand</p>
                    <select data-filter-brand="" value={fBrand} onChange={(e) => setFBrand(e.target.value)} aria-label="Brand" className="w-full text-sm px-3 py-3 outline-none" style={{ border: `1px solid ${C.line}`, background: C.bg, color: C.ink, borderRadius: 3 }}>
                      <option value="">All brands</option>
                      {brandOptions.map((b) => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </div>
                )}
                <div>
                  <p className="text-[11px] tracking-[0.16em] uppercase mb-2" style={{ color: C.muted }}>Price</p>
                  <div className="flex flex-wrap gap-2">
                    {PRICE_BANDS.map((b) => {
                      const on = fPrice === b.id;
                      return <button key={b.id || "any"} data-filter-price={b.id || "any"} aria-pressed={on} onClick={() => setFPrice(b.id)}
                        className="text-xs font-semibold px-3.5 py-2" style={{ border: `1px solid ${on ? C.ink : C.line}`, background: on ? C.ink : "transparent", color: on ? C.bg : C.ink, borderRadius: 3 }}>{b.label}</button>;
                    })}
                  </div>
                </div>
                {activeFilters > 0 && <button data-filters-clear="" onClick={clearFilters} className="text-[11px] font-semibold tracking-[0.12em] uppercase underline">Clear filters</button>}
              </div>
            )}

            {storeItems.length === 0 && <p className="text-center text-sm py-16" style={{ color: C.muted }}>New pieces arriving soon.</p>}
            {storeItems.length > 0 && shown.length === 0 && (
              <div data-no-match="" className="text-center py-16">
                <p className="text-sm mb-4" style={{ color: C.muted }}>No pieces match your search.</p>
                {(activeFilters > 0 || q || categoryFilter !== "all") && <button onClick={() => { clearFilters(); setSearch(""); setCategoryFilter("all"); }} className="text-[11px] font-semibold tracking-[0.14em] uppercase px-5 py-3" style={{ border: `1px solid ${C.ink}`, borderRadius: 3 }}>Clear all</button>}
              </div>
            )}
            {shown.length > 0 && <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-8">{shown.slice(0, visibleCount).map(renderCard)}</div>}
            {shown.length > visibleCount && (
              <div className="mt-8 flex justify-center">
                <button type="button" data-load-more="" onClick={() => setVisibleCount((n) => n + PAGE_SIZE)} className="text-[11px] font-semibold tracking-[0.14em] uppercase px-6 py-3 border" style={{ borderColor: C.ink, color: C.ink, borderRadius: 3 }}>
                  Load more ({shown.length - visibleCount} left)
                </button>
              </div>
            )}
          </section>
        </main>
      )}

      {state === "ready" && itemId && !selected && (
        <main className="max-w-5xl mx-auto px-5 py-8">
          <button onClick={closeItem} className="text-sm mb-6 py-2">← Back to shop</button>
          <p className="text-center text-sm py-24" style={{ color: C.muted }}>This piece is no longer available.</p>
        </main>
      )}
      {state === "ready" && selected && (
        <ProductPage key={selected.id} item={selected} C={C} serif={serif} sale={selSale} reserved={selReserved} inBag={selInBag} bagMsg={bagMsg}
          topBar={promoBar} checkoutOpen={checkoutOpen} waHref={waDigits ? waLink(selected) : ""} shipping={shipping} saved={favIds.has(String(selected.id))} details={specRows}
          related={related} relatedTitle={related.length > 0 && related.every((i) => shopCategoryOf(i) === shopCategoryOf(selected)) ? `More ${shopCategoryLabel(shopCategoryOf(selected))}` : "You may also like"} renderCard={renderCard} copied={copied}
          onBack={closeItem} onAddToBag={() => addToBag(selected)} onViewBag={() => go("#bag")} onSave={() => toggleFav(selected.id)} onOffer={() => openOffer(selected)}
          onWhatsApp={() => track("whatsapp", selected)} onCopyLink={copyLink} onOpenPhotos={(index) => setLightbox({ photos: selectedPhotos, index })} />
      )}

      {state === "ready" && !itemId && page === "sale" && dealSection && (
        <main>
          <div className="max-w-7xl mx-auto px-5 pt-10"><h1 className="text-3xl" style={serif}>Sale</h1></div>
          {dealSection}
          {saleRest.length > 0 && <div className="max-w-7xl mx-auto px-5 pb-12 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-8">{saleRest.map(renderCard)}</div>}
        </main>
      )}
      {state === "ready" && !itemId && page === "sale" && !dealSection && (
        <main className="max-w-6xl mx-auto px-5 py-10">
          <h1 className="text-3xl mb-1" style={serif}>Sale</h1>
          <p className="text-sm mb-8" style={{ color: C.muted }}>
            {saleItems.length > 0 ? `${saleItems.length} piece${saleItems.length === 1 ? "" : "s"} on sale${store.sale ? ` · ${ruleText(store.sale)} storewide` : ""}` : "Nothing on sale right now. Check back soon."}
          </p>
          {saleItems.length > 0 && <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-8">{saleItems.map(renderCard)}</div>}
        </main>
      )}

      {state === "ready" && !itemId && page === "faq" && (
        <main className="max-w-2xl mx-auto px-5 py-10">
          <h1 className="text-3xl mb-6" style={serif}>FAQ</h1>
          {store.faq.length === 0 && <p className="text-sm" style={{ color: C.muted }}>No questions yet.</p>}
          {store.faq.map((f, i) => (
            <div key={i} className="border-b" style={{ borderColor: C.line }}>
              <button onClick={() => setFaqOpen(faqOpen === i ? -1 : i)} aria-expanded={faqOpen === i} className="w-full flex items-center justify-between gap-4 py-4 text-left">
                <span className="text-sm font-medium">{f.q}</span>
                <span aria-hidden="true" className="text-lg leading-none" style={{ color: C.muted }}>{faqOpen === i ? "–" : "+"}</span>
              </button>
              {faqOpen === i && <p className="pb-5 text-sm leading-relaxed" style={{ color: C.muted, whiteSpace: "pre-line" }}>{f.a}</p>}
            </div>
          ))}
          {waDigits && (
            <a href={waLink(null)} onClick={() => track("whatsapp", null)} target="_blank" rel="noreferrer" className="block text-center text-[11px] tracking-[0.18em] uppercase py-4 mt-10" style={{ background: C.ink, color: C.bg }}>
              Still have a question? Message us
            </a>
          )}
        </main>
      )}

      {state === "ready" && !itemId && page === "tags" && (
        <TagGuidePage C={C} serif={serif} tags={tags} loadError={tagsError} onRetry={loadTags} q={tagQ} setQ={setTagQ} decade={tagDecade} setDecade={setTagDecade} sel={route.tag || ""} go={go} items={storeItems} renderCard={renderCard} />
      )}

      {state === "ready" && !itemId && page === "collections" && (
        <main className="max-w-6xl mx-auto px-5 py-10">
          <h1 className="text-3xl mb-6" style={serif}>Collections</h1>
          {collections.length === 0 && <p className="text-sm" style={{ color: C.muted }}>No collections yet.</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{collections.map(renderCollectionTile)}</div>
        </main>
      )}

      {state === "ready" && !itemId && page === "collection" && (
        <main>
          {!activeCollection ? (
            <div className="max-w-3xl mx-auto px-6 py-24 text-center">
              <p className="text-sm mb-4" style={{ color: C.muted }}>This collection isn't available.</p>
              <button onClick={() => go("#collections")} className="text-[11px] tracking-[0.16em] uppercase">← All collections</button>
            </div>
          ) : (
            <>
              {activeCollection.coverUrl && (
                <div className="w-full mx-auto" style={{ maxWidth: 1200 }}>
                  <img src={activeCollection.coverUrl} alt="" className="w-full block object-cover" style={{ aspectRatio: "3 / 2", objectPosition: "center" }} />
                </div>
              )}
              <section className="max-w-3xl mx-auto px-6 py-12 text-center">
                <p className="text-[11px] tracking-[0.2em] uppercase mb-3" style={{ color: C.muted }}>Collection</p>
                <h1 className="text-4xl mb-4" style={serif}>{activeCollection.title}</h1>
                {activeCollection.description && <p className="text-base leading-relaxed" style={{ color: C.muted, whiteSpace: "pre-line" }}>{activeCollection.description}</p>}
              </section>
              <section className="max-w-6xl mx-auto px-5 pb-20">
                {collectionPieces(activeCollection).length === 0
                  ? <p className="text-center text-sm py-12" style={{ color: C.muted }}>No pieces in this collection right now.</p>
                  : <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-8">{collectionPieces(activeCollection).map(renderCard)}</div>}
                <div className="text-center mt-12"><button onClick={() => go("#collections")} className="text-[11px] tracking-[0.16em] uppercase" style={{ color: C.muted }}>← All collections</button></div>
              </section>
            </>
          )}
        </main>
      )}

      {state === "ready" && !["login", "signup", "forgot", "reset", "account", "bag", "checkout", "order"].includes(page) && (
        <section data-feature-row="" className="border-t" style={{ borderColor: C.line }}>
          <div className="max-w-7xl mx-auto px-5 py-8 grid grid-cols-2 md:grid-cols-4 gap-y-6">
            {[
              [Shirt, "Hand-picked", "Chosen piece by piece"],
              [Recycle, "Pre-loved", "Give clothes a longer life"],
              [ShieldCheck, "One of one", "Once it's gone, it's gone"],
              [Truck, "Tracked delivery", "Follow your order"],
            ].map(([Icon, h, t], i) => (
              <div key={h} className="flex items-center gap-3 px-3 md:px-6" style={{ borderLeft: i > 0 ? `1px solid ${C.line}` : "none" }}>
                <Icon size={26} strokeWidth={1.4} className="shrink-0" />
                <div><p className="text-[12px] font-semibold tracking-[0.1em] uppercase">{h}</p><p className="text-xs" style={{ color: C.muted }}>{t}</p></div>
              </div>
            ))}
          </div>
        </section>
      )}

      <footer className="border-t" style={{ borderColor: C.line }}>
        <div className="max-w-7xl mx-auto px-5 py-12 grid gap-10 md:grid-cols-[1.3fr_1fr_1fr_1fr]">
          <div>
            {store.logo ? <img src={store.logo} alt={storeName} className="h-9 object-contain mb-3" /> : <p className="text-3xl mb-3" style={serif}>@{slug}</p>}
            <p className="text-sm max-w-[16rem]" style={{ color: C.muted }}>{store.intro || "Hand-picked second-hand pieces."}</p>
          </div>
          <div>
            <p className="text-[12px] font-semibold tracking-[0.12em] uppercase mb-4">Quick links</p>
            <ul className="space-y-2.5 text-sm" style={{ color: C.muted }}>
              <li><a href={storeBase()} onClick={(e) => { e.preventDefault(); go(""); }} style={{ color: "inherit", textDecoration: "none" }}>Home</a></li>
              {collections.length > 0 && <li><a href="#collections" onClick={(e) => { e.preventDefault(); go("#collections"); }} style={{ color: "inherit", textDecoration: "none" }}>Collections</a></li>}
              <li><a href="#faq" onClick={(e) => { e.preventDefault(); go("#faq"); }} style={{ color: "inherit", textDecoration: "none" }}>FAQ</a></li>
              {waDigits && <li><a href={waLink(null)} onClick={() => track("whatsapp", null)} target="_blank" rel="noreferrer" style={{ color: "inherit", textDecoration: "none" }}>Message us on WhatsApp</a></li>}
            </ul>
          </div>
          <div>
            <p className="text-[12px] font-semibold tracking-[0.12em] uppercase mb-4">Shop categories</p>
            <ul className="space-y-2.5 text-sm" style={{ color: C.muted }}>
              {categories.slice(0, 8).map((cat) => (
                <li key={cat}><button data-footer-category={cat} onClick={() => { if (itemId || page !== "home") go(""); pickCategory(cat); }}>{shopCategoryLabel(cat)}</button></li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[12px] font-semibold tracking-[0.12em] uppercase mb-4">Account</p>
            <ul className="space-y-2.5 text-sm" style={{ color: C.muted }}>
              {(accountsOpen || shopper) && <li><a href={shopper ? "#account" : "#login"} onClick={(e) => { e.preventDefault(); go(shopper ? "#account" : "#login"); }} style={{ color: "inherit", textDecoration: "none" }}>{shopper ? "My orders" : "Log in"}</a></li>}
              {accountsOpen && !shopper && <li><a href="#signup" onClick={(e) => { e.preventDefault(); go("#signup"); }} style={{ color: "inherit", textDecoration: "none" }}>Create an account</a></li>}
            </ul>
          </div>
        </div>
        <div className="border-t" style={{ borderColor: C.line }}>
          <p className="max-w-7xl mx-auto px-5 py-5 text-[11px]" style={{ color: C.muted }}>Powered by Ravuno</p>
        </div>
      </footer>

      {promoBar && (
        <>
          <div aria-hidden="true" className={buyBarOnPhone ? "h-40 md:h-20" : "h-24"} />
          <div data-promo-fixed="" className={`${buyBarOnPhone ? "hidden md:block" : ""} fixed bottom-0 inset-x-0 z-40 px-5 pt-2.5 border-t`} style={{ background: "#141414", borderColor: C.line, paddingBottom: "calc(10px + env(safe-area-inset-bottom, 0px))" }}>
            <div className="max-w-7xl mx-auto">{promoBar}</div>
          </div>
        </>
      )}
      {lightbox && (
        <Lightbox photos={lightbox.photos} index={lightbox.index} onIndexChange={(idx) => { setLightbox((lb) => ({ ...lb, index: idx })); }} onClose={() => setLightbox(null)} />
      )}
    </div>
  );
}

// ---------- storefront analytics: anonymous visit tracking (no names, no contact details) ----------
function getVisitorId() {
  try {
    let id = localStorage.getItem("rvn_vid");
    if (!id) {
      id = (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem("rvn_vid", id);
    }
    return id;
  } catch (e) { return null; }
}

function detectTrafficSource() {
  try {
    const params = new URLSearchParams(window.location.search);
    const tagged = (params.get("src") || params.get("utm_source") || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30);
    if (tagged) return tagged;
    const ua = navigator.userAgent || "";
    if (/Barcelona/i.test(ua)) return "threads"; // Threads' in-app browser
    if (/Instagram/i.test(ua)) return "instagram";
    if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "facebook";
    if (/WhatsApp/i.test(ua)) return "whatsapp";
    if (/TikTok|musical_ly|Bytedance/i.test(ua)) return "tiktok";
    const ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : "";
    if (ref && ref !== window.location.hostname) {
      if (/threads\.(net|com)$/.test(ref)) return "threads";
      if (/instagram\.com$/.test(ref)) return "instagram";
      if (/(facebook|fb)\.com$/.test(ref)) return "facebook";
      if (/(^|\.)google\./.test(ref)) return "google";
      if (/tiktok\.com$/.test(ref)) return "tiktok";
      if (/carousell\./.test(ref)) return "carousell";
      return ref.slice(0, 40);
    }
  } catch (e) { /* fall through to direct */ }
  return "direct";
}

// where this visit came from: remembered for the whole visit, so later events and the order match the first one
function visitSource() {
  try { const s = sessionStorage.getItem("ravuno_source"); if (s) return s; } catch (e) { /* storage blocked: work it out again */ }
  return detectTrafficSource();
}

function detectDevice() {
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

function trackStorefrontEvent(storeUserId, type, item) {
  try {
    fetch(`${REST_URL}/storefront_events`, {
      method: "POST", keepalive: true,
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Prefer: "return=minimal" },
      body: JSON.stringify({
        store_user_id: storeUserId, event_type: type,
        item_id: item ? String(item.id) : null, item_title: item ? productTitle(item).slice(0, 200) : null,
        source: visitSource(), device: detectDevice(), visitor_id: getVisitorId(),
      }),
    }).catch(() => {});
  } catch (e) { /* tracking must never break the page */ }
}
