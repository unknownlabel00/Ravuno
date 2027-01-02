import React from "react";
import { useMemo, useState } from "react";
import { Copy, Link2, Trash2, Plus } from "lucide-react";

// Cost per piece from purchases, the finance list of changed costs, and this month's real profit after monthly bills.

const MONO = "'IBM Plex Mono', monospace";
const INPUT = "w-full px-3 py-2 rounded-lg border text-sm outline-none";
const INPUT_STYLE = { borderColor: "#2A2A2F", background: "#0B0B0C", color: "#F2F0EA" };
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const rmText = (n) => `RM${r2(n).toFixed(2).replace(/\.00$/, "")}`;
const dateShort = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "2-digit" }) : "");
export const purchaseLabel = (p) => `${p.place || "Purchase"} (${dateShort(p.purchasedOn)})`;
const LAUNDRY_RE = /dobi|laundr|wash|cuci/i;

function Small({ children, tone = "#75726C", ...rest }) {
  return <p className="text-[11px] mt-1.5" style={{ color: tone }} {...rest}>{children}</p>;
}

// "From purchase" picker on the add / edit form
export function PurchasePicker({ value, buys, allPurchases, pieceCostOf, onChange, note }) {
  const current = value && !buys.some((b) => b.id === value) ? (allPurchases || []).find((p) => p.id === value) : null;
  return (
    <label className="block" data-purchase-picker="">
      <span className="block text-[11px] mb-1 tracking-wide uppercase" style={{ color: "#8C8A85", fontFamily: MONO }}>From purchase</span>
      <select value={value || ""} onChange={(e) => onChange(e.target.value)} className={INPUT} style={{ ...INPUT_STYLE, background: "#17171A" }}>
        <option value="">None (type the cost)</option>
        {current && <option value={current.id}>{purchaseLabel(current)}</option>}
        {buys.map((p) => <option key={p.id} value={p.id}>{purchaseLabel(p)} · {rmText(pieceCostOf(p))}/pc</option>)}
      </select>
      {buys.length === 0 && !value && <Small>To pick one here, open a purchase in the Purchases tab and fill in Pieces.</Small>}
      {note && <Small tone="#C9A567">{note}</Small>}
    </label>
  );
}

// Stock ledger Select mode: link the ticked items to a purchase, or put their old cost back
export function BulkLinkBar({ buys, pieceCostOf, pick, setPick, count, linkedCount, busy, onLink, onUnlink, msg }) {
  const p = buys.find((b) => b.id === pick);
  return (
    <div data-bulk-link="" className="w-full pt-2 mt-1 border-t" style={{ borderColor: "#232327" }}>
      <div className="flex items-center gap-2">
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Purchase to link to" className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border text-xs outline-none" style={INPUT_STYLE}>
          <option value="">Link to purchase…</option>
          {buys.map((b) => <option key={b.id} value={b.id}>{purchaseLabel(b)} · {rmText(pieceCostOf(b))}/pc</option>)}
        </select>
        <button data-action="bulk-link" onClick={() => onLink(pick)} disabled={busy || !pick || count === 0}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1" style={{ background: "#C9A567", color: "#0B0B0C", opacity: busy || !pick || count === 0 ? 0.5 : 1 }}>
          <Link2 size={12} /> Link
        </button>
        {linkedCount > 0 && (
          <button data-action="bulk-unlink" onClick={onUnlink} disabled={busy}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F", color: "#F2F0EA", opacity: busy ? 0.5 : 1 }}>
            Unlink {linkedCount}
          </button>
        )}
      </div>
      {buys.length === 0 && <Small>Fill in Pieces on a purchase (Purchases tab) to link items to it.</Small>}
      {p && count > 0 && <Small tone="#C9A567">{count} item{count === 1 ? "" : "s"} will cost {rmText(pieceCostOf(p))} each. Their old costs are kept, and Unlink puts them back.</Small>}
      {msg && <Small tone="#C9A567" role="status">✓ {msg}</Small>}
    </div>
  );
}

