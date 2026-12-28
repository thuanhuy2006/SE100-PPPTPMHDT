import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../core/auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { UpdateSystemSettingsDto } from './dto/update-system-settings.dto';
import { SystemSettingsService } from './system-settings.service';

@ApiTags('System Settings (Cấu hình hệ thống)')
@Controller('settings')
export class SystemSettingsController {
  constructor(private readonly systemSettingsService: SystemSettingsService) {}

  @Get('public')
  @ApiOperation({ summary: 'Tỷ lệ cọc và thời gian giữ chỗ cho hai web (không cần đăng nhập)' })
  async getPublic() {
    return this.systemSettingsService.getPublic();
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Toàn bộ tham số nghiệp vụ (Admin)' })
  async get() {
    return this.systemSettingsService.get();
  }

  @Put()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Đổi tham số nghiệp vụ, có ghi nhật ký (Admin)' })
  async update(@Body() dto: UpdateSystemSettingsDto, @CurrentUser() user: any) {
    return this.systemSettingsService.update(dto, user);
  }
}
