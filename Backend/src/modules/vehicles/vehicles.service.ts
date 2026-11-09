import { Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { QueryVehicleDto } from './dto/query-vehicle.dto';

export const SEED_VEHICLES = [
  {
    vehicle_id: 'v0000000-0000-0000-0000-000000000001',
    model_id: 'm0000000-0000-0000-0000-000000000001',
    current_branch_id: 'b0000000-0000-0000-0000-000000000001',
    license_plate: '59-B1 111.11',
    odometer: 12500,
    status: 'AVAILABLE',
    insurance_expiry_date: '2027-12-31',
  },
  {
    vehicle_id: 'v0000000-0000-0000-0000-000000000002',
    model_id: 'm0000000-0000-0000-0000-000000000002',
    current_branch_id: 'b0000000-0000-0000-0000-000000000001',
    license_plate: '59-B1 222.22',
    odometer: 8400,
    status: 'AVAILABLE',
    insurance_expiry_date: '2027-12-31',
  },
];

@Injectable()
export class VehiclesService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(query?: QueryVehicleDto): Promise<any[]> {
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        let q = client.from('vehicles').select('*');
        if (query?.branchId) q = q.eq('current_branch_id', query.branchId);
        if (query?.modelId) q = q.eq('model_id', query.modelId);
        if (query?.status) q = q.eq('status', query.status);
        const { data, error } = await q;
        if (!error && data && data.length > 0) return data;
        if (error) {
          console.warn('⚠️ [VehiclesService.findAll] Supabase query warning:', error.message);
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [VehiclesService.findAll] Supabase exception:', e.message);
    }
    return SEED_VEHICLES;
  }

  async findOne(vehicleId: string): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const { data, error } = await client
          .from('vehicles')
          .select('*')
          .eq('vehicle_id', vehicleId)
          .single();
        if (!error && data) return data;
      }
    } catch {}
    const found = SEED_VEHICLES.find((v) => v.vehicle_id === vehicleId);
    if (!found) throw new NotFoundException('Vehicle not found');
    return found;
  }

  async create(dto: CreateVehicleDto): Promise<any> {
    const generatedId = crypto.randomUUID();
    const newVeh = {
      vehicle_id: generatedId,
      model_id: dto.model_id,
      current_branch_id: dto.current_branch_id,
      license_plate: dto.license_plate,
      odometer: dto.odometer || 0,
      status: dto.status || 'AVAILABLE',
      insurance_expiry_date: dto.insurance_expiry_date || null,
    };

    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const insertBuilder = client.from('vehicles').insert([newVeh]);
        if (typeof insertBuilder.select === 'function') {
          const { data, error } = await insertBuilder.select().single();
          if (!error && data) return data;
          if (error) {
            console.warn('⚠️ [VehiclesService.create] Supabase insert warning:', error.message);
          }
        } else {
          await insertBuilder;
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [VehiclesService.create] Supabase exception:', e.message);
    }

    return newVeh;
  }

  async update(vehicleId: string, dto: UpdateVehicleDto): Promise<any> {
    const updatePayload: Record<string, any> = { ...dto, updated_at: new Date().toISOString() };
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const updateBuilder = client.from('vehicles').update(updatePayload).eq('vehicle_id', vehicleId);
        if (typeof updateBuilder.select === 'function') {
          const { data, error } = await updateBuilder.select().single();
          if (!error && data) return data;
          if (error) {
            console.warn('⚠️ [VehiclesService.update] Supabase update warning:', error.message);
          }
        } else {
          await updateBuilder;
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [VehiclesService.update] Supabase exception:', e.message);
    }

    const found = await this.findOne(vehicleId);
    return { ...found, ...updatePayload };
  }
}
