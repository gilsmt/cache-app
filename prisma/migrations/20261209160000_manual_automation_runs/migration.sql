BEGIN;
ALTER TABLE "automation_run" ADD COLUMN "trigger" "AutomationTrigger" NOT NULL DEFAULT 'schedule';
CREATE UNIQUE INDEX "automation_run_scheduled_slot_key" ON "automation_run" ("automationId", "scheduledForUtc") WHERE "trigger" = 'schedule';
DROP INDEX "automation_run_automationId_scheduledForUtc_key";
COMMIT;
