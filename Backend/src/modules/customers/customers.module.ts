import { Module } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { CustomersController } from './customers.controller';
import { OcrService } from './ocr.service';

@Module({
  controllers: [CustomersController],
  providers: [CustomersService, OcrService],
  exports: [CustomersService, OcrService],
})
export class CustomersModule {}
