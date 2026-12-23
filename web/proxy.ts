import { NextResponse, type NextRequest } from "next/server";
import { loadTenants, routeApi, TENANT_COOKIE } from "@/lib/tenants";

/**
 * Multi-tenant forwarding (see lib/tenants.ts). With TENANTS set, every /api/... request is sent to the API of
 * the shop this browser chose on the login page (the httpOnly cookie); without a chosen shop the request is
 * refused with 401, which the pages treat as "not logged in". Without TENANTS nothing happens here and
 * next.config.mjs forwards /api to the single API_URL as before.
 */
export function proxy(request: NextRequest) {
  const register = loadTenants();
  if (!register) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  const route = routeApi(register, pathname, search, request.cookies.get(TENANT_COOKIE)?.value);
  if (route.kind === "reject") {
    return NextResponse.json({ error: { code: route.code, message: route.message } }, { status: route.status });
  }
  return NextResponse.rewrite(new URL(route.url));
}

export const config = {
  matcher: "/api/:path*",
};
