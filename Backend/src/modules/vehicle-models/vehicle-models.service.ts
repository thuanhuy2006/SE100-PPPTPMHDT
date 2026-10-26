import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateVehicleModelDto } from './dto/create-vehicle-model.dto';
import { UpdateVehicleModelDto } from './dto/update-vehicle-model.dto';

/**
 * ============================================================================
 * VEHICLE MODELS SERVICE
 * ============================================================================
 * Assigned to: SANG
 * Domain: Vehicle Catalog & Pricing Definition
 * ============================================================================
 */
@Injectable()
export class VehicleModelsService {
  constructor(private supabaseService: SupabaseService) {}

  /**
   * TODO [VMODEL-01] List vehicle models with optional catalog filters
   * Assigned to: SANG
   *
   * Objective:
   * Provide the public catalog of motorcycle models with prices and specs.
   *
   * Steps:
   * 1. Query table `vehicle_models`.
   * 2. Apply filters:
   *    - `type` (SCOOTER, SEMI_AUTOMATIC, MANUAL_CLUTCH, ELECTRIC) if provided.
   *    - `status` (default to 'ACTIVE' for public client).
   * 3. Order by `daily_rent_price` ascending.
   * 4. Return array of model records.
   */
  async findAll(filters?: { type?: string; branchId?: string; status?: string }): Promise<any[]> {
    throw new NotImplementedException('TODO [VMODEL-01]: Implement findAll vehicle models');
  }

  /**
   * TODO [VMODEL-02] Get vehicle model details by ID
   * Assigned to: SANG
   *
   * Steps:
   * 1. Query table `vehicle_models` where `model_id = modelId`.
   * 2. If not found, throw NotFoundException('Vehicle model not found').
   * 3. Return model record.
   */
  async findOne(modelId: string): Promise<any> {
    throw new NotImplementedException('TODO [VMODEL-02]: Implement findOne vehicle model');
  }

  /**
   * TODO [VMODEL-03] Create new vehicle model
   * Assigned to: SANG
   *
   * Steps:
   * 1. Insert `dto` into `vehicle_models` table.
   * 2. Return created model record.
   */
  async create(dto: CreateVehicleModelDto): Promise<any> {
    throw new NotImplementedException('TODO [VMODEL-03]: Implement create vehicle model');
  }

  /**
   * TODO [VMODEL-04] Update existing vehicle model and pricing
   * Assigned to: SANG
   *
   * Steps:
   * 1. Update `vehicle_models` table where `model_id = modelId`.
   * 2. Return updated model record.
   */
  async update(modelId: string, dto: UpdateVehicleModelDto): Promise<any> {
    throw new NotImplementedException('TODO [VMODEL-04]: Implement update vehicle model');
  }
}
