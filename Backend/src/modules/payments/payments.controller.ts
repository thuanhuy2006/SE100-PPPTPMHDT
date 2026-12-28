import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Req,
  HttpCode,
  HttpStatus,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Request } from 'express';
import { PaymentsService } from './payments.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { QueryPaymentDto } from './dto/query-payment.dto';
import { ReversePaymentDto } from './dto/reverse-payment.dto';
import { ConfirmRefundDto } from './dto/confirm-refund.dto';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';

function extractClientIp(req?: Request): string {
  const forwarded = req?.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : req?.ip || req?.socket?.remoteAddress || '';
  const cleaned = String(raw || '').trim().replace(/^::ffff:/, '');
  if (!cleaned || cleaned === '::1') return '127.0.0.1';
  return cleaned;
}

@ApiTags('Payments (Thanh toán & Cổng VNPay)')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Khởi tạo giao dịch thanh toán (Cọc, Tiền thuê, Phí phát sinh)' })
  async createPayment(
    @Body() dto: CreatePaymentDto,
    @CurrentUser() user: any,
    @Req() req: Request,
  ) {
    return this.paymentsService.createPayment(dto, user, extractClientIp(req));
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Danh sách giao dịch thanh toán (lọc theo chi nhánh, phương thức, loại, trạng thái, ngày)',
  })
  async findAll(@Query() query: QueryPaymentDto, @CurrentUser() user: any) {
    return this.paymentsService.findAll(query, user);
  }

  @Get('vnpay-ipn')
  @ApiOperation({ summary: 'Endpoint IPN chuẩn VNPAY trả JSON { RspCode, Message } (BE2-13)' })
  async vnpayIpn(@Query() query: Record<string, string>) {
    return this.paymentsService.handleVnPayIpn(query);
  }

  @Get('vnpay-callback')
  @ApiOperation({ summary: 'Endpoint nhận kết quả phản hồi trang return từ Cổng thanh toán VNPay' })
  async vnpayCallback(@Query() query: Record<string, string>) {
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

  @Post(':id/refund-vnpay')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Gửi lệnh hoàn tiền sang VNPAY cho khoản REFUND đang chờ (NV-03)' })
  async refundViaVnPay(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any, @Req() req: Request) {
    const staffId = user?.type === 'STAFF' ? user?.profile?.id : null;
    return this.paymentsService.refundViaVnPay(id, staffId, user, extractClientIp(req));
  }

  @Post(':id/confirm-refund')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Xác nhận đã hoàn tiền tại quầy hoặc xác nhận tay khoản hoàn VNPAY (REFUND PENDING -> SUCCESS, BE2-19, NV-03)',
  })
  async confirmRefund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmRefundDto,
    @CurrentUser() user: any,
  ) {
    const staffId = user?.type === 'STAFF' ? user?.profile?.id : null;
    return this.paymentsService.confirmRefund(id, dto, staffId, user);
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
