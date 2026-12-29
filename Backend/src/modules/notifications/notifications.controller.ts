import { Controller, Get, Sse, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@Controller('notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @Roles('ADMIN', 'MANAGER', 'STAFF')
  @ApiOperation({ summary: 'Mục mới 7 ngày gần nhất cho toast, chuông và badge (MANAGER/STAFF theo chi nhánh)' })
  async findRecent(@CurrentUser() user: any) {
    return this.notificationsService.findRecent(user);
  }

  @Sse('stream')
  @Roles('ADMIN', 'MANAGER', 'STAFF', 'CUSTOMER')
  @ApiOperation({ summary: 'Luồng tín hiệu realtime (SSE): nhóm dữ liệu nào vừa đổi, theo đúng chi nhánh / đúng khách' })
  stream(@CurrentUser() user: any) {
    return this.notificationsService.stream(user);
  }
}
