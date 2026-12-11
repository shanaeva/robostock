import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { TransportTasksController } from './transport-tasks.controller.js';
import { TransportTasksService } from './transport-tasks.service.js';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [TransportTasksController],
  providers: [TransportTasksService],
})
export class TransportTasksModule {}
