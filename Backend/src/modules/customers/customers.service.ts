import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

/**
 * ============================================================================
 * CUSTOMERS SERVICE
 * ============================================================================
 * Assigned to: SANG
 * Domain: Customer Profiles, KYC (CCCD/GPLX), and Credit Eligibility
 * ============================================================================
 */
@Injectable()
export class CustomersService {
  constructor(private supabaseService: SupabaseService) {}

  /**
   * TODO [CUSTOMER-01] Search customers
   * Assigned to: SANG
   *
   * Steps:
   * 1. Query table `customers`.
   * 2. If `search` string provided, filter by `phone`, `full_name`, or `id_number` (ILIKE).
   * 3. Return array of customer records.
   */
  async findAll(search?: string): Promise<any[]> {
    throw new NotImplementedException('TODO [CUSTOMER-01]: Implement findAll customers');
  }

  /**
   * TODO [CUSTOMER-02] Find customer by ID with debt history
   * Assigned to: SANG
   *
   * Steps:
   * 1. Query table `customers` where `customer_id = customerId`.
   * 2. Join `receivable_debts` to review debt history.
   * 3. If not found, throw NotFoundException('Customer not found').
   * 4. Return customer record.
   */
  async findOne(customerId: string): Promise<any> {
    throw new NotImplementedException('TODO [CUSTOMER-02]: Implement findOne customer');
  }

  /**
   * TODO [CUSTOMER-03] Find customer by Supabase Auth User ID
   * Assigned to: SANG
   *
   * Steps:
   * 1. Query `customers` table where `user_id = userId`.
   * 2. Return customer record or null.
   */
  async findByUserId(userId: string): Promise<any> {
    throw new NotImplementedException('TODO [CUSTOMER-03]: Implement findByUserId');
  }

  /**
   * TODO [CUSTOMER-04] Create customer profile
   * Assigned to: SANG
   *
   * Steps:
   * 1. Verify `phone` number uniqueness.
   * 2. Insert `dto` into `customers` table.
   * 3. Return created customer record.
   */
  async create(dto: CreateCustomerDto): Promise<any> {
    throw new NotImplementedException('TODO [CUSTOMER-04]: Implement create customer');
  }

  /**
   * TODO [CUSTOMER-05] Update customer profile
   * Assigned to: SANG
   *
   * Steps:
   * 1. Authorization check: If caller is not ADMIN/MANAGER/STAFF, strip `is_restricted` from `dto`
   *    to prevent customers from un-blacklisting themselves.
   * 2. Update `customers` table where `customer_id = customerId`.
   * 3. Return updated customer record.
   */
  async update(customerId: string, dto: UpdateCustomerDto, callerUser?: any): Promise<any> {
    throw new NotImplementedException('TODO [CUSTOMER-05]: Implement update customer');
  }

  /**
   * TODO [CUSTOMER-06] Check rental eligibility (Blacklist & Unpaid Debts)
   * Assigned to: SANG
   *
   * Objective:
   * Prevent customers with bad credit or active restrictions from booking.
   *
   * Steps:
   * 1. Fetch customer by `customerId`.
   * 2. Check `is_restricted`:
   *    - If true: Return `{ eligible: false, reason: 'Customer account is restricted due to previous violations' }`.
   * 3. Query `receivable_debts` table for any records matching `customer_id = customerId` and `status = 'UNPAID'`.
   *    - If unpaid debts exist: Return `{ eligible: false, reason: 'Customer has unresolved debts', debts }`.
   * 4. If all checks pass: Return `{ eligible: true }`.
   */
  async checkEligibility(customerId: string): Promise<{ eligible: boolean; reason?: string; debts?: any[] }> {
    throw new NotImplementedException('TODO [CUSTOMER-06]: Implement checkEligibility');
  }
}
