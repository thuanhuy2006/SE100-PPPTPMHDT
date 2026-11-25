import { Module } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { PaymentsController } from './payments.controller';
import { RentalAgreementsModule } from '../rental-agreements/rental-agreements.module';
import { DebtsModule } from '../debts/debts.module';

@Module({
  imports: [RentalAgreementsModule, DebtsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
