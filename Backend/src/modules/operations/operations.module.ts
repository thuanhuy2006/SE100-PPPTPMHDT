import { Module } from '@nestjs/common';
import { OperationsService } from './operations.service';
import { OperationsController } from './operations.controller';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { DebtsModule } from '../debts/debts.module';

@Module({
  imports: [VehiclesModule, DebtsModule],
  controllers: [OperationsController],
  providers: [OperationsService],
  exports: [OperationsService],
})
export class OperationsModule {}
