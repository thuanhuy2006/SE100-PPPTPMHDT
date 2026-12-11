import { Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { BranchesService } from './branches.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';

@ApiTags('Branches (Chi nhánh)')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách các chi nhánh' })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  async findAll(@Query('includeInactive') includeInactive?: boolean) {
    return this.branchesService.findAll(includeInactive === true || String(includeInactive) === 'true');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Xem chi tiết một chi nhánh' })
  async findOne(@Param('id') id: string) {
    return this.branchesService.findOne(id);
  }

  @Get(':id/capacity')
  @ApiOperation({ summary: 'Kiểm tra tình trạng sức chứa bãi xe chi nhánh' })
  @ApiQuery({ name: 'additionalVehicles', required: false, type: Number, description: 'Số lượng xe dự kiến tiếp nhận thêm' })
  async checkCapacity(
    @Param('id') id: string,
    @Query('additionalVehicles') additionalVehicles?: number,
  ) {
    return this.branchesService.checkBranchCapacity(
      id,
      additionalVehicles !== undefined && additionalVehicles !== null ? Number(additionalVehicles) : 0,
    );
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo mới chi nhánh (Admin)' })
  async create(@Body() dto: CreateBranchDto) {
    return this.branchesService.create(dto);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật thông tin chi nhánh (Admin)' })
  async update(@Param('id') id: string, @Body() dto: UpdateBranchDto) {
    return this.branchesService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Ngưng hoạt động chi nhánh (soft-delete INACTIVE, chặn nếu còn xe/hợp đồng đang mở)' })
  async remove(@Param('id') id: string) {
    return this.branchesService.remove(id);
  }
}
