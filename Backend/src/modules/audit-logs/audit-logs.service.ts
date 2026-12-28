import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { AuditLog, AuditLogPage, QueryAuditLogDto } from '@shared/types';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { isValidCalendarDate } from './dto/query-audit-log.dto';

/** [NV-06] Nhật ký chỉ đọc. Dòng mới được ghi qua `auditLogOp` trong write plan của từng thao tác. */
@Injectable()
export class AuditLogsService {
  constructor(private readonly supabaseService: SupabaseService) {}

  private applyFilters(request: any, query: QueryAuditLogDto) {
    let req = request;
    if (query.action) req = req.eq('action', query.action);
    if (query.entity_type) req = req.eq('entity_type', query.entity_type);
    if (query.entity_id) req = req.eq('entity_id', query.entity_id);
    if (query.actor_id) req = req.eq('actor_id', query.actor_id);
    if (query.from) req = req.gte('created_at', `${query.from}T00:00:00+07:00`);
    if (query.to) req = req.lte('created_at', `${query.to}T23:59:59.999+07:00`);
    return req;
  }

  async findAll(query: QueryAuditLogDto): Promise<AuditLogPage> {
    if (query.from !== undefined && !isValidCalendarDate(query.from)) {
      throw new BadRequestException('Ngày bắt đầu (from) không tồn tại trên lịch');
    }
    if (query.to !== undefined && !isValidCalendarDate(query.to)) {
      throw new BadRequestException('Ngày kết thúc (to) không tồn tại trên lịch');
    }

    const { page = 1, limit = 20 } = query;
    const offset = (page - 1) * limit;
    const client = this.supabaseService.getClient();

    const { data, count, error } = await this.applyFilters(
      client.from('audit_logs').select('*', { count: 'exact' }),
      query,
    )
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error?.code === 'PGRST103') {
      if (typeof count === 'number') {
        return { items: [], total: count, page, limit };
      }
      const { count: totalCount, error: countError } = await this.applyFilters(
        client.from('audit_logs').select('*', { count: 'exact', head: true }),
        query,
      );
      if (countError) {
        throw new InternalServerErrorException(
          `Không thể đọc nhật ký thao tác: ${countError.message}`,
        );
      }
      return { items: [], total: totalCount || 0, page, limit };
    }
    if (error) {
      throw new InternalServerErrorException(`Không thể đọc nhật ký thao tác: ${error.message}`);
    }
    return { items: (data || []) as AuditLog[], total: count || 0, page, limit };
  }
}
