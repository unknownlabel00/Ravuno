import React from "react";
import { useState, useRef } from "react";
import { ChevronLeft, ChevronRight, Heart, Image as ImageIcon, MessageCircle, Share, Truck, CircleAlert, Check } from "lucide-react";
import { apparelMeasureParts, fmtRM, getApparelSubcategory, getDisplaySize, getFilledAttrLines, productTitle, smallPhoto } from "./shared";

const AMBER = "#EDBE62", SOFT = "#C9C5BC", LABEL = "#A8A49B", CARD = "#1A1918";

// "Defect refer picture" -> "Defect (see photos)"
export function tidyRemark(remark) {
  const r = String(remark || "").trim();
  const short = r.replace(/[\s,]*\(?(please\s+)?refer(\s+to)?\s+pictures?\)?/i, "").trim();
  return short !== r && short ? `${short} (see photos)` : r;
}
// a remark can also be a plain note ("Copyright 1995"), so only real flaws get the warning look
export const isFlaw = (remark) => !/^no visible flaws?$/i.test(String(remark || "").trim())
  && /stain|hole|fad(ed|ing)|crack|peel|pill|defect|discolou?r|wear|flaw|tear|torn|rip|damage|missing|repair/i.test(String(remark || ""));

const cm = (v) => Math.round(parseFloat(v) * 2.54);

function drawingKind(item) {
  const t = String(item.itemType || "").toLowerCase();
  if (/skirt|dress|vest|tank|sleeveless|other bottom/.test(t)) return "";
  if (/shorts/.test(t)) return "shorts";
  if (getApparelSubcategory(item.itemType) === "bottom") return "trousers";
  if (/hood/.test(t)) return "hoodie";
  if (/t-shirt|tee|polo/.test(t)) return "tee";
  return "long";
}

// the garment laid flat, with lines showing where the two main measurements are taken
function FitDrawing({ item, label }) {
  const kind = drawingKind(item);
  if (!kind) return null;
  const line = { stroke: "#8F8B83", strokeWidth: 2, strokeLinejoin: "round" };
  const mark = { stroke: "#F2F0EA", strokeWidth: 2 };
  const bottom = kind === "shorts" || kind === "trousers";
  const hem = kind === "shorts" ? 170 : 262;
  return (
    <svg data-fit-drawing={kind} role="img" aria-label={label} viewBox={`0 0 350 ${bottom ? hem + 24 : 284}`} fill="none" className="block mx-auto w-full" style={{ maxWidth: 350 }}>
      {bottom ? (
        <>
          <path d={kind === "shorts" ? `M112 30h110l22 ${hem - 40}-66 10-11-62-11 62-66-10z` : `M112 30h110l14 ${hem - 30}h-50l-19-150-19 150H98z`} {...line} />
          <path d="M110 46h114" stroke="#5F5C56" strokeWidth="2" />
          <path d="M112 16h110M112 10v12M222 10v12" {...mark} />
          <path d={`M300 30v${hem - 30}M293 30h14M293 ${hem}h14`} {...mark} />
        </>
      ) : (
        <>
          {kind === "tee"
            ? <path d="M133 34C108 40 88 48 72 60L34 112l36 26 28-26v148h142V112l28 26 36-26-38-52c-16-12-36-20-61-26" {...line} />
            : <path d="M133 34C100 40 82 48 74 64L38 196l34 14 26-78v128h142V132l26 78 34-14L264 64c-8-16-26-24-59-30" {...line} />}
          {kind === "hoodie"
            ? <><path d="M133 34c2-18 16-26 36-26s34 8 36 26c-6 18-20 30-36 30s-30-12-36-30z" {...line} /><path d="M130 206h78l14 40H116z" stroke="#5F5C56" strokeWidth="2" strokeLinejoin="round" /></>
            : <path d="M133 34c6 16 18 24 36 24s30-8 36-24" {...line} />}
          <path d="M98 138h142M98 131v14M240 131v14" {...mark} />
          <path d="M322 34v226M315 34h14M315 260h14" {...mark} />
        </>
      )}
    </svg>
  );
}

