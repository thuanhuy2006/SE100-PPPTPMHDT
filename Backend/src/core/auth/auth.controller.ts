import { Body, Controller, Get, Post, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterCustomerDto } from './dto/register.dto';
import { ResetPasswordDto, SendOtpDto, VerifyOtpDto } from './dto/otp.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { AuthThrottlerGuard } from './guards/auth-throttler.guard';

/** Mỗi IP: 10 lần/phút cho API kiểm tra mật khẩu, mã OTP; 5 lần/phút cho API gửi email. */
const CREDENTIAL_LIMIT = { default: { limit: 10, ttl: 60_000 } };
const EMAIL_LIMIT = { default: { limit: 5, ttl: 60_000 } };

@ApiTags('Auth (Xác thực & Đăng nhập)')
@ApiResponse({ status: 429, description: 'Gọi quá nhiều lần từ cùng một IP' })
@UseGuards(AuthThrottlerGuard)
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @Throttle(CREDENTIAL_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đăng nhập người dùng bằng Email/SĐT và Mật khẩu (Supabase Cloud Auth)' })
  @ApiResponse({ status: 200, description: 'Đăng nhập thành công, trả về access_token, refresh_token và profile' })
  @ApiResponse({ status: 401, description: 'Tài khoản hoặc mật khẩu không chính xác' })
  @ApiResponse({ status: 503, description: 'Mất kết nối tới dịch vụ xác thực Supabase' })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Gia hạn phiên đăng nhập bằng refresh_token (BE3-13)' })
  @ApiResponse({ status: 200, description: 'Gia hạn thành công, trả về cặp token mới và profile' })
  @ApiResponse({ status: 401, description: 'Refresh token không hợp lệ hoặc đã hết hạn' })
  @ApiResponse({ status: 503, description: 'Mất kết nối tới dịch vụ xác thực Supabase' })
  async refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refreshSession(dto.refresh_token);
  }

  @Post('otp/send')
  @Throttle(EMAIL_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Gửi mã OTP 6 số về email để xác thực khi đăng ký' })
  @ApiResponse({ status: 200, description: 'Đã gửi mã OTP (hiệu lực 5 phút)' })
  @ApiResponse({ status: 400, description: 'Gửi lại quá sớm (phải đợi 60 giây)' })
  @ApiResponse({ status: 409, description: 'Email đã được đăng ký' })
  async sendRegisterOtp(@Body() dto: SendOtpDto) {
    return this.authService.sendRegisterOtp(dto.email);
  }

  @Post('register')
  @Throttle(CREDENTIAL_LIMIT)
  @ApiOperation({ summary: 'Đăng ký tài khoản Khách hàng mới trên Supabase' })
  @ApiResponse({ status: 201, description: 'Đăng ký thành công, tự động kích hoạt tài khoản' })
  @ApiResponse({ status: 400, description: 'Mã OTP sai hoặc hết hạn' })
  @ApiResponse({ status: 409, description: 'Số điện thoại hoặc Email đã tồn tại' })
  async register(@Body() dto: RegisterCustomerDto) {
    return this.authService.registerCustomer(dto);
  }

  @Post('forgot-password')
  @Throttle(EMAIL_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Quên mật khẩu: gửi mã OTP đặt lại mật khẩu về email' })
  @ApiResponse({ status: 200, description: 'Luôn trả 200 (không lộ email có tồn tại hay không)' })
  async forgotPassword(@Body() dto: SendOtpDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Post('verify-reset-otp')
  @Throttle(CREDENTIAL_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Kiểm tra mã OTP quên mật khẩu trước khi nhập mật khẩu mới' })
  @ApiResponse({ status: 200, description: 'Mã OTP hợp lệ' })
  @ApiResponse({ status: 400, description: 'Mã OTP sai, hết hạn hoặc nhập sai quá 5 lần' })
  async verifyResetOtp(@Body() dto: VerifyOtpDto) {
    return this.authService.verifyResetOtp(dto);
  }

  @Post('reset-password')
  @Throttle(CREDENTIAL_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đặt lại mật khẩu bằng mã OTP email' })
  @ApiResponse({ status: 200, description: 'Đổi mật khẩu thành công' })
  @ApiResponse({ status: 400, description: 'Mã OTP sai, hết hạn hoặc nhập sai quá 5 lần' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Get('me')
  @SkipThrottle()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy thông tin tài khoản hiện tại (Staff hoặc Customer)' })
  @ApiResponse({ status: 200, description: 'Thông tin tài khoản và phân quyền Role' })
  @ApiResponse({ status: 401, description: 'Chưa đăng nhập hoặc token không hợp lệ' })
  async getMe(@CurrentUser() user: any) {
    return this.authService.getCurrentUserProfile(user.id);
  }
}
