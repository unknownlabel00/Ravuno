// Sends the seller a Telegram message for every new order and every "I have paid".
// The database calls this address with one-time tickets (order_alerts.ticket). A ticket is random, works once, and
// only fetches that one alert, so this function needs no database master key and a stranger can't trigger or read anything.
const SUPABASE_URL = "https://qixrcxwinvcwqddnvowq.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_2LdyldgK6bdhssGp_Kz3JQ_7f4GcRAg"; // the public key the shop itself uses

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

const rpc = (name: string, ticket: string) => fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
  method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY }, body: JSON.stringify({ p_ticket: ticket }),
});

export default async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const token = Netlify.env.get("TELEGRAM_BOT_TOKEN");
  const chatId = Netlify.env.get("TELEGRAM_CHAT_ID");
  if (!token || !chatId) return json({ error: "Not configured" }, 500);

  const body: any = await req.json().catch(() => null);
  const tickets = (Array.isArray(body?.tickets) ? body.tickets : []).filter((t: unknown) => typeof t === "string" && /^[0-9a-f-]{36}$/i.test(t)).slice(0, 10);

  let sent = 0, failed = 0;
  for (const ticket of tickets) {
    try {
      const res = await rpc("claim_order_alert", ticket);
      if (!res.ok) throw new Error(`database ${res.status}`);
      const alert = await res.json();
      if (!alert) continue; // unknown ticket, or already sent
      const text = alert.kind === "test" ? "✅ Ravuno order alerts are on. You'll get a message here for every new order and every payment." : alertText(alert.kind, alert.order);
      const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000), link_preview_options: { is_disabled: true } }),
      });
      if (!tg.ok) throw new Error(`telegram ${tg.status}`);
      sent++;
    } catch (e) {
      failed++;
      console.error("order alert failed", (e as Error).message);
      await rpc("release_order_alert", ticket).catch(() => {}); // goes out with the next alert
    }
  }
  return json({ sent, failed });
};

export const config = { path: "/api/notify-order" };
