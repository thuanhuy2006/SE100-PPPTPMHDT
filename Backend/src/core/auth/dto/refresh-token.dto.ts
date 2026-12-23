import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class RefreshTokenDto {
  @ApiProperty({ description: 'Refresh token nhận được khi đăng nhập hoặc đăng ký' })
  @IsNotEmpty({ message: 'refresh_token không được để trống' })
  @IsString()
  refresh_token: string;
}
