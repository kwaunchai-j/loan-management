import { NextResponse, type NextRequest } from "next/server";
import {
  EXPIRED_MESSAGE,
  isTenantActive,
  loadTenants,
  normalizeTenantCode,
  SESSION_COOKIE,
  TENANT_COOKIE,
  TENANT_COOKIE_MAX_AGE,
  type Tenant,
} from "@/lib/tenants";

/**
 * Which shop this browser uses (multi-tenant mode, see lib/tenants.ts).
 *
 *   GET  /tenant          -> { multi, tenant: { code, name } | null }
 *   POST /tenant {code}   -> remembers the shop in an httpOnly cookie and answers { tenant }. Changing the shop
 *                            also drops the API session cookie: it was issued by the other shop's API.
 *
 * Only the code and the display name ever leave the server; the API addresses stay in TENANTS.
 */
export const dynamic = "force-dynamic";

function publicView(tenant: Tenant) {
  return { code: tenant.code, name: tenant.name, expiresAt: tenant.expiresAt ?? null, expired: !isTenantActive(tenant) };
}

export function GET(request: NextRequest) {
  const register = loadTenants();
  if (!register) return NextResponse.json({ multi: false, tenant: null });
  const code = normalizeTenantCode(request.cookies.get(TENANT_COOKIE)?.value);
  const tenant = code ? register.get(code) : undefined;
  return NextResponse.json({ multi: true, tenant: tenant ? publicView(tenant) : null });
}

export async function POST(request: NextRequest) {
  const register = loadTenants();
  if (!register) {
    return NextResponse.json({ error: { code: "SINGLE_TENANT", message: "ระบบนี้ไม่ได้แยกร้าน" } }, { status: 400 });
  }
  // a cross-site <form> cannot send this content type, and a cross-site fetch that does is stopped by the preflight
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "คำขอไม่ถูกต้อง" } }, { status: 415 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const code = normalizeTenantCode((body as { code?: unknown } | null)?.code);
  const tenant = code ? register.get(code) : undefined;
  if (!tenant) {
    return NextResponse.json({ error: { code: "TENANT_NOT_FOUND", message: "ไม่พบรหัสร้านนี้ กรุณาตรวจสอบอีกครั้ง" } }, { status: 404 });
  }
  if (!isTenantActive(tenant)) {
    return NextResponse.json({ error: { code: "TENANT_EXPIRED", message: EXPIRED_MESSAGE } }, { status: 403 });
  }

  const secure = request.nextUrl.protocol === "https:";
  const res = NextResponse.json({ tenant: publicView(tenant) });
  const previous = request.cookies.get(TENANT_COOKIE)?.value;
  if (previous !== tenant.code) {
    res.cookies.set({ name: TENANT_COOKIE, value: tenant.code, httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: TENANT_COOKIE_MAX_AGE });
    // a session from another shop's API is worthless here (and a stale one would only earn a 401)
    res.cookies.set({ name: SESSION_COOKIE, value: "", httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 0 });
  }
  return res;
}
