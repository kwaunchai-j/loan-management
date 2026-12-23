import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import LoginPage from "@/app/login/page";
import { AppShell } from "@/components/AppShell";
import { Gate } from "@/components/Gate";
import { CalendarLink } from "@/components/calendar/CalendarLink";
import { apiFetch } from "@/lib/api";
import { useSession } from "@/lib/session-store";
import { useTenant } from "@/lib/tenant-store";
import { admin, apiError, borrowerUser, mockApi, routerMock } from "./mocks";

const anon = { "GET /auth/me": apiError(401, "UNAUTHENTICATED", "กรุณาเข้าสู่ระบบ") };
const shop = { code: "somchai", name: "ร้านสมชาย", expiresAt: null, expired: false };
const multi = (tenant: object | null) => ({ "GET /tenant": { body: { multi: true, tenant } } });
const expiredError = apiError(403, "TENANT_EXPIRED", "ร้านนี้หมดอายุการใช้งานแล้ว");

describe("login page, several shops", () => {
  it("has no shop field in a single-tenant app", async () => {
    mockApi(anon);
    render(<LoginPage />);
    expect(await screen.findByLabelText("ชื่อผู้ใช้")).toBeInTheDocument();
    expect(screen.queryByLabelText(/รหัสร้าน/)).not.toBeInTheDocument();
  });

  it("chooses the shop before logging in", async () => {
    let loggedIn = false;
    const calls = mockApi({
      ...multi(null),
      "GET /auth/me": () => (loggedIn ? { body: { user: borrowerUser } } : apiError(401, "UNAUTHENTICATED", "x")),
      "POST /tenant": { body: { tenant: shop } },
      "POST /auth/login": () => {
        loggedIn = true;
        return { body: { user: { id: "u2", username: "somchai", role: "BORROWER", mustChangePassword: false } } };
      },
    });
    render(<LoginPage />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/รหัสร้าน/), "SomChai");
    await user.type(screen.getByLabelText("ชื่อผู้ใช้"), "somchai");
    await user.type(screen.getByLabelText("รหัสผ่าน"), "a-test-password");
    await user.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/me"));
    const posted = calls.filter((c) => c.method === "POST").map((c) => c.path);
    expect(posted).toEqual(["/tenant", "/auth/login"]);
    expect(calls.find((c) => c.path === "/tenant" && c.method === "POST")!.body).toEqual({ code: "somchai" });
  });

  it("prefills the shop of this browser and shows its name", async () => {
    mockApi({ ...anon, ...multi(shop) });
    render(<LoginPage />);
    expect(await screen.findByLabelText(/รหัสร้าน/)).toHaveValue("somchai");
    expect(screen.getByText("เข้าสู่ระบบ · ร้านสมชาย")).toBeInTheDocument();
  });

  it("says why when the shop's rent has ended, and another shop can still be typed", async () => {
    mockApi({ "GET /auth/me": expiredError, ...multi({ ...shop, expiresAt: "2000-01-01", expired: true }) });
    render(<LoginPage />);
    expect(await screen.findByText(/หมดอายุการใช้งานแล้ว/)).toBeInTheDocument();
    const field = screen.getByLabelText(/รหัสร้าน/);
    const user = userEvent.setup();
    await user.clear(field);
    await user.type(field, "somying");
    expect(screen.queryByText(/หมดอายุการใช้งานแล้ว/)).not.toBeInTheDocument();
  });

  it("offers a retry, not a form without the shop field, when the shop cannot be asked about", async () => {
    let up = false;
    mockApi({ ...anon, "GET /tenant": () => (up ? { body: { multi: true, tenant: null } } : apiError(500, "ERROR", "x")) });
    render(<LoginPage />);
    const retry = await screen.findByRole("button", { name: "ลองใหม่" });
    expect(screen.queryByLabelText("ชื่อผู้ใช้")).not.toBeInTheDocument();
    up = true;
    await userEvent.setup().click(retry);
    expect(await screen.findByLabelText(/รหัสร้าน/)).toBeInTheDocument();
  });
});

describe("a logged-in page", () => {
  const page = (
    <Gate need="admin">
      <AppShell>
        <CalendarLink />
      </AppShell>
    </Gate>
  );
  const adminMe = { "GET /auth/me": { body: { user: admin } } };
  const feed = { "GET /admin/calendar/feed-link": { body: { path: "/calendar/feed/tok.ics" } } };

  it("opened directly still knows the shop: its name, and a calendar link that names it", async () => {
    mockApi({ ...adminMe, ...feed, ...multi(shop) });
    render(page);
    expect(await screen.findByText("ร้านสมชาย")).toBeInTheDocument();
    expect(((await screen.findByLabelText("ลิงก์ปฏิทิน")) as HTMLInputElement).value).toContain("/api/t/somchai/calendar/feed/tok.ics");
    expect(screen.queryByText(/ใช้งานได้ถึง/)).not.toBeInTheDocument();
  });

  it("tells the admin when the rent ends", async () => {
    mockApi({ ...adminMe, ...feed, ...multi({ ...shop, expiresAt: "2999-12-31" }) });
    render(page);
    expect(await screen.findByText(/ใช้งานได้ถึง .*เหลืออีก \d+ วัน/)).toBeInTheDocument();
  });

  it("does not tell a borrower about the rent", async () => {
    mockApi({ "GET /auth/me": { body: { user: borrowerUser } }, ...multi({ ...shop, expiresAt: "2999-12-31" }) });
    render(
      <Gate need="borrower">
        <AppShell>
          <p>เนื้อหา</p>
        </AppShell>
      </Gate>,
    );
    expect(await screen.findByText("ร้านสมชาย")).toBeInTheDocument();
    expect(screen.queryByText(/ใช้งานได้ถึง/)).not.toBeInTheDocument();
  });

  it("goes back to anonymous when the rent ends while logged in", async () => {
    useSession.setState({ status: "authenticated", user: borrowerUser });
    mockApi({ "GET /me/contracts": expiredError, ...multi({ ...shop, expired: true }) });
    await apiFetch("/me/contracts").catch(() => undefined);
    expect(useSession.getState().status).toBe("anonymous");
    await waitFor(() => expect(useTenant.getState().tenant?.expired).toBe(true));
  });
});
