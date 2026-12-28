import { formatVnd } from '../operations/return-money';

/**
 * [NV-06] Công nợ phạt nguội = tiền phạt + phí xử lý; mô tả ghi rõ hai phần để khách và nhân viên đối chiếu.
 * Dùng chung cho quét tự động và nhập tay. Phí bằng 0 thì giữ nguyên số tiền và mô tả.
 */
export function withProcessingFee(
  fineAmount: number,
  processingFee: number,
  description?: string | null,
): { amount: number; description: string | null } {
  if (processingFee <= 0) return { amount: fineAmount, description: description || null };
  const parts = `Tiền phạt ${formatVnd(fineAmount)}, phí xử lý ${formatVnd(processingFee)}`;
  const lead = description?.trim().replace(/\.+$/, '');
  return {
    amount: fineAmount + processingFee,
    description: lead ? `${lead}. ${parts}` : parts,
  };
}
