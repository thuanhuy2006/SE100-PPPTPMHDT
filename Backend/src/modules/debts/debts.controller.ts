import { Controller, Get, Post, Put, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { DebtsService } from './debts.service';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';

@ApiTags('Debts (Công nợ bồi thường & Phạt vi phạm)')
@Controller('debts')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DebtsController {
  constructor(private readonly debtsService: DebtsService) {}

  @Get()
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh sách các khoản nợ phải thu' })
  @ApiQuery({ name: 'customerId', required: false })
  @ApiQuery({ name: 'status', required: false, enum: ['UNPAID', 'PAID', 'CANCELLED'] })
  async findAll(@Query('customerId') customerId?: string, @Query('status') status?: string) {
    return this.debtsService.findAll({ customerId, status });
  }

  @Get('summary')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tổng hợp số lượng và tổng tiền công nợ chưa thanh toán' })
  async getSummary() {
    return this.debtsService.getSummary();
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Chi tiết khoản nợ' })
  async findOne(@Param('id') id: string) {
    return this.debtsService.findOne(id);
  }

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo khoản công nợ mới (Admin / Quản lý trạm)' })
  async create(@Body() dto: CreateDebtDto) {
    return this.debtsService.create(dto);
  }

  @Put(':id')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật khoản nợ hoặc xác nhận đã thu nợ' })
  async update(@Param('id') id: string, @Body() dto: UpdateDebtDto) {
    return this.debtsService.update(id, dto);
  }
}
