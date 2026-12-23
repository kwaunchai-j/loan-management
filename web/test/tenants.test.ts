// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/tenant/route";
import { proxy } from "@/proxy";
import { isTenantActive, normalizeTenantCode, parseTenants, routeApi, todayInBangkok } from "@/lib/tenants";

const REGISTER = JSON.stringify({
  somchai: { name: "ร้านสมชาย", apiUrl: "https://api-somchai.example.com/" },
  somying: { name: "ร้านสมหญิง", apiUrl: "https://api-somying.example.com", expiresAt: "2999-12-31" },
  closed: { name: "ร้านปิด", apiUrl: "https://api-closed.example.com", expiresAt: "2000-01-01" },
});
const register = parseTenants(REGISTER)!;

afterEach(() => vi.unstubAllEnvs());

describe("the register of shops", () => {
  it("is off when TENANTS is not set", () => {
    expect(parseTenants(undefined)).toBeNull();
    expect(parseTenants("  ")).toBeNull();
  });

  it("drops the trailing slash of an API address", () => {
    expect(register.get("somchai")!.apiUrl).toBe("https://api-somchai.example.com");
  });

  it.each([
    ["not JSON", "{oops"],
    ["a list", "[]"],
    ["empty", "{}"],
    ["a bad code", '{"A B":{"name":"x","apiUrl":"https://a.example.com"}}'],
    ["no name", '{"shop":{"apiUrl":"https://a.example.com"}}'],
    ["plain http", '{"shop":{"name":"x","apiUrl":"http://a.example.com"}}'],
    ["a password in the address", '{"shop":{"name":"x","apiUrl":"https://u:p@a.example.com"}}'],
    ["an impossible date", '{"shop":{"name":"x","apiUrl":"https://a.example.com","expiresAt":"2026-02-30"}}'],
  ])("refuses %s", (_what, json) => {
    expect(() => parseTenants(json)).toThrow(/TENANTS/);
  });

  it("reads what the user types forgivingly, and nothing that is not a code", () => {
    expect(normalizeTenantCode("  SomChai ")).toBe("somchai");
    expect(normalizeTenantCode("../x")).toBeNull();
    expect(normalizeTenantCode(undefined)).toBeNull();
  });

  it("counts the rent in Thai days, the last day included", () => {
    expect(todayInBangkok(new Date("2026-12-31T17:00:00Z"))).toBe("2027-01-01");
    expect(isTenantActive({ expiresAt: "2026-12-31" }, "2026-12-31")).toBe(true);
    expect(isTenantActive({ expiresAt: "2026-12-31" }, "2027-01-01")).toBe(false);
  });
});

describe("where an /api request goes", () => {
  const go = (path: string, cookie?: string) => routeApi(register, path, "?a=1", cookie);

  it("goes to the chosen shop's API", () => {
    expect(go("/api/auth/me", "somchai")).toEqual({ kind: "forward", url: "https://api-somchai.example.com/auth/me?a=1" });
    expect(go("/api/auth/me", "somying")).toEqual({ kind: "forward", url: "https://api-somying.example.com/auth/me?a=1" });
  });

  it("goes nowhere without a known shop", () => {
    for (const cookie of [undefined, "nobody", "../somchai"]) {
      expect(go("/api/auth/me", cookie)).toMatchObject({ kind: "reject", status: 401, code: "UNAUTHENTICATED" });
    }
  });

  it("is closed for a shop whose rent ended, the calendar feed too", () => {
    expect(go("/api/auth/me", "closed")).toMatchObject({ status: 403, code: "TENANT_EXPIRED" });
    expect(go("/api/t/closed/calendar/feed/x.ics")).toMatchObject({ status: 403, code: "TENANT_EXPIRED" });
  });

  it("lets only the calendar feed be reached by naming the shop in the path", () => {
    expect(go("/api/t/somchai/calendar/feed/x.ics", "somying")).toEqual({
      kind: "forward",
      url: "https://api-somchai.example.com/calendar/feed/x.ics?a=1",
    });
    expect(go("/api/t/somchai/admin/borrowers")).toMatchObject({ status: 404 });
    expect(go("/api/t/nobody/calendar/feed/x.ics")).toMatchObject({ status: 404 });
  });
});

describe("proxy", () => {
  const request = (path: string, cookie?: string) =>
    new NextRequest(`https://web.example.com${path}`, { headers: cookie ? { cookie } : {} });

  it("leaves a single-tenant app alone", () => {
    vi.stubEnv("TENANTS", "");
    expect(proxy(request("/api/auth/me")).headers.get("x-middleware-next")).toBe("1");
  });

  it("forwards to the shop in the cookie", () => {
    vi.stubEnv("TENANTS", REGISTER);
    const res = proxy(request("/api/me/contracts?x=2", "loan_tenant=somchai"));
    expect(res.headers.get("x-middleware-rewrite")).toBe("https://api-somchai.example.com/me/contracts?x=2");
  });

  it("cannot be walked out of the public calendar with dot segments", async () => {
    vi.stubEnv("TENANTS", REGISTER);
    for (const path of ["/api/t/somchai/calendar/../admin/borrowers", "/api/t/somchai/calendar/%2e%2e/admin/borrowers"]) {
      const res = proxy(request(path));
      expect(res.headers.get("x-middleware-rewrite")).toBeNull();
      expect(res.status).toBe(404);
    }
  });
});

describe("GET and POST /tenant", () => {
  const url = "https://web.example.com/tenant";
  const post = (body: unknown, cookie = "", type = "application/json") =>
    POST(new NextRequest(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": type, cookie } }));

  it("says the app is single-tenant without TENANTS", async () => {
    vi.stubEnv("TENANTS", "");
    expect(await GET(new NextRequest(url)).json()).toEqual({ multi: false, tenant: null });
    expect((await post({ code: "somchai" })).status).toBe(400);
  });

  it("remembers the chosen shop and drops the other shop's session, without ever sending an API address", async () => {
    vi.stubEnv("TENANTS", REGISTER);
    const res = await post({ code: " SOMCHAI " }, "loan_tenant=somying; loan_session=abc");
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).toContain("ร้านสมชาย");
    expect(text).not.toContain("example.com");
    expect(res.cookies.get("loan_tenant")).toMatchObject({ value: "somchai", httpOnly: true, secure: true });
    expect(res.cookies.get("loan_session")).toMatchObject({ value: "", maxAge: 0 });
  });

  it("keeps the session when the same shop is chosen again", async () => {
    vi.stubEnv("TENANTS", REGISTER);
    const res = await post({ code: "somchai" }, "loan_tenant=somchai; loan_session=abc");
    expect(res.cookies.get("loan_session")).toBeUndefined();
  });

  it("refuses an unknown shop, an ended rent and anything but JSON", async () => {
    vi.stubEnv("TENANTS", REGISTER);
    expect((await post({ code: "nobody" })).status).toBe(404);
    expect((await post({ code: "closed" })).status).toBe(403);
    const form = await post({ code: "somchai" }, "", "text/plain");
    expect(form.status).toBe(415);
    expect(form.cookies.get("loan_tenant")).toBeUndefined();
  });

  it("tells that the shop in the cookie has expired", async () => {
    vi.stubEnv("TENANTS", REGISTER);
    const res = await GET(new NextRequest(url, { headers: { cookie: "loan_tenant=closed" } })).json();
    expect(res.tenant).toMatchObject({ code: "closed", expired: true });
  });
});
