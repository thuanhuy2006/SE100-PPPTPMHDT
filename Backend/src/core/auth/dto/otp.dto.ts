import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MinLength } from 'class-validator';
import {
  ResetPasswordDto as IResetPasswordDto,
  SendOtpDto as ISendOtpDto,
  VerifyOtpDto as IVerifyOtpDto,
} from '@shared/types';

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class SendOtpDto implements ISendOtpDto {
  @ApiProperty({ description: 'Email nhận mã OTP', example: 'thuan.nguyen@example.com' })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Định dạng Email không hợp lệ' })
  email: string;
}

export class VerifyOtpDto extends SendOtpDto implements IVerifyOtpDto {
  @ApiProperty({ description: 'Mã OTP 6 số gửi về email', example: '123456' })
  @Matches(/^\d{6}$/, { message: 'Mã OTP gồm 6 chữ số' })
  otpCode: string;
}

export class ResetPasswordDto extends VerifyOtpDto implements IResetPasswordDto {
  @ApiProperty({ description: 'Mật khẩu mới (ít nhất 6 ký tự)', example: '123456' })
  @IsString()
  @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
  newPassword: string;
}
