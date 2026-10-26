import { Module } from '@nestjs/common';
import { SchedulerService } from './scheduler.service';
import { RentalAgreementsModule } from '../../modules/rental-agreements/rental-agreements.module';

@Module({
  imports: [RentalAgreementsModule],
  providers: [SchedulerService],
  exports: [SchedulerService],
})
export class SchedulerModule {}
