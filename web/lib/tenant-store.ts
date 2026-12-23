import { create } from "zustand";
import { z } from "zod";
import { ApiError, NETWORK_MESSAGE } from "./api";

/**
 * Which shop (tenant) this browser is on, as the web server says (GET /tenant). In single-tenant deployments
 * `multi` is false and the login page shows no shop field. The shop lives in an httpOnly cookie set by
 * POST /tenant; the page only learns its code and name.
 */
const tenantSchema = z.object({ code: z.string(), name: z.string(), expiresAt: z.string().nullable().optional(), expired: z.boolean().optional() });
const statusSchema = z.object({ multi: z.boolean(), tenant: tenantSchema.nullable() });
const selectSchema = z.object({ tenant: tenantSchema });

export type TenantInfo = z.infer<typeof tenantSchema>;

/** The last shop code typed on this device, so it is prefilled next time (not secret: a password is still needed). */
export const LAST_TENANT_KEY = "loan_tenant_code";

interface TenantState {
  status: "loading" | "ready" | "error";
  multi: boolean;
  tenant: TenantInfo | null;
  load: () => Promise<void>;
  /** Remembers `code` as this browser's shop (the cookie) and returns the shop; throws an ApiError when unknown. */
  select: (code: string) => Promise<TenantInfo>;
}

async function call<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ApiError(0, "NETWORK", NETWORK_MESSAGE);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* no body */
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    throw new ApiError(res.status, typeof err?.code === "string" ? err.code : "ERROR", typeof err?.message === "string" ? err.message : "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError(res.status, "BAD_RESPONSE", "ข้อมูลที่ได้จากเซิร์ฟเวอร์ไม่ถูกต้อง");
  return parsed.data;
}

export const useTenant = create<TenantState>((set) => ({
  status: "loading",
  multi: false,
  tenant: null,

  async load() {
    try {
      const { multi, tenant } = await call("/tenant", statusSchema);
      set({ status: "ready", multi, tenant });
    } catch {
      // Guessing "single tenant" would hide the shop field and make login impossible: say so and let the user retry.
      // What is already known stays.
      set((s) => (s.status === "ready" ? s : { status: "error" }));
    }
  },

  async select(code) {
    const { tenant } = await call("/tenant", selectSchema, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    set({ status: "ready", multi: true, tenant });
    try {
      localStorage.setItem(LAST_TENANT_KEY, tenant.code);
    } catch {
      /* private mode: nothing remembered */
    }
    return tenant;
  },
}));

/** How many days of rent are left (0 = ends today), or null when there is no end date. */
export function daysLeft(tenant: Pick<TenantInfo, "expiresAt"> | null, today: string): number | null {
  if (!tenant?.expiresAt) return null;
  const ms = Date.parse(`${tenant.expiresAt}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** The code to prefill on the login page: the shop already chosen, else the last one typed here. */
export function rememberedTenantCode(current: TenantInfo | null): string {
  if (current) return current.code;
  try {
    return localStorage.getItem(LAST_TENANT_KEY) ?? "";
  } catch {
    return "";
  }
}
