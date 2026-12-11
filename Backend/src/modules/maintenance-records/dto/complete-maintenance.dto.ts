import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class CompleteMaintenanceDto {
  @ApiPropertyOptional({ description: 'Chi phí thực tế thanh toán cho gara ngoài (VNĐ)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cost?: number;

  @ApiPropertyOptional({ description: 'Cập nhật nội dung công việc đã thực hiện' })
  @IsOptional()
  @IsString()
  work_summary?: string;

  @ApiPropertyOptional({ description: 'Số ODO cập nhật khi nhận lại xe (nếu có)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  odo_at_maintenance?: number;

  @ApiPropertyOptional({ description: 'Mốc ODO bảo dưỡng kỳ kế tiếp (mặc định ODO + chu kỳ 2.000 km)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  next_maintenance_odo?: number;

  @ApiPropertyOptional({ description: 'Thời điểm hoàn tất bảo dưỡng (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  completed_at?: string;
}
