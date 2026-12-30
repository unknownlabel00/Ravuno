import React from "react";
import { useState } from "react";
import { Check, Copy, Download } from "lucide-react";

// ---------- cross-listing kit ----------
// One copy kit per item for the marketplaces you list on by hand. Copying a platform's text
// ticks that platform as "listed" for the item; tapping the tick takes it off again.

export const KIT_PLATFORMS = [
  { id: "carousell", label: "Carousell", short: "C" },
  { id: "facebook", label: "FB Marketplace", short: "F" },
  { id: "grailed", label: "Grailed", short: "G" },
];

// every item can go on every kit platform
export function expectedPlatforms(item) {
  return KIT_PLATFORMS.map((p) => p.id);
}

export function isListedOn(item, platformId) {
  return !!(item.listedPlatforms || {})[platformId];
}

// platforms a sold item is still ticked on, so you know where to take it down
export function stillUpOn(item) {
  if (item.status !== "sold") return [];
  return KIT_PLATFORMS.filter((p) => isListedOn(item, p.id));
}

export function withPlatform(listed, platformId, on) {
  const next = { ...(listed || {}) };
  if (on) next[platformId] = next[platformId] || new Date().toISOString().slice(0, 10);
  else delete next[platformId];
  return next;
}

// title = first line of the template, description = the rest (same split the Cross-List tab uses)
function splitText(text) {
  const str = text || "";
  const firstBreak = str.indexOf("\n");
  if (firstBreak === -1) return { title: str, description: "" };
  return { title: str.slice(0, firstBreak).trim(), description: str.slice(firstBreak).replace(/^\s+/, "") };
}

export function kitTexts(templates, platformId) {
  return splitText(templates?.[platformId] || "");
}

function fileNameFor(item, idx) {
  const sku = (item.sku || "item").replace(/[^a-zA-Z0-9-_]+/g, "_").replace(/^_+|_+$/g, "") || "item";
  return `${sku}_${String(idx + 1).padStart(2, "0")}.jpg`;
}

// on a phone this opens the share sheet, where "Save images" puts every photo in the gallery;
// where sharing files isn't supported it falls back to downloading them one by one
export async function savePhotosToPhone(item) {
  const urls = item.photos || [];
  if (!urls.length) return "none";
  const files = [];
  for (let idx = 0; idx < urls.length; idx++) {
    try {
      const blob = await (await fetch(urls[idx])).blob();
      files.push(new File([blob], fileNameFor(item, idx), { type: blob.type || "image/jpeg" }));
    } catch (e) { /* skip a photo that won't load */ }
  }
  if (files.length && navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); return "shared"; }
    catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
  }
  files.forEach((f, idx) => {
    setTimeout(() => {
      const url = URL.createObjectURL(f);
      const a = document.createElement("a");
      a.href = url; a.download = f.name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, idx * 350);
  });
  return files.length ? "downloaded" : "failed";
}

const MONO = "'IBM Plex Mono', monospace";

function KitCopy({ text, label, onCopied }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      disabled={!text}
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setCopied(true); onCopied?.(); setTimeout(() => setCopied(false), 1500); }
        catch (e) { setCopied(false); }
      }}
      className="flex-1 flex items-center justify-center gap-1.5 text-xs font-medium px-2 py-2 rounded-lg border"
      style={{ borderColor: copied ? "#8C8A85" : "#2A2A2F", color: copied ? "#8C8A85" : "#F2F0EA", background: copied ? "#1C2420" : "transparent", fontFamily: MONO, opacity: text ? 1 : 0.4 }}>
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "Copied" : label}
    </button>
  );
}

// small C / F / G chips for the stock list: gold = listed there, grey = not yet, red = sold but still up.
// With onToggle they're buttons: tap to tick / untick (on a sold item, tapping a red chip means "taken down").
export function PlatformBadges({ item, onToggle = null }) {
  const expected = expectedPlatforms(item);
  const sold = item.status === "sold";
  const shown = KIT_PLATFORMS.filter((p) => sold ? isListedOn(item, p.id) : expected.includes(p.id));
  if (!shown.length) return null;
  return (
    <span data-platform-badges="" className={`inline-flex items-center ${onToggle ? "gap-1.5" : "gap-1"}`}>
      {shown.map((p) => {
        const on = isListedOn(item, p.id);
        const bg = sold ? "#3A1E1B" : on ? "#C9A567" : "transparent";
        const fg = sold ? "#E8A39A" : on ? "#0B0B0C" : "#75726C";
        const title = sold ? `Sold: take it down from ${p.label}` : on ? `Listed on ${p.label}` : `Not on ${p.label} yet`;
        const style = { background: bg, color: fg, borderColor: sold ? "#C9695E" : on ? "#C9A567" : "#2A2A2F", fontFamily: MONO };
        if (onToggle) {
          return (
            <button key={p.id} type="button" data-platform-tick={p.id} aria-pressed={on} title={title} aria-label={title}
              onClick={(e) => { e.stopPropagation(); onToggle(item.id, p.id, !on); }}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[11px] font-bold border"
              style={style}>
              {p.short}
            </button>
          );
        }
        return (
          <span key={p.id} title={title}
            className="inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-bold border"
            style={style}>
            {p.short}
          </span>
        );
      })}
    </span>
  );
}

