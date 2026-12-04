// One-off: makes a small copy (400px wide) of every product photo that is in use.
// The shop shows these small copies on the grid; the full photo still opens on the product page.
// Originals are NOT touched and nothing in the database changes. Safe to run twice (existing copies are skipped).
//
// Run on your laptop (needs Node 18+):
//   npm install --no-save sharp
//   SUPABASE_SERVICE_KEY=your_service_role_key node scripts/make-thumbs.mjs --limit 5   (test first)
//   SUPABASE_SERVICE_KEY=your_service_role_key node scripts/make-thumbs.mjs             (all photos)
//
// Get the service_role key from Supabase: Project Settings -> API. Keep it secret, never commit it.

import sharp from "sharp";

const SUPABASE_URL = process.env.SUPABASE_URL || "https://qixrcxwinvcwqddnvowq.supabase.co";
const KEY = process.env.SUPABASE_SERVICE_KEY;
const BUCKET = "product-photos";
const WIDTH = 400;
const QUALITY = 75;
const CACHE_SECONDS = 31536000; // one year

if (!KEY) { console.error("Set SUPABASE_SERVICE_KEY first."); process.exit(1); }

const limitArg = process.argv.indexOf("--limit");
const LIMIT = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const publicUrl = (path) => `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
const thumbPathFor = (path) => path.replace(/\.(jpe?g|png)$/i, "") + "_thumb.jpg";

// 1. every photo path that is used by an item
async function usedPaths() {
  const paths = new Set();
  for (let offset = 0; ; offset += 1000) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/items?select=photos&limit=1000&offset=${offset}`, { headers });
    if (!res.ok) throw new Error(`Could not read items: ${res.status}`);
    const rows = await res.json();
    for (const row of rows) {
      for (const url of row.photos || []) {
        const m = String(url).match(/\/product-photos\/(.+)$/);
        if (m) paths.add(decodeURIComponent(m[1]));
      }
    }
    if (rows.length < 1000) break;
  }
  return [...paths];
}

async function exists(path) {
  const res = await fetch(publicUrl(path), { method: "HEAD" });
  return res.ok;
}

async function makeThumb(path) {
  const thumb = thumbPathFor(path);
  if (await exists(thumb)) return "skipped";
  const original = await fetch(publicUrl(path));
  if (!original.ok) throw new Error(`download ${original.status}`);
  const input = Buffer.from(await original.arrayBuffer());
  const small = await sharp(input).rotate().resize({ width: WIDTH, withoutEnlargement: true }).jpeg({ quality: QUALITY, mozjpeg: true }).toBuffer();
  const up = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${encodeURI(thumb)}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "image/jpeg", "Cache-Control": `max-age=${CACHE_SECONDS}`, "x-upsert": "true" },
    body: small,
  });
  if (!up.ok) throw new Error(`upload ${up.status} ${await up.text()}`);
  return `made (${Math.round(input.length / 1024)} KB -> ${Math.round(small.length / 1024)} KB)`;
}

const paths = (await usedPaths()).slice(0, LIMIT);
console.log(`Photos in use: ${paths.length}`);
let made = 0, skipped = 0, failed = 0;
for (const [i, path] of paths.entries()) {
  try {
    const result = await makeThumb(path);
    if (result === "skipped") skipped++; else made++;
    console.log(`[${i + 1}/${paths.length}] ${result} ${path}`);
  } catch (e) {
    failed++;
    console.log(`[${i + 1}/${paths.length}] FAILED ${path}: ${e.message}`);
  }
}
console.log(`Done. made ${made}, already there ${skipped}, failed ${failed}.`);
