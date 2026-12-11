import {
  applyDecorators,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { apiErrorSchema } from '../../common/api-error.schema.js';
import { CurrentOwnerId } from '../../common/decorators/current-owner-id.decorator.js';
import { AuthGuard, SecurityGuard } from '../auth/auth.guard.js';
import { RobotFaultsService } from './robot-faults.service.js';
import {
  listRobotStatesQuerySchema,
  robotIdSchema,
  robotRouteSchema,
  robotStateSchema,
  robotStatesResponseSchema,
} from './simulation-robots.schemas.js';
import type { ListRobotStatesQuery } from './simulation-robots.schemas.js';
import { SimulationRobotsService } from './simulation-robots.service.js';
import { simulationRunIdSchema } from './simulation.schemas.js';

function RobotCommand() {
  return applyDecorators(
    UseGuards(SecurityGuard),
    HttpCode(202),
    ApiHeader({ name: 'X-CSRF-Token', required: true }),
    ApiAcceptedResponse(),
    ApiConflictResponse({ standardSchema: apiErrorSchema }),
    ApiForbiddenResponse({ standardSchema: apiErrorSchema }),
    ApiTooManyRequestsResponse({ standardSchema: apiErrorSchema }),
    ApiServiceUnavailableResponse({ standardSchema: apiErrorSchema }),
  );
}

@ApiTags('simulation')
@ApiBadRequestResponse({ standardSchema: apiErrorSchema })
@ApiUnauthorizedResponse({ standardSchema: apiErrorSchema })
@ApiNotFoundResponse({ standardSchema: apiErrorSchema })
@ApiInternalServerErrorResponse({ standardSchema: apiErrorSchema })
@Controller('simulation-runs/:runId/robots')
@UseGuards(AuthGuard)
export class SimulationRobotsController {
  constructor(
    @Inject(SimulationRobotsService)
    private readonly robots: SimulationRobotsService,
    @Inject(RobotFaultsService) private readonly faults: RobotFaultsService,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listSimulationRobots',
    summary: 'Состояние всех роботов симуляции',
  })
  @ApiOkResponse({ standardSchema: robotStatesResponseSchema })
  list(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
    @Query({ schema: listRobotStatesQuerySchema }) query: ListRobotStatesQuery,
  ) {
    return this.robots.list(ownerId, runId, query);
  }

  @Get(':robotId')
  @ApiOperation({
    operationId: 'getSimulationRobot',
    summary: 'Состояние робота',
  })
  @ApiOkResponse({ standardSchema: robotStateSchema })
  get(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
    @Param('robotId', { schema: robotIdSchema }) robotId: string,
  ) {
    return this.robots.get(ownerId, runId, robotId);
  }

  @Post(':robotId/breakdown')
  @RobotCommand()
  @ApiOperation({
    operationId: 'breakDownRobot',
    summary: 'Сымитировать поломку робота',
  })
  breakDown(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
    @Param('robotId', { schema: robotIdSchema }) robotId: string,
  ) {
    return this.faults.breakDown(ownerId, { runId, robotId });
  }

  @Post(':robotId/recovery')
  @RobotCommand()
  @ApiOperation({
    operationId: 'recoverRobot',
    summary: 'Восстановить робота',
  })
  recover(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
    @Param('robotId', { schema: robotIdSchema }) robotId: string,
  ) {
    return this.faults.recover(ownerId, { runId, robotId });
  }

  @Get(':robotId/route')
  @ApiOperation({
    operationId: 'getSimulationRobotRoute',
    summary: 'Активный маршрут робота',
  })
  @ApiOkResponse({ standardSchema: robotRouteSchema })
  getRoute(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
    @Param('robotId', { schema: robotIdSchema }) robotId: string,
  ) {
    return this.robots.getRoute(ownerId, runId, robotId);
  }
}
