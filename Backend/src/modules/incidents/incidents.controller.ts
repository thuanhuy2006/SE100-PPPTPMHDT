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
import { IncidentsService } from './incidents.service';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { ResolveIncidentDto } from './dto/resolve-incident.dto';
import { RecoverVehicleDto } from './dto/recover-vehicle.dto';
import { QueryIncidentDto } from './dto/query-incident.dto';
import { CreateIncidentPhotoUploadUrlDto } from './dto/create-incident-photo-upload-url.dto';

@ApiTags('Incidents (Biên bản sự cố & Quyết toán)')
@Controller('incidents')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class IncidentsController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Get()
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({ summary: 'Danh sách biên bản sự cố (lọc theo hợp đồng, chi nhánh, trạng thái)' })
  async findAll(@Query() query: QueryIncidentDto, @CurrentUser() user: any) {
    return this.incidentsService.findAll(query, user);
  }

  @Post('agreements/:agreementId/photos/upload-url')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({
    summary: 'Cấp Signed Upload URL tải ảnh sự cố lên kho incident-photos (BE1-13)',
  })
  async createPhotoUploadUrl(
    @Param('agreementId') agreementId: string,
    @Body() dto: CreateIncidentPhotoUploadUrlDto,
    @CurrentUser() user: any,
  ) {
    return this.incidentsService.createPhotoUploadUrl(agreementId, dto, user);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({ summary: 'Chi tiết một biên bản sự cố' })
  async findOne(@Param('id') id: string, @CurrentUser() user: any) {
    return this.incidentsService.findOne(id, user);
  }

  @Post()
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({ summary: 'Lập biên bản sự cố (tự động chuyển hợp đồng sang INCIDENT_PROCESSING)' })
  async create(@Body() dto: CreateIncidentDto, @CurrentUser() user: any) {
    return this.incidentsService.create(dto, user);
  }

  @Put(':id')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({ summary: 'Cập nhật thông tin minh chứng hoặc báo giá gara cho sự cố đang xử lý' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateIncidentDto,
    @CurrentUser() user: any,
  ) {
    return this.incidentsService.update(id, dto, user);
  }

  @Put(':id/resolve')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({
    summary:
      'Quyết toán sự cố của một xe (CONTINUE / SWAP_VEHICLE / TERMINATE_TRIP / VEHICLE_LOST) (Admin / Quản lý)',
  })
  async resolve(
    @Param('id') id: string,
    @Body() dto: ResolveIncidentDto,
    @CurrentUser() user: any,
  ) {
    return this.incidentsService.resolve(id, dto, user);
  }

  @Post(':id/vehicle-found')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({ summary: 'Nhận lại xe tìm thấy sau khi đã chốt mất (Admin / Quản lý)' })
  async recoverVehicle(
    @Param('id') id: string,
    @Body() dto: RecoverVehicleDto,
    @CurrentUser() user: any,
  ) {
    return this.incidentsService.recoverVehicle(id, dto, user);
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({ summary: 'Xóa biên bản nhập nhầm chưa quyết toán (Admin / Quản lý)' })
  async remove(@Param('id') id: string, @CurrentUser() user: any) {
    return this.incidentsService.remove(id, user);
  }
}
