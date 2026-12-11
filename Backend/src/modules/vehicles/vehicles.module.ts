import { Module } from '@nestjs/common';
import { VehiclesService } from './vehicles.service';
import { VehicleGpsService } from './vehicle-gps.service';
import { VehiclesController } from './vehicles.controller';

@Module({
  controllers: [VehiclesController],
  providers: [VehiclesService, VehicleGpsService],
  exports: [VehiclesService, VehicleGpsService],
})
export class VehiclesModule {}