// inside a purchase's detail: pieces, parcel, which laundry rows belong to it, and the items linked to it
export function PurchaseCosting({ purchase, purchases, items, onSave }) {
  const startLaundry = purchases.filter((p) => p.forPurchaseId === purchase.id).map((p) => p.id);
  const [pieces, setPieces] = useState(purchase.pieces ?? "");
  const [parcel, setParcel] = useState(purchase.parcelRm ?? "");
  const [laundry, setLaundry] = useState(startLaundry);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  // a purchase can't be laundry for itself, or for two buys; a stock buy (with pieces) isn't laundry
  const candidates = purchases
    .filter((p) => p.id !== purchase.id && !(Number(p.pieces) > 0) && (!p.forPurchaseId || p.forPurchaseId === purchase.id))
    .filter((p) => showAll || laundry.includes(p.id) || LAUNDRY_RE.test(p.place || ""))
    .sort((a, b) => String(a.purchasedOn).localeCompare(String(b.purchasedOn)));
  const laundrySum = purchases.filter((p) => laundry.includes(p.id)).reduce((s, p) => s + Number(p.cost || 0), 0);
  const n = Math.round(Number(pieces));
  const perPiece = n > 0 ? r2((Number(purchase.cost || 0) + Number(parcel || 0) + laundrySum) / n) : null;
  const linked = items.filter((i) => i.purchaseId === purchase.id && i.costLinkedAt);

  async function save() {
    setBusy(true); setMsg(null);
    try {
      const changed = await onSave(purchase.id, { pieces, parcelRm: parcel, laundryIds: laundry });
      setMsg({ text: changed ? `Saved. ${changed} linked item${changed === 1 ? "" : "s"} got the new cost.` : "Saved." });
    } catch (e) { setMsg({ text: "Couldn't save. Try again.", bad: true }); }
    finally { setBusy(false); }
  }

  return (
    <div data-purchase-costing="" className="mt-5 pt-4 border-t" style={{ borderColor: "#2A2A2F" }}>
      <p className="text-[10px] uppercase tracking-wide mb-2" style={{ color: "#75726C" }}>Cost per piece</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Pieces in this buy</span>
          <input type="number" inputMode="numeric" value={pieces} onChange={(e) => setPieces(e.target.value)} placeholder="175" className={INPUT} style={INPUT_STYLE} />
        </label>
        <label className="block">
          <span className="block text-[10px] mb-1 uppercase tracking-wide" style={{ color: "#75726C" }}>Parcel / postage (RM)</span>
          <input type="number" inputMode="decimal" value={parcel} onChange={(e) => setParcel(e.target.value)} placeholder="0" className={INPUT} style={INPUT_STYLE} />
        </label>
      </div>

      <p className="text-[10px] uppercase tracking-wide mt-3 mb-1.5" style={{ color: "#75726C" }}>Laundry for this buy</p>
      <div className="space-y-1 max-h-44 overflow-y-auto">
        {candidates.map((p) => {
          const on = laundry.includes(p.id);
          return (
            <label key={p.id} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-xs cursor-pointer" style={{ borderColor: on ? "#C9A567" : "#2A2A2F" }}>
              <span className="flex items-center gap-2 min-w-0">
                <input type="checkbox" checked={on} onChange={() => setLaundry((prev) => (on ? prev.filter((x) => x !== p.id) : [...prev, p.id]))} />
                <span className="truncate" style={{ color: "#F2F0EA" }}>{p.place || "Purchase"}</span>
              </span>
              <span className="shrink-0" style={{ color: "#8C8A85", fontFamily: MONO }}>{dateShort(p.purchasedOn)} · {rmText(p.cost)}</span>
            </label>
          );
        })}
        {candidates.length === 0 && <Small>No laundry rows found.</Small>}
      </div>
      <button type="button" onClick={() => setShowAll((v) => !v)} className="text-[11px] mt-1.5 font-semibold" style={{ color: "#C9A567" }}>{showAll ? "Show laundry only" : "Show all purchases"}</button>

      <div className="mt-3 px-3 py-2.5 rounded-lg text-xs" style={{ background: "#0B0B0C", color: "#F2F0EA", fontFamily: MONO }}>
        <div className="flex justify-between"><span>Purchase</span><span>{rmText(purchase.cost)}</span></div>
        {Number(parcel) > 0 && <div className="flex justify-between"><span>Parcel</span><span>{rmText(parcel)}</span></div>}
        {laundrySum > 0 && <div className="flex justify-between"><span>Laundry ({laundry.length})</span><span>{rmText(laundrySum)}</span></div>}
        <div className="flex justify-between font-semibold pt-1 mt-1 border-t" style={{ borderColor: "#2A2A2F", color: "#C9A567" }}>
          <span>Cost per piece</span><span data-piece-cost="">{perPiece == null ? "add pieces" : rmText(perPiece)}</span>
        </div>
      </div>

      <button data-action="save-costing" onClick={save} disabled={busy}
        className="mt-3 w-full py-2.5 rounded-lg text-sm font-semibold" style={{ background: "#C9A567", color: "#0B0B0C", opacity: busy ? 0.5 : 1 }}>
        {busy ? "Saving…" : "Save cost per piece"}
      </button>
      {msg && <Small tone={msg.bad ? "#C9695E" : "#C9A567"} role="status">{msg.bad ? "" : "✓ "}{msg.text}</Small>}
      <Small>
        {linked.length} item{linked.length === 1 ? "" : "s"} linked{n > 0 ? ` of ${n} pieces` : ""}. Link uploaded items from Stock Ledger › Select, or pick this purchase when you add an item.
      </Small>
      {linked.length > 0 && <div className="mt-2"><CostChangesList items={linked} compact /></div>}
    </div>
  );
}

