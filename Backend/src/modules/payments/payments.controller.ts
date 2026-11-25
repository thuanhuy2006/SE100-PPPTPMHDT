import { Controller, Get, Post, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PaymentsService } from './payments.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VnPayCallbackDto } from './dto/vnpay-callback.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Payments (Thanh toán & Cổng VNPay)')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Khởi tạo giao dịch thanh toán (Cọc, Tiền thuê, Phí phát sinh)' })
  async createPayment(@Body() dto: CreatePaymentDto, @CurrentUser() user: any) {
    return this.paymentsService.createPayment(dto, user);
  }

  @Get('vnpay-callback')
  @ApiOperation({ summary: 'Endpoint nhận kết quả phản hồi từ Cổng thanh toán VNPay' })
  async vnpayCallback(@Query() query: VnPayCallbackDto) {
    return this.paymentsService.handleVnPayCallback(query);
  }
}
