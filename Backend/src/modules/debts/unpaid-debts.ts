import { BadRequestException } from '@nestjs/common';

/**
 * [BE2-22] Khách còn công nợ UNPAID nào ngoài các khoản `excludeDebtIds` không.
 * Lỗi đọc thì ném lỗi và dừng lại, tuyệt đối không coi là hết nợ để mở khóa khách.
 */
export async function hasOtherUnpaidDebts(
  client: any,
  customerId: string,
  excludeDebtIds: string[],
): Promise<boolean> {
  const { data, error } = await client
    .from('receivable_debts')
    .select('debt_id')
    .eq('customer_id', customerId)
    .eq('status', 'UNPAID');

  if (error || !Array.isArray(data)) {
    throw new BadRequestException(
      `Không thể kiểm tra công nợ còn lại của khách hàng: ${error?.message || 'Lỗi đọc dữ liệu công nợ'}`,
    );
  }
  return data.some((row: any) => !excludeDebtIds.includes(row.debt_id));
}
