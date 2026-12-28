import { BadRequestException } from '@nestjs/common';

const minuteOf = (time: string): number => Math.floor(new Date(time).getTime() / 60_000);

/**
 * [NV-06] Xe này đã có công nợ phạt nguội ở đúng phút vi phạm chưa. So theo phút vì giấy phạt nhập tay
 * không có giây. Khoản đã hủy không tính, để nhập lại được sau khi hủy khoản sai.
 */
export async function isFineRecorded(
  client: any,
  agreementId: string,
  itemId: string | null,
  violatedAt: string,
): Promise<boolean> {
  const { data, error } = await client
    .from('receivable_debts')
    .select('debt_id, item_id, violated_at')
    .eq('agreement_id', agreementId)
    .eq('debt_type', 'TRAFFIC_FINE')
    .neq('status', 'CANCELLED');
  if (error) {
    throw new BadRequestException(`Không kiểm tra được phạt nguội đã ghi nợ: ${error.message}`);
  }
  return (data || []).some(
    (d: any) =>
      d.violated_at &&
      minuteOf(d.violated_at) === minuteOf(violatedAt) &&
      // Khoản cũ chưa ghi xe nào thì coi như trùng, để không thu khách hai lần
      (!d.item_id || !itemId || d.item_id === itemId),
  );
}
