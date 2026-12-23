import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Role } from "@prisma/client";
import type { Db } from "../db.js";
import { SESSION_COOKIE, parseCookies } from "../lib/cookie.js";
import { passwordVersion, verifySession } from "../lib/session.js";
import { asyncHandler, sendError } from "../http.js";
import { isProfileComplete } from "../lib/borrower-fields.js";
import { hasAcceptedCurrentTerms } from "./pdpa.js";

/** lib:authz — the authenticated principal, always reloaded from the database. */
export interface AuthUser {
  id: string;
  username: string;
  role: Role;
  mustChangePassword: boolean;
  /** Set for BORROWER accounts; borrower-facing endpoints must filter by this, never by client input. */
  borrowerId: string | null;
  /** BORROWER only: has accepted the CURRENT version of the PDPA terms (always false for ADMIN). */
  pdpaAccepted: boolean;
  /**
   * BORROWER only: real name confirmed, national ID number, ID-card photo, phone, bank and account number are all in
   * (CR-5/CR-6/CR-8). While false the borrower may use nothing but their profile page, so the lender always knows who
   * they are and is never without a way to reach them or to pay them.
   */
  profileComplete: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export interface AuthMiddleware {
  /** Valid session required; allowed even while `mustChangePassword` (me, change-password). */
  authenticate: RequestHandler;
  /** Valid session, password already changed, and one of `roles`. Use this on every business route. */
  authorize: (...roles: Role[]) => RequestHandler;
  /**
   * Guard for EVERY borrower-facing endpoint (DES-002): a BORROWER with a borrower profile who has
   * accepted the current PDPA terms AND filled in phone, bank and account number. Others get 403
   * (PDPA_REQUIRED until accepted, then PROFILE_REQUIRED until the details are in).
   */
  authorizeBorrower: RequestHandler;
  /** Like `authorizeBorrower` but without the details check: only for the profile page's own endpoints (CR-6). */
  authorizeBorrowerForProfile: RequestHandler;
  /** Same as `authorizeBorrower` but without the PDPA check — only for the PDPA endpoints themselves. */
  authorizeBorrowerForPdpa: RequestHandler;
}

export function createAuthMiddleware(deps: { prisma: Db; sessionSecret: string }): AuthMiddleware {
  const authenticate = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    const claims = token ? await verifySession(token, deps.sessionSecret) : null;
    const user = claims
      ? await deps.prisma.user.findUnique({
          where: { id: claims.userId },
          select: {
            id: true,
            username: true,
            role: true,
            isActive: true,
            mustChangePassword: true,
            passwordHash: true,
            borrower: {
              select: {
                id: true,
                pdpaAcceptedAt: true,
                pdpaVersion: true,
                phone: true,
                bankName: true,
                bankAccountNo: true,
                nationalId: true,
                idCardFileKey: true,
                realNameConfirmedAt: true,
              },
            },
          },
        })
      : null;
    if (!claims || !user || !user.isActive || passwordVersion(user.passwordHash) !== claims.passwordVersion) {
      return sendError(res, 401, "UNAUTHENTICATED", "กรุณาเข้าสู่ระบบ");
    }
    req.user = {
      id: user.id,
      username: user.username,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
      borrowerId: user.borrower?.id ?? null,
      pdpaAccepted: user.borrower ? hasAcceptedCurrentTerms(user.borrower) : false,
      profileComplete: user.borrower ? isProfileComplete(user.borrower) : false,
    };
    next();
  });

  const authorize =
    (...roles: Role[]): RequestHandler =>
    (req, res, next) => {
      authenticate(req, res, (err?: unknown) => {
        if (err) return next(err);
        const user = req.user;
        if (!user) return;
        if (user.mustChangePassword) {
          return sendError(res, 403, "PASSWORD_CHANGE_REQUIRED", "กรุณาเปลี่ยนรหัสผ่านก่อนใช้งาน");
        }
        if (!roles.includes(user.role)) {
          return sendError(res, 403, "FORBIDDEN", "คุณไม่มีสิทธิ์ใช้งานส่วนนี้");
        }
        next();
      });
    };

  const borrowerGuard =
    (requirePdpa: boolean, requireProfile: boolean): RequestHandler =>
    (req, res, next) => {
      authorize("BORROWER")(req, res, (err?: unknown) => {
        if (err) return next(err);
        const user = req.user!;
        if (!user.borrowerId) {
          return sendError(res, 403, "NO_BORROWER_PROFILE", "บัญชีนี้ยังไม่ได้ผูกกับข้อมูลผู้ยืม");
        }
        if (requirePdpa && !user.pdpaAccepted) {
          return sendError(
            res,
            403,
            "PDPA_REQUIRED",
            "กรุณายอมรับเงื่อนไขการเก็บข้อมูลส่วนบุคคลก่อนใช้งาน",
          );
        }
        if (requireProfile && !user.profileComplete) {
          return sendError(res, 403, "PROFILE_REQUIRED", "กรุณากรอกข้อมูลส่วนตัวให้ครบ (ชื่อจริง เลขบัตรประชาชน รูปบัตร เบอร์โทรศัพท์ ธนาคาร และเลขบัญชี) ก่อนใช้งาน");
        }
        next();
      });
    };

  return {
    authenticate,
    authorize,
    authorizeBorrower: borrowerGuard(true, true),
    authorizeBorrowerForProfile: borrowerGuard(true, false),
    authorizeBorrowerForPdpa: borrowerGuard(false, false),
  };
}
