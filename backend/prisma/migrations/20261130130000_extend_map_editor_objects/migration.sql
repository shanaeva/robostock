CREATE TYPE "PlatformKind" AS ENUM ('receiving', 'shipping');

ALTER TABLE "obstacles" ADD COLUMN "quarterTurns" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "obstacles" ADD CONSTRAINT "obstacles_rotation_check" CHECK ("quarterTurns" BETWEEN 0 AND 3);

CREATE TABLE "platforms" (
    "id" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "kind" "PlatformKind" NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "quarterTurns" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platforms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platforms_coordinates_check" CHECK ("x" >= 0 AND "y" >= 0),
    CONSTRAINT "platforms_rotation_check" CHECK ("quarterTurns" BETWEEN 0 AND 3),
    CONSTRAINT "platforms_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "platforms_warehouseId_x_y_key" UNIQUE ("warehouseId", "x", "y") DEFERRABLE INITIALLY IMMEDIATE
);

-- Prisma cannot express deferrability. Group moves defer these constraints
-- while objects exchange cells, then check them before continuing the batch.
DROP INDEX "obstacles_warehouseId_x_y_key";
ALTER TABLE "obstacles" ADD CONSTRAINT "obstacles_warehouseId_x_y_key"
    UNIQUE ("warehouseId", "x", "y") DEFERRABLE INITIALLY IMMEDIATE;
DROP INDEX "stations_warehouseId_x_y_key";
ALTER TABLE "stations" ADD CONSTRAINT "stations_warehouseId_x_y_key"
    UNIQUE ("warehouseId", "x", "y") DEFERRABLE INITIALLY IMMEDIATE;
DROP INDEX "robots_warehouseId_x_y_key";
ALTER TABLE "robots" ADD CONSTRAINT "robots_warehouseId_x_y_key"
    UNIQUE ("warehouseId", "x", "y") DEFERRABLE INITIALLY IMMEDIATE;
