// lib/adminAuth.ts
// Server-only admin sign-in. The password lives in the ADMIN_PASSWORD environment variable
// (Vercel project settings + .env.local), never in code that ships to the browser.
// A signed, HttpOnly cookie proves a browser has signed in; it lasts 12 hours.
// Changing ADMIN_PASSWORD signs everyone out, because the cookie is signed with it.
import crypto from "crypto";
import type { NextApiResponse } from "next";

const COOKIE = "pipcasso_admin";
const MAX_AGE_S = 60 * 60 * 12;

function secret(): string | null {
  const p = process.env.ADMIN_PASSWORD;
  return p && p.length >= 8 ? p : null;
}

export function adminConfigured(): boolean {
  return secret() !== null;
}

function sign(exp: number, key: string): string {
  return crypto.createHmac("sha256", key).update(`pipcasso-admin:${exp}`).digest("base64url");
}

function sameText(a: string, b: string): boolean {
  // Hash first so both sides are the same length, then compare in constant time.
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function passwordMatches(input: unknown): boolean {
  const key = secret();
  if (!key || typeof input !== "string") return false;
  return sameText(input, key);
}

function cookieFlags(maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

export function setAdminCookie(res: NextApiResponse): void {
  const key = secret();
  if (!key) return;
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE_S;
  res.setHeader("Set-Cookie", `${COOKIE}=${exp}.${sign(exp, key)}; ${cookieFlags(MAX_AGE_S)}`);
}

export function clearAdminCookie(res: NextApiResponse): void {
  res.setHeader("Set-Cookie", `${COOKIE}=; ${cookieFlags(0)}`);
}

// Works for API routes (NextApiRequest) and getServerSideProps (ctx.req) — both have .cookies.
export function isAdmin(req: { cookies?: Partial<Record<string, string>> }): boolean {
  const key = secret();
  const raw = req.cookies?.[COOKIE];
  if (!key || !raw) return false;
  const [expText, sig] = raw.split(".");
  const exp = Number(expText);
  if (!exp || !sig || exp < Math.floor(Date.now() / 1000)) return false;
  return sameText(sig, sign(exp, key));
}
