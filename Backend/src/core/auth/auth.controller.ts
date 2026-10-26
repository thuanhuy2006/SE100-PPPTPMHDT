import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentUser } from './decorators/current-user.decorator';

@ApiTags('Auth & Identity')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy thông tin tài khoản hiện tại (Staff hoặc Customer)' })
  async getMe(@CurrentUser() user: any) {
    // TODO: Trả về profile chi tiết bao gồm quyền hạn (Role), Chi nhánh làm việc (nếu là nhân viên)
    return this.authService.getCurrentUserProfile(user.id);
  }
}
