"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BrandMark } from "@/components/AppShell";
import { Gate } from "@/components/Gate";
import { Alert, Button, Card, PasswordField, TextField } from "@/components/ui";
import { destinationFor } from "@/lib/access";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session-store";
import { rememberedTenantCode, useTenant } from "@/lib/tenant-store";
import { EXPIRED_MESSAGE } from "@/lib/tenants";

export default function LoginPage() {
  return (
    <Gate need="anonymous">
      <LoginForm />
    </Gate>
  );
}

function LoginForm() {
  const router = useRouter();
  const login = useSession((s) => s.login);
  const tenants = useTenant();
  // multi-tenant deployments ask for the shop first; the code is prefilled from the last visit on this device
  const [tenantCode, setTenantCode] = useState(() => rememberedTenantCode(tenants.tenant));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // the shop this browser is on, as long as the typed code is still that shop's
  const chosen = tenants.tenant && tenants.tenant.code === tenantCode.trim().toLowerCase() ? tenants.tenant : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const code = tenantCode.trim().toLowerCase();
    if (tenants.multi && code === "") {
      setError("กรุณากรอกรหัสร้าน");
      return;
    }
    if (username.trim() === "" || password === "") {
      setError("กรุณากรอกชื่อผู้ใช้และรหัสผ่าน");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // the shop is chosen first (an httpOnly cookie); from here on /api goes to that shop's server
      if (tenants.multi) await tenants.select(code);
      const user = await login(username.trim(), password);
      // always the page this user belongs to: there is no "return to" address to abuse
      router.replace(destinationFor(user));
    } catch (err) {
      setPassword("");
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md animate-rise flex-col justify-center gap-6 p-4">
      <div className="flex flex-col items-center text-center">
        <BrandMark className="h-16 w-16 text-3xl" />
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-teal-900">ระบบขอยืมเงิน</h1>
        <p className="mt-1 text-slate-600">{chosen ? `เข้าสู่ระบบ · ${chosen.name}` : "เข้าสู่ระบบ"}</p>
      </div>
      {chosen?.expired && <Alert kind="error">{EXPIRED_MESSAGE}</Alert>}
      <Card>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          {error && <Alert kind="error">{error}</Alert>}
          {tenants.multi && (
            <TextField
              label="รหัสร้าน"
              name="tenant"
              hint="รหัสที่ได้รับจากผู้ให้บริการ (ตัวอักษรอังกฤษตัวเล็ก ตัวเลข และขีดกลาง)"
              autoComplete="organization"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={tenantCode}
              onChange={(e) => setTenantCode(e.target.value)}
            />
          )}
          <TextField
            label="ชื่อผู้ใช้"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <PasswordField
            label="รหัสผ่าน"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ"}
          </Button>
          <p className="text-center text-sm text-slate-600">ลืมรหัสผ่าน? กรุณาติดต่อผู้ดูแลระบบเพื่อขอรีเซ็ตรหัสผ่าน</p>
        </form>
      </Card>
    </main>
  );
}
