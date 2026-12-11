import { Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { StaffsService } from './staffs.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import { UpdateStaffDto } from './dto/update-staff.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Staffs (Nhân sự & Phân quyền)')
@Controller('staffs')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StaffsController {
  constructor(private readonly staffsService: StaffsService) {}

  @Get()
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh sách nhân viên' })
  @ApiQuery({ name: 'branchId', required: false })
  async findAll(@Query('branchId') branchId?: string, @CurrentUser() user?: any) {
    return this.staffsService.findAll(branchId, user);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xem chi tiết nhân viên' })
  async findOne(@Param('id') id: string, @CurrentUser() user?: any) {
    return this.staffsService.findOne(id, user);
  }

  @Post()
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Thêm mới nhân viên và gán quyền (Admin)' })
  async create(@Body() dto: CreateStaffDto) {
    return this.staffsService.create(dto);
  }

  @Put(':id')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật nhân viên (Admin / Quản lý trạm)' })
  async update(@Param('id') id: string, @Body() dto: UpdateStaffDto, @CurrentUser() user?: any) {
    return this.staffsService.update(id, dto, user);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Khóa tài khoản nhân viên (soft-delete INACTIVE, chặn tự xóa chính mình)' })
  async remove(@Param('id') id: string, @CurrentUser() user: any) {
    return this.staffsService.remove(id, user);
  }
}
