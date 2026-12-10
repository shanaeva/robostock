import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { SimulationRecoveryService } from './simulation-recovery.service.js';
import { SimulationController } from './simulation.controller.js';
import { SimulationService } from './simulation.service.js';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [SimulationController],
  providers: [SimulationService, SimulationRecoveryService],
})
export class SimulationModule {}
