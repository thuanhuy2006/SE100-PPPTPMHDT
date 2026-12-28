import { Module } from '@nestjs/common';
import { RentalAgreementsService } from './rental-agreements.service';
import { RentalAgreementsController } from './rental-agreements.controller';
import { PromotionsModule } from '../promotions/promotions.module';
import { CustomersModule } from '../customers/customers.module';
import { SystemSettingsModule } from '../system-settings/system-settings.module';

@Module({
  imports: [PromotionsModule, CustomersModule, SystemSettingsModule],
  controllers: [RentalAgreementsController],
  providers: [RentalAgreementsService],
  exports: [RentalAgreementsService],
})
export class RentalAgreementsModule {}
