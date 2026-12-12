import { Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { VehiclesService } from './vehicles.service';
import { VehicleGpsService } from './vehicle-gps.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { QueryVehicleDto } from './dto/query-vehicle.dto';
import { GpsPingDto } from './dto/gps-ping.dto';
import { UpdateGpsStatusDto } from './dto/update-gps-status.dto';
import { QueryGpsDto } from './dto/query-gps.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../core/auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Vehicles (Quản lý đội xe vật lý)')
@Controller('vehicles')
export class VehiclesController {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly vehicleGpsService: VehicleGpsService,
  ) {}

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Tìm kiếm danh sách xe (theo trạm, dòng xe, trạng thái, biển số)' })
  async findAll(@Query() query: QueryVehicleDto, @CurrentUser() user?: any) {
    return this.vehiclesService.findAll(query, user);
  }

  // Static route 'gps' MUST be declared before ':id'
  @Get('gps')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách định vị GPS đội xe (lọc theo chi nhánh, trạng thái GPS)' })
  async findAllGps(@Query() query: QueryGpsDto, @CurrentUser() user: any) {
    return this.vehicleGpsService.findAll(query, user);
  }

  @Get(':id/gps')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Chi tiết tọa độ và trạng thái GPS của 1 xe' })
  async findVehicleGps(@Param('id') id: string, @CurrentUser() user: any) {
    return this.vehicleGpsService.findOne(id, user);
  }

  @Post(':id/gps-ping')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Nhận tín hiệu ping GPS thời gian thực & tự động kiểm tra geofence (18km Đà Lạt)',
  })
  async pingGps(@Param('id') id: string, @Body() dto: GpsPingDto, @CurrentUser() user: any) {
    return this.vehicleGpsService.recordPing(id, dto, user);
  }

  @Put(':id/gps-status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xác nhận xử lý cảnh báo hoặc mô phỏng trạng thái GPS (Admin / Quản lý)' })
  async updateGpsStatus(
    @Param('id') id: string,
    @Body() dto: UpdateGpsStatusDto,
    @CurrentUser() user: any,
  ) {
    return this.vehicleGpsService.updateStatus(id, dto, user);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Xem chi tiết thông tin và lý lịch của 1 xe' })
  async findOne(@Param('id') id: string, @CurrentUser() user?: any) {
    return this.vehiclesService.findOne(id, user);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Thêm xe mới vào đội xe (Admin / Quản lý trạm)' })
  async create(@Body() dto: CreateVehicleDto, @CurrentUser() user: any) {
    return this.vehiclesService.create(dto, user);
  }

  @Put(':id/complete-cleaning')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Hoàn tất vệ sinh xe sau Check-in (CLEANING -> AVAILABLE)' })
  async completeCleaning(@Param('id') id: string, @CurrentUser() user: any) {
    return this.vehiclesService.completeCleaning(id, user);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật trạng thái / ODO / bảo hiểm của xe' })
  async update(@Param('id') id: string, @Body() dto: UpdateVehicleDto, @CurrentUser() user: any) {
    return this.vehiclesService.update(id, dto, user);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Xóa xe vật lý (chặn nếu đang RENTED/RESERVED/IN_TRANSIT; soft-delete DECOMMISSIONED nếu đã có lịch sử thuê)',
  })
  async remove(@Param('id') id: string, @CurrentUser() user: any) {
    return this.vehiclesService.remove(id, user);
  }
}
