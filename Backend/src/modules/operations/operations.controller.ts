import { Controller, Get, HttpCode, Post, Body, Param, Query, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { OperationsService } from './operations.service';
import { VehicleReturnService } from './vehicle-return.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';
import { CheckinAgreementDto } from './dto/checkin.dto';
import { ReturnPreviewDto } from './dto/return-preview.dto';
import { CreateInspectionPhotoUploadUrlDto } from './dto/create-inspection-photo-upload-url.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Operations (Bàn giao & Nhận lại xe tại trạm)')
@Controller('operations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class OperationsController {
  constructor(
    private readonly operationsService: OperationsService,
    private readonly vehicleReturnService: VehicleReturnService,
  ) {}

  @Get('inspections/:agreementId')
  @Roles('ADMIN', 'MANAGER', 'STAFF', 'CUSTOMER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xem Biên bản giao nhận (Phiếu giao & Phiếu nhận) theo hợp đồng' })
  async getInspection(@Param('agreementId') agreementId: string, @CurrentUser() user: any) {
    return this.operationsService.getInspection(agreementId, user);
  }

  @Post('inspections/:agreementId/photos/upload-url')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Cấp Signed Upload URL tải ảnh biên bản giao/nhận lên kho inspection-photos (BE2-11)',
  })
  async createInspectionPhotoUploadUrl(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @Body() dto: CreateInspectionPhotoUploadUrlDto,
    @CurrentUser() user: any,
  ) {
    return this.operationsService.createInspectionPhotoUploadUrl(agreementId, dto, user);
  }

  @Post('checkout')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Thực hiện thủ tục Check-out bàn giao xe cho khách' })
  async checkout(@Body() dto: CheckoutAgreementDto, @CurrentUser() user: any) {
    return this.operationsService.checkoutAgreement(dto, user.id, user);
  }

  @Get('returns')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Tìm hợp đồng còn xe ở ngoài theo biển số, số điện thoại hoặc mã hợp đồng (mọi trạm)',
  })
  async findReturnable(@Query('q') q: string | undefined, @CurrentUser() user: any) {
    return this.vehicleReturnService.findReturnable(q, user);
  }

  @Post('checkin/preview')
  @HttpCode(200)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xem trước số tiền phụ thu khi nhận xe, không ghi gì' })
  async previewCheckin(@Body() dto: ReturnPreviewDto, @CurrentUser() user: any) {
    return this.vehicleReturnService.preview(dto, user);
  }

  @Post('checkin')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Thực hiện thủ tục Check-in tiếp nhận trả xe và kiểm tra hư hại' })
  async checkin(@Body() dto: CheckinAgreementDto, @CurrentUser() user: any) {
    return this.vehicleReturnService.checkin(dto, user.id, user);
  }
}
