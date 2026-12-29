CREATE TYPE "SimulationRunStatus" AS ENUM ('RUNNING', 'PAUSED', 'STOPPED');

CREATE TYPE "RobotPhase" AS ENUM ('IDLE', 'TO_PICKUP', 'LOADING', 'TO_DROPOFF', 'UNLOADING');

CREATE TYPE "RobotMode" AS ENUM ('ACTIVE', 'WAITING', 'FAULTY');

CREATE TYPE "RobotWaitReason" AS ENUM ('CELL_OCCUPIED', 'SWAP_CONFLICT', 'CYCLE_REJECTED', 'NO_PATH', 'FAULTY_ROBOT_BLOCKING', 'LOWER_PRIORITY');

CREATE TYPE "TransportTaskStatus" AS ENUM ('QUEUED', 'IN_PROGRESS', 'COMPLETED', 'ERROR');

CREATE TYPE "TaskAssignmentStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'CANCELLED');

CREATE TYPE "RouteAlgorithm" AS ENUM ('BFS', 'A_STAR', 'COOPERATIVE_A_STAR');

CREATE TYPE "RouteStatus" AS ENUM ('ACTIVE', 'REPLACED', 'COMPLETED');

CREATE TYPE "SimulationEventType" AS ENUM ('SIMULATION_STARTED', 'SIMULATION_PAUSED', 'SIMULATION_RESUMED', 'SIMULATION_STOPPED', 'TASK_CREATED', 'TASK_ASSIGNED', 'TASK_COMPLETED', 'TASK_ERROR', 'ROBOT_PHASE_CHANGED', 'ROBOT_LOADED', 'ROBOT_UNLOADED', 'ROBOT_WAITING', 'ROBOT_RESUMED', 'ROBOT_BREAKDOWN', 'ROBOT_RECOVERED', 'STEP_DENIED', 'ROUTE_REPLANNED', 'DEADLOCK_DETECTED');

CREATE TYPE "AlertCategory" AS ENUM ('DEADLOCK', 'STARVATION', 'BLOCKED_BY_FAULTY_ROBOT', 'UNREACHABLE_TARGET', 'ROBOT_BREAKDOWN', 'TASK_ERROR');

CREATE TYPE "AlertSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'RESOLVED');

ALTER TABLE "robots" ADD COLUMN     "carriedTaskId" UUID;

