// Sends the seller a Telegram message for every new order and every "I have paid".
// The database puts one row in order_alerts per alert and then calls this address with an empty body.
// Nothing in the request is trusted: we only send alerts that are waiting in the table, and each one is
// claimed before sending, so a stranger calling this address can't create, change or repeat a message.
const SUPABASE_URL = "https://qixrcxwinvcwqddnvowq.supabase.co";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const rm = (n: unknown) => `RM${Number(n || 0).toFixed(2)}`;

export function alertText(kind: string, order: any): string {
  const when = (iso: string) => new Date(iso).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const items = (order.order_items || []).map((i: any) => `• ${i.title}${i.size ? ` (${i.size})` : ""} ${rm(i.price)}`).join("\n");
  const ship = order.free_shipping ? "free shipping" : `${rm(order.shipping_fee)} shipping`;
  const head = kind === "claimed" ? `💰 ${order.order_number}: customer says they've paid` : `🛍️ New order ${order.order_number}`;
  const next = kind === "claimed" ? "Check your bank, then mark it as paid in the Orders tab." : `Waiting for payment. Held until ${when(order.expires_at)}.`;
  return `${head}\n\n${items}\n\nTotal ${rm(order.total)} (${ship}, ${order.ship_state})\n${next}\n\nhttps://ravuno.netlify.app`;
}

export default async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const key = Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const token = Netlify.env.get("TELEGRAM_BOT_TOKEN");
  const chatId = Netlify.env.get("TELEGRAM_CHAT_ID");
  if (!key || !token || !chatId) return json({ error: "Not configured" }, 500);

  const db = (path: string, init: RequestInit = {}) => fetch(`${SUPABASE_URL}/rest/v1${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}`, Prefer: "return=representation" },
  });

  // everything still waiting from the last day, so one missed call is picked up by the next one
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const waitingRes = await db(`/order_alerts?select=id&sent_at=is.null&created_at=gte.${since}&order=id.asc&limit=10`);
  if (!waitingRes.ok) { console.error("order_alerts read failed", waitingRes.status); return json({ error: "Database error" }, 502); }

  let sent = 0, failed = 0;
  for (const { id } of await waitingRes.json()) {
    const claim = await db(`/order_alerts?id=eq.${id}&sent_at=is.null&select=id,kind,order_id`, { method: "PATCH", body: JSON.stringify({ sent_at: new Date().toISOString() }) });
    const alert = claim.ok ? (await claim.json())[0] : null;
    if (!alert) continue; // another call is already sending it
    try {
      let text = "✅ Ravuno order alerts are on. You'll get a message here for every new order and every payment.";
      if (alert.kind !== "test") {
        const orderRes = await db(`/orders?id=eq.${alert.order_id}&select=order_number,total,shipping_fee,free_shipping,ship_state,expires_at,order_items(title,size,price)`);
        const order = orderRes.ok ? (await orderRes.json())[0] : null;
        if (!order) throw new Error(`order not readable (${orderRes.status})`);
        text = alertText(alert.kind, order);
      }
      const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000), link_preview_options: { is_disabled: true } }),
      });
      if (!tg.ok) throw new Error(`telegram ${tg.status}`);
      sent++;
    } catch (e) {
      failed++;
      console.error("order alert failed", id, (e as Error).message);
      await db(`/order_alerts?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ sent_at: null }) }); // try again next time
    }
  }
  return json({ sent, failed });
};

export const config = { path: "/api/notify-order" };
