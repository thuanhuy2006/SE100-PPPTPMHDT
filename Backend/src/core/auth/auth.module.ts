import { Module, Global } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from './guards/optional-jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { MailService } from '../mail/mail.service';
import { OtpService } from './otp.service';

@Global()
@Module({
  // Mặc định 30 lần/phút mỗi IP cho từng API auth; mức riêng khai báo ở AuthController
  imports: [ThrottlerModule.forRoot([{ limit: 30, ttl: 60_000 }])],
  controllers: [AuthController],
  providers: [AuthService, MailService, OtpService, JwtAuthGuard, OptionalJwtAuthGuard, RolesGuard],
  exports: [AuthService, JwtAuthGuard, OptionalJwtAuthGuard, RolesGuard],
})
export class AuthModule {}
