import type { RobotWaitReason } from '../../../generated/prisma/enums.js';
import { isAdjacentCell, type Cell, type Grid } from './grid.js';
import { canMove, type EngineRobot, type Traveller } from './robot-state.js';

export interface Step {
  robot: Traveller;
  to: Cell;
}

export interface Refusal {
  robot: Traveller;
  reason: RobotWaitReason;
}

export interface Resolution {
  granted: Step[];
  refused: Refusal[];
}

type Rule = (steps: readonly Step[]) => (step: Step) => RobotWaitReason | null;

const rejectIllegalSteps =
  (grid: Grid): Rule =>
  () =>
  ({ robot, to }) =>
    canMove(robot) && grid.isFree(to) && isAdjacentCell(robot.position, to)
      ? null
      : 'NO_PATH';

const rejectCycles =
  (grid: Grid): Rule =>
  (steps) => {
    const stepsByOrigin = new Map(
      steps.map((step) => [grid.indexOf(step.robot.position), step]),
    );
    const findStepOfOccupant = ({ to }: Step) =>
      stepsByOrigin.get(grid.indexOf(to));

    return (step) => {
      let next = findStepOfOccupant(step);
      let length = 1;

      while (next && next !== step && length <= steps.length) {
        next = findStepOfOccupant(next);
        length += 1;
      }

      if (next !== step) {
        return null;
      }

      return length === 2 ? 'SWAP_CONFLICT' : 'CYCLE_REJECTED';
    };
  };

const rejectOccupiedCells =
  (grid: Grid, robots: readonly EngineRobot[]): Rule =>
  (steps) => {
    const movingIds = new Set(steps.map(({ robot }) => robot.id));
    const stayingRobots = new Map(
      robots
        .filter(({ id }) => !movingIds.has(id))
        .map((robot) => [grid.indexOf(robot.position), robot]),
    );

    return ({ to }) => {
      const blocker = stayingRobots.get(grid.indexOf(to));

      if (!blocker) {
        return null;
      }

      return blocker.mode === 'FAULTY'
        ? 'FAULTY_ROBOT_BLOCKING'
        : 'CELL_OCCUPIED';
    };
  };

const rejectContestedCells =
  (grid: Grid): Rule =>
  () => {
    const claimedCells = new Set<number>();

    return ({ to }) => {
      const cell = grid.indexOf(to);

      if (claimedCells.has(cell)) {
        return 'LOWER_PRIORITY';
      }
      claimedCells.add(cell);

      return null;
    };
  };

function applyRule(rule: Rule, { granted, refused }: Resolution): Resolution {
  const findReason = rule(granted);
  const result: Resolution = { granted: [], refused: [...refused] };

  for (const step of granted) {
    const reason = findReason(step);

    if (reason === null) {
      result.granted.push(step);
    } else {
      result.refused.push({ robot: step.robot, reason });
    }
  }

  return result;
}

function applyRuleUntilStable(rule: Rule, resolution: Resolution): Resolution {
  const next = applyRule(rule, resolution);

  return next.granted.length === resolution.granted.length
    ? next
    : applyRuleUntilStable(rule, next);
}

export function resolveCollisions(
  grid: Grid,
  robots: readonly EngineRobot[],
  stepsByPriority: readonly Step[],
): Resolution {
  const occupiedCells = rejectOccupiedCells(grid, robots);
  let resolution: Resolution = { granted: [...stepsByPriority], refused: [] };

  resolution = applyRule(rejectIllegalSteps(grid), resolution);
  resolution = applyRule(rejectCycles(grid), resolution);
  resolution = applyRuleUntilStable(occupiedCells, resolution);
  resolution = applyRule(rejectContestedCells(grid), resolution);

  return applyRuleUntilStable(occupiedCells, resolution);
}
