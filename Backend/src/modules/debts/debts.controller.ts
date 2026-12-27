import { Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { DebtsService } from './debts.service';
import { TrafficFineService } from './traffic-fine.service';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Debts (Công nợ bồi thường & Phạt vi phạm)')
@Controller('debts')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DebtsController {
  constructor(
    private readonly debtsService: DebtsService,
    private readonly trafficFineService: TrafficFineService,
  ) {}

  @Post('scan-traffic-fines')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Quét phạt nguội tức thì & tự sinh công nợ TRAFFIC_FINE' })
  @ApiQuery({ name: 'license_plate', required: false, description: 'Chỉ quét 1 biển số' })
  async scanTrafficFines(
    @Query('license_plate') licensePlate?: string,
    @Body() body?: { license_plate?: string },
  ) {
    return this.trafficFineService.scanAndSyncTrafficFines(licensePlate || body?.license_plate);
  }

  @Get()
  @Roles('ADMIN', 'MANAGER', 'STAFF', 'CUSTOMER')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Lấy danh sách các khoản nợ phải thu (CUSTOMER chỉ xem nợ của mình; MANAGER/STAFF theo chi nhánh)',
  })
  @ApiQuery({ name: 'customerId', required: false })
  @ApiQuery({ name: 'status', required: false, enum: ['UNPAID', 'PAID', 'CANCELLED'] })
  async findAll(
    @CurrentUser() user: any,
    @Query('customerId') customerId?: string,
    @Query('status') status?: string,
  ) {
    const scopedCustomerId = this.debtsService.resolveCustomerScope(user, customerId);
    return this.debtsService.findAll({ customerId: scopedCustomerId, status }, user);
  }

  @Get('summary')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tổng hợp công nợ UNPAID (tổng tiền & số lượng, lọc theo chi nhánh với MANAGER/STAFF)' })
  @ApiQuery({ name: 'customerId', required: false })
  async getSummary(@CurrentUser() user: any, @Query('customerId') customerId?: string) {
    return this.debtsService.getSummary(customerId, user);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'STAFF', 'CUSTOMER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Chi tiết khoản nợ (CUSTOMER chỉ xem nợ của mình; MANAGER/STAFF theo chi nhánh)' })
  async findOne(@Param('id') id: string, @CurrentUser() user: any) {
    const debt = await this.debtsService.findOne(id, user);
    this.debtsService.resolveCustomerScope(user, debt.customer_id);
    return debt;
  }

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo khoản công nợ mới (Admin / Quản lý trạm)' })
  async create(@Body() dto: CreateDebtDto, @CurrentUser() user: any) {
    return this.debtsService.create(dto, user);
  }

  @Put(':id')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Cập nhật thông tin khoản nợ (không cho đặt PAID trực tiếp — phải thu qua POST /payments)',
  })
  async update(@Param('id') id: string, @Body() dto: UpdateDebtDto, @CurrentUser() user: any) {
    return this.debtsService.update(id, dto, user);
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Hủy (xóa mềm) khoản công nợ, tự mở khóa khách nếu hết nợ' })
  async remove(@Param('id') id: string, @CurrentUser() user: any) {
    return this.debtsService.cancel(id, user);
  }
}
