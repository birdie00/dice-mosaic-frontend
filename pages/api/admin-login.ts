import type { NextApiRequest, NextApiResponse } from "next";
import { adminConfigured, clearAdminCookie, isAdmin, passwordMatches, setAdminCookie } from "@/lib/adminAuth";

// GET    -> { authed }          is this browser signed in?
// POST   { password } -> sign in (sets the HttpOnly cookie)
// DELETE -> sign out
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    return res.status(200).json({ authed: isAdmin(req) });
  }

  if (req.method === "DELETE") {
    clearAdminCookie(res);
    return res.status(200).json({ ok: true });
  }

  if (req.method === "POST") {
    if (!adminConfigured()) {
      return res.status(500).json({ error: "ADMIN_PASSWORD is not set on the server (8+ characters)." });
    }
    if (passwordMatches(req.body?.password)) {
      setAdminCookie(res);
      return res.status(200).json({ ok: true });
    }
    await new Promise((r) => setTimeout(r, 1000)); // slow down guessing
    return res.status(401).json({ error: "Incorrect password" });
  }

  res.setHeader("Allow", "GET, POST, DELETE");
  return res.status(405).end();
}
