import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateVehicleModelDto } from './dto/create-vehicle-model.dto';
import { UpdateVehicleModelDto } from './dto/update-vehicle-model.dto';

@Injectable()
export class VehicleModelsService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(filters?: { type?: string; branchId?: string; status?: string }): Promise<any[]> {
    try {
      const client = this.supabaseService.getClient();
      if (!client) return [];

      let query = client.from('vehicle_models').select('*');

      const status = filters?.status || 'ACTIVE';
      query = query.eq('status', status);

      if (filters?.type && filters.type !== 'ALL') {
        query = query.eq('vehicle_type', filters.type);
      }

      const { data, error } = await query.order('daily_rent_price', { ascending: true });
      if (error) {
        console.warn('⚠️ [VehicleModelsService.findAll] Supabase query warning:', error.message);
        return [];
      }
      return data || [];
    } catch (e: any) {
      console.warn('⚠️ [VehicleModelsService.findAll] Supabase exception:', e.message);
      return [];
    }
  }

  async findOne(modelId: string): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new NotFoundException(`Vehicle model with ID ${modelId} not found`);
    }

    const { data, error } = await client
      .from('vehicle_models')
      .select('*')
      .eq('model_id', modelId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Vehicle model with ID ${modelId} not found in Supabase`);
    }

    return data;
  }

  async create(dto: CreateVehicleModelDto): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const payload = {
      model_name: dto.model_name,
      brand: dto.brand,
      vehicle_type: dto.vehicle_type,
      displacement: dto.displacement,
      daily_rent_price: dto.daily_rent_price,
      thumbnail_url: dto.thumbnail_url || null,
      status: 'ACTIVE',
    };

    const { data, error } = await client
      .from('vehicle_models')
      .insert([payload])
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể tạo dòng xe mới: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }

  async update(modelId: string, dto: UpdateVehicleModelDto): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const updatePayload = { ...dto, updated_at: new Date().toISOString() };
    const { data, error } = await client
      .from('vehicle_models')
      .update(updatePayload)
      .eq('model_id', modelId)
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể cập nhật dòng xe: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }

  async remove(modelId: string): Promise<{ success: boolean; message: string }> {
    await this.findOne(modelId);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const { data: linkedVehicles } = await client
      .from('vehicles')
      .select('vehicle_id')
      .eq('model_id', modelId)
      .limit(1);

    if (linkedVehicles && linkedVehicles.length > 0) {
      throw new ConflictException(
        'Không thể xóa dòng xe đang có xe vật lý trực thuộc. Vui lòng chuyển trạng thái INACTIVE hoặc xóa xe vật lý trước.',
      );
    }

    const { error } = await client.from('vehicle_models').delete().eq('model_id', modelId);
    if (error) {
      throw new BadRequestException(`Không thể xóa dòng xe: ${error.message}`);
    }

    return {
      success: true,
      message: `Dòng xe '${modelId}' đã được xóa thành công`,
    };
  }
}
