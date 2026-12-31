import React from "react";
import { useState } from "react";
import { ArrowRight, Check, Plus } from "lucide-react";
import { fmtRM, getApparelSubcategory, getDisplaySize, isReserved, productTitle, saleFor } from "./shared";

// ---------- store promo ("RM30 dapat 3 baju"): hero, deal section and free-shipping bar ----------
// Everything here only shows when a seller has turned the promo on in their Storefront tab.

export const activePromo = (promo) => (promo && promo.on === true && String(promo.headline || "").trim() ? promo : null);

// pieces a shopper can really buy right now at the deal price, after any sale
export function dealPieces(items, price, saleCtx) {
  const want = Math.round(Number(price) * 100);
  if (!(want > 0)) return [];
  return (items || []).filter((i) => i.status === "listed" && i.showOnStorefront !== false && !isReserved(i) && Math.round(Number(saleFor(i, saleCtx).price) * 100) === want);
}

// hasBanner: the store's banner (shown just above) already carries the headline as a picture,
// so the headline stays for screen readers and search only, and the words and button follow the picture.
export function PromoHero({ promo, C, serif, onClick, hasBanner = false }) {
  return (
    <section data-promo-hero="" className={`px-5 border-b ${hasBanner ? "py-6 md:py-10" : "py-10 md:py-24"}`} style={{ borderColor: C.line, background: hasBanner ? "#111111" : "linear-gradient(135deg, #1b1b1b, #0c0c0c)" }}>
      <div className="max-w-7xl mx-auto">
        <h1 className={hasBanner ? "sr-only" : "text-[56px] md:text-8xl mb-4"} style={hasBanner ? undefined : { ...serif, lineHeight: 0.95, overflowWrap: "anywhere" }}>{promo.headline}</h1>
        {promo.subtext && <p className="text-base mb-6 max-w-md leading-snug" style={{ color: "#C9C5BC" }}>{promo.subtext}</p>}
        <button data-promo-cta="" onClick={onClick} className="inline-flex items-center justify-center gap-2 text-[17px] font-semibold px-7 w-full sm:w-auto" style={{ background: C.ink, color: C.bg, borderRadius: 8, height: 54 }}>{promo.button || "Pilih sekarang"} <ArrowRight size={18} aria-hidden="true" /></button>
      </div>
    </section>
  );
}

function sizeLabel(item) {
  const size = getDisplaySize(item);
  if (!size) return "";
  const measured = (item.attributes && item.attributes.size) || getApparelSubcategory(item.itemType) === "bottom";
  return `${measured ? "Saiz" : "Anggaran"} ${size}`; // "Anggaran" = our estimate from the measurements
}

const PAGE = 12;

export function DealSection({ items, price, C, serif, bagIds, canAdd, onAdd, onOpen, itemHref, Photo }) {
  const [count, setCount] = useState(PAGE);
  const [busy, setBusy] = useState({});
  if (!items.length) return null;
  const add = async (item) => {
    setBusy((b) => ({ ...b, [item.id]: true }));
    try { await onAdd(item); } finally { setBusy((b) => ({ ...b, [item.id]: false })); }
  };
  return (
    <section data-deal-section="" className="max-w-7xl mx-auto px-5 pt-8 pb-12">
      <h2 className="text-3xl leading-none mb-5" style={serif}>Semua {fmtRM(Number(price))}</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-7">
        {items.slice(0, count).map((item) => {
          const inBag = bagIds.has(String(item.id)), adding = !!busy[item.id];
          return (
            <div key={item.id} data-deal-card={item.id} className="flex flex-col min-w-0">
              <a href={itemHref(item.id)} onClick={(e) => { e.preventDefault(); onOpen(item.id); }} style={{ color: "inherit", textDecoration: "none" }}>
                <div className="relative overflow-hidden w-full" style={{ background: C.tile, aspectRatio: "1 / 1", border: `1px solid ${C.line}`, borderRadius: 6 }}>
                  {item.photos && item.photos[0] && <Photo src={item.photos[0]} small alt={productTitle(item)} />}
                </div>
                <p className="text-sm font-medium truncate mt-2.5">{productTitle(item)}</p>
                <p data-deal-facts="" className="text-[13px] mt-0.5" style={{ color: "#A8A49B" }}>{[sizeLabel(item), item.condition ? `Keadaan ${item.condition}/10` : ""].filter(Boolean).join(" · ")}</p>
              </a>
              <div className="flex items-center justify-between gap-2 mt-2">
                <span className="text-xl leading-none" style={serif}>{fmtRM(Number(price))}</span>
                {canAdd && (
                  <button data-deal-add={item.id} disabled={inBag || adding} onClick={() => add(item)} aria-label={inBag ? `${productTitle(item)} dalam beg` : `Tambah ${productTitle(item)}`}
                    className="inline-flex items-center justify-center gap-1 whitespace-nowrap text-[15px] font-semibold px-2.5" style={{ height: 44, borderRadius: 8, background: inBag ? "transparent" : C.ink, color: inBag ? C.ink : C.bg, border: `1px solid ${inBag ? "#6B6862" : C.ink}`, opacity: adding ? 0.6 : 1 }}>
                    {inBag ? <><Check size={16} aria-hidden="true" />Dalam beg</> : <><Plus size={16} aria-hidden="true" />Tambah</>}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {items.length > count && <button data-deal-more="" onClick={() => setCount((c) => c + PAGE)} className="block w-full sm:w-auto sm:mx-auto sm:px-10 mt-8 text-base font-semibold" style={{ height: 50, border: `1px solid ${C.ink}`, color: C.ink, borderRadius: 8 }}>Lihat lagi</button>}
    </section>
  );
}

// total: what the bag costs now (pieces still available). min: the store's own free-shipping minimum.
export function PromoBar({ total, min, C, onBag, message }) {
  const left = Math.round((min - total) * 100) / 100, done = left <= 0;
  return (
    <div data-promo-bar="" role="status">
      {message && <p data-promo-msg="" className="text-sm mb-2" style={{ color: C.red }}>{message}</p>}
      {total > 0 && (
        <div className="flex items-center justify-between gap-3" style={{ minHeight: 44 }}>
          <div className="min-w-0 flex-1">
            <p data-promo-text="" className="text-[15px] font-semibold leading-snug">{done ? "Pos percuma! 🎉" : `Tambah ${fmtRM(left)} lagi untuk pos percuma`}</p>
            {!done && <div className="mt-2 overflow-hidden" style={{ height: 5, borderRadius: 3, background: C.line }}><div style={{ height: "100%", width: `${Math.min(100, Math.round((total / min) * 100))}%`, background: C.ink, borderRadius: 3, transition: "width 250ms ease-out" }} /></div>}
          </div>
          {done && <button data-promo-bag="" onClick={onBag} className="shrink-0 text-[15px] font-semibold px-5" style={{ height: 44, background: C.ink, color: C.bg, borderRadius: 8 }}>Lihat beg</button>}
        </div>
      )}
    </div>
  );
}
