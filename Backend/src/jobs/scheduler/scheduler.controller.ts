import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { SchedulerService } from './scheduler.service';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';

@ApiTags('Scheduler (Cảnh báo tự động)')
@Controller('scheduler')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SchedulerController {
  constructor(private readonly schedulerService: SchedulerService) {}

  @Get('alerts')
  @Roles('ADMIN', 'MANAGER')
  @ApiBearerAuth()
  @ApiQuery({ name: 'branchId', required: false, description: 'Lọc theo chi nhánh (ADMIN)' })
  @ApiOperation({
    summary:
      'Tổng hợp cảnh báo bảo hiểm, bảo dưỡng ODO, quá hạn trả xe, nợ quá hạn & khoản chờ hoàn tiền (ADMIN, MANAGER)',
  })
  async getAlerts(@CurrentUser() user: any, @Query('branchId') branchId?: string) {
    return this.schedulerService.getAlertsSummary(user, branchId);
  }
}
