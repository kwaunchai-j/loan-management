import { Router } from "express";
import { z } from "zod";
import type { Db } from "../db.js";
import { asyncHandler, sendError } from "../http.js";
import { writeAuditLog } from "../lib/audit.js";
import type { AuthMiddleware } from "./middleware.js";

/**
 * Version label of the PDPA terms a borrower accepts (stored in Borrower.pdpaVersion).
 * The wording of the terms is shown by the web app; bump this only when the wording changes.
 * Access is gated on having accepted THIS version (DES-002, CR-11): after a bump every borrower
 * must accept again before using anything.
 */
export const PDPA_VERSION = "3";

export function hasAcceptedCurrentTerms(b: { pdpaAcceptedAt: Date | null; pdpaVersion: string | null }): boolean {
  return b.pdpaAcceptedAt !== null && b.pdpaVersion === PDPA_VERSION;
}

const acceptBody = z.object({ version: z.string().min(1).max(32) });

export function createPdpaRouter(deps: { prisma: Db; auth: AuthMiddleware }): Router {
  const router = Router();

  async function status(borrowerId: string) {
    const b = await deps.prisma.borrower.findUniqueOrThrow({
      where: { id: borrowerId },
      select: { pdpaAcceptedAt: true, pdpaVersion: true },
    });
    return {
      currentVersion: PDPA_VERSION,
      accepted: hasAcceptedCurrentTerms(b),
      acceptedAt: b.pdpaAcceptedAt,
      acceptedVersion: b.pdpaVersion,
    };
  }

  router.get(
    "/",
    deps.auth.authorizeBorrowerForPdpa,
    asyncHandler(async (req, res) => {
      res.status(200).json(await status(req.user!.borrowerId!));
    }),
  );

  router.post(
    "/accept",
    deps.auth.authorizeBorrowerForPdpa,
    asyncHandler(async (req, res) => {
      const body = acceptBody.safeParse(req.body);
      if (!body.success) {
        return sendError(res, 400, "VALIDATION_ERROR", "กรุณาระบุเวอร์ชันของเงื่อนไขที่ยอมรับ");
      }
      if (body.data.version !== PDPA_VERSION) {
        return sendError(
          res,
          400,
          "PDPA_VERSION_MISMATCH",
          "เงื่อนไขมีการเปลี่ยนแปลง กรุณาโหลดหน้าใหม่แล้วอ่านเงื่อนไขล่าสุด",
        );
      }
      const borrowerId = req.user!.borrowerId!;
      await deps.prisma.$transaction(async (tx) => {
        const before = await tx.borrower.findUniqueOrThrow({
          where: { id: borrowerId },
          select: { pdpaAcceptedAt: true, pdpaVersion: true },
        });
        const after = { pdpaAcceptedAt: new Date(), pdpaVersion: PDPA_VERSION };
        // Only the first acceptance of a version writes, so its recorded time is never overwritten (and is race-safe).
        const { count } = await tx.borrower.updateMany({
          where: {
            id: borrowerId,
            OR: [{ pdpaAcceptedAt: null }, { pdpaVersion: null }, { pdpaVersion: { not: PDPA_VERSION } }],
          },
          data: after,
        });
        if (count === 0) return;
        // The row keeps only the latest acceptance; the earlier ones live on here.
        await writeAuditLog(tx, {
          actorId: req.user!.id,
          action: "pdpa.accept",
          entityType: "Borrower",
          entityId: borrowerId,
          before: before.pdpaAcceptedAt ? before : undefined,
          after,
        });
      });
      res.status(200).json(await status(borrowerId));
    }),
  );

  return router;
}
