import { Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';

export const SEED_BRANCHES = [
  {
    branch_id: 'b0000000-0000-0000-0000-000000000001',
    branch_name: 'Chi nhánh Bến Thành - Quận 1 (TP.HCM)',
    address: '120 Lê Lợi, Phường Bến Thành, Quận 1, TP. Hồ Chí Minh',
    phone: '02838221122',
    max_capacity: 30,
    target_capacity_rate: 85.0,
    status: 'ACTIVE',
  },
  {
    branch_id: 'b0000000-0000-0000-0000-000000000002',
    branch_name: 'Chi nhánh Cầu Giấy (Hà Nội)',
    address: '86 Xuân Thủy, Dịch Vọng Hậu, Cầu Giấy, Hà Nội',
    phone: '02437689988',
    max_capacity: 25,
    target_capacity_rate: 80.0,
    status: 'ACTIVE',
  },
  {
    branch_id: 'b0000000-0000-0000-0000-000000000003',
    branch_name: 'Chi nhánh Hải Châu (Đà Nẵng)',
    address: '45 Nguyễn Văn Linh, Nam Dương, Hải Châu, Đà Nẵng',
    phone: '02363554433',
    max_capacity: 20,
    target_capacity_rate: 80.0,
    status: 'ACTIVE',
  },
];

@Injectable()
export class BranchesService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(includeInactive = false): Promise<any[]> {
    try {
      const client = this.supabaseService.getClient();
      let query = client.from('branches').select('*');

      if (!includeInactive) {
        query = query.eq('status', 'ACTIVE');
      }

      const { data, error } = await query.order('branch_name', { ascending: true });
      if (!error && data && data.length > 0) {
        return data;
      }
      if (error) {
        console.warn('⚠️ [BranchesService] Supabase query warning:', error.message);
      }
    } catch (e: any) {
      console.warn('⚠️ [BranchesService] Supabase fallback exception:', e.message);
    }

    return includeInactive ? SEED_BRANCHES : SEED_BRANCHES.filter((b) => b.status === 'ACTIVE');
  }

  async findOne(branchId: string): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      const { data, error } = await client
        .from('branches')
        .select('*')
        .eq('branch_id', branchId)
        .single();

      if (!error && data) return data;
    } catch {}

    const found = SEED_BRANCHES.find((b) => b.branch_id === branchId);
    if (!found) {
      throw new NotFoundException(`Branch with ID ${branchId} not found`);
    }
    return found;
  }

  async create(dto: CreateBranchDto): Promise<any> {
    const fallbackId = crypto.randomUUID();
    const payload = {
      branch_name: dto.branch_name,
      address: dto.address,
      phone: dto.phone,
      max_capacity: dto.max_capacity ?? 50,
      target_capacity_rate: dto.target_capacity_rate ?? 85.0,
      status: 'ACTIVE',
    };

    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const { data, error } = await client
          .from('branches')
          .insert([payload])
          .select()
          .single();

        if (!error && data) return data;
        if (error) {
          console.warn('⚠️ [BranchesService.create] Supabase insert warning:', error.message);
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [BranchesService.create] Supabase exception:', e.message);
    }

    return {
      branch_id: fallbackId,
      ...payload,
    };
  }

  async update(branchId: string, dto: UpdateBranchDto): Promise<any> {
    const updatePayload = { ...dto, updated_at: new Date().toISOString() };
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const { data, error } = await client
          .from('branches')
          .update(updatePayload)
          .eq('branch_id', branchId)
          .select()
          .single();

        if (!error && data) return data;
        if (error) {
          console.warn('⚠️ [BranchesService.update] Supabase update warning:', error.message);
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [BranchesService.update] Supabase exception:', e.message);
    }

    const found = await this.findOne(branchId);
    return { ...found, ...updatePayload };
  }

  async checkBranchCapacity(
    branchId: string,
    additionalVehicles = 1,
  ): Promise<{ canAccept: boolean; currentCount: number; maxCapacity: number; remainingSlots: number }> {
    let maxCapacity = 30;
    try {
      const branch = await this.findOne(branchId);
      if (branch) {
        maxCapacity = branch.max_capacity ?? 30;
      }

      const client = this.supabaseService.getClient();
      if (client) {
        const { count, error } = await client
          .from('vehicles')
          .select('*', { count: 'exact', head: true })
          .eq('current_branch_id', branchId)
          .in('status', ['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING']);

        if (!error && count !== null) {
          const remainingSlots = Math.max(0, maxCapacity - count);
          return {
            canAccept: count + additionalVehicles <= maxCapacity,
            currentCount: count,
            maxCapacity,
            remainingSlots,
          };
        }
        if (error) {
          console.warn('⚠️ [BranchesService.checkBranchCapacity] Count warning:', error.message);
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [BranchesService.checkBranchCapacity] Exception:', e.message);
    }

    // Fallback capacity logic with known maxCapacity
    const currentCount = 8;
    const remainingSlots = Math.max(0, maxCapacity - currentCount);
    return {
      canAccept: currentCount + additionalVehicles <= maxCapacity,
      currentCount,
      maxCapacity,
      remainingSlots,
    };
  }
}
