import { Module } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { PaymentsController } from './payments.controller';
import { RentalAgreementsModule } from '../rental-agreements/rental-agreements.module';
import { DebtsModule } from '../debts/debts.module';
import { PromotionsModule } from '../promotions/promotions.module';

@Module({
  imports: [RentalAgreementsModule, DebtsModule, PromotionsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
