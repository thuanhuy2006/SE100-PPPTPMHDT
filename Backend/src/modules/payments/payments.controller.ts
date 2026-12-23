import { Controller, Get, Post, Body, Param, Query, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PaymentsService } from './payments.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VnPayCallbackDto } from './dto/vnpay-callback.dto';
import { QueryPaymentDto } from './dto/query-payment.dto';
import { ReversePaymentDto } from './dto/reverse-payment.dto';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';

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

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách giao dịch thanh toán (lọc theo chi nhánh, phương thức, loại, trạng thái, ngày)' })
  async findAll(@Query() query: QueryPaymentDto, @CurrentUser() user: any) {
    return this.paymentsService.findAll(query, user);
  }

  @Get('vnpay-callback')
  @ApiOperation({ summary: 'Endpoint nhận kết quả phản hồi từ Cổng thanh toán VNPay' })
  async vnpayCallback(@Query() query: VnPayCallbackDto) {
    return this.paymentsService.handleVnPayCallback(query);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Chi tiết giao dịch thanh toán' })
  async findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.paymentsService.findOne(id, user);
  }

  @Post(':id/reverse')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Đảo giao dịch nhập sai (REVERSAL) – giữ nguyên bản ghi gốc, bắt buộc lý do' })
  async reverse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReversePaymentDto,
    @CurrentUser() user: any,
  ) {
    const staffId = user?.type === 'STAFF' ? user?.profile?.id : null;
    return this.paymentsService.reversePayment(id, dto.reason, staffId, user);
  }
}
