import { Module } from '@nestjs/common';
import { TransferOrdersService } from './transfer-orders.service';
import { TransferOrdersController } from './transfer-orders.controller';
import { BranchesModule } from '../branches/branches.module';

@Module({
  imports: [BranchesModule],
  controllers: [TransferOrdersController],
  providers: [TransferOrdersService],
  exports: [TransferOrdersService],
})
export class TransferOrdersModule {}
