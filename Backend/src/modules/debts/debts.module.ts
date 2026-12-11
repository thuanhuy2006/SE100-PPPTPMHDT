import { Module } from '@nestjs/common';
import { DebtsService } from './debts.service';
import { DebtsController } from './debts.controller';
import { TrafficFineService } from './traffic-fine.service';

@Module({
  controllers: [DebtsController],
  providers: [DebtsService, TrafficFineService],
  exports: [DebtsService, TrafficFineService],
})
export class DebtsModule {}
