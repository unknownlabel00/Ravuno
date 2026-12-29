import React from "react";
import { useEffect, useState } from "react";
import { fmtRM } from "./pricing";

// One tap "Send payment": opens the phone's share sheet (WhatsApp etc.) with your payment QR picture
// and a short invoice text. The QR is the one saved in Orders > Checkout > Settings.

const money = (n) => fmtRM(Math.round(Number(n || 0) * 100) / 100);

// the QR picture is fetched once and kept, so the share sheet opens straight away on tap
// (iPhone only lets a page open the share sheet right after a tap, so there's no time to download then)
const qrCache = { url: "", file: null, loading: null };
function loadQrFile(url) {
  if (!url) return Promise.resolve(null);
  if (qrCache.url === url && qrCache.file) return Promise.resolve(qrCache.file);
  if (qrCache.url === url && qrCache.loading) return qrCache.loading;
  qrCache.url = url; qrCache.file = null;
  qrCache.loading = fetch(url)
    .then((r) => { if (!r.ok) throw new Error("qr"); return r.blob(); })
    .then((blob) => {
      const type = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
      const ext = type === "image/png" ? "png" : "jpg";
      const file = new File([blob], `payment-qr.${ext}`, { type });
      if (qrCache.url === url) qrCache.file = file;
      return file;
    })
    .catch(() => null)
    .finally(() => { if (qrCache.url === url) qrCache.loading = null; });
  return qrCache.loading;
}

// builds the message: greeting, the pieces, shipping, total, then how to pay
export function paymentText({ shopName, customerName, reference, lines, shipping, shippingLabel, shippingNote, discount, total, instructions }) {
  const first = String(customerName || "").trim().split(/\s+/)[0] || "";
  const shop = String(shopName || "").trim();
  const out = [];
  out.push(`Hi${first ? " " + first : ""}! 👋 ${lines && lines.length ? "Here's your invoice" : "Here are my payment details"}${shop ? ` from ${shop}` : ""}`);
  if (reference) out.push(`Order: ${reference}`);
  if (lines && lines.length) {
    out.push("");
    lines.forEach((l) => out.push(`• ${l.title}${l.size ? ` (${l.size})` : ""}: ${money(l.price)}`));
    if (discount > 0) out.push(`Discount: −${money(discount)}`);
    if (shippingNote) out.push(`Shipping: ${shippingNote}`);
    else if (shipping != null) out.push(`Shipping${shippingLabel ? ` (${shippingLabel})` : ""}: ${Number(shipping) > 0 ? money(shipping) : "Free"}`);
    out.push(`*Total: ${money(total)}*`);
  }
  out.push("");
  out.push("Scan the QR to pay." + (reference ? ` Please use ${reference} as the reference.` : ""));
  const instr = String(instructions || "").trim();
  if (instr) { out.push(""); out.push(instr); }
  out.push("");
  out.push("Send me the receipt once paid. Thank you! 🙏");
  return out.join("\n");
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { return false; }
}

export function SendPaymentButton({ qrUrl, text, label = "Send payment", hint, className, style, disabled }) {
  const [msg, setMsg] = useState(null);
  useEffect(() => { if (qrUrl) loadQrFile(qrUrl); }, [qrUrl]);

  async function send() {
    setMsg(null);
    // normally the QR is already loaded; if it's still coming, wait for it (the tap may then need repeating)
    const file = !qrUrl ? null : (qrCache.url === qrUrl && qrCache.file) || (await loadQrFile(qrUrl));
    // the text also goes on the clipboard, in case the app you pick keeps only the picture
    const copied = copyText(text);
    try {
      if (file && navigator.canShare && navigator.canShare({ files: [file], text })) {
        await navigator.share({ files: [file], text });
        setMsg({ text: (await copied) ? "Sent. The invoice text is also copied, in case WhatsApp left it out." : "Sent." });
        return;
      }
      if (navigator.share) {
        await navigator.share({ text });
        setMsg({ text: qrUrl ? "Sent the text. The QR picture couldn't be attached on this phone." : "Sent the text. Add your QR in Orders > Checkout > Settings to send it too." });
        return;
      }
    } catch (e) {
      if (e && e.name === "AbortError") return; // closed the share sheet
      if (file && e && e.name === "NotAllowedError") { setMsg({ text: "Tap Send payment once more.", bad: true }); return; }
    }
    setMsg((await copied) ? { text: "This browser can't open the share sheet, so the invoice text is copied. Paste it in WhatsApp." } : { text: "Couldn't open the share sheet on this browser.", bad: true });
  }

  return (
    <div data-send-payment="">
      <button type="button" data-action="send-payment" disabled={disabled} onClick={send} className={className} style={{ ...style, opacity: disabled ? 0.4 : 1 }}>
        {label}
      </button>
      {!qrUrl && hint && <p data-send-payment-hint="" className="text-[11px] mt-1.5" style={{ color: "#75726C" }}>{hint}</p>}
      {msg && <p data-send-payment-msg="" role="status" className="text-[11px] mt-1.5" style={{ color: msg.bad ? "#C9695E" : "#C9A567" }}>{msg.bad ? "" : "✓ "}{msg.text}</p>}
    </div>
  );
}
