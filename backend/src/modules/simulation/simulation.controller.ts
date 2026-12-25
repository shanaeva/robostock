import {
  applyDecorators,
  Body,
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
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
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
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { apiErrorSchema } from '../../common/api-error.schema.js';
import { CurrentOwnerId } from '../../common/decorators/current-owner-id.decorator.js';
import { AuthGuard, SecurityGuard } from '../auth/auth.guard.js';
import { warehouseIdSchema } from '../warehouses/warehouses.schemas.js';
import {
  listSimulationRunsQuerySchema,
  simulationRunIdSchema,
  simulationRunSchema,
  simulationRunsResponseSchema,
  startSimulationSchema,
} from './simulation.schemas.js';
import type {
  ListSimulationRunsQuery,
  StartSimulationInput,
} from './simulation.schemas.js';
import { SimulationService } from './simulation.service.js';

function SimulationCommand() {
  return applyDecorators(
    UseGuards(SecurityGuard),
    ApiHeader({ name: 'X-CSRF-Token', required: true }),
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
@Controller()
@UseGuards(AuthGuard)
export class SimulationController {
  constructor(
    @Inject(SimulationService) private readonly simulation: SimulationService,
  ) {}

  @Post('warehouses/:warehouseId/simulation-runs')
  @SimulationCommand()
  @ApiOperation({
    operationId: 'startSimulation',
    summary: 'Запустить симуляцию склада',
  })
  @ApiCreatedResponse({ standardSchema: simulationRunSchema })
  @ApiUnprocessableEntityResponse({ standardSchema: apiErrorSchema })
  start(
    @CurrentOwnerId() ownerId: string,
    @Param('warehouseId', { schema: warehouseIdSchema }) warehouseId: string,
    @Body({ schema: startSimulationSchema }) input: StartSimulationInput,
  ) {
    return this.simulation.start(ownerId, warehouseId, input);
  }

  @Get('warehouses/:warehouseId/simulation-runs')
  @ApiOperation({
    operationId: 'listSimulationRuns',
    summary: 'История симуляций склада, новые первыми',
  })
  @ApiOkResponse({ standardSchema: simulationRunsResponseSchema })
  list(
    @CurrentOwnerId() ownerId: string,
    @Param('warehouseId', { schema: warehouseIdSchema }) warehouseId: string,
    @Query({ schema: listSimulationRunsQuerySchema })
    query: ListSimulationRunsQuery,
  ) {
    return this.simulation.list(ownerId, warehouseId, query);
  }

  @Get('warehouses/:warehouseId/simulation-runs/active')
  @ApiOperation({
    operationId: 'getActiveSimulation',
    summary: 'Активная симуляция склада',
  })
  @ApiOkResponse({ standardSchema: simulationRunSchema })
  getActive(
    @CurrentOwnerId() ownerId: string,
    @Param('warehouseId', { schema: warehouseIdSchema }) warehouseId: string,
  ) {
    return this.simulation.getActive(ownerId, warehouseId);
  }

  @Get('simulation-runs/:runId')
  @ApiOperation({
    operationId: 'getSimulationRun',
    summary: 'Получить симуляцию',
  })
  @ApiOkResponse({ standardSchema: simulationRunSchema })
  get(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
  ) {
    return this.simulation.get(ownerId, runId);
  }

  @Post('simulation-runs/:runId/pause')
  @HttpCode(200)
  @SimulationCommand()
  @ApiOperation({
    operationId: 'pauseSimulation',
    summary: 'Поставить симуляцию на паузу',
  })
  @ApiOkResponse({ standardSchema: simulationRunSchema })
  pause(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
  ) {
    return this.simulation.pause(ownerId, runId);
  }

  @Post('simulation-runs/:runId/resume')
  @HttpCode(200)
  @SimulationCommand()
  @ApiOperation({
    operationId: 'resumeSimulation',
    summary: 'Продолжить симуляцию после паузы',
  })
  @ApiOkResponse({ standardSchema: simulationRunSchema })
  resume(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
  ) {
    return this.simulation.resume(ownerId, runId);
  }

  @Post('simulation-runs/:runId/stop')
  @HttpCode(200)
  @SimulationCommand()
  @ApiOperation({
    operationId: 'stopSimulation',
    summary: 'Остановить симуляцию',
  })
  @ApiOkResponse({ standardSchema: simulationRunSchema })
  stop(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
  ) {
    return this.simulation.stop(ownerId, runId);
  }
}
