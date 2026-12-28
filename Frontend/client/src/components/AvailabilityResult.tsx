'use client';

import type { AvailabilityCheckResponse } from '@shared/types';
import Highlight from '@/components/Highlight';
import { useLanguage } from '@/i18n/LanguageContext';
import { Modal } from '@/components/RentalChangeModals';
import { localized } from '@/lib/localized';

const fmt = (n: number) => Number(n).toLocaleString('vi-VN') + 'đ';

/** Remaining slots banner; when sold out, one-click alternative models / branches. */
export default function AvailabilityResult({
  result,
  allBranches = false,
  onPickModel,
  onPickBranch,
}: {
  result: AvailabilityCheckResponse;
  /** Kết quả tra "Tất cả" trạm: số xe còn chỉ là số tối thiểu. */
  allBranches?: boolean;
  onPickModel: (modelId: string) => void;
  onPickBranch: (branchId: string) => void;
}) {
  const { t, lang } = useLanguage();
  const ta = t.account.availability;
  if (result.available) {
    return (
      <p className="text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
        <Highlight>
          {allBranches ? ta.remainingAtLeast(result.remainingSlots) : ta.remaining(result.remainingSlots)}
        </Highlight>
      </p>
    );
  }
  const models = result.alternatives?.alternativeModels ?? [];
  const branches = result.alternatives?.alternativeBranches ?? [];
  return (
    <div className="space-y-3 bg-rose-50 border border-rose-200 rounded-xl p-3 text-sm">
      <p className="font-semibold text-rose-800">{allBranches ? ta.soldOutAll : ta.soldOut}</p>
      {models.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase text-slate-500">{ta.altModels}</p>
          {models.map((m) => (
            <button
              key={m.model_id}
              type="button"
              onClick={() => onPickModel(m.model_id)}
              className="w-full text-left bg-white border border-slate-200 hover:border-amber-400 rounded-lg px-3 py-2"
            >
              <span className="block font-bold text-slate-900">{m.model_name} · {m.brand}</span>
              <span className="block text-xs text-slate-600">
                {ta.perDayLeft(fmt(m.daily_rent_price), m.remainingSlots)}
              </span>
            </button>
          ))}
        </div>
      )}
      {branches.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase text-slate-500">{ta.altBranches}</p>
          {branches.map((b) => (
            <button
              key={b.branch_id}
              type="button"
              onClick={() => onPickBranch(b.branch_id)}
              className="w-full text-left bg-white border border-slate-200 hover:border-amber-400 rounded-lg px-3 py-2"
            >
              <span className="block font-bold text-slate-900">{localized(b, 'branch_name', lang)}</span>
              <span className="block text-xs text-slate-600">{ta.addressLeft(localized(b, 'address', lang), b.remainingSlots)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** [FE-CLIENT-01] Popup chặn đặt xe khi dòng xe đã hết suất; gợi ý đổi trạm / dòng xe. */
export function SoldOutDialog({
  result,
  allBranches,
  onClose,
  onPickModel,
  onPickBranch,
}: {
  result: AvailabilityCheckResponse;
  allBranches?: boolean;
  onClose: () => void;
  onPickModel: (modelId: string) => void;
  onPickBranch: (branchId: string) => void;
}) {
  const { t } = useLanguage();
  const ta = t.account.availability;
  const hasAlt =
    !!result.alternatives?.alternativeModels?.length || !!result.alternatives?.alternativeBranches?.length;
  return (
    <Modal title={ta.soldOutTitle} onClose={onClose}>
      <p className="text-sm text-slate-700">{hasAlt ? ta.changeHint : ta.noAlternatives}</p>
      <AvailabilityResult
        result={result}
        allBranches={allBranches}
        onPickModel={onPickModel}
        onPickBranch={onPickBranch}
      />
    </Modal>
  );
}
