import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { apiErrorSchema } from '../../common/api-error.schema.js';
import { CurrentOwnerId } from '../../common/decorators/current-owner-id.decorator.js';
import { AuthGuard } from '../auth/auth.guard.js';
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
