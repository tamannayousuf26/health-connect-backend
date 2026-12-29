-- One doctor can have only one live appointment per start time.
-- It is a filtered index, so a cancelled slot can be booked again.
-- Written by hand because prisma can not generate a filtered index here.
CREATE UNIQUE INDEX "uq_active_slot"
  ON "appointments" ("doctor_id", "scheduled_start")
  WHERE "status" NOT IN ('cancelled', 'no_show', 'needs_reschedule');