function SmallPhoto({ src, alt = "" }) {
  return <img src={smallPhoto(src)} alt={alt} loading="lazy" decoding="async" className="w-full h-full object-cover"
    onError={(e) => { const el = e.currentTarget; if (!el.dataset.full) { el.dataset.full = "1"; el.src = src; } }} />;
}

export function ProductPage({ item, C, serif, sale, reserved, inBag, bagMsg, topBar, checkoutOpen, waHref, shipping, saved, details, related, relatedTitle, renderCard, copied,
  onBack, onAddToBag, onViewBag, onSave, onOffer, onWhatsApp, onCopyLink, onOpenPhotos }) {
  const [photoIdx, setPhotoIdx] = useState(0);
  const touchX = useRef(null);
  const photos = item.photos || [];
  const count = photos.length;
  const step = (d) => setPhotoIdx((i) => (i + d + count) % count);
  const sold = item.status === "sold";
  const buyable = !sold && !reserved;
  const price = sale ? sale.price : Number(item.price) || 0;
  const onSale = !!sale && sale.off > 0;
  const title = productTitle(item);

  const a = item.attributes || {};
  const apparel = item.category === "apparel";
  const size = getDisplaySize(item);
  const bottom = apparel && getApparelSubcategory(item.itemType) === "bottom";
  const estimated = !!size && !a.size && !bottom; // for bottoms the "size" is just the waist again
  const first = apparel ? (bottom ? ["Waist", a.waist] : ["Chest", a.chest]) : [];
  const facts = [
    size && (a.size || estimated) && [a.size ? "Size" : "Fits like", size, "size"],
    first[1] && [first[0], `${first[1]} in`],
    bottom && !a.size && a.length && ["Length", `${a.length} in`],
    item.condition && ["Condition", `${item.condition} / 10`],
  ].filter(Boolean);
  const measures = apparel ? apparelMeasureParts(a, getApparelSubcategory(item.itemType)).map((l) => l.replace(/"$/, "").split(": ")) : [];
  const otherLines = apparel ? [] : getFilledAttrLines(item).map((l) => { const at = l.indexOf(": "); return at > 0 ? [l.slice(0, at), l.slice(at + 2)] : [l, ""]; });
  const flaw = isFlaw(item.remark);
  const remark = tidyRemark(item.remark);

  // shipping: say it plainly for this piece, and what is left for free shipping
  const freeMin = shipping && shipping.free_ship_min != null ? Number(shipping.free_ship_min) : null;
  const short = freeMin != null ? Math.round((freeMin - price) * 100) / 100 : null;
  const shipLine = !shipping || !buyable ? "" : freeMin != null && short <= 0 ? "Free shipping on this one" : freeMin != null ? `Add ${fmtRM(short)} more for free shipping` : `Shipping from ${fmtRM(Math.min(Number(shipping.ship_west), Number(shipping.ship_east)))}`;

  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title, url: window.location.origin + window.location.pathname }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    onCopyLink();
  };

  const h2 = "text-[26px] leading-none mb-3";
  const round = "w-11 h-11 rounded-full flex items-center justify-center";
  const roundStyle = { background: "rgba(12,12,12,0.85)", color: C.ink };
  const bagLabel = inBag ? "View bag" : "Add to bag";
  const bagClick = () => (inBag ? onViewBag() : onAddToBag());
  const solid = { background: C.ink, color: C.bg, borderRadius: 8 };
  const outline = { border: "1px solid #6B6862", color: C.ink, borderRadius: 8, textDecoration: "none" };

  return (
    <main className="max-w-5xl mx-auto md:px-5 md:py-8 pb-28 md:pb-8" data-product-page="">
      <button onClick={onBack} className="hidden md:inline-block text-sm mb-6 py-2">← Back to shop</button>
      <div className="grid grid-cols-1 md:grid-cols-2 md:gap-12">
        <div className="min-w-0">
          <div data-gallery="" className="relative w-full overflow-hidden flex items-center justify-center md:rounded-lg" style={{ background: count ? `${C.tile} url("${smallPhoto(photos[photoIdx] || photos[0])}") center / contain no-repeat` : C.tile, aspectRatio: "1 / 1", touchAction: "pan-y" }}
            onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => { if (touchX.current === null || count < 2) return; const dx = e.changedTouches[0].clientX - touchX.current; touchX.current = null; if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1); }}>
            {count > 0
              ? <img src={photos[photoIdx] || photos[0]} alt={title} onClick={() => onOpenPhotos(photoIdx)} className="w-full h-full object-contain cursor-pointer" />
              : <ImageIcon size={28} style={{ color: C.muted }} />}
            <button aria-label="Back to shop" onClick={onBack} className={`md:hidden absolute left-3 top-3 ${round}`} style={roundStyle}><ChevronLeft size={20} /></button>
            <div className="absolute right-3 top-3 flex gap-2">
              <button data-share="" aria-label="Share this piece" onClick={share} className={round} style={roundStyle}><Share size={18} /></button>
              {buyable && (
                <button data-favourite="" aria-pressed={saved} onClick={onSave} className={round} style={{ ...roundStyle, color: saved ? "#C9A567" : C.ink }}>
                  <Heart size={18} fill={saved ? "currentColor" : "none"} aria-hidden="true" /><span className="sr-only">{saved ? "Saved" : "Save for later"}</span>
                </button>
              )}
            </div>
            {onSale && <span className="absolute left-3 bottom-3 text-[13px] font-semibold px-3 py-1.5" style={{ background: "#B5472F", color: "#FFFFFF", borderRadius: 16 }}>{sale.offText}</span>}
            {count > 1 && (
              <>
                <button data-photo-prev="" aria-label="Previous photo" onClick={() => step(-1)} className="hidden md:flex absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full items-center justify-center" style={roundStyle}><ChevronLeft size={18} /></button>
                <button data-photo-next="" aria-label="Next photo" onClick={() => step(1)} className="hidden md:flex absolute right-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full items-center justify-center" style={roundStyle}><ChevronRight size={18} /></button>
                <span data-photo-count="" className="absolute bottom-3 right-3 text-[13px] font-semibold px-3 py-1.5" style={{ background: "rgba(12,12,12,0.85)", color: C.ink, borderRadius: 16 }}>{(photoIdx % count) + 1} / {count}</span>
              </>
            )}
          </div>
          {count > 1 && (
            <div className="hidden md:flex gap-2 mt-3 overflow-x-auto pb-1 max-w-full">
              {photos.map((p, i) => (
                <button key={p} data-thumb={i} aria-label={`Photo ${i + 1}`} onClick={() => setPhotoIdx(i)} className="shrink-0 overflow-hidden" style={{ width: 72, height: 72, border: `1px solid ${i === photoIdx ? C.ink : C.line}`, opacity: i === photoIdx ? 1 : 0.65, borderRadius: 6 }}><SmallPhoto src={p} /></button>
              ))}
            </div>
          )}
        </div>

        <div className="min-w-0 px-5 md:px-0 pt-5 md:pt-0">
          <div className="flex items-start justify-between gap-4 mb-4">
            <h1 className="text-[32px] md:text-4xl leading-none min-w-0" style={{ ...serif, overflowWrap: "anywhere" }}>{title}</h1>
            <p data-price="" className="text-[36px] leading-none whitespace-nowrap text-right" style={{ ...serif, color: sold ? C.muted : onSale ? C.red : C.ink, textDecoration: sold ? "line-through" : "none" }}>
              {price > 0 ? fmtRM(price) : "RM?"}
              {onSale && <span className="block text-lg mt-1" style={{ color: LABEL, textDecoration: "line-through" }}>{fmtRM(Number(item.price))}</span>}
            </p>
          </div>

          {facts.length > 0 && (
            <div className="grid gap-2 mb-4" style={{ gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))` }}>
              {facts.map(([k, v, id]) => (
                <div key={k} {...(id === "size" ? { "data-size-chip": "" } : {})} className="p-3" style={{ background: CARD, borderRadius: 8 }}>
                  <span className="block text-[13px]" style={{ color: LABEL }}>{k}</span><span className="block text-xl font-semibold">{v}</span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2 text-[15px] leading-snug">
            {remark && (
              <p data-remark={flaw ? "flaw" : "note"} className="flex items-start gap-2.5" style={{ color: flaw ? AMBER : C.ink }}>
                {flaw ? <CircleAlert size={18} className="shrink-0 mt-px" aria-hidden="true" /> : <Check size={18} className="shrink-0 mt-px" aria-hidden="true" />}<span>{remark}</span>
              </p>
            )}
            {shipLine && <p data-ship-line="" className="flex items-start gap-2.5"><Truck size={18} className="shrink-0 mt-px" aria-hidden="true" /><span>{shipLine}</span></p>}
          </div>

          {sold && <div className="mt-6 py-4 text-center text-base" style={{ border: `1px solid ${C.line}`, color: SOFT, borderRadius: 8 }}>This piece has sold</div>}
          {!sold && reserved && <div data-reserved-note="" className="mt-6 py-4 px-4 text-center text-base" style={{ border: `1px solid ${C.line}`, color: SOFT, borderRadius: 8 }}>Reserved. Another customer is holding this piece. It may come back if they don't pay.</div>}
          {buyable && (
            <div className="hidden md:block mt-6">
              {checkoutOpen
                ? <button data-add-to-bag="" onClick={bagClick} className="block w-full text-[17px] font-semibold py-4" style={solid}>{bagLabel}</button>
                : waHref && <a href={waHref} onClick={onWhatsApp} target="_blank" rel="noreferrer" className="block w-full text-center text-[17px] font-semibold py-4" style={{ ...solid, textDecoration: "none" }}>Buy on WhatsApp</a>}
              {bagMsg && <p role="alert" data-bag-error="" className="text-sm mt-3 text-center" style={{ color: C.red }}>{bagMsg}</p>}
            </div>
          )}

          {(measures.length > 0 || otherLines.length > 0) && (
            <section className="mt-10">
              <h2 className={h2} style={serif}>{apparel ? "Will it fit?" : "Measurements"}</h2>
              {apparel && <p className="text-base mb-4" style={{ color: SOFT }}>Lay one you already own flat and compare these numbers.</p>}
              <div className="p-4" style={{ background: CARD, borderRadius: 8 }}>
                {apparel && a.length && first[1] && <FitDrawing item={item} label={`Laid flat. ${measures.map(([k, v]) => `${k} ${v} inches`).join(", ")}`} />}
                <table data-size-table="" className="w-full text-base mt-2" style={{ borderCollapse: "collapse", color: C.ink }}>
                  <tbody>
                    {measures.map(([k, v], i) => <tr key={k} style={{ borderTop: i ? `1px solid ${C.line}` : "none" }}><td className="py-2.5" style={{ color: LABEL }}>{k}{k === "Chest" ? ", armpit to armpit" : ""}</td><td className="py-2.5 text-right font-semibold whitespace-nowrap">{v} in{cm(v) ? ` / ${cm(v)} cm` : ""}</td></tr>)}
                    {otherLines.map(([k, v], i) => <tr key={k} style={{ borderTop: i ? `1px solid ${C.line}` : "none" }}><td className="py-2.5" style={{ color: LABEL }}>{k}</td><td className="py-2.5 text-right font-semibold">{v}</td></tr>)}
                  </tbody>
                </table>
              </div>
              {estimated && <p className="text-sm mt-2" style={{ color: LABEL }}>"Fits like {size}" is our estimate from the {first[0].toLowerCase()} measurement.</p>}
            </section>
          )}

          {item.condition && (
            <section className="mt-10">
              <h2 className={h2} style={serif}>Condition {item.condition} / 10</h2>
              <p className="text-base" style={{ color: SOFT }}>{flaw ? `${remark.replace(/ \(see photos\)$/, "")}. Look through the photos before you buy so there are no surprises.` : remark ? `Pre-loved. ${remark}.` : "Pre-loved. Look through the photos for the details."}</p>
              {count > 1 && (
                <>
                  {flaw && count > 3 && (
                    <div className="grid grid-cols-3 gap-2 mt-4">
                      {photos.slice(-3).map((p, i) => <button key={p} aria-label={`Open photo ${count - 2 + i}`} onClick={() => onOpenPhotos(count - 3 + i)} className="overflow-hidden" style={{ aspectRatio: "1 / 1", background: C.tile, borderRadius: 6 }}><SmallPhoto src={p} /></button>)}
                    </div>
                  )}
                  <button onClick={() => onOpenPhotos(0)} className="text-base font-medium underline mt-2 py-2.5" style={{ textUnderlineOffset: 4 }}>See all {count} photos</button>
                </>
              )}
            </section>
          )}

          {details.length > 0 && (
            <section className="mt-10">
              <h2 className={h2} style={serif}>Details</h2>
              <dl className="text-base">
                {details.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5 border-b" style={{ borderColor: C.line }}><dt style={{ color: LABEL }}>{k}</dt><dd className="text-right">{v}</dd></div>)}
              </dl>
            </section>
          )}

          {buyable && (checkoutOpen || waHref) && (
            <section className="mt-10">
              <h2 className={h2} style={serif}>How buying works</h2>
              <ol data-how="" className="list-decimal pl-5 space-y-2 text-base">
                <li>{checkoutOpen ? "Add it to your bag and check out. No account needed." : "Message us on WhatsApp. The link to this piece is already in the message."}</li>
                <li>{checkoutOpen && shipping && shipping.hold_hours ? `Pay by DuitNow within ${shipping.hold_hours} hours. We hold it for you until then.` : "Pay by DuitNow."}</li>
                <li>We post it and send you the tracking number.</li>
              </ol>
              {shipping && <p className="text-[15px] mt-3" style={{ color: LABEL }}>Shipping is {fmtRM(Number(shipping.ship_west))} to West Malaysia and {fmtRM(Number(shipping.ship_east))} to East Malaysia.{freeMin != null ? ` Free from ${fmtRM(freeMin)}.` : ""}</p>}
            </section>
          )}

          {buyable && waHref && (
            <section className="mt-10">
              <h2 className={h2} style={serif}>Got a question?</h2>
              <div className="grid grid-cols-2 gap-2">
                <a data-ask="" href={waHref} onClick={onWhatsApp} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 text-base font-medium py-3.5" style={outline}><MessageCircle size={18} aria-hidden="true" />Ask us</a>
                <button data-make-offer="" onClick={onOffer} className="text-base font-medium py-3.5" style={outline}>Make an offer</button>
              </div>
            </section>
          )}
          <button onClick={onCopyLink} className="block text-[15px] underline mt-4 py-2.5" style={{ color: LABEL, textUnderlineOffset: 4 }}>{copied ? "Link copied" : "Copy link to this piece"}</button>
        </div>
      </div>

      {buyable && (checkoutOpen || waHref) && (
        <div data-sticky-buy="" className="md:hidden fixed bottom-0 inset-x-0 z-40 px-5 pt-3 border-t" style={{ background: C.bg, borderColor: C.line, paddingBottom: "calc(14px + env(safe-area-inset-bottom, 0px))" }}>
          {topBar && <div className="pb-2.5 mb-3 border-b" style={{ borderColor: C.line }}>{topBar}</div>}
          {bagMsg && <p role="alert" className="text-sm mb-2 text-center" style={{ color: C.red }}>{bagMsg}</p>}
          <div className="flex items-center gap-3">
            <p className="shrink-0 text-[26px] leading-none" style={{ ...serif, color: onSale ? C.red : C.ink }}>{price > 0 ? fmtRM(price) : "RM?"}</p>
            {checkoutOpen ? (
              <>
                <button data-sticky-add="" onClick={bagClick} className="flex-1 text-[17px] font-semibold" style={{ ...solid, height: 52 }}>{bagLabel}</button>
                {waHref && <a href={waHref} onClick={onWhatsApp} target="_blank" rel="noreferrer" aria-label="Ask a question on WhatsApp" className="shrink-0 flex items-center justify-center gap-1.5 px-4 text-base font-medium" style={{ ...outline, height: 52 }}><MessageCircle size={18} aria-hidden="true" />Ask</a>}
              </>
            ) : (
              <a href={waHref} onClick={onWhatsApp} target="_blank" rel="noreferrer" className="flex-1 flex items-center justify-center text-[17px] font-semibold" style={{ ...solid, height: 52, textDecoration: "none" }}>Buy on WhatsApp</a>
            )}
          </div>
        </div>
      )}

      {related.length > 0 && (
        <section className="mt-14 px-5 md:px-0">
          <h2 className="text-3xl leading-none mb-5" style={serif}>{relatedTitle}</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-8">{related.map(renderCard)}</div>
        </section>
      )}
    </main>
  );
}
