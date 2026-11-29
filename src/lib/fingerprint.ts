import type { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

// Hashed login fingerprints so staff can link alt accounts. Raw IPs and device ids never
// leave the server: both are HMAC'd with a server secret before they reach the database.
const DEVICE = "kz_dev";
const SEEN = "kz_fp";
const YEAR = 60 * 60 * 24 * 365;

async function hmac(value: string) {
  const secret = process.env.FINGERPRINT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(value));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// "Chrome · Windows": enough for staff to tell devices apart
export function deviceLabel(ua: string) {
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Other";
  return `${browser} · ${os}`;
}

// Records at most every 12 hours per browser and account; switching accounts records again.
export async function recordFingerprint(request: NextRequest, response: NextResponse, supabase: SupabaseClient, userId: string) {
  if (request.cookies.get(SEEN)?.value === userId) return;
  let device = request.cookies.get(DEVICE)?.value;
  if (!device || !/^[0-9a-f-]{36}$/.test(device)) {
    device = crypto.randomUUID();
    response.cookies.set(DEVICE, device, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 2 * YEAR });
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip");
  const [ipHash, deviceHash] = await Promise.all([ip ? hmac(`ip:${ip}`) : null, hmac(`dev:${device}`)]);
  const { error } = await supabase.rpc("record_fingerprint", {
    p_ip: ipHash,
    p_device: deviceHash,
    p_label: deviceLabel(request.headers.get("user-agent") ?? ""),
  });
  // a failed write retries an hour later instead of on every navigation
  response.cookies.set(SEEN, userId, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: error ? 60 * 60 : 60 * 60 * 12 });
}