// the finance list: every item whose cost now comes from a purchase, old vs new
export function CostChangesList({ items, purchases, compact }) {
  const [copied, setCopied] = useState(false);
  const rows = useMemo(() => [...items].sort((a, b) => String(a.sku).localeCompare(String(b.sku), undefined, { numeric: true })), [items]);
  const before = rows.reduce((s, i) => s + Number(i.costBeforeLink || 0), 0);
  const now = rows.reduce((s, i) => s + Number(i.cost || 0), 0);
  const nameOf = (id) => { const p = (purchases || []).find((x) => x.id === id); return p ? purchaseLabel(p) : ""; };

  async function copy() {
    const lines = ["SKU\tItem\tStatus\tCost before (RM)\tCost from purchase (RM)\tPurchase\tLinked on"];
    rows.forEach((i) => lines.push([i.sku || "", i.title || "", i.status || "", i.costBeforeLink == null ? "" : r2(i.costBeforeLink), r2(i.cost), nameOf(i.purchaseId), i.costLinkedAt ? String(i.costLinkedAt).slice(0, 10) : ""].join("\t")));
    lines.push(["", "Total", "", r2(before), r2(now), "", ""].join("\t"));
    try { await navigator.clipboard.writeText(lines.join("\n")); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch (e) { /* clipboard blocked */ }
  }

  if (!rows.length) return compact ? null : <p className="text-xs text-center py-4" style={{ color: "#75726C" }}>No costs changed yet. Link items to a purchase and they show here.</p>;
  return (
    <div data-cost-changes="">
      <div className="grid text-[10px] uppercase tracking-wide px-1 mb-1" style={{ gridTemplateColumns: "1fr auto auto", gap: 8, color: "#75726C", fontFamily: MONO }}>
        <span>Item</span><span className="text-right">Before</span><span className="text-right">Now</span>
      </div>
      <div className="space-y-1">
        {rows.map((i) => (
          <div key={i.id} className="grid items-center text-xs px-1 py-1 border-b" style={{ gridTemplateColumns: "1fr auto auto", gap: 8, borderColor: "#232327" }}>
            <span className="truncate" style={{ color: "#F2F0EA" }}>
              <span style={{ fontFamily: MONO, color: "#8C8A85" }}>{i.sku || "-"}</span> {i.title}{i.status === "sold" ? <span style={{ color: "#8C8A85" }}> · sold</span> : null}
              {!compact && i.purchaseId && <span className="block text-[10px] truncate" style={{ color: "#75726C" }}>{nameOf(i.purchaseId)}</span>}
            </span>
            <span className="text-right" style={{ fontFamily: MONO, color: "#8C8A85" }}>{i.costBeforeLink == null ? "blank" : rmText(i.costBeforeLink)}</span>
            <span className="text-right font-semibold" style={{ fontFamily: MONO, color: "#C9A567" }}>{rmText(i.cost)}</span>
          </div>
        ))}
      </div>
      <div className="grid text-xs px-1 pt-1.5 font-semibold" style={{ gridTemplateColumns: "1fr auto auto", gap: 8, color: "#F2F0EA", fontFamily: MONO }}>
        <span>{rows.length} item{rows.length === 1 ? "" : "s"}</span><span className="text-right">{rmText(before)}</span><span className="text-right" style={{ color: "#C9A567" }}>{rmText(now)}</span>
      </div>
      {!compact && (
        <>
          <Small>Sold pieces: past sales keep the cost saved when they were sold, so profit on those sales doesn't change.</Small>
          <button data-action="copy-cost-changes" onClick={copy} className="mt-2 text-xs font-semibold px-3 py-1.5 rounded-lg border flex items-center gap-1.5" style={{ borderColor: "#2A2A2F", color: "#F2F0EA" }}>
            <Copy size={12} /> {copied ? "Copied" : "Copy list for a spreadsheet"}
          </button>
        </>
      )}
    </div>
  );
}

// this calendar month: sales minus item costs minus monthly bills
export function RealProfitCard({ txns, monthlyCosts, postageMath, onAdd, onRemove }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const ms = iso(monthStart), me = iso(monthEnd);

  const m = useMemo(() => {
    const inMonth = txns.filter((t) => { const d = new Date(t.timestamp); return d >= monthStart && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
    const lineSum = (list, key) => list.reduce((s, t) => s + (t.lines || []).reduce((a, l) => a + Number(l[key] || 0), 0), 0);
    const sales = r2(lineSum(inMonth, "finalPrice"));
    const itemCost = r2(lineSum(inMonth, "cost"));
    const postage = r2(inMonth.reduce((s, t) => s + postageMath(t).profit, 0));
    const pieces = inMonth.reduce((s, t) => s + (t.lines || []).length, 0);
    const beforeBills = r2(sales - itemCost + postage);
    const active = monthlyCosts.filter((c) => (!c.starts_on || c.starts_on <= me) && (!c.ends_on || c.ends_on >= ms));
    const bills = r2(active.reduce((s, c) => s + Number(c.rm_per_month || 0), 0));
    // average profit per piece: this month, or all sales so far when nothing sold yet this month
    const allPieces = txns.reduce((s, t) => s + (t.lines || []).length, 0);
    const allProfit = lineSum(txns, "finalPrice") - lineSum(txns, "cost");
    const avgFrom = pieces > 0 ? "this month" : "all sales so far";
    const avg = pieces > 0 ? (sales - itemCost) / pieces : allPieces > 0 ? allProfit / allPieces : 0;
    return {
      sales, itemCost, postage, pieces, beforeBills, bills, active, real: r2(beforeBills - bills),
      overheadPerPiece: pieces > 0 ? r2(bills / pieces) : null,
      avg: r2(avg), avgFrom, toCover: avg > 0 ? Math.ceil(bills / avg) : null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txns, monthlyCosts, ms]);

  async function add() {
    const v = Number(amount);
    if (!name.trim() || !(v >= 0) || amount === "") return;
    setBusy(true); setErr("");
    try { await onAdd({ name: name.trim(), rm_per_month: r2(v) }); setName(""); setAmount(""); }
    catch (e) { setErr("Couldn't save. Try again."); }
    finally { setBusy(false); }
  }

  const monthName = now.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const Row = ({ label, value, strong, tone }) => (
    <div className={`flex justify-between ${strong ? "font-semibold pt-1.5 mt-1.5 border-t" : ""}`} style={{ borderColor: "#2A2A2F", color: tone || "#F2F0EA" }}><span>{label}</span><span>{value}</span></div>
  );
  return (
    <div data-real-profit="" className="rounded-xl border p-5" style={{ background: "#17171A", borderColor: "#2A2A2F" }}>
      <h2 className="text-sm font-semibold mb-1" style={{ color: "#F2F0EA", fontFamily: "'Fraunces', serif" }}>Real profit, {monthName}</h2>
      <p className="text-[11px] mb-3" style={{ color: "#75726C" }}>Sales minus item costs minus your monthly bills. Bills are kept out of item cost.</p>
      <div className="text-xs space-y-1" style={{ fontFamily: MONO }}>
        <Row label={`Sales (${m.pieces} pc${m.pieces === 1 ? "" : "s"})`} value={rmText(m.sales)} />
        <Row label="Item cost (saved at each sale)" value={`− ${rmText(m.itemCost)}`} />
        {m.postage !== 0 && <Row label="Postage & extra received" value={`${m.postage < 0 ? "− " : "+ "}${rmText(Math.abs(m.postage))}`} />}
        <Row label="Profit before bills" value={rmText(m.beforeBills)} strong />
        <Row label={`Monthly bills (${m.active.length})`} value={`− ${rmText(m.bills)}`} />
        <Row label="Real profit" value={`${m.real < 0 ? "− " : ""}${rmText(Math.abs(m.real))}`} strong tone={m.real < 0 ? "#C9695E" : "#6FA287"} />
      </div>
      <div className="grid grid-cols-2 gap-2 mt-3">
        <div className="rounded-lg px-3 py-2" style={{ background: "#0B0B0C" }}>
          <p className="text-[10px] uppercase tracking-wide" style={{ color: "#75726C" }}>Bills per piece sold</p>
          <p data-overhead-per-piece="" className="text-sm font-semibold" style={{ color: "#F2F0EA", fontFamily: MONO }}>{m.overheadPerPiece == null ? "no sales yet" : rmText(m.overheadPerPiece)}</p>
        </div>
        <div className="rounded-lg px-3 py-2" style={{ background: "#0B0B0C" }}>
          <p className="text-[10px] uppercase tracking-wide" style={{ color: "#75726C" }}>Pieces to cover bills</p>
          <p data-pieces-to-cover="" className="text-sm font-semibold" style={{ color: "#F2F0EA", fontFamily: MONO }}>{m.bills === 0 ? "no bills yet" : m.toCover == null ? "—" : `${m.toCover} pcs`}</p>
        </div>
      </div>
      {m.bills > 0 && m.toCover != null && <Small>At {rmText(m.avg)} profit per piece ({m.avgFrom}).</Small>}

      <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-semibold mt-3" style={{ color: "#C9A567" }}>
        {open ? "Hide monthly bills" : `Monthly bills (${monthlyCosts.length})`}
      </button>
      {open && (
        <div data-monthly-costs="" className="mt-2">
          <div className="space-y-1 mb-2">
            {monthlyCosts.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 text-xs px-2 py-1.5 rounded-lg border" style={{ borderColor: "#2A2A2F" }}>
                <span className="truncate" style={{ color: "#F2F0EA" }}>{c.name}</span>
                <span className="flex items-center gap-3 shrink-0">
                  <span style={{ fontFamily: MONO, color: "#C9A567" }}>{rmText(c.rm_per_month)}/mo</span>
                  <Trash2 size={13} style={{ color: "#C9695E", cursor: "pointer" }} aria-label={`Remove ${c.name}`} onClick={() => onRemove(c.id)} />
                </span>
              </div>
            ))}
            {monthlyCosts.length === 0 && <Small>Add each monthly bill, like Supabase or Netlify.</Small>}
          </div>
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Supabase" maxLength={60} aria-label="Bill name" className={INPUT} style={INPUT_STYLE} />
            <input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="RM/mo" aria-label="RM per month" className={`${INPUT} w-24 shrink-0`} style={{ ...INPUT_STYLE, width: 96 }} />
            <button data-action="add-monthly-cost" onClick={add} disabled={busy || !name.trim() || amount === ""} className="px-3 rounded-lg shrink-0" style={{ background: "#C9A567", color: "#0B0B0C", opacity: busy || !name.trim() || amount === "" ? 0.5 : 1 }} aria-label="Add bill"><Plus size={15} /></button>
          </div>
          {err && <Small tone="#C9695E">{err}</Small>}
        </div>
      )}
    </div>
  );
}
