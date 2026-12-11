import { Module } from '@nestjs/common';
import { SchedulerService } from './scheduler.service';
import { SchedulerController } from './scheduler.controller';
import { RentalAgreementsModule } from '../../modules/rental-agreements/rental-agreements.module';
import { DebtsModule } from '../../modules/debts/debts.module';

@Module({
  imports: [RentalAgreementsModule, DebtsModule],
  controllers: [SchedulerController],
  providers: [SchedulerService],
  exports: [SchedulerService],
})
export class SchedulerModule {}
