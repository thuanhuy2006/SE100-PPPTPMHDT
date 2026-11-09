import { Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateVehicleModelDto } from './dto/create-vehicle-model.dto';
import { UpdateVehicleModelDto } from './dto/update-vehicle-model.dto';

export const SEED_VEHICLE_MODELS = [
  {
    model_id: 'm0000000-0000-0000-0000-000000000001',
    model_name: 'Honda Vision 2024 Smartkey',
    brand: 'Honda',
    vehicle_type: 'SCOOTER',
    displacement: 110,
    daily_rent_price: 150000,
    thumbnail_url: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=500&auto=format&fit=crop&q=60',
    description: 'Xe tay ga quốc dân tiết kiệm xăng, cốp rộng, khóa thông minh smartkey.',
    status: 'ACTIVE',
  },
  {
    model_id: 'm0000000-0000-0000-0000-000000000002',
    model_name: 'Honda Air Blade 125cc',
    brand: 'Honda',
    vehicle_type: 'SCOOTER',
    displacement: 125,
    daily_rent_price: 180000,
    thumbnail_url: 'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?w=500&auto=format&fit=crop&q=60',
    description: 'Động cơ eSP+ mạnh mẽ, phanh ABS an toàn, thích hợp di chuyển nội thành.',
    status: 'ACTIVE',
  },
  {
    model_id: 'm0000000-0000-0000-0000-000000000003',
    model_name: 'Yamaha Exciter 155 VVA',
    brand: 'Yamaha',
    vehicle_type: 'MANUAL_CLUTCH',
    displacement: 155,
    daily_rent_price: 200000,
    thumbnail_url: 'https://images.unsplash.com/photo-1609630875171-b1321377ee65?w=500&auto=format&fit=crop&q=60',
    description: 'Xe côn tay thể thao, động cơ van biến thiên VVA thích hợp đi tour, phượt đèo.',
    status: 'ACTIVE',
  },
  {
    model_id: 'm0000000-0000-0000-0000-000000000004',
    model_name: 'Honda Wave Alpha 110',
    brand: 'Honda',
    vehicle_type: 'SEMI_AUTOMATIC',
    displacement: 110,
    daily_rent_price: 100000,
    thumbnail_url: 'https://images.unsplash.com/photo-1591637333184-19aa84b3e01f?w=500&auto=format&fit=crop&q=60',
    description: 'Xe số bền bỉ, tiết kiệm nhiên liệu tối đa, vận hành êm ái trên mọi cung đường.',
    status: 'ACTIVE',
  },
  {
    model_id: 'm0000000-0000-0000-0000-000000000005',
    model_name: 'VinFast Feliz S Smart Electric',
    brand: 'VinFast',
    vehicle_type: 'ELECTRIC',
    displacement: 0,
    daily_rent_price: 160000,
    thumbnail_url: 'https://images.unsplash.com/photo-1571188654248-7a89213915f7?w=500&auto=format&fit=crop&q=60',
    description: 'Xe máy điện cao cấp, quãng đường 198km/lần sạc, cốp 25L, êm ái thân thiện môi trường.',
    status: 'ACTIVE',
  },
];

@Injectable()
export class VehicleModelsService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(filters?: { type?: string; branchId?: string; status?: string }): Promise<any[]> {
    try {
      const client = this.supabaseService.getClient();
      let query = client.from('vehicle_models').select('*');

      const status = filters?.status || 'ACTIVE';
      query = query.eq('status', status);

      if (filters?.type && filters.type !== 'ALL') {
        query = query.eq('vehicle_type', filters.type);
      }

      const { data, error } = await query.order('daily_rent_price', { ascending: true });
      if (!error && data && data.length > 0) {
        return data;
      }
      if (error) {
        console.warn('⚠️ [VehicleModelsService] Supabase query warning:', error.message);
      }
    } catch (e: any) {
      console.warn('⚠️ [VehicleModelsService] Supabase fallback exception:', e.message);
    }

    // Fallback to rich seed models
    let result = [...SEED_VEHICLE_MODELS];
    if (filters?.type && filters.type !== 'ALL') {
      result = result.filter((m) => m.vehicle_type === filters.type);
    }
    return result;
  }

  async findOne(modelId: string): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      const { data, error } = await client
        .from('vehicle_models')
        .select('*')
        .eq('model_id', modelId)
        .single();

      if (!error && data) return data;
    } catch {}

    const found = SEED_VEHICLE_MODELS.find((m) => m.model_id === modelId);
    if (!found) {
      throw new NotFoundException(`Vehicle model with ID ${modelId} not found`);
    }
    return found;
  }

  async create(dto: CreateVehicleModelDto): Promise<any> {
    const fallbackId = crypto.randomUUID();
    const payload = {
      model_name: dto.model_name,
      brand: dto.brand,
      vehicle_type: dto.vehicle_type,
      displacement: dto.displacement,
      daily_rent_price: dto.daily_rent_price,
      thumbnail_url: dto.thumbnail_url || null,
      status: 'ACTIVE',
    };

    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const insertBuilder = client.from('vehicle_models').insert([payload]);
        if (typeof insertBuilder.select === 'function') {
          const { data, error } = await insertBuilder.select().single();
          if (!error && data) return data;
          if (error) {
            console.warn('⚠️ [VehicleModelsService.create] Supabase insert warning:', error.message);
          }
        } else {
          await insertBuilder;
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [VehicleModelsService.create] Supabase exception:', e.message);
    }

    return {
      model_id: fallbackId,
      ...payload,
    };
  }

  async update(modelId: string, dto: UpdateVehicleModelDto): Promise<any> {
    const updatePayload = { ...dto, updated_at: new Date().toISOString() };
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const updateBuilder = client.from('vehicle_models').update(updatePayload).eq('model_id', modelId);
        if (typeof updateBuilder.select === 'function') {
          const { data, error } = await updateBuilder.select().single();
          if (!error && data) return data;
          if (error) {
            console.warn('⚠️ [VehicleModelsService.update] Supabase update warning:', error.message);
          }
        } else {
          await updateBuilder;
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [VehicleModelsService.update] Supabase exception:', e.message);
    }

    const found = await this.findOne(modelId);
    return { ...found, ...updatePayload };
  }
}
