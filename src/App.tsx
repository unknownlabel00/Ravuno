import React from "react";
import { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Ruler, Plus, Trash2, ChevronRight, ChevronLeft, Package, TrendingUp, Clock, Image as ImageIcon, X, Loader2, Search, Download, Star, Tag, Receipt, ShoppingBag, Percent, DollarSign, Eye, MessageCircle, Users, Link2 } from "lucide-react";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { dealPieces } from "./Promo";
import { SendPaymentButton, paymentText } from "./SendPayment";
import { CodeForm, CodeScreen, TwoStepSettings, pendingFactor } from "./TwoStep";
import { shareReceiptPdf } from "./ReceiptPdf";
import { BulkLinkBar, CostChangesList, PurchaseCosting, PurchasePicker, RealProfitCard } from "./CostTools";
import { CrossListKit, DelistNote, KIT_PLATFORMS, PlatformBadges, PlatformTicks, expectedPlatforms, isListedOn, stillUpOn, withPlatform } from "./CrossListKit";
import { APPAREL_BOTTOM_TYPES, CATEGORY_DEFS, FIT_LABELS, Lightbox, autoFit, fitOf, fitTag, SESSION_KEY, SHOP_CATEGORIES, SMALL_PHOTO_SIZE, SMALL_PHOTO_SUFFIX, SUPABASE_ANON_KEY, SUPABASE_URL, apiRequest, apparelMeasureParts, applySale, authRequest, checkoutIsOpen, computeSuggestedSize, fmtRM, fmtWhen, formatPhone, getApparelSubcategory, getDisplaySize, getFilledAttrLines, isReserved, loadStoredSession, normalizeItemType, normalizePhone, orderLabel, productTitle, rm, rowToCollection, rowToItem, rowToTag, ruleText, saleFor, shippingNote, shopCategoryLabel, shopCategoryOf, shopKey, signInRequest, signOutRequest, tagMatchRank, tagNorm, timeLeft, updatePasswordRequest } from "./shared";

// RAVUNO Vault Ledger tokens — bg: #0B0B0C  surface: #17171A  hairline: #2A2A2F  brass: #C9A567  ivory: #F2F0EA  muted: #8C8A85
// border: #2A2A2F  accent: #C9A567  destructive: #C9695E
const PLATFORMS = [
  { id: "carousell", label: "Carousell" },
  { id: "facebook", label: "Facebook Marketplace" },
  { id: "threads", label: "Threads" },
  { id: "grailed", label: "Grailed" },
  { id: "depop", label: "Depop" },
  { id: "shopee", label: "Shopee" },
];

const MAX_PHOTOS = 10;

const STORAGE_URL = `${SUPABASE_URL}/storage/v1`;

function saveStoredSession(session) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

const recoverPasswordRequest = (email) => authRequest("/recover", { email });

// loads a logo (a picked file or an existing web address) and returns a PNG data URL, with the background made transparent when it can be
async function logoToPng(source, { transparent = true, strength = "normal", maxWidth = 600 } = {}) {
  const src = typeof source === "string" ? (source.startsWith("data:") ? source : source + (source.includes("?") ? "&" : "?") + "cb=" + Date.now()) : await new Promise((res, rej) => { const r = new FileReader(); r.onload = (e) => res(e.target.result); r.onerror = rej; r.readAsDataURL(source); });
  const img = await new Promise((res, rej) => { const i = new Image(); if (typeof source === "string") i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => rej(new Error("Could not load the logo")); i.src = src; });
  const scale = Math.min(1, maxWidth / img.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale)); canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  let result = { ok: false, removed: 0 };
  if (transparent) {
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    result = removeBackground(data.data, canvas.width, canvas.height, LOGO_STRENGTH[strength] || LOGO_STRENGTH.normal);
    if (result.ok) ctx.putImageData(data, 0, 0);
  }
  return { dataUrl: canvas.toDataURL("image/png"), result };
}

async function uploadPhotoToStorage(dataUrl, path, session, cacheSeconds) {
  const blob = await (await fetch(dataUrl)).blob();
  // give up after 30 seconds so a stalled upload can't leave the screen spinning
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  let res;
  try {
    res = await fetch(`${STORAGE_URL}/object/product-photos/${path}`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}`, "Content-Type": blob.type || "image/jpeg", "x-upsert": "true", ...(cacheSeconds ? { "cache-control": `max-age=${cacheSeconds}` } : {}) },
      body: blob,
      signal: ctrl.signal,
    });
  } finally { clearTimeout(timer); }
  if (!res.ok) throw new Error("Photo upload failed");
  return `${STORAGE_URL}/object/public/product-photos/${path}`;
}

function itemToRow(item, userId) {
  return {
    user_id: userId, title: item.title || null, category: item.category || null, item_type: item.itemType || null,
    brand: item.brand || null, condition: item.condition || null, colour: item.colour || null, colour_condition: item.colourCondition || null, remark: item.remark || null, pattern: item.pattern || null,
    cost: item.cost === "" ? null : item.cost, price: item.price === "" ? null : item.price, sku: item.sku || null,
    status: item.status || "listed", attributes: item.attributes || {}, custom_attributes: item.customAttributes || [],
    photos: item.photos || [], added_on: item.addedOn || null, listed_on: item.listedOn || null, sold_on: item.soldOn || null,
    show_on_storefront: item.showOnStorefront ?? false,
    featured: item.featured ?? false,
    sale: item.sale ?? null,
    listed_platforms: item.listedPlatforms || {},
  };
}

// where a sale was made, for the platform breakdown in analytics
const SALE_PLATFORMS = ["Threads", "Carousell", "Depop", "Grailed", "Shopee", "Facebook Marketplace", "Website", "In person", "Other"];

function rowToTxn(row) {
  return { id: row.id, timestamp: row.occurred_at, method: row.method, subtotal: row.subtotal, discount: row.discount, total: row.total, postage: Number(row.postage || 0), lines: row.lines || [], customerId: row.customer_id || null, trackingNo: row.tracking_no || "", shippedAt: row.shipped_at || null, deliveredAt: row.delivered_at || null, courier: row.courier || "", extraPaid: Number(row.extra_paid || 0), postageBy: row.postage_by === "me" ? "me" : "customer", postageCost: row.postage_cost == null ? null : Number(row.postage_cost), platform: row.platform || "" };
}

function txnToRow(txn, userId) {
  return { user_id: userId, occurred_at: txn.timestamp, method: txn.method, subtotal: txn.subtotal, discount: txn.discount, total: txn.total, postage: Number(txn.postage || 0), extra_paid: Number(txn.extraPaid || 0), lines: txn.lines, customer_id: txn.customerId || null, postage_by: txn.postageBy === "me" ? "me" : "customer", platform: txn.platform || null };
}

function describeSkuItems(list) {
  const shown = list.slice(0, 2).map((i) => `${i.sku} (“${productTitle(i)}”${i.status === "sold" ? ", sold" : ""})`).join(", ");
  return list.length > 2 ? `${shown} +${list.length - 2} more` : shown;
}

function rowToCustomer(r) {
  return { id: r.id, name: r.name || "", phone: r.phone, createdAt: r.created_at };
}

function rowToPurchase(row) {
  return {
    id: row.id, cost: row.cost ?? "", place: row.place || "",
    photo: row.photo || "", receiptPhoto: row.receipt_photo || "",
    purchasedOn: row.purchased_on, createdAt: row.created_at,
    pieces: row.pieces ?? "", parcelRm: row.parcel_rm ?? "", forPurchaseId: row.for_purchase_id || null,
  };
}

function purchaseToRow(p, userId) {
  return {
    user_id: userId, cost: p.cost === "" ? null : p.cost, place: p.place || null,
    photo: p.photo || null, receipt_photo: p.receiptPhoto || null,
    purchased_on: p.purchasedOn || new Date().toISOString().slice(0, 10),
    pieces: p.pieces === "" || p.pieces == null ? null : Math.round(Number(p.pieces)) || null,
    parcel_rm: p.parcelRm === "" || p.parcelRm == null ? null : Number(p.parcelRm),
  };
}

// ---------- category architecture ----------
// Product → Category → Item Type → Category-Specific Attributes → Common Selling Fields
const CATEGORY_LIST = [
  { id: "apparel", label: "Apparel" },
  { id: "footwear", label: "Footwear" },
  { id: "bags", label: "Bags" },
  { id: "watches", label: "Watches" },
  { id: "electronics", label: "Electronics" },
  { id: "home", label: "Home & Living" },
  { id: "books", label: "Books" },
  { id: "games", label: "Games & Collectibles" },
  { id: "other", label: "Other" },
];

const CATEGORY_LABELS = Object.fromEntries(CATEGORY_LIST.map((c) => [c.id, c.label]));

// matches a loosely-typed CSV category value (id or label, case-insensitive) to a real category id
function matchCategoryId(raw) {
  const v = (raw || "").trim().toLowerCase();
  const found = CATEGORY_LIST.find((c) => c.id.toLowerCase() === v || c.label.toLowerCase() === v);
  return found ? found.id : "other";
}

const CSV_IMPORT_COLUMNS = ["title", "category", "itemType", "brand", "condition", "colour", "colourCondition", "remark", "cost", "price", "sku"];

// ITEM-TYPES-START
const APPAREL_TOP_TYPES = ["T-Shirt", "Shirt", "Polo", "Hoodie", "Jacket", "Sweatshirt", "Other topwear"];

// CSV import: "T-Shirts", "Hoodie", "Other Clothing" … in the category column mean Apparel + that type; the old category names still work
function resolveImportCategory(rawCategory, rawType) {
  const key = shopKey(rawCategory);
  const type = normalizeItemType(rawType);
  if (key === "sweater" || key === "sweaters") return { category: "apparel", itemType: "Sweatshirt" };
  const plain = CATEGORY_LIST.find((c) => shopKey(c.id) === key || shopKey(c.label) === key);
  if (plain) return { category: plain.id, itemType: type };
  const clothing = SHOP_CATEGORIES.find((c) => c.parent === "apparel" && (shopKey(c.label) === key || (c.types || []).some((t) => shopKey(t) === key || shopKey(t) + "s" === key)));
  if (clothing) return { category: "apparel", itemType: type || (clothing.types || [])[0] || "" };
  return { category: "other", itemType: type };
}

// SKU-LOGIC-START
// "35J" and "35K" share the number 35, which is usually a mix-up; leading zeros are ignored ("035J" is 35)
const skuNumber = (s) => { const m = String(s || "").trim().match(/^0*(\d+)/); return m ? m[1] : ""; };

const skuKey = (s) => { const t = String(s || "").trim(); return t ? (skuNumber(t) ? "n" + skuNumber(t) : "s" + t.toLowerCase()) : ""; };

function findSkuClashes(items, sku, excludeId) {
  const text = String(sku || "").trim().toLowerCase();
  const num = skuNumber(sku);
  if (!text) return { exact: [], sameNumber: [] };
  const others = (items || []).filter((i) => i.id !== excludeId && String(i.sku || "").trim());
  const exact = others.filter((i) => String(i.sku).trim().toLowerCase() === text);
  const sameNumber = num ? others.filter((i) => !exact.includes(i) && skuNumber(i.sku) === num) : [];
  return { exact, sameNumber };
}

// every item whose SKU number (or whole SKU, when it has no number) is also used by another item
function skuDuplicateIds(items) {
  const groups = new Map();
  for (const i of items || []) {
    const k = skuKey(i.sku);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i.id);
  }
  const out = new Set();
  for (const ids of groups.values()) if (ids.length > 1) ids.forEach((id) => out.add(id));
  return out;
}

// the SKU is a number plus an optional letter typed in its own box: 100 + M = "100M"
const splitSku = (s) => { const m = String(s || "").trim().match(/^(\d*)(.*)$/); return { num: m[1], suffix: m[2] }; };

const joinSku = (num, suffix) => String(num || "").replace(/\D/g, "") + String(suffix || "").replace(/\s+/g, "").toUpperCase();

// the next free number: one more than the highest number in use ("49G" and "102" both count)
function nextSkuNumber(items) {
  let max = 0;
  for (const i of items || []) { const n = Number(skuNumber(i.sku)); if (n > max) max = n; }
  return max + 1;
}

// TAG-SEED-START
// Starter guide. Text only (no third-party images). Dates are estimates compiled from public vintage-label references; always shown as "estimated".
const TAG_SEED = (() => {
  const E = (start, end, label, clue) => ({ start, end, label, clue });
  const B = (brand, founded, origin, foundOn, about, eras, aliases = []) => ({ brand, founded, origin, foundOn, about, eras, aliases });
  return [
    B("Hanes", "1901", "Winston-Salem, North Carolina, USA", ["T-shirts", "Sweatshirts", "Undershirts", "Underwear"],
      "One of America's biggest basics makers. Its Beefy-T heavy cotton tee is the one most thrifters meet, and it is a favourite blank for 80s and 90s prints.",
      [E(1940, 1949, "1940s", "Small woven tags in yellow and orange, often underwear-style wording such as 'Winter Sets'."),
       E(1950, 1959, "1950s", "Red-and-white woven 'Hanes' tag saying 'T-Shirt' and 'fully combed'. 'Wind Shield' tags also turn up."),
       E(1960, 1969, "1960s", "'Hanes Sportswear' and 'Hanes Sport' labels. Cotton-nylon blends start appearing."),
       E(1970, 1979, "1970s", "Simple printed or woven tags with the Hanes wordmark and the size in a circle or box. Made in USA."),
       E(1980, 1988, "1980s", "Bold red or blue 'Hanes' lettering with Beefy-T, Poly Cotton or Fifty-Fifty strips. Made in USA."),
       E(1989, 1992, "1989-1992", "Blue-and-red oval 'H' logo. Fifty-Fifty (1989), 100% cotton (1990), Ultraweight (1991), Beefy-T (1992). Some sewn in Jamaica."),
       E(1993, 1997, "1993-1997", "Red boxed 'H' logo. Beefy-T and Heavyweight (50/50 too) with multi-language care text on the back panel.")],
      ["hanes beefy", "beefy t"]),
    B("Fruit of the Loom", "1851", "Rhode Island, USA", ["T-shirts", "Sweatshirts", "Underwear", "Socks"],
      "A classic American basics label. Its fruit-cluster logo changed many times, so it is a good brand for narrowing down an era from the tag alone.",
      [E(1930, 1949, "1930s-1940s", "Early woven fruit-cluster labels, sometimes co-branded."),
       E(1950, 1959, "1950s", "'Fruit of the Loom' wording with 'Reg. U.S. Pat. Off.' and 'Sanforized'."),
       E(1960, 1979, "1960s-1970s", "Detailed fruit cluster on a woven label, 'All cotton' and 'Made in USA'. Care text (machine wash, tumble dry) shows up."),
       E(1980, 1989, "1980s", "Smaller printed or woven fruit tags, 'Golden Blend', 50/50 lines. Sizes written like 'L 42-44'."),
       E(1990, 1999, "1990s", "Cleaner logo. 'Heavy Cotton' lines start toward the end of the decade."),
       E(2000, 2009, "2000s", "'Heavy Cotton', 'Heavy HD' and 'Best' product lines on newer-looking tags.")],
      ["fotl", "fruit of loom"]),
    B("Healthknit", "", "USA", ["T-shirts", "Underwear"],
      "A mid-century American knitwear label, mostly seen on plain cotton tees. Most vintage tags you will find are from the 1950s to the 80s.",
      [E(1950, 1959, "1950s", "Yellow or orange woven tag with red 'Healthknit' lettering and the size range in brackets, like (42-44)."),
       E(1960, 1969, "1960s", "Cream tag with dark red lettering, 'All Cotton'."),
       E(1970, 1979, "1970s", "Small white tag, '100% Cotton', sizing in brackets."),
       E(1970, 1989, "1970s-1980s", "Red or blue printed tags with care text and a 'WPL' number. 50/50 cotton-polyester, Made in USA."),
       E(1990, 1999, "1990s", "Mountain-style logo on a small tag.")]),
    B("Screen Stars", "", "USA", ["T-shirts"],
      "A blank-tee brand used for band, sports and souvenir prints. It was later sold under Fruit of the Loom, which shows on the late-90s tag.",
      [E(1965, 1969, "Late 1960s", "Plain tag with the size and '100% cotton'. Very little branding."),
       E(1970, 1979, "1970s", "Boxed text tags with the size and 'Made in USA'."),
       E(1980, 1989, "1980s", "Boxed 'Screen Stars' logo. Super Screen Stars and Heavy Screen Stars lines in orange, blue and cream tags."),
       E(1990, 1996, "1990s", "Black 'Screen Stars Best' tag, 'Made in USA' or 'Styled in USA'."),
       E(1996, 1999, "Late 1990s", "'Screen Stars by Fruit of the Loom', Value Weight T, curved arc of stars.")]),
    B("Giant", "", "USA", ["T-shirts"],
      "A blank tag used for 90s licensed prints such as bands, cartoons, wrestling and movies. Look for the white lettering with a red figure inside the G.",
      [E(1990, 1999, "1990s (approx.)", "Often co-branded 'by Anvil', 'by Tee Jays' or 'by Tultex', or 'A Time Warner Company'. Made in USA, some assembled in Mexico or sewn in Jamaica. A print copyright line such as '1997 ©' on the shirt helps pin the year.")],
      ["tultex", "anvil", "tee jays"]),
    B("Gildan", "1984", "Montreal, Canada", ["T-shirts", "Sweatshirts", "Hoodies"],
      "A Canadian blanks maker. Gildan tags appear on loads of 90s and 2000s band, event and souvenir tees, so the tag is useful for dating a print.",
      [E(1995, 1996, "1995-1996", "'Gildan Heavy Weight Pre-Shrunk'. USA-made in 1995, assembled in Mexico by 1996."),
       E(1997, 1999, "1997-1999", "'Ultra Cotton' and 'Heavy Weight Cotton' with 'Activewear' under the logo. Assembled abroad from Canadian components."),
       E(2000, 2002, "2000-2002", "White tag, red 'Heavy Weight Cotton', 'Activewear' and tiny multi-language care text.")]),
    B("Levi's", "1853", "San Francisco, California, USA", ["Jeans", "Denim jackets", "T-shirts", "Workwear"],
      "The original blue jeans brand, with riveted denim from 1873. It also made tees, shirts and casual wear, and its tags changed a lot by decade.",
      [E(1930, 1949, "1930s-1940s", "Early 'Levi Strauss Sportswear' and Cravenette-style woven labels."),
       E(1950, 1959, "1950s", "Small red-and-white 'LEVI'S' tags, Western and 'Denim Family' labels."),
       E(1960, 1969, "1960s", "Red 'LEVI'S' woven tag, 'Levi Strauss & Co. San Francisco'. 'Casuals' line."),
       E(1970, 1979, "1970s", "Red logo on white, 'Panatela' gingham tag, 'Sta-Prest' (never needs ironing)."),
       E(1980, 1989, "1980s", "Red, white and blue stripe tag, 'Levi Strauss & Co. Cal USA Since 1850', 50/50 cotton-Dacron. Sizes like W34 L34. A special 1980 Olympic Games tag exists.")],
      ["levis", "levi strauss", "levi"]),
    B("Adidas", "1949", "Herzogenaurach, West Germany", ["T-shirts", "Track jackets", "Shorts", "Sneakers", "Football shirts"],
      "Founded by Adi Dassler. The trefoil logo era is the most collected, so its tags are worth learning to read.",
      [E(1960, 1979, "1960s-1970s", "Blue 'adidas' with an early trefoil. 'Made in West Germany' and 'Die Marke mit den 3 Streifen'."),
       E(1970, 1989, "1970s-1980s", "Trefoil on tag, often 'Made in USA' or 'Produced by Descente under Adidas licence' (Japan)."),
       E(1980, 1999, "1980s-1990s", "Trefoil with flag-style size charts (D, GB, F, USA...) and 'See reverse'."),
       E(1990, 1999, "1990s", "Large trefoil on the tag. Made in places such as Peru."),
       E(2000, 2005, "Early 2000s", "Blue 'Equipment'-style logo with flag size panels.")],
      ["adidas originals", "trefoil"]),
    B("Nike", "1964", "Beaverton, Oregon, USA", ["T-shirts", "Sweatshirts", "Jackets", "Shorts", "Sneakers"],
      "Started as Blue Ribbon Sports and was renamed Nike in 1971. Its Made in USA tags before the 90s are the ones thrifters chase.",
      [E(1977, 1983, "1977-1983", "'Nike-T' pinwheel tag and orange swoosh 'Sportswear' tags. Made in USA."),
       E(1984, 1987, "1984-1987", "Navy tags with a grey swoosh, men's sizes in inches such as 41-43."),
       E(1987, 1994, "1987-1994", "White tag with a red swoosh, or grey/red boxed versions. Made in USA early on."),
       E(1990, 1999, "1990s", "Small white tag with red swoosh. Made in Thailand and similar, multi-language sizes.")],
      ["nike sportswear", "swoosh"]),
    B("Puma", "1948", "Herzogenaurach, West Germany", ["T-shirts", "Track tops", "Shorts", "Sneakers"],
      "Founded by Rudolf Dassler, brother of Adi (Adidas). Its early 'macht's mit Qualität' tag line is a good clue for older pieces.",
      [E(1960, 1969, "1960s", "'macht's mit Qualität' wording and the jumping cat on a square tag."),
       E(1970, 1979, "1970s", "Large cat graphics, sometimes co-labels. Numeric sizes like 42."),
       E(1980, 1989, "1980s", "Small tags with fibre content in many languages. Made in places such as Singapore."),
       E(1980, 1999, "1980s-1990s", "Green or white tag with cat, 'Made in Thailand/Philippines', flag size charts."),
       E(2010, 2026, "Recent", "Plain modern black or red tags, puma.com.")]),
    B("Champion", "1919", "Rochester, New York, USA", ["Sweatshirts", "Hoodies", "T-shirts", "Sportswear"],
      "Started as Knickerbocker Knitting Company. It invented Reverse Weave in 1938, so a Reverse Weave tag is a big clue on sweatshirts and hoodies.",
      [E(1940, 1949, "1940s", "'Champion Knitwear Co., Inc. Rochester, N.Y.' on small tags."),
       E(1950, 1959, "1950s", "Blue-and-red 'Champion' with the running-man logo, 'Processed Sportswear'."),
       E(1960, 1969, "1960s", "Printed red and blue tags, 'Champion Products Inc.', chest sizes like 38-40."),
       E(1970, 1979, "1970s", "Block 'C' logo in blue or red, bold small/large sizes, 100% cotton."),
       E(1980, 1989, "1980s", "Cream or white tag with the script 'C' and written size."),
       E(1960, 1969, "Reverse Weave 1960s", "'Reverse Weave' with 'Expansion Gusset' wording."),
       E(1970, 1979, "Reverse Weave 1970s", "'Warmup' text, 'Champion Products Inc.', 50/50 blends, red, blue or green print."),
       E(1980, 1999, "Reverse Weave 1980s-1990s", "Script 'C' with 'Reverse Weave', fibre content, Made in USA.")],
      ["reverse weave"]),
    B("Patagonia", "1973", "Ventura, California, USA", ["Fleece", "Jackets", "T-shirts", "Shorts"],
      "Outdoor brand founded by Yvon Chouinard. The skyline label on its tags shows the Fitz Roy mountains.",
      [E(1970, 1979, "1970s", "Mountain skyline label with big 'patagonia' lettering."),
       E(1980, 1989, "1980s", "Cleaner skyline with serif lettering."),
       E(1992, 1996, "1992-1996", "Colourful sunset and wave designs, a mix of bold colour tags."),
       E(2006, 2006, "2006", "Blue skyline tag, modern woven label.")]),
    B("Russell Athletic", "1902", "Alexander City, Alabama, USA", ["Sweatshirts", "T-shirts", "Team sportswear"],
      "A big name in American team and sweatshirt wear. Its tags show the boxed 'R' logo through the decades.",
      [E(1950, 1959, "1950s", "'Quality Products by Russell' on simple tags."),
       E(1960, 1969, "1960s", "'Russell' with combed cotton, chest sizes like 42-44."),
       E(1970, 1979, "1970s", "Boxed 'R' logo, 'Russell Athletic' and 'Sportswear'."),
       E(1980, 1999, "1980s-1990s", "Red/blue 'R' with eagle-style graphic, 'Made in USA'.")],
      ["russell"]),
    B("Stüssy", "1980", "Laguna Beach, California, USA", ["T-shirts", "Hoodies", "Caps", "Shorts"],
      "Shawn Stussy's surf and street label. The scrawled signature is the main identifier, and the tags show its age.",
      [E(1980, 1989, "1980s", "Hand-scrawled 'Stüssy' signature on a black woven tag."),
       E(1990, 1999, "1990s", "Boxed tags, 'Made in USA', size written in words (Medium)."),
       E(1990, 2009, "1990s-2000s", "Black tag with white signature, size in brackets, 'Stüssy Capz' on caps."),
       E(2000, 2009, "2000s", "Red size letter, 'Assembled in Mexico of US components'.")],
      ["stussy"]),
    B("Lacoste", "1933", "France", ["Polo shirts", "Sweaters", "Jackets"],
      "Founded by tennis star René Lacoste. In the US, licensed tags like Izod Lacoste and Haymaker Lacoste dominate older polos.",
      [E(1960, 1969, "1960s", "'Chemise Lacoste' with a big crocodile. US licensee labels such as Izod, Haymaker and David Crystal."),
       E(1970, 1979, "1970s", "Izod Lacoste oval or boxed tags with the croc. Made in USA."),
       E(1980, 1989, "1980s", "Plain 'Lacoste' woven tag with croc, or the pink 'Chemise Lacoste' French tag."),
       E(1980, 1999, "1980s-1990s", "Green oval 'Izod Lacoste' with the croc."),
       E(2000, 2014, "2000s-2014", "'Sport' tag, numeric sizing, then a clean white tag by 2014.")],
      ["izod", "izod lacoste"]),
    B("New Balance", "1906", "Boston, Massachusetts, USA", ["Sneakers", "T-shirts", "Sweatshirts"],
      "Started as an arch-support maker. Its Made in USA era is the most collected.",
      [E(1960, 1969, "1960s", "Black tag with the 'N B' logo."),
       E(1980, 1989, "1980s", "'Boston, Mass' and Made in USA, with the large N."),
       E(1990, 1999, "1990s", "Oval 'new balance' with a red N. Made in Taiwan R.O.C. on some."),
       E(2008, 2010, "2008-2010", "Modern 'Boston USA' or 'Made in China' labels.")],
      ["nb"]),
    B("BVD", "1876", "New York, USA", ["Undershirts", "T-shirts", "Underwear"],
      "Founded as Bradley, Voorhees & Day. A long-running American underwear and tee label.",
      [E(1940, 1959, "1940s-1950s", "'B.V.D. Brand' tags, often with a number in a diamond or circle."),
       E(1950, 1969, "1950s-1960s", "Boxed red-and-white 'B.V.D.' tags, chest sizes like 46-48."),
       E(1970, 1979, "1970s", "Bold blocky 'BVD' logo, cotton-polyester blends."),
       E(1980, 1999, "1980s-1990s", "Italic 'BVD' wordmark. 'Premium' and Made in USA by the 90s.")],
      ["b.v.d."]),
    B("Lee", "1889", "Salina, Kansas, USA", ["Jeans", "Chore jackets", "Workwear", "Twill pants"],
      "A workwear and denim maker. Its 'Union Made' tags and 'Sanforized' wording date the older pieces.",
      [E(1930, 1949, "1930s-1940s", "Triangle or boxed 'Lee' woven tag, 'Union Made', 'Sanforized'. Sizes printed big, like 38 or 31."),
       E(1950, 1959, "1950s", "'Jelt Denim', lot numbers like 91-J, cream or black woven labels."),
       E(1960, 1969, "1960s", "Blue-on-white 'Lee' with Sanforized, 'Chetopa Twill' on workwear."),
       E(1970, 1979, "1970s", "'Lee-Prest' and 'Permanent Press' tags, black with orange or white lettering.")]),
    B("Big Mac", "", "USA (J.C. Penney's own brand)", ["Workwear shirts", "Jeans", "Overalls"],
      "J.C. Penney's house workwear brand. The tags often carry both 'Big Mac' and 'Penney's'.",
      [E(1940, 1949, "1940s", "'Super Big Mac', 'J.C. Penney Co.', Sanforized."),
       E(1950, 1969, "1950s-1960s", "'Big Mac' with 'Sanforized' and 'Penney's' on red, white or orange tags."),
       E(1970, 1979, "1970s", "'Big Mac' with 'JCPenney', plain size text.")],
      ["bigmac"]),
    B("Carhartt", "1889", "Detroit, Michigan, USA", ["Workwear", "Jackets", "Bibs", "T-shirts"],
      "Hamilton Carhartt's workwear company. Its red heart-shaped 'Union Made' tags are the classic vintage identifier.",
      [E(1920, 1939, "1920s-1930s", "Red heart-shaped woven 'Carhartt Union Made' label."),
       E(1940, 1959, "1940s-1950s", "Red and cream woven labels with 'Sanforized' and 'All cotton'."),
       E(1960, 1969, "1960s", "'Carhartt Heavy' variations."),
       E(1970, 1979, "1970s", "Block 'C' logo tag, then the brown 'c' square tag.")]),
    B("Wrangler", "1947", "Greensboro, North Carolina, USA", ["Jeans", "Western shirts", "Jackets"],
      "Created by Blue Bell as a Western denim line. Its woven tags with the Blue Bell mark are easy to place by colour.",
      [E(1950, 1959, "1950s", "'Authentic Western Jacket' tag, Blue Bell logo, 'Sanforized'."),
       E(1960, 1969, "1960s", "Beige woven 'Wrangler' script, Blue Bell mark, 'Sanforized'."),
       E(1970, 1979, "1970s", "Black woven tag with gold lettering, 'Made in USA'."),
       E(1980, 1989, "1980s", "Black wedge tags or white 'no-fault denims' tags.")]),
    B("Woolrich", "1830", "Woolrich, Pennsylvania, USA", ["Outerwear", "Wool shirts", "Hunting coats", "Blankets"],
      "One of America's oldest outdoor clothing makers. The sheep logo and 'Woolrich Woolen Mills' are the key tag clues.",
      [E(1930, 1939, "1930s", "Black woven tag with a sheep and 'Woolrich Woolen Mills Woolrich PA'."),
       E(1940, 1969, "1940s-1960s", "The same sheep tag, some with an ® mark."),
       E(1965, 1969, "Late 1960s", "White or black tag, 'Woolrich Est. 1830', 'Made in USA'."),
       E(2000, 2026, "Modern", "'Classic' and 'The Original Outdoor Clothing Company' tags.")]),
    B("J.C. Penney", "1902", "Kemmerer, Wyoming, USA", ["Workwear", "Shirts", "House brands"],
      "A department store with its own labels such as Towncraft, Penney's and Big Mac. Good for decoding the house tags you see on older shirts.",
      [E(1920, 1929, "1920s", "'J.C. Penney Co.' woven tags, 'A nation-wide institution'."),
       E(1950, 1959, "1950s", "'Penney's' and 'Towncraft' labels, 'Sanforized', some 'Made in Japan' rayon."),
       E(1960, 1969, "1960s", "'Towncraft Penn-Prest', 'Penney's International Imports'."),
       E(1970, 1979, "1970s", "'JCPenney Fashions' wedge tags.")],
      ["jcpenney", "jc penney", "penneys", "towncraft"]),
    B("Ralph Lauren", "1967", "New York, USA", ["Polo shirts", "Shirts", "Jackets", "Knitwear", "Bags"],
      "Started with ties in 1967. The polo-player logo and the many sub-lines such as Chaps, Country and Western are the main clues.",
      [E(1970, 1979, "1970s", "Black or navy 'Ralph Lauren' tag with the polo player, Made in USA."),
       E(1980, 1989, "1980s", "'Polo Western', 'Polo' and 'Chaps' lines. Bright colour tags."),
       E(1990, 1999, "1990s", "'Ralph Lauren Country' and 'Western' labels."),
       E(2000, 2009, "2000s", "'Lauren Ralph Lauren' lettering.")],
      ["polo", "polo ralph lauren", "polo rl", "chaps"]),
    B("Calvin Klein", "1968", "New York, USA", ["Jeans", "T-shirts", "Underwear", "Coats"],
      "Known for minimalist wordmarks. The tag style tells you the decade: boxed in the 70s, flat and plain later.",
      [E(1970, 1979, "1970s", "Boxed 'CALVIN KLEIN' on black or grey. Early silk tags 'Made in British Crown Colony'."),
       E(1980, 1989, "1980s", "Thin 'Calvin Klein' lettering, 'Classics' line."),
       E(1990, 1999, "1990s", "Plain 'Calvin Klein', 'Collection' label. Made in USA of imported fabric."),
       E(2000, 2009, "2000s", "'Calvin Klein Jeans' with the CK mark.")],
      ["ck"]),
    B("Bullock's Wilshire", "1907 (store); Wilshire 1929", "Los Angeles, California, USA", ["Department-store clothing", "Sportswear", "Suits"],
      "A well-known Los Angeles department store with its own labels. Older pieces are usually sportswear and tailored clothes.",
      [E(1930, 1939, "1930s", "'Bullock's Wilshire' gold or green woven tags."),
       E(1940, 1949, "1940s", "Yellow or gold woven tag with 'Sportswear'."),
       E(1950, 1969, "1950s-1960s", "Script or block 'Bullock's Wilshire' on cream tags."),
       E(1970, 1989, "1970s-1980s", "Black-on-white boxed 'Bullock's Wilshire'.")],
      ["bullocks"]),
    B("Bally", "1851", "Schönenwerd, Switzerland", ["Shoes", "Bags", "Belts", "Clothing"],
      "A Swiss luxury label best known for leather goods. Gold stamped logos are the common identifier.",
      [E(1920, 1939, "1920s-1930s", "Gold-stamped or script labels."),
       E(1955, 1969, "Late 1950s-1960s", "'Couture by Bally of Switzerland', gold block 'BALLY'."),
       E(1970, 1979, "1970s", "'Bally Suisse' gold foil. 'Made in Italy' by the late 70s.")]),
    B("Banana Republic", "1978", "San Francisco, California, USA", ["Safari shirts", "Khakis", "Jackets", "T-shirts"],
      "Started as a travel and safari clothing company. The early Safari tags are the collectable ones.",
      [E(1978, 1988, "Until 1988", "Round or oval 'Banana Republic' label in red and green, safari styling."),
       E(1985, 1989, "Late 1980s", "Brown 'Travel & Safari Clothing' tags."),
       E(1990, 1994, "Early 1990s", "'Safari & Travel Clothing Co.' lettering."),
       E(1995, 2004, "1995-2004", "Simple black or white 'Banana Republic' tags. Three dots on some from 2004.")],
      ["br"]),
    B("McGregor", "", "USA", ["Sweaters", "Jackets", "Shirts", "Sportswear"],
      "An American sportswear label with a distinctive zigzag border on its woven tags. Common on 50s and 60s jackets and knitwear.",
      [E(1945, 1959, "Late 1940s-1950s", "Red, green and cream zigzag-border woven tags. 'Shagline' and 'Brolly' labels."),
       E(1960, 1969, "1960s", "Zigzag border with 'Washable', 'Galey & Lord' fabric, 'Modern Wash-Wear Cottons'.")]),
    B("Geoffrey Beene", "1962", "New York, USA", ["Womenswear", "Menswear", "Suits", "Shirts"],
      "An American designer known for clean tailoring. Many sub-labels exist.",
      [E(1960, 1969, "1960s", "Plain 'Geoffrey Beene' on black or white ribbon."),
       E(1970, 1979, "1970s", "'Beene Bag', 'Beene Bazaar' and 'Boutique' labels."),
       E(1980, 1989, "1980s", "'For Swirl', 'Gallant', and 'Beenebag' repeating text."),
       E(1990, 1999, "1990s", "'Mr. Beene' and 'Geoffrey Beene Sport' script.")]),
    B("Bill Blass", "1970", "New York, USA", ["Womenswear", "Menswear", "Suits", "Jeans"],
      "A New York designer. He designed for Maurice Rentner before launching his own label.",
      [E(1960, 1969, "1960s", "'Bill Blass for Maurice Rentner' script."),
       E(1970, 1979, "1970s", "Thin condensed 'Bill Blass'. Made in USA."),
       E(1980, 1989, "1980s", "'blassport', 'Collection' and 'Dress' labels."),
       E(1990, 1999, "1990s", "'Bill Blass Jeans' and red-boxed labels.")]),
    B("Jantzen", "1910", "Portland, Oregon, USA", ["Swimwear", "Sweaters", "Sportswear"],
      "Started as Portland Knitting Company and became Jantzen in 1918. The red diving girl logo is the identifier.",
      [E(1920, 1929, "1920s", "Red diving girl on black label, 'Portland Oregon', 'Swimming Suit'."),
       E(1930, 1939, "1930s", "Diving girl, Made in USA. Licence labels from England, Canada and Australia."),
       E(1940, 1949, "1940s", "Script 'Jantzen' with the diving girl, 'Sun Clothes'."),
       E(1950, 1959, "1950s", "Coloured script labels, 'Wool Boucle Originals'.")]),
    B("White Stag", "1907 (as Hirsch-Weis)", "Portland, Oregon, USA", ["Skiwear", "Sportswear", "Jackets"],
      "Began as Hirsch-Weis. The leaping stag logo is the thing to look for.",
      [E(1929, 1929, "1929", "'Hirsch-Weis' tag."),
       E(1930, 1949, "1930s-1940s", "'White Stag Ski Togs' tags."),
       E(1950, 1959, "1950s", "Red or blue leaping-stag script labels."),
       E(1960, 1969, "1960s", "'White Stag Jrs.' and other line names."),
       E(1970, 1979, "1970s", "'Stagwhites' labels."),
       E(2000, 2010, "2000s", "Modern 'WHITE STAG' with the leaping stag mark.")]),
    B("Givenchy", "1952", "Paris, France", ["Dresses", "Shirts", "Ties", "Knitwear", "Bags"],
      "Founded by Hubert de Givenchy. Many sub-lines over the years, which makes tags useful for dating.",
      [E(1950, 1959, "1950s", "'Hubert de Givenchy' lettering, with licence names like Kay Windsor."),
       E(1960, 1969, "1960s", "Woven block 'Givenchy Paris', 'Made in France' on the edge."),
       E(1970, 1979, "1970s", "'Nouvelle Boutique', 'Gentleman', 'Givenchy Sport' labels."),
       E(1980, 1999, "1980s-1990s", "'Givenchy V', 'Givenchy 5', 'Life', 'Couture' and Boutique lines.")]),
    B("Louis Féraud", "1955", "Paris, France", ["Dresses", "Womenswear", "Suits"],
      "A Paris fashion house. Tags often say 'Paris' and sometimes name a licensed maker.",
      [E(1960, 1969, "1960s", "'Louis Féraud Paris' labels, some 'at Rembrandt' or made in England."),
       E(1970, 1979, "1970s", "'Dessiné par Louis Féraud Paris' on cream or green labels."),
       E(1985, 1999, "Late 1980s-1990s", "Dark label with 'Louis Féraud', multi-country sizes.")],
      ["feraud", "louis feraud"]),
    B("Christian Dior", "1946", "Paris, France", ["Dresses", "Shirts", "Ties", "Scarves", "Bags"],
      "Founded in 1946. It has a long list of licensed lines, and each has its own tag style.",
      [E(1950, 1959, "1950s", "'Christian Dior Paris', New York and London labels, 'Original'."),
       E(1960, 1969, "1960s", "'Miss Dior', 'Christian Dior Furs', 'Boutique', 'Monsieur' labels."),
       E(1970, 1979, "1970s", "Licensed labels such as Chapeaux, Monsieur, Boutique, Lingerie."),
       E(1980, 1999, "1980s-1990s", "Clean serif lettering on white or grey satin, 'Haute Couture', 'Mademoiselle Dior' mid-90s.")],
      ["dior", "miss dior"]),
    B("Chanel", "1910", "Paris, France", ["Clothing", "Bags", "Jewellery"],
      "Started as a millinery shop in 1910. Early tags are script, later ones are block caps.",
      [E(1920, 1939, "1920s-1930s", "Script 'Gabrielle Chanel' and 'Adaptation Chanel' labels."),
       E(1960, 1979, "1960s-1970s", "Block capital 'CHANEL' on woven labels, sometimes on red."),
       E(1980, 1989, "1980s", "'CHANEL Boutique' with the double-C mark."),
       E(2000, 2003, "2000s", "Cleaner modern 'CHANEL' with double-C.")]),
    B("Burberry", "1856", "London, England", ["Trench coats", "Scarves", "Shirts", "Bags"],
      "Founded by Thomas Burberry. The plural 'Burberrys' on the tag points to an older piece.",
      [E(1930, 1959, "1930s-1950s", "Black or blue tag with the equestrian knight and 'Burberrys'."),
       E(1960, 1979, "1960s-1970s", "'Burberrys' with knight on navy or white, 'Made in England'."),
       E(1980, 1999, "1980s-1990s", "'Burberrys of London' boxed or plain tags, sometimes 'London - New York - Paris'."),
       E(2000, 2006, "2000s", "'Burberry London' singular, blue or cream tags.")],
      ["burberrys"]),
    B("Versace", "1978", "Milan, Italy", ["Shirts", "Jackets", "Dresses", "Jeans"],
      "Founded by Gianni Versace. Greek-key border tags are a signature of the 80s and 90s.",
      [E(1970, 1979, "1970s", "'Gianni Versace' script with 'Made in Italy'."),
       E(1980, 1989, "1980s", "Boxed Greek-key border 'GIANNI VERSACE'."),
       E(1990, 1999, "1990s", "'Versace Couture' and Medusa-head tags."),
       E(2000, 2003, "2000s", "'Gianni Versace' and 'Versus' lines.")],
      ["gianni versace", "versus"]),
    B("Yves Saint Laurent", "1961", "Paris, France", ["Dresses", "Blazers", "Scarves", "Knitwear"],
      "Rive Gauche, its ready-to-wear line, started in 1966.",
      [E(1960, 1969, "1960s", "'Yves Saint Laurent Paris' lettering."),
       E(1965, 1979, "Late 1960s-1970s", "'Saint Laurent Rive Gauche' with the red square."),
       E(1980, 1989, "1980s", "'Variation', 'Rive Gauche' and 'Sportswear' labels."),
       E(1990, 2005, "1990s-2005", "'Rive Gauche', 'Encore' lines.")],
      ["ysl", "saint laurent"]),
    B("Guy Laroche", "1957", "Paris, France", ["Womenswear", "Shirts", "Ties"],
      "A Paris couturier with many licensed lines.",
      [E(1965, 1969, "Mid 1960s", "'Modèle Guy Laroche' boxed labels."),
       E(1975, 1979, "Late 1970s", "'Diffusion Paris' pink and white tags."),
       E(1980, 1989, "1980s", "'Boutique' and 'Jeans' lines."),
       E(1990, 1993, "Early 1990s", "'Diffusion Paris' labels.")]),
    B("Courrèges", "1961", "Paris, France", ["Dresses", "Knitwear", "Jackets"],
      "Futuristic 60s fashion by André Courrèges. The AC logo is on tags from late in the decade.",
      [E(1967, 1969, "1960s", "'Courrèges Paris' wording, sometimes boxed."),
       E(1970, 1979, "1970s", "'Hyperbole' and 'Couture Future' lines with the AC logo and a circled letter size."),
       E(1980, 1989, "1980s", "Circled A or C size letters, 'Made in France'.")],
      ["courreges"]),
    B("Oscar de la Renta", "1965", "New York, USA", ["Dresses", "Womenswear", "Knitwear"],
      "A New York designer known for eveningwear.",
      [E(1965, 1969, "1960s", "'Oscar de la Renta for Jane Derby'."),
       E(1970, 1979, "1970s", "'Something!' and 'Boutique' lines, red 'Miss O'."),
       E(1980, 1999, "1980s-1990s", "Script 'Oscar de la Renta'."),
       E(2000, 2005, "2000s", "'OSCAR' and updated script labels.")]),
    B("Dolce & Gabbana", "1985", "Milan, Italy", ["Jeans", "T-shirts", "Dresses"],
      "The D&G diffusion line started in 1994 and is the one you usually see on tees and jeans.",
      [E(1990, 1999, "1990s", "Embossed 'D&G' and 'Dolce & Gabbana' woven tags, 'Made in Italy'."),
       E(2000, 2009, "2000s", "Boxed 'DOLCE & GABBANA' or 'D&G' black tags with white text.")],
      ["d&g", "dg", "dolce and gabbana"]),
    B("Kenzo", "1970", "Paris, France", ["Sweaters", "Jeans", "Shirts", "Jackets"],
      "Founded by Kenzo Takada, opening with the 'Jungle Jap' boutique.",
      [E(1970, 1979, "1970s", "'Jungle Jap' and early 'Kenzo Paris' labels in red or cream."),
       E(1980, 1989, "1980s", "Many coloured 'Kenzo Paris' labels, 'Kenzo Jeans' with a wave print."),
       E(1990, 1999, "1990s", "'Kenzo Studio' and city-themed tags."),
       E(2000, 2009, "2000s", "'Kenzo Jungle' and 'Kenzo Paris' in red or green.")],
      ["kenzo jungle"]),
    B("Valentino", "1960", "Rome, Italy", ["Dresses", "Suits", "Ties", "Bags"],
      "Founded by Valentino Garavani. The 'V' mark appears on tags from the 70s onwards.",
      [E(1960, 1969, "1960s", "Boutique labels with a large V."),
       E(1970, 1979, "1970s", "'Valentino Couture', 'Boutique' and 'Night' lines."),
       E(1980, 1989, "1980s", "'Valentino V' mark with Boutique, Cravatte, Studio, Atelier lines."),
       E(1990, 2009, "1990s-2000s", "'Valentino Roma', 'Couture', 'Missy', 'Cravatte'.")]),
    B("Hermès", "1837", "Paris, France", ["Scarves", "Ties", "Bags", "Clothing"],
      "Began as a harness maker. The horse-and-carriage logo is on the tag.",
      [E(1965, 1975, "Late 1960s-1970s", "Horse-and-carriage logo with 'Hermès Paris'."),
       E(1980, 1989, "1980s", "'Hermès Paris' or 'Hermès Sport'."),
       E(1990, 1999, "1990s", "'Hermès Paris', 100% silk on ties and scarves."),
       E(2009, 2009, "2009", "Black woven tag with white 'HERMÈS - PARIS'.")],
      ["hermes"]),
    B("Moschino", "1983", "Milan, Italy", ["Jeans", "T-shirts", "Dresses"],
      "Founded by Franco Moschino. Playful brand known for jokes in its labels.",
      [E(1980, 1989, "1980s", "'Moschino Jeans', 'Couture!' and heart-shaped 'Milano' labels."),
       E(1990, 1999, "Early 1990s", "'Cheap and Chic by Moschino'."),
       E(2000, 2009, "2000s", "'Moschino Jeans' and 'Cheap and Chic' in black and white.")],
      ["cheap and chic"]),
  ];
})();

function tagToRow(t, userId) {
  return {
    user_id: userId, brand: t.brand.trim(), founded: (t.founded || "").trim() || null, origin: (t.origin || "").trim() || null, about: (t.about || "").trim() || null,
    found_on: (t.foundOn || []).map((x) => x.trim()).filter(Boolean), aliases: (t.aliases || []).map((x) => x.trim()).filter(Boolean), published: t.published !== false,
    eras: (t.eras || []).filter((e) => e.label.trim() || e.clue.trim()).map((e) => ({ start: Number(e.start) || 0, end: Number(e.end) || Number(e.start) || 0, label: e.label.trim(), clue: e.clue.trim(), photo: e.photo || "" })),
  };
}

function tagSeedRows(userId) {
  return TAG_SEED.map((b) => tagToRow({ brand: b.brand, founded: b.founded, origin: b.origin, about: b.about, foundOn: b.foundOn, aliases: b.aliases, eras: b.eras, published: true }, userId));
}

function validateTag(t) {
  if (!t.brand || !t.brand.trim()) return "Brand name is required.";
  for (const e of t.eras || []) {
    if (!e.label.trim() && !e.clue.trim()) continue;
    if (!e.label.trim()) return "Each era needs a label, like 1990s.";
    const s = Number(e.start), n = Number(e.end);
    if (!s || s < 1800 || s > 2100) return `"${e.label}": the start year needs to be a year like 1985.`;
    if (n && (n < s || n > 2100)) return `"${e.label}": the end year can't be before the start year.`;
  }
  return "";
}

// BGREMOVE-START
// Makes a flat background transparent. Works from the picture's edges inward, so white or cream inside the logo itself is kept.
// d = RGBA pixel data, tol = how different from the background a pixel may be and still count as background.
function removeBackground(d, w, h, tol) {
  const at = (x, y) => (y * w + x) * 4;
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => { const i = at(x, y); return [d[i], d[i + 1], d[i + 2], d[i + 3]]; });
  if (corners.filter((c) => c[3] < 30).length >= 3) return { ok: false, removed: 0, reason: "already-transparent" };
  const far = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
  const base = corners.find((c) => corners.filter((o) => far(o, c) <= tol * 1.5).length >= 3);
  if (!base) return { ok: false, removed: 0, reason: "no-plain-background" };
  const agree = corners.filter((o) => far(o, base) <= tol * 1.5);
  const bg = [0, 1, 2].map((k) => agree.reduce((t, c) => t + c[k], 0) / agree.length);
  const dist = (i) => Math.sqrt((d[i] - bg[0]) ** 2 + (d[i + 1] - bg[1]) ** 2 + (d[i + 2] - bg[2]) ** 2);
  const gone = new Uint8Array(w * h);
  const stack = [];
  const push = (x, y) => { const k = y * w + x; if (!gone[k] && dist(k * 4) <= tol) { gone[k] = 1; stack.push(k); } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const k = stack.pop(), x = k % w, y = (k - x) / w;
    if (x > 0) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < h - 1) push(x, y + 1);
  }
  let removed = 0;
  for (let k = 0; k < w * h; k++) if (gone[k]) { d[k * 4 + 3] = 0; removed++; }
  // soften the edge so the outline does not look cut out
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    if (gone[k]) continue;
    const touches = (x > 0 && gone[k - 1]) || (x < w - 1 && gone[k + 1]) || (y > 0 && gone[k - w]) || (y < h - 1 && gone[k + w]);
    if (!touches) continue;
    const dd = dist(k * 4);
    if (dd < tol * 1.25) d[k * 4 + 3] = Math.min(d[k * 4 + 3], Math.round(255 * Math.max(0, Math.min(1, (dd - tol) / (tol * 0.25)))));
  }
  return { ok: removed > w * h * 0.01, removed, share: removed / (w * h) };
}

const LOGO_STRENGTH = { gentle: 14, normal: 28, strong: 48 };

// POS-LOGIC-START
// an extra discount on the whole order is shared across the lines in proportion to what each costs after its own discount,
// so every line's final price still adds up to the order total (profit and analytics stay correct)
function allocateOrderDiscount(lines, amount) {
  const total = lines.reduce((sum, l) => sum + l.finalPrice, 0);
  const amt = Math.min(Math.max(0, Number(amount) || 0), total);
  if (!(amt > 0) || !(total > 0)) return lines.map((l) => ({ ...l, orderShare: 0 }));
  let left = Math.round(amt * 100) / 100;
  return lines.map((l, i) => {
    const want = i === lines.length - 1 ? left : Math.round(amt * (l.finalPrice / total) * 100) / 100;
    const share = Math.min(left, want, l.finalPrice);
    left = Math.round((left - share) * 100) / 100;
    return { ...l, orderShare: share, finalPrice: Math.round((l.finalPrice - share) * 100) / 100 };
  });
}

function estimateSizeFlag(chest, length) {
  const c = parseFloat(chest), l = parseFloat(length);
  if (!c || !l) return null;
  const bands = [
    { max: 20, expected: [26, 28] }, { max: 22, expected: [27, 29] },
    { max: 24, expected: [28, 30] }, { max: 26, expected: [29, 31] },
    { max: Infinity, expected: [30, 33] },
  ];
  const [lo] = bands.find((b) => c <= b.max).expected;
  if (l < lo - 1.5) return "Length runs short for this chest — possibly cropped or shortened. Flag in listing.";
  return null;
}

// ---------- template engine ----------
// Category → Platform → Template. Apparel gets the advanced treatment; every other
// category shares one generic, category-aware template generator.
function buildApparelTemplates(p) {
  const a = p.attributes || {};
  const sub = getApparelSubcategory(p.itemType);
  const suggested = computeSuggestedSize(a, sub);
  const size = a.size || suggested || "";
  const sizeFlag = sub === "top" ? estimateSizeFlag(a.chest, a.length) : null;
  const title = productTitle(p);
  const measureParts = apparelMeasureParts(a, sub);
  const measureLine = measureParts.join(" | ") || "[measurements]";
  const measureBullets = measureParts.map((m) => `• ${m}`).join("\n") || "• [measurements]";
  const condLine = p.colourCondition ? `${p.condition || "?"}/10 (Colour ${p.colourCondition}/10)` : `${p.condition || "?"}/10`;
  const fit = fitTag(p); // "Crop" / "Boxy" / "" (regular fits get no line)
  const fitLine = fit ? `\nFit: ${fit}` : "";

  const carousell = `${title} — Size ${size || "[Size]"}

Condition: ${condLine}
${measureLine}${fitLine}
Remark: ${p.remark || "[key detail]"}

Shipping Semenanjung RM7.50 | Sabah Sarawak RM15
SKU: ${p.sku || "[XXX]"}

Thanks for checking out my shop!`;

  const threads = `${title}

Condition: ${condLine}
${measureLine}${fitLine}
Remark: ${p.remark || "[key detail]"}

Price: RM${p.price || "?"}
SKU: ${p.sku || "?"}

Free shipping 🚚`;

  const grailed = `${title} — Size ${size || "[Size]"}

PLEASE READ BEFORE PURCHASING

Thank you for your interest in my small shop!
Feel free to ask any questions — I reply fast 😊

━━━━━━━━━━━━━━━━━━━━

📌 Item Condition
• Condition: ${p.condition || "__"}/10
• Notes: Used & vintage item. Signs of wear may be present.
• Remark: ${p.remark || "[Insert condition details / flaws / stains / tears]"}

━━━━━━━━━━━━━━━━━━━━

📏 Size & Measurements

• Size: ${size || "[Size]"}${fit ? `\n• Fit: ${fit}` : ""}
${measureBullets}

⚠️ Please compare the measurements with your own garments to ensure proper fit.

━━━━━━━━━━━━━━━━━━━━

🚚 Shipping Information
• Tracking number will be provided.

📞 Buyer must provide a phone number after purchase for courier delivery purposes.

━━━━━━━━━━━━━━━━━━━━

❗ Important Notes
• No returns / refunds / exchanges.
• Please double-check measurements and ask any questions before purchasing.
• Buyer is responsible for any customs fees or import taxes, if applicable.

━━━━━━━━━━━━━━━━━━━━

🏷 Additional Info
• SKU: ${p.sku || "[SKU]"}

━━━━━━━━━━━━━━━━━━━━

Thank you very much for viewing this item 🙏`;

  const depop = `${p.itemType || "item"} by ${p.brand || "brand"} 🧵
size ${size || "?"}${fit ? ` · ${fit.toLowerCase()} fit` : ""} · condition ${condLine}
${p.remark ? p.remark + " " : ""}💌 bundle for a deal, ships worldwide`;

  const shopee = `${title} — Size ${size || "[Size]"}

🛍️ PRE-OWNED / VINTAGE CLOTHING

Thank you for checking out my small shop! ♡
Feel free to message me if you have any questions. I'll reply as soon as possible!

━━━━━━━━━━━━━━━━━━

🏷️ ITEM DETAILS

👕 Item: ${p.itemType || "[Hoodie / Sweatshirt / Pants / etc.]"}
🏷️ Brand: ${p.brand || "[Brand Name]"}
📌 Size on Tag: ${size || "[Size]"}${fit ? `\n✂️ Fit: ${fit}` : ""}
🎨 Colour: ${p.colour || "[Colour]"}
⭐ Condition: ${condLine}

📝 Remarks: ${p.remark || "[Faded / Minor Flaws / No Major Flaws]"}

━━━━━━━━━━━━━━━━━━

📏 MEASUREMENTS

${measureBullets}

⚠️ Please compare the measurements with your own garments to ensure a proper fit. Sizing may vary between brands and vintage pieces.

━━━━━━━━━━━━━━━━━━

🔎 CONDITION GUIDE

♻️ All items are pre-owned unless stated otherwise.
🧵 Signs of wear may be present due to previous use and age.
📸 Any noticeable flaws will be mentioned in the remarks and shown in the photos where possible.

━━━━━━━━━━━━━━━━━━

🚚 SHIPPING INFORMATION

📦 Shipping will be arranged through Shopee.
📍 Please ensure your shipping address and contact details are correct before placing your order.

━━━━━━━━━━━━━━━━━━

❗ IMPORTANT NOTES

• Please review all photos, measurements, and condition details before purchasing.
• Colours may vary slightly due to lighting and screen settings.
• Feel free to message me for additional photos or measurements.

━━━━━━━━━━━━━━━━━━

🗂️ ADDITIONAL INFO

🔖 SKU: ${p.sku || "[Item Code]"}

━━━━━━━━━━━━━━━━━━

🤍 Thank you for supporting my small shop!
Happy shopping!`;

  return { carousell, facebook: carousell, threads, grailed, depop, shopee, sizeFlag };
}

function buildGenericTemplates(p) {
  const title = productTitle(p);
  const attrLines = getFilledAttrLines(p);
  const condLine = p.colourCondition ? `${p.condition || "?"}/10 (Colour ${p.colourCondition}/10)` : `${p.condition || "?"}/10`;

  const carousell = `${title}

Condition: ${condLine}
${attrLines.length ? attrLines.join("\n") + "\n" : ""}${p.colour ? `Colour: ${p.colour}\n` : ""}Remark: ${p.remark || "[key detail]"}

Shipping Semenanjung RM7.50 | Sabah Sarawak RM15
SKU: ${p.sku || "[XXX]"}

Thanks for checking out my shop!`;

  const threads = `${title} 🏷️ condition ${condLine}${p.remark ? ` — ${p.remark}` : ""}
${attrLines.map((l) => `• ${l}`).join("\n")}

RM${p.price || "?"}
DM to grab it before it's gone 👀`;

  const grailed = `${title}
Condition: ${condLine}
${attrLines.join("\n")}
${p.remark ? `Notes: ${p.remark}` : ""}

SKU: ${p.sku || "-"}
Message with any questions before buying.`;

  const depop = `${title} 🧵
condition ${condLine}${attrLines.length ? " · " + attrLines.join(" · ") : ""}
${p.remark ? p.remark + " " : ""}💌 bundle for a deal`;

  const shopee = `${title}
${attrLines.map((l) => "• " + l).join("\n")}
• Kondisi: ${condLine}
${p.remark ? `• Catatan: ${p.remark}\n` : ""}SKU: ${p.sku || "-"}`;

  return { carousell, facebook: carousell, threads, grailed, depop, shopee, sizeFlag: null };
}

function getMeasurementsString(p) {
  if (p.category === "apparel") {
    const a = p.attributes || {};
    const sub = getApparelSubcategory(p.itemType);
    return apparelMeasureParts(a, sub).join(" | ");
  }
  return getFilledAttrLines(p).join(" | ");
}

const TEMPLATE_TOKENS = ["title", "brand", "category", "condition", "colour", "colourCondition", "remark", "price", "sku", "size", "measurements", "chest", "length", "waist", "frontRise", "thigh", "shoulder", "sleeve", "legOpening"];

function renderCustomTemplate(str, p) {
  const a = p.attributes || {};
  const tokens = {
    title: productTitle(p), brand: p.brand || "", category: CATEGORY_LABELS[p.category] || "",
    condition: `${p.condition || "?"}/10`, colour: p.colour || "", colourCondition: p.colourCondition || "", remark: p.remark || "",
    price: p.price || "", sku: p.sku || "", size: getDisplaySize(p), measurements: getMeasurementsString(p), fit: fitTag(p),
    chest: a.chest || "", length: a.length || "", waist: a.waist || "", frontRise: a.frontRise || "",
    thigh: a.thigh || "", shoulder: a.shoulder || "", sleeve: a.sleeve || "", legOpening: a.legOpening || "",
  };
  return str.replace(/\{(\w+)\}/g, (match, key) => (key in tokens ? tokens[key] : match));
}

// reverse direction: given a reference item's real values and text the user already wrote about it,
// finds each value inside the text and swaps it for the matching {token} — best-effort, meant to be
// reviewed and touched up before saving, not guaranteed to catch every occurrence.
// individual measurement numbers are matched on their own (not just as one combined string), since
// people naturally write measurements in their own phrasing rather than Ravuno's exact format
function generateTemplateFromExample(pastedText, item) {
  let result = pastedText;
  const a = item.attributes || {};
  const size = getDisplaySize(item);
  const title = productTitle(item);
  const catLabel = CATEGORY_LABELS[item.category];

  // longer, more specific forms are tried before shorter/riskier ones
  const candidates = [];
  if (item.condition) candidates.push([`${item.condition}/10`, "condition"]);
  if (item.colourCondition) candidates.push([`${item.colourCondition}/10`, "colourCondition"]);
  if (title) candidates.push([title, "title"]);
  if (item.remark) candidates.push([item.remark, "remark"]);
  if (item.sku) candidates.push([String(item.sku), "sku"]);
  if (item.brand) candidates.push([item.brand, "brand"]);
  if (item.colour) candidates.push([item.colour, "colour"]);
  if (catLabel) candidates.push([catLabel, "category"]);
  if (size) candidates.push([size, "size"]);
  // individual measurement values — matched as standalone numbers regardless of surrounding wording
  if (a.chest) candidates.push([String(a.chest), "chest"]);
  if (a.length) candidates.push([String(a.length), "length"]);
  if (a.waist) candidates.push([String(a.waist), "waist"]);
  if (a.frontRise) candidates.push([String(a.frontRise), "frontRise"]);
  if (a.thigh) candidates.push([String(a.thigh), "thigh"]);
  if (a.shoulder) candidates.push([String(a.shoulder), "shoulder"]);
  if (a.sleeve) candidates.push([String(a.sleeve), "sleeve"]);
  if (a.legOpening) candidates.push([String(a.legOpening), "legOpening"]);
  if (item.price !== undefined && item.price !== "" && item.price !== null) candidates.push([String(item.price), "price"]);
  if (item.condition) candidates.push([String(item.condition), "condition"]); // bare-digit fallback, tried last
  if (item.colourCondition) candidates.push([String(item.colourCondition), "colourCondition"]); // bare-digit fallback, tried last

  candidates.sort((a, b) => b[0].length - a[0].length);

  const usedTokens = new Set();
  candidates.forEach(([value, token]) => {
    if (!value || usedTokens.has(token)) return;
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b${escaped}\\b`, "g");
    if (re.test(result)) {
      result = result.replace(re, `{${token}}`);
      usedTokens.add(token);
    }
  });
  return result;
}

function buildTemplates(p, customTemplates) {
  const defaults = p.category === "apparel" ? buildApparelTemplates(p) : buildGenericTemplates(p);
  if (!customTemplates) return defaults;
  const merged = { ...defaults };
  PLATFORMS.forEach((pl) => {
    const custom = customTemplates[pl.id];
    if (custom && custom.trim()) merged[pl.id] = renderCustomTemplate(custom, p);
  });
  return merged;
}

function daysSince(dateStr) {
  if (!dateStr) return 0;
  return Math.floor((new Date() - new Date(dateStr)) / (1000 * 60 * 60 * 24));
}

// draw an image at a smaller size without the jagged, shimmery look on fabric:
// halve it step by step with high-quality smoothing, then do the last small step
function drawSmooth(img, width, height) {
  let src = img, sw = img.width, sh = img.height;
  while (sw / 2 >= width && sh / 2 >= height) {
    const step = document.createElement("canvas");
    step.width = Math.round(sw / 2); step.height = Math.round(sh / 2);
    const sctx = step.getContext("2d");
    sctx.imageSmoothingEnabled = true; sctx.imageSmoothingQuality = "high";
    sctx.drawImage(src, 0, 0, sw, sh, 0, 0, step.width, step.height);
    src = step; sw = step.width; sh = step.height;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// compress an uploaded image to keep stored size reasonable
function compressImage(file, maxWidth = 500, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = drawSmooth(img, img.width * scale, img.height * scale);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// listing photos: longest side at most maxSide, same shape as the photo, shrunk smoothly
function compressImageLongSide(file, maxSide = 1600, quality = 0.88) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = drawSmooth(img, img.width * scale, img.height * scale);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// the shop grid's small copy of a photo: longest side SMALL_PHOTO_SIZE, same shape as the photo (never cropped or stretched)
function makeSmallCopy(dataUrl, size = SMALL_PHOTO_SIZE, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, size / Math.max(img.width, img.height));
      const canvas = drawSmooth(img, img.width * scale, img.height * scale);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

// converts any uploaded logo to true black & white so it always matches the receipt design,
// regardless of what color image the user actually uploads
function compressImageGrayscale(file, maxWidth = 300, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imageData.data;
        for (let i = 0; i < d.length; i += 4) {
          const gray = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
          d[i] = d[i + 1] = d[i + 2] = gray;
        }
        ctx.putImageData(imageData, 0, 0);
        resolve(canvas.toDataURL("image/png", quality));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function sanitizeForFilename(s) {
  return (s || "item").replace(/[^a-zA-Z0-9-_]+/g, "_").replace(/^_+|_+$/g, "") || "item";
}

// downloads every photo for a listing as individually named files (no zip library available in this environment)
function downloadAllPhotos(item) {
  const photos = item.photos || [];
  const skuPart = sanitizeForFilename(item.sku);
  photos.forEach((p, idx) => {
    setTimeout(() => downloadDataUrl(p, `${skuPart}_${String(idx + 1).padStart(2, "0")}.jpg`), idx * 350);
  });
}

// ---------- small UI atoms ----------
function CopyButton({ text, label = "Copy", onCopied = undefined }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setCopied(true); onCopied?.(); setTimeout(() => setCopied(false), 1500); }
        catch (e) { setCopied(false); }
      }}
      className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors"
      style={{ borderColor: copied ? "#8C8A85" : "#F2F0EA", color: copied ? "#8C8A85" : "#F2F0EA", background: copied ? "#1C2420" : "transparent", fontFamily: "'IBM Plex Mono', monospace" }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "Copied" : label}
    </button>
  );
}

// splits a generated listing into Title (its first line) and Description (everything after the
// first blank line) — works reliably for the built-in templates, and for custom ones as long as
// the title is kept on its own first line
function splitTitleDescription(text) {
  const str = text || "";
  const firstBreak = str.indexOf("\n");
  if (firstBreak === -1) return { title: str, description: "" };
  const title = str.slice(0, firstBreak).trim();
  const description = str.slice(firstBreak).replace(/^\s+/, "");
  return { title, description };
}

// standard lists for the item form; "Other" lets you type your own
const REMARK_OPTIONS = ["No visible flaws", "Minor pilling", "Light fading", "Small stain (not visible when worn)", "Small snag or loose thread", "Minor wear on collar or cuffs", "Small hole (not spreading)", "Discolouration", "Print cracking or peeling", "Multiple stains"];

const COLOUR_OPTIONS = ["Black", "White", "Off White", "Cream", "Beige", "Tan", "Khaki", "Brown", "Grey", "Light Grey", "Blue", "Dark Blue", "Baby Blue", "Turquoise", "Green", "Olive Green", "Red", "Orange", "Pink", "Purple", "Lilac", "Multicolor", "Black & White"];

const PATTERN_OPTIONS = ["Plain", "Stripe", "Checkered", "Floral", "Graphic print", "Tie-dye", "Camo"];

function ChoiceField({ label, value, onChange, options, placeholder }) {
  const [otherOn, setOtherOn] = useState(false);
  const isOther = otherOn || (!!value && !options.includes(value));
  const inputStyle = { borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" };
  return (
    <div>
      <label className="block">
        <span className="block text-[11px] mb-1 tracking-wide uppercase" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>{label}</span>
        <select value={isOther ? "Other" : (value || "")}
          onChange={(e) => { if (e.target.value === "Other") { setOtherOn(true); onChange(""); } else { setOtherOn(false); onChange(e.target.value); } }}
          className="w-full px-3 py-2 rounded-lg border text-sm outline-none" style={inputStyle}>
          <option value="">Choose…</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
          <option value="Other">Other (type your own)</option>
        </select>
      </label>
      {isOther && (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder || "Type your own"} aria-label={`${label} (your own)`}
          className="mt-2 w-full px-3 py-2 rounded-lg border text-sm outline-none" style={inputStyle} />
      )}
    </div>
  );
}

function Field({ label, value, onChange, placeholder, type = "text" }) {
  return (
    <label className="block">
      <span className="block text-[11px] mb-1 tracking-wide uppercase" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>{label}</span>
      <input type={type} value={value} onChange={onChange} placeholder={placeholder}
        className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
        style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" }} />
    </label>
  );
}

function ReadOnlyField({ label, value, placeholder }) {
  return (
    <label className="block">
      <span className="block text-[11px] mb-1 tracking-wide uppercase" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>{label}</span>
      <div className="w-full px-3 py-2 rounded-lg border text-sm"
        style={{ borderColor: "#2A2A2F", background: "#1E1E22", color: value ? "#F2F0EA" : "#75726C" }}>
        {value || placeholder}
      </div>
    </label>
  );
}

function Select({ label, value, onChange, children }) {
  return (
    <label className="block">
      <span className="block text-[11px] mb-1 tracking-wide uppercase" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>{label}</span>
      <select value={value} onChange={onChange}
        className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
        style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" }}>
        {children}
      </select>
    </label>
  );
}

function StatCard({ icon: Icon, label, value, tone }) {
  return (
    <div className="rounded-xl border px-4 py-3 flex items-center gap-3" style={{ borderColor: "#2A2A2F", background: "#17171A" }}>
      <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: tone, color: "#FFFFFF" }}>
        <Icon size={16} />
      </div>
      <div>
        <p className="text-lg font-semibold leading-none" style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{value}</p>
        <p className="text-[11px] uppercase tracking-wide mt-1" style={{ color: "#8C8A85" }}>{label}</p>
      </div>
    </div>
  );
}

function DetailRow({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1 border-b" style={{ borderColor: "#232327" }}>
      <dt className="text-xs uppercase tracking-wide shrink-0" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>{label}</dt>
      <dd className="text-right" style={{ color: "#F2F0EA" }}>{value}</dd>
    </div>
  );
}

const ruleLong = (r) => (r.kind === "percent" ? `${r.value}% off everything` : r.kind === "off" ? `RM${r.value} off every piece that costs more than RM${r.value}` : `every piece above RM${r.value} drops to RM${r.value}`);

const ruleToDraft = (r) => (r ? { kind: r.kind, value: String(r.value) } : { kind: "percent", value: "" });

function parseRule(d) {
  const v = Number(d.value);
  if (!(v > 0)) return null;
  if (d.kind === "percent") { const n = Math.round(v); return n >= 1 && n <= 99 ? { kind: "percent", value: n } : null; }
  return { kind: d.kind, value: Math.round(v * 100) / 100 };
}

const DEFAULT_SHIP_MESSAGE = "Hello {name} 👋 Your parcel has been shipped out! Thank you so much for your purchase ✨\n\nCourier: {courier}\nTracking Number: {tracking}\nTrack here: {trackLink}\n\nIn case you're interested in other pieces: {store}";

const DEFAULT_DELIVERED_MESSAGE = "Hi {name}! 👋 Mike from I Sell Everything here. Congratulations, your parcel has been delivered ✨\n\nHave a look on my website to shop more: {store}";

const DEFAULT_PROMO_MESSAGE = "Hi {name}! 👋 New pieces just dropped ✨ Have a look: {store}";

// fills {name}, {tracking} and {store}; with no name, "Hello {name} 👋" simply becomes "Hello 👋"
function renderMessage(tpl, vars) {
  const v = vars || {};
  const name = String(v.name || "").trim();
  let out = String(tpl || "");
  // a line that uses {trackLink} is dropped completely when there is no link (courier without tracking page)
  if (!v.trackLink) out = out.split("\n").filter((line) => !line.includes("{trackLink}")).join("\n");
  out = name ? out.split("{name}").join(name) : out.replace(/ ?\{name\}/g, "");
  out = out.split("{courier}").join(String(v.courier || "").trim());
  out = out.split("{trackLink}").join(String(v.trackLink || ""));
  out = out.split("{tracking}").join(String(v.tracking || "").trim());
  out = out.split("{store}").join(String(v.store || ""));
  return out;
}

// couriers you ship with; slug = tracking.my page, so the message can link straight to the parcel (only set where the page is confirmed)
const SHIP_COURIERS = [
  { id: "jt", label: "J&T Express", alias: "J&T", slug: "jt" },
  { id: "pos", label: "PosLaju", alias: "Pos Laju", slug: "pos" },
  { id: "spx", label: "SPX Express", slug: null },
  { id: "ninja", label: "Ninja Van", slug: null },
  { id: "dhl", label: "DHL Express", slug: null },
  { id: "other", label: "Other", slug: null },
];

const trackLinkFor = (courierLabel, tracking) => {
  const c = SHIP_COURIERS.find((x) => x.label === courierLabel || x.alias === courierLabel);
  const num = String(tracking || "").trim();
  return c && c.slug && num ? `https://www.tracking.my/${c.slug}/${encodeURIComponent(num)}` : "";
};

const waChatLink = (phone, text) => `https://wa.me/${phone}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

function customerStats(customers, txns) {
  const out = {};
  for (const c of customers || []) out[c.id] = { orders: 0, spent: 0, last: null };
  for (const t of txns || []) {
    const st = t.customerId && out[t.customerId];
    if (!st) continue;
    st.orders += 1;
    st.spent = Math.round((st.spent + Number(t.total || 0)) * 100) / 100;
    if (!st.last || new Date(t.timestamp) > new Date(st.last)) st.last = t.timestamp;
  }
  return out;
}

// spreadsheet-safe: a cell that starts with = + - @ would be run as a formula, so it gets a leading '
function csvCell(v) {
  let x = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(x)) x = "'" + x;
  return /[",\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
}

function customersToCsv(customers, stats) {
  const rows = [["Name", "Phone", "Orders", "Spent (RM)", "Last order"]];
  for (const c of customers || []) {
    const st = (stats && stats[c.id]) || { orders: 0, spent: 0, last: null };
    rows.push([c.name, c.phone, st.orders, st.spent, st.last ? String(st.last).slice(0, 10) : ""]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

// ORDERS-LOGIC-START
// which list an order belongs in, on the seller's Orders tab
function orderBucket(o, now) {
  const t = now == null ? Date.now() : now;
  if (!o || o.status === "cancelled" || o.status === "completed") return "done";
  if (o.payment_status === "claimed") return "todo";
  if (o.payment_status === "pending") return new Date(o.expires_at).getTime() > t ? "waiting" : "done";
  if (o.payment_status === "paid" && (o.status === "processing" || o.status === "placed")) return "todo";
  if (o.status === "shipped" || o.status === "delivered") return "shipped";
  return "done";
}

function validateShipping(f) {
  const e = {}, c = String(f.courier || "").trim(), t = String(f.tracking || "").trim(), cost = String(f.cost == null ? "" : f.cost).trim();
  if (c.length < 2) e.courier = "Enter the courier, e.g. J&T.";
  if (t.length < 4) e.tracking = "Enter the tracking number.";
  if (cost !== "" && (isNaN(Number(cost)) || Number(cost) < 0 || Number(cost) > 1000)) e.cost = "Enter the courier cost in RM, or leave it blank.";
  return e;
}

function validateSettings(f) {
  const e = {}, num = (v) => (String(v).trim() === "" ? NaN : Number(v));
  if (!(num(f.west) >= 0 && num(f.west) <= 100)) e.west = "Enter a rate between RM0 and RM100.";
  if (!(num(f.east) >= 0 && num(f.east) <= 100)) e.east = "Enter a rate between RM0 and RM100.";
  if (String(f.freeMin).trim() !== "" && !(num(f.freeMin) >= 0 && num(f.freeMin) <= 10000)) e.freeMin = "Enter an amount, or leave it blank for no free shipping.";
  if (!(Number.isInteger(num(f.hold)) && num(f.hold) >= 1 && num(f.hold) <= 168)) e.hold = "Enter whole hours, between 1 and 168.";
  if (String(f.payment || "").length > 1500) e.payment = "That's too long (1500 characters max).";
  return e;
}

function TagGuideAdmin({ session, updateSession, onUploadImage }) {
  const [list, setList] = useState(null); // null = loading
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(null);
  const [formErr, setFormErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState(null);
  const [filter, setFilter] = useState("");
  const [uploadingIdx, setUploadingIdx] = useState(-1);
  const fileRef = useRef(null);
  const pickIdx = useRef(-1);
  const uid = session.user.id;
  const load = async () => {
    try { const rows = await apiRequest("/tag_guide?select=*&order=brand.asc", { method: "GET" }, session, updateSession); setList((rows || []).map(rowToTag)); setErr(""); }
    catch (e) { setList([]); setErr("Couldn't load the Tag Guide."); }
  };
  useEffect(() => { load(); }, []);
  const have = new Set((list || []).map((t) => tagNorm(t.brand)));
  const missing = TAG_SEED.filter((b) => !have.has(tagNorm(b.brand)));
  async function addStarter() {
    setBusy(true); setErr("");
    try {
      const rows = tagSeedRows(uid).filter((r) => !have.has(tagNorm(r.brand)));
      const created = await apiRequest("/tag_guide", { method: "POST", body: JSON.stringify(rows) }, session, updateSession);
      setList((prev) => [...(prev || []), ...(created || []).map(rowToTag)].sort((a, b) => a.brand.localeCompare(b.brand)));
    } catch (e) { setErr("Couldn't add the starter guide. Try again."); }
    setBusy(false);
  }
  async function save() {
    const v = validateTag(editing);
    if (v) { setFormErr(v); return; }
    if ((list || []).some((t) => t.id !== editing.id && tagNorm(t.brand) === tagNorm(editing.brand))) { setFormErr("That brand is already in the guide. Edit it instead."); return; }
    setBusy(true); setFormErr("");
    try {
      const row = tagToRow(parsed(editing), uid);
      if (editing.id) {
        const [u] = await apiRequest(`/tag_guide?id=eq.${editing.id}`, { method: "PATCH", body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }) }, session, updateSession);
        setList((prev) => prev.map((t) => (t.id === editing.id ? rowToTag(u) : t)));
      } else {
        const [c] = await apiRequest("/tag_guide", { method: "POST", body: JSON.stringify(row) }, session, updateSession);
        setList((prev) => [...prev, rowToTag(c)].sort((a, b) => a.brand.localeCompare(b.brand)));
      }
      setEditing(null);
    } catch (e) { setFormErr("Couldn't save. Check your connection and try again."); }
    setBusy(false);
  }
  async function remove(id) {
    const prev = list;
    setList((p) => p.filter((t) => t.id !== id));
    try { await apiRequest(`/tag_guide?id=eq.${id}`, { method: "DELETE" }, session, updateSession); } catch (e) { setList(prev); setErr("Couldn't delete that brand."); }
  }
  async function togglePublished(t) {
    setList((p) => p.map((x) => (x.id === t.id ? { ...x, published: !x.published } : x)));
    try { await apiRequest(`/tag_guide?id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ published: !t.published }) }, session, updateSession); }
    catch (e) { setList((p) => p.map((x) => (x.id === t.id ? { ...x, published: t.published } : x))); setErr("Couldn't update that brand."); }
  }
  // one switch for the whole guide: hides every brand from visitors (or shows them all again) without touching each brand
  async function setAllPublished(publish) {
    const before = list;
    setList((p) => (p || []).map((x) => ({ ...x, published: publish })));
    setErr("");
    try { await apiRequest(`/tag_guide?user_id=eq.${uid}`, { method: "PATCH", body: JSON.stringify({ published: publish, updated_at: new Date().toISOString() }) }, session, updateSession); }
    catch (e) { setList(before); setErr("Couldn't update the Tag Guide. Try again."); }
  }
  const setEra = (i, patch) => setEditing((e) => ({ ...e, eras: e.eras.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const parsed = (d) => ({ ...d, foundOn: d.foundOnText.split(","), aliases: d.aliasesText.split(",") });
  const shown = (list || []).filter((t) => !filter.trim() || tagMatchRank(t, filter) !== null);
  const field = "w-full px-3 py-2 rounded-lg border text-sm outline-none";
  return (
    <div className="rounded-xl border p-5" style={OWNER_CARD} data-tag-admin="">
      <h2 className="text-sm font-semibold mb-2" style={OWNER_H2}>Tag Guide</h2>
      <p className="text-xs mb-3" style={{ color: "#8C8A85" }}>Visitors can search a brand on your storefront and see what its tags looked like in each era. Add your own tag photos to each era as you source pieces. Photos are shown only if you add them.</p>
      {err && <p data-tag-admin-error="" className="text-xs mb-3" style={{ color: "#C9695E" }}>{err}</p>}
      {list === null && <p className="text-xs" style={{ color: "#75726C" }}>Loading…</p>}
      {list !== null && !editing && (
        <>
          {list.length === 0 && missing.length > 0 && (
            <div className="rounded-lg border p-3 mb-3 flex items-center justify-between gap-3" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
              <p className="text-xs" style={{ color: "#F2F0EA" }}>Start with the built-in guide ({missing.length} brands, with founding years, origins and era clues).</p>
              <button data-tag-seed="" onClick={addStarter} disabled={busy} className="text-xs font-semibold px-3 py-2 rounded-lg shrink-0" style={{ background: "#C9A567", color: "#0B0B0C", opacity: busy ? 0.5 : 1 }}>{busy ? "Adding…" : "Load starter guide"}</button>
            </div>
          )}
          <div className="flex items-center gap-2 mb-3">
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search your brands…" className={field + " text-xs"} style={OWNER_INPUT} />
            {list.length > 0 && (
              <button data-tag-all-switch="" onClick={() => setAllPublished(!list.some((t) => t.published))} className="text-xs px-3 py-2 rounded-lg border shrink-0" style={{ borderColor: "#2A2A2F", color: "#F2F0EA" }}>{list.some((t) => t.published) ? "Hide whole guide" : "Show whole guide"}</button>
            )}
            <button data-tag-new="" onClick={() => { setEditing({ brand: "", founded: "", origin: "", about: "", foundOnText: "", aliasesText: "", published: true, eras: [{ start: 1990, end: 1999, label: "1990s", clue: "", photo: "" }] }); setFormErr(""); }} className="text-xs font-semibold px-4 py-2 rounded-lg shrink-0" style={{ background: "#C9A567", color: "#0B0B0C" }}>New brand</button>
          </div>
          <div className="space-y-2">
            {shown.map((t) => (
              <div key={t.id} data-tag-admin-row={t.brand} className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", opacity: t.published ? 1 : 0.6 }}>
                <div className="min-w-0">
                  <p className="text-sm truncate" style={{ color: "#F2F0EA" }}>{t.brand}</p>
                  <p className="text-[11px]" style={{ color: "#75726C" }}>{t.eras.length} era{t.eras.length === 1 ? "" : "s"} · {t.eras.filter((e) => e.photo).length} photo{t.eras.filter((e) => e.photo).length === 1 ? "" : "s"}{t.published ? "" : " · Hidden"}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => togglePublished(t)} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#8C8A85" }}>{t.published ? "Hide" : "Show"}</button>
                  <button data-tag-edit={t.brand} onClick={() => { setEditing({ ...t, foundOnText: t.foundOn.join(", "), aliasesText: t.aliases.join(", "), eras: t.eras.map((e) => ({ ...e })) }); setFormErr(""); }} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA" }}>Edit</button>
                  <button onClick={() => { if (confirmId === t.id) { remove(t.id); setConfirmId(null); } else setConfirmId(t.id); }} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>{confirmId === t.id ? "Tap again" : "Delete"}</button>
                </div>
              </div>
            ))}
            {list.length > 0 && shown.length === 0 && <p className="text-[11px]" style={{ color: "#75726C" }}>No brands match.</p>}
          </div>
        </>
      )}
      {editing && (
        <div data-tag-form="">
          <input data-tag-f-brand="" value={editing.brand} onChange={(e) => setEditing({ ...editing, brand: e.target.value })} maxLength={80} placeholder="Brand name" className={field + " mb-2"} style={OWNER_INPUT} />
          <div className="grid grid-cols-2 gap-2 mb-2">
            <input value={editing.founded} onChange={(e) => setEditing({ ...editing, founded: e.target.value })} maxLength={60} placeholder="Founded (e.g. 1919)" className={field} style={OWNER_INPUT} />
            <input value={editing.origin} onChange={(e) => setEditing({ ...editing, origin: e.target.value })} maxLength={80} placeholder="Where from (e.g. Paris, France)" className={field} style={OWNER_INPUT} />
          </div>
          <input value={editing.foundOnText} onChange={(e) => setEditing({ ...editing, foundOnText: e.target.value })} placeholder="Often found on (comma separated): T-shirts, Jeans, Bags" className={field + " mb-2"} style={OWNER_INPUT} />
          <input value={editing.aliasesText} onChange={(e) => setEditing({ ...editing, aliasesText: e.target.value })} placeholder="Other names people search (comma separated): levis, levi strauss" className={field + " mb-2"} style={OWNER_INPUT} />
          <textarea value={editing.about} onChange={(e) => setEditing({ ...editing, about: e.target.value })} maxLength={1500} rows={3} placeholder="A few lines about the brand" className={field + " mb-3 resize-y"} style={OWNER_INPUT} />
          <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C" }}>Eras</p>
          <div className="space-y-3 mb-3">
            {editing.eras.map((e, i) => (
              <div key={i} data-tag-f-era="" className="rounded-lg border p-3" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
                <div className="grid grid-cols-3 gap-2 mb-2">
                  <input value={e.label} onChange={(ev) => setEra(i, { label: ev.target.value })} maxLength={40} placeholder="Label (1990s)" className={field} style={OWNER_INPUT} />
                  <input value={e.start || ""} onChange={(ev) => setEra(i, { start: ev.target.value.replace(/\D/g, "").slice(0, 4) })} inputMode="numeric" placeholder="From" className={field} style={OWNER_INPUT} />
                  <input value={e.end || ""} onChange={(ev) => setEra(i, { end: ev.target.value.replace(/\D/g, "").slice(0, 4) })} inputMode="numeric" placeholder="To" className={field} style={OWNER_INPUT} />
                </div>
                <textarea value={e.clue} onChange={(ev) => setEra(i, { clue: ev.target.value })} maxLength={400} rows={2} placeholder="What the tag looks like in this era" className={field + " mb-2 resize-y"} style={OWNER_INPUT} />
                <div className="flex items-center gap-2">
                  {e.photo && <img src={e.photo} alt="" className="w-12 h-12 rounded object-contain" style={{ background: "#16161A" }} />}
                  <button onClick={() => { pickIdx.current = i; fileRef.current && fileRef.current.click(); }} disabled={uploadingIdx === i} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA" }}>{uploadingIdx === i ? "Uploading…" : e.photo ? "Replace photo" : "Add your tag photo"}</button>
                  {e.photo && <button onClick={() => setEra(i, { photo: "" })} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>Remove photo</button>}
                  <button onClick={() => setEditing((x) => ({ ...x, eras: x.eras.filter((_, j) => j !== i) }))} className="text-xs px-3 py-1.5 rounded-lg border ml-auto" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>Remove era</button>
                </div>
              </div>
            ))}
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={async (ev) => {
            const f = ev.target.files && ev.target.files[0]; ev.target.value = ""; const i = pickIdx.current;
            if (!f || i < 0) return;
            setUploadingIdx(i);
            try { const url = await onUploadImage(f); setEra(i, { photo: url }); } catch (er) { setFormErr("Couldn't upload that photo."); }
            setUploadingIdx(-1);
          }} />
          <button data-tag-add-era="" onClick={() => setEditing((x) => ({ ...x, eras: [...x.eras, { start: 0, end: 0, label: "", clue: "", photo: "" }] }))} className="text-xs px-3 py-2 rounded-lg border mb-3" style={{ borderColor: "#2A2A2F", color: "#F2F0EA" }}>+ Add era</button>
          <label className="flex items-center gap-2 text-xs mb-3" style={{ color: "#8C8A85" }}><input type="checkbox" checked={editing.published} onChange={(e) => setEditing({ ...editing, published: e.target.checked })} /> Show on my storefront</label>
          {formErr && <p data-tag-form-error="" className="text-xs mb-2" style={{ color: "#C9695E" }}>{formErr}</p>}
          <div className="flex items-center gap-2">
            <button data-tag-save="" onClick={save} disabled={busy || uploadingIdx >= 0} className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C", opacity: (busy || uploadingIdx >= 0) ? 0.5 : 1 }}>{busy ? "Saving…" : "Save brand"}</button>
            <button onClick={() => setEditing(null)} className="text-xs font-medium px-4 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#8C8A85" }}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

const OWNER_CARD = { background: "#17171A", borderColor: "#2A2A2F" };

const OWNER_INPUT = { borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" };

const OWNER_H2 = { color: "#F2F0EA", fontFamily: "'Fraunces', serif" };

const RULE_KINDS = [["percent", "% off"], ["off", "RM off"], ["price", "Set price"]];

function RuleEditor({ rule, onChange }) {
  const hint = { percent: "Takes this % off each piece.", off: "Takes this many RM off each piece that costs more than that.", price: "Every piece above this price drops to it. Cheaper pieces stay as they are." }[rule.kind];
  return (
    <div>
      <div className="flex gap-1.5 mb-2 flex-wrap">
        {RULE_KINDS.map(([k, label]) => (
          <button key={k} type="button" data-kind={k} onClick={() => onChange({ ...rule, kind: k })} className="text-xs font-semibold px-3 py-1.5 rounded-lg border"
            style={{ borderColor: rule.kind === k ? "#C9A567" : "#2A2A2F", color: rule.kind === k ? "#C9A567" : "#8C8A85", background: rule.kind === k ? "#241F13" : "transparent" }}>{label}</button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm" style={{ color: "#8C8A85" }}>{rule.kind === "percent" ? "%" : "RM"}</span>
        <input type="number" inputMode="decimal" min="0" value={rule.value} onChange={(e) => onChange({ ...rule, value: e.target.value })}
          placeholder={rule.kind === "off" ? "5" : "10"} className="w-24 px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
      </div>
      <p className="text-[11px] mt-1.5" style={{ color: "#75726C" }}>{hint}</p>
    </div>
  );
}

const COURIERS = ["J&T", "Pos Laju", "Ninja Van", "DHL eCommerce", "Flash Express", "City-Link", "SPX"];

const OD = { card: "#17171A", deep: "#0B0B0C", line: "#2A2A2F", ink: "#F2F0EA", mute: "#8C8A85", dim: "#75726C", gold: "#C9A567", red: "#C9695E" };

// first tap arms it, second tap does it: for anything you wouldn't want to hit by accident
function ConfirmButton({ label, confirmLabel, onConfirm, disabled, style, className, ...rest }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 5000); return () => clearTimeout(t); }, [armed]);
  return (
    <button type="button" disabled={disabled} className={className} style={style} {...rest} onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? confirmLabel : label}
    </button>
  );
}

function OrderDetail({ o, priv, shipTemplate, storeLink, onAct, onSaveNote, settings, shopName, items = [], onSetPlatform = null }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [ship, setShip] = useState({ courier: "", tracking: "", cost: "" });
  const [errors, setErrors] = useState({});
  const [reason, setReason] = useState("");
  const [note, setNote] = useState((priv && priv.admin_note) || "");
  useEffect(() => {
    setShip({ courier: o.courier || "", tracking: o.tracking_no || "", cost: priv && priv.actual_shipping_cost != null ? String(priv.actual_shipping_cost) : (o.free_shipping || Number(o.shipping_fee) === 0 ? "" : String(o.shipping_fee)) });
    setErrors({});
  }, [o.id, o.status, o.payment_status, priv && priv.actual_shipping_cost]);
  const run = async (name, args, okText) => {
    setBusy(true); setMsg(null);
    const r = await onAct(name, args);
    setBusy(false);
    setMsg(r.ok ? { text: okText } : { text: r.error || "Something went wrong.", bad: true });
  };
  const lapsed = o.payment_status === "pending" && new Date(o.expires_at).getTime() <= Date.now();
  const expiredLate = (o.status === "cancelled" && o.payment_status === "expired") || lapsed;
  const unpaid = (o.payment_status === "pending" && !lapsed) || o.payment_status === "claimed";
  const paid = o.payment_status === "paid";
  const phone = normalizePhone(o.customer_phone) || o.customer_phone;
  const field = { borderColor: OD.line, background: OD.deep, color: OD.ink };
  const label = (t) => <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: OD.dim }}>{t}</p>;
  const events = [...(o.order_events || [])].sort((x, y) => new Date(x.created_at) - new Date(y.created_at));
  const trackingText = o.tracking_no ? renderMessage(shipTemplate, { name: o.customer_name, tracking: o.tracking_no, store: storeLink, courier: o.courier, trackLink: trackLinkFor(o.courier, o.tracking_no) }) : "";
  return (
    <div data-order-detail={o.id} className="pt-4 mt-3 border-t space-y-5" style={{ borderColor: OD.line }}>
      <div>
        {label("Customer")}
        <p className="text-sm" style={{ color: OD.ink }}>{o.customer_name}</p>
        <p data-order-platform="" className="text-xs mt-0.5" style={{ color: OD.mute }}>Bought from: {sourceLabel(o.source)}</p>
        <p className="text-xs mt-0.5" style={{ color: OD.mute }}>{formatPhone(phone)} · {o.customer_email || "Guest, no account"}</p>
        <p className="text-xs mt-2 leading-relaxed" style={{ color: OD.mute }}>{[o.ship_line1, o.ship_line2, `${o.ship_postcode} ${o.ship_city}`, o.ship_state, o.ship_country].filter(Boolean).join(", ")}</p>
        {o.customer_note && <p data-order-note-from-customer="" className="text-xs mt-2 italic" style={{ color: OD.gold }}>"{o.customer_note}"</p>}
        <a data-whatsapp-customer="" href={waChatLink(phone, "")} target="_blank" rel="noopener noreferrer" className="inline-block mt-2 text-xs underline" style={{ color: OD.gold }}>WhatsApp {o.customer_name.split(" ")[0]}</a>
        {o.guest_token && storeLink && <a data-guest-order-link="" href={waChatLink(phone, `Hi ${o.customer_name.split(" ")[0]}! Here's your order ${o.order_number}: ${storeLink}#track=${o.guest_token}`)} target="_blank" rel="noopener noreferrer" className="block mt-2 text-xs underline" style={{ color: OD.gold }}>Send them their order link</a>}
      </div>

      <div>
        {label("Pieces")}
        {(o.order_items || []).map((li) => (
          <div key={li.id} className="flex justify-between gap-3 py-1.5 text-sm" style={{ color: OD.ink }}>
            <span className="min-w-0 truncate">{li.title}{li.size ? ` · ${li.size}` : ""}</span><span className="shrink-0" style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{rm(li.price)}</span>
          </div>
        ))}
        <div className="flex justify-between text-xs pt-2 mt-1 border-t" style={{ borderColor: OD.line, color: OD.mute }}><span>Shipping ({o.shipping_zone === "east" ? "East" : "West"} Malaysia{o.free_shipping ? ", free" : ""})</span><span>{Number(o.shipping_fee) === 0 ? "Free" : rm(o.shipping_fee)}</span></div>
        <div className="flex justify-between text-sm pt-1.5" style={{ color: OD.ink }}><span>Customer pays</span><strong data-order-total="">{rm(o.total)}</strong></div>
      </div>

      {(unpaid || expiredLate) && (
        <div data-payment-block="" className="rounded-lg border p-4" style={{ borderColor: OD.gold, background: "#1C1810" }}>
          {label("Payment")}
          {o.payment_status === "claimed" && <p className="text-sm mb-3" style={{ color: OD.ink }}>The customer says they've paid. Check your bank for <strong>{rm(o.total)}</strong> with reference <strong>{o.order_number}</strong> before you confirm.</p>}
          {o.payment_status === "pending" && !lapsed && <p className="text-sm mb-3" style={{ color: OD.ink }}>Waiting for <strong>{rm(o.total)}</strong>, reference <strong>{o.order_number}</strong>. The hold runs out in {timeLeft(o.expires_at)}. If the money has already arrived, you can confirm it now.</p>}
          {expiredLate && <p className="text-sm mb-3" style={{ color: OD.mute }}>This order expired. If the customer paid late, you can reopen it. It works if the pieces are still free.</p>}
          {unpaid && (
            <div className="mb-3">
              <SendPaymentButton qrUrl={settings && settings.payment_qr_url} hint="Add your payment QR in Checkout > Settings above to send it with the invoice."
                text={paymentText({ shopName, customerName: o.customer_name, reference: o.order_number, lines: (o.order_items || []).map((li) => ({ title: li.title, size: li.size, price: li.price })), shipping: o.shipping_fee, shippingLabel: `${o.shipping_zone === "east" ? "East" : "West"} Malaysia`, total: o.total, instructions: settings && settings.payment_instructions })}
                className="w-full text-sm py-2.5 rounded-lg border" style={{ borderColor: OD.gold, color: OD.gold, background: "transparent" }} />
            </div>
          )}
          <ConfirmButton data-action="mark-paid" disabled={busy} label={expiredLate ? "Reopen and mark as paid" : "Mark as paid"} confirmLabel="Tap again: I've checked my bank" onConfirm={() => run("admin_mark_paid", { p_order: o.id }, "Marked as paid. The sale is now in Sales and the customer is saved.")}
            className="w-full text-sm font-semibold py-2.5 rounded-lg" style={{ background: OD.gold, color: OD.deep, opacity: busy ? 0.5 : 1 }} />
        </div>
      )}
      {paid && o.paid_at && <p data-paid-note="" className="text-xs" style={{ color: OD.gold }}>Paid on {fmtWhen(o.paid_at)}. The sale is in your Sales tab.</p>}
      {paid && <DelistNote items={(o.order_items || []).map((li) => items.find((it) => it.id === li.item_id)).filter(Boolean)} onSetPlatform={onSetPlatform} />}

      {paid && ["processing", "shipped", "delivered"].includes(o.status) && (
        <div data-ship-block="">
          {label(o.status === "processing" ? "Ship it" : "Shipping details")}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <input list="rv-couriers" name="courier" value={ship.courier} onChange={(e) => setShip({ ...ship, courier: e.target.value })} placeholder="Courier" aria-label="Courier" className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={field} />
              <datalist id="rv-couriers">{COURIERS.map((c) => <option key={c} value={c} />)}</datalist>
              {errors.courier && <p role="alert" className="text-[11px] mt-1" style={{ color: OD.red }}>{errors.courier}</p>}
            </div>
            <div>
              <input name="tracking" value={ship.tracking} maxLength={60} onChange={(e) => setShip({ ...ship, tracking: e.target.value })} placeholder="Tracking number" aria-label="Tracking number" className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={{ ...field, fontFamily: "'IBM Plex Mono', monospace" }} />
              {errors.tracking && <p role="alert" className="text-[11px] mt-1" style={{ color: OD.red }}>{errors.tracking}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-xs" style={{ color: OD.mute }}>Courier charged you RM</span>
            <input name="cost" type="number" inputMode="decimal" min="0" value={ship.cost} onChange={(e) => setShip({ ...ship, cost: e.target.value })} placeholder="optional" aria-label="Courier cost" className="w-24 px-3 py-2 rounded-lg border text-xs outline-none" style={field} />
          </div>
          {errors.cost && <p role="alert" className="text-[11px] mt-1" style={{ color: OD.red }}>{errors.cost}</p>}
          <p data-shipping-note="" className="text-[11px] mt-1.5" style={{ color: OD.dim }}>{shippingNote(o, ship.cost)}</p>
          <button data-action="ship" disabled={busy} onClick={() => {
            const er = validateShipping(ship); setErrors(er);
            if (Object.keys(er).length) return;
            run("admin_ship_order", { p_order: o.id, p_courier: ship.courier.trim(), p_tracking: ship.tracking.trim(), p_actual_cost: String(ship.cost).trim() === "" ? null : Number(ship.cost) }, o.status === "processing" ? "Marked as shipped. The customer can see the tracking number." : "Shipping details saved.");
          }} className="mt-3 w-full text-sm font-semibold py-2.5 rounded-lg" style={{ background: OD.gold, color: OD.deep, opacity: busy ? 0.5 : 1 }}>{o.status === "processing" ? "Mark as shipped" : "Save shipping details"}</button>
          {o.tracking_no && (
            <a data-whatsapp-tracking="" href={waChatLink(phone, trackingText)} target="_blank" rel="noopener noreferrer" className="block text-center mt-2 text-sm py-2.5 rounded-lg border" style={{ borderColor: OD.line, color: OD.gold, textDecoration: "none" }}>Send tracking on WhatsApp</a>
          )}
        </div>
      )}

      {paid && (o.status === "shipped" || o.status === "delivered") && (
        <div className="flex gap-2">
          {o.status === "shipped" && <button data-action="delivered" disabled={busy} onClick={() => run("admin_advance_order", { p_order: o.id, p_to: "delivered" }, "Marked as delivered.")} className="flex-1 text-sm py-2.5 rounded-lg border" style={{ borderColor: OD.line, color: OD.ink }}>Mark delivered</button>}
          <button data-action="completed" disabled={busy} onClick={() => run("admin_advance_order", { p_order: o.id, p_to: "completed" }, "Order completed.")} className="flex-1 text-sm py-2.5 rounded-lg border" style={{ borderColor: OD.line, color: OD.ink }}>Mark completed</button>
        </div>
      )}

      {["placed", "processing"].includes(o.status) && (
        <div>
          {label(paid ? "Cancel and refund" : "Cancel this order")}
          <p className="text-[11px] mb-2" style={{ color: OD.dim }}>{paid ? "The pieces go back on sale and the sale is removed from Sales. Refund the customer yourself." : "The pieces are released straight away."}</p>
          <input name="reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional, shown to you only)" aria-label="Reason for cancelling" className="w-full px-3 py-2 rounded-lg border text-xs outline-none mb-2" style={field} />
          <ConfirmButton data-action="cancel" disabled={busy} label={paid ? "Cancel and refund" : "Cancel order"} confirmLabel="Tap again to confirm" onConfirm={() => run("admin_cancel_order", { p_order: o.id, p_reason: reason.trim() || null }, paid ? "Cancelled. The pieces are back on sale and the sale is removed." : "Order cancelled and the pieces released.")}
            className="w-full text-sm py-2.5 rounded-lg border" style={{ borderColor: OD.line, color: OD.red }} />
        </div>
      )}

      {msg && <p data-order-msg="" role="status" className="text-sm" style={{ color: msg.bad ? OD.red : OD.gold }}>{msg.bad ? "" : "✓ "}{msg.text}</p>}

      <div>
        {label("Your private note")}
        <textarea name="note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Private note" className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={field} />
        <button data-action="save-note" onClick={() => onSaveNote(o.id, note)} className="mt-1.5 text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: OD.line, color: OD.gold }}>Save note</button>
      </div>

      <div>
        {label("History")}
        <ol data-order-history="">
          {events.map((ev) => (
            <li key={ev.id} className="flex justify-between gap-3 py-1.5 text-xs border-b" style={{ borderColor: OD.line, color: OD.mute }}><span>{ev.label}</span><span className="shrink-0">{fmtWhen(ev.created_at)}</span></li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function CheckoutSettings({ settings, checkoutOpen, onSave, onToggle, onUploadQr }) {
  const init = (st) => ({ payment: (st && st.payment_instructions) || "", qr: (st && st.payment_qr_url) || "", west: st ? String(st.ship_west) : "7.5", east: st ? String(st.ship_east) : "15", freeMin: st ? (st.free_ship_min != null ? String(st.free_ship_min) : "") : "30", hold: st ? String(st.hold_hours) : "24" });
  const [qrBusy, setQrBusy] = useState(false);
  const [qrErr, setQrErr] = useState("");
  async function pickQr(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file || !onUploadQr) return;
    setQrErr(""); setQrBusy(true);
    try { const url = await onUploadQr(file); setF((p) => ({ ...p, qr: url })); }
    catch (err) { setQrErr(err && err.message ? err.message : "Couldn't upload the QR picture."); }
    setQrBusy(false);
  }
  const hasPayment = !!settings && String(settings.payment_instructions || "").trim() !== "";
  const [f, setF] = useState(init(settings));
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [open, setOpen] = useState(!hasPayment);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(init(settings)); }, [settings && settings.updated_at, !!settings]);
  const field = { borderColor: OD.line, background: OD.deep, color: OD.ink };
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  async function save() {
    const er = validateSettings(f); setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true); const r = await onSave(f); setBusy(false);
    setMsg(r.ok ? { text: "Saved." } : { text: r.error || "Couldn't save.", bad: true });
  }
  async function toggle(next) {
    setBusy(true); const r = await onToggle(next); setBusy(false);
    setMsg(r.ok ? { text: next ? "Checkout is open. Customers can now order." : "Checkout is closed." } : { text: r.error || "Couldn't change that.", bad: true });
  }
  const num = (k, label, ph) => (
    <label className="block"><span className="block text-[10px] uppercase tracking-wide mb-1" style={{ color: OD.dim }}>{label}</span>
      <input name={k} type="number" inputMode="decimal" min="0" value={f[k]} onChange={set(k)} placeholder={ph} className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={field} />
      {errors[k] && <span role="alert" className="block text-[11px] mt-1" style={{ color: OD.red }}>{errors[k]}</span>}</label>
  );
  return (
    <div data-checkout-settings="" className="rounded-xl border p-5" style={{ background: OD.card, borderColor: OD.line }}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold" style={{ color: OD.ink, fontFamily: "'Fraunces', serif" }}>Checkout</h2>
          <p data-checkout-state="" className="text-xs mt-0.5" style={{ color: checkoutOpen ? OD.gold : OD.mute }}>{checkoutOpen ? "Open: customers can order" : "Closed: customers can only browse and WhatsApp you"}</p>
        </div>
        <button data-settings-toggle="" onClick={() => setOpen(!open)} className="text-xs px-3 py-1.5 rounded-lg border shrink-0" style={{ borderColor: OD.line, color: OD.gold }}>{open ? "Hide settings" : "Settings"}</button>
      </div>
      {open && (
        <div className="mt-4 space-y-4">
          <label className="block"><span className="block text-[10px] uppercase tracking-wide mb-1" style={{ color: OD.dim }}>How customers pay (shown after they place an order)</span>
            <textarea name="payment" rows={4} maxLength={1500} value={f.payment} onChange={set("payment")} placeholder={"DuitNow ID: 01x-xxxxxxx\nBank: Maybank 1234 5678 9012\nName: Your Name"} className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={field} />
            {errors.payment && <span role="alert" className="block text-[11px] mt-1" style={{ color: OD.red }}>{errors.payment}</span>}</label>
          <div data-payment-qr-setting="">
            <span className="block text-[10px] uppercase tracking-wide mb-1" style={{ color: OD.dim }}>Payment QR picture (optional, shown with your bank details)</span>
            <div className="flex items-center gap-3">
              {f.qr && <img data-payment-qr-preview="" src={f.qr} alt="Your payment QR" className="w-24 h-24 object-contain rounded-lg border" style={{ borderColor: OD.line, background: "#fff" }} />}
              <div className="flex flex-col gap-2">
                <label className="text-xs px-3 py-1.5 rounded-lg border cursor-pointer inline-block" style={{ borderColor: OD.line, color: OD.gold, opacity: qrBusy ? 0.5 : 1 }}>
                  {qrBusy ? "Uploading..." : f.qr ? "Change QR picture" : "Upload QR picture"}
                  <input data-payment-qr-input="" type="file" accept="image/*" disabled={qrBusy} onChange={pickQr} className="hidden" />
                </label>
                {f.qr && <button type="button" data-payment-qr-remove="" onClick={() => setF((p) => ({ ...p, qr: "" }))} className="text-xs text-left" style={{ color: OD.mute }}>Remove QR</button>}
              </div>
            </div>
            {qrErr && <p role="alert" className="text-[11px] mt-1" style={{ color: OD.red }}>{qrErr}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {num("west", "West Malaysia shipping (RM)", "7.5")}{num("east", "East Malaysia shipping (RM)", "15")}
            {num("freeMin", "Free shipping from (RM)", "blank = never")}{num("hold", "Hold unpaid pieces (hours)", "24")}
          </div>
          <button data-action="save-settings" disabled={busy} onClick={save} className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: OD.gold, color: OD.deep, opacity: busy ? 0.5 : 1 }}>Save settings</button>
        </div>
      )}
      <div className="mt-4 pt-4 border-t" style={{ borderColor: OD.line }}>
        {checkoutOpen ? (
          <button data-action="close-checkout" disabled={busy} onClick={() => toggle(false)} className="text-xs px-4 py-2 rounded-lg border" style={{ borderColor: OD.line, color: OD.red }}>Close checkout</button>
        ) : (
          <ConfirmButton data-action="open-checkout" disabled={busy || !hasPayment} label="Open checkout to customers" confirmLabel="Tap again to open it to customers" onConfirm={() => toggle(true)} className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: hasPayment ? OD.gold : "#2A2A2F", color: hasPayment ? OD.deep : OD.dim }} />
        )}
        {!checkoutOpen && !hasPayment && <p data-open-blocked="" className="text-[11px] mt-2" style={{ color: OD.dim }}>Save your payment details first. Customers need to know where to pay.</p>}
        {msg && <p data-settings-msg="" role="status" className="text-xs mt-2" style={{ color: msg.bad ? OD.red : OD.gold }}>{msg.bad ? "" : "✓ "}{msg.text}</p>}
      </div>
    </div>
  );
}

function OrdersTab({ orders, privateById, settings, shopName, checkoutOpen, shipTemplate, storeLink, onRefresh, onAct, onSaveNote, onSaveSettings, onToggleCheckout, onUploadQr, items = [], onSetPlatform = null }) {
  const [filter, setFilter] = useState("todo");
  const [openId, setOpenId] = useState(null);
  const list = orders || [];
  const counts = { todo: 0, waiting: 0, shipped: 0, done: 0, all: list.length };
  list.forEach((o) => { counts[orderBucket(o)] += 1; });
  const base = filter === "all" ? list : list.filter((o) => orderBucket(o) === filter);
  // the order you have open stays on screen even after an action moves it to another list, so you can read the confirmation and use the next button
  const pinned = openId ? list.find((o) => o.id === openId) : null;
  const shown = pinned && !base.some((o) => o.id === openId) ? [pinned, ...base] : base;
  const chips = [["todo", "To do"], ["waiting", "Awaiting payment"], ["shipped", "Shipped"], ["done", "Done"], ["all", "All"]];
  const empty = { todo: "Nothing needs you right now.", waiting: "No orders are waiting for payment.", shipped: "Nothing is on its way.", done: "No finished orders yet.", all: "No orders yet." }[filter];
  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <CheckoutSettings settings={settings} checkoutOpen={checkoutOpen} onSave={onSaveSettings} onToggle={onToggleCheckout} onUploadQr={onUploadQr} />
      <div className="rounded-xl border p-5" style={{ background: OD.card, borderColor: OD.line }}>
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className="text-sm font-semibold" style={{ color: OD.ink, fontFamily: "'Fraunces', serif" }}>Orders</h2>
          <button data-action="refresh-orders" onClick={onRefresh} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: OD.line, color: OD.gold }}>Refresh</button>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 mb-4">
          {chips.map(([k, l]) => (
            <button key={k} data-filter={k} onClick={() => setFilter(k)} className="shrink-0 text-xs px-3 py-1.5 rounded-lg border whitespace-nowrap"
              style={{ borderColor: filter === k ? OD.gold : OD.line, color: filter === k ? OD.gold : OD.mute, background: filter === k ? "#241F13" : "transparent" }}>{l} ({counts[k]})</button>
          ))}
        </div>
        {orders === null && <p className="text-xs py-6 text-center" style={{ color: OD.dim }}>Loading…</p>}
        {orders !== null && shown.length === 0 && <p data-orders-empty="" className="text-xs py-6 text-center" style={{ color: OD.dim }}>{empty}</p>}
        <div className="space-y-2">
          {shown.map((o) => {
            const bucket = orderBucket(o), isOpen = openId === o.id, lapsed = o.payment_status === "pending" && new Date(o.expires_at).getTime() <= Date.now();
            return (
              <div key={o.id} data-order-card={o.id} className="rounded-xl border p-3" style={{ borderColor: bucket === "todo" ? OD.gold : OD.line, background: OD.deep }}>
                <button data-order-toggle="" onClick={() => setOpenId(isOpen ? null : o.id)} className="w-full text-left">
                  <div className="flex justify-between gap-3 text-sm" style={{ color: OD.ink }}>
                    <span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{o.order_number} · {o.customer_name}</span><span>{rm(o.total)}</span>
                  </div>
                  <div className="flex justify-between gap-3 text-xs mt-1" style={{ color: OD.mute }}>
                    <span className="truncate">{(o.order_items || []).map((i) => i.title).join(", ")}</span>
                    <span data-order-label="" className="shrink-0" style={{ color: bucket === "todo" ? OD.gold : OD.mute }}>{lapsed ? "Expired" : orderLabel(o)}</span>
                  </div>
                  <p className="text-[11px] mt-1" style={{ color: OD.dim }}>{fmtWhen(o.created_at)}{o.tracking_no ? ` · ${o.courier || ""} ${o.tracking_no}` : ""}</p>
                </button>
                {isOpen && <OrderDetail o={o} priv={privateById[o.id]} settings={settings} shopName={shopName} shipTemplate={shipTemplate} storeLink={storeLink} onAct={onAct} onSaveNote={onSaveNote} items={items} onSetPlatform={onSetPlatform} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function CustomersTab({ customers, txns, messages, storeLink, onRename, onDelete, onSaveMessages, onAdd }) {
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [addPhone, setAddPhone] = useState("");
  const [addName, setAddName] = useState("");
  const [addMsg, setAddMsg] = useState(null);
  const [editId, setEditId] = useState(null);
  const [editName, setEditName] = useState("");
  const [confirmId, setConfirmId] = useState(null);
  const [shipDraft, setShipDraft] = useState(messages.ship || DEFAULT_SHIP_MESSAGE);
  const [promoDraft, setPromoDraft] = useState(messages.promo || DEFAULT_PROMO_MESSAGE);
  const [deliveredDraft, setDeliveredDraft] = useState(messages.delivered || DEFAULT_DELIVERED_MESSAGE);
  const [savedAt, setSavedAt] = useState(0);
  useEffect(() => { setShipDraft(messages.ship || DEFAULT_SHIP_MESSAGE); setPromoDraft(messages.promo || DEFAULT_PROMO_MESSAGE); setDeliveredDraft(messages.delivered || DEFAULT_DELIVERED_MESSAGE); }, [messages.ship, messages.promo, messages.delivered]);
  const stats = useMemo(() => customerStats(customers, txns), [customers, txns]);
  const q = search.trim().toLowerCase();
  const qd = search.replace(/\D/g, "");
  const shown = customers.filter((c) => !q || c.name.toLowerCase().includes(q) || (qd.length >= 3 && c.phone.includes(qd.startsWith("0") ? "60" + qd.slice(1) : qd)));
  const promoTemplate = messages.promo || DEFAULT_PROMO_MESSAGE;
  const card = { background: "#17171A", borderColor: "#2A2A2F" };
  const input = { borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" };
  function exportCsv() {
    const blob = new Blob(["\uFEFF", customersToCsv(customers, stats)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "ravuno-customers.csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  async function addOne() {
    const phone = normalizePhone(addPhone);
    if (!phone) { setAddMsg({ bad: true, text: "That number looks incomplete." }); return; }
    const r = await onAdd(phone, addName);
    if (!r.ok) { setAddMsg({ bad: true, text: "Couldn't save, try again." }); return; }
    setAddMsg({ text: r.existed ? "Already in your list, details updated." : `Saved${addName.trim() ? " " + addName.trim() : ""}.` });
    setAddPhone(""); setAddName("");
  }
  async function save() {
    const ok = await onSaveMessages(shipDraft.trim(), promoDraft.trim(), deliveredDraft.trim());
    if (ok) setSavedAt(Date.now());
  }
  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="rounded-xl border p-5" style={card} data-customers-messages="">
        <h2 className="text-sm font-semibold mb-1" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Messages you send</h2>
        <p className="text-xs mb-4" style={{ color: "#8C8A85" }}>Use {"{name}"} for the buyer's name, {"{tracking}"} for the tracking number and {"{store}"} for your storefront link.</p>
        <label className="block mb-3">
          <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Shipping message</span>
          <textarea value={shipDraft} onChange={(e) => setShipDraft(e.target.value)} maxLength={1000} rows={6} aria-label="Shipping message"
            className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={input} />
        </label>
        <label className="block mb-3">
          <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Delivered message</span>
          <textarea value={deliveredDraft} onChange={(e) => setDeliveredDraft(e.target.value)} maxLength={1000} rows={4} aria-label="Delivered message"
            className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={input} />
        </label>
        <label className="block mb-3">
          <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Promo message</span>
          <textarea value={promoDraft} onChange={(e) => setPromoDraft(e.target.value)} maxLength={1000} rows={3} aria-label="Promo message"
            className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={input} />
        </label>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={save} className="text-xs font-semibold px-3 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C" }}>Save messages</button>
          <button onClick={() => { setShipDraft(DEFAULT_SHIP_MESSAGE); setPromoDraft(DEFAULT_PROMO_MESSAGE); setDeliveredDraft(DEFAULT_DELIVERED_MESSAGE); }} className="text-xs font-medium px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#8C8A85" }}>Reset to default</button>
          {savedAt > 0 && <span className="text-[11px]" style={{ color: "#C9A567" }}>Saved</span>}
        </div>
      </div>

      <div className="rounded-xl border p-5" style={card}>
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className="text-sm font-semibold" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Customers <span className="text-xs font-normal" style={{ color: "#75726C" }}>{customers.length}</span></h2>
          <div className="flex items-center gap-2">
            <button onClick={() => { setAdding(!adding); setAddMsg(null); }} data-add-customer-toggle="" className="text-xs font-semibold px-3 py-1.5 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C" }}>{adding ? "Close" : "Add customer"}</button>
            <button onClick={exportCsv} disabled={customers.length === 0} className="text-xs font-medium px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9A567", opacity: customers.length === 0 ? 0.4 : 1 }}>Export CSV</button>
          </div>
        </div>
        <p className="text-[11px] mb-3" style={{ color: "#75726C" }}>Only message people who bought from you or said they're happy to hear from you.</p>
        {adding && (
          <div data-add-customer="" className="rounded-xl border p-3 mb-3" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
            <div className="grid grid-cols-2 gap-2">
              <input type="tel" inputMode="tel" value={addPhone} onChange={(e) => { setAddPhone(e.target.value); setAddMsg(null); }} aria-label="New customer WhatsApp number" placeholder="WhatsApp 011-2345 6789"
                className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={{ borderColor: addMsg && addMsg.bad ? "#C9695E" : "#2A2A2F", background: "#17171A", color: "#F2F0EA" }} />
              <input value={addName} maxLength={80} onChange={(e) => { setAddName(e.target.value); setAddMsg(null); }} aria-label="New customer name" placeholder="Name"
                className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={input} />
            </div>
            <div className="flex items-center gap-3 mt-2.5">
              <button onClick={addOne} disabled={!addPhone.trim()} className="text-xs font-semibold px-3 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C", opacity: addPhone.trim() ? 1 : 0.4 }}>Save customer</button>
              {addMsg && <span className="text-[11px]" style={{ color: addMsg.bad ? "#C9695E" : "#C9A567" }}>{addMsg.text}</span>}
            </div>
          </div>
        )}
        {customers.length > 0 && (
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or number" aria-label="Search customers"
            className="w-full px-3 py-2 rounded-lg border text-xs outline-none mb-3" style={input} />
        )}
        <div className="space-y-2">
          {shown.map((c) => {
            const st = stats[c.id] || { orders: 0, spent: 0, last: null };
            const link = waChatLink(c.phone, renderMessage(promoTemplate, { name: c.name, store: storeLink }));
            return (
              <div key={c.id} data-customer-row="" className="rounded-xl border p-3" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate" style={{ color: "#F2F0EA" }}>{c.name || "No name"}</p>
                    <p className="text-xs" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>{formatPhone(c.phone)}</p>
                    <p className="text-[11px] mt-0.5" style={{ color: "#75726C" }}>
                      {st.orders} order{st.orders === 1 ? "" : "s"} · RM{st.spent}{st.last ? ` · last ${new Date(st.last).toLocaleDateString(undefined, { day: "2-digit", month: "short" })}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5 shrink-0">
                    <a data-customer-message="" href={link} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold px-3 py-1.5 rounded-lg text-center" style={{ background: "#C9A567", color: "#0B0B0C", textDecoration: "none" }}>Message</a>
                    <button onClick={() => { setEditId(editId === c.id ? null : c.id); setEditName(c.name); setConfirmId(null); }} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#8C8A85" }}>Edit</button>
                  </div>
                </div>
                {editId === c.id && (
                  <div className="mt-3 pt-3 border-t flex flex-wrap items-center gap-2" style={{ borderColor: "#232327" }}>
                    <input value={editName} maxLength={80} onChange={(e) => setEditName(e.target.value)} aria-label="Edit customer name" placeholder="Name" className="flex-1 min-w-[8rem] px-3 py-2 rounded-lg border text-xs outline-none" style={input} />
                    <button onClick={() => { onRename(c.id, editName); setEditId(null); }} className="text-xs font-semibold px-3 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C" }}>Save</button>
                    <button onClick={() => { if (confirmId === c.id) { onDelete(c.id); setEditId(null); setConfirmId(null); } else setConfirmId(c.id); }}
                      className="text-xs font-medium px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>{confirmId === c.id ? "Tap again to delete" : "Delete"}</button>
                  </div>
                )}
              </div>
            );
          })}
          {customers.length === 0 && (
            <p className="text-xs text-center py-6" style={{ color: "#75726C" }}>No customers yet. Tap Add customer, or add a name and WhatsApp number at POS when you sell.</p>
          )}
          {customers.length > 0 && shown.length === 0 && <p className="text-xs text-center py-4" style={{ color: "#75726C" }}>No match.</p>}
        </div>
      </div>
    </div>
  );
}

function AnnouncementCard({ storefront, onSave }) {
  const [text, setText] = useState(storefront.announcement || "");
  const [saved, setSaved] = useState(false);
  useEffect(() => { setText(storefront.announcement || ""); }, [storefront.announcement]);
  return (
    <div className="rounded-xl border p-5" style={OWNER_CARD}>
      <h2 className="text-sm font-semibold mb-2" style={OWNER_H2}>Moving label</h2>
      <p className="text-xs mb-3" style={{ color: "#8C8A85" }}>A strip of text that scrolls across your storefront, below your logo and above the banner. Leave it empty to hide it.</p>
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={160} placeholder="Free shipping min. RM30"
        className="w-full px-3 py-2 rounded-lg border text-sm outline-none mb-3" style={OWNER_INPUT} />
      <button onClick={async () => { const ok = await onSave({ announcement: text.trim() || null }, { announcement: text.trim() }); setSaved(!!ok); setTimeout(() => setSaved(false), 1500); }}
        className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C" }}>{saved ? "Saved ✓" : "Save"}</button>
    </div>
  );
}

// the storefront promo: a headline, a deal section and a free-shipping bar. Off until the seller turns it on.
function PromoCard({ storefront, items, collections, onSave }) {
  const from = (p) => ({ on: !!(p && p.on), headline: (p && p.headline) || "", subtext: (p && p.subtext) || "", button: (p && p.button) || "", price: p && p.price != null ? String(p.price) : "" });
  const [d, setD] = useState(() => from(storefront.promo));
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { setD(from(storefront.promo)); }, [JSON.stringify(storefront.promo || null)]);
  const set = (k) => (e) => { const v = e.target.value; setD((p) => ({ ...p, [k]: v })); };
  const price = Math.round(Number(d.price) * 100) / 100;
  const matches = price > 0 ? dealPieces(items, price, { store: storefront.sale, collections }).length : 0;
  const save = async (on) => {
    if (on && !d.headline.trim()) { setError("Add a headline first."); return; }
    if (on && !(price > 0)) { setError("Add a deal price first."); return; }
    setError(""); setStatus("saving");
    const promo = { on, headline: d.headline.trim(), subtext: d.subtext.trim(), button: d.button.trim(), price: price > 0 ? price : null };
    const ok = await onSave({ promo }, { promo });
    setStatus(ok ? "saved" : ""); if (!ok) setError("Couldn't save. Try again.");
    setTimeout(() => setStatus(""), 1500);
  };
  const field = (k, label, max, placeholder, extra = {}) => (
    <label className="block mb-3">
      <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>{label}</span>
      <input data-promo-field={k} value={d[k]} onChange={set(k)} maxLength={max} placeholder={placeholder} className="w-full px-3 py-2 rounded-lg border text-sm outline-none" style={OWNER_INPUT} {...extra} />
    </label>
  );
  return (
    <div data-promo-card="" className="rounded-xl border p-5" style={OWNER_CARD}>
      <div className="flex items-center justify-between gap-3 mb-2">
        <h2 className="text-sm font-semibold" style={OWNER_H2}>Promo</h2>
        <button data-promo-toggle="" role="switch" aria-checked={d.on} onClick={() => save(!d.on)} disabled={status === "saving"} className="text-xs font-semibold px-4 py-2 rounded-lg border" style={{ borderColor: d.on ? "#C9A567" : "#2A2A2F", color: d.on ? "#C9A567" : "#8C8A85" }}>{d.on ? "On · tap to turn off" : "Off · tap to turn on"}</button>
      </div>
      <p className="text-xs mb-4" style={{ color: "#8C8A85" }}>Puts your offer at the top of your shop (in place of your banner), then every piece at the deal price, plus a bar that shows how close the customer is to free shipping.</p>
      {field("headline", "Headline", 60, "RM30 DAPAT 3 BAJU")}
      {field("subtext", "Subtext", 160, "Pos percuma seluruh Malaysia.")}
      {field("button", "Button text", 30, "Pilih 3 baju")}
      {field("price", "Deal price (RM)", 8, "10", { inputMode: "decimal" })}
      {price > 0 && <p data-promo-matches="" className="text-xs mb-3" style={{ color: matches ? "#8C8A85" : "#C9695E" }}>{matches === 1 ? "1 piece is" : `${matches} pieces are`} at {fmtRM(price)} right now.{matches ? "" : " The deal section stays hidden until there is one."}</p>}
      {error && <p role="alert" className="text-xs mb-3" style={{ color: "#C9695E" }}>{error}</p>}
      <button data-promo-save="" onClick={() => save(d.on)} disabled={status === "saving"} className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C" }}>{status === "saving" ? "Saving…" : status === "saved" ? "Saved ✓" : "Save"}</button>
    </div>
  );
}

const LINK_CHOICES = [["", "No link"], ["shop", "Shop (all pieces)"], ["sale", "Sale page"], ["faq", "FAQ page"], ["collections", "All collections"]];

function BannerSlidesCard({ storefront, items, collections, onSaveBanners, onUploadImage }) {
  const slides = storefront.banners && storefront.banners.length ? storefront.banners : storefront.bannerUrl ? [{ url: storefront.bannerUrl, link: "" }] : [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [urlDraft, setUrlDraft] = useState({});
  const fileRef = useRef(null);
  const showing = (items || []).filter((x) => x.status !== "sold" && x.showOnStorefront);
  async function addFiles(fileList) {
    setBusy(true); setError("");
    try {
      const next = [...slides];
      for (const f of Array.from(fileList)) {
        if (next.length >= 6) break;
        next.push({ url: await onUploadImage(f), link: "" });
      }
      await onSaveBanners(next);
    } catch (e) { setError("Couldn't upload that picture. Try a smaller one."); } finally { setBusy(false); }
  }
  const move = (i, d) => { const next = [...slides]; const j = i + d; if (j < 0 || j >= next.length) return; [next[i], next[j]] = [next[j], next[i]]; onSaveBanners(next); };
  const remove = (i) => onSaveBanners(slides.filter((_, k) => k !== i));
  const setLink = (i, link) => onSaveBanners(slides.map((s, k) => (k === i ? { ...s, link } : s)));
  return (
    <div className="rounded-xl border p-5" style={OWNER_CARD}>
      <h2 className="text-sm font-semibold mb-2" style={OWNER_H2}>Top banner slides</h2>
      <p className="text-xs mb-3" style={{ color: "#8C8A85" }}>Up to 6 pictures that slide every few seconds. Choose where each one takes customers when tapped. Best size: 1200 × 800 px (3:2), with the main subject near the centre.</p>
      {slides.length === 0 && (
        <div className="w-full rounded-lg border-2 border-dashed flex items-center justify-center mb-3" style={{ borderColor: "#2A2A2F", aspectRatio: "3 / 2" }}><ImageIcon size={20} style={{ color: "#75726C" }} /></div>
      )}
      <div className="space-y-4 mb-3">
        {slides.map((s, i) => {
          const link = s.link || "";
          const kind = link.startsWith("url:") ? "url" : link;
          return (
            <div key={`${s.url}-${i}`} className="rounded-lg border p-3" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
              <img src={s.url} alt="" className="w-full rounded mb-3 object-cover" style={{ aspectRatio: "3 / 2" }} />
              <p className="text-[10px] uppercase tracking-wide mb-1" style={{ color: "#75726C" }}>Tapping slide {i + 1} opens</p>
              <select value={kind} onChange={(e) => setLink(i, e.target.value === "url" ? "url:" : e.target.value)} className="w-full px-3 py-2 rounded-lg border text-xs outline-none mb-2" style={OWNER_INPUT}>
                {LINK_CHOICES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                <option value="url">A web address…</option>
                {collections.length > 0 && <optgroup label="A collection">{collections.map((c) => <option key={c.id} value={`collection:${c.id}`}>{c.title}</option>)}</optgroup>}
                {showing.length > 0 && <optgroup label="A piece">{showing.map((x) => <option key={x.id} value={`item:${x.id}`}>{productTitle(x)}</option>)}</optgroup>}
              </select>
              {kind === "url" && (
                <input value={urlDraft[i] != null ? urlDraft[i] : link.slice(4)} onChange={(e) => setUrlDraft((d) => ({ ...d, [i]: e.target.value }))}
                  onBlur={() => { const v = (urlDraft[i] != null ? urlDraft[i] : link.slice(4)).trim(); if (/^https:\/\/\S+$/.test(v)) setLink(i, `url:${v}`); }}
                  placeholder="https://…" className="w-full px-3 py-2 rounded-lg border text-xs outline-none mb-2" style={OWNER_INPUT} />
              )}
              <div className="flex items-center gap-2">
                <button onClick={() => move(i, -1)} disabled={i === 0} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA", opacity: i === 0 ? 0.35 : 1 }}>↑</button>
                <button onClick={() => move(i, 1)} disabled={i === slides.length - 1} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA", opacity: i === slides.length - 1 ? 0.35 : 1 }}>↓</button>
                <button onClick={() => remove(i)} className="text-xs px-3 py-1.5 rounded-lg border ml-auto" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>Remove</button>
              </div>
            </div>
          );
        })}
      </div>
      {error && <p className="text-xs mb-2" style={{ color: "#C9695E" }}>{error}</p>}
      <button onClick={() => fileRef.current && fileRef.current.click()} disabled={busy || slides.length >= 6}
        className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C", opacity: (busy || slides.length >= 6) ? 0.5 : 1 }}>
        {busy ? "Uploading…" : slides.length >= 6 ? "6 slides is the maximum" : "Add slide pictures"}
      </button>
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { if (e.target.files && e.target.files.length) addFiles(e.target.files); e.target.value = ""; }} />
    </div>
  );
}

function FaqCard({ storefront, onSave }) {
  const [rows, setRows] = useState(storefront.faq || []);
  const [saved, setSaved] = useState(false);
  useEffect(() => { setRows(storefront.faq || []); }, [storefront.faq]);
  const edit = (i, key, v) => setRows((r) => r.map((x, k) => (k === i ? { ...x, [key]: v } : x)));
  const move = (i, d) => setRows((r) => { const next = [...r]; const j = i + d; if (j < 0 || j >= next.length) return r; [next[i], next[j]] = [next[j], next[i]]; return next; });
  async function save() {
    const clean = rows.map((r) => ({ q: (r.q || "").trim(), a: (r.a || "").trim() })).filter((r) => r.q && r.a);
    const ok = await onSave({ faq: clean }, { faq: clean });
    setSaved(!!ok); setTimeout(() => setSaved(false), 1500);
  }
  return (
    <div className="rounded-xl border p-5" style={OWNER_CARD}>
      <h2 className="text-sm font-semibold mb-2" style={OWNER_H2}>FAQ</h2>
      <p className="text-xs mb-3" style={{ color: "#8C8A85" }}>Questions customers ask most. They show on your storefront's FAQ tab. Check the pre-filled answers match how you actually work.</p>
      <div className="space-y-3 mb-3">
        {rows.map((r, i) => (
          <div key={i} className="rounded-lg border p-3" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
            <input value={r.q || ""} onChange={(e) => edit(i, "q", e.target.value)} maxLength={140} placeholder="Question" className="w-full px-3 py-2 rounded-lg border text-sm outline-none mb-2" style={OWNER_INPUT} />
            <textarea value={r.a || ""} onChange={(e) => edit(i, "a", e.target.value)} maxLength={800} rows={3} placeholder="Answer" className="w-full px-3 py-2 rounded-lg border text-sm outline-none mb-2 resize-y" style={OWNER_INPUT} />
            <div className="flex items-center gap-2">
              <button onClick={() => move(i, -1)} disabled={i === 0} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA", opacity: i === 0 ? 0.35 : 1 }}>↑</button>
              <button onClick={() => move(i, 1)} disabled={i === rows.length - 1} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA", opacity: i === rows.length - 1 ? 0.35 : 1 }}>↓</button>
              <button onClick={() => setRows((x) => x.filter((_, k) => k !== i))} className="text-xs px-3 py-1.5 rounded-lg border ml-auto" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>Remove</button>
            </div>
          </div>
        ))}
        {rows.length === 0 && <p className="text-[11px]" style={{ color: "#75726C" }}>No questions yet.</p>}
      </div>
      <div className="flex items-center gap-2">
        <button onClick={() => setRows((r) => (r.length >= 30 ? r : [...r, { q: "", a: "" }]))} className="text-xs font-semibold px-4 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA" }}>Add question</button>
        <button onClick={save} className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C" }}>{saved ? "Saved ✓" : "Save FAQ"}</button>
      </div>
    </div>
  );
}

function CollectionsCard({ collections, items, onSave, onDelete, onUploadImage }) {
  const [editing, setEditing] = useState(null); // { id?, title, description, coverUrl, itemIds }
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState(null);
  const coverRef = useRef(null);
  const pickable = (items || []).filter((x) => x.status !== "sold" && (!search.trim() || productTitle(x).toLowerCase().includes(search.trim().toLowerCase())));
  const toggle = (id) => setEditing((e) => ({ ...e, itemIds: e.itemIds.includes(String(id)) ? e.itemIds.filter((x) => x !== String(id)) : [...e.itemIds, String(id)] }));
  async function save() {
    if (!editing.title.trim()) return;
    setBusy(true);
    const ok = await onSave(editing);
    setBusy(false);
    if (ok) setEditing(null);
  }
  return (
    <div className="rounded-xl border p-5" style={OWNER_CARD}>
      <h2 className="text-sm font-semibold mb-2" style={OWNER_H2}>Collections</h2>
      <p className="text-xs mb-3" style={{ color: "#8C8A85" }}>Hand-pick pieces into a themed landing page (for example "Y2K picks" or "Under RM20"). Customers find them under the Collections tab, and you can link a banner slide to one.</p>
      {!editing && (
        <>
          <div className="space-y-2 mb-3">
            {collections.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
                <div className="min-w-0">
                  <p className="text-sm truncate" style={{ color: "#F2F0EA" }}>{c.title}</p>
                  <p className="text-[11px]" style={{ color: "#75726C" }}>{c.itemIds.length} piece{c.itemIds.length === 1 ? "" : "s"}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => { setEditing({ ...c }); setSearch(""); }} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA" }}>Edit</button>
                  <button onClick={() => { if (confirmId === c.id) { onDelete(c.id); setConfirmId(null); } else setConfirmId(c.id); }} className="text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>{confirmId === c.id ? "Tap again to delete" : "Delete"}</button>
                </div>
              </div>
            ))}
            {collections.length === 0 && <p className="text-[11px]" style={{ color: "#75726C" }}>No collections yet.</p>}
          </div>
          <button onClick={() => { setEditing({ title: "", description: "", coverUrl: "", itemIds: [] }); setSearch(""); }} className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C" }}>New collection</button>
        </>
      )}
      {editing && (
        <div>
          <input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} maxLength={80} placeholder="Collection name" className="w-full px-3 py-2 rounded-lg border text-sm outline-none mb-2" style={OWNER_INPUT} />
          <textarea value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} maxLength={500} rows={2} placeholder="Short description (optional)" className="w-full px-3 py-2 rounded-lg border text-sm outline-none mb-3 resize-y" style={OWNER_INPUT} />
          <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C" }}>Cover picture (optional)</p>
          {editing.coverUrl && <img src={editing.coverUrl} alt="" className="w-full rounded-lg mb-2 object-cover" style={{ aspectRatio: "3 / 2" }} />}
          <div className="flex items-center gap-2 mb-3">
            <button onClick={() => coverRef.current && coverRef.current.click()} className="text-xs font-semibold px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA" }}>{editing.coverUrl ? "Replace cover" : "Upload cover"}</button>
            {editing.coverUrl && <button onClick={() => setEditing({ ...editing, coverUrl: "" })} className="text-xs px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>Remove</button>}
            <span className="text-[11px]" style={{ color: "#75726C" }}>Without one, the first piece's photo is used.</span>
          </div>
          <input ref={coverRef} type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) { try { const url = await onUploadImage(f); setEditing((x) => ({ ...x, coverUrl: url })); } catch (err) { /* keep editing */ } } }} />
          <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C" }}>Pieces in this collection ({editing.itemIds.length} chosen)</p>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search your pieces…" className="w-full px-3 py-2 rounded-lg border text-xs outline-none mb-2" style={OWNER_INPUT} />
          <div className="rounded-lg border overflow-y-auto mb-3" style={{ borderColor: "#2A2A2F", maxHeight: 288 }}>
            {pickable.map((x) => {
              const on = editing.itemIds.includes(String(x.id));
              return (
                <button key={x.id} onClick={() => toggle(x.id)} className="w-full flex items-center gap-3 px-3 py-2 text-left border-b" style={{ borderColor: "#232327", background: on ? "#241F13" : "transparent" }}>
                  <span className="w-5 h-5 rounded border-2 shrink-0 flex items-center justify-center" style={{ borderColor: on ? "#C9A567" : "#2A2A2F", background: on ? "#C9A567" : "transparent" }}>{on && <Check size={12} style={{ color: "#0B0B0C" }} />}</span>
                  {x.photos && x.photos[0] ? <img src={x.photos[0]} alt="" className="w-9 h-9 rounded object-cover shrink-0" /> : <span className="w-9 h-9 rounded shrink-0" style={{ background: "#0B0B0C" }} />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs truncate" style={{ color: "#F2F0EA" }}>{productTitle(x)}</span>
                    <span className="block text-[11px]" style={{ color: "#75726C" }}>RM{x.price || "?"}{x.showOnStorefront ? "" : " · Draft (hidden until Active)"}</span>
                  </span>
                </button>
              );
            })}
            {pickable.length === 0 && <p className="text-[11px] p-3" style={{ color: "#75726C" }}>No pieces found.</p>}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={save} disabled={busy || !editing.title.trim()} className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C", opacity: (busy || !editing.title.trim()) ? 0.5 : 1 }}>{busy ? "Saving…" : "Save collection"}</button>
            <button onClick={() => setEditing(null)} className="text-xs font-medium px-4 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#8C8A85" }}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

function PhotoGalleryPicker({ photos, onChange, onPreview }) {
  const fileRef = useRef(null);
  const remaining = MAX_PHOTOS - photos.length;
  async function handleFiles(fileList) {
    const files = Array.from(fileList).slice(0, remaining);
    if (files.length === 0) return;
    // 1600px on the long side, shrunk smoothly so knit and fabric stay clean (sharp on phones when zoomed)
    const compressed = await Promise.all(files.map((f) => compressImageLongSide(f, 1600, 0.88)));
    onChange([...photos, ...compressed]);
  }
  function removeAt(idx) { onChange(photos.filter((_, i) => i !== idx)); }
  function makePrimary(idx) {
    if (idx === 0) return;
    const next = [...photos];
    const [chosen] = next.splice(idx, 1);
    next.unshift(chosen);
    onChange(next);
  }
  return (
    <div>
      <span className="block text-[11px] mb-1 tracking-wide uppercase" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>
        Photos ({photos.length}/{MAX_PHOTOS})
      </span>
      <div className="flex flex-wrap gap-2">
        {photos.map((p, idx) => (
          <div key={idx} className="relative w-16 h-16">
            <img src={p} alt="" onClick={() => onPreview && onPreview(idx)}
              className="w-16 h-16 object-cover rounded-lg border-2 cursor-pointer"
              style={{ borderColor: idx === 0 ? "#C9A567" : "#2A2A2F" }} />
            {idx === 0 ? (
              <span className="absolute -top-1.5 -left-1.5 text-[8px] font-bold px-1 py-0.5 rounded" style={{ background: "#C9A567", color: "#0B0B0C" }}>MAIN</span>
            ) : (
              <button onClick={() => makePrimary(idx)} title="Set as primary photo"
                className="absolute -bottom-1.5 -left-1.5 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "#17171A", color: "#8C8A85", border: "1px solid #2A2A2F" }}>
                <Star size={10} />
              </button>
            )}
            <button onClick={() => removeAt(idx)} className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "#C9695E", color: "#FFFFFF" }}>
              <X size={11} />
            </button>
          </div>
        ))}
        {photos.length < MAX_PHOTOS && (
          <button onClick={() => fileRef.current?.click()}
            className="w-16 h-16 rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-0.5 text-[10px]"
            style={{ borderColor: "#2A2A2F", color: "#75726C" }}>
            <ImageIcon size={16} />Add
          </button>
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden"
        onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }} />
    </div>
  );
}

// ---------- category-aware form sections ----------
function ApparelFields({ form, setForm }) {
  const sub = getApparelSubcategory(form.itemType);
  const a = form.attributes;
  const suggested = computeSuggestedSize(a, sub);
  const auto = sub === "top" ? autoFit(a, form.itemType, "apparel") : null;
  // the fit picker takes over from the old "possibly cropped" warning once both measurements are in
  const sizeFlag = sub === "top" && !auto ? estimateSizeFlag(a.chest, a.length) : null;

  function handleItemTypeChange(e) {
    const nextType = e.target.value;
    const nextSub = getApparelSubcategory(nextType);
    const prevSub = getApparelSubcategory(form.itemType);
    setForm((f) => (nextSub === prevSub ? { ...f, itemType: nextType } : { ...f, itemType: nextType, attributes: {} }));
  }
  function setAttr(id, val) { setForm((f) => ({ ...f, attributes: { ...f.attributes, [id]: val } })); }

  return (
    <>
      <Select label="Item type" value={form.itemType} onChange={handleItemTypeChange}>
        <option value="">Select type…</option>
        <optgroup label="Tops">{APPAREL_TOP_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</optgroup>
        <optgroup label="Bottoms">{APPAREL_BOTTOM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</optgroup>
      </Select>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Size" value={a.size || ""} onChange={(e) => setAttr("size", e.target.value)} placeholder={suggested || "M"} />
        <ReadOnlyField label="Suggested size" value={suggested} placeholder="from measurements" />
      </div>

      {sub === "top" ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Chest (in)" value={a.chest || ""} onChange={(e) => setAttr("chest", e.target.value)} placeholder="21" type="number" />
            <Field label="Length (in)" value={a.length || ""} onChange={(e) => setAttr("length", e.target.value)} placeholder="27" type="number" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shoulder (in)" value={a.shoulder || ""} onChange={(e) => setAttr("shoulder", e.target.value)} placeholder="optional" type="number" />
            <Field label="Sleeve (in)" value={a.sleeve || ""} onChange={(e) => setAttr("sleeve", e.target.value)} placeholder="optional" type="number" />
          </div>
          <FitPicker value={a.fit || ""} auto={auto} onChange={(v) => setAttr("fit", v)} />
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Waist (in)" value={a.waist || ""} onChange={(e) => setAttr("waist", e.target.value)} placeholder="32" type="number" />
            <Field label="Length (in)" value={a.length || ""} onChange={(e) => setAttr("length", e.target.value)} placeholder="40" type="number" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Front rise (in)" value={a.frontRise || ""} onChange={(e) => setAttr("frontRise", e.target.value)} placeholder="12" type="number" />
            <Field label="Thigh (in)" value={a.thigh || ""} onChange={(e) => setAttr("thigh", e.target.value)} placeholder="12" type="number" />
          </div>
          <Field label="Leg opening (in)" value={a.legOpening || ""} onChange={(e) => setAttr("legOpening", e.target.value)} placeholder="optional" type="number" />
        </>
      )}

      {sizeFlag && (
        <div className="text-xs px-3 py-2 rounded-lg flex items-start gap-2" style={{ background: "#2A1715", color: "#C9695E" }}>
          <Ruler size={14} className="mt-0.5 shrink-0" />{sizeFlag}
        </div>
      )}
    </>
  );
}

// Fit: Auto uses chest vs length; tapping Crop / Boxy / Regular saves your own pick for this item
function FitPicker({ value, auto, onChange }) {
  const opts = [{ id: "", label: auto ? `Auto: ${FIT_LABELS[auto]}` : "Auto" }, { id: "crop", label: "Crop" }, { id: "boxy", label: "Boxy" }, { id: "regular", label: "Regular" }];
  return (
    <div data-fit-picker="">
      <p className="text-[11px] font-medium mb-1.5" style={{ color: "#8C8A85" }}>Fit</p>
      <div className="flex gap-1.5 flex-wrap">
        {opts.map((o) => {
          const on = (value || "") === o.id;
          return (
            <button key={o.id || "auto"} type="button" data-fit-option={o.id || "auto"} aria-pressed={on} onClick={() => onChange(o.id)}
              className="px-3 py-2 rounded-lg text-xs font-medium border" style={{ borderColor: on ? "#C9A567" : "#2A2A2F", background: on ? "#2A2418" : "transparent", color: on ? "#C9A567" : "#F2F0EA" }}>
              {o.label}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] mt-1.5" style={{ color: "#75726C" }}>
        {auto ? "Auto goes by chest vs length. Crop and Boxy show as a tag and go in the listing text." : "Add chest and length to work out the fit, or pick one."}
      </p>
    </div>
  );
}

// small tag for lists: only Crop and Boxy get one
function FitChip({ item }) {
  const t = fitTag(item);
  if (!t) return null;
  return <span data-fit-chip="" className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: "#2A2418", color: "#C9A567", border: "1px solid #4A3F28" }}>{t}</span>;
}

function DynamicAttributeFields({ defs, values, onChange }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {defs.map((d) => (
        <Field key={d.id} label={d.label} value={values[d.id] || ""} onChange={(e) => onChange(d.id, e.target.value)} type={d.type === "number" ? "number" : "text"} placeholder="" />
      ))}
    </div>
  );
}

function CustomAttributesEditor({ value, onChange }) {
  function update(idx, key, val) { onChange(value.map((c, i) => (i === idx ? { ...c, [key]: val } : c))); }
  function add() { onChange([...value, { label: "", value: "" }]); }
  function remove(idx) { onChange(value.filter((_, i) => i !== idx)); }
  return (
    <div className="space-y-2">
      <span className="block text-[11px] mb-1 tracking-wide uppercase" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>Custom attributes</span>
      {value.map((c, idx) => (
        <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2">
          <input value={c.label} onChange={(e) => update(idx, "label", e.target.value)} placeholder="Field name"
            className="px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" }} />
          <input value={c.value} onChange={(e) => update(idx, "value", e.target.value)} placeholder="Value"
            className="px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" }} />
          <button onClick={() => remove(idx)}><X size={14} style={{ color: "#C9695E" }} /></button>
        </div>
      ))}
      <button onClick={add} className="text-xs font-medium px-3 py-1.5 rounded-lg border flex items-center gap-1"
        style={{ borderColor: "#2A2A2F", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
        <Plus size={12} /> Add field
      </button>
    </div>
  );
}

// the platform a customer came from, as shown to the seller
function sourceLabel(src) {
  const known = { threads: "Threads", instagram: "Instagram", facebook: "Facebook", whatsapp: "WhatsApp", tiktok: "TikTok", google: "Google", carousell: "Carousell", grailed: "Grailed", depop: "Depop", shopee: "Shopee", direct: "Direct / link" };
  if (!src) return "Not recorded";
  return known[src] || src.charAt(0).toUpperCase() + src.slice(1);
}

// ANALYTICS-LOGIC-START
const ANALYTICS_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const ANALYTICS_DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function periodRange(mode, cursor) {
  if (mode === "year") return { start: new Date(cursor.year, 0, 1), end: new Date(cursor.year + 1, 0, 1) };
  return { start: new Date(cursor.year, cursor.month, 1), end: new Date(cursor.year, cursor.month + 1, 1) };
}

function parseDay(str) {
  if (!str) return null;
  const m = String(str).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

// what a sale's postage did to your money: collected from the customer, minus what the courier actually charged.
// When the courier cost isn't known it is treated as "the same as the customer paid", so nothing changes until you enter it.
function postageMath(t) {
  const postage = Number(t.postage || 0);
  const collected = t.postageBy === "me" ? 0 : postage;
  const known = t.postageBy === "me" ? postage : (t.postageCost == null ? null : Number(t.postageCost));
  const cost = known == null ? collected : known;
  const extra = Number(t.extraPaid || 0); // money the customer paid above the quoted total: pure extra for you
  return { collected, cost, known: known == null ? 0 : known, profit: Math.round((collected - cost + extra) * 100) / 100 };
}

function buildAnalytics({ events, txns, items, purchases, mode, cursor }) {
  const { start, end } = periodRange(mode, cursor);
  const inRange = (d) => !!d && !isNaN(d.getTime()) && d >= start && d < end;
  const labels = mode === "year" ? ANALYTICS_MONTHS : Array.from({ length: new Date(cursor.year, cursor.month + 1, 0).getDate() }, (_, i) => String(i + 1));
  const rows = labels.map((label) => ({ label, visits: 0, products: 0, whatsapp: 0, revenue: 0, profit: 0, sold: 0, added: 0 }));
  const idx = (d) => (mode === "year" ? d.getMonth() : d.getDate() - 1);
  const pretty = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "Direct");
  const deviceNames = { ios: "iPhone / iPad", android: "Android", desktop: "Desktop" };

  // storefront traffic
  const visitors = new Set(), openers = new Set(), tappers = new Set();
  const sources = {}, devices = {}, products = {};
  const dow = Array(7).fill(0), hours = Array(24).fill(0);
  let visits = 0, productViews = 0, whatsapp = 0;
  const productEntry = (e) => (products[e.item_id] = products[e.item_id] || { name: e.item_title || "Item", views: 0, taps: 0 });
  const buying = {}; // per source: different people who visited, added to the bag, started checkout and ordered
  let nameless = 0;
  for (const e of events || []) {
    const d = new Date(e.created_at);
    if (!inRange(d)) continue;
    const step = { view: "visited", bag: "bag", checkout: "checkout", order: "ordered" }[e.event_type];
    if (step) {
      const src = e.source || "direct";
      const b = (buying[src] = buying[src] || { visited: new Set(), bag: new Set(), checkout: new Set(), ordered: new Set() });
      b[step].add(e.visitor_id || `?${nameless++}`);
    }
    const row = rows[idx(d)];
    if (e.event_type === "view") {
      visits++; row.visits++;
      if (e.visitor_id) visitors.add(e.visitor_id);
      const src = e.source || "direct"; sources[src] = (sources[src] || 0) + 1;
      const dev = e.device || "other"; devices[dev] = (devices[dev] || 0) + 1;
      dow[d.getDay()]++; hours[d.getHours()]++;
    } else if (e.event_type === "product") {
      productViews++; row.products++;
      if (e.visitor_id) openers.add(e.visitor_id);
      if (e.item_id) productEntry(e).views++;
    } else if (e.event_type === "whatsapp") {
      whatsapp++; row.whatsapp++;
      if (e.visitor_id) tappers.add(e.visitor_id);
      if (e.item_id) productEntry(e).taps++;
    }
  }

  // business performance
  const itemsBySku = new Map(), itemsByTitle = new Map();
  for (const it of items || []) {
    const k = String(it.sku || "").trim().toLowerCase();
    if (k && !itemsBySku.has(k)) itemsBySku.set(k, it);
    const t = productTitle(it);
    if (t && !itemsByTitle.has(t)) itemsByTitle.set(t, it);
  }
  let revenue = 0, profit = 0, units = 0, orders = 0, postage = 0, postagePaid = 0;
  const cats = {}, brands = {};
  for (const t of txns || []) {
    const d = new Date(t.timestamp);
    if (!inRange(d)) continue;
    const row = rows[idx(d)];
    orders++; revenue += Number(t.total || 0); row.revenue += Number(t.total || 0);
    const pm = postageMath(t); postage += pm.collected; postagePaid += pm.known; profit += pm.profit; row.profit += pm.profit;
    for (const l of t.lines || []) {
      const fp = Number(l.finalPrice || 0), cost = Number(l.cost || 0);
      profit += fp - cost; row.profit += fp - cost; units++; row.sold++;
      const it = itemsBySku.get(String(l.sku || "").trim().toLowerCase()) || itemsByTitle.get(l.title);
      const cat = (it && it.category) || "other";
      const brand = (it && it.brand && String(it.brand).trim()) || "Unbranded";
      const c = (cats[cat] = cats[cat] || { revenue: 0, units: 0 }); c.revenue += fp; c.units++;
      const b = (brands[brand] = brands[brand] || { revenue: 0, units: 0 }); b.revenue += fp; b.units++;
    }
  }
  let added = 0;
  for (const it of items || []) {
    const d = parseDay(it.addedOn);
    if (inRange(d)) { added++; rows[idx(d)].added++; }
  }
  let spend = 0;
  for (const p of purchases || []) {
    const d = parseDay(p.purchasedOn);
    if (inRange(d)) spend += Number(p.cost || 0);
  }
  const dayCounts = [];
  for (const it of items || []) {
    if (it.status !== "sold") continue;
    const sold = parseDay(it.soldOn), listed = parseDay(it.listedOn) || parseDay(it.addedOn);
    if (inRange(sold) && listed) dayCounts.push(Math.max(0, Math.round((sold - listed) / 86400000)));
  }
  const r2 = (n) => Math.round(n * 100) / 100;
  rows.forEach((r) => { r.revenue = r2(r.revenue); r.profit = r2(r.profit); });
  const byValue = (obj) => Object.entries(obj).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0);

  return {
    rows,
    hasEvents: visits + productViews + whatsapp > 0,
    totals: {
      visits, uniqueVisitors: visitors.size, productViews, whatsapp,
      enquiryRate: Math.min(100, pct(tappers.size, visitors.size)),
      revenue: r2(revenue), profit: r2(profit), margin: revenue ? Math.round((profit / revenue) * 100) : 0,
      units, orders, avgSale: units ? r2(revenue / units) : 0, spend: r2(spend), added, postage: r2(postage), postagePaid: r2(postagePaid),
      avgDaysToSell: dayCounts.length ? Math.round(dayCounts.reduce((a, b) => a + b, 0) / dayCounts.length) : null,
    },
    funnel: [
      { name: "Visitors", value: visitors.size, label: `${visitors.size}` },
      { name: "Opened a piece", value: openers.size, label: `${openers.size} · ${pct(openers.size, visitors.size)}%` },
      { name: "Tapped WhatsApp", value: tappers.size, label: `${tappers.size} · ${pct(tappers.size, visitors.size)}%` },
    ],
    buying: Object.entries(buying).map(([name, b]) => ({ name: name === "meta_ads" ? "Meta ads" : pretty(name), visited: b.visited.size, bag: b.bag.size, checkout: b.checkout.size, ordered: b.ordered.size }))
      .sort((a, b) => b.ordered - a.ordered || b.visited - a.visited).slice(0, 10),
    sources: byValue(sources).map((s) => ({ name: pretty(s.name), value: s.value, label: `${s.value} · ${pct(s.value, visits)}%` })),
    devices: byValue(devices).map((s) => ({ name: deviceNames[s.name] || pretty(s.name), value: s.value, label: `${s.value} · ${pct(s.value, visits)}%` })),
    dow: ANALYTICS_DOW.map((label, i) => ({ label, count: dow[i] })),
    hours: hours.map((count, h) => ({ label: String(h), count })),
    topProducts: Object.values(products).sort((a, b) => (b.views + b.taps * 3) - (a.views + a.taps * 3)).slice(0, 8),
    categories: Object.entries(cats).map(([name, v]) => ({ name, revenue: r2(v.revenue), units: v.units })).sort((a, b) => b.revenue - a.revenue),
    brands: Object.entries(brands).map(([name, v]) => ({ name, revenue: r2(v.revenue), units: v.units })).sort((a, b) => b.revenue - a.revenue).slice(0, 8),
  };
}

const CHART_AXIS = { tick: { fontSize: 11, fill: "#75726C" }, axisLine: { stroke: "#2A2A2F" }, tickLine: false };

const CHART_TOOLTIP = {
  contentStyle: { background: "#1E1E22", border: "1px solid #2A2A2F", borderRadius: 8, fontSize: 12 },
  labelStyle: { color: "#FFFFFF" }, itemStyle: { color: "#FFFFFF" }, cursor: { fill: "rgba(255,255,255,0.04)" },
};

const TRACKED_CHANNELS = [["threads", "Threads"], ["instagram", "Instagram"], ["facebook", "Facebook"], ["whatsapp", "WhatsApp"], ["tiktok", "TikTok"], ["carousell", "Carousell"]];

function AnalyticsCard({ title, hint, children }) {
  return (
    <div className="rounded-xl border p-5" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
      <h2 className="text-sm font-semibold" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>{title}</h2>
      {hint && <p className="text-[11px] mt-1" style={{ color: "#75726C" }}>{hint}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

function BarList({ rows, color = "#C9A567", empty = "Nothing yet for this period." }) {
  if (!rows || rows.length === 0) return <p className="text-xs" style={{ color: "#75726C" }}>{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.name}>
          <div className="flex items-baseline justify-between gap-3 mb-1">
            <span className="text-xs truncate" style={{ color: "#F2F0EA" }}>{r.name}</span>
            <span className="text-xs shrink-0" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>{r.label != null ? r.label : r.value}</span>
          </div>
          <div className="h-1.5 rounded-full" style={{ background: "#232327" }}>
            <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function SectionLabel({ children }) {
  return <p className="text-[10px] uppercase tracking-[0.22em] pt-2" style={{ color: "#C9A567", fontFamily: "'IBM Plex Mono', monospace" }}>{children}</p>;
}

function AnalyticsTab({ session, updateSession, storefront, items, txns, purchases }) {
  const today = new Date();
  const [mode, setMode] = useState("month"); // month | year
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");

  const range = periodRange(mode, cursor);
  const startMs = range.start.getTime(), endMs = range.end.getTime();
  const userId = session && session.user ? session.user.id : null;

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      setLoading(true); setLoadError(false);
      try {
        const all = [], PAGE = 1000;
        for (let page = 0; page < 30; page++) {
          const rows = await apiRequest(
            `/storefront_events?select=event_type,item_id,item_title,source,device,visitor_id,created_at&store_user_id=eq.${userId}&created_at=gte.${new Date(startMs).toISOString()}&created_at=lt.${new Date(endMs).toISOString()}&order=created_at.asc&limit=${PAGE}&offset=${page * PAGE}`,
            { method: "GET" }, session, updateSession);
          all.push(...(rows || []));
          if (!rows || rows.length < PAGE) break;
        }
        if (!cancelled) setEvents(all);
      } catch (e) {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [userId, startMs, endMs]);

  const data = useMemo(() => buildAnalytics({ events, txns, items, purchases, mode, cursor }), [events, txns, items, purchases, mode, cursor]);
  const t = data.totals;
  const step = (dir) => setCursor((c) => {
    if (mode === "year") return { ...c, year: c.year + dir };
    const d = new Date(c.year, c.month + dir, 1);
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const periodLabel = mode === "year" ? String(cursor.year) : new Date(cursor.year, cursor.month, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const copyTracked = async (key) => {
    try {
      await navigator.clipboard.writeText(`${origin}/store/${storefront.slug}?utm_source=${key}`);
      setCopiedKey(key); setTimeout(() => setCopiedKey(""), 1500);
    } catch (e) { /* ignore */ }
  };
  const catRows = data.categories.map((c) => ({ name: CATEGORY_LABELS[c.name] || c.name, value: c.revenue, label: `RM${c.revenue} · ${c.units} sold` }));
  const brandRows = data.brands.map((b) => ({ name: b.name, value: b.revenue, label: `RM${b.revenue} · ${b.units} sold` }));
  const productRows = data.topProducts.map((p) => ({ name: p.name, value: p.views + p.taps * 3, label: `${p.views} views · ${p.taps} taps` }));

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex rounded-lg border overflow-hidden" style={{ borderColor: "#2A2A2F" }}>
          {["month", "year"].map((m) => (
            <button key={m} onClick={() => setMode(m)} className="text-xs font-semibold px-4 py-2"
              style={{ background: mode === m ? "#C9A567" : "transparent", color: mode === m ? "#0B0B0C" : "#8C8A85" }}>
              {m === "month" ? "Monthly" : "Yearly"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => step(-1)} className="p-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F" }}><ChevronLeft size={14} style={{ color: "#8C8A85" }} /></button>
          <span className="text-xs font-medium min-w-[110px] text-center" style={{ color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>{periodLabel}</span>
          <button onClick={() => step(1)} className="p-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F" }}><ChevronRight size={14} style={{ color: "#8C8A85" }} /></button>
        </div>
      </div>

      <SectionLabel>Storefront · marketing</SectionLabel>

      {!storefront && (
        <AnalyticsCard title="No storefront yet" hint="Create your storefront in the Storefront tab, then visits show up here." />
      )}
      {loadError && <p className="text-xs px-3 py-2 rounded-lg" style={{ background: "#2A1715", color: "#C9695E" }}>Couldn't load visit data — try again in a moment.</p>}
      {storefront && !loading && !loadError && !data.hasEvents && (
        <p className="text-xs px-3 py-2.5 rounded-lg leading-relaxed" style={{ background: "#241F13", color: "#C9A567" }}>
          No visits recorded for {periodLabel} yet. Tracking only starts once this version is live — earlier visits weren't recorded.
          Use the tracked links below in your posts to see which one brings people in.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <StatCard icon={Eye} label="Visits" value={t.visits} tone="#C9A567" />
        <StatCard icon={Users} label="Visitors" value={t.uniqueVisitors} tone="#4A4A52" />
        <StatCard icon={MessageCircle} label="WhatsApp taps" value={t.whatsapp} tone="#6FA287" />
        <StatCard icon={TrendingUp} label="Enquiry rate" value={`${t.enquiryRate}%`} tone="#8C8A85" />
      </div>

      <AnalyticsCard title="Visits over time" hint={mode === "month" ? "Per day" : "Per month"}>
        <div style={{ width: "100%", height: 220 }}>
          <ResponsiveContainer>
            <LineChart data={data.rows} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#232327" vertical={false} />
              <XAxis dataKey="label" {...CHART_AXIS} interval={mode === "month" ? 2 : 0} />
              <YAxis {...CHART_AXIS} axisLine={false} width={30} allowDecimals={false} />
              <Tooltip {...CHART_TOOLTIP} />
              <Legend wrapperStyle={{ fontSize: 11, color: "#8C8A85" }} />
              <Line type="monotone" dataKey="visits" name="Visits" stroke="#C9A567" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="products" name="Product views" stroke="#F2F0EA" strokeWidth={1.5} dot={false} />
              <Line type="monotone" dataKey="whatsapp" name="WhatsApp taps" stroke="#6FA287" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </AnalyticsCard>

      <AnalyticsCard title="Visitor funnel" hint="Of the people who visited, how many opened a piece and how many reached out.">
        <BarList rows={data.funnel} />
      </AnalyticsCard>

      <AnalyticsCard title="Who buys, by source" hint="Different people from each source, and how far they got. Bag, checkout and order are counted from 25 Dec 2026.">
        {data.buying.length === 0 ? <p className="text-xs" style={{ color: "#75726C" }}>Nothing yet.</p> : (
          <table data-buying="" className="w-full text-xs" style={{ borderCollapse: "collapse", color: "#F2F0EA" }}>
            <thead><tr style={{ color: "#8C8A85" }}>{["Source", "Visited", "Bag", "Checkout", "Ordered"].map((h, i) => <th key={h} className={`font-medium py-2 ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
            <tbody>{data.buying.map((b) => (
              <tr key={b.name} style={{ borderTop: "1px solid #232327" }}><td className="py-2 pr-2" style={{ overflowWrap: "anywhere" }}>{b.name}</td>{[b.visited, b.bag, b.checkout, b.ordered].map((n, i) => <td key={i} className="py-2 text-right" style={{ fontFamily: "'IBM Plex Mono', monospace", color: i === 3 && n ? "#C9A567" : "inherit" }}>{n}</td>)}</tr>
            ))}</tbody>
          </table>
        )}
      </AnalyticsCard>

      <AnalyticsCard title="Where visitors come from" hint="Detected automatically from Threads, Instagram, Facebook and so on, or from a tracked link.">
        <BarList rows={data.sources} />
      </AnalyticsCard>

      {storefront && (
        <AnalyticsCard title="Tracked links" hint="These links show your logo and shop name when shared. Use a different one in each post or channel. Visits through it are labelled with that source, even if the app can't detect it.">
          <div className="flex flex-wrap gap-2">
            {TRACKED_CHANNELS.map(([key, name]) => (
              <button key={key} onClick={() => copyTracked(key)} className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border"
                style={{ borderColor: copiedKey === key ? "#C9A567" : "#2A2A2F", color: copiedKey === key ? "#C9A567" : "#F2F0EA" }}>
                {copiedKey === key ? <Check size={12} /> : <Link2 size={12} />} {copiedKey === key ? "Copied" : name}
              </button>
            ))}
          </div>
          <p className="text-[11px] mt-3 break-all" style={{ color: "#75726C", fontFamily: "'IBM Plex Mono', monospace" }}>{origin}/store/{storefront.slug}?utm_source=threads</p>
        </AnalyticsCard>
      )}

      <AnalyticsCard title="Most viewed pieces" hint="Ranked by views, with WhatsApp taps counted extra.">
        <BarList rows={productRows} color="#F2F0EA" />
      </AnalyticsCard>

      <AnalyticsCard title="Best day to post" hint="Visits by day of the week.">
        <div style={{ width: "100%", height: 170 }}>
          <ResponsiveContainer>
            <BarChart data={data.dow} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#232327" vertical={false} />
              <XAxis dataKey="label" {...CHART_AXIS} />
              <YAxis {...CHART_AXIS} axisLine={false} width={30} allowDecimals={false} />
              <Tooltip {...CHART_TOOLTIP} />
              <Bar dataKey="count" name="Visits" fill="#C9A567" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </AnalyticsCard>

      <AnalyticsCard title="Best time to post" hint="Visits by hour of the day, in your local time.">
        <div style={{ width: "100%", height: 170 }}>
          <ResponsiveContainer>
            <BarChart data={data.hours} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#232327" vertical={false} />
              <XAxis dataKey="label" {...CHART_AXIS} interval={2} />
              <YAxis {...CHART_AXIS} axisLine={false} width={30} allowDecimals={false} />
              <Tooltip {...CHART_TOOLTIP} />
              <Bar dataKey="count" name="Visits" fill="#C9A567" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </AnalyticsCard>

      <AnalyticsCard title="Devices">
        <BarList rows={data.devices} color="#8C8A85" />
      </AnalyticsCard>

      <SectionLabel>Business performance</SectionLabel>

      <div className="grid grid-cols-2 gap-3">
        <StatCard icon={DollarSign} label="Revenue" value={`RM${t.revenue}`} tone="#C9A567" />
        <StatCard icon={TrendingUp} label="Profit" value={`RM${t.profit}`} tone="#6FA287" />
        <StatCard icon={Percent} label="Margin" value={`${t.margin}%`} tone="#4A4A52" />
        <StatCard icon={ShoppingBag} label="Units sold" value={t.units} tone="#8C8A85" />
        <StatCard icon={Tag} label="Avg sale price" value={`RM${t.avgSale}`} tone="#4A4A52" />
        <StatCard icon={Clock} label="Avg days to sell" value={t.avgDaysToSell == null ? "—" : t.avgDaysToSell} tone="#C9695E" />
      </div>

      <AnalyticsCard title="Revenue & profit" hint={`${mode === "month" ? "Per day" : "Per month"} · excludes RM${t.postage} postage collected${t.postagePaid > 0 ? ` · RM${t.postagePaid} courier cost recorded, included in profit` : ""}`}>
        <div style={{ width: "100%", height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={data.rows} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#232327" vertical={false} />
              <XAxis dataKey="label" {...CHART_AXIS} interval={mode === "month" ? 2 : 0} />
              <YAxis {...CHART_AXIS} axisLine={false} width={40} />
              <Tooltip {...CHART_TOOLTIP} formatter={(v, n) => [`RM${v}`, n]} />
              <Legend wrapperStyle={{ fontSize: 11, color: "#8C8A85" }} />
              <Bar dataKey="revenue" name="Revenue" fill="#C9A567" radius={[3, 3, 0, 0]} />
              <Bar dataKey="profit" name="Profit" fill="#6FA287" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </AnalyticsCard>

      <AnalyticsCard title="Stock added vs sold" hint={`You spent RM${t.spend} on purchases in this period.`}>
        <div style={{ width: "100%", height: 200 }}>
          <ResponsiveContainer>
            <BarChart data={data.rows} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#232327" vertical={false} />
              <XAxis dataKey="label" {...CHART_AXIS} interval={mode === "month" ? 2 : 0} />
              <YAxis {...CHART_AXIS} axisLine={false} width={30} allowDecimals={false} />
              <Tooltip {...CHART_TOOLTIP} />
              <Legend wrapperStyle={{ fontSize: 11, color: "#8C8A85" }} />
              <Bar dataKey="added" name="Added to stock" fill="#8C8A85" radius={[3, 3, 0, 0]} />
              <Bar dataKey="sold" name="Sold" fill="#C9A567" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </AnalyticsCard>

      <AnalyticsCard title="What sells: by category" hint="Revenue from sales in this period.">
        <BarList rows={catRows} />
      </AnalyticsCard>

      <AnalyticsCard title="What sells: top brands">
        <BarList rows={brandRows} color="#F2F0EA" />
      </AnalyticsCard>

      <p className="text-[11px] text-center pb-4" style={{ color: "#75726C" }}>
        Visits from your own signed-in browser aren't counted. Counts are anonymous and can be inflated by anyone deliberately refreshing, so treat them as a guide.
      </p>
    </div>
  );
}

function StorefrontTab({ storefront, onSaveStorefront, storefrontSaving, storefrontError, collections, onSaveFields, onSaveBanners, onUploadImage, onSaveCollection, onDeleteCollection, logoUrl, onLogoUpload, onLogoRemove, onLogoTransparent, logoMsg, logoUploading, items, onSaveStoreSale, onSetItemSale, onSetCollectionSale }) {
  const [slugDraft, setSlugDraft] = useState(storefront?.slug || "");
  const [nameDraft, setNameDraft] = useState(storefront?.name || "");
  useEffect(() => { setNameDraft(storefront?.name || ""); }, [storefront?.name]);
  const [whatsappDraft, setWhatsappDraft] = useState(storefront?.whatsappNumber || "");
  const [introDraft, setIntroDraft] = useState(storefront?.intro || "");
  useEffect(() => { setSlugDraft(storefront?.slug || ""); setWhatsappDraft(storefront?.whatsappNumber || ""); setIntroDraft(storefront?.intro || ""); }, [storefront?.slug, storefront?.whatsappNumber, storefront?.intro]);
  const logoInputRef = useRef(null);
  const [logoStrength, setLogoStrength] = useState("normal");
  const [storeRule, setStoreRule] = useState(ruleToDraft(storefront && storefront.sale));
  const [pieceRule, setPieceRule] = useState({ kind: "percent", value: "" });
  const [collRule, setCollRule] = useState({ kind: "price", value: "" });
  const [pickId, setPickId] = useState("");
  const [pickCollection, setPickCollection] = useState("");
  useEffect(() => { setStoreRule(ruleToDraft(storefront && storefront.sale)); }, [JSON.stringify(storefront && storefront.sale)]);
  const pickable = (items || []).filter((i) => i.status !== "sold" && !i.sale).sort((a, b) => productTitle(a).localeCompare(productTitle(b)));
  const onSaleItems = (items || []).filter((i) => i.sale && i.status !== "sold");
  const collectionsOnSale = (collections || []).filter((c) => c.sale);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="rounded-xl border p-5" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
        <h2 className="text-sm font-semibold mb-2" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Public storefront</h2>
        <p className="text-xs mb-3" style={{ color: "#8C8A85" }}>
          A browse-only page showing your Active items — buyers tap through to message you on WhatsApp. No checkout, no payments.
        </p>
        <label className="block mb-3">
          <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Your link</span>
          <div className="flex items-center rounded-lg border overflow-hidden" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
            <span className="pl-3 text-xs" style={{ color: "#75726C", fontFamily: "'IBM Plex Mono', monospace" }}>ravuno.netlify.app/store/</span>
            <input value={slugDraft} onChange={(e) => setSlugDraft(e.target.value)} placeholder="iselleverything"
              className="flex-1 min-w-0 px-1 py-2 text-xs outline-none bg-transparent" style={{ color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }} />
          </div>
        </label>
        <label className="block mb-3">
          <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Shop name (shown when you share a link)</span>
          <input data-shop-name value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} maxLength={60} placeholder="I Sell Everything"
            className="w-full px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
        </label>
        <label className="block mb-3">
          <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>WhatsApp number (with country code)</span>
          <input value={whatsappDraft} onChange={(e) => setWhatsappDraft(e.target.value)} placeholder="60123456789"
            className="w-full px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
        </label>
        <label className="block mb-3">
          <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Store introduction (shown on your storefront homepage)</span>
          <textarea value={introDraft} onChange={(e) => setIntroDraft(e.target.value)} rows={3} maxLength={280}
            placeholder="Hand-picked second-hand pieces. Once they're gone, they're gone."
            className="w-full px-3 py-2 rounded-lg border text-sm outline-none resize-y" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
        </label>
        {storefrontError && <p className="text-xs mb-2" style={{ color: "#C9695E" }}>{storefrontError}</p>}
        <div className="flex items-center gap-3">
          <button onClick={() => onSaveStorefront(slugDraft, whatsappDraft, introDraft, nameDraft)} disabled={storefrontSaving || !slugDraft.trim()}
            className="text-xs font-semibold px-4 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C", opacity: (storefrontSaving || !slugDraft.trim()) ? 0.5 : 1 }}>
            {storefrontSaving ? "Saving…" : storefront ? "Update storefront" : "Create storefront"}
          </button>
          {storefront && (
            <a href={`/store/${storefront.slug}`} target="_blank" rel="noreferrer" className="text-xs font-medium" style={{ color: "#C9A567" }}>
              View your storefront →
            </a>
          )}
        </div>
        <p className="text-[11px] mt-2" style={{ color: "#75726C" }}>
          Control which items show up per-item from each item's detail view in Stock Ledger (Active / Draft toggle). Your
          logo (below) is shown at the top of your storefront automatically.
        </p>
      </div>

      {storefront && (
        <>
          <PromoCard storefront={storefront} items={items} collections={collections} onSave={onSaveFields} />
          <AnnouncementCard storefront={storefront} onSave={onSaveFields} />
          <BannerSlidesCard storefront={storefront} items={items} collections={collections} onSaveBanners={onSaveBanners} onUploadImage={onUploadImage} />
          <CollectionsCard collections={collections} items={items} onSave={onSaveCollection} onDelete={onDeleteCollection} onUploadImage={onUploadImage} />
          <FaqCard storefront={storefront} onSave={onSaveFields} />
        </>
      )}

      {storefront && (
        <div className="rounded-xl border p-5" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
          <h2 className="text-sm font-semibold mb-2" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Sale</h2>
          <p className="text-xs mb-4" style={{ color: "#8C8A85" }}>
            Customers see a corner badge on sale pieces, with the new price and the old one crossed out. POS pre-fills the matching discount at checkout. A piece that already costs less than the sale price is never touched.
          </p>

          <div data-sale-section="store" className="mb-6">
            <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C" }}>Everything on your storefront</p>
            <RuleEditor rule={storeRule} onChange={setStoreRule} />
            <div className="flex items-center gap-2 mt-2.5 flex-wrap">
              <button onClick={() => onSaveStoreSale(parseRule(storeRule))} disabled={!parseRule(storeRule)}
                className="text-xs font-semibold px-3 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C", opacity: parseRule(storeRule) ? 1 : 0.4 }}>
                {storefront.sale ? "Update" : "Start sale"}
              </button>
              {storefront.sale ? (
                <button onClick={() => { onSaveStoreSale(null); setStoreRule({ kind: "percent", value: "" }); }} className="text-xs font-medium px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>End sale</button>
              ) : null}
            </div>
            <p className="text-[11px] mt-1.5" style={{ color: storefront.sale ? "#C9A567" : "#75726C" }}>
              {storefront.sale ? `Live now: ${ruleLong(storefront.sale)} (pieces showing on your storefront).` : "No store-wide sale running."}
            </p>
          </div>

          <div data-sale-section="collection" className="mb-6">
            <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C" }}>A whole collection</p>
            {(collections || []).length === 0 ? (
              <p className="text-[11px]" style={{ color: "#75726C" }}>Create a collection first (see Collections above).</p>
            ) : (
              <>
                <select value={pickCollection} onChange={(e) => setPickCollection(e.target.value)} className="w-full px-3 py-2 rounded-lg border text-xs outline-none mb-2"
                  style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }}>
                  <option value="">Choose a collection…</option>
                  {(collections || []).filter((c) => !c.sale).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
                <RuleEditor rule={collRule} onChange={setCollRule} />
                <button onClick={() => { onSetCollectionSale(pickCollection, parseRule(collRule)); setPickCollection(""); setCollRule({ kind: "price", value: "" }); }} disabled={!pickCollection || !parseRule(collRule)}
                  className="text-xs font-semibold px-3 py-2 rounded-lg mt-2.5" style={{ background: "#C9A567", color: "#0B0B0C", opacity: (!pickCollection || !parseRule(collRule)) ? 0.4 : 1 }}>Add</button>
              </>
            )}
            {collectionsOnSale.length > 0 && (
              <div className="space-y-2 mt-3">
                {collectionsOnSale.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
                    <div className="min-w-0">
                      <p className="text-xs truncate" style={{ color: "#F2F0EA" }}>{c.title}</p>
                      <p className="text-[11px]" style={{ color: "#C9A567" }}>{ruleLong(c.sale)}</p>
                    </div>
                    <button onClick={() => onSetCollectionSale(c.id, null)} className="shrink-0 text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>End</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div data-sale-section="piece">
            <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C" }}>Specific pieces</p>
            <select value={pickId} onChange={(e) => setPickId(e.target.value)} className="w-full px-3 py-2 rounded-lg border text-xs outline-none mb-2"
              style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }}>
              <option value="">Choose a piece…</option>
              {pickable.map((i) => <option key={i.id} value={i.id}>{productTitle(i)} · RM{i.price || "?"}</option>)}
            </select>
            <RuleEditor rule={pieceRule} onChange={setPieceRule} />
            <button onClick={() => { onSetItemSale(pickId, parseRule(pieceRule)); setPickId(""); setPieceRule({ kind: "percent", value: "" }); }} disabled={!pickId || !parseRule(pieceRule)}
              className="text-xs font-semibold px-3 py-2 rounded-lg mt-2.5" style={{ background: "#C9A567", color: "#0B0B0C", opacity: (!pickId || !parseRule(pieceRule)) ? 0.4 : 1 }}>Add</button>
            {onSaleItems.length > 0 && (
              <div className="space-y-2 mt-3">
                {onSaleItems.map((i) => (
                  <div key={i.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
                    <div className="min-w-0">
                      <p className="text-xs truncate" style={{ color: "#F2F0EA" }}>{productTitle(i)}</p>
                      <p className="text-[11px]" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>
                        {ruleText(i.sale)} · {fmtRM(applySale(i.price, i.sale))} <span style={{ textDecoration: "line-through" }}>RM{i.price}</span>
                      </p>
                    </div>
                    <button onClick={() => onSetItemSale(i.id, null)} className="shrink-0 p-1" aria-label="Remove sale"><X size={14} style={{ color: "#C9695E" }} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="text-[11px] mt-4" style={{ color: "#75726C" }}>A piece's own sale beats its collection's, and a collection's beats the store-wide one. There's no end date, so end each sale yourself when it's over.</p>
        </div>
      )}

      <div className="rounded-xl border p-5" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
        <h2 className="text-sm font-semibold mb-2" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Business logo</h2>
        <p className="text-xs mb-3" style={{ color: "#8C8A85" }}>
          Shown at the top of your storefront in full colour, and on printed receipts in black &amp; white.
        </p>
        <div className="flex items-center gap-4">
          {logoUrl ? (
            <img src={logoUrl} alt="Your logo" data-logo-preview="" className="w-16 h-16 rounded-lg object-contain p-1" style={{ background: "repeating-conic-gradient(#2A2A2F 0% 25%, #1C1C20 0% 50%) 50% / 12px 12px" }} />
          ) : (
            <div className="w-16 h-16 rounded-lg border-2 border-dashed flex items-center justify-center" style={{ borderColor: "#2A2A2F", color: "#75726C" }}>
              <ImageIcon size={20} />
            </div>
          )}
          <div className="flex items-center gap-2">
            <button onClick={() => logoInputRef.current && logoInputRef.current.click()} disabled={logoUploading}
              className="text-xs font-semibold px-3 py-2 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C", opacity: logoUploading ? 0.6 : 1 }}>
              {logoUploading ? "Uploading…" : logoUrl ? "Replace logo" : "Upload logo"}
            </button>
            {logoUrl && (
              <button onClick={onLogoRemove} disabled={logoUploading} className="text-xs font-medium px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>
                Remove
              </button>
            )}
          </div>
        </div>
        {logoUrl && (
          <div className="flex items-center gap-2 mt-3 flex-wrap">
            <button data-logo-transparent="" onClick={() => onLogoTransparent(logoStrength)} disabled={logoUploading} className="text-xs font-semibold px-3 py-2 rounded-lg border" style={{ borderColor: "#C9A567", color: "#C9A567", opacity: logoUploading ? 0.6 : 1 }}>
              Make background transparent
            </button>
            <select value={logoStrength} onChange={(e) => setLogoStrength(e.target.value)} aria-label="Strength" className="text-xs px-2 py-2 rounded-lg border outline-none" style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" }}>
              <option value="gentle">Gentle</option><option value="normal">Normal</option><option value="strong">Strong</option>
            </select>
          </div>
        )}
        {logoMsg && <p data-logo-msg="" className="text-xs mt-3" style={{ color: "#C9A567" }}>{logoMsg}</p>}
        <p className="text-[11px] mt-2" style={{ color: "#75726C" }}>The checkerboard shows what is see-through. For the cleanest edges, upload the original file (a PNG) rather than a screenshot.</p>
        <input ref={logoInputRef} type="file" accept="image/*" className="hidden"
          onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) onLogoUpload(f); e.target.value = ""; }} />
      </div>
    </div>
  );
}

const emptyForm = {
  title: "", titleTouched: false,
  category: "", itemType: "",
  brand: "", condition: "", colour: "", colourCondition: "", remark: "", pattern: "", cost: "", price: "", sku: "", skuAuto: true,
  photos: [], attributes: {}, customAttributes: [], showOnStorefront: false, listedPlatforms: {}, purchaseId: "",
};

export default function App() {
  const [session, setSession] = useState(undefined); // undefined = still checking, null = signed out
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotStatus, setForgotStatus] = useState("idle"); // idle | sending | sent | error
  const [recovery, setRecovery] = useState(null); // { accessToken, refreshToken } | null — set when the URL carries a password-recovery link
  const [codeFactor, setCodeFactor] = useState(null); // the authenticator this sign-in still has to pass (2-step login)
  const [recoveryFactor, setRecoveryFactor] = useState(null); // same, for a password reset link
  const [showSecurity, setShowSecurity] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [recoveryStatus, setRecoveryStatus] = useState("idle"); // idle | saving | done | error
  const [recoveryError, setRecoveryError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [profile, setProfile] = useState(null);
  const [customTemplates, setCustomTemplates] = useState({});
  const [templatesSaving, setTemplatesSaving] = useState(false);
  const [receiptTxn, setReceiptTxn] = useState(null);
  const [receiptMsg, setReceiptMsg] = useState("");
  const [bulkLinkPick, setBulkLinkPick] = useState("");
  const [bulkLinkMsg, setBulkLinkMsg] = useState("");
  const [logoUrl, setLogoUrl] = useState(null);
  const [purchases, setPurchases] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [messages, setMessages] = useState({ ship: "", promo: "", delivered: "" });
  const [saleCustomer, setSaleCustomer] = useState({ name: "", phone: "" });
  const [shipPhone, setShipPhone] = useState("");
  const [shipName, setShipName] = useState("");
  const [shipTracking, setShipTracking] = useState("");
  const [shipCourier, setShipCourier] = useState("");
  const [orders, setOrders] = useState(null); // null = not loaded yet
  const [orderPrivate, setOrderPrivate] = useState({});
  const [shopSettings, setShopSettings] = useState(null);
  const [checkoutOpenAdmin, setCheckoutOpenAdmin] = useState(false);
  const [purchaseForm, setPurchaseForm] = useState({ cost: "", place: "", photo: "", receiptPhoto: "", pieces: "", parcelRm: "", purchasedOn: new Date().toISOString().slice(0, 10) });
  const [purchaseSaving, setPurchaseSaving] = useState(false);
  const [purchasePeriod, setPurchasePeriod] = useState(() => { const d = new Date(); return { month: d.getMonth(), year: d.getFullYear() }; });
  const [purchaseDetailId, setPurchaseDetailId] = useState(null);
  const [storefront, setStorefront] = useState(null); // { slug, whatsappNumber, ... } | null
  const [collections, setCollections] = useState([]);
  const [storefrontSaving, setStorefrontSaving] = useState(false);
  const [storefrontError, setStorefrontError] = useState("");
  const [bannerUploading, setBannerUploading] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoMsg, setLogoMsg] = useState("");

  const [tab, setTab] = useState("crosslist");
  const [items, setItems] = useState([]);
  const [txns, setTxns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saveError, setSaveError] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [activeId, setActiveId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [skuSearch, setSkuSearch] = useState("");
  const [cart, setCart] = useState([]);
  const [payMethod, setPayMethod] = useState("Cash");
  const [salePlatform, setSalePlatform] = useState("");
  const [postage, setPostage] = useState("");
  const [postageBy, setPostageBy] = useState("customer");
  const [orderDiscount, setOrderDiscount] = useState("");
  const [paidInput, setPaidInput] = useState(""); // what the customer really paid (blank = the amount worked out below)
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerStatusFilter, setLedgerStatusFilter] = useState("all"); // all | listed | sold
  const [ledgerPlatformFilter, setLedgerPlatformFilter] = useState(""); // "" | not-carousell | not-facebook | not-grailed | takedown
  const [bulkSelectMode, setBulkSelectMode] = useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = useState(() => new Set());
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [activePlatform, setActivePlatform] = useState("carousell");
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvImportResult, setCsvImportResult] = useState(null); // { added, skipped } | null
  const csvInputRef = useRef(null);
  const [crosslistSearch, setCrosslistSearch] = useState("");
  const [detailId, setDetailId] = useState(null);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [lightbox, setLightbox] = useState(null); // { photos, index }
  const now = new Date();
  const [salesPeriodType, setSalesPeriodType] = useState("monthly"); // "monthly" | "yearly"
  const [salesMonth, setSalesMonth] = useState(now.getMonth());
  const [salesYear, setSalesYear] = useState(now.getFullYear());
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(null);

  // check for an existing session on load
  useEffect(() => {
    const stored = loadStoredSession();
    setSession(stored || null);
  }, []);

  // detect a password-recovery link (Supabase redirects back here with tokens in the URL hash)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash;
    if (hash.includes("type=recovery")) {
      const params = new URLSearchParams(hash.replace(/^#/, ""));
      const accessToken = params.get("access_token");
      const refreshToken = params.get("refresh_token");
      if (accessToken) {
        setRecovery({ accessToken, refreshToken });
        window.history.replaceState(null, "", window.location.pathname);
      }
    }
  }, []);

  // 2-step login: a saved sign-in that never passed the code step has to do it now.
  // If this check can't run (offline, expired token) the database still refuses access without the code.
  useEffect(() => {
    if (!session) { setCodeFactor(null); return; }
    let alive = true;
    pendingFactor(session).then((f) => { if (alive) setCodeFactor(f); }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.access_token]);
  useEffect(() => {
    if (!recovery) { setRecoveryFactor(null); return; }
    let alive = true;
    pendingFactor({ access_token: recovery.accessToken }).then((f) => { if (alive) setRecoveryFactor(f); }).catch(() => {});
    return () => { alive = false; };
  }, [recovery?.accessToken]);

  // once signed in, load this user's items + transactions from Supabase
  useEffect(() => {
    if (!session) { setLoading(false); return; }
    (async () => {
      setLoading(true);
      try {
        // null (not []) marks "this one request failed" — distinct from a genuinely empty result,
        // so a transient network hiccup (common right after the phone reconnects) never gets
        // treated the same as "you have no data here" and wipes out what's already on screen
        const [itemRows, txnRows, profileRows, templateRows, brandingRows, purchaseRows, storefrontRows, collectionRows, customerRows, messageRows] = await Promise.all([
          apiRequest("/items?select=*&order=created_at.desc", { method: "GET" }, session, updateSession),
          apiRequest("/transactions?select=*&order=occurred_at.desc", { method: "GET" }, session, updateSession),
          apiRequest("/profiles?select=*", { method: "GET" }, session, updateSession).catch(() => null),
          apiRequest("/templates?select=*", { method: "GET" }, session, updateSession).catch(() => null),
          apiRequest("/branding?select=*", { method: "GET" }, session, updateSession).catch(() => null),
          apiRequest("/purchases?select=*&order=purchased_on.desc", { method: "GET" }, session, updateSession).catch(() => null),
          apiRequest("/storefronts?select=*", { method: "GET" }, session, updateSession).catch(() => null),
          apiRequest("/collections?select=*&order=position.asc,created_at.asc", { method: "GET" }, session, updateSession).catch(() => null),
          apiRequest("/customers?select=*&order=created_at.desc", { method: "GET" }, session, updateSession).catch(() => null),
          apiRequest("/customer_messages?select=*", { method: "GET" }, session, updateSession).catch(() => null),
        ]);
        setItems((itemRows || []).map(rowToItem));
        setTxns((txnRows || []).map(rowToTxn));
        if (profileRows !== null) setProfile((profileRows && profileRows[0]) || null);
        if (templateRows !== null) {
          const tRow = templateRows && templateRows[0];
          setCustomTemplates(tRow ? { carousell: tRow.carousell, threads: tRow.threads, grailed: tRow.grailed, depop: tRow.depop, shopee: tRow.shopee } : {});
        }
        if (brandingRows !== null) setLogoUrl((brandingRows && brandingRows[0]?.logo_url) || null);
        if (purchaseRows !== null) setPurchases((purchaseRows || []).map(rowToPurchase));
        if (storefrontRows !== null) {
          const sfRow = storefrontRows && storefrontRows[0];
          setStorefront(sfRow ? { promo: sfRow.promo || null, slug: sfRow.slug, name: sfRow.name || "", whatsappNumber: sfRow.whatsapp_number || "", bannerUrl: sfRow.banner_url || "", intro: sfRow.intro || "", sale: sfRow.sale || null, banners: Array.isArray(sfRow.banners) ? sfRow.banners : [], announcement: sfRow.announcement || "", faq: Array.isArray(sfRow.faq) ? sfRow.faq : [] } : null);
        }
        if (collectionRows !== null) setCollections((collectionRows || []).map(rowToCollection));
        if (customerRows !== null) setCustomers((customerRows || []).map(rowToCustomer));
        if (messageRows !== null) { const m = messageRows && messageRows[0]; setMessages({ ship: (m && m.ship_message) || "", promo: (m && m.promo_message) || "", delivered: (m && m.delivered_message) || "" }); }
      } catch (e) {
        setSaveError(true);
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.access_token]);

  async function saveTemplates(next) {
    if (!session) return;
    setTemplatesSaving(true);
    try {
      const row = { user_id: session.user.id, ...next, updated_at: new Date().toISOString() };
      await apiRequest("/templates?on_conflict=user_id", {
        method: "POST", body: JSON.stringify(row), headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      }, session, updateSession);
      setCustomTemplates(next);
    } catch (e) {
      setSaveError(true);
    } finally {
      setTemplatesSaving(false);
    }
  }

  async function handleLogoUpload(file) {
    if (!session || !file) return;
    setLogoUploading(true);
    try {
      const { dataUrl, result } = await logoToPng(file, { transparent: true, strength: "normal" });
      const publicUrl = (await uploadPhotoToStorage(dataUrl, `${session.user.id}/logo.png`, session)) + `?v=${Date.now()}`;
      setLogoMsg(result.ok ? "Logo uploaded with a transparent background." : result.reason === "already-transparent" ? "Logo uploaded. It was already transparent." : "Logo uploaded. Couldn't find a plain background to remove.");
      const row = { user_id: session.user.id, logo_url: publicUrl, updated_at: new Date().toISOString() };
      await apiRequest("/branding?on_conflict=user_id", {
        method: "POST", body: JSON.stringify(row), headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      }, session, updateSession);
      setLogoUrl(publicUrl);
    } catch (e) {
      setSaveError(true);
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleLogoTransparent(strength) {
    if (!session || !logoUrl) return;
    setLogoUploading(true); setLogoMsg("");
    try {
      const { dataUrl, result } = await logoToPng(logoUrl, { transparent: true, strength });
      if (!result.ok) { setLogoMsg(result.reason === "already-transparent" ? "This logo is already transparent." : "Couldn't find a plain background to remove. Try Strong, or upload the original file."); return; }
      const publicUrl = (await uploadPhotoToStorage(dataUrl, `${session.user.id}/logo.png`, session)) + `?v=${Date.now()}`;
      await apiRequest("/branding?on_conflict=user_id", {
        method: "POST", body: JSON.stringify({ user_id: session.user.id, logo_url: publicUrl, updated_at: new Date().toISOString() }), headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      }, session, updateSession);
      setLogoUrl(publicUrl);
      setLogoMsg(`Background removed (${Math.round(result.share * 100)}% of the picture). Not right? Try another strength, or upload the original again.`);
    } catch (e) {
      setLogoMsg("Couldn't process the logo. Try uploading the original file again.");
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleLogoRemove() {
    if (!session) return;
    setLogoUploading(true);
    try {
      await apiRequest("/branding?on_conflict=user_id", {
        method: "POST",
        body: JSON.stringify({ user_id: session.user.id, logo_url: null, updated_at: new Date().toISOString() }),
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      }, session, updateSession);
      setLogoUrl(null);
    } catch (e) {
      setSaveError(true);
    } finally {
      setLogoUploading(false);
    }
  }

  function updateSession(next) {
    setSession(next);
    saveStoredSession(next);
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError(""); setAuthNotice(""); setAuthBusy(true);
    try {
      const data = await signInRequest(authEmail, authPassword);
      setCodeFactor(await pendingFactor(data).catch(() => null));
      updateSession(data);
      setAuthPassword("");
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleForgotPasswordSubmit(e) {
    e.preventDefault();
    if (!forgotEmail.trim()) return;
    setForgotStatus("sending");
    try {
      await recoverPasswordRequest(forgotEmail.trim());
      setForgotStatus("sent");
    } catch (err) {
      setForgotStatus("error");
    }
  }

  async function handleSetNewPassword(e) {
    e.preventDefault();
    if (!recovery || newPassword.length < 10) { setRecoveryError("Use at least 10 characters."); return; }
    setRecoveryStatus("saving");
    setRecoveryError("");
    try {
      const user = await updatePasswordRequest(recovery.accessToken, newPassword);
      updateSession({ access_token: recovery.accessToken, refresh_token: recovery.refreshToken, user });
      setRecoveryStatus("done");
      setTimeout(() => setRecovery(null), 1200);
    } catch (err) {
      setRecoveryError(err.message);
      setRecoveryStatus("error");
    }
  }

  async function handleSignOut() {
    if (session) await signOutRequest(session);
    setCodeFactor(null); setShowSecurity(false);
    updateSession(null);
    // clear every piece of account-specific state — otherwise, if the next account's first
    // fetch has even a brief hiccup, the previous account's data could still be sitting here
    setItems([]); setTxns([]); setCustomers([]); setMessages({ ship: "", promo: "" }); setForm(emptyForm); setCart([]); setActiveId(null);
    setProfile(null); setCustomTemplates({}); setLogoUrl(null); setPurchases([]); setStorefront(null); setCollections([]);
  }

  // keep the product title in sync with brand + item type until the user edits it directly
  useEffect(() => {
    if (!form.titleTouched) {
      const auto = `${form.brand || ""} ${form.itemType || ""}`.trim();
      if (auto !== form.title) setForm((f) => ({ ...f, title: auto }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.brand, form.itemType]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function handleCategoryChange(e) {
    setForm((f) => ({ ...f, category: e.target.value, itemType: "", attributes: {}, customAttributes: [] }));
  }

  const preview = useMemo(() => buildTemplates(form, customTemplates), [form, customTemplates]);
  const activeListing = items.find((l) => l.id === activeId) || null;
  const activeTemplates = activeListing ? buildTemplates(activeListing, customTemplates) : preview;
  const isFormUsable = form.category.trim() && form.itemType.trim();

  async function saveListing() {
    if (!isFormUsable || !session) return;
    setSaveError(false);
    const isEditing = !!editingId;
    const draft = isEditing
      ? { ...form }
      : { ...form, status: "listed", addedOn: new Date().toISOString().slice(0, 10), listedOn: new Date().toISOString().slice(0, 10) };
    try {
      // upload any photos first, so the saved row stores real URLs rather than base64 blobs
      // one photo at a time, each with up to 3 tries; a photo that still fails stops the save with its number
      const uploadedPhotos = [];
      for (let idx = 0; idx < (draft.photos || []).length; idx++) {
        const p = draft.photos[idx];
        if (!p.startsWith("data:")) { uploadedPhotos.push(p); continue; }
        let url = null;
        const path = `${session.user.id}/${Date.now()}_${idx}.jpg`;
        for (let attempt = 0; attempt < 3 && !url; attempt++) {
          try { url = await uploadPhotoToStorage(p, path, session); } catch (err) { url = null; }
        }
        if (!url) throw new Error(`Photo ${idx + 1} didn't upload`);
        // the shop grid shows a small copy saved next to the photo; if it can't be saved the shop just shows the full photo
        try {
          const small = await makeSmallCopy(p);
          for (let attempt = 0; attempt < 2; attempt++) {
            try { await uploadPhotoToStorage(small, path.replace(/\.jpg$/, SMALL_PHOTO_SUFFIX), session, 31536000); break; } catch (err) { /* try once more */ }
          }
        } catch (err) { /* not needed for the save */ }
        uploadedPhotos.push(url);
      }
      if (isEditing) {
        // partial update: only editable fields, never touching status/dates so a sold item can't be silently reverted
        const editRow = {
          title: draft.title || null, category: draft.category || null, item_type: draft.itemType || null,
          brand: draft.brand || null, condition: draft.condition || null, colour: draft.colour || null, colour_condition: draft.colourCondition || null, remark: draft.remark || null, pattern: draft.pattern || null,
          cost: draft.cost === "" ? null : draft.cost, price: draft.price === "" ? null : draft.price, sku: draft.sku || null,
          attributes: draft.attributes || {}, custom_attributes: draft.customAttributes || [], photos: uploadedPhotos,
          show_on_storefront: draft.showOnStorefront ?? false,
        };
        // a cost that comes from a purchase is set by the purchase, not typed
        if (draft.purchaseId && draft.linkedBefore) delete editRow.cost;
        let [updated] = await apiRequest(`/items?id=eq.${editingId}`, { method: "PATCH", body: JSON.stringify(editRow) }, session, updateSession);
        if ((draft.purchaseId || "") !== (draft.linkedBefore || "")) {
          const rpc = draft.purchaseId ? "link_items_to_purchase" : "unlink_items";
          const body = draft.purchaseId ? { p_purchase: draft.purchaseId, p_items: [editingId] } : { p_items: [editingId] };
          const rows = await apiRequest(`/rpc/${rpc}`, { method: "POST", body: JSON.stringify(body) }, session, updateSession);
          if (rows && rows[0]) updated = rows[0];
        }
        const updatedItem = rowToItem(updated);
        setItems((prev) => prev.map((i) => (i.id === editingId ? updatedItem : i)));
        setActiveId(updatedItem.id);
        setEditingId(null);
      } else {
        const row = itemToRow({ ...draft, photos: uploadedPhotos }, session.user.id);
        let [inserted] = await apiRequest("/items", { method: "POST", body: JSON.stringify(row) }, session, updateSession);
        if (draft.purchaseId) {
          try {
            const rows = await apiRequest("/rpc/link_items_to_purchase", { method: "POST", body: JSON.stringify({ p_purchase: draft.purchaseId, p_items: [inserted.id] }) }, session, updateSession);
            if (rows && rows[0]) inserted = rows[0];
          } catch (err) { window.alert("The item is saved, but it couldn't be linked to the purchase. Link it from Stock Ledger › Select."); }
        }
        const newItem = rowToItem(inserted);
        setItems((prev) => [newItem, ...prev]);
        setActiveId(newItem.id);
      }
      setForm(emptyForm);
    } catch (e) {
      setSaveError(e && e.message && e.message.startsWith("Photo") ? e.message : true);
    }
  }

  function startEditItem(item) {
    setForm({
      title: item.title || "", titleTouched: true,
      category: item.category || "", itemType: item.itemType || "",
      brand: item.brand || "", condition: item.condition || "", colour: item.colour || "", colourCondition: item.colourCondition || "",
      remark: item.remark || "", pattern: item.pattern || "", cost: item.cost ?? "", price: item.price ?? "", sku: item.sku || "", skuAuto: false,
      photos: item.photos || [], attributes: item.attributes || {}, customAttributes: item.customAttributes || [],
      showOnStorefront: item.showOnStorefront ?? false,
      purchaseId: item.purchaseId || "", linkedBefore: item.purchaseId || "",
    });
    setEditingId(item.id);
    setTab("crosslist");
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm);
  }

  async function removeItem(id) {
    setItems((prev) => prev.filter((l) => l.id !== id));
    if (activeId === id) setActiveId(null);
    try { await apiRequest(`/items?id=eq.${id}`, { method: "DELETE" }, session, updateSession); }
    catch (e) { setSaveError(true); }
  }

  async function saveStorefrontSettings(slug, whatsappNumber, intro, name) {
    if (!session) return;
    const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!cleanSlug) { setStorefrontError("Pick a slug using only letters, numbers, and dashes."); return; }
    setStorefrontSaving(true);
    setStorefrontError("");
    try {
      const row = { user_id: session.user.id, slug: cleanSlug, name: (name || "").trim() || null, whatsapp_number: whatsappNumber.trim() || null, intro: (intro || "").trim() || null, updated_at: new Date().toISOString() };
      await apiRequest("/storefronts?on_conflict=user_id", {
        method: "POST", body: JSON.stringify(row), headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      }, session, updateSession);
      setStorefront((prev) => ({ ...prev, slug: cleanSlug, name: (name || "").trim(), whatsappNumber: whatsappNumber.trim(), intro: (intro || "").trim() }));
    } catch (e) {
      setStorefrontError(e.message && e.message.includes("duplicate") ? "That link is already taken — try another." : "Couldn't save — try again.");
    } finally {
      setStorefrontSaving(false);
    }
  }

  async function handleBannerUpload(file) {
    if (!session || !file || !storefront?.slug) return;
    setBannerUploading(true);
    try {
      const dataUrl = await compressImage(file, 1200, 0.8);
      const publicUrl = await uploadPhotoToStorage(dataUrl, `${session.user.id}/banner_${Date.now()}.jpg`, session);
      const row = { user_id: session.user.id, slug: storefront.slug, banner_url: publicUrl, updated_at: new Date().toISOString() };
      await apiRequest("/storefronts?on_conflict=user_id", {
        method: "POST", body: JSON.stringify(row), headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      }, session, updateSession);
      setStorefront((prev) => ({ ...prev, bannerUrl: publicUrl }));
    } catch (e) {
      setSaveError(true);
    } finally {
      setBannerUploading(false);
    }
  }

  async function handleBannerRemove() {
    if (!session || !storefront?.slug) return;
    setBannerUploading(true);
    try {
      const row = { user_id: session.user.id, slug: storefront.slug, banner_url: null, updated_at: new Date().toISOString() };
      await apiRequest("/storefronts?on_conflict=user_id", {
        method: "POST", body: JSON.stringify(row), headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      }, session, updateSession);
      setStorefront((prev) => ({ ...prev, bannerUrl: "" }));
    } catch (e) {
      setSaveError(true);
    } finally {
      setBannerUploading(false);
    }
  }

  async function saveStoreFields(fields, local) {
    if (!session || !storefront || !storefront.slug) return false;
    const row = { user_id: session.user.id, slug: storefront.slug, ...fields, updated_at: new Date().toISOString() };
    try {
      await apiRequest("/storefronts?on_conflict=user_id", { method: "POST", body: JSON.stringify(row), headers: { Prefer: "resolution=merge-duplicates,return=representation" } }, session, updateSession);
      setStorefront((prev) => ({ ...prev, ...local }));
      return true;
    } catch (e) { setSaveError(true); return false; }
  }
  const saveBanners = (arr) => saveStoreFields({ banners: arr, banner_url: (arr[0] && arr[0].url) || null }, { banners: arr, bannerUrl: (arr[0] && arr[0].url) || "" });
  async function uploadStoreImage(file) {
    const dataUrl = await compressImage(file, 1200, 0.8);
    return uploadPhotoToStorage(dataUrl, `${session.user.id}/store_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.jpg`, session);
  }
  async function saveCollection(c) {
    const row = { user_id: session.user.id, title: c.title.trim(), description: (c.description || "").trim() || null, cover_url: c.coverUrl || null, item_ids: c.itemIds };
    try {
      if (c.id) {
        const [u] = await apiRequest(`/collections?id=eq.${c.id}`, { method: "PATCH", body: JSON.stringify(row) }, session, updateSession);
        setCollections((prev) => prev.map((x) => (x.id === c.id ? rowToCollection(u) : x)));
      } else {
        const [i] = await apiRequest("/collections", { method: "POST", body: JSON.stringify({ ...row, position: collections.length }) }, session, updateSession);
        setCollections((prev) => [...prev, rowToCollection(i)]);
      }
      return true;
    } catch (e) { setSaveError(true); return false; }
  }
  async function deleteCollection(id) {
    setCollections((prev) => prev.filter((x) => x.id !== id));
    try { await apiRequest(`/collections?id=eq.${id}`, { method: "DELETE" }, session, updateSession); }
    catch (e) { setSaveError(true); }
  }

  const saveStoreSale = (rule) => saveStoreFields({ sale: rule }, { sale: rule });

  async function setItemSale(id, rule) {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, sale: rule } : i)));
    try { await apiRequest(`/items?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ sale: rule }) }, session, updateSession); }
    catch (e) { setSaveError(true); }
  }

  async function setCollectionSale(id, rule) {
    setCollections((prev) => prev.map((c) => (c.id === id ? { ...c, sale: rule } : c)));
    try { await apiRequest(`/collections?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ sale: rule }) }, session, updateSession); }
    catch (e) { setSaveError(true); }
  }

  async function toggleItemFeatured(id, next) {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, featured: next } : i)));
    try { await apiRequest(`/items?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ featured: next }) }, session, updateSession); }
    catch (e) { setSaveError(true); }
  }

  // ticks (or unticks) one marketplace, or a list of them, for an item; the stored value is the day it was ticked
  async function setItemPlatform(id, platformIds, on) {
    const current = items.find((i) => i.id === id);
    if (!current) return;
    const ids = Array.isArray(platformIds) ? platformIds : [platformIds];
    const apply = (listed) => ids.reduce((acc, pid) => withPlatform(acc, pid, on), listed);
    const next = apply(current.listedPlatforms);
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, listedPlatforms: apply(i.listedPlatforms) } : i)));
    try { await apiRequest(`/items?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ listed_platforms: next }) }, session, updateSession); }
    catch (e) { setSaveError(true); }
  }

  // copying a marketplace's text ticks it as listed there (Carousell, Facebook, Grailed only; never for sold items)
  function markCopied(item, platformId) {
    if (item.status === "sold" || !KIT_PLATFORMS.some((k) => k.id === platformId) || isListedOn(item, platformId)) return;
    setItemPlatform(item.id, platformId, true);
  }

  async function toggleItemStorefront(id, next) {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, showOnStorefront: next } : i)));
    try { await apiRequest(`/items?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ show_on_storefront: next }) }, session, updateSession); }
    catch (e) { setSaveError(true); }
  }

  async function bulkSetStorefront(next) {
    if (bulkSelectedIds.size === 0) return;
    const ids = Array.from(bulkSelectedIds);
    setBulkUpdating(true);
    setItems((prev) => prev.map((i) => (bulkSelectedIds.has(i.id) ? { ...i, showOnStorefront: next } : i)));
    try {
      await apiRequest(`/items?id=in.(${ids.join(",")})`, { method: "PATCH", body: JSON.stringify({ show_on_storefront: next }) }, session, updateSession);
      setBulkSelectedIds(new Set());
      setBulkSelectMode(false);
    } catch (e) {
      setSaveError(true);
    } finally {
      setBulkUpdating(false);
    }
  }

  async function savePurchase() {
    if (!session || purchaseSaving) return;
    if (!purchaseForm.cost || !purchaseForm.place.trim()) return;
    setPurchaseSaving(true);
    try {
      let photo = purchaseForm.photo;
      let receiptPhoto = purchaseForm.receiptPhoto;
      if (photo && photo.startsWith("data:")) photo = await uploadPhotoToStorage(photo, `${session.user.id}/purchase_${Date.now()}.jpg`, session);
      if (receiptPhoto && receiptPhoto.startsWith("data:")) receiptPhoto = await uploadPhotoToStorage(receiptPhoto, `${session.user.id}/receipt_${Date.now()}.jpg`, session);
      const row = purchaseToRow({ ...purchaseForm, photo, receiptPhoto }, session.user.id);
      const [inserted] = await apiRequest("/purchases", { method: "POST", body: JSON.stringify(row) }, session, updateSession);
      setPurchases((prev) => [rowToPurchase(inserted), ...prev]);
      setPurchaseForm({ cost: "", place: "", photo: "", receiptPhoto: "", pieces: "", parcelRm: "", purchasedOn: new Date().toISOString().slice(0, 10) });
    } catch (e) {
      setSaveError(true);
    } finally {
      setPurchaseSaving(false);
    }
  }

  async function removePurchase(id) {
    // items whose cost came from this purchase get their old cost back first
    const linked = items.filter((i) => i.purchaseId === id && i.costLinkedAt).map((i) => i.id);
    if (linked.length && !window.confirm(`${linked.length} item${linked.length === 1 ? "" : "s"} get their cost from this purchase. Delete it and put their old costs back?`)) return false;
    try {
      if (linked.length) await unlinkItems(linked);
      setPurchases((prev) => prev.filter((p) => p.id !== id).map((p) => (p.forPurchaseId === id ? { ...p, forPurchaseId: null } : p)));
      await apiRequest(`/purchases?id=eq.${id}`, { method: "DELETE" }, session, updateSession);
    } catch (e) { setSaveError(true); }
  }

  // --- cost per piece from purchases ---
  // cost per piece = (purchase price + parcel + laundry rows linked to it) / pieces; same sum as purchase_piece_cost() in the database
  function pieceCostOf(p) {
    if (!p || !(Number(p.pieces) > 0)) return null;
    const laundry = purchases.filter((l) => l.forPurchaseId === p.id).reduce((sum, l) => sum + Number(l.cost || 0), 0);
    return Math.round(((Number(p.cost || 0) + Number(p.parcelRm || 0) + laundry) / Number(p.pieces)) * 100) / 100;
  }
  const stockBuys = useMemo(() => purchases.filter((p) => Number(p.pieces) > 0), [purchases]);
  const costChangedItems = useMemo(() => items.filter((i) => i.costLinkedAt), [items]);
  const [monthlyCosts, setMonthlyCosts] = useState([]);
  useEffect(() => {
    if (!session) { setMonthlyCosts([]); return; }
    apiRequest("/monthly_costs?select=*&order=created_at.asc", { method: "GET" }, session, updateSession).then((rows) => setMonthlyCosts(rows || [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.access_token]);
  async function addMonthlyCost(row) {
    const [inserted] = await apiRequest("/monthly_costs", { method: "POST", body: JSON.stringify({ ...row, user_id: session.user.id }) }, session, updateSession);
    setMonthlyCosts((prev) => [...prev, inserted]);
  }
  async function removeMonthlyCost(id) {
    const keep = monthlyCosts;
    setMonthlyCosts((prev) => prev.filter((c) => c.id !== id));
    try { await apiRequest(`/monthly_costs?id=eq.${id}`, { method: "DELETE" }, session, updateSession); }
    catch (e) { setMonthlyCosts(keep); setSaveError(true); }
  }
  function mergeItemRows(rows) {
    if (!rows || !rows.length) return;
    const byId = new Map(rows.map((r) => [r.id, rowToItem(r)]));
    setItems((prev) => prev.map((i) => byId.get(i.id) || i));
  }
  async function linkItems(purchaseId, ids) {
    const rows = await apiRequest("/rpc/link_items_to_purchase", { method: "POST", body: JSON.stringify({ p_purchase: purchaseId, p_items: ids }) }, session, updateSession);
    mergeItemRows(rows);
    return rows || [];
  }
  async function unlinkItems(ids) {
    const rows = await apiRequest("/rpc/unlink_items", { method: "POST", body: JSON.stringify({ p_items: ids }) }, session, updateSession);
    mergeItemRows(rows);
    return rows || [];
  }
  async function bulkLink(purchaseId) {
    if (!purchaseId || bulkSelectedIds.size === 0) return;
    setBulkUpdating(true); setBulkLinkMsg("");
    try {
      const rows = await linkItems(purchaseId, Array.from(bulkSelectedIds));
      setBulkLinkMsg(`Linked ${rows.length}. Their old costs are kept.`);
      setBulkSelectedIds(new Set());
    } catch (e) { setBulkLinkMsg(e.message || "Couldn't link them. Try again."); }
    finally { setBulkUpdating(false); }
  }
  async function bulkUnlink() {
    const ids = Array.from(bulkSelectedIds).filter((id) => items.find((i) => i.id === id && i.costLinkedAt));
    if (!ids.length) return;
    setBulkUpdating(true); setBulkLinkMsg("");
    try {
      const rows = await unlinkItems(ids);
      setBulkLinkMsg(`Unlinked ${rows.length}. Old costs are back.`);
      setBulkSelectedIds(new Set());
    } catch (e) { setBulkLinkMsg("Couldn't unlink them. Try again."); }
    finally { setBulkUpdating(false); }
  }
  // pieces, parcel and which laundry rows belong to a stock buy; linked items then get the new cost per piece
  async function savePurchaseCosting(id, { pieces, parcelRm, laundryIds }) {
    const patch = {
      pieces: pieces === "" || pieces == null ? null : Math.round(Number(pieces)) || null,
      parcel_rm: parcelRm === "" || parcelRm == null ? null : Number(parcelRm),
    };
    const [updated] = await apiRequest(`/purchases?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(patch) }, session, updateSession);
    const was = purchases.filter((p) => p.forPurchaseId === id).map((p) => p.id);
    const add = laundryIds.filter((x) => !was.includes(x));
    const drop = was.filter((x) => !laundryIds.includes(x));
    if (add.length) await apiRequest(`/purchases?id=in.(${add.join(",")})`, { method: "PATCH", body: JSON.stringify({ for_purchase_id: id }) }, session, updateSession);
    if (drop.length) await apiRequest(`/purchases?id=in.(${drop.join(",")})`, { method: "PATCH", body: JSON.stringify({ for_purchase_id: null }) }, session, updateSession);
    setPurchases((prev) => prev.map((p) => {
      if (p.id === id) return rowToPurchase(updated);
      if (add.includes(p.id)) return { ...p, forPurchaseId: id };
      if (drop.includes(p.id)) return { ...p, forPurchaseId: null };
      return p;
    }));
    const rows = await apiRequest("/rpc/recost_purchase", { method: "POST", body: JSON.stringify({ p_purchase: id }) }, session, updateSession);
    mergeItemRows(rows);
    return (rows || []).length;
  }

  // --- POS: search, cart, checkout ---
  const availableStock = items.filter((i) => i.status !== "sold" && !isReserved(i));
  const heldCount = items.filter((i) => i.status !== "sold" && isReserved(i)).length;
  const searchResults = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    if (!q) return []; // search-to-reveal: nothing shown until the user searches
    return availableStock.filter((i) =>
      (i.sku || "").toLowerCase().includes(q) ||
      (i.brand || "").toLowerCase().includes(q) ||
      (i.itemType || "").toLowerCase().includes(q) ||
      productTitle(i).toLowerCase().includes(q)
    );
  }, [skuSearch, items]);

  function addToCart(item) {
    const sale = saleFor(item, { store: storefront && storefront.sale, collections });
    const saleDiscount = sale.off > 0 ? sale.off : 0;
    setCart((prev) => (prev.some((c) => c.id === item.id) ? prev : [...prev, { id: item.id, discount: saleDiscount }]));
  }
  function removeFromCart(id) { setCart((prev) => prev.filter((c) => c.id !== id)); }
  function updateDiscount(id, discount) {
    const d = Math.max(0, parseFloat(discount) || 0);
    setCart((prev) => prev.map((c) => (c.id === id ? { ...c, discount: d } : c)));
  }
  // discount is transaction-only — never written back to the product's stored price
  const baseLines = cart.map((c) => {
    const item = items.find((i) => i.id === c.id);
    if (!item) return null;
    const originalPrice = Number(item.price || 0);
    const discount = Math.min(c.discount || 0, originalPrice);
    const finalPrice = originalPrice - discount;
    const onSale = saleFor(item, { store: storefront && storefront.sale, collections }).off > 0;
    return { ...item, discount, originalPrice, finalPrice, onSale };
  }).filter(Boolean);
  const cartSubtotal = baseLines.reduce((sum, l) => sum + l.originalPrice, 0);
  const itemDiscountTotal = baseLines.reduce((sum, l) => sum + l.discount, 0);
  const afterItemDiscounts = Math.round((cartSubtotal - itemDiscountTotal) * 100) / 100;
  const cartLines = allocateOrderDiscount(baseLines, Number(orderDiscount) || 0);
  const orderDiscountApplied = Math.round(cartLines.reduce((sum, l) => sum + l.orderShare, 0) * 100) / 100;
  const orderDiscountCapped = (Number(orderDiscount) || 0) > afterItemDiscounts + 0.004;
  const cartDiscount = Math.round((itemDiscountTotal + orderDiscountApplied) * 100) / 100;
  const cartTotal = Math.round((cartSubtotal - cartDiscount) * 100) / 100;
  const postageAmount = Math.max(0, Number(postage) || 0); // 0 = DFOD (customer pays the courier on delivery)
  const quotedToCollect = Math.round((cartTotal + (postageBy === "customer" ? postageAmount : 0)) * 100) / 100;
  // "Customer paid": the real amount received. Anything above the items is postage you charged, so it is saved as the postage on the sale
  const paidEntered = paidInput.trim() === "" ? null : Number(paidInput);
  const paidActive = postageBy === "customer" && postageAmount > 0 && paidEntered != null && Number.isFinite(paidEntered);
  const paidTooLow = paidActive && paidEntered < quotedToCollect - 0.004;
  const extraPaid = paidActive && !paidTooLow ? Math.round((paidEntered - quotedToCollect) * 100) / 100 : 0; // paid above the quote: kept as extra profit, postage stays as quoted
  const effectivePostage = postageAmount;
  const amountToCollect = quotedToCollect + extraPaid;
  const salePhoneBad = !!saleCustomer.phone.trim() && !normalizePhone(saleCustomer.phone);
  const saleMatches = (() => {
    const digits = saleCustomer.phone.replace(/\D/g, "");
    const q = digits.startsWith("0") ? "60" + digits.slice(1) : digits;
    const n = saleCustomer.name.trim().toLowerCase();
    if (digits.length < 3 && n.length < 2) return [];
    const exact = normalizePhone(saleCustomer.phone);
    return customers.filter((c) => c.phone !== exact && ((digits.length >= 3 && (c.phone.includes(q) || c.phone.includes(digits))) || (n.length >= 2 && c.name.toLowerCase().includes(n)))).slice(0, 4);
  })();

  // finds the customer by phone (or creates them) so a sale can be linked to them
  async function ensureCustomer(phone, name) {
    const existing = customers.find((c) => c.phone === phone);
    const cleanName = String(name || "").trim();
    if (existing) {
      if (cleanName && cleanName !== existing.name) {
        await apiRequest(`/customers?id=eq.${existing.id}`, { method: "PATCH", body: JSON.stringify({ name: cleanName }) }, session, updateSession);
        setCustomers((prev) => prev.map((c) => (c.id === existing.id ? { ...c, name: cleanName } : c)));
      }
      return existing.id;
    }
    const [inserted] = await apiRequest("/customers", { method: "POST", body: JSON.stringify({ user_id: session.user.id, name: cleanName || null, phone }) }, session, updateSession);
    setCustomers((prev) => [rowToCustomer(inserted), ...prev]);
    return inserted.id;
  }

  async function completeSale() {
    if (cartLines.length === 0 || !session || salePhoneBad || paidTooLow) return;
    setSaveError(false);
    const soldOn = new Date().toISOString().slice(0, 10);
    const soldIds = cartLines.map((l) => l.id);
    const salePhone = normalizePhone(saleCustomer.phone);
    try {
      const customerId = salePhone ? await ensureCustomer(salePhone, saleCustomer.name) : null;
      const txnRow = txnToRow({
        timestamp: new Date().toISOString(), method: payMethod, total: cartTotal, subtotal: cartSubtotal, discount: cartDiscount, postage: effectivePostage, extraPaid, postageBy: effectivePostage > 0 ? postageBy : "customer", customerId, platform: salePlatform,
        lines: cartLines.map((l) => ({ title: productTitle(l), sku: l.sku, price: l.price, cost: Number(l.cost || 0), discount: Math.round((l.discount + l.orderShare) * 100) / 100, finalPrice: l.finalPrice })),
      }, session.user.id);
      await apiRequest(`/items?id=in.(${soldIds.join(",")})`, { method: "PATCH", body: JSON.stringify({ status: "sold", sold_on: soldOn }) }, session, updateSession);
      const [insertedTxn] = await apiRequest("/transactions", { method: "POST", body: JSON.stringify(txnRow) }, session, updateSession);
      setItems((prev) => prev.map((i) => (soldIds.includes(i.id) ? { ...i, status: "sold", soldOn } : i)));
      setTxns((prev) => [rowToTxn(insertedTxn), ...prev]);
      setReceiptMsg("");
      setReceiptTxn({ ...rowToTxn(insertedTxn), invoiceNumber: `INV-${String(txns.length + 1).padStart(4, "0")}`, itemIds: soldIds });
      setCart([]);
      setPostage("");
      setPaidInput("");
      setPostageBy("customer");
      setOrderDiscount("");
      setSaleCustomer({ name: "", phone: "" });
      setSalePlatform("");
    } catch (e) {
      setSaveError(true);
    }
  }

  // the one-tap "send tracking" button calls this as WhatsApp opens: it remembers the tracking number and that it was sent
  async function markShipped(txnId, { phone, name, tracking, courier }) {
    if (!session) return;
    setSaveError(false);
    try {
      const customerId = await ensureCustomer(phone, name);
      const shippedAt = new Date().toISOString();
      const trackingNo = String(tracking || "").trim();
      await apiRequest(`/transactions?id=eq.${txnId}`, { method: "PATCH", body: JSON.stringify({ customer_id: customerId, tracking_no: trackingNo, shipped_at: shippedAt, courier: courier || null }) }, session, updateSession);
      setTxns((prev) => prev.map((t) => (t.id === txnId ? { ...t, customerId, trackingNo, shippedAt, courier: courier || "" } : t)));
    } catch (e) { setSaveError(true); }
  }

  // marks a sale delivered (keeps the first delivered date if it was already marked); undo clears it
  async function markDelivered(txnId, { phone, name, undo } = {}) {
    if (!session) return;
    setSaveError(false);
    try {
      const existing = txns.find((t) => t.id === txnId);
      const customerId = phone && !undo ? await ensureCustomer(phone, name) : null;
      const deliveredAt = undo ? null : ((existing && existing.deliveredAt) || new Date().toISOString());
      const patch = { delivered_at: deliveredAt };
      if (customerId) patch.customer_id = customerId;
      await apiRequest(`/transactions?id=eq.${txnId}`, { method: "PATCH", body: JSON.stringify(patch) }, session, updateSession);
      setTxns((prev) => prev.map((t) => (t.id === txnId ? { ...t, deliveredAt, ...(customerId ? { customerId } : {}) } : t)));
    } catch (e) { setSaveError(true); }
  }

  async function refreshOrders() {
    if (!session) return;
    try {
      await apiRequest("/rpc/refresh_orders", { method: "POST", body: "{}" }, session, updateSession).catch(() => {});
      const [os, ps, ss] = await Promise.all([
        apiRequest("/orders?select=*,order_items(*),order_events(*)&order=created_at.desc&limit=200", { method: "GET" }, session, updateSession),
        apiRequest("/order_private?select=*", { method: "GET" }, session, updateSession).catch(() => []),
        apiRequest("/shop_settings?select=*", { method: "GET" }, session, updateSession).catch(() => []),
      ]);
      setOrders(os || []);
      const m = {}; (ps || []).forEach((x) => { m[x.order_id] = x; }); setOrderPrivate(m);
      setShopSettings((ss && ss[0]) || null);
      setCheckoutOpenAdmin(await checkoutIsOpen());
    } catch (e) { setOrders((prev) => prev || []); }
  }
  // Mark paid and refunds change pieces, sales and customers, so bring those up to date too
  async function reloadSales() {
    try {
      const [itemRows, txnRows, customerRows] = await Promise.all([
        apiRequest("/items?select=*&order=created_at.desc", { method: "GET" }, session, updateSession),
        apiRequest("/transactions?select=*&order=occurred_at.desc", { method: "GET" }, session, updateSession),
        apiRequest("/customers?select=*&order=created_at.desc", { method: "GET" }, session, updateSession).catch(() => null),
      ]);
      setItems((itemRows || []).map(rowToItem)); setTxns((txnRows || []).map(rowToTxn));
      if (customerRows !== null) setCustomers((customerRows || []).map(rowToCustomer));
    } catch (e) {}
  }
  async function actOnOrder(name, args) {
    try {
      await apiRequest(`/rpc/${name}`, { method: "POST", body: JSON.stringify(args) }, session, updateSession);
      await refreshOrders();
      if (name === "admin_mark_paid" || name === "admin_cancel_order") await reloadSales();
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  }
  async function saveOrderNote(orderId, note) {
    try {
      await apiRequest("/order_private?on_conflict=order_id", { method: "POST", body: JSON.stringify({ order_id: orderId, admin_note: String(note || "").trim() || null }), headers: { Prefer: "resolution=merge-duplicates,return=representation" } }, session, updateSession);
      setOrderPrivate((prev) => ({ ...prev, [orderId]: { ...(prev[orderId] || { order_id: orderId }), admin_note: String(note || "").trim() || null } }));
    } catch (e) { setSaveError(true); }
  }
  async function saveShopSettings(f) {
    try {
      const row = { user_id: session.user.id, ship_west: Number(f.west), ship_east: Number(f.east), free_ship_min: String(f.freeMin).trim() === "" ? null : Number(f.freeMin), hold_hours: Number(f.hold), payment_instructions: String(f.payment || "").trim() || null, payment_qr_url: f.qr || null, updated_at: new Date().toISOString() };
      const rows = await apiRequest("/shop_settings?on_conflict=user_id", { method: "POST", body: JSON.stringify(row), headers: { Prefer: "resolution=merge-duplicates,return=representation" } }, session, updateSession);
      setShopSettings((rows && rows[0]) || row);
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  }
  async function toggleCheckout(open) {
    try {
      await apiRequest("/rpc/admin_set_checkout_open", { method: "POST", body: JSON.stringify({ p_open: !!open }) }, session, updateSession);
      setCheckoutOpenAdmin(!!open);
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  }
  const sessionUserId = session && session.user ? session.user.id : null;
  useEffect(() => { if (sessionUserId) refreshOrders(); }, [sessionUserId]);
  useEffect(() => {
    if (tab !== "orders" || !sessionUserId) return;
    refreshOrders();
    const t = setInterval(refreshOrders, 60000);
    return () => clearInterval(t);
  }, [tab, sessionUserId]);

  async function addCustomer(phone, name) {
    try {
      const existed = customers.some((c) => c.phone === phone);
      await ensureCustomer(phone, name);
      return { ok: true, existed };
    } catch (e) { setSaveError(true); return { ok: false }; }
  }

  async function renameCustomer(id, name) {
    const clean = String(name || "").trim();
    setCustomers((prev) => prev.map((c) => (c.id === id ? { ...c, name: clean } : c)));
    try { await apiRequest(`/customers?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ name: clean || null }) }, session, updateSession); }
    catch (e) { setSaveError(true); }
  }

  async function deleteCustomer(id) {
    setCustomers((prev) => prev.filter((c) => c.id !== id));
    setTxns((prev) => prev.map((t) => (t.customerId === id ? { ...t, customerId: null } : t)));
    try { await apiRequest(`/customers?id=eq.${id}`, { method: "DELETE" }, session, updateSession); }
    catch (e) { setSaveError(true); }
  }

  async function saveMessages(ship, promo, delivered) {
    const row = { user_id: session.user.id, ship_message: ship || null, promo_message: promo || null, delivered_message: delivered || null, updated_at: new Date().toISOString() };
    try {
      await apiRequest("/customer_messages?on_conflict=user_id", { method: "POST", body: JSON.stringify(row), headers: { Prefer: "resolution=merge-duplicates,return=representation" } }, session, updateSession);
      setMessages({ ship: ship || "", promo: promo || "", delivered: delivered || "" });
      return true;
    } catch (e) { setSaveError(true); return false; }
  }

  // --- Sales: invoice numbering (stable, assigned by chronological order across all sales) ---
  const invoicedTxns = useMemo(() => {
    const chronological = [...txns].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    const numberOf = new Map();
    chronological.forEach((t, idx) => numberOf.set(t.id, `INV-${String(idx + 1).padStart(4, "0")}`));
    return txns.map((t) => ({ ...t, invoiceNumber: numberOf.get(t.id) })); // preserves newest-first order
  }, [txns]);

  const availableSalesYears = useMemo(() => {
    const years = new Set(invoicedTxns.map((t) => new Date(t.timestamp).getFullYear()));
    years.add(now.getFullYear());
    return Array.from(years).sort((a, b) => b - a);
  }, [invoicedTxns]);

  const periodTxns = useMemo(() => {
    return invoicedTxns.filter((t) => {
      const d = new Date(t.timestamp);
      if (salesPeriodType === "monthly") return d.getFullYear() === salesYear && d.getMonth() === salesMonth;
      return d.getFullYear() === salesYear;
    });
  }, [invoicedTxns, salesPeriodType, salesYear, salesMonth]);

  const salesSummary = useMemo(() => {
    const round2 = (n) => Math.round(n * 100) / 100; // avoids floating-point artifacts like 41.269999999999996
    const totalSales = round2(periodTxns.reduce((sum, t) => sum + Number(t.total || 0), 0));
    const orders = periodTxns.length;
    const unitsSold = periodTxns.reduce((sum, t) => sum + t.lines.length, 0);
    const discounts = round2(periodTxns.reduce((sum, t) => sum + Number(t.discount || 0), 0));
    const postageCollected = round2(periodTxns.reduce((sum, t) => sum + postageMath(t).collected, 0));
    const postagePaid = round2(periodTxns.reduce((sum, t) => sum + postageMath(t).known, 0));
    // net profit = final sale price minus cost, per line, plus any gap between the postage collected and what the courier charged (sales made before cost-tracking default cost to 0)
    const netProfit = round2(periodTxns.reduce((sum, t) => sum + t.lines.reduce((s, l) => s + (Number(l.finalPrice || 0) - Number(l.cost || 0)), 0) + postageMath(t).profit, 0));
    return { totalSales, orders, unitsSold, discounts, netProfit, postage: postageCollected, postagePaid };
  }, [periodTxns]);

  const purchasesInPeriod = useMemo(() => {
    return purchases.filter((p) => {
      if (!p.purchasedOn) return false;
      const d = new Date(p.purchasedOn);
      return d.getMonth() === purchasePeriod.month && d.getFullYear() === purchasePeriod.year;
    });
  }, [purchases, purchasePeriod]);

  const purchaseSummary = useMemo(() => {
    const raw = purchasesInPeriod.reduce((sum, p) => sum + Number(p.cost || 0), 0);
    const totalCost = Math.round(raw * 100) / 100; // avoids floating-point artifacts like 41.269999999999996
    return { totalCost, count: purchasesInPeriod.length };
  }, [purchasesInPeriod]);

  const salesGraphData = useMemo(() => {
    if (salesPeriodType === "monthly") {
      const daysInMonth = new Date(salesYear, salesMonth + 1, 0).getDate();
      const byDay = new Array(daysInMonth).fill(0);
      periodTxns.forEach((t) => { byDay[new Date(t.timestamp).getDate() - 1] += Number(t.total || 0); });
      return byDay.map((revenue, idx) => ({ label: String(idx + 1), revenue }));
    }
    const monthLabels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const byMonth = new Array(12).fill(0);
    periodTxns.forEach((t) => { byMonth[new Date(t.timestamp).getMonth()] += Number(t.total || 0); });
    return byMonth.map((revenue, idx) => ({ label: monthLabels[idx], revenue }));
  }, [periodTxns, salesPeriodType, salesYear, salesMonth]);

  const selectedInvoice = invoicedTxns.find((t) => t.id === selectedInvoiceId) || null;
  const storeLink = storefront && storefront.slug ? `${typeof window !== "undefined" ? window.location.origin : ""}/store/${storefront.slug}` : "";
  const shipTemplate = messages.ship || DEFAULT_SHIP_MESSAGE;
  const ordersTodo = (orders || []).filter((o) => orderBucket(o) === "todo").length;
  const ordersTabLabel = ordersTodo > 0 ? `Orders (${ordersTodo})` : "Orders";
  const shipPhoneNorm = normalizePhone(shipPhone);
  const shipReady = !!selectedInvoice && !!shipPhoneNorm && shipTracking.trim().length > 0 && !!shipCourier;
  const shipText = renderMessage(shipTemplate, { name: shipName, tracking: shipTracking, store: storeLink, courier: shipCourier, trackLink: trackLinkFor(shipCourier, shipTracking) });
  const shipLink = waChatLink(shipPhoneNorm, shipText);
  const deliveredText = renderMessage(messages.delivered || DEFAULT_DELIVERED_MESSAGE, { name: shipName, store: storeLink });
  const deliveredLink = waChatLink(shipPhoneNorm, deliveredText);
  const customerById = useMemo(() => { const m = new Map(); customers.forEach((c) => m.set(c.id, c)); return m; }, [customers]);
  // opening an invoice pre-fills the buyer and any tracking number already saved on it
  useEffect(() => {
    const t = selectedInvoiceId ? txns.find((x) => x.id === selectedInvoiceId) : null;
    const c = t && t.customerId ? customers.find((x) => x.id === t.customerId) : null;
    setShipPhone(c ? formatPhone(c.phone) : "");
    setShipName(c ? c.name : "");
    setShipTracking(t ? t.trackingNo || "" : "");
    setShipCourier(t ? t.courier || "" : "");
  }, [selectedInvoiceId]);
  const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  const stats = useMemo(() => {
    const listed = items.filter((i) => i.status === "listed");
    const sold = items.filter((i) => i.status === "sold");
    const profit = sold.reduce((sum, i) => sum + (Number(i.price || 0) - Number(i.cost || 0)), 0);
    return { listedCount: listed.length, soldCount: sold.length, profit };
  }, [items]);

  // --- Stock Ledger: search + detail + export ---
  const skuDupIds = useMemo(() => skuDuplicateIds(items), [items]);
  const skuClash = useMemo(() => findSkuClashes(items, form.sku, editingId), [items, form.sku, editingId]);
  const nextSkuNo = useMemo(() => nextSkuNumber(items), [items]);
  // a new listing starts on the next free number; it stops following once you type your own
  useEffect(() => {
    if (editingId || !form.skuAuto) return;
    setForm((f) => { const want = joinSku(nextSkuNo, splitSku(f.sku).suffix); return !f.skuAuto || f.sku === want ? f : { ...f, sku: want }; });
  }, [nextSkuNo, editingId, form.skuAuto, form.sku]);
  const ledgerItems = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    let base = items;
    const f = ledgerStatusFilter === "dupes" && skuDupIds.size === 0 ? "all" : ledgerStatusFilter;
    if (f === "listed") base = base.filter((i) => i.status !== "sold");
    if (f === "sold") base = base.filter((i) => i.status === "sold");
    if (f === "dupes") base = base.filter((i) => skuDupIds.has(i.id)).sort((a, b) => (Number(skuNumber(a.sku)) || 0) - (Number(skuNumber(b.sku)) || 0) || String(a.sku).localeCompare(String(b.sku)));
    // "not on X" only looks at unsold items
    if (ledgerPlatformFilter.startsWith("not-")) {
      const pid = ledgerPlatformFilter.slice(4);
      base = base.filter((i) => i.status !== "sold" && expectedPlatforms(i).includes(pid) && !isListedOn(i, pid));
    }
    if (ledgerPlatformFilter === "takedown") base = base.filter((i) => stillUpOn(i).length > 0);
    if (!q) return base;
    return base.filter((i) =>
      (i.sku || "").toLowerCase().includes(q) ||
      (i.brand || "").toLowerCase().includes(q) ||
      (i.itemType || "").toLowerCase().includes(q) ||
      (CATEGORY_LABELS[i.category] || "").toLowerCase().includes(q) || shopCategoryLabel(shopCategoryOf(i)).toLowerCase().includes(q) ||
      productTitle(i).toLowerCase().includes(q) ||
      (i.status || "").toLowerCase().includes(q)
    );
  }, [items, ledgerSearch, ledgerStatusFilter, ledgerPlatformFilter, skuDupIds]);
  const platformCounts = useMemo(() => {
    const unsold = items.filter((i) => i.status !== "sold");
    const counts = { takedown: items.filter((i) => stillUpOn(i).length > 0).length };
    KIT_PLATFORMS.forEach((p) => { counts[`not-${p.id}`] = unsold.filter((i) => expectedPlatforms(i).includes(p.id) && !isListedOn(i, p.id)).length; });
    return counts;
  }, [items]);

  const crosslistItems = useMemo(() => {
    const q = crosslistSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) =>
      (i.sku || "").toLowerCase().includes(q) ||
      (i.brand || "").toLowerCase().includes(q) ||
      (CATEGORY_LABELS[i.category] || "").toLowerCase().includes(q) || shopCategoryLabel(shopCategoryOf(i)).toLowerCase().includes(q) ||
      productTitle(i).toLowerCase().includes(q)
    );
  }, [items, crosslistSearch]);

  const detailItem = items.find((i) => i.id === detailId) || null;
  const purchaseDetail = purchases.find((p) => p.id === purchaseDetailId) || null;

  async function exportStockTake(scope) {
    const XLSX = await import("xlsx");
    const list = scope === "listed" ? items.filter((i) => i.status !== "sold") : items;
    const dateStr = new Date().toLocaleDateString();
    const rows = [
      ["I SELL EVERYTHING"], ["STOCK TAKE"], [`Date: ${dateStr}`], [],
      ["No.", "SKU", "Title", "Category", "Item Type", "Cost (RM)", "Price (RM)", "Status", "COUNT"],
      ...list.map((i, idx) => [
        idx + 1, i.sku || "-", productTitle(i), CATEGORY_LABELS[i.category] || "-", i.itemType || "-",
        Number(i.cost || 0), Number(i.price || 0), (i.status || "listed").toUpperCase(), "",
      ]),
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = [{ wch: 5 }, { wch: 10 }, { wch: 22 }, { wch: 14 }, { wch: 16 }, { wch: 11 }, { wch: 11 }, { wch: 10 }, { wch: 8 }];
    ws["!rows"] = rows.map((_, idx) => (idx < 4 ? { hpx: 18 } : idx === 4 ? { hpx: 22 } : { hpx: 24 }));
    ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 8 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 8 } }, { s: { r: 2, c: 0 }, e: { r: 2, c: 8 } }];
    ws["!margins"] = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
    ws["!freeze"] = { xSplit: 0, ySplit: 5, topLeftCell: "A6", state: "frozen" };
    ws["!pageSetup"] = { orientation: "landscape", fitToWidth: 1, fitToHeight: 0 };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Stock Take");
    XLSX.writeFile(wb, `stock-take-${scope}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function downloadSampleImportCsv() {
    const rows = [
      CSV_IMPORT_COLUMNS,
      ["Uniqlo Fleece Jacket", "Apparel", "Jacket", "Uniqlo", "9", "Navy", "8", "small pilling near cuff", "15", "45", "TZ-014"],
      ["Casio Watch", "Watches", "Digital Watch", "Casio", "8", "Black", "", "", "60", "150", "TZ-015"],
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "ravuno-import-template.csv";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function handleCsvImport(file) {
    if (!file || !session) return;
    setCsvImporting(true);
    setCsvImportResult(null);
    const { default: Papa } = await import("papaparse");
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        try {
          const rows = results.data;
          const today = new Date().toISOString().slice(0, 10);
          const validRows = rows.filter((r) => (r.title || r.Title || "").trim());
          const skipped = rows.length - validRows.length;
          const newRows = validRows.map((r) => {
            const get = (key) => r[key] ?? r[key.charAt(0).toUpperCase() + key.slice(1)] ?? "";
            const title = String(get("title")).trim();
            return {
              user_id: session.user.id,
              title,
              ...(() => { const r = resolveImportCategory(get("category"), get("itemType") || get("item_type") || ""); return { category: r.category, item_type: r.itemType || null }; })(),
              brand: String(get("brand")).trim() || null,
              condition: String(get("condition")).trim() || null,
              colour: String(get("colour") || get("color")).trim() || null,
              colour_condition: String(get("colourCondition") || get("colour_condition")).trim() || null,
              remark: String(get("remark")).trim() || null,
              cost: get("cost") === "" ? null : Number(get("cost")) || null,
              price: get("price") === "" ? null : Number(get("price")) || null,
              sku: String(get("sku")).trim() || null,
              status: "listed", attributes: {}, custom_attributes: [], photos: [],
              added_on: today, listed_on: today,
            };
          });
          if (newRows.length > 0) {
            const inserted = await apiRequest("/items", { method: "POST", body: JSON.stringify(newRows) }, session, updateSession);
            setItems((prev) => [...(inserted || []).map(rowToItem), ...prev]);
          }
          setCsvImportResult({ added: newRows.length, skipped });
        } catch (e) {
          setCsvImportResult({ added: 0, skipped: 0, error: true });
        } finally {
          setCsvImporting(false);
        }
      },
      error: () => { setCsvImporting(false); setCsvImportResult({ added: 0, skipped: 0, error: true }); },
    });
  }


  if (recovery) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center p-6" style={{ background: "#0B0B0C", fontFamily: "'Inter', sans-serif" }}>
        <style>{`@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600;700;800&display=swap');`}</style>
        <div className="w-full max-w-sm rounded-xl border p-6" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
          <h1 className="text-xl font-semibold mb-1 text-center" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Set a new password</h1>
          {recoveryStatus === "done" ? (
            <p className="text-sm text-center mt-4" style={{ color: "#C9A567" }}>Password updated — signing you in…</p>
          ) : recoveryFactor ? (
            <div className="mt-4">
              <p className="text-sm mb-3 text-center" style={{ color: "#8C8A85" }}>First, enter the 6 digits from your authenticator app.</p>
              <CodeForm session={{ access_token: recovery.accessToken }} factorId={recoveryFactor.id}
                onDone={(next) => setRecovery({ accessToken: next.access_token, refreshToken: next.refresh_token })} />
            </div>
          ) : (
            <form onSubmit={handleSetNewPassword} className="mt-4">
              <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New password" autoFocus
                className="w-full px-3 py-2.5 rounded-lg border text-sm outline-none mb-3" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
              {recoveryError && <p className="text-xs mb-3" style={{ color: "#C9695E" }}>{recoveryError}</p>}
              <button type="submit" disabled={recoveryStatus === "saving"}
                className="w-full py-2.5 rounded-xl text-sm font-semibold" style={{ background: "#C9A567", color: "#0B0B0C", opacity: recoveryStatus === "saving" ? 0.6 : 1 }}>
                {recoveryStatus === "saving" ? "Saving…" : "Update password"}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (session === undefined) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center" style={{ background: "#0B0B0C", fontFamily: "'Inter', sans-serif" }}>
        <style>{`@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700;800&display=swap');`}</style>
        <Loader2 size={20} className="animate-spin" style={{ color: "#75726C" }} />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center px-6" style={{ background: "#0B0B0C", fontFamily: "'Inter', sans-serif" }}>
        <style>{`@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700;800&display=swap');`}</style>
        <div className="w-full max-w-sm">
          <div className="flex items-baseline gap-2 justify-center mb-8">
            <span className="text-2xl font-semibold tracking-tight" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>RAVUNO</span>
            <span className="text-[10px] font-medium tracking-wider" style={{ color: "#75726C" }}>V4.23</span>
          </div>
          <div className="rounded-xl border p-6" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
            <h1 className="text-lg font-semibold mb-1" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>
              Sign in
            </h1>
            <p className="text-xs mb-5" style={{ color: "#75726C" }}>
              Private inventory. Sign in to continue.
            </p>
            {authNotice && <p className="text-xs px-3 py-2 rounded-lg mb-4" style={{ background: "#241F13", color: "#C9A567" }}>{authNotice}</p>}
            {authError && <p className="text-xs px-3 py-2 rounded-lg mb-4" style={{ background: "#2A1715", color: "#C9695E" }}>{authError}</p>}

            {showForgotPassword ? (
              <>
                <p className="text-xs mb-3" style={{ color: "#8C8A85" }}>Enter your email and we'll send a password reset link.</p>
                {forgotStatus === "sent" ? (
                  <p className="text-xs px-3 py-2 rounded-lg mb-3" style={{ background: "#241F13", color: "#C9A567" }}>Check your email for a reset link.</p>
                ) : (
                  <form onSubmit={handleForgotPasswordSubmit} className="space-y-3">
                    <Field label="Email" type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} placeholder="you@example.com" />
                    {forgotStatus === "error" && <p className="text-xs" style={{ color: "#C9695E" }}>Couldn't send the reset email — try again.</p>}
                    <button type="submit" disabled={forgotStatus === "sending"}
                      className="w-full py-2.5 rounded-xl text-sm font-semibold" style={{ background: "#C9A567", color: "#0B0B0C", opacity: forgotStatus === "sending" ? 0.6 : 1 }}>
                      {forgotStatus === "sending" ? "Sending…" : "Send reset link"}
                    </button>
                  </form>
                )}
                <button onClick={() => { setShowForgotPassword(false); setForgotStatus("idle"); }} className="w-full text-center text-xs mt-4" style={{ color: "#8C8A85" }}>
                  ← Back to sign in
                </button>
              </>
            ) : (
              <>
                <form onSubmit={handleAuthSubmit} className="space-y-3">
                  <Field label="Email" type="email" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="you@example.com" />
                  <Field label="Password" type="password" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} placeholder="••••••••" />
                  <button type="submit" disabled={authBusy}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-opacity"
                    style={{ background: "#C9A567", color: "#0B0B0C", opacity: authBusy ? 0.6 : 1, fontFamily: "'IBM Plex Mono', monospace" }}>
                    {authBusy ? <Loader2 size={14} className="animate-spin" /> : null}
                    Sign in
                  </button>
                </form>
                <button onClick={() => { setShowForgotPassword(true); setForgotEmail(authEmail); }} className="w-full text-center text-xs mt-3" style={{ color: "#8C8A85" }}>
                  Forgot password?
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (codeFactor) {
    return <CodeScreen session={session} factorId={codeFactor.id} onDone={(next) => { setCodeFactor(null); updateSession(next); }} onCancel={handleSignOut} />;
  }

  return (
    <div className="min-h-screen w-full" style={{ background: "#0B0B0C", color: "#F2F0EA", fontFamily: "'Inter', sans-serif" }}>
      {showSecurity && <TwoStepSettings session={session} onSession={updateSession} onClose={() => setShowSecurity(false)} />}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        .no-scrollbar { scrollbar-width: none; -ms-overflow-style: none; }
        .no-scrollbar::-webkit-scrollbar { display: none; }
      `}</style>

      <header style={{ background: "#17171A", borderBottom: "1px solid #2A2A2F" }}>
        <div className="max-w-6xl mx-auto px-6 py-6 relative flex flex-col items-center gap-5">
          <div className="absolute right-3 sm:right-6 top-6 flex items-center gap-2 sm:gap-3">
            <button onClick={() => setShowSecurity(true)} className="text-xs font-medium" style={{ color: "#75726C" }}>
              Security
            </button>
            <button onClick={handleSignOut} className="text-xs font-medium" style={{ color: "#75726C" }}>
              Sign out
            </button>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>RAVUNO</span>
            <span className="text-[10px] font-medium tracking-wider" style={{ color: "#75726C", fontFamily: "'IBM Plex Mono', monospace" }}>V4.23</span>
          </div>
          <nav className="flex gap-1 p-1 rounded-lg overflow-x-auto no-scrollbar max-w-full" style={{ background: "#0B0B0C", border: "1px solid #2A2A2F", WebkitOverflowScrolling: "touch", scrollSnapType: "x proximity" }}>
            {[{ id: "crosslist", label: "Cross-List" }, { id: "inventory", label: "Stock Ledger" }, { id: "pos", label: "POS" }, { id: "orders", label: ordersTabLabel }, { id: "purchases", label: "Purchases" }, { id: "sales", label: "Sales" }, { id: "customers", label: "Customers" }, { id: "analytics", label: "Analytics" }, { id: "storefront", label: "Storefront" }, { id: "tags", label: "Tag Guide" }].map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className="px-4 py-1.5 rounded-md text-sm font-medium transition-colors shrink-0 whitespace-nowrap"
                style={{
                  background: tab === t.id ? "#1E1E22" : "transparent",
                  color: tab === t.id ? "#C9A567" : "#8C8A85",
                  boxShadow: tab === t.id ? "inset 0 0 0 1px #2A2A2F" : "none",
                  scrollSnapAlign: "start",
                  fontFamily: "'Space Grotesk', sans-serif",
                }}>
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {loading ? (
        <div className="max-w-6xl mx-auto px-6 py-20 flex items-center justify-center gap-2" style={{ color: "#8C8A85" }}>
          <Loader2 size={16} className="animate-spin" /> Loading your saved items…
        </div>
      ) : (
        <main className="max-w-6xl mx-auto px-6 py-8">
          {saveError && (
            <div className="mb-4 text-xs px-3 py-2 rounded-lg" style={{ background: "#2A1715", color: "#C9695E" }}>
              {typeof saveError === "string" ? `${saveError}. Check your connection and tap Save again.` : "Couldn't save changes — they may not persist. Try again shortly."}
            </div>
          )}

          {tab === "crosslist" && (
            <div className="grid lg:grid-cols-[380px_1fr] gap-8">
              <section className="min-w-0">
                <div className="rounded-xl border p-6" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-semibold" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>
                      {editingId ? "Edit product" : "Add a product"}
                    </h2>
                    {editingId && (
                      <button onClick={cancelEdit} className="text-xs font-medium" style={{ color: "#75726C" }}>Cancel</button>
                    )}
                  </div>
                  <div className="space-y-3">
                    <Select label="Category" value={form.category} onChange={handleCategoryChange}>
                      <option value="">Select category…</option>
                      {CATEGORY_LIST.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </Select>

                    {form.category === "apparel" && <ApparelFields form={form} setForm={setForm} />}

                    {form.category && form.category !== "apparel" && form.category !== "other" && (
                      <>
                        <Field label="Item type" value={form.itemType} onChange={set("itemType")} placeholder="e.g. Sneakers, Digital Watch" />
                        <DynamicAttributeFields
                          defs={CATEGORY_DEFS[form.category]?.attributes || []}
                          values={form.attributes}
                          onChange={(id, val) => setForm((f) => ({ ...f, attributes: { ...f.attributes, [id]: val } }))}
                        />
                      </>
                    )}

                    {form.category === "other" && (
                      <>
                        <Field label="Item type" value={form.itemType} onChange={set("itemType")} placeholder="e.g. Vinyl record" />
                        <CustomAttributesEditor value={form.customAttributes} onChange={(next) => setForm((f) => ({ ...f, customAttributes: next }))} />
                      </>
                    )}

                    {!form.category && (
                      <p className="text-xs px-3 py-2 rounded-lg" style={{ background: "#241F13", color: "#8C8A85" }}>
                        Select a category to see relevant fields.
                      </p>
                    )}

                    {form.category && (
                      <>
                        <div className="border-t pt-3 mt-1" style={{ borderColor: "#232327" }}>
                          <p className="text-[10px] uppercase tracking-[0.2em]" style={{ color: "#C9A567", fontFamily: "'IBM Plex Mono', monospace" }}>Details</p>
                          <Field label="Product title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value, titleTouched: true }))} placeholder="Auto from brand + item type" />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <Field label="Brand" value={form.brand} onChange={set("brand")} placeholder="Uniqlo" />
                          <Field label="Condition (/10)" value={form.condition} onChange={set("condition")} placeholder="9" type="number" />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <ChoiceField label="Colour" value={form.colour} onChange={(v) => setForm((f) => ({ ...f, colour: v }))} options={COLOUR_OPTIONS} />
                          <Field label="Colour condition (/10)" value={form.colourCondition} onChange={set("colourCondition")} placeholder="optional" type="number" />
                        </div>
                        <ChoiceField label="Remark" value={form.remark} onChange={(v) => setForm((f) => ({ ...f, remark: v }))} options={REMARK_OPTIONS} placeholder="Describe the flaw" />
                        <ChoiceField label="Pattern" value={form.pattern} onChange={(v) => setForm((f) => ({ ...f, pattern: v }))} options={PATTERN_OPTIONS} />
                        <p className="text-[10px] uppercase tracking-[0.2em]" style={{ color: "#C9A567", fontFamily: "'IBM Plex Mono', monospace" }}>Pricing & stock</p>
                          <div className="grid grid-cols-2 gap-3">
                          {form.purchaseId
                            ? <ReadOnlyField label="Cost (RM)" value={pieceCostOf(purchases.find((p) => p.id === form.purchaseId)) ?? ""} placeholder="from purchase" />
                            : <Field label="Cost (RM)" value={form.cost} onChange={set("cost")} placeholder="15" type="number" />}
                          <Field label="Price (RM)" value={form.price} onChange={set("price")} placeholder="45" type="number" />
                        </div>
                        <PurchasePicker value={form.purchaseId} buys={stockBuys} allPurchases={purchases} pieceCostOf={pieceCostOf} onChange={(v) => setForm((f) => ({ ...f, purchaseId: v }))}
                          note={form.purchaseId ? (form.linkedBefore ? "Cost comes from this purchase. Pick None to put back the cost it had before." : "Cost will be this purchase's cost per piece. Your typed cost is kept, in case you unlink it later.") : ""} />
                        <div className="grid grid-cols-2 gap-3" data-sku-boxes="">
                          <Field label={editingId ? "SKU number" : `SKU number (next: ${nextSkuNo})`} value={splitSku(form.sku).num} placeholder={String(nextSkuNo)}
                            onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...f, sku: joinSku(v, splitSku(f.sku).suffix), skuAuto: false })); }} />
                          <Field label="Letter (optional)" value={splitSku(form.sku).suffix} placeholder="M"
                            onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...f, sku: joinSku(splitSku(f.sku).num, v) })); }} />
                        </div>
                        <p data-sku-preview="" className="text-[11px]" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>SKU will be saved as <span style={{ color: "#F2F0EA" }}>{form.sku || "(none)"}</span></p>
                        {(skuClash.exact.length > 0 || skuClash.sameNumber.length > 0) && (
                          <div data-sku-note="" className="rounded-lg px-3 py-2 text-[11px] leading-relaxed space-y-1" style={{ background: "#2A1F14", border: "1px solid #C9A567", color: "#E8C98A" }}>
                            {skuClash.exact.length > 0 && <p>⚠ SKU {form.sku.trim()} is already used by {describeSkuItems(skuClash.exact)}.</p>}
                            {skuClash.sameNumber.length > 0 && <p>⚠ Number {skuNumber(form.sku)} is already used by {describeSkuItems(skuClash.sameNumber)}. Same number with a different letter, so double-check it isn't a mix-up.</p>}
                          </div>
                        )}
                        <PhotoGalleryPicker
                          photos={form.photos}
                          onChange={(next) => setForm((f) => ({ ...f, photos: next }))}
                          onPreview={(idx) => setLightbox({ photos: form.photos, index: idx })}
                        />
                      </>
                    )}
                  </div>

                  {(() => {
                    // existing item: ticks save straight away; new item: saved with the listing
                    const editingItem = editingId ? items.find((i) => i.id === editingId) : null;
                    const listed = editingItem ? editingItem.listedPlatforms : form.listedPlatforms;
                    const sold = editingItem && editingItem.status === "sold";
                    return (
                      <div data-edit-listed-on="" className="mt-5 px-3 py-2.5 rounded-xl border" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
                        <p className="text-xs font-semibold mb-0.5" style={{ color: "#F2F0EA" }}>Listed on</p>
                        <p className="text-[11px] mb-2" style={{ color: "#75726C" }}>{sold ? "Sold. Untick each one once you've taken it down." : "Tick where this piece is up, so you know where to delist when it sells."}</p>
                        <PlatformTicks listed={listed} onToggle={(pid, on) => {
                          if (editingItem) setItemPlatform(editingItem.id, pid, on);
                          else setForm((f) => ({ ...f, listedPlatforms: withPlatform(f.listedPlatforms, pid, on) }));
                        }} />
                      </div>
                    );
                  })()}

                  <div className="flex items-center justify-between mt-3 px-3 py-2.5 rounded-xl border" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
                    <div>
                      <p className="text-xs font-semibold" style={{ color: "#F2F0EA" }}>Show on storefront</p>
                      <p className="text-[11px]" style={{ color: "#75726C" }}>{form.showOnStorefront ? "Active — visible to visitors" : "Draft — hidden from your storefront"}</p>
                    </div>
                    <button onClick={() => setForm((f) => ({ ...f, showOnStorefront: !f.showOnStorefront }))}
                      className="relative w-11 h-6 rounded-full shrink-0 transition-colors"
                      style={{ background: form.showOnStorefront ? "#C9A567" : "#2A2A2F" }}>
                      <span className="absolute top-0.5 w-5 h-5 rounded-full transition-transform" style={{ background: "#0B0B0C", left: form.showOnStorefront ? "22px" : "2px" }} />
                    </button>
                  </div>

                  <button onClick={saveListing} disabled={!isFormUsable}
                    className="mt-3 w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-opacity"
                    style={{ background: "#C9A567", color: "#0B0B0C", opacity: isFormUsable ? 1 : 0.35, fontFamily: "'IBM Plex Mono', monospace" }}>
                    <Plus size={15} /> {editingId ? "Update listing" : "Save listing & generate"}
                  </button>
                </div>

                {items.length > 0 && (
                  <div className="mt-6">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs tracking-[0.2em] uppercase" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>Saved ({items.length})</p>
                    </div>
                    <div className="relative mb-2">
                      <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "#75726C" }} />
                      <input
                        value={crosslistSearch}
                        onChange={(e) => setCrosslistSearch(e.target.value)}
                        placeholder="Search saved items…"
                        className="w-full pl-8 pr-3 py-2 rounded-lg border text-xs outline-none"
                        style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }}
                      />
                    </div>
                    <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                      {crosslistItems.map((l) => (
                        <button key={l.id} onClick={() => setActiveId(l.id)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left transition-colors"
                          style={{ borderColor: activeId === l.id ? "#C9A567" : "#2A2A2F", background: activeId === l.id ? "#1E1E22" : "transparent" }}>
                          <span className="flex items-center gap-2 min-w-0">
                            {l.photos && l.photos[0] ? (
                              <img src={l.photos[0]} alt="" className="w-8 h-8 rounded object-cover shrink-0" />
                            ) : (
                              <ChevronRight size={14} className="shrink-0" style={{ color: "#8C8A85" }} />
                            )}
                            <span className="truncate text-sm font-medium">{productTitle(l)}</span>
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-semibold" style={{ color: "#C9A567", fontFamily: "'IBM Plex Mono', monospace" }}>RM{l.price || "?"}</span>
                            <span className="text-xs" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>{CATEGORY_LABELS[l.category]}</span>
                            <Trash2 size={14} style={{ color: "#C9695E" }} onClick={(e) => { e.stopPropagation(); removeItem(l.id); }} />
                          </span>
                        </button>
                      ))}
                      {crosslistItems.length === 0 && (
                        <p className="text-xs text-center py-4" style={{ color: "#75726C" }}>No items match your search.</p>
                      )}
                    </div>
                  </div>
                )}
              </section>

              <section className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                  <p className="text-xs tracking-wide uppercase font-medium break-words" style={{ color: "#75726C" }}>
                    {activeListing ? `Ready to paste — ${productTitle(activeListing)}` : "Live preview — fill in the product on the left"}
                  </p>
                  {activeListing && (
                    <span className="text-sm font-semibold shrink-0" style={{ color: "#C9A567", fontFamily: "'IBM Plex Mono', monospace" }}>RM{activeListing.price || "?"}</span>
                  )}
                </div>
                <div className="flex gap-2 overflow-x-auto pb-2 mb-3">
                  {PLATFORMS.map((p) => {
                    const on = activePlatform === p.id;
                    return (
                      <button key={p.id} onClick={() => setActivePlatform(p.id)}
                        className="shrink-0 text-xs font-semibold px-3.5 py-2 rounded-lg border transition-colors"
                        style={{ borderColor: on ? "#C9A567" : "#2A2A2F", color: on ? "#C9A567" : "#8C8A85", background: on ? "#241F13" : "transparent" }}>
                        {p.label}
                      </button>
                    );
                  })}
                </div>
                <div className="grid gap-4">
                  {PLATFORMS.filter((p) => p.id === activePlatform).map((p) => {
                    const { title, description } = splitTitleDescription(activeTemplates[p.id]);
                    return (
                      <div key={p.id} className="rounded-xl border overflow-hidden" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
                        <div className="px-4 py-3 border-b flex items-center justify-between gap-2" style={{ borderColor: "#232327" }}>
                          <span className="text-xs font-semibold px-2 py-1 rounded-md" style={{ background: "#0B0B0C", color: "#F2F0EA" }}>{p.label}</span>
                          {activeListing && KIT_PLATFORMS.some((k) => k.id === p.id) && (() => {
                            const on = isListedOn(activeListing, p.id);
                            return (
                              <button onClick={() => setItemPlatform(activeListing.id, p.id, !on)}
                                className="flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-md border"
                                style={{ borderColor: on ? "#C9A567" : "#2A2A2F", background: on ? "#C9A567" : "transparent", color: on ? "#0B0B0C" : "#8C8A85" }}>
                                {on ? <><Check size={12} /> Listed · undo</> : "Not listed"}
                              </button>
                            );
                          })()}
                        </div>
                        <div className="px-4 py-3 border-b" style={{ borderColor: "#232327" }}>
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <span className="text-[10px] uppercase tracking-wide" style={{ color: "#75726C" }}>Title</span>
                            <CopyButton text={title} label="Copy" onCopied={activeListing ? () => markCopied(activeListing, p.id) : undefined} />
                          </div>
                          <p className="text-xs leading-relaxed" style={{ fontFamily: "'IBM Plex Mono', monospace", color: "#F2F0EA" }}>{title}</p>
                        </div>
                        <div className="px-4 py-3">
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <span className="text-[10px] uppercase tracking-wide" style={{ color: "#75726C" }}>Description</span>
                            <CopyButton text={description} label="Copy" onCopied={activeListing ? () => markCopied(activeListing, p.id) : undefined} />
                          </div>
                          <pre className="text-xs whitespace-pre-wrap leading-relaxed" style={{ fontFamily: "'IBM Plex Mono', monospace", color: "#F2F0EA" }}>{description}</pre>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {tab === "inventory" && (
            <div className="space-y-8">
              <div className="grid grid-cols-2 gap-3">
                <StatCard icon={Package} label="Listed" value={stats.listedCount} tone="#4A4A52" />
                <StatCard icon={TrendingUp} label="Sold" value={stats.soldCount} tone="#8C8A85" />
              </div>

              <div>
                <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                  <h2 className="text-base font-semibold" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Stock Items</h2>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button onClick={() => { setBulkSelectMode((v) => !v); setBulkSelectedIds(new Set()); setBulkLinkMsg(""); setBulkLinkPick(""); }}
                      className="text-xs font-semibold px-3 py-2 rounded-lg border"
                      style={{ borderColor: bulkSelectMode ? "#C9A567" : "#2A2A2F", color: bulkSelectMode ? "#C9A567" : "#F2F0EA" }}>
                      {bulkSelectMode ? "Cancel" : "Select"}
                    </button>
                    <button onClick={() => exportStockTake("listed")}
                      className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border"
                      style={{ borderColor: "#2A2A2F", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
                      <Download size={13} /> Export Listed Only
                    </button>
                    <button onClick={() => exportStockTake("all")}
                      className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg"
                      style={{ background: "#C9A567", color: "#0B0B0C", fontFamily: "'IBM Plex Mono', monospace" }}>
                      <Download size={13} /> Export All Stock
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border p-3 mb-4" style={{ borderColor: "#2A2A2F", background: "#17171A" }}>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <p className="text-xs font-semibold" style={{ color: "#F2F0EA" }}>Bulk import from CSV</p>
                      <p className="text-[11px]" style={{ color: "#75726C" }}>Text fields only — add photos afterward via Edit.</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={downloadSampleImportCsv} className="text-xs font-medium" style={{ color: "#C9A567" }}>
                        Download sample
                      </button>
                      <button onClick={() => csvInputRef.current?.click()} disabled={csvImporting}
                        className="text-xs font-semibold px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA", opacity: csvImporting ? 0.6 : 1 }}>
                        {csvImporting ? "Importing…" : "Import CSV"}
                      </button>
                    </div>
                  </div>
                  {csvImportResult && (
                    <p className="text-[11px] mt-2" style={{ color: csvImportResult.error ? "#C9695E" : "#C9A567" }}>
                      {csvImportResult.error ? "Import failed — check the file and try again."
                        : `Imported ${csvImportResult.added} item${csvImportResult.added === 1 ? "" : "s"}${csvImportResult.skipped ? `, skipped ${csvImportResult.skipped} row(s) missing a title` : ""}.`}
                    </p>
                  )}
                  <input ref={csvInputRef} type="file" accept=".csv" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleCsvImport(f); e.target.value = ""; }} />
                </div>

                <div className="flex gap-1 p-1 rounded-lg mb-3 w-fit" style={{ background: "#0B0B0C", border: "1px solid #2A2A2F" }}>
                  {[{ id: "all", label: "All" }, { id: "listed", label: "Listed" }, { id: "sold", label: "Sold" }, ...(skuDupIds.size ? [{ id: "dupes", label: `⚠ Duplicates ${skuDupIds.size}` }] : [])].map((f) => (
                    <button key={f.id} onClick={() => setLedgerStatusFilter(f.id)}
                      className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors"
                      style={{ background: ledgerStatusFilter === f.id ? "#1E1E22" : "transparent", color: ledgerStatusFilter === f.id ? "#C9A567" : "#75726C" }}>
                      {f.label}
                    </button>
                  ))}
                </div>

                <div data-platform-filter="" className="flex gap-1.5 mb-3 overflow-x-auto pb-1">
                  {[...KIT_PLATFORMS.map((p) => ({ id: `not-${p.id}`, label: `Not on ${p.label}` })), ...(platformCounts.takedown ? [{ id: "takedown", label: "Sold, still up" }] : [])].map((f) => {
                    const on = ledgerPlatformFilter === f.id;
                    return (
                      <button key={f.id} onClick={() => setLedgerPlatformFilter(on ? "" : f.id)}
                        className="shrink-0 px-2.5 py-1.5 rounded-md text-xs font-medium border"
                        style={{ borderColor: on ? (f.id === "takedown" ? "#C9695E" : "#C9A567") : "#2A2A2F", color: on ? (f.id === "takedown" ? "#E8A39A" : "#C9A567") : f.id === "takedown" ? "#E8A39A" : "#75726C", background: on ? "#1E1E22" : "transparent" }}>
                        {f.label} <span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{platformCounts[f.id]}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative mb-4">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "#75726C" }} />
                  <input value={ledgerSearch} onChange={(e) => setLedgerSearch(e.target.value)} placeholder="Search SKU, brand, item…"
                    className="w-full pl-9 pr-9 py-2.5 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" }} />
                  {ledgerSearch && (
                    <button onClick={() => setLedgerSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2" aria-label="Clear search">
                      <X size={15} style={{ color: "#75726C" }} />
                    </button>
                  )}
                </div>

                {bulkSelectMode && (
                  <div className="flex items-center justify-between gap-2 mb-3 px-3 py-2.5 rounded-xl border flex-wrap" style={{ borderColor: "#2A2A2F", background: "#17171A" }}>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-medium" style={{ color: "#8C8A85" }}>{bulkSelectedIds.size} selected</span>
                      <button onClick={() => setBulkSelectedIds(new Set(ledgerItems.map((i) => i.id)))} className="text-xs font-semibold" style={{ color: "#C9A567" }}>Select all</button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => bulkSetStorefront(true)} disabled={bulkUpdating || bulkSelectedIds.size === 0}
                        className="text-xs font-semibold px-3 py-1.5 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C", opacity: (bulkUpdating || bulkSelectedIds.size === 0) ? 0.5 : 1 }}>
                        Show on Storefront
                      </button>
                      <button onClick={() => bulkSetStorefront(false)} disabled={bulkUpdating || bulkSelectedIds.size === 0}
                        className="text-xs font-semibold px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA", opacity: (bulkUpdating || bulkSelectedIds.size === 0) ? 0.5 : 1 }}>
                        Hide from Storefront
                      </button>
                    </div>
                    <BulkLinkBar buys={stockBuys} pieceCostOf={pieceCostOf} pick={bulkLinkPick} setPick={setBulkLinkPick}
                      count={bulkSelectedIds.size} linkedCount={items.filter((i) => bulkSelectedIds.has(i.id) && i.costLinkedAt).length}
                      busy={bulkUpdating} onLink={bulkLink} onUnlink={bulkUnlink} msg={bulkLinkMsg} />
                  </div>
                )}

                <div className="hidden sm:grid gap-2 px-4 mb-1 text-[11px] uppercase tracking-wide"
                  style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace", gridTemplateColumns: "1fr 1.6fr 1.1fr 1.1fr 0.7fr 0.7fr 0.8fr" }}>
                  <span>SKU</span><span>Title</span><span>Category</span><span>Item Type</span><span>Cost</span><span>Price</span><span>Status</span>
                </div>

                {ledgerStatusFilter === "dupes" && skuDupIds.size > 0 && (
                  <p data-dupes-note="" className="text-[11px] mb-3" style={{ color: "#C9A567" }}>These items share a SKU number with another item. Open one to change its SKU.</p>
                )}
                <div className="space-y-2">
                  {ledgerItems.map((i) => {
                    const selected = bulkSelectedIds.has(i.id);
                    function handleRowClick() {
                      if (bulkSelectMode) {
                        setBulkSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(i.id)) next.delete(i.id); else next.add(i.id);
                          return next;
                        });
                      } else {
                        setDetailId(i.id); setGalleryIndex(0);
                      }
                    }
                    return (
                      <div key={i.id} onClick={handleRowClick}
                        className="rounded-xl border px-4 py-3 cursor-pointer transition-colors flex items-center gap-3"
                        style={{ borderColor: selected ? "#C9A567" : i.status === "sold" ? "#8C8A85" : "#2A2A2F", background: "#17171A" }}>

                        {bulkSelectMode && (
                          <div className="w-5 h-5 rounded border-2 shrink-0 flex items-center justify-center"
                            style={{ borderColor: selected ? "#C9A567" : "#2A2A2F", background: selected ? "#C9A567" : "transparent" }}>
                            {selected && <Check size={13} style={{ color: "#0B0B0C" }} />}
                          </div>
                        )}

                        <div className="flex-1 min-w-0">
                        <div className="hidden sm:grid items-center gap-2 text-sm" style={{ gridTemplateColumns: "1fr 1.6fr 1.1fr 1.1fr 0.7fr 0.7fr 0.8fr" }}>
                          <span className="truncate" style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{i.sku || "-"}{skuDupIds.has(i.id) && <span title="Same SKU number as another item" style={{ color: "#C9A567" }}> ⚠</span>}{isReserved(i) && <span data-held-tag="" title="Held for a customer order" style={{ color: "#C9A567" }}> · Reserved</span>}</span>
                          <span className="truncate font-medium flex items-center gap-2 min-w-0"><span className="truncate">{productTitle(i)}</span><FitChip item={i} /><PlatformBadges item={i} onToggle={bulkSelectMode ? null : setItemPlatform} /></span>
                          <span className="truncate">{CATEGORY_LABELS[i.category] || "-"}</span>
                          <span className="truncate">{i.itemType || "-"}</span>
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>RM{i.cost || 0}</span>
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>RM{i.price || 0}</span>
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full w-fit"
                            style={{ background: i.status === "sold" ? "#1C2420" : "#241F13", color: i.status === "sold" ? "#8C8A85" : "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
                            {(i.status || "listed").toUpperCase()}
                          </span>
                        </div>

                        <div className="sm:hidden flex items-center gap-3">
                          {i.photos && i.photos[0] ? (
                            <img src={i.photos[0]} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" />
                          ) : (
                            <div className="w-10 h-10 rounded-lg shrink-0 flex items-center justify-center border-2 border-dashed" style={{ borderColor: "#2A2A2F", color: "#2A2A2F" }}>
                              <ImageIcon size={14} />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold truncate">{productTitle(i)}</p>
                            <p className="text-xs" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>
                              {i.sku || "-"}{skuDupIds.has(i.id) ? " ⚠" : ""}{isReserved(i) ? " · Reserved" : ""} · {CATEGORY_LABELS[i.category] || "-"} · RM{i.price || 0}
                            </p>
                            <div className="mt-1 flex items-center gap-1.5 flex-wrap"><FitChip item={i} /><PlatformBadges item={i} onToggle={bulkSelectMode ? null : setItemPlatform} /></div>
                          </div>
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full shrink-0"
                            style={{ background: i.status === "sold" ? "#1C2420" : "#241F13", color: i.status === "sold" ? "#8C8A85" : "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
                            {(i.status || "listed").toUpperCase()}
                          </span>
                        </div>

                        {!bulkSelectMode && (
                          <div className="flex items-center gap-2 mt-2 pt-2 border-t" style={{ borderColor: "#232327" }} onClick={(e) => e.stopPropagation()}>
                            <Trash2 size={14} style={{ color: "#C9695E", cursor: "pointer" }} onClick={() => removeItem(i.id)} />
                          </div>
                        )}
                        </div>
                      </div>
                    );
                  })}
                  {ledgerItems.length === 0 && (
                    <p className="text-sm text-center py-8" style={{ color: "#75726C" }}>
                      {items.length === 0 ? "No items yet — add one from the Cross-List tab." : "No items match your search."}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "pos" && (
            <div className="grid lg:grid-cols-[1fr_380px] gap-8">
              <section className="min-w-0">
                <div className="rounded-xl border p-6" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
                  <div className="relative">
                    <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2" style={{ color: "#75726C" }} />
                    <input
                      value={skuSearch}
                      onChange={(e) => setSkuSearch(e.target.value)}
                      placeholder="Search product name or SKU…"
                      autoFocus
                      className="w-full pl-11 pr-4 py-3 rounded-lg border text-base outline-none"
                      style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" }}
                    />
                  </div>
                </div>

                {heldCount > 0 && (
                  <p data-held-note="" className="text-xs text-center -mt-2 mb-4" style={{ color: "#C9A567" }}>{heldCount} piece{heldCount === 1 ? " is" : "s are"} held for customer orders and can't be sold here until paid or released. Find them under Orders.</p>
                )}
                {skuSearch.trim() === "" ? (
                  <p className="text-sm text-center py-10" style={{ color: "#75726C" }}>
                    Search by product name or SKU to find an item to sell.
                  </p>
                ) : (
                  <div className="mt-4 space-y-2">
                    {searchResults.map((i) => (
                      <button key={i.id} onClick={() => addToCart(i)}
                        className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-left" style={{ borderColor: "#2A2A2F", background: "#17171A" }}>
                        <div className="flex items-center gap-3 min-w-0">
                          {i.photos && i.photos[0] ? (
                            <img src={i.photos[0]} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" />
                          ) : (
                            <div className="w-10 h-10 rounded-lg shrink-0 flex items-center justify-center border-2 border-dashed" style={{ borderColor: "#2A2A2F", color: "#2A2A2F" }}>
                              <ImageIcon size={14} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{productTitle(i)}</p>
                            <p className="text-xs" style={{ color: "#8C8A85", fontFamily: "'IBM Plex Mono', monospace" }}>{i.sku || "no sku"} · RM{i.price || 0}</p>
                          </div>
                        </div>
                        <Plus size={16} style={{ color: "#F2F0EA" }} className="shrink-0" />
                      </button>
                    ))}
                    {searchResults.length === 0 && <p className="text-sm text-center py-8" style={{ color: "#75726C" }}>No products found.</p>}
                  </div>
                )}
              </section>

              <section className="min-w-0">
                <div className="rounded-xl border p-5 sticky top-4" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
                  <h2 className="text-base font-semibold mb-3" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Sale</h2>
                  <div className="space-y-3 mb-4">
                    {cartLines.map((l) => (
                      <div key={l.id} className="pb-3 border-b" style={{ borderColor: "#232327" }}>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <p className="truncate text-sm font-medium">{productTitle(l)}</p>
                          <X size={14} style={{ color: "#C9695E", cursor: "pointer" }} className="shrink-0" onClick={() => removeFromCart(l.id)} />
                        </div>
                        <div className="grid grid-cols-2 gap-2 items-end">
                          <label className="block">
                            <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Discount (RM)</span>
                            <input type="number" min="0" value={l.discount || ""} onChange={(e) => updateDiscount(l.id, e.target.value)} placeholder="0"
                              className="w-full px-2 py-1.5 rounded-md border text-xs text-center outline-none" style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }} />
                          </label>
                          <div>
                            <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Final</span>
                            <p className="text-xs font-semibold text-center py-1.5" style={{ fontFamily: "'IBM Plex Mono', monospace", color: "#C9A567" }}>RM{l.finalPrice}</p>
                          </div>
                        </div>
                        {(l.discount > 0 || l.orderShare > 0) && (
                          <p className="text-[11px] mt-1 text-right" style={{ color: "#75726C", fontFamily: "'IBM Plex Mono', monospace" }}>
                            RM{l.originalPrice}{l.discount > 0 ? ` − RM${l.discount}` : ""}{l.orderShare > 0 ? ` − RM${l.orderShare} (order discount)` : ""}
                          </p>
                        )}
                      </div>
                    ))}
                    {cartLines.length === 0 && <p className="text-xs" style={{ color: "#75726C" }}>No items yet — search and select a product to begin a sale.</p>}
                  </div>

                  <div className="space-y-1 pt-1 pb-3 border-b mb-3 text-sm" style={{ borderColor: "#2A2A2F" }}>
                    {cartLines.some((l) => l.onSale) && <p className="text-[11px] pb-1" style={{ color: "#C9A567" }}>Sale discount pre-filled. Edit a line's discount to change it.</p>}
                    <div className="flex items-center justify-between" style={{ color: "#8C8A85" }}>
                      <span>Subtotal</span><span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>RM{cartSubtotal}</span>
                    </div>
                    {itemDiscountTotal > 0 && (
                      <div className="flex items-center justify-between" style={{ color: "#8C8A85" }}>
                        <span>Item discounts</span><span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>− RM{itemDiscountTotal}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3 py-1" style={{ color: "#8C8A85" }} data-order-discount="">
                      <span>Discount on whole order (RM)</span>
                      <input type="number" inputMode="decimal" min="0" value={orderDiscount} onChange={(e) => setOrderDiscount(e.target.value)} placeholder="0" aria-label="Discount on whole order"
                        className="w-20 px-2 py-1.5 rounded-md border text-xs text-center outline-none" style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }} />
                    </div>
                    {orderDiscountCapped && <p className="text-[11px]" style={{ color: "#C9695E" }}>Capped at RM{afterItemDiscounts}, what's left after item discounts.</p>}
                    <div className="flex items-center justify-between" style={{ color: "#8C8A85" }} data-total-discount="">
                      <span>Total discount</span><span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>− RM{cartDiscount}</span>
                    </div>
                    <div className="flex items-center justify-between font-semibold pt-1" style={{ color: "#F2F0EA" }}>
                      <span>Total</span><span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>RM{cartTotal}</span>
                    </div>
                  </div>

                  <div className="mb-4" data-pos-postage="">
                    <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C", fontFamily: "'IBM Plex Mono', monospace" }}>Postage</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button onClick={() => setPostage("")} className="text-xs font-semibold px-3 py-2 rounded-lg border"
                        style={{ borderColor: postageAmount === 0 ? "#C9A567" : "#2A2A2F", color: postageAmount === 0 ? "#C9A567" : "#8C8A85", background: postageAmount === 0 ? "#241F13" : "transparent" }}>
                        DFOD
                      </button>
                      <input type="number" inputMode="decimal" min="0" value={postage} onChange={(e) => setPostage(e.target.value)} placeholder="Custom RM" aria-label="Custom postage"
                        className="w-28 px-3 py-2 rounded-lg border text-xs outline-none" style={{ borderColor: postageAmount > 0 ? "#C9A567" : "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
                    </div>
                    <p className="text-[11px] mt-1.5" style={{ color: "#75726C" }}>DFOD = customer pays the courier on delivery, so nothing is added here.</p>
                    {postageAmount > 0 && (
                      <div className="mt-3" data-postage-by="">
                        <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C", fontFamily: "'IBM Plex Mono', monospace" }}>Postage paid by</p>
                        <div className="flex gap-2">
                          {[["customer", "Customer"], ["me", "Me"]].map(([k, label]) => {
                            const on = postageBy === k;
                            return (
                              <button key={k} data-paid-by={k} onClick={() => setPostageBy(k)} className="text-xs font-semibold px-4 py-2 rounded-lg border"
                                style={{ borderColor: on ? "#C9A567" : "#2A2A2F", color: on ? "#C9A567" : "#8C8A85", background: on ? "#241F13" : "transparent" }}>{label}</button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] mt-1.5" style={{ color: "#75726C" }}>
                          {postageBy === "customer" ? "Customer pays the postage on top of the items." : "You cover the postage. It comes off your profit and the customer only pays for the items."}
                        </p>
                        <div className="flex items-center justify-between font-semibold pt-2 text-sm" style={{ color: "#F2F0EA" }}>
                          <span>Customer pays</span><span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>RM{quotedToCollect}</span>
                        </div>
                        {postageBy === "customer" && (
                          <div className="mt-3" data-customer-paid="">
                            <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C", fontFamily: "'IBM Plex Mono', monospace" }}>Customer paid (RM)</p>
                            <input type="number" inputMode="decimal" min="0" step="0.01" value={paidInput} onChange={(e) => setPaidInput(e.target.value)} placeholder={String(quotedToCollect)} aria-label="Customer paid"
                              className="w-full px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: paidTooLow ? "#C9695E" : paidActive ? "#C9A567" : "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }} />
                            {paidTooLow
                              ? <p data-paid-note="" className="text-[11px] mt-1.5" style={{ color: "#C9695E" }}>That's less than the RM{quotedToCollect} to collect. Use the discount boxes for that.</p>
                              : extraPaid > 0
                                ? <p data-paid-note="" className="text-[11px] mt-1.5" style={{ color: "#C9A567" }}>RM{extraPaid} extra. Postage stays RM{postageAmount} and the extra is added to your profit.</p>
                                : <p className="text-[11px] mt-1.5" style={{ color: "#75726C" }}>Leave blank if they paid exactly the amount above. If they paid more, type what you actually received and the extra counts as profit.</p>}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mb-4" data-pos-customer="">
                    <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C", fontFamily: "'IBM Plex Mono', monospace" }}>Customer (optional)</p>
                    <div className="grid grid-cols-2 gap-2">
                      <input type="tel" inputMode="tel" value={saleCustomer.phone} aria-label="Customer WhatsApp number" placeholder="WhatsApp 011-2345 6789"
                        onChange={(e) => { const v = e.target.value; const norm = normalizePhone(v); const ex = norm && customers.find((c) => c.phone === norm); setSaleCustomer((p) => ({ phone: v, name: p.name || (ex ? ex.name : "") })); }}
                        className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={{ borderColor: salePhoneBad ? "#C9695E" : "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
                      <input value={saleCustomer.name} maxLength={80} aria-label="Customer name" placeholder="Name" onChange={(e) => setSaleCustomer((p) => ({ ...p, name: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
                    </div>
                    {salePhoneBad && <p className="text-[11px] mt-1.5" style={{ color: "#C9695E" }}>That number looks incomplete. Fix it or clear it to continue.</p>}
                    {saleMatches.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {saleMatches.map((c) => (
                          <button key={c.id} data-customer-chip="" onClick={() => setSaleCustomer({ name: c.name, phone: formatPhone(c.phone) })}
                            className="text-[11px] px-2.5 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#C9A567", background: "#17171A" }}>
                            {c.name || "No name"} · {formatPhone(c.phone)}
                          </button>
                        ))}
                      </div>
                    )}
                    <p className="text-[11px] mt-1.5" style={{ color: "#75726C" }}>Saved so you can send tracking in one tap later.</p>
                  </div>

                  <Select label="Bought from (platform)" value={salePlatform} onChange={(e) => setSalePlatform(e.target.value)}>
                    <option value="">Not set</option>
                    {SALE_PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
                  </Select>

                  <Select label="Payment method" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                    <option>Cash</option><option>Bank Transfer</option><option>Online</option>
                  </Select>
                  <div className="mt-4">
                    <SendPaymentButton qrUrl={shopSettings && shopSettings.payment_qr_url} label={cartLines.length ? "Send payment" : "Send payment QR"}
                      hint="Add your payment QR in Orders > Checkout > Settings to send it with the invoice."
                      text={paymentText({ shopName: storefront && storefront.name, customerName: saleCustomer.name,
                        lines: cartLines.map((l) => ({ title: productTitle(l), size: getDisplaySize(l) || "", price: l.originalPrice })),
                        discount: cartDiscount, shipping: postageBy === "customer" ? postageAmount : 0, shippingNote: postageAmount === 0 ? "pay the courier on delivery (DFOD)" : postageBy === "me" ? "Free" : "",
                        total: quotedToCollect, instructions: shopSettings && shopSettings.payment_instructions })}
                      className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold border" style={{ borderColor: "#C9A567", color: "#C9A567", background: "transparent", fontFamily: "'IBM Plex Mono', monospace" }} />
                  </div>
                  <button onClick={completeSale} disabled={cartLines.length === 0 || salePhoneBad || paidTooLow}
                    className="mt-4 w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-opacity"
                    style={{ background: "#C9A567", color: "#0B0B0C", opacity: (cartLines.length === 0 || salePhoneBad || paidTooLow) ? 0.35 : 1, fontFamily: "'IBM Plex Mono', monospace" }}>
                    Complete Sale
                  </button>
                </div>
              </section>
            </div>
          )}

          {tab === "orders" && (
            <OrdersTab orders={orders} privateById={orderPrivate} settings={shopSettings} shopName={storefront && storefront.name} checkoutOpen={checkoutOpenAdmin} shipTemplate={shipTemplate} storeLink={storeLink}
              onRefresh={refreshOrders} onAct={actOnOrder} onSaveNote={saveOrderNote} onSaveSettings={saveShopSettings} onToggleCheckout={toggleCheckout} onUploadQr={uploadStoreImage} items={items} onSetPlatform={setItemPlatform} />
          )}

          {tab === "purchases" && (
            <div className="max-w-2xl mx-auto space-y-6">
              <div className="rounded-xl border p-5" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
                <h2 className="text-lg font-semibold mb-1" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Log a purchase</h2>
                <p className="text-xs mb-4" style={{ color: "#8C8A85" }}>
                  Record what you actually paid for stock. This is for your own records and monthly cost totals.
                </p>

                <div className="flex gap-3 mb-4">
                  <label className="w-20 h-20 rounded-lg border-2 border-dashed flex items-center justify-center shrink-0 cursor-pointer overflow-hidden" style={{ borderColor: "#2A2A2F" }}>
                    {purchaseForm.photo ? (
                      <img src={purchaseForm.photo} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <ImageIcon size={18} style={{ color: "#75726C" }} />
                    )}
                    <input type="file" accept="image/*" className="hidden"
                      onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const url = await compressImage(f); setPurchaseForm((p) => ({ ...p, photo: url })); } e.target.value = ""; }} />
                  </label>
                  <label className="w-20 h-20 rounded-lg border-2 border-dashed flex items-center justify-center shrink-0 cursor-pointer overflow-hidden" style={{ borderColor: "#2A2A2F" }}>
                    {purchaseForm.receiptPhoto ? (
                      <img src={purchaseForm.receiptPhoto} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="text-center">
                        <Receipt size={16} style={{ color: "#75726C" }} className="mx-auto" />
                        <span className="text-[9px]" style={{ color: "#75726C" }}>Receipt</span>
                      </div>
                    )}
                    <input type="file" accept="image/*" className="hidden"
                      onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const url = await compressImage(f); setPurchaseForm((p) => ({ ...p, receiptPhoto: url })); } e.target.value = ""; }} />
                  </label>
                </div>

                <div className="space-y-3 mb-4">
                  <label className="block">
                    <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Cost (RM)</span>
                    <input type="number" value={purchaseForm.cost} onChange={(e) => setPurchaseForm((p) => ({ ...p, cost: e.target.value }))} placeholder="15"
                      className="w-full px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Pieces (optional)</span>
                      <input type="number" inputMode="numeric" value={purchaseForm.pieces} onChange={(e) => setPurchaseForm((p) => ({ ...p, pieces: e.target.value }))} placeholder="175"
                        className="w-full px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Parcel RM (optional)</span>
                      <input type="number" inputMode="decimal" value={purchaseForm.parcelRm} onChange={(e) => setPurchaseForm((p) => ({ ...p, parcelRm: e.target.value }))} placeholder="0"
                        className="w-full px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
                    </label>
                  </div>
                  <p className="text-[11px] -mt-1" style={{ color: "#75726C" }}>Pieces lets you pick this buy on items, so each gets (price + parcel + laundry) ÷ pieces as its cost.</p>
                  <label className="block">
                    <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Bought at</span>
                    <input value={purchaseForm.place} onChange={(e) => setPurchaseForm((p) => ({ ...p, place: e.target.value }))} placeholder="Pasar malam"
                      className="w-full px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
                  </label>
                  <label className="block">
                    <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Date</span>
                    <input type="date" value={purchaseForm.purchasedOn} onChange={(e) => setPurchaseForm((p) => ({ ...p, purchasedOn: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
                      style={{
                        borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA",
                        WebkitAppearance: "none", appearance: "none",
                        width: "100%", maxWidth: "100%", display: "block", overflow: "hidden", boxSizing: "border-box",
                      }} />
                  </label>
                </div>

                <button onClick={savePurchase} disabled={purchaseSaving || !purchaseForm.cost || !purchaseForm.place.trim()}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-opacity"
                  style={{ background: "#C9A567", color: "#0B0B0C", opacity: (purchaseSaving || !purchaseForm.cost || !purchaseForm.place.trim()) ? 0.4 : 1, fontFamily: "'IBM Plex Mono', monospace" }}>
                  <Plus size={15} /> {purchaseSaving ? "Saving…" : "Save purchase"}
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-base font-semibold" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>This period</h2>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setPurchasePeriod((p) => { const m = p.month - 1; return m < 0 ? { month: 11, year: p.year - 1 } : { ...p, month: m }; })}
                      className="p-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F" }}><ChevronLeft size={14} style={{ color: "#8C8A85" }} /></button>
                    <span className="text-xs font-medium" style={{ color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
                      {new Date(purchasePeriod.year, purchasePeriod.month).toLocaleDateString(undefined, { month: "short", year: "numeric" })}
                    </span>
                    <button onClick={() => setPurchasePeriod((p) => { const m = p.month + 1; return m > 11 ? { month: 0, year: p.year + 1 } : { ...p, month: m }; })}
                      className="p-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F" }}><ChevronRight size={14} style={{ color: "#8C8A85" }} /></button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 mb-5">
                  <StatCard icon={DollarSign} label="Total Cost (RM)" value={purchaseSummary.totalCost} tone="#C9A567" />
                  <StatCard icon={Receipt} label="Purchases" value={purchaseSummary.count} tone="#4A4A52" />
                </div>

                <div className="space-y-2">
                  {purchasesInPeriod.map((p) => (
                    <button key={p.id} onClick={() => setPurchaseDetailId(p.id)}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition-colors"
                      style={{ borderColor: "#2A2A2F", background: "#17171A" }}>
                      <div className="flex items-center gap-3 min-w-0">
                        {p.photo ? <img src={p.photo} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" /> : <div className="w-10 h-10 rounded-lg shrink-0" style={{ background: "#0B0B0C" }} />}
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate" style={{ color: "#F2F0EA" }}>{p.place || "Purchase"}</p>
                          <p className="text-xs truncate" style={{ color: "#75726C" }}>{new Date(p.purchasedOn).toLocaleDateString()}
                            {Number(p.pieces) > 0 && <span style={{ color: "#C9A567" }}> · {p.pieces} pcs · RM{pieceCostOf(p)}/pc</span>}
                            {p.forPurchaseId && <span> · laundry for {(purchases.find((x) => x.id === p.forPurchaseId) || {}).place || "a buy"}</span>}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-semibold" style={{ color: "#C9A567", fontFamily: "'IBM Plex Mono', monospace" }}>RM{p.cost}</span>
                        <Trash2 size={14} style={{ color: "#C9695E" }} onClick={(e) => { e.stopPropagation(); removePurchase(p.id); }} />
                      </div>
                    </button>
                  ))}
                  {purchasesInPeriod.length === 0 && (
                    <p className="text-xs text-center py-6" style={{ color: "#75726C" }}>No purchases logged for this period.</p>
                  )}
                </div>
              </div>

              <div data-finance-cost-list="" className="rounded-xl border p-5" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
                <h2 className="text-base font-semibold mb-1" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Cost changes (for finance)</h2>
                <p className="text-xs mb-3" style={{ color: "#8C8A85" }}>Items whose cost now comes from a purchase. Before = the cost they had until they were linked.</p>
                <CostChangesList items={costChangedItems} purchases={purchases} />
              </div>
            </div>
          )}

          {tab === "sales" && (
            <div className="space-y-6">
              <RealProfitCard txns={txns} monthlyCosts={monthlyCosts} postageMath={postageMath} onAdd={addMonthlyCost} onRemove={removeMonthlyCost} />
              {invoicedTxns.length === 0 ? (
                <div className="rounded-xl border p-10 text-center" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
                  <Receipt size={28} className="mx-auto mb-3" style={{ color: "#75726C" }} />
                  <p className="text-sm font-semibold mb-1" style={{ color: "#F2F0EA" }}>No sales data yet</p>
                  <p className="text-xs" style={{ color: "#75726C" }}>Complete your first sale to start tracking performance.</p>
                </div>
              ) : (
                <>
                  {/* period selector */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex gap-1 p-1 rounded-lg" style={{ background: "#17171A", border: "1px solid #2A2A2F" }}>
                      {[{ id: "monthly", label: "Monthly" }, { id: "yearly", label: "Yearly" }].map((p) => (
                        <button key={p.id} onClick={() => setSalesPeriodType(p.id)}
                          className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors"
                          style={{ background: salesPeriodType === p.id ? "#C9A567" : "transparent", color: salesPeriodType === p.id ? "#0B0B0C" : "#8C8A85" }}>
                          {p.label}
                        </button>
                      ))}
                    </div>
                    {salesPeriodType === "monthly" && (
                      <select value={salesMonth} onChange={(e) => setSalesMonth(Number(e.target.value))}
                        className="px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" }}>
                        {MONTH_NAMES.map((m, idx) => <option key={m} value={idx}>{m}</option>)}
                      </select>
                    )}
                    <select value={salesYear} onChange={(e) => setSalesYear(Number(e.target.value))}
                      className="px-3 py-2 rounded-lg border text-sm outline-none" style={{ borderColor: "#2A2A2F", background: "#17171A", color: "#F2F0EA" }}>
                      {availableSalesYears.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>

                  {/* summary metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <StatCard icon={TrendingUp} label="Total Sales (RM)" value={salesSummary.totalSales} tone="#C9A567" />
                    <StatCard icon={DollarSign} label="Net Profit (RM)" value={salesSummary.netProfit} tone="#4A4A52" />
                    <StatCard icon={Receipt} label="Orders" value={salesSummary.orders} tone="#4A4A52" />
                    <StatCard icon={ShoppingBag} label="Units Sold" value={salesSummary.unitsSold} tone="#8C8A85" />
                    <StatCard icon={Percent} label="Discounts (RM)" value={salesSummary.discounts} tone="#C9695E" />
                    <StatCard icon={Receipt} label="Postage (RM)" value={salesSummary.postage} tone="#4A4A52" />
                    {salesSummary.postagePaid > 0 && <StatCard icon={Receipt} label="Postage you paid (RM)" value={salesSummary.postagePaid} tone="#C9695E" />}
                  </div>

                  {/* revenue graph */}
                  <div className="rounded-xl border p-5" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
                    <h2 className="text-sm font-semibold mb-4" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>
                      Revenue — {salesPeriodType === "monthly" ? `${MONTH_NAMES[salesMonth]} ${salesYear}` : salesYear}
                    </h2>
                    <div style={{ width: "100%", height: 220 }}>
                      <ResponsiveContainer>
                        <LineChart data={salesGraphData} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
                          <CartesianGrid stroke="#232327" vertical={false} />
                          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#75726C" }} axisLine={{ stroke: "#2A2A2F" }} tickLine={false} interval={salesPeriodType === "monthly" ? 2 : 0} />
                          <YAxis tick={{ fontSize: 11, fill: "#75726C" }} axisLine={false} tickLine={false} width={44} />
                          <Tooltip
                            contentStyle={{ background: "#1E1E22", border: "1px solid #2A2A2F", borderRadius: 8, fontSize: 12 }}
                            labelStyle={{ color: "#FFFFFF" }}
                            itemStyle={{ color: "#FFFFFF" }}
                            formatter={(value) => [`RM${value}`, "Revenue"]}
                          />
                          <Line type="monotone" dataKey="revenue" stroke="#C9A567" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* invoice list */}
                  <div>
                    <h2 className="text-sm font-semibold mb-3" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Invoices</h2>
                    <div className="space-y-2">
                      {periodTxns.map((t) => (
                        <button key={t.id} onClick={() => setSelectedInvoiceId(t.id)}
                          className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-left" style={{ borderColor: "#2A2A2F", background: "#17171A" }}>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <span className="text-xs font-semibold" style={{ fontFamily: "'IBM Plex Mono', monospace", color: "#F2F0EA" }}>{t.invoiceNumber}</span>
                              <span className="text-xs" style={{ color: "#75726C" }}>
                                {new Date(t.timestamp).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })} · {new Date(t.timestamp).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            </div>
                            <p className="text-sm truncate" style={{ color: "#8C8A85" }}>{t.lines.map((l) => l.title).join(", ")}</p>
                            {(t.customerId || t.shippedAt || t.deliveredAt) && (
                              <p className="text-[11px] truncate" style={{ color: "#C9A567" }}>
                                {t.customerId && customerById.get(t.customerId) ? (customerById.get(t.customerId).name || formatPhone(customerById.get(t.customerId).phone)) : ""}
                                {t.shippedAt ? `${t.customerId ? " · " : ""}Tracking sent ✓` : ""}
                                {t.deliveredAt ? `${t.customerId || t.shippedAt ? " · " : ""}Delivered ✓` : ""}
                              </p>
                            )}
                          </div>
                          <div className="text-right shrink-0" style={{ fontFamily: "'IBM Plex Mono', monospace" }}>
                            <p className="text-sm font-semibold" style={{ color: "#C9A567" }}>RM{t.total}</p>
                            {t.discount > 0 && <p className="text-[11px]" style={{ color: "#75726C" }}>−RM{t.discount} disc.</p>}
                          </div>
                        </button>
                      ))}
                      {periodTxns.length === 0 && (
                        <p className="text-sm text-center py-8" style={{ color: "#75726C" }}>No invoices in this period.</p>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "customers" && (
            <CustomersTab customers={customers} txns={txns} messages={messages} storeLink={storeLink}
              onRename={renameCustomer} onDelete={deleteCustomer} onSaveMessages={saveMessages} onAdd={addCustomer} />
          )}

          {tab === "analytics" && (
            <AnalyticsTab session={session} updateSession={updateSession} storefront={storefront} items={items} txns={txns} purchases={purchases} />
          )}

          {tab === "tags" && <TagGuideAdmin session={session} updateSession={updateSession} onUploadImage={uploadStoreImage} />}

          {tab === "storefront" && (
            <StorefrontTab storefront={storefront} onSaveStorefront={saveStorefrontSettings} storefrontSaving={storefrontSaving} storefrontError={storefrontError}
              collections={collections} onSaveFields={saveStoreFields} onSaveBanners={saveBanners} onUploadImage={uploadStoreImage} onSaveCollection={saveCollection} onDeleteCollection={deleteCollection}
              logoUrl={logoUrl} onLogoUpload={handleLogoUpload} onLogoRemove={handleLogoRemove} onLogoTransparent={handleLogoTransparent} logoMsg={logoMsg} logoUploading={logoUploading}
              items={items} onSaveStoreSale={saveStoreSale} onSetItemSale={setItemSale} onSetCollectionSale={setCollectionSale} />
          )}
        </main>
      )}

      {detailItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(36,31,26,0.55)" }} onClick={() => setDetailId(null)}>
          <div className="max-w-md w-full rounded-xl border p-6 relative max-h-[85vh] overflow-y-auto shadow-sm" style={{ background: "#17171A", borderColor: "#2A2A2F" }} onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setDetailId(null)} className="absolute top-4 right-4 w-7 h-7 rounded-full flex items-center justify-center" style={{ background: "#1E1E22", color: "#F2F0EA" }} aria-label="Close">
              <X size={15} />
            </button>

            {(() => {
              const photos = detailItem.photos && detailItem.photos.length > 0 ? detailItem.photos : [];
              const touchRef = { current: null };
              return photos.length > 0 ? (
                <div className="mb-4">
                  <img
                    src={photos[Math.min(galleryIndex, photos.length - 1)]}
                    alt=""
                    onClick={() => setLightbox({ photos, index: Math.min(galleryIndex, photos.length - 1) })}
                    onTouchStart={(e) => { touchRef.current = e.touches[0].clientX; }}
                    onTouchEnd={(e) => {
                      if (touchRef.current == null) return;
                      const dx = e.changedTouches[0].clientX - touchRef.current;
                      if (dx > 50) setGalleryIndex((g) => (g - 1 + photos.length) % photos.length);
                      else if (dx < -50) setGalleryIndex((g) => (g + 1) % photos.length);
                      touchRef.current = null;
                    }}
                    className="w-full h-56 object-cover rounded-xl border-2 cursor-pointer" style={{ borderColor: "#2A2A2F" }}
                  />
                  {photos.length > 1 && (
                    <div className="flex gap-2 mt-2 overflow-x-auto pb-1">
                      {photos.map((p, idx) => (
                        <img key={idx} src={p} alt="" onClick={() => setGalleryIndex(idx)}
                          className="w-12 h-12 rounded-lg object-cover shrink-0 cursor-pointer border-2"
                          style={{ borderColor: idx === galleryIndex ? "#C9A567" : "#2A2A2F" }} />
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-2 mt-3 flex-wrap">
                    <button onClick={() => downloadDataUrl(photos[galleryIndex], `${sanitizeForFilename(detailItem.sku)}_${String(galleryIndex + 1).padStart(2, "0")}.jpg`)}
                      className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
                      <Download size={13} /> Download photo
                    </button>
                    {photos.length > 1 && (
                      <button onClick={() => downloadAllPhotos(detailItem)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg" style={{ background: "#C9A567", color: "#0B0B0C", fontFamily: "'IBM Plex Mono', monospace" }}>
                        <Download size={13} /> Download all ({photos.length})
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="w-full h-40 rounded-xl border-2 border-dashed flex items-center justify-center mb-4" style={{ borderColor: "#2A2A2F", color: "#2A2A2F" }}>
                  <ImageIcon size={28} />
                </div>
              );
            })()}

            <h3 className="text-xl font-semibold mb-1" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>{productTitle(detailItem)}</h3>
            <div className="flex items-center gap-2 mb-4 flex-wrap">
              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: "#241F13", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
                <Tag size={11} /> {CATEGORY_LABELS[detailItem.category] || "—"}
              </span>
              <span className="inline-block text-xs font-semibold px-2 py-0.5 rounded-full"
                style={{ background: detailItem.status === "sold" ? "#1C2420" : "#241F13", color: detailItem.status === "sold" ? "#8C8A85" : "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
                {(detailItem.status || "listed").toUpperCase()}
              </span>
            </div>

            <CrossListKit item={detailItem} templates={buildTemplates(detailItem, customTemplates)} onSetPlatform={setItemPlatform} />

            <dl className="space-y-2 text-sm mt-4">
              <DetailRow label="Item type" value={detailItem.itemType || "—"} />
              <DetailRow label="Brand" value={detailItem.brand || "—"} />
              <DetailRow label="Colour" value={detailItem.colour || "—"} />
              <DetailRow label="Pattern" value={detailItem.pattern || "—"} />
              <DetailRow label="Colour condition" value={detailItem.colourCondition ? `${detailItem.colourCondition}/10` : "—"} />

              {detailItem.category === "apparel" ? (
                (() => {
                  const sub = getApparelSubcategory(detailItem.itemType);
                  const a = detailItem.attributes || {};
                  const suggested = computeSuggestedSize(a, sub);
                  return (
                    <>
                      <DetailRow label="Size" value={a.size || suggested || "—"} />
                      {fitOf(detailItem) && <DetailRow label="Fit" value={`${FIT_LABELS[fitOf(detailItem).fit]}${fitOf(detailItem).manual ? "" : " (auto)"}`} />}
                      {apparelMeasureParts(a, sub).map((line) => {
                        const [label, value] = line.split(": ");
                        return <DetailRow key={label} label={label} value={value} />;
                      })}
                    </>
                  );
                })()
              ) : detailItem.category === "other" ? (
                (detailItem.customAttributes || []).filter((c) => c.label && c.value).map((c) => <DetailRow key={c.label} label={c.label} value={c.value} />)
              ) : (
                (CATEGORY_DEFS[detailItem.category]?.attributes || [])
                  .filter((d) => detailItem.attributes?.[d.id])
                  .map((d) => <DetailRow key={d.id} label={d.label} value={detailItem.attributes[d.id]} />)
              )}

              <DetailRow label="Condition" value={detailItem.condition ? `${detailItem.condition}/10` : "—"} />
              <DetailRow label="Remark" value={detailItem.remark || "—"} />
              <DetailRow label={detailItem.costLinkedAt ? "Cost (from purchase)" : "Cost"} value={`RM${detailItem.cost || 0}`} />
              {detailItem.costLinkedAt && <DetailRow label="Cost before" value={detailItem.costBeforeLink == null ? "blank" : `RM${detailItem.costBeforeLink}`} />}
              <DetailRow label="Price" value={`RM${detailItem.price || 0}`} />
              <DetailRow label="SKU" value={detailItem.sku || "—"} />
              <DetailRow label="Date added" value={detailItem.addedOn || "—"} />
              {detailItem.status === "sold" && <DetailRow label="Date sold" value={detailItem.soldOn || "—"} />}
            </dl>

            <div className="flex items-center justify-between mt-4 px-3 py-2.5 rounded-xl border" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
              <div>
                <p className="text-xs font-semibold" style={{ color: "#F2F0EA" }}>Show on storefront</p>
                <p className="text-[11px]" style={{ color: "#75726C" }}>{detailItem.showOnStorefront ? "Active — visible to visitors" : "Draft — hidden from your storefront"}</p>
              </div>
              <button onClick={() => toggleItemStorefront(detailItem.id, !detailItem.showOnStorefront)}
                className="relative w-11 h-6 rounded-full shrink-0 transition-colors"
                style={{ background: detailItem.showOnStorefront ? "#C9A567" : "#2A2A2F" }}>
                <span className="absolute top-0.5 w-5 h-5 rounded-full transition-transform" style={{ background: "#0B0B0C", left: detailItem.showOnStorefront ? "22px" : "2px" }} />
              </button>
            </div>

            <div className="flex items-center justify-between mt-2 px-3 py-2.5 rounded-xl border" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
              <div>
                <p className="text-xs font-semibold" style={{ color: "#F2F0EA" }}>Featured</p>
                <p className="text-[11px]" style={{ color: "#75726C" }}>{detailItem.featured ? "Highlighted on your storefront homepage" : "Not featured"}</p>
              </div>
              <button onClick={() => toggleItemFeatured(detailItem.id, !detailItem.featured)}
                className="relative w-11 h-6 rounded-full shrink-0 transition-colors"
                style={{ background: detailItem.featured ? "#C9A567" : "#2A2A2F" }}>
                <span className="absolute top-0.5 w-5 h-5 rounded-full transition-transform" style={{ background: "#0B0B0C", left: detailItem.featured ? "22px" : "2px" }} />
              </button>
            </div>

            <div className="flex gap-2 mt-4">
              <button
                onClick={() => { startEditItem(detailItem); setDetailId(null); }}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold border"
                style={{ borderColor: "#2A2A2F", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }}>
                Edit
              </button>
              <button
                onClick={() => { setActiveId(detailItem.id); setTab("crosslist"); setDetailId(null); }}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: "#C9A567", color: "#0B0B0C", fontFamily: "'IBM Plex Mono', monospace" }}>
                Open in Cross-List
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(23,22,26,0.55)" }} onClick={() => setSelectedInvoiceId(null)}>
          <div className="max-w-md w-full rounded-xl border p-6 relative max-h-[85vh] overflow-y-auto shadow-sm" style={{ background: "#17171A", borderColor: "#2A2A2F" }} onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setSelectedInvoiceId(null)} className="absolute top-4 right-4 w-7 h-7 rounded-full flex items-center justify-center" style={{ background: "#1E1E22", color: "#F2F0EA" }} aria-label="Close">
              <X size={15} />
            </button>

            <p className="text-xs font-semibold mb-1" style={{ fontFamily: "'IBM Plex Mono', monospace", color: "#C9A567" }}>{selectedInvoice.invoiceNumber}</p>
            <h3 className="text-lg font-semibold mb-1" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>
              {new Date(selectedInvoice.timestamp).toLocaleDateString(undefined, { day: "2-digit", month: "long", year: "numeric" })}
            </h3>
            <p className="text-xs mb-4" style={{ color: "#75726C" }}>
              {new Date(selectedInvoice.timestamp).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })} · {selectedInvoice.method}
            </p>

            <div className="space-y-3 mb-4">
              {selectedInvoice.lines.map((l, idx) => {
                const original = Number(l.price || 0);
                return (
                  <div key={idx} className="pb-3 border-b" style={{ borderColor: "#232327" }}>
                    <p className="text-sm font-medium mb-1">{l.title}{l.sku ? <span className="ml-2 text-[11px]" style={{ color: "#C9A567", fontFamily: "'IBM Plex Mono', monospace" }}>SKU {l.sku}</span> : null}</p>
                    <div className="grid grid-cols-3 gap-2 text-xs" style={{ color: "#8C8A85" }}>
                      <div><span className="block text-[10px] uppercase" style={{ color: "#75726C" }}>Original</span>RM{original}</div>
                      <div><span className="block text-[10px] uppercase" style={{ color: "#75726C" }}>Discount</span>RM{l.discount || 0}</div>
                      <div><span className="block text-[10px] uppercase" style={{ color: "#75726C" }}>Final</span><span style={{ color: "#C9A567", fontWeight: 600 }}>RM{l.finalPrice}</span></div>
                    </div>
                  </div>
                );
              })}
            </div>

            <dl className="space-y-2 text-sm">
              <DetailRow label="Subtotal" value={`RM${selectedInvoice.subtotal ?? selectedInvoice.total}`} />
              <DetailRow label="Total discount" value={`RM${selectedInvoice.discount || 0}`} />
              <DetailRow label="Final total" value={`RM${selectedInvoice.total}`} />
              {selectedInvoice.postage > 0 && <DetailRow label={selectedInvoice.postageBy === "me" ? "Postage (paid by you)" : "Postage"} value={`RM${selectedInvoice.postage}`} />}
              {selectedInvoice.postageCost != null && selectedInvoice.postageBy !== "me" && <DetailRow label="Courier charged you" value={`RM${selectedInvoice.postageCost}`} />}
              {selectedInvoice.postage > 0 && <DetailRow label="Customer paid" value={`RM${Math.round((Number(selectedInvoice.total) + (selectedInvoice.postageBy === "me" ? 0 : Number(selectedInvoice.postage)) + Number(selectedInvoice.extraPaid || 0)) * 100) / 100}`} />}
              {Number(selectedInvoice.extraPaid || 0) > 0 && <DetailRow label="Extra received (profit)" value={`RM${selectedInvoice.extraPaid}`} />}
            </dl>

            <button data-action="open-receipt" onClick={() => { setReceiptMsg(""); setReceiptTxn(selectedInvoice); }}
              className="mt-4 w-full py-2.5 rounded-lg text-sm font-semibold border flex items-center justify-center gap-2" style={{ borderColor: "#C9A567", color: "#C9A567" }}>
              <Receipt size={15} /> Receipt
            </button>

            <div data-ship-section="" className="mt-5 pt-4 border-t" style={{ borderColor: "#2A2A2F" }}>
              <p className="text-[10px] uppercase tracking-wide mb-2" style={{ color: "#75726C" }}>Customer & shipping</p>
              <div className="grid grid-cols-2 gap-2 mb-2">
                <input type="tel" inputMode="tel" value={shipPhone} onChange={(e) => setShipPhone(e.target.value)} aria-label="Customer WhatsApp number" placeholder="WhatsApp 011-2345 6789"
                  className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={{ borderColor: shipPhone.trim() && !shipPhoneNorm ? "#C9695E" : "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
                <input value={shipName} maxLength={80} onChange={(e) => setShipName(e.target.value)} aria-label="Customer name" placeholder="Name"
                  className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" }} />
              </div>
              {shipPhone.trim() && !shipPhoneNorm && <p className="text-[11px] mb-2" style={{ color: "#C9695E" }}>That number looks incomplete.</p>}
              <select value={shipCourier} onChange={(e) => setShipCourier(e.target.value)} aria-label="Courier"
                className="w-full px-3 py-2 mb-2 rounded-lg border text-xs outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: shipCourier ? "#F2F0EA" : "#75726C" }}>
                <option value="">Choose courier</option>
                {SHIP_COURIERS.map((c) => <option key={c.id} value={c.label}>{c.label}</option>)}
              </select>
              <input value={shipTracking} maxLength={60} onChange={(e) => setShipTracking(e.target.value)} aria-label="Tracking number" placeholder="Tracking number"
                className="w-full px-3 py-2 rounded-lg border text-xs outline-none" style={{ borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA", fontFamily: "'IBM Plex Mono', monospace" }} />
              {shipReady ? (
                <>
                  <p className="text-[11px] mt-3 mb-1" style={{ color: "#75726C" }}>Message preview</p>
                  <pre data-ship-preview="" className="whitespace-pre-wrap text-xs rounded-lg p-3" style={{ background: "#0B0B0C", color: "#C9C7C0", fontFamily: "inherit", border: "1px solid #2A2A2F" }}>{shipText}</pre>
                  <a data-ship-send="" href={shipLink} target="_blank" rel="noopener noreferrer"
                    onClick={() => markShipped(selectedInvoice.id, { phone: shipPhoneNorm, name: shipName, tracking: shipTracking, courier: shipCourier })}
                    className="mt-3 w-full flex items-center justify-center py-2.5 rounded-xl text-sm font-semibold" style={{ background: "#C9A567", color: "#0B0B0C", textDecoration: "none" }}>
                    {selectedInvoice.shippedAt ? "Resend on WhatsApp" : "Send on WhatsApp"}
                  </a>
                </>
              ) : (
                <p className="text-[11px] mt-2" style={{ color: "#75726C" }}>Add the buyer's WhatsApp number, the courier and the tracking number to send it in one tap.</p>
              )}
              {selectedInvoice.shippedAt && (
                <p className="text-[11px] mt-2" style={{ color: "#C9A567" }}>Tracking sent on {new Date(selectedInvoice.shippedAt).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}.</p>
              )}
            </div>

            <div data-delivered-section="" className="mt-4 pt-4 border-t" style={{ borderColor: "#2A2A2F" }}>
              <p className="text-[10px] uppercase tracking-wide mb-2" style={{ color: "#75726C" }}>Delivery follow-up</p>
              {selectedInvoice.deliveredAt
                ? <p data-delivered-status="" className="text-[11px] mb-2" style={{ color: "#C9A567" }}>Delivered ✓ on {new Date(selectedInvoice.deliveredAt).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}</p>
                : <p data-delivered-status="" className="text-[11px] mb-2" style={{ color: "#75726C" }}>Not marked as delivered yet.</p>}
              {shipPhoneNorm ? (
                <>
                  <pre data-delivered-preview="" className="whitespace-pre-wrap text-xs rounded-lg p-3" style={{ background: "#0B0B0C", color: "#C9C7C0", fontFamily: "inherit", border: "1px solid #2A2A2F" }}>{deliveredText}</pre>
                  <a data-delivered-send="" href={deliveredLink} target="_blank" rel="noopener noreferrer"
                    onClick={() => markDelivered(selectedInvoice.id, { phone: shipPhoneNorm, name: shipName })}
                    className="mt-3 w-full flex items-center justify-center py-2.5 rounded-xl text-sm font-semibold" style={{ background: "#C9A567", color: "#0B0B0C", textDecoration: "none" }}>
                    {selectedInvoice.deliveredAt ? "Resend delivered message" : "Send delivered message on WhatsApp"}
                  </a>
                </>
              ) : (
                <p className="text-[11px] mb-1" style={{ color: "#75726C" }}>Add the buyer's WhatsApp number above to send the delivered message in one tap.</p>
              )}
              <div className="flex gap-2 mt-2">
                {!selectedInvoice.deliveredAt && <button data-delivered-mark="" onClick={() => markDelivered(selectedInvoice.id, {})} className="text-xs px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA" }}>Mark delivered (no message)</button>}
                {selectedInvoice.deliveredAt && <button data-delivered-undo="" onClick={() => markDelivered(selectedInvoice.id, { undo: true })} className="text-xs px-3 py-2 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#8C8A85" }}>Undo</button>}
              </div>
            </div>
          </div>
        </div>
      )}

      {purchaseDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(23,22,26,0.55)" }} onClick={() => setPurchaseDetailId(null)}>
          <div className="max-w-md w-full rounded-xl border p-6 relative max-h-[85vh] overflow-y-auto shadow-sm" style={{ background: "#17171A", borderColor: "#2A2A2F" }} onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setPurchaseDetailId(null)} className="absolute top-4 right-4 w-7 h-7 rounded-full flex items-center justify-center" style={{ background: "#1E1E22", color: "#F2F0EA" }} aria-label="Close">
              <X size={15} />
            </button>

            <div className="grid grid-cols-2 gap-3 mb-5">
              <div>
                <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C" }}>Item photo</p>
                {purchaseDetail.photo ? (
                  <img src={purchaseDetail.photo} alt="" onClick={() => setLightbox({ photos: [purchaseDetail.photo], index: 0 })}
                    className="w-full h-32 object-cover rounded-lg cursor-pointer" style={{ border: "1px solid #2A2A2F" }} />
                ) : (
                  <div className="w-full h-32 rounded-lg flex items-center justify-center" style={{ background: "#0B0B0C", border: "1px dashed #2A2A2F" }}>
                    <ImageIcon size={18} style={{ color: "#75726C" }} />
                  </div>
                )}
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wide mb-1.5" style={{ color: "#75726C" }}>Receipt</p>
                {purchaseDetail.receiptPhoto ? (
                  <img src={purchaseDetail.receiptPhoto} alt="" onClick={() => setLightbox({ photos: [purchaseDetail.receiptPhoto], index: 0 })}
                    className="w-full h-32 object-cover rounded-lg cursor-pointer" style={{ border: "1px solid #2A2A2F" }} />
                ) : (
                  <div className="w-full h-32 rounded-lg flex items-center justify-center" style={{ background: "#0B0B0C", border: "1px dashed #2A2A2F" }}>
                    <Receipt size={18} style={{ color: "#75726C" }} />
                  </div>
                )}
              </div>
            </div>

            <dl>
              <DetailRow label="Cost" value={`RM${purchaseDetail.cost}`} />
              <DetailRow label="Bought at" value={purchaseDetail.place || "—"} />
              <DetailRow label="Date" value={new Date(purchaseDetail.purchasedOn).toLocaleDateString()} />
              {purchaseDetail.forPurchaseId && <DetailRow label="Laundry for" value={(purchases.find((x) => x.id === purchaseDetail.forPurchaseId) || {}).place || "—"} />}
            </dl>

            {!purchaseDetail.forPurchaseId && <PurchaseCosting key={purchaseDetail.id} purchase={purchaseDetail} purchases={purchases} items={items} onSave={savePurchaseCosting} />}

            <button onClick={async () => { if ((await removePurchase(purchaseDetail.id)) !== false) setPurchaseDetailId(null); }}
              className="mt-5 w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold border" style={{ borderColor: "#2A2A2F", color: "#C9695E" }}>
              <Trash2 size={14} /> Delete purchase
            </button>
          </div>
        </div>
      )}

      {receiptTxn && createPortal(
        // Rendered straight under <body> so the print rules below can hide the whole app
        // and print only the receipt, sized to the page instead of the 320px on-screen card.
        <div id="receipt-portal" className="fixed inset-0 z-50 flex items-center justify-center p-4 receipt-overlay" style={{ background: "rgba(23,22,26,0.6)" }} onClick={() => setReceiptTxn(null)}>
          <style>{`
            @media print {
              @page { margin: 12mm; }
              /* Tailwind sizes are in rem, so a bigger root font scales the whole receipt up to fill the page width */
              html { font-size: 26px !important; }
              html, body { background: #FFFFFF !important; height: auto !important; overflow: visible !important; }
              body > *:not(#receipt-portal) { display: none !important; }
              #receipt-portal { position: static !important; display: block !important; background: none !important; padding: 0 !important; }
              #receipt-portal .receipt-card { max-width: none !important; width: 100% !important; border: none !important; border-radius: 0 !important; }
              #print-receipt { padding: 0 !important; }
              #print-receipt * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              .no-print { display: none !important; }
            }
          `}</style>
          <div className="receipt-card w-full max-w-xs rounded-xl border overflow-hidden" style={{ background: "#FFFFFF", borderColor: "#2A2A2F" }} onClick={(e) => e.stopPropagation()}>
            <div id="print-receipt" className="p-6" style={{ fontFamily: "'IBM Plex Mono', monospace", color: "#17161A" }}>
              {logoUrl ? (
                <img src={logoUrl} alt="" className="mx-auto mb-2 h-12 object-contain" style={{ filter: "grayscale(100%)" }} />
              ) : (
                <p className="text-center text-sm font-bold mb-1">RAVUNO</p>
              )}
              <p className="text-center text-[10px] mb-4" style={{ color: "#555" }}>Sale Receipt</p>
              <div className="text-xs mb-3 pb-3 border-b border-dashed" style={{ borderColor: "#999" }}>
                <div className="flex justify-between"><span>Invoice</span><span>{receiptTxn.invoiceNumber}</span></div>
                <div className="flex justify-between"><span>Date</span><span>{new Date(receiptTxn.timestamp).toLocaleDateString()}</span></div>
                <div className="flex justify-between"><span>Time</span><span>{new Date(receiptTxn.timestamp).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span></div>
                <div className="flex justify-between"><span>Payment</span><span>{receiptTxn.method}</span></div>
              </div>
              <div className="text-xs mb-3 pb-3 border-b border-dashed" style={{ borderColor: "#999" }}>
                {receiptTxn.lines.map((l, idx) => (
                  <div key={idx} className="flex justify-between mb-1">
                    <span className="truncate pr-2">{l.title}</span>
                    <span className="shrink-0">RM{l.finalPrice}</span>
                  </div>
                ))}
              </div>
              <div className="text-xs mb-1"><div className="flex justify-between"><span>Subtotal</span><span>RM{receiptTxn.subtotal}</span></div></div>
              {receiptTxn.discount > 0 && (
                <div className="text-xs mb-1"><div className="flex justify-between"><span>Discount</span><span>− RM{receiptTxn.discount}</span></div></div>
              )}
              {receiptTxn.postage > 0 && (
                <div className="text-xs mb-1"><div className="flex justify-between"><span>Postage</span><span>{receiptTxn.postageBy === "me" ? "FREE" : `RM${receiptTxn.postage}`}</span></div></div>
              )}
              <div className="text-sm font-bold flex justify-between pt-2 mt-2 border-t" style={{ borderColor: "#17161A" }}>
                <span>TOTAL</span><span>RM{Math.round((Number(receiptTxn.total) + (receiptTxn.postageBy === "me" ? 0 : Number(receiptTxn.postage || 0))) * 100) / 100}</span>
              </div>
              <p className="text-center text-[10px] mt-5" style={{ color: "#555" }}>Thank you for your purchase!</p>
            </div>
            {(receiptTxn.itemIds || []).length > 0 && (
              <div className="no-print px-4 pt-3">
                <DelistNote light items={items.filter((i) => receiptTxn.itemIds.includes(i.id))} onSetPlatform={setItemPlatform} />
              </div>
            )}
            <div className="no-print flex gap-2 p-4 border-t" style={{ borderColor: "#EDEAE2" }}>
              <button data-action="share-receipt-pdf" onClick={async () => { const r = await shareReceiptPdf(receiptTxn, storefront && storefront.name); setReceiptMsg(r === "downloaded" ? "PDF saved to your downloads." : r === "shared" ? "PDF shared." : ""); }}
                className="flex-1 py-2.5 rounded-lg text-sm font-semibold" style={{ background: "#C9A567", color: "#0B0B0C" }}>
                Share PDF
              </button>
              <button onClick={() => window.print()}
                className="px-3 py-2.5 rounded-lg text-sm font-medium border" style={{ borderColor: "#E4E1D9", color: "#17161A" }}>
                Print
              </button>
              <button onClick={() => setReceiptTxn(null)}
                className="px-4 py-2.5 rounded-lg text-sm font-medium border" style={{ borderColor: "#E4E1D9", color: "#17161A" }}>
                Done
              </button>
            </div>
            {receiptMsg && <p data-receipt-msg="" role="status" className="no-print text-[11px] px-4 pb-3 -mt-2" style={{ color: "#75726C" }}>✓ {receiptMsg}</p>}
          </div>
        </div>,
        document.body
      )}

      {lightbox && (
        <Lightbox
          photos={lightbox.photos}
          index={lightbox.index}
          onIndexChange={(idx) => { setLightbox((lb) => ({ ...lb, index: idx })); if (detailItem) setGalleryIndex(idx); }}
          onClose={() => setLightbox(null)}
          onDownload={(idx) => downloadDataUrl(lightbox.photos[idx], `${sanitizeForFilename(detailItem?.sku)}_${String(idx + 1).padStart(2, "0")}.jpg`)}
        />
      )}
    </div>
  );
}