CREATE TABLE "simulation_runs" (
    "id" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "status" "SimulationRunStatus" NOT NULL DEFAULT 'RUNNING',
    "tickDurationMs" INTEGER NOT NULL DEFAULT 500,
    "currentTick" BIGINT NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ(3),

    CONSTRAINT "simulation_runs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "robot_runtime_states" (
    "id" UUID NOT NULL,
    "simulationRunId" UUID NOT NULL,
    "robotId" UUID NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "targetX" INTEGER,
    "targetY" INTEGER,
    "phase" "RobotPhase" NOT NULL DEFAULT 'IDLE',
    "mode" "RobotMode" NOT NULL DEFAULT 'ACTIVE',
    "waitReason" "RobotWaitReason",
    "waitingSinceTick" BIGINT,
    "updatedTick" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "robot_runtime_states_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "transport_tasks" (
    "id" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "assignedRobotId" UUID,
    "createdByUserId" UUID,
    "pickupX" INTEGER NOT NULL,
    "pickupY" INTEGER NOT NULL,
    "dropoffX" INTEGER NOT NULL,
    "dropoffY" INTEGER NOT NULL,
    "status" "TransportTaskStatus" NOT NULL DEFAULT 'QUEUED',
    "errorReason" VARCHAR(100),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "transport_tasks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "task_assignments" (
    "id" UUID NOT NULL,
    "simulationRunId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "robotId" UUID NOT NULL,
    "status" "TaskAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "assignedTick" BIGINT NOT NULL,
    "assignedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "task_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "routes" (
    "id" UUID NOT NULL,
    "simulationRunId" UUID NOT NULL,
    "robotId" UUID NOT NULL,
    "assignmentId" UUID,
    "targetX" INTEGER NOT NULL,
    "targetY" INTEGER NOT NULL,
    "currentStep" INTEGER NOT NULL DEFAULT 0,
    "algorithm" "RouteAlgorithm" NOT NULL,
    "status" "RouteStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdTick" BIGINT NOT NULL,

    CONSTRAINT "routes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "route_steps" (
    "id" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "stepNumber" INTEGER NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,

    CONSTRAINT "route_steps_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "simulation_events" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "simulationRunId" UUID NOT NULL,
    "robotId" UUID,
    "taskId" UUID,
    "tick" BIGINT NOT NULL,
    "eventType" "SimulationEventType" NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "simulation_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "simulationRunId" UUID NOT NULL,
    "robotId" UUID,
    "taskId" UUID,
    "category" "AlertCategory" NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "message" TEXT NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "createdTick" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "simulation_runs_warehouseId_startedAt_id_idx" ON "simulation_runs"("warehouseId", "startedAt" DESC, "id" DESC);

CREATE INDEX "robot_runtime_states_robotId_idx" ON "robot_runtime_states"("robotId");

CREATE UNIQUE INDEX "robot_runtime_states_simulationRunId_robotId_key" ON "robot_runtime_states"("simulationRunId", "robotId");

CREATE INDEX "transport_tasks_warehouseId_createdAt_id_idx" ON "transport_tasks"("warehouseId", "createdAt", "id");

CREATE INDEX "transport_tasks_warehouseId_status_createdAt_id_idx" ON "transport_tasks"("warehouseId", "status", "createdAt", "id");

CREATE INDEX "transport_tasks_createdByUserId_idx" ON "transport_tasks"("createdByUserId");

CREATE UNIQUE INDEX "transport_tasks_id_assignedRobotId_key" ON "transport_tasks"("id", "assignedRobotId");

CREATE UNIQUE INDEX "transport_tasks_assignedRobotId_warehouseId_key" ON "transport_tasks"("assignedRobotId", "warehouseId");

CREATE INDEX "task_assignments_simulationRunId_idx" ON "task_assignments"("simulationRunId");

CREATE INDEX "task_assignments_taskId_idx" ON "task_assignments"("taskId");

CREATE INDEX "task_assignments_robotId_idx" ON "task_assignments"("robotId");

CREATE INDEX "routes_simulationRunId_robotId_idx" ON "routes"("simulationRunId", "robotId");

CREATE INDEX "routes_robotId_idx" ON "routes"("robotId");

CREATE INDEX "routes_assignmentId_idx" ON "routes"("assignmentId");

CREATE UNIQUE INDEX "route_steps_routeId_stepNumber_key" ON "route_steps"("routeId", "stepNumber");

CREATE INDEX "simulation_events_robotId_idx" ON "simulation_events"("robotId");

CREATE INDEX "simulation_events_taskId_idx" ON "simulation_events"("taskId");

CREATE UNIQUE INDEX "simulation_events_simulationRunId_sequence_key" ON "simulation_events"("simulationRunId", "sequence");

CREATE INDEX "alerts_simulationRunId_createdAt_id_idx" ON "alerts"("simulationRunId", "createdAt" DESC, "id" DESC);

CREATE INDEX "alerts_robotId_idx" ON "alerts"("robotId");

CREATE INDEX "alerts_taskId_idx" ON "alerts"("taskId");

CREATE UNIQUE INDEX "robots_id_warehouseId_key" ON "robots"("id", "warehouseId");

CREATE UNIQUE INDEX "robots_carriedTaskId_id_key" ON "robots"("carriedTaskId", "id");

ALTER TABLE "robots" ADD CONSTRAINT "robots_carriedTaskId_id_fkey" FOREIGN KEY ("carriedTaskId", "id") REFERENCES "transport_tasks"("id", "assignedRobotId") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "simulation_runs" ADD CONSTRAINT "simulation_runs_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "robot_runtime_states" ADD CONSTRAINT "robot_runtime_states_simulationRunId_fkey" FOREIGN KEY ("simulationRunId") REFERENCES "simulation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "robot_runtime_states" ADD CONSTRAINT "robot_runtime_states_robotId_fkey" FOREIGN KEY ("robotId") REFERENCES "robots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "transport_tasks" ADD CONSTRAINT "transport_tasks_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "transport_tasks" ADD CONSTRAINT "transport_tasks_assignedRobotId_warehouseId_fkey" FOREIGN KEY ("assignedRobotId", "warehouseId") REFERENCES "robots"("id", "warehouseId") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "transport_tasks" ADD CONSTRAINT "transport_tasks_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "task_assignments" ADD CONSTRAINT "task_assignments_simulationRunId_fkey" FOREIGN KEY ("simulationRunId") REFERENCES "simulation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "task_assignments" ADD CONSTRAINT "task_assignments_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "transport_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "task_assignments" ADD CONSTRAINT "task_assignments_robotId_fkey" FOREIGN KEY ("robotId") REFERENCES "robots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "routes" ADD CONSTRAINT "routes_simulationRunId_fkey" FOREIGN KEY ("simulationRunId") REFERENCES "simulation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "routes" ADD CONSTRAINT "routes_robotId_fkey" FOREIGN KEY ("robotId") REFERENCES "robots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "routes" ADD CONSTRAINT "routes_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "task_assignments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "route_steps" ADD CONSTRAINT "route_steps_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "simulation_events" ADD CONSTRAINT "simulation_events_simulationRunId_fkey" FOREIGN KEY ("simulationRunId") REFERENCES "simulation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "simulation_events" ADD CONSTRAINT "simulation_events_robotId_fkey" FOREIGN KEY ("robotId") REFERENCES "robots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "simulation_events" ADD CONSTRAINT "simulation_events_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "transport_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "alerts" ADD CONSTRAINT "alerts_simulationRunId_fkey" FOREIGN KEY ("simulationRunId") REFERENCES "simulation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "alerts" ADD CONSTRAINT "alerts_robotId_fkey" FOREIGN KEY ("robotId") REFERENCES "robots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "alerts" ADD CONSTRAINT "alerts_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "transport_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "robot_runtime_states" ADD CONSTRAINT "robot_runtime_states_simulationRunId_x_y_key"
    UNIQUE ("simulationRunId", "x", "y") DEFERRABLE INITIALLY IMMEDIATE;

CREATE UNIQUE INDEX "simulation_runs_active_warehouse_key" ON "simulation_runs"("warehouseId") WHERE "status" IN ('RUNNING', 'PAUSED');
CREATE UNIQUE INDEX "task_assignments_active_task_key" ON "task_assignments"("taskId") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "task_assignments_active_robot_key" ON "task_assignments"("robotId") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "routes_active_robot_key" ON "routes"("simulationRunId", "robotId") WHERE "status" = 'ACTIVE';

ALTER TABLE "simulation_runs"
    ADD CONSTRAINT "simulation_runs_tick_duration_check" CHECK ("tickDurationMs" BETWEEN 50 AND 5000),
    ADD CONSTRAINT "simulation_runs_current_tick_check" CHECK ("currentTick" >= 0),
    ADD CONSTRAINT "simulation_runs_ended_check" CHECK (("status" = 'STOPPED') = ("endedAt" IS NOT NULL));

ALTER TABLE "robot_runtime_states"
    ADD CONSTRAINT "robot_runtime_states_coordinates_check" CHECK ("x" >= 0 AND "y" >= 0),
    ADD CONSTRAINT "robot_runtime_states_target_pair_check" CHECK (("targetX" IS NULL) = ("targetY" IS NULL)),
    ADD CONSTRAINT "robot_runtime_states_target_coordinates_check" CHECK ("targetX" >= 0 AND "targetY" >= 0),
    ADD CONSTRAINT "robot_runtime_states_wait_reason_check" CHECK (("mode" = 'WAITING') = ("waitReason" IS NOT NULL)),
    ADD CONSTRAINT "robot_runtime_states_waiting_since_check" CHECK (("mode" = 'WAITING') = ("waitingSinceTick" IS NOT NULL)),
    ADD CONSTRAINT "robot_runtime_states_ticks_check" CHECK ("updatedTick" >= 0 AND "waitingSinceTick" >= 0);

ALTER TABLE "transport_tasks"
    ADD CONSTRAINT "transport_tasks_coordinates_check" CHECK ("pickupX" >= 0 AND "pickupY" >= 0 AND "dropoffX" >= 0 AND "dropoffY" >= 0),
    ADD CONSTRAINT "transport_tasks_distinct_points_check" CHECK ("pickupX" <> "dropoffX" OR "pickupY" <> "dropoffY"),
    ADD CONSTRAINT "transport_tasks_assignment_check" CHECK (("status" = 'IN_PROGRESS') = ("assignedRobotId" IS NOT NULL)),
    ADD CONSTRAINT "transport_tasks_completion_check" CHECK (("status" = 'COMPLETED') = ("completedAt" IS NOT NULL)),
    ADD CONSTRAINT "transport_tasks_error_check" CHECK (("status" = 'ERROR') = ("errorReason" IS NOT NULL));

ALTER TABLE "task_assignments"
    ADD CONSTRAINT "task_assignments_assigned_tick_check" CHECK ("assignedTick" >= 0),
    ADD CONSTRAINT "task_assignments_finished_check" CHECK (("status" = 'ACTIVE') = ("finishedAt" IS NULL));

ALTER TABLE "routes"
    ADD CONSTRAINT "routes_target_check" CHECK ("targetX" >= 0 AND "targetY" >= 0),
    ADD CONSTRAINT "routes_current_step_check" CHECK ("currentStep" >= 0),
    ADD CONSTRAINT "routes_created_tick_check" CHECK ("createdTick" >= 0);

ALTER TABLE "route_steps"
    ADD CONSTRAINT "route_steps_step_number_check" CHECK ("stepNumber" >= 0),
    ADD CONSTRAINT "route_steps_coordinates_check" CHECK ("x" >= 0 AND "y" >= 0);

ALTER TABLE "simulation_events"
    ADD CONSTRAINT "simulation_events_tick_check" CHECK ("tick" >= 0);

ALTER TABLE "alerts"
    ADD CONSTRAINT "alerts_created_tick_check" CHECK ("createdTick" >= 0),
    ADD CONSTRAINT "alerts_resolved_check" CHECK (("status" = 'RESOLVED') = ("resolvedAt" IS NOT NULL));
