import React from "react";
import { useState, useEffect } from "react";
import { X, Loader2 } from "lucide-react";
import { AUTH_URL, SUPABASE_ANON_KEY } from "./shared";

// ---------- 2-step login for the seller account (6-digit code from an authenticator app) ----------
// The database enforces it too: once a code is set up, is_admin() is only true for a session that passed the code step.

const ink = "#F2F0EA", muted = "#8C8A85", gold = "#C9A567", line = "#2A2A2F", red = "#C9695E", bg = "#0B0B0C";

async function mfaRequest(path, method, session, body) {
  const res = await fetch(`${AUTH_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.msg || data.error_description || data.message || "Something went wrong. Please try again.");
    err.status = res.status; err.code = data.error_code || "";
    throw err;
  }
  return data;
}

// "aal2" means this session already passed the code step
export function sessionLevel(session) {
  try { return JSON.parse(atob(session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).aal || "aal1"; } catch (e) { return "aal1"; }
}

const verifiedFactor = (user) => ((user && user.factors) || []).find((f) => f.status === "verified" && f.factor_type === "totp") || null;

const loadFactors = async (session) => { const u = await mfaRequest("/user", "GET", session); return u.factors || []; };

// the code this session still has to enter, or null when none is needed
export async function pendingFactor(session) {
  if (sessionLevel(session) === "aal2") return null;
  return verifiedFactor(session.user) || verifiedFactor({ factors: await loadFactors(session) });
}

async function verifyCode(session, factorId, code) {
  const challenge = await mfaRequest(`/factors/${factorId}/challenge`, "POST", session, {});
  return mfaRequest(`/factors/${factorId}/verify`, "POST", session, { challenge_id: challenge.id, code });
}

const codeError = (e) => (e.code === "mfa_verification_failed" || /invalid totp/i.test(e.message)) ? "That code isn't right. Wait for the next one and try again."
  : e.status === 401 || e.status === 403 ? "Your sign-in has expired. Go back and sign in again." : e.message;

// six digits in, upgraded session out
export function CodeForm({ session, factorId, onDone, button = "Continue" }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (code.length !== 6) { setError("Enter the 6 digits from your authenticator app."); return; }
    setBusy(true); setError("");
    try { await onDone(await verifyCode(session, factorId, code)); }
    catch (err) { setError(codeError(err)); setCode(""); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit}>
      <input data-code-input aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" value={code} placeholder="000000"
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        className="w-full px-3 py-3 rounded-lg border text-xl text-center outline-none mb-3"
        style={{ borderColor: line, background: bg, color: ink, letterSpacing: "0.35em", fontFamily: "'IBM Plex Mono', monospace" }} />
      {error && <p data-code-error role="alert" className="text-xs mb-3" style={{ color: red }}>{error}</p>}
      <button type="submit" disabled={busy} className="w-full py-3 rounded-xl text-sm font-semibold" style={{ background: gold, color: bg, opacity: busy ? 0.6 : 1 }}>
        {busy ? "Checking…" : button}
      </button>
    </form>
  );
}

// full-screen step shown after the password
export function CodeScreen({ session, factorId, onDone, onCancel }) {
  return (
    <div data-code-screen className="min-h-screen w-full flex items-center justify-center px-6" style={{ background: bg, fontFamily: "'Inter', sans-serif" }}>
      <div className="w-full max-w-sm rounded-xl border p-6" style={{ background: "#17171A", borderColor: line }}>
        <h1 className="text-lg font-semibold mb-1" style={{ color: ink }}>Enter your code</h1>
        <p className="text-sm mb-5" style={{ color: muted }}>Open your authenticator app and type the 6 digits for Ravuno.</p>
        <CodeForm session={session} factorId={factorId} onDone={onDone} />
        <button onClick={onCancel} className="w-full text-center text-sm mt-4 py-2" style={{ color: muted }}>Back to sign in</button>
      </div>
    </div>
  );
}

// opened from "Security" at the top of the dashboard
export function TwoStepSettings({ session, onSession, onClose }) {
  const [factor, setFactor] = useState(undefined); // undefined = loading, null = off
  const [setup, setSetup] = useState(null); // { id, secret, uri, qr }
  const [turningOff, setTurningOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    loadFactors(session).then((f) => { if (alive) setFactor(verifiedFactor({ factors: f })); })
      .catch((e) => { if (alive) setError(codeError(e)); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    setBusy(true); setError(""); setNote("");
    try {
      // an earlier setup that was never finished would block a new one
      for (const f of await loadFactors(session)) if (f.status !== "verified") await mfaRequest(`/factors/${f.id}`, "DELETE", session);
      const d = await mfaRequest("/factors", "POST", session, { factor_type: "totp", friendly_name: "Authenticator app", issuer: "Ravuno" });
      const qr = d.totp.qr_code || "";
      setSetup({ id: d.id, secret: d.totp.secret, uri: d.totp.uri, qr: qr.startsWith("data:") ? qr : `data:image/svg+xml;utf-8,${encodeURIComponent(qr)}` });
    } catch (e) { setError(codeError(e)); }
    finally { setBusy(false); }
  }

  async function copyKey() {
    try { await navigator.clipboard.writeText(setup.secret); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch (e) { /* the key is on screen and can be selected */ }
  }

  return (
    <div data-two-step className="fixed inset-0 z-50 overflow-y-auto" style={{ background: "rgba(0,0,0,0.75)" }}>
      <div className="min-h-full flex items-center justify-center p-4">
        <div role="dialog" aria-modal="true" aria-label="2-step login" className="w-full max-w-sm rounded-xl border p-6" style={{ background: "#17171A", borderColor: line }}>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-lg font-semibold" style={{ color: ink }}>2-step login</h2>
            <button onClick={onClose} aria-label="Close" className="p-2 -mr-2" style={{ color: muted }}><X size={18} /></button>
          </div>
          {error && <p role="alert" className="text-xs mb-3" style={{ color: red }}>{error}</p>}
          {note && <p data-two-step-note className="text-sm mb-3" style={{ color: gold }}>{note}</p>}

          {factor === undefined && !error && <Loader2 size={18} className="animate-spin" style={{ color: muted }} />}

          {factor === null && !setup && (
            <>
              <p className="text-sm mb-5" style={{ color: muted }}>After your password, Ravuno asks for a 6-digit code from an app on your phone. Someone who gets your password still can't get in.</p>
              <button onClick={start} disabled={busy} className="w-full py-3 rounded-xl text-sm font-semibold" style={{ background: gold, color: bg, opacity: busy ? 0.6 : 1 }}>{busy ? "Preparing…" : "Turn on"}</button>
            </>
          )}

          {setup && (
            <>
              <p className="text-sm mb-3" style={{ color: ink }}>1. Add Ravuno to your authenticator app</p>
              <a data-open-authenticator href={setup.uri} className="block w-full py-3 rounded-xl text-sm font-semibold text-center border mb-3" style={{ borderColor: gold, color: gold }}>Open my authenticator app</a>
              <p className="text-xs mb-2" style={{ color: muted }}>If nothing opens, add this setup key by hand:</p>
              <div className="flex items-center gap-2 mb-2">
                <code data-setup-key className="flex-1 text-xs p-2 rounded-lg" style={{ background: bg, color: ink, wordBreak: "break-all", userSelect: "all" }}>{setup.secret}</code>
                <button onClick={copyKey} className="text-xs font-semibold px-3 py-2" style={{ color: gold }}>{copied ? "Copied" : "Copy"}</button>
              </div>
              <p className="text-xs mb-3" style={{ color: ink }}>Save this key somewhere private. It's how you get your codes back if you lose this phone, and it won't be shown again.</p>
              <details className="mb-5"><summary className="text-xs py-1" style={{ color: muted }}>Setting up on another device? Show the QR code</summary>
                <img src={setup.qr} alt="QR code for your authenticator app" className="mt-2 mx-auto rounded-lg" style={{ width: 180, height: 180, background: "#fff", padding: 8 }} /></details>
              <p className="text-sm mb-3" style={{ color: ink }}>2. Type the 6 digits it shows</p>
              <CodeForm session={session} factorId={setup.id} button="Turn on 2-step login"
                onDone={(next) => { onSession(next); setFactor({ id: setup.id }); setSetup(null); setNote("2-step login is on. You'll need a code each time you sign in."); }} />
            </>
          )}

          {factor && !turningOff && (
            <>
              {!note && <p className="text-sm mb-4" style={{ color: ink }}>On. You need a code each time you sign in.</p>}
              <button onClick={() => { setTurningOff(true); setNote(""); }} className="text-sm py-2" style={{ color: muted }}>Turn off</button>
            </>
          )}
          {factor && turningOff && (
            <>
              <p className="text-sm mb-3" style={{ color: muted }}>Enter a code to turn it off.</p>
              <CodeForm session={session} factorId={factor.id} button="Turn off 2-step login"
                onDone={async (next) => { onSession(next); await mfaRequest(`/factors/${factor.id}`, "DELETE", next); setFactor(null); setTurningOff(false); setNote("2-step login is off."); }} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
