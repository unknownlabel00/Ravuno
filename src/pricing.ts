// Titles and sale prices. Used by the app AND by the link previews (netlify/edge-functions/store-preview.ts),
// so a shared link always shows the same price as the shop. Keep this file free of React.
export function productTitle(p) {
  if (p.title && p.title.trim()) return p.title.trim();
  const auto = `${p.brand || ""} ${p.itemType || ""}`.trim();
  return auto || "[Product]";
}

export function applySale(price, rule) {
  const p = Number(price) || 0, v = rule ? Number(rule.value) : 0;
  if (!(p > 0) || !(v > 0)) return p;
  if (rule.kind === "percent") return v < 100 ? Math.round(p * (100 - v)) / 100 : p;
  if (rule.kind === "off") return p > v ? Math.round((p - v) * 100) / 100 : p;
  if (rule.kind === "price") return p > v ? v : p;
  return p;
}

// which rule wins: the piece's own, else the best collection it is in, else the store-wide one (the last two only for pieces showing on the storefront)
export function saleFor(item, ctx) {
  const price = Number((item && item.price) || 0);
  const none = { rule: null, price, off: 0, badge: "", offText: "" };
  if (!item || !(price > 0)) return none;
  let rule = null;
  if (item.sale) rule = item.sale;
  else if (item.showOnStorefront) {
    const key = String(item.id);
    const inCollections = ((ctx && ctx.collections) || []).filter((c) => c.sale && (c.itemIds || []).includes(key));
    if (inCollections.length) rule = inCollections.map((c) => c.sale).sort((x, y) => applySale(price, x) - applySale(price, y))[0];
    else if (ctx && ctx.store) rule = ctx.store;
  }
  if (!rule) return none;
  const next = applySale(price, rule);
  const off = Math.round((price - next) * 100) / 100;
  if (!(off > 0)) return { ...none, rule };
  const isPct = rule.kind === "percent";
  return { rule, price: next, off, badge: isPct ? `-${Number(rule.value)}%` : `-${fmtRM(off)}`, offText: isPct ? `${Number(rule.value)}% off` : `${fmtRM(off)} off` };
}

export const fmtRM = (n) => `RM${Number.isInteger(n) ? n : n.toFixed(2)}`;
