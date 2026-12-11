import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { SchedulerService } from './scheduler.service';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { Roles } from '../../core/auth/decorators/roles.decorator';

@ApiTags('Scheduler (Cảnh báo tự động)')
@Controller('scheduler')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SchedulerController {
  constructor(private readonly schedulerService: SchedulerService) {}

  @Get('alerts')
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tổng hợp cảnh báo bảo hiểm, bảo dưỡng ODO, quá hạn trả xe & nợ quá hạn (ADMIN)' })
  async getAlerts() {
    return this.schedulerService.getAlertsSummary();
  }
}
