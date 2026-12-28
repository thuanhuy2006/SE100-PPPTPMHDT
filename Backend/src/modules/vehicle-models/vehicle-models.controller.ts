import { Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { VehicleModelsService } from './vehicle-models.service';
import { CreateVehicleModelDto } from './dto/create-vehicle-model.dto';
import { UpdateVehicleModelDto } from './dto/update-vehicle-model.dto';
import { CreateModelPhotoUploadUrlDto } from './dto/create-model-photo-upload-url.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Vehicle Models (Dòng xe & Bảng giá)')
@Controller('vehicle-models')
export class VehicleModelsController {
  constructor(private readonly vehicleModelsService: VehicleModelsService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các dòng xe (Catalog cho khách và admin)' })
  @ApiQuery({ name: 'type', required: false, enum: ['SCOOTER', 'SEMI_AUTOMATIC', 'MANUAL_CLUTCH', 'ELECTRIC'] })
  @ApiQuery({ name: 'branchId', required: false, type: String })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean, description: 'Bao gồm cả dòng xe đã ngưng kinh doanh (INACTIVE)' })
  async findAll(
    @Query('type') type?: string,
    @Query('branchId') branchId?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.vehicleModelsService.findAll({
      type,
      branchId,
      includeInactive: includeInactive === 'true',
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết thông số dòng xe' })
  async findOne(@Param('id') id: string) {
    return this.vehicleModelsService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Thêm mới mẫu xe & giá niêm yết (Admin)' })
  async create(@Body() dto: CreateVehicleModelDto) {
    return this.vehicleModelsService.create(dto);
  }

  @Post('photos/upload-url')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cấp link tải ảnh dòng xe lên kho công khai vehicle-images (Admin)' })
  async createPhotoUploadUrl(@Body() dto: CreateModelPhotoUploadUrlDto) {
    return this.vehicleModelsService.createPhotoUploadUrl(dto);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật dòng xe & đơn giá (Admin)' })
  async update(@Param('id') id: string, @Body() dto: UpdateVehicleModelDto, @CurrentUser() user: any) {
    return this.vehicleModelsService.update(id, dto, user);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xóa dòng xe (Admin — chặn nếu đang có xe vật lý thuộc dòng này)' })
  async remove(@Param('id') id: string) {
    return this.vehicleModelsService.remove(id);
  }
}
