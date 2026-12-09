import {
  checkAccessCode, checkPassword, clearCookie, getUser, hashPassword, normEmail, readSession,
  saveUser, sessionCookie, signSession, validEmail,
} from "@/lib/auth";

// Admin auth: GET = who am I; POST { action: "login" | "signup" | "reset" | "logout", ... }
export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => Response.json({ error }, { status });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function GET(req: Request) {
  const s = readSession(req);
  return Response.json({ user: s ? { email: s.e, name: s.n } : null }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return bad("Bad request");
  const action = String(body.action || "");

  if (action === "logout") return Response.json({ ok: true }, { headers: { "set-cookie": clearCookie() } });

  const email = normEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!validEmail(email)) return bad("Enter a valid email address.");

  if (action === "login") {
    const u = await getUser(email);
    if (!u || !checkPassword(password, u)) {
      await sleep(600);
      return bad("Email or password is incorrect.", 401);
    }
    const { token, maxAge } = signSession(u, body.remember === false ? 1 : 14);
    return Response.json({ user: { email: u.email, name: u.name } }, { headers: { "set-cookie": sessionCookie(token, maxAge) } });
  }

  if (password.length < 8) return bad("Password must be at least 8 characters.");
  if (!checkAccessCode(body.code)) {
    await sleep(600);
    return bad("Access code is not correct.", 403);
  }

  if (action === "signup") {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : "";
    if (name.length < 2) return bad("Enter your name.");
    if (await getUser(email)) return bad("An account with this email already exists. Sign in or reset your password.", 409);
    const u = await saveUser({ email, name, ...hashPassword(password) });
    const { token, maxAge } = signSession(u);
    return Response.json({ user: { email: u.email, name: u.name } }, { headers: { "set-cookie": sessionCookie(token, maxAge) } });
  }

  if (action === "reset") {
    const u = await getUser(email);
    if (!u) return bad("No account found with this email.", 404);
    const nu = await saveUser({ email, name: u.name, ...hashPassword(password) });
    const { token, maxAge } = signSession(nu);
    return Response.json({ user: { email: nu.email, name: nu.name } }, { headers: { "set-cookie": sessionCookie(token, maxAge) } });
  }

  return bad("Unknown action");
}
