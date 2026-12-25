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
  alertsResponseSchema,
  eventsResponseSchema,
  listAlertsQuerySchema,
  listEventsQuerySchema,
} from './simulation-monitoring.schemas.js';
import type {
  ListAlertsQuery,
  ListEventsQuery,
} from './simulation-monitoring.schemas.js';
import { SimulationMonitoringService } from './simulation-monitoring.service.js';
import { simulationRunIdSchema } from './simulation.schemas.js';

@ApiTags('simulation')
@ApiBadRequestResponse({ standardSchema: apiErrorSchema })
@ApiUnauthorizedResponse({ standardSchema: apiErrorSchema })
@ApiNotFoundResponse({ standardSchema: apiErrorSchema })
@ApiInternalServerErrorResponse({ standardSchema: apiErrorSchema })
@Controller('simulation-runs/:runId')
@UseGuards(AuthGuard)
export class SimulationMonitoringController {
  constructor(
    @Inject(SimulationMonitoringService)
    private readonly monitoring: SimulationMonitoringService,
  ) {}

  @Get('events')
  @ApiOperation({
    operationId: 'listSimulationEvents',
    summary: 'Журнал событий симуляции, новые первыми',
  })
  @ApiOkResponse({ standardSchema: eventsResponseSchema })
  listEvents(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
    @Query({ schema: listEventsQuerySchema }) query: ListEventsQuery,
  ) {
    return this.monitoring.listEvents(ownerId, runId, query);
  }

  @Get('alerts')
  @ApiOperation({
    operationId: 'listSimulationAlerts',
    summary: 'Алерты симуляции, новые первыми',
  })
  @ApiOkResponse({ standardSchema: alertsResponseSchema })
  listAlerts(
    @CurrentOwnerId() ownerId: string,
    @Param('runId', { schema: simulationRunIdSchema }) runId: string,
    @Query({ schema: listAlertsQuerySchema }) query: ListAlertsQuery,
  ) {
    return this.monitoring.listAlerts(ownerId, runId, query);
  }
}
