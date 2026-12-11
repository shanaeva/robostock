import {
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
  createTransportTaskSchema,
  listTransportTasksQuerySchema,
  transportTaskDetailsSchema,
  transportTaskIdSchema,
  transportTaskSchema,
  transportTasksResponseSchema,
} from './transport-tasks.schemas.js';
import type {
  CreateTransportTaskInput,
  ListTransportTasksQuery,
} from './transport-tasks.schemas.js';
import { TransportTasksService } from './transport-tasks.service.js';

@ApiTags('transport-tasks')
@ApiBadRequestResponse({ standardSchema: apiErrorSchema })
@ApiUnauthorizedResponse({ standardSchema: apiErrorSchema })
@ApiNotFoundResponse({ standardSchema: apiErrorSchema })
@ApiInternalServerErrorResponse({ standardSchema: apiErrorSchema })
@Controller()
@UseGuards(AuthGuard)
export class TransportTasksController {
  constructor(
    @Inject(TransportTasksService)
    private readonly tasks: TransportTasksService,
  ) {}

  @Post('warehouses/:warehouseId/transport-tasks')
  @UseGuards(SecurityGuard)
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiOperation({
    operationId: 'createTransportTask',
    summary: 'Создать задание на перевозку между платформами',
  })
  @ApiCreatedResponse({ standardSchema: transportTaskSchema })
  @ApiForbiddenResponse({ standardSchema: apiErrorSchema })
  @ApiUnprocessableEntityResponse({ standardSchema: apiErrorSchema })
  @ApiTooManyRequestsResponse({ standardSchema: apiErrorSchema })
  @ApiServiceUnavailableResponse({ standardSchema: apiErrorSchema })
  create(
    @CurrentOwnerId() ownerId: string,
    @Param('warehouseId', { schema: warehouseIdSchema }) warehouseId: string,
    @Body({ schema: createTransportTaskSchema })
    input: CreateTransportTaskInput,
  ) {
    return this.tasks.create(ownerId, warehouseId, input);
  }

  @Get('warehouses/:warehouseId/transport-tasks')
  @ApiOperation({
    operationId: 'listTransportTasks',
    summary: 'Задания склада, старые первыми',
  })
  @ApiOkResponse({ standardSchema: transportTasksResponseSchema })
  list(
    @CurrentOwnerId() ownerId: string,
    @Param('warehouseId', { schema: warehouseIdSchema }) warehouseId: string,
    @Query({ schema: listTransportTasksQuerySchema })
    query: ListTransportTasksQuery,
  ) {
    return this.tasks.list(ownerId, warehouseId, query);
  }

  @Post('transport-tasks/:taskId/cancel')
  @HttpCode(200)
  @UseGuards(SecurityGuard)
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiOperation({
    operationId: 'cancelTransportTask',
    summary: 'Отменить задание, которое ещё в очереди',
  })
  @ApiOkResponse({ standardSchema: transportTaskSchema })
  @ApiConflictResponse({ standardSchema: apiErrorSchema })
  @ApiForbiddenResponse({ standardSchema: apiErrorSchema })
  @ApiTooManyRequestsResponse({ standardSchema: apiErrorSchema })
  @ApiServiceUnavailableResponse({ standardSchema: apiErrorSchema })
  cancel(
    @CurrentOwnerId() ownerId: string,
    @Param('taskId', { schema: transportTaskIdSchema }) taskId: string,
  ) {
    return this.tasks.cancel(ownerId, taskId);
  }

  @Get('transport-tasks/:taskId')
  @ApiOperation({
    operationId: 'getTransportTask',
    summary: 'Задание и его текущее назначение',
  })
  @ApiOkResponse({ standardSchema: transportTaskDetailsSchema })
  get(
    @CurrentOwnerId() ownerId: string,
    @Param('taskId', { schema: transportTaskIdSchema }) taskId: string,
  ) {
    return this.tasks.get(ownerId, taskId);
  }
}