export function CrossListKit({ item, templates, onSetPlatform }) {
  const [photoNote, setPhotoNote] = useState("");
  const [saving, setSaving] = useState(false);
  const sold = item.status === "sold";
  const takeDown = stillUpOn(item);
  const visible = KIT_PLATFORMS;
  const photos = item.photos || [];

  async function handleSavePhotos() {
    setSaving(true); setPhotoNote("");
    const r = await savePhotosToPhone(item);
    setSaving(false);
    setPhotoNote(r === "shared" ? "Photos sent to your share sheet." : r === "downloaded" ? "Photos downloaded." : r === "failed" ? "Couldn't load the photos, try again." : "");
  }

  return (
    <div data-crosslist-kit="" className="mt-4 rounded-xl border p-3 space-y-3" style={{ borderColor: "#2A2A2F", background: "#0B0B0C" }}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] uppercase tracking-[0.2em]" style={{ color: "#C9A567", fontFamily: MONO }}>Cross-list kit</p>
        <PlatformBadges item={item} />
      </div>

      {sold && takeDown.length > 0 && (
        <div data-takedown="" className="rounded-lg px-3 py-2 text-xs space-y-2" style={{ background: "#2A1714", border: "1px solid #C9695E", color: "#E8A39A" }}>
          <p>Sold, but still ticked on {takeDown.map((p) => p.label).join(" and ")}. Take it down there, then tap each one.</p>
          <div className="flex gap-2 flex-wrap">
            {takeDown.map((p) => (
              <button key={p.id} onClick={() => onSetPlatform(item.id, p.id, false)}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg" style={{ background: "#C9695E", color: "#0B0B0C" }}>
                Taken down from {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {photos.length > 0 && (
        <div>
          <button onClick={handleSavePhotos} disabled={saving}
            className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg"
            style={{ background: "#C9A567", color: "#0B0B0C", fontFamily: MONO, opacity: saving ? 0.6 : 1 }}>
            <Download size={13} /> {saving ? "Getting photos…" : `Save ${photos.length} photo${photos.length === 1 ? "" : "s"} to phone`}
          </button>
          {photoNote && <p className="text-[11px] mt-1" style={{ color: "#8C8A85" }}>{photoNote}</p>}
        </div>
      )}

      {visible.map((p) => {
        const on = isListedOn(item, p.id);
        const { title, description } = kitTexts(templates, p.id);
        const markListed = () => { if (!on && !sold) onSetPlatform(item.id, p.id, true); };
        return (
          <div key={p.id} data-kit-platform={p.id} className="rounded-lg border p-2.5" style={{ borderColor: on ? "#C9A567" : "#232327", background: "#17171A" }}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold" style={{ color: "#F2F0EA" }}>
                {p.label}
              </span>
              <button onClick={() => onSetPlatform(item.id, p.id, !on)}
                className="flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-md border"
                style={{ borderColor: on ? "#C9A567" : "#2A2A2F", background: on ? "#C9A567" : "transparent", color: on ? "#0B0B0C" : "#8C8A85" }}>
                {on ? <><Check size={12} /> Listed · undo</> : "Not listed"}
              </button>
            </div>
            <div className="flex gap-1.5">
              <KitCopy text={title} label="Title" onCopied={markListed} />
              <KitCopy text={description} label="Description" onCopied={markListed} />
              {p.id !== "grailed" && <KitCopy text={item.price === "" || item.price == null ? "" : String(item.price)} label={`RM${item.price || "?"}`} onCopied={markListed} />}
            </div>
            {p.id === "grailed" && <p className="text-[10px] mt-1.5" style={{ color: "#75726C" }}>Grailed asks for a USD price, so set that on Grailed.</p>}
          </div>
        );
      })}

      <p className="text-[10px]" style={{ color: "#75726C" }}>Copying a platform's title, description or price ticks it as listed.</p>
    </div>
  );
}

// "Listed on" ticks with full names, for the item edit screen
export function PlatformTicks({ listed, onToggle }) {
  return (
    <div data-platform-ticks="" className="flex gap-1.5">
      {KIT_PLATFORMS.map((p) => {
        const on = !!(listed || {})[p.id];
        return (
          <button key={p.id} type="button" data-platform-tick={p.id} aria-pressed={on} onClick={() => onToggle(p.id, !on)}
            className="flex-1 flex items-center justify-center gap-1 text-xs font-semibold px-2 py-2.5 rounded-lg border"
            style={{ borderColor: on ? "#C9A567" : "#2A2A2F", background: on ? "#C9A567" : "transparent", color: on ? "#0B0B0C" : "#8C8A85" }}>
            {on && <Check size={13} />} {p.label}
          </button>
        );
      })}
    </div>
  );
}

// after a sale: for each sold piece still ticked somewhere, "Delist from: Carousell, Grailed"
// with one tap to clear the ticks once it's taken down
export function DelistNote({ items, onSetPlatform, light = false }) {
  const rows = (items || []).map((it) => ({ it, up: KIT_PLATFORMS.filter((p) => isListedOn(it, p.id)) })).filter((r) => r.up.length > 0);
  if (!rows.length) return null;
  return (
    <div data-delist-note="" className="rounded-lg px-3 py-2.5 text-xs space-y-2"
      style={light ? { background: "#FBEDEA", border: "1px solid #C9695E", color: "#7A2E24" } : { background: "#2A1714", border: "1px solid #C9695E", color: "#E8A39A" }}>
      {rows.map(({ it, up }) => (
        <div key={it.id} data-delist-item={it.id} className="flex items-center justify-between gap-2">
          <p className="min-w-0">
            {rows.length > 1 && <span className="block truncate opacity-80">{it.sku ? `${it.sku} · ` : ""}{it.title || "Item"}</span>}
            <strong>Delist from: {up.map((p) => p.label).join(", ")}</strong>
          </p>
          {onSetPlatform && (
            <button type="button" data-delist-done={it.id} onClick={() => onSetPlatform(it.id, up.map((p) => p.id), false)}
              className="shrink-0 text-[11px] font-semibold px-2.5 py-1.5 rounded-md" style={{ background: "#C9695E", color: "#0B0B0C" }}>
              Done
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
