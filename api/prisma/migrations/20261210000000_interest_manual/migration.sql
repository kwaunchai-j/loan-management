-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "interestManual" BOOLEAN NOT NULL DEFAULT false;

-- An imported contract carries the interest from the file and has no rate to recompute it from: it is manual.
UPDATE "Contract" SET "interestManual" = true WHERE "isImported" = true;
