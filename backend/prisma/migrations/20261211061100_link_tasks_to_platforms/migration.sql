ALTER TABLE "transport_tasks" ADD COLUMN     "dropoffPlatformId" UUID,
ADD COLUMN     "pickupPlatformId" UUID;

CREATE UNIQUE INDEX "platforms_id_warehouseId_key" ON "platforms"("id", "warehouseId");

CREATE INDEX "transport_tasks_pickupPlatformId_idx" ON "transport_tasks"("pickupPlatformId");

CREATE INDEX "transport_tasks_dropoffPlatformId_idx" ON "transport_tasks"("dropoffPlatformId");

ALTER TABLE "transport_tasks" ADD CONSTRAINT "transport_tasks_pickupPlatformId_warehouseId_fkey" FOREIGN KEY ("pickupPlatformId", "warehouseId") REFERENCES "platforms"("id", "warehouseId") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "transport_tasks" ADD CONSTRAINT "transport_tasks_dropoffPlatformId_warehouseId_fkey" FOREIGN KEY ("dropoffPlatformId", "warehouseId") REFERENCES "platforms"("id", "warehouseId") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "transport_tasks"
    ADD CONSTRAINT "transport_tasks_platforms_check" CHECK (("pickupPlatformId" IS NULL) = ("dropoffPlatformId" IS NULL));
