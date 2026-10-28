import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { LoginDto, QuickLoginDto } from './dto/login.dto';
import { RegisterCustomerDto } from './dto/register.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@ApiTags('Auth (Xác thực & Đăng nhập)')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @ApiOperation({ summary: 'Đăng nhập người dùng bằng Email/SĐT và Mật khẩu' })
  @ApiResponse({ status: 200, description: 'Đăng nhập thành công, trả về access_token và profile' })
  @ApiResponse({ status: 401, description: 'Tài khoản hoặc mật khẩu không chính xác' })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('register')
  @ApiOperation({ summary: 'Đăng ký tài khoản Khách hàng mới (Customer)' })
  @ApiResponse({ status: 201, description: 'Đăng ký thành công, tự động kích hoạt tài khoản' })
  @ApiResponse({ status: 409, description: 'Số điện thoại hoặc Email đã tồn tại' })
  async register(@Body() dto: RegisterCustomerDto) {
    return this.authService.registerCustomer(dto);
  }

  @Post('quick-login')
  @ApiOperation({ summary: '⚡ Đăng nhập nhanh 1-Click phục vụ Demo chấm điểm Giữa kỳ' })
  @ApiResponse({ status: 200, description: 'Chuyển đổi vai trò và đăng nhập tức thì' })
  async quickLogin(@Body() dto: QuickLoginDto) {
    const key = dto.role || dto.roleKey || 'CUSTOMER_A1';
    return this.authService.quickLogin(key);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy thông tin tài khoản hiện tại (Staff hoặc Customer)' })
  @ApiResponse({ status: 200, description: 'Thông tin tài khoản và phân quyền Role' })
  @ApiResponse({ status: 401, description: 'Chưa đăng nhập hoặc token không hợp lệ' })
  async getMe(@CurrentUser() user: any) {
    return this.authService.getCurrentUserProfile(user.id);
  }
}
