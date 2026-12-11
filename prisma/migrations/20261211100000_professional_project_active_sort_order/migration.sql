ALTER TABLE "professional_projects" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "professional_projects" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- Keep the current visible order (newest first) for existing projects.
UPDATE "professional_projects" p
SET "sortOrder" = ranked.rn - 1
FROM (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY "professionalId" ORDER BY "createdAt" DESC) AS rn
  FROM "professional_projects"
  WHERE "deletedAt" IS NULL
) ranked
WHERE p.id = ranked.id;

CREATE INDEX "professional_projects_professionalId_deletedAt_sortOrder_idx"
  ON "professional_projects"("professionalId", "deletedAt", "sortOrder");
