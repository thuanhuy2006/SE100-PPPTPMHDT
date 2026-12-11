import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class UpdateMaintenanceDto {
  @ApiPropertyOptional({ description: 'Tên gara bên ngoài' })
  @IsOptional()
  @IsString()
  garage_name?: string;

  @ApiPropertyOptional({ description: 'Hạng mục công việc bảo dưỡng / sửa chữa' })
  @IsOptional()
  @IsString()
  work_summary?: string;

  @ApiPropertyOptional({ description: 'Chi phí dự kiến cập nhật (VNĐ)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cost?: number;

  @ApiPropertyOptional({ description: 'Số ODO lúc đưa vào gara' })
  @IsOptional()
  @IsInt()
  @Min(0)
  odo_at_maintenance?: number;

  @ApiPropertyOptional({ description: 'Mốc ODO bảo dưỡng kỳ kế tiếp' })
  @IsOptional()
  @IsInt()
  @Min(0)
  next_maintenance_odo?: number;
}
