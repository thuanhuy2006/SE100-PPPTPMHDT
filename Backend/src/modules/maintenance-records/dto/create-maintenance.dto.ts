import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class CreateMaintenanceDto {
  @ApiProperty({ description: 'ID xe vật lý cần gửi gara ngoài bảo dưỡng/sửa chữa' })
  @IsNotEmpty()
  @IsUUID()
  vehicle_id: string;

  @ApiPropertyOptional({ description: 'ID chi nhánh quản lý (mặc định lấy theo current_branch_id của xe)' })
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  @ApiProperty({ description: 'Tên gara / đơn vị sửa chữa bên ngoài' })
  @IsNotEmpty()
  @IsString()
  garage_name: string;

  @ApiProperty({ description: 'Hạng mục công việc bảo dưỡng / sửa chữa' })
  @IsNotEmpty()
  @IsString()
  work_summary: string;

  @ApiPropertyOptional({ description: 'Chi phí dự kiến (VNĐ)', default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cost?: number;

  @ApiPropertyOptional({ description: 'Số ODO tại thời điểm đưa vào gara (mặc định lấy ODO hiện tại của xe)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  odo_at_maintenance?: number;

  @ApiPropertyOptional({ description: 'Mốc ODO bảo dưỡng kỳ kế tiếp (mặc định ODO + 2.000 km)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  next_maintenance_odo?: number;

  @ApiPropertyOptional({ description: 'Thời điểm gửi xe vào gara (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  started_at?: string;
}
