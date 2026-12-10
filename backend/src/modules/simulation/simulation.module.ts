import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { SimulationRecoveryService } from './simulation-recovery.service.js';
import { SimulationRobotsController } from './simulation-robots.controller.js';
import { SimulationRobotsService } from './simulation-robots.service.js';
import { SimulationRunnerService } from './simulation-runner.service.js';
import { SimulationTickService } from './simulation-tick.service.js';
import { SimulationController } from './simulation.controller.js';
import { SimulationService } from './simulation.service.js';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [SimulationController, SimulationRobotsController],
  providers: [
    SimulationService,
    SimulationRobotsService,
    SimulationTickService,
    SimulationRunnerService,
    SimulationRecoveryService,
  ],
})
export class SimulationModule {}
