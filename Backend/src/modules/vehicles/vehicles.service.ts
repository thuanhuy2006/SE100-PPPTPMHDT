import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { QueryVehicleDto } from './dto/query-vehicle.dto';

@Injectable()
export class VehiclesService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(query?: QueryVehicleDto): Promise<any[]> {
    const client = this.supabaseService.getClient();
    if (!client) {
      return [];
    }

    try {
      let q = client
        .from('vehicles')
        .select('*, model:vehicle_models(*), branch:branches(*)');

      if (query?.branchId) q = q.eq('current_branch_id', query.branchId);
      if (query?.modelId) q = q.eq('model_id', query.modelId);
      if (query?.status) q = q.eq('status', query.status);
      if (query?.licensePlate) q = q.ilike('license_plate', `%${query.licensePlate}%`);

      const { data, error } = await q.order('created_at', { ascending: false });

      if (error) {
        console.warn('⚠️ [VehiclesService.findAll] Supabase query warning:', error.message);
        return [];
      }

      // Return exactly what is in Supabase (empty array if 0 rows in database)
      return data || [];
    } catch (e: any) {
      console.warn('⚠️ [VehiclesService.findAll] Supabase exception:', e.message);
      return [];
    }
  }

  async findOne(vehicleId: string): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new NotFoundException('Vehicle not found (No Supabase client)');
    }

    const { data, error } = await client
      .from('vehicles')
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .eq('vehicle_id', vehicleId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Vehicle with ID ${vehicleId} not found in Supabase`);
    }

    return data;
  }

  async create(dto: CreateVehicleDto): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const payload = {
      model_id: dto.model_id,
      current_branch_id: dto.current_branch_id,
      license_plate: dto.license_plate,
      odometer: dto.odometer || 0,
      status: dto.status || 'AVAILABLE',
      insurance_expiry_date: dto.insurance_expiry_date || null,
    };

    const { data, error } = await client
      .from('vehicles')
      .insert([payload])
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể tạo xe vật lý mới: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }

  async update(vehicleId: string, dto: UpdateVehicleDto): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const updatePayload: Record<string, any> = {};
    if (dto.model_id !== undefined) updatePayload.model_id = dto.model_id;
    if (dto.current_branch_id !== undefined) updatePayload.current_branch_id = dto.current_branch_id;
    if (dto.license_plate !== undefined) updatePayload.license_plate = dto.license_plate;
    if (dto.odometer !== undefined) updatePayload.odometer = dto.odometer;
    if (dto.status !== undefined) updatePayload.status = dto.status;
    if (dto.insurance_expiry_date !== undefined) updatePayload.insurance_expiry_date = dto.insurance_expiry_date;

    const { data, error } = await client
      .from('vehicles')
      .update(updatePayload)
      .eq('vehicle_id', vehicleId)
      .select('*, model:vehicle_models(*), branch:branches(*)')
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể cập nhật xe vật lý: ${error?.message || 'Lỗi không xác định'}`);
    }

    return data;
  }
}
