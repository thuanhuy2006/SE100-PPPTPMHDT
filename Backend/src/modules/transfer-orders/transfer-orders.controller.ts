import { Controller, Get, Post, Put, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { TransferOrdersService } from './transfer-orders.service';
import { CreateTransferOrderDto } from './dto/create-transfer-order.dto';
import { UpdateTransferOrderDto } from './dto/update-transfer-order.dto';
import { DispatchTransferOrderDto } from './dto/dispatch-transfer.dto';
import { ReceiveTransferOrderDto } from './dto/receive-transfer.dto';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Transfer Orders (Điều chuyển xe giữa các chi nhánh)')
@Controller('transfer-orders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TransferOrdersController {
  constructor(private readonly transferOrdersService: TransferOrdersService) {}

  @Get('alerts')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Cảnh báo trạm chạm ngưỡng báo động gần đầy (>=85%) hoặc dòng xe sắp hết suất (FR-21)',
  })
  async getBalancingAlerts() {
    return this.transferOrdersService.getBranchBalancingAlerts();
  }

  @Get()
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách các lệnh điều chuyển xe' })
  @ApiQuery({ name: 'fromBranchId', required: false })
  @ApiQuery({ name: 'toBranchId', required: false })
  @ApiQuery({ name: 'status', required: false })
  async findAll(
    @Query('fromBranchId') fromBranchId?: string,
    @Query('toBranchId') toBranchId?: string,
    @Query('status') status?: string,
  ) {
    return this.transferOrdersService.findAll({ fromBranchId, toBranchId, status });
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xem chi tiết lệnh điều chuyển xe' })
  async findOne(@Param('id') id: string) {
    return this.transferOrdersService.findOne(id);
  }

  @Post()
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Khởi tạo lệnh điều chuyển bằng xe tải (kiểm tra không làm hụt suất đặt trước trạm nguồn & sức chứa trạm đích)',
  })
  async create(@Body() dto: CreateTransferOrderDto, @CurrentUser() user: any) {
    return this.transferOrdersService.createTransferOrder(dto, user.id);
  }

  @Put(':id')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật lệnh điều chuyển khi còn ở trạng thái PENDING (Admin / Quản lý)' })
  async update(@Param('id') id: string, @Body() dto: UpdateTransferOrderDto) {
    return this.transferOrdersService.updateTransferOrder(id, dto);
  }

  @Put(':id/approve')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Phê duyệt lệnh điều chuyển và kiểm tra cứng sức chứa trạm đích (Admin / Quản lý)' })
  async approve(@Param('id') id: string, @CurrentUser() user: any) {
    return this.transferOrdersService.approveTransferOrder(id, user.id);
  }

  @Put(':id/dispatch')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Ghi nhận ODO và xác nhận bốc xe lên xe tải xuất bến (Trạm nguồn)' })
  async dispatch(@Param('id') id: string, @Body() dto: DispatchTransferOrderDto) {
    return this.transferOrdersService.dispatchTransfer(id, dto);
  }

  @Put(':id/receive')
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Kiểm đếm, ghi nhận ODO/hiện trạng và hoàn tất tiếp nhận xe vào bãi (Trạm đích)',
  })
  async receive(@Param('id') id: string, @Body() dto: ReceiveTransferOrderDto) {
    return this.transferOrdersService.receiveTransfer(id, dto);
  }

  @Put(':id/cancel')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Hủy lệnh điều chuyển xe' })
  async cancel(@Param('id') id: string, @Body('reason') reason?: string) {
    return this.transferOrdersService.cancelTransferOrder(id, reason);
  }
}
