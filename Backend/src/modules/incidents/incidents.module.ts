import { Module } from '@nestjs/common';
import { IncidentsService } from './incidents.service';
import { IncidentsController } from './incidents.controller';
import { RentalAgreementsModule } from '../rental-agreements/rental-agreements.module';
import { DebtsModule } from '../debts/debts.module';
import { SystemSettingsModule } from '../system-settings/system-settings.module';

@Module({
  imports: [RentalAgreementsModule, DebtsModule, SystemSettingsModule],
  controllers: [IncidentsController],
  providers: [IncidentsService],
  exports: [IncidentsService],
})
export class IncidentsModule {}
