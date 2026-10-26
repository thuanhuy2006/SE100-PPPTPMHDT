import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { QueryVehicleDto } from './dto/query-vehicle.dto';

/**
 * ============================================================================
 * VEHICLES SERVICE
 * ============================================================================
 * Assigned to: SANG
 * Domain: Physical Fleet Management (Odometer, Status, Insurance, Branch location)
 * ============================================================================
 */
@Injectable()
export class VehiclesService {
  constructor(private supabaseService: SupabaseService) {}

  /**
   * TODO [VEHICLE-01] Query fleet with filters
   * Assigned to: SANG
   *
   * Objective:
   * Query physical vehicles based on filters (branch, model, status, license plate).
   *
   * Steps:
   * 1. Query table `vehicles` joining `vehicle_models` and `branches`.
   * 2. Apply filters: `branchId`, `modelId`, `status`, `licensePlate` (case-insensitive substring).
   * 3. Order by `created_at` descending.
   * 4. Return array of vehicle entities.
   */
  async findAll(query: QueryVehicleDto): Promise<any[]> {
    throw new NotImplementedException('TODO [VEHICLE-01]: Implement findAll vehicles');
  }

  /**
   * TODO [VEHICLE-02] Get vehicle detail
   * Assigned to: SANG
   *
   * Steps:
   * 1. Query `vehicles` table where `vehicle_id = vehicleId`.
   * 2. Join `vehicle_models` and `branches`.
   * 3. If not found, throw NotFoundException('Vehicle not found').
   * 4. Return vehicle entity.
   */
  async findOne(vehicleId: string): Promise<any> {
    throw new NotImplementedException('TODO [VEHICLE-02]: Implement findOne vehicle');
  }

  /**
   * TODO [VEHICLE-03] Register new vehicle into fleet
   * Assigned to: SANG
   *
   * Steps:
   * 1. Verify that `license_plate` is unique.
   * 2. Insert new vehicle into `vehicles` table with `odometer`, `current_branch_id`, `model_id`.
   * 3. Return created vehicle entity.
   */
  async create(dto: CreateVehicleDto): Promise<any> {
    throw new NotImplementedException('TODO [VEHICLE-03]: Implement create vehicle');
  }

  /**
   * TODO [VEHICLE-04] Update vehicle specs / status
   * Assigned to: SANG
   *
   * Steps:
   * 1. Update `vehicles` table where `vehicle_id = vehicleId`.
   * 2. Return updated vehicle entity.
   */
  async update(vehicleId: string, dto: UpdateVehicleDto): Promise<any> {
    throw new NotImplementedException('TODO [VEHICLE-04]: Implement update vehicle');
  }

  /**
   * TODO [VEHICLE-05] Update Odometer reading
   * Assigned to: SANG
   *
   * Objective:
   * Helper called by Operations and Transfer modules to update mileage.
   *
   * Steps:
   * 1. Fetch current vehicle by `vehicleId`.
   * 2. Validate constraint: `newOdometer >= vehicle.odometer`.
   *    If invalid, throw BadRequestException('New odometer cannot be less than current odometer').
   * 3. Update `vehicles.odometer = newOdometer`.
   * 4. Return updated vehicle.
   */
  async updateOdometer(vehicleId: string, newOdometer: number): Promise<any> {
    throw new NotImplementedException('TODO [VEHICLE-05]: Implement updateOdometer');
  }
}
