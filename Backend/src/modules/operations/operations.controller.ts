import { Controller, Get, Post, Body, Param, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { OperationsService } from './operations.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';
import { CheckinAgreementDto } from './dto/checkin.dto';
import { CalculateSurchargeDto } from './dto/calculate-surcharge.dto';
import { CreateInspectionPhotoUploadUrlDto } from './dto/create-inspection-photo-upload-url.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Operations (Bàn giao & Nhận lại xe tại trạm)')
@Controller('operations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class OperationsController {
  constructor(private readonly operationsService: OperationsService) {}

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

  @Post('calculate-surcharge')
  @ApiOperation({ summary: 'Báo giá phụ thu và phí phạt khi nhận lại xe' })
  async calculateSurcharge(@Body() dto: CalculateSurchargeDto) {
    return this.operationsService.calculateCheckinSurcharge(dto);
  }

  @Post('checkout')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Thực hiện thủ tục Check-out bàn giao xe cho khách' })
  async checkout(@Body() dto: CheckoutAgreementDto, @CurrentUser() user: any) {
    return this.operationsService.checkoutAgreement(dto, user.id, user);
  }

  @Post('checkin')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Thực hiện thủ tục Check-in tiếp nhận trả xe và kiểm tra hư hại' })
  async checkin(@Body() dto: CheckinAgreementDto, @CurrentUser() user: any) {
    return this.operationsService.checkinAgreement(dto, user.id, user);
  }
}
