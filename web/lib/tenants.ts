/**
 * The register of tenants (ร้าน): who rents this web app, and where THEIR API lives.
 *
 * Every tenant is a separate API deployment with its own database, file store, LINE channel and keys, so
 * nothing of one tenant can ever reach another. This web app is only the lobby: the user names their shop on
 * the login page, the shop is remembered in a cookie, and proxy.ts forwards every /api/... request to that
 * shop's API. Server side only: the register (TENANTS, a JSON object) is never sent to the browser.
 *
 *   TENANTS={"somchai":{"name":"ร้านสมชาย","apiUrl":"https://loan-api-somchai.vercel.app"}, ...}
 *
 * Without TENANTS the app runs as before (single tenant, /api forwarded to API_URL by next.config.mjs).
 */

export interface Tenant {
  /** The code the user types: lowercase letters, digits and dashes, 2–32 characters. */
  code: string;
  /** Shown on the login page and in the title bar. */
  name: string;
  /** Origin of this tenant's API, no trailing slash. */
  apiUrl: string;
  /**
   * Last day (YYYY-MM-DD, Thailand) the rent covers; the shop still works on that day and is refused from the next.
   * Absent = no end date. Renewing = changing this date and redeploying the web app.
   */
  expiresAt?: string;
}

export type TenantRegister = ReadonlyMap<string, Tenant>;

/** The cookie that remembers which shop this browser chose (httpOnly, set by app/tenant/route.ts). */
export const TENANT_COOKIE = "loan_tenant";
/** The API's session cookie (api/src/lib/cookie.ts): cleared when the shop changes, since it belongs to the other API. */
export const SESSION_COOKIE = "loan_session";
/** One year: the shop is a property of this device, not of a login. */
export const TENANT_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

export const TENANT_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,31}$/;

export function isTenantCode(value: unknown): value is string {
  return typeof value === "string" && TENANT_CODE_PATTERN.test(value);
}

/** Lower-cases and trims what the user typed; null when it can never be a code. */
export function normalizeTenantCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const code = input.trim().toLowerCase();
  return isTenantCode(code) ? code : null;
}

/**
 * Parses TENANTS. Returns null when it is not set (single-tenant mode) and throws on anything malformed, so a
 * typo in the register makes every /api request fail instead of sending people to the wrong API. It is read when a
 * request arrives, not at build time: check the site after changing it (MULTI-TENANT.md).
 */
export function parseTenants(json: string | undefined): TenantRegister | null {
  if (json === undefined || json.trim() === "") return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("TENANTS is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error('TENANTS must be a JSON object: {"code":{"name":"...","apiUrl":"https://..."}}');
  }
  const out = new Map<string, Tenant>();
  for (const [code, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isTenantCode(code)) {
      throw new Error(`TENANTS: "${code}" is not a valid tenant code (lowercase letters, digits and dashes, 2-32 characters)`);
    }
    if (typeof value !== "object" || value === null) throw new Error(`TENANTS.${code} must be an object`);
    const { name, apiUrl, expiresAt } = value as Record<string, unknown>;
    if (typeof name !== "string" || name.trim() === "") throw new Error(`TENANTS.${code}.name is required`);
    if (typeof apiUrl !== "string") throw new Error(`TENANTS.${code}.apiUrl is required`);
    const tenant: Tenant = { code, name: name.trim(), apiUrl: validateApiUrl(code, apiUrl) };
    if (expiresAt !== undefined) {
      if (typeof expiresAt !== "string" || !isDay(expiresAt)) throw new Error(`TENANTS.${code}.expiresAt must be YYYY-MM-DD`);
      tenant.expiresAt = expiresAt;
    }
    out.set(code, tenant);
  }
  if (out.size === 0) throw new Error("TENANTS has no tenants (unset it for single-tenant mode)");
  return out;
}

function validateApiUrl(code: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`TENANTS.${code}.apiUrl is not an absolute URL`);
  }
  const local = url.hostname === "localhost" || url.hostname.endsWith(".localhost") || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error(`TENANTS.${code}.apiUrl must use https (http only for localhost)`);
  }
  if (url.search !== "" || url.hash !== "" || url.username !== "" || url.password !== "") {
    throw new Error(`TENANTS.${code}.apiUrl must be a plain origin, optionally with a path`);
  }
  return url.toString().replace(/\/+$/, "");
}

function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Today's date in Thailand as YYYY-MM-DD (the rent is counted in Thai days, whatever the server's zone). */
export function todayInBangkok(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Whether the rent still covers `today` (YYYY-MM-DD). Days compare as strings in this format. */
export function isTenantActive(tenant: Pick<Tenant, "expiresAt">, today: string = todayInBangkok()): boolean {
  return tenant.expiresAt === undefined || today <= tenant.expiresAt;
}

export const EXPIRED_MESSAGE = "ร้านนี้หมดอายุการใช้งานแล้ว กรุณาติดต่อผู้ให้บริการเพื่อต่ออายุ";

let cached: { source: string | undefined; register: TenantRegister | null } | undefined;

/** The register from the environment, parsed once per process. */
export function loadTenants(env: NodeJS.ProcessEnv = process.env): TenantRegister | null {
  const source = env.TENANTS;
  if (!cached || cached.source !== source) cached = { source, register: parseTenants(source) };
  return cached.register;
}

/** Only the public part of the calendar feed may be reached by naming the tenant in the path (no cookie). */
const PUBLIC_PATH_PREFIX = "/calendar/";

export type ApiRoute =
  | { kind: "forward"; url: string }
  | { kind: "reject"; status: number; code: string; message: string };

/**
 * Where a request for `/api<rest>` goes, given the shop cookie.
 *
 *   /api/t/<code>/calendar/...  -> that tenant's API, /calendar/... (Google / iCloud fetch the feed with no cookie)
 *   /api/...  with a known cookie -> that tenant's API, /...
 *   anything else                 -> 401, which the web app treats like "not logged in" (back to the login page)
 *   a tenant whose rent has ended -> 403 TENANT_EXPIRED (nothing of it is reachable, the feed included)
 */
export function routeApi(
  register: TenantRegister,
  pathname: string,
  search: string,
  cookie: string | undefined,
  today: string = todayInBangkok(),
): ApiRoute {
  if (!pathname.startsWith("/api/")) return reject(404, "NOT_FOUND", "ไม่พบที่อยู่นี้");
  const rest = pathname.slice("/api".length);

  const named = /^\/t\/([^/]+)(\/.*)$/.exec(rest);
  if (named) {
    const [, code, path] = named;
    const tenant = isTenantCode(code) ? register.get(code) : undefined;
    if (!tenant || !path!.startsWith(PUBLIC_PATH_PREFIX)) return reject(404, "NOT_FOUND", "ไม่พบที่อยู่นี้");
    if (!isTenantActive(tenant, today)) return reject(403, "TENANT_EXPIRED", EXPIRED_MESSAGE);
    return { kind: "forward", url: `${tenant.apiUrl}${path}${search}` };
  }

  const tenant = isTenantCode(cookie) ? register.get(cookie) : undefined;
  if (!tenant) return reject(401, "UNAUTHENTICATED", "กรุณาเลือกร้านและเข้าสู่ระบบ");
  if (!isTenantActive(tenant, today)) return reject(403, "TENANT_EXPIRED", EXPIRED_MESSAGE);
  return { kind: "forward", url: `${tenant.apiUrl}${rest}${search}` };
}

function reject(status: number, code: string, message: string): ApiRoute {
  return { kind: "reject", status, code, message };
}
