import { Controller, Get, Post, Put, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { RentalAgreementsService } from './rental-agreements.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { AssignVehicleDto } from './dto/assign-vehicle.dto';
import { QueryAgreementDto } from './dto/query-agreement.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';

@ApiTags('Rental Agreements (Đặt xe & Quản lý Hợp đồng)')
@Controller('rental-agreements')
export class RentalAgreementsController {
  constructor(private readonly rentalAgreementsService: RentalAgreementsService) {}

  @Get('check-availability')
  @ApiOperation({ summary: 'Kiểm tra tồn khả dụng của Dòng xe theo khoảng thời gian tại trạm nhận' })
  @ApiQuery({ name: 'branchId', required: true })
  @ApiQuery({ name: 'modelId', required: true })
  @ApiQuery({ name: 'pickupAt', required: true })
  @ApiQuery({ name: 'returnAt', required: true })
  @ApiQuery({ name: 'quantity', required: false, type: Number })
  async checkAvailability(
    @Query('branchId') branchId: string,
    @Query('modelId') modelId: string,
    @Query('pickupAt') pickupAt: string,
    @Query('returnAt') returnAt: string,
    @Query('quantity') quantity?: number,
  ) {
    return this.rentalAgreementsService.checkModelAvailability(
      branchId,
      modelId,
      pickupAt,
      returnAt,
      quantity ? Number(quantity) : 1,
    );
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách các hợp đồng thuê xe' })
  async findAll(@Query() query: QueryAgreementDto) {
    return this.rentalAgreementsService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết hợp đồng thuê xe (Dành cho Khách hàng & Nhân viên)' })
  async findOne(@Param('id') id: string) {
    return this.rentalAgreementsService.findOne(id);
  }

  @Post('booking')
  @ApiOperation({ summary: 'Tạo đơn đặt xe mới (Khách hàng / Nhân viên)' })
  async createBooking(@Body() dto: CreateBookingDto) {
    return this.rentalAgreementsService.createBooking(dto);
  }

  @Post(':id/confirm-deposit')
  @ApiOperation({ summary: 'Xác nhận thanh toán tiền cọc 30% cho hợp đồng giữ xe' })
  async confirmDeposit(@Param('id') id: string, @Body('transactionId') transactionId?: string) {
    return this.rentalAgreementsService.confirmDeposit(id, transactionId);
  }

  @Post('assign-vehicle')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Gán xe vật lý (biển số) cho mục hợp đồng trước khi giao xe' })
  async assignVehicle(@Body() dto: AssignVehicleDto) {
    return this.rentalAgreementsService.assignPhysicalVehicle(dto);
  }

  @Put(':id/cancel')
  @ApiOperation({ summary: 'Hủy hợp đồng thuê xe' })
  async cancel(@Param('id') id: string, @Body('reason') reason?: string) {
    return this.rentalAgreementsService.cancelBooking(id, reason);
  }
}
