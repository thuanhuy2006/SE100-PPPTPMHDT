import { Controller, Get, HttpCode, Post, Put, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CancelReason } from '@shared/types';
import { RentalAgreementsService } from './rental-agreements.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { AssignVehicleDto } from './dto/assign-vehicle.dto';
import { QueryAgreementDto } from './dto/query-agreement.dto';
import { ModifyBookingDto } from './dto/modify-booking.dto';
import { ExtendRentalDto } from './dto/extend-rental.dto';
import { SwapVehicleDto } from './dto/swap-vehicle.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { ExcludeAgreementGuard } from './exclude-agreement.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Rental Agreements (Đặt xe & Quản lý Hợp đồng)')
@Controller('rental-agreements')
export class RentalAgreementsController {
  constructor(private readonly rentalAgreementsService: RentalAgreementsService) {}

  @Get('check-availability')
  @UseGuards(ExcludeAgreementGuard)
  @ApiOperation({
    summary:
      'Kiểm tra suất trống của Dòng xe theo vị trí dự kiến, ngày đệm và đề xuất dòng xe/chi nhánh thay thế',
  })
  @ApiQuery({ name: 'branchId', required: true })
  @ApiQuery({ name: 'modelId', required: true })
  @ApiQuery({ name: 'pickupAt', required: true })
  @ApiQuery({ name: 'returnAt', required: true })
  @ApiQuery({ name: 'quantity', required: false, type: Number })
  @ApiQuery({
    name: 'excludeAgreementId',
    required: false,
    description: '[FIX-07] Đơn đang sửa, không tính là đang chiếm chỗ. Chỉ chủ đơn hoặc nhân viên (cần đăng nhập)',
  })
  async checkAvailability(
    @Query('branchId') branchId: string,
    @Query('modelId') modelId: string,
    @Query('pickupAt') pickupAt: string,
    @Query('returnAt') returnAt: string,
    @Query('quantity') quantity?: number,
    @Query('excludeAgreementId') excludeAgreementId?: string,
    @CurrentUser() user?: any,
  ) {
    if (excludeAgreementId) {
      await this.rentalAgreementsService.assertCanAccessAgreement(excludeAgreementId, user);
    }
    return this.rentalAgreementsService.checkModelAvailability(
      branchId,
      modelId,
      pickupAt,
      returnAt,
      quantity ? Number(quantity) : 1,
      { excludeAgreementId },
    );
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách các hợp đồng thuê xe' })
  async findAll(@Query() query: QueryAgreementDto, @CurrentUser() user: any) {
    return this.rentalAgreementsService.findAll(query, user);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Chi tiết hợp đồng thuê xe' })
  async findOne(@Param('id') id: string, @CurrentUser() user: any) {
    return this.rentalAgreementsService.findOne(id, user);
  }

  @Post('booking')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF', 'CUSTOMER')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Tạo đơn đặt xe mới (Khách: đặt trực tuyến cho chính mình, giữ chỗ và cọc theo cấu hình; Nhân viên: Walk-in nhận xe ngay tại quầy chi nhánh mình)',
  })
  async createBooking(@Body() dto: CreateBookingDto, @CurrentUser() user: any) {
    return this.rentalAgreementsService.createBooking(dto, user);
  }

  @Post(':id/confirm-deposit')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xác nhận đã nhận tiền cọc và chuyển hợp đồng sang trạng thái CONFIRMED (Nhân viên / Quản trị)' })
  async confirmDeposit(@Param('id') id: string, @CurrentUser() user: any) {
    return this.rentalAgreementsService.confirmDeposit(id, undefined, user);
  }

  @Put(':id/modify')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sửa đặt chỗ trước ngày nhận xe (cập nhật ngày, dòng xe, trạm nhận/trả và tính lại cọc)' })
  async modifyBooking(
    @Param('id') id: string,
    @Body() dto: ModifyBookingDto,
    @CurrentUser() user: any,
  ) {
    return this.rentalAgreementsService.modifyBooking(id, dto, user);
  }

  @Post(':id/modify/preview')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[NV-02] Xem trước số tiền sau khi sửa đơn, không ghi gì' })
  async previewModifyBooking(
    @Param('id') id: string,
    @Body() dto: ModifyBookingDto,
    @CurrentUser() user: any,
  ) {
    return this.rentalAgreementsService.previewModifyBooking(id, dto, user);
  }

  @Put(':id/extend')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Gia hạn thêm ngày thuê khi đang thuê (kiểm tra bảo hiểm TNDS, ngưỡng ODO bảo dưỡng & cảnh báo hụt suất)' })
  async extendRental(
    @Param('id') id: string,
    @Body() dto: ExtendRentalDto,
    @CurrentUser() user: any,
  ) {
    return this.rentalAgreementsService.extendRental(id, dto, user);
  }

  @Post('assign-vehicle')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Gán xe vật lý (biển số) cho mục hợp đồng trước khi giao xe' })
  async assignVehicle(@Body() dto: AssignVehicleDto, @CurrentUser() user: any) {
    return this.rentalAgreementsService.assignPhysicalVehicle(dto, user);
  }

  @Get(':id/items/:itemId/replacement-vehicles')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Xe sẵn sàng thay được cho một xe của hợp đồng: đúng trạm, cùng dòng hoặc giá bằng / cao hơn',
  })
  async findReplacementVehicles(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @CurrentUser() user: any,
  ) {
    return this.rentalAgreementsService.findReplacementVehicles(id, itemId, user);
  }

  @Post(':id/swap-vehicle')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Đổi xe tương đương hoặc phân khúc cao hơn trên hợp đồng (giữ nguyên đơn giá thuê)' })
  async swapVehicle(
    @Param('id') id: string,
    @Body() dto: SwapVehicleDto,
    @CurrentUser() user: any,
  ) {
    return this.rentalAgreementsService.swapVehicle(id, dto, user);
  }

  @Post('evaluate-overdue')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Quét mọi hợp đồng quá hạn (giờ trả đã hẹn cộng ân hạn) và mở hồ sơ sự cố khi quá thêm số giờ trong cấu hình' })
  async evaluateOverdue() {
    return this.rentalAgreementsService.evaluateOverdueAndIncidents();
  }

  @Put(':id/cancel')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Hủy hợp đồng thuê xe và tính toán hoàn 100% cọc hoặc mất cọc theo lý do' })
  async cancel(
    @Param('id') id: string,
    @Body('reason') reason?: string,
    @Body('cancel_reason') cancelReason?: CancelReason,
    @CurrentUser() user?: any,
  ) {
    return this.rentalAgreementsService.cancelBooking(
      id,
      reason,
      cancelReason || 'CUSTOMER_CANCELLED',
      user,
    );
  }
}
