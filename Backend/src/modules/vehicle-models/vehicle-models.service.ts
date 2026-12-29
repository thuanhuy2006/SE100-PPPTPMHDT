import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  Optional,
} from '@nestjs/common';
import { ModelPhotoUploadUrlResponse } from '@shared/types';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { StorageService } from '../../core/supabase/storage.service';
import { buildStorageObjectPath } from '../../core/supabase/storage.helper';
import { applyWritePlan } from '../../core/supabase/write-plan';
import { AuditActor, auditLogOp } from '../audit-logs/audit-log.op';
import { CreateVehicleModelDto } from './dto/create-vehicle-model.dto';
import { UpdateVehicleModelDto } from './dto/update-vehicle-model.dto';
import { CreateModelPhotoUploadUrlDto } from './dto/create-model-photo-upload-url.dto';
import { publishChange } from '../../core/realtime/realtime-hub';

const MODEL_PHOTOS_BUCKET = 'vehicle-images';

@Injectable()
export class VehicleModelsService {
  constructor(
    private supabaseService: SupabaseService,
    @Optional() private readonly storageService?: StorageService,
  ) {}

  /** Cấp link để admin tải ảnh dòng xe từ máy lên kho công khai, kèm link xem để lưu vào `thumbnail_url`. */
  async createPhotoUploadUrl(
    dto: CreateModelPhotoUploadUrlDto = {},
  ): Promise<ModelPhotoUploadUrlResponse> {
    if (!this.storageService) {
      throw new BadRequestException('Kho lưu trữ ảnh chưa được cấu hình');
    }
    const upload = await this.storageService.createSignedUploadUrl(
      MODEL_PHOTOS_BUCKET,
      buildStorageObjectPath({
        segments: ['models'],
        prefix: 'model',
        contentType: dto.content_type,
      }),
    );
    return {
      ...upload,
      publicUrl: this.storageService.getPublicUrl(MODEL_PHOTOS_BUCKET, upload.path),
    };
  }

  async findAll(filters?: {
    type?: string;
    branchId?: string;
    status?: string;
    includeInactive?: boolean;
  }): Promise<any[]> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    let branchModelIds: string[] | null = null;
    if (filters?.branchId) {
      const { data: branchVehicles, error: bvErr } = await client
        .from('vehicles')
        .select('model_id')
        .eq('current_branch_id', filters.branchId)
        .neq('status', 'DECOMMISSIONED');

      if (bvErr) {
        throw new InternalServerErrorException(
          `Không thể lọc dòng xe theo chi nhánh: ${bvErr.message}`,
        );
      }

      branchModelIds = Array.from(
        new Set((branchVehicles || []).map((v: any) => v.model_id).filter(Boolean)),
      );
      if (branchModelIds.length === 0) {
        return [];
      }
    }

    let query = client.from('vehicle_models').select('*');

    if (filters?.status) {
      query = query.eq('status', filters.status);
    } else if (!filters?.includeInactive) {
      query = query.eq('status', 'ACTIVE');
    }

    if (filters?.type && filters.type !== 'ALL') {
      query = query.eq('vehicle_type', filters.type);
    }

    if (branchModelIds) {
      query = query.in('model_id', branchModelIds);
    }

    const { data, error } = await query.order('daily_rent_price', { ascending: true });
    if (error) {
      throw new InternalServerErrorException(
        `Không thể lấy danh sách dòng xe: ${error.message}`,
      );
    }
    return data || [];
  }

  async findOne(modelId: string): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new NotFoundException(`Không tìm thấy dòng xe có ID ${modelId}`);
    }

    const { data, error } = await client
      .from('vehicle_models')
      .select('*')
      .eq('model_id', modelId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy dòng xe có ID ${modelId} trên Supabase`);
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
      description: dto.description ?? null,
      description_en: dto.description_en || null,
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
    void publishChange(client, [{ table: 'vehicle_models' }]);

    return data;
  }

  async update(modelId: string, dto: UpdateVehicleModelDto, user?: AuditActor): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const updatePayload = { ...dto, updated_at: new Date().toISOString() };

    // [NV-06] Đổi giá thuê thì giá mới và dòng nhật ký phải cùng được ghi hoặc cùng không
    if (dto.daily_rent_price !== undefined) {
      const current = await this.findOne(modelId);
      const currentPrice = Number(current.daily_rent_price);
      if (currentPrice !== dto.daily_rent_price) {
        const { model_name } = current;
        await applyWritePlan(client, [
          {
            op: 'update',
            table: 'vehicle_models',
            label: 'đổi giá dòng xe',
            // Cột numeric(12,2) so theo chuỗi trong fn_apply_write_plan nên phải đủ hai số lẻ
            match: { model_id: modelId, daily_rent_price: currentPrice.toFixed(2) },
            min_rows: 1,
            values: updatePayload,
          },
          auditLogOp({
            user,
            action: 'UPDATE_MODEL_PRICE',
            entityType: 'VEHICLE_MODEL',
            entityId: modelId,
            before: { model_name, daily_rent_price: currentPrice },
            after: { model_name, daily_rent_price: dto.daily_rent_price },
          }),
        ]);
        return this.findOne(modelId);
      }
    }

    const { data, error } = await client
      .from('vehicle_models')
      .update(updatePayload)
      .eq('model_id', modelId)
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(`Không thể cập nhật dòng xe: ${error?.message || 'Lỗi không xác định'}`);
    }
    void publishChange(client, [{ table: 'vehicle_models' }]);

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
    void publishChange(client, [{ table: 'vehicle_models' }]);

    return {
      success: true,
      message: `Dòng xe '${modelId}' đã được xóa thành công`,
    };
  }
}
