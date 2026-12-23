import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { MaintenanceRecordsService } from './maintenance-records.service';
import { CreateMaintenanceDto } from './dto/create-maintenance.dto';
import { UpdateMaintenanceDto } from './dto/update-maintenance.dto';
import { CompleteMaintenanceDto } from './dto/complete-maintenance.dto';
import { QueryMaintenanceDto } from './dto/query-maintenance.dto';

@ApiTags('Maintenance Records (Bảo dưỡng / Sửa chữa gara ngoài)')
@Controller('maintenance-records')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class MaintenanceRecordsController {
  constructor(private readonly maintenanceRecordsService: MaintenanceRecordsService) {}

  @Get()
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({
    summary: 'Danh sách phiếu gửi bảo dưỡng/sửa chữa gara ngoài (lọc theo xe, chi nhánh, trạng thái, khoảng ngày)',
  })
  async findAll(@Query() query: QueryMaintenanceDto, @CurrentUser() user: any) {
    return this.maintenanceRecordsService.findAll(query, user);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({ summary: 'Chi tiết một phiếu bảo dưỡng/sửa chữa gara ngoài' })
  async findOne(@Param('id') id: string, @CurrentUser() user: any) {
    return this.maintenanceRecordsService.findOne(id, user);
  }

  @Post()
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({
    summary: 'Tạo phiếu gửi gara ngoài và tự động chuyển xe sang trạng thái MAINTENANCE',
  })
  async create(@Body() dto: CreateMaintenanceDto, @CurrentUser() user: any) {
    return this.maintenanceRecordsService.create(dto, user);
  }

  @Put(':id')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({
    summary: 'Cập nhật tên gara, hạng mục công việc, chi phí dự kiến khi phiếu đang IN_PROGRESS',
  })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateMaintenanceDto,
    @CurrentUser() user: any,
  ) {
    return this.maintenanceRecordsService.update(id, dto, user);
  }

  @Put(':id/complete')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({
    summary:
      'Hoàn tất phiếu bảo dưỡng: ghi nhận chi phí thực tế, cập nhật last_maintenance_odo và trả xe về AVAILABLE',
  })
  async complete(
    @Param('id') id: string,
    @Body() dto: CompleteMaintenanceDto,
    @CurrentUser() user: any,
  ) {
    return this.maintenanceRecordsService.complete(id, dto, user);
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({
    summary: 'Hủy phiếu bảo dưỡng tạo nhầm (CANCELLED) khi đang IN_PROGRESS và trả xe về AVAILABLE',
  })
  async cancel(@Param('id') id: string, @CurrentUser() user: any) {
    return this.maintenanceRecordsService.cancel(id, user);
  }
}
