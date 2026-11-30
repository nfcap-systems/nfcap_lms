-- Q9c/Q9e (docs/plans/wioa-spec-alignment-kickoff.md #9).
-- AlterTable
ALTER TABLE "WioaCase" ADD COLUMN     "etplInterestDeclaredAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WioaDocumentRequirement" ADD COLUMN     "adHoc" BOOLEAN NOT NULL DEFAULT false;
