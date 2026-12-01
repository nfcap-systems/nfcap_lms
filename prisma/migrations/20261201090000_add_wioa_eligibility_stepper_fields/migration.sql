-- Coordinator eligibility stepper redesign: 4 new nullable String fields on WioaCase
-- (orientationOutcome, calJobsAccountId, eligibilityDeterminationNotes, closureReason).
-- See prisma/schema.prisma's WioaCase model comments for what each one gates.
ALTER TABLE "WioaCase" ADD COLUMN     "calJobsAccountId" TEXT,
ADD COLUMN     "closureReason" TEXT,
ADD COLUMN     "eligibilityDeterminationNotes" TEXT,
ADD COLUMN     "orientationOutcome" TEXT;
