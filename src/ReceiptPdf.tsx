// A small receipt PDF built by hand (no extra package): 80mm wide, Courier, one page as long as it needs.
// Used by "Share PDF" on the POS receipt, for a sale just made or any past sale.

const W = 226.77; // 80mm in points
const MARGIN = 14;
const FONT = 9;
const LINE = 12;
const COLS = Math.floor((W - MARGIN * 2) / (FONT * 0.6)); // Courier is 0.6em wide per character

// PDF base fonts only take simple characters, so swap the usual fancy ones and drop accents
function ascii(s) {
  return String(s ?? "")
    .replace(/[\u2012-\u2015\u2212]/g, "-").replace(/[\u2018\u2019\u201B`]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2022/g, "*").replace(/\u2026/g, "...")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "");
}
const esc = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const money = (n) => `RM${Math.round(Number(n || 0) * 100) / 100}`;

// left text and right text on one line, the left one cut to fit
function row(left, right) {
  const r = ascii(right);
  let l = ascii(left);
  const room = COLS - r.length - 1;
  if (l.length > room) l = l.slice(0, Math.max(0, room - 1)) + ".";
  return l + " ".repeat(Math.max(1, COLS - l.length - r.length)) + r;
}
// a long item name wraps onto more lines, with the price on the last one
function wrapRow(left, right) {
  const words = ascii(left).split(/\s+/).filter(Boolean);
  const r = ascii(right);
  const out = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? cur + " " + w : w;
    if (next.length > COLS) { if (cur) out.push(cur); cur = w.slice(0, COLS); } else cur = next;
  }
  if (cur.length + r.length + 1 > COLS) { out.push(cur); cur = ""; }
  out.push(cur + " ".repeat(Math.max(1, COLS - cur.length - r.length)) + r);
  return out;
}
const center = (s) => { const t = ascii(s).slice(0, COLS); return " ".repeat(Math.floor((COLS - t.length) / 2)) + t; };
const rule = (ch = "-") => ch.repeat(COLS);

export function receiptLines(txn, shopName) {
  const d = new Date(txn.timestamp);
  const L = [];
  L.push({ t: center(shopName || "RAVUNO"), bold: true });
  L.push({ t: center("Sale Receipt") });
  L.push({ t: "" });
  L.push({ t: row("Invoice", txn.invoiceNumber || "") });
  L.push({ t: row("Date", d.toLocaleDateString()) });
  L.push({ t: row("Time", d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })) });
  L.push({ t: row("Payment", txn.method || "") });
  L.push({ t: rule() });
  (txn.lines || []).forEach((l) => wrapRow(l.title || "Item", money(l.finalPrice)).forEach((t) => L.push({ t })));
  L.push({ t: rule() });
  L.push({ t: row("Subtotal", money(txn.subtotal ?? txn.total)) });
  if (Number(txn.discount) > 0) L.push({ t: row("Discount", `- ${money(txn.discount)}`) });
  if (Number(txn.postage) > 0) L.push({ t: row("Postage", txn.postageBy === "me" ? "FREE" : money(txn.postage)) });
  L.push({ t: rule("=") });
  const total = Number(txn.total || 0) + (txn.postageBy === "me" ? 0 : Number(txn.postage || 0));
  L.push({ t: row("TOTAL", money(total)), bold: true });
  L.push({ t: "" });
  L.push({ t: center("Thank you for your purchase!") });
  return L;
}

export function buildReceiptPdf(txn, shopName) {
  const lines = receiptLines(txn, shopName);
  const H = Math.ceil(MARGIN * 2 + lines.length * LINE);
  let content = "BT\n";
  lines.forEach((ln, i) => {
    const y = (H - MARGIN - FONT - i * LINE).toFixed(2);
    content += `/${ln.bold ? "F2" : "F1"} ${FONT} Tf 1 0 0 1 ${MARGIN} ${y} Tm (${esc(ln.t)}) Tj\n`;
  });
  content += "ET";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" }); // all ASCII, so string length = byte length
}

// opens the phone's share sheet with the PDF (WhatsApp, Files...); falls back to a download
export async function shareReceiptPdf(txn, shopName) {
  const name = `${ascii(txn.invoiceNumber || "receipt").replace(/[^A-Za-z0-9-]/g, "") || "receipt"}.pdf`;
  const blob = buildReceiptPdf(txn, shopName);
  const file = new File([blob], name, { type: "application/pdf" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file] });
      return "shared";
    }
  } catch (e) {
    if (e && e.name === "AbortError") return "closed";
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return "downloaded";
}
