import { Module } from '@nestjs/common';
import { OperationsService } from './operations.service';
import { VehicleReturnService } from './vehicle-return.service';
import { OperationsController } from './operations.controller';
import { BranchesModule } from '../branches/branches.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { DebtsModule } from '../debts/debts.module';
import { SurchargePoliciesModule } from '../surcharge-policies/surcharge-policies.module';
import { SystemSettingsModule } from '../system-settings/system-settings.module';

@Module({
  imports: [BranchesModule, VehiclesModule, DebtsModule, SurchargePoliciesModule, SystemSettingsModule],
  controllers: [OperationsController],
  providers: [OperationsService, VehicleReturnService],
  exports: [OperationsService],
})
export class OperationsModule {}
