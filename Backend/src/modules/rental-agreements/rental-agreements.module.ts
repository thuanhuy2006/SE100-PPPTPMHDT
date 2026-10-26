import { Module } from '@nestjs/common';
import { RentalAgreementsService } from './rental-agreements.service';
import { RentalAgreementsController } from './rental-agreements.controller';
import { PromotionsModule } from '../promotions/promotions.module';
import { CustomersModule } from '../customers/customers.module';

@Module({
  imports: [PromotionsModule, CustomersModule],
  controllers: [RentalAgreementsController],
  providers: [RentalAgreementsService],
  exports: [RentalAgreementsService],
})
export class RentalAgreementsModule {}
