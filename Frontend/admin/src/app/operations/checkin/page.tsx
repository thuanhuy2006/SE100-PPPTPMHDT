'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, CheckCircle2, RefreshCw } from 'lucide-react';
import Highlight from '@/components/Highlight';
import { fetchBranches } from '@/services/branch.service';
import {
  checkinRentalAgreement,
  fetchAgreementInspection,
  fetchReturnableAgreements,
  previewCheckin,
} from '@/services/operation.service';
import { fetchBranchPolicies } from '@/services/settings.service';
import { fetchDebts, settleDebt, type HydratedDebt } from '@/services/debt.service';
import { getLockedBranchId } from '@/services/api-client';
import { vehiclePhotoList } from '@/components/VehiclePhotoGrid';
import SignaturePad from '@/components/SignaturePad';
import ConfirmModal from '@/components/ConfirmModal';
import { AlertBanner, ValidationMessage } from '@/components/AlertBanner';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import { AGREEMENT_STATUS_META, DEBT_TYPE_META, StatusBadge } from '@/lib/labels';
import { MAX_ODOMETER, odometerError } from '@/lib/input-rules';
import type {
  AgreementInspection,
  Branch,
  CheckinResult,
  ReturnableAgreement,
  ReturnPreview,
  SurchargePolicy,
} from '@shared/types';
import ReturnItemForm, {
  EMPTY_DRAFT,
  chargesOf,
  missingInDraft,
  type ReturnDraft,
} from './ReturnItemForm';
import { useLiveRefresh } from '@/lib/realtime';

type RentChoice = 'CASH' | 'BANK_TRANSFER' | 'DEBT';

const RENT_CHOICES: { value: RentChoice; label: string }[] = [
  { value: 'CASH', label: 'Đã thu tiền mặt' },
  { value: 'BANK_TRANSFER', label: 'Đã thu chuyển khoản' },
  { value: 'DEBT', label: 'Chưa thu, ghi công nợ' },
];

const STEPS = ['Tìm hợp đồng', 'Chọn xe và số km', 'Giám định', 'Kết quả'];

const formatVnd = (amount: number) => `${Number(amount).toLocaleString('vi-VN')} đ`;
const shortCode = (id: string) => `#${id.slice(0, 8).toUpperCase()}`;

function formatLate(hours: number): string {
  if (hours <= 0) return 'Đúng hạn';
  const days = Math.floor(hours / 24);
  const rest = Math.round((hours - days * 24) * 10) / 10;
  return days > 0 ? `${days} ngày ${rest} giờ` : `${rest} giờ`;
}

export default function CheckinWizardPage() {
  const toast = useToast();
  const [step, setStep] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  // null: đang xem hợp đồng của trạm mình; khác null: từ khóa vừa tìm ở mọi trạm
  const [searchedFor, setSearchedFor] = useState<string | null>(null);
  const [results, setResults] = useState<ReturnableAgreement[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  const [agreement, setAgreement] = useState<ReturnableAgreement | null>(null);
  const [inspection, setInspection] = useState<AgreementInspection | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, ReturnDraft>>({});

  // MANAGER và STAFF luôn nhận xe về trạm mình; ADMIN phải chọn trạm
  const [isAdmin, setIsAdmin] = useState(false);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesError, setBranchesError] = useState<string | null>(null);
  const [branchId, setBranchId] = useState('');
  const [policies, setPolicies] = useState<SurchargePolicy[]>([]);
  const [policiesError, setPoliciesError] = useState<string | null>(null);
  const [policiesRetry, setPoliciesRetry] = useState(0);

  const [preview, setPreview] = useState<ReturnPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewRetry, setPreviewRetry] = useState(0);

  const [rentChoice, setRentChoice] = useState<RentChoice | ''>('');
  const [staffSignature, setStaffSignature] = useState<string | null>(null);
  const [customerSignature, setCustomerSignature] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [result, setResult] = useState<CheckinResult | null>(null);
  const [debts, setDebts] = useState<HydratedDebt[]>([]);
  const [debtsLoading, setDebtsLoading] = useState(false);
  const [collectMethod, setCollectMethod] = useState<'CASH' | 'BANK_TRANSFER'>('CASH');
  const [settlingDebtId, setSettlingDebtId] = useState<string | null>(null);

  const selectAgreement = useCallback((ag: ReturnableAgreement) => {
    setAgreement(ag);
    setSelectedIds(ag.items.map((i) => i.item_id));
    setDrafts({});
    setRentChoice('');
    setStaffSignature(null);
    setCustomerSignature(null);
    setPreview(null);
    setInspection(null);
    fetchAgreementInspection(ag.agreement_id)
      .then(setInspection)
      .catch(() => setInspection(null));
    setStep(2);
  }, []);

  const loadOwnList = useCallback(async () => {
    setSearching(true);
    try {
      setResults(await fetchReturnableAgreements());
      setSearchedFor(null);
      setListError(null);
    } catch (err: any) {
      setResults([]);
      setListError(err.message || 'Không tải được danh sách hợp đồng đang thuê.');
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    const locked = getLockedBranchId();
    if (locked) {
      setBranchId(locked);
    } else {
      setIsAdmin(true);
      fetchBranches()
        .then((list) => {
          setBranches(list);
          setBranchesError(null);
        })
        .catch((err: any) => {
          setBranches([]);
          const msg = err?.message || 'Không tải được danh sách chi nhánh.';
          setBranchesError(msg);
          toast.error('Không tải được danh sách trạm', msg);
        });
    }
    loadOwnList();

    // Mở từ trang Hợp đồng: /operations/checkin?id=...
    const id = new URLSearchParams(window.location.search).get('id');
    if (id) {
      fetchReturnableAgreements(id)
        .then((list) => {
          const found = list.find((a) => a.agreement_id === id);
          if (found) {
            setLinkError(null);
            selectAgreement(found);
          } else {
            const msg = `Không tìm thấy hợp đồng #${id.slice(0, 8).toUpperCase()} còn xe đang thuê để nhận lại.`;
            setLinkError(msg);
            toast.warning('Không mở được hợp đồng', msg);
          }
        })
        .catch((err: any) => {
          const msg = err?.message || 'Không tải được hợp đồng từ liên kết.';
          setLinkError(msg);
          toast.error('Không mở được hợp đồng', msg);
        });
    }
    // toast khong on dinh giua cac lan render -> khong dua vao deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadOwnList, selectAgreement]);

  // Chỉ làm mới danh sách đang thuê, không đụng hợp đồng đang nhận dở hay kết quả tìm kiếm
  useLiveRefresh(
    ['rentals', 'incidents'],
    () =>
      fetchReturnableAgreements()
        .then((list) => {
          setResults(list);
          setListError(null);
        })
        .catch(() => undefined),
    step !== 1 || searchedFor !== null,
  );

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      await loadOwnList();
      return;
    }
    setSearching(true);
    try {
      const list = await fetchReturnableAgreements(q);
      setResults(list);
      setSearchedFor(q);
      setListError(null);
      if (list.length === 1) selectAgreement(list[0]);
    } catch (err: any) {
      setListError(err.message || 'Không tìm được hợp đồng.');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (!branchId) return undefined;
    let stale = false;
    setPolicies([]);
    fetchBranchPolicies(branchId)
      .then((list) => {
        if (stale) return;
        setPolicies(list);
        setPoliciesError(null);
      })
      .catch((err: any) => {
        if (!stale) setPoliciesError(err.message || 'Không tải được biểu phí.');
      });
    return () => {
      stale = true;
    };
  }, [branchId, policiesRetry]);

  // Biểu phí vừa đổi: tải lại khi chưa bắt đầu nhận xe; đang nhận thì backend vẫn tính theo biểu phí mới
  useLiveRefresh(['surcharges'], () => setPoliciesRetry((n) => n + 1), step !== 1);

  const draftOf = (itemId: string) => drafts[itemId] || EMPTY_DRAFT;
  const patchDraft = (itemId: string, patch: Partial<ReturnDraft>) =>
    setDrafts((prev) => ({ ...prev, [itemId]: { ...(prev[itemId] || EMPTY_DRAFT), ...patch } }));

  const returning = useMemo(
    () => (agreement?.items || []).filter((i) => selectedIds.includes(i.item_id)),
    [agreement, selectedIds],
  );

  // Backend là nơi duy nhất tính tiền: gọi xem trước lại mỗi khi lựa chọn đổi
  const previewBody =
    step === 3 && agreement && branchId && returning.length > 0
      ? JSON.stringify({
          agreement_id: agreement.agreement_id,
          return_branch_id: branchId,
          items: returning.map((i) => ({
            item_id: i.item_id,
            charges: chargesOf(draftOf(i.item_id), policies),
          })),
        })
      : null;

  useEffect(() => {
    if (!previewBody) return undefined;
    let stale = false;
    setPreviewing(true);
    const timer = setTimeout(async () => {
      try {
        const quote = await previewCheckin(JSON.parse(previewBody));
        if (stale) return;
        setPreview(quote);
        setPreviewError(null);
      } catch (err: any) {
        if (stale) return;
        setPreview(null);
        setPreviewError(err.message || 'Không tính được phụ thu.');
      } finally {
        if (!stale) setPreviewing(false);
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [previewBody, previewRetry]);

  const mustSettleRent = !!preview?.is_last_return && preview.unpaid_rent > 0;

  const blocker = (() => {
    if (policiesError) return null;
    for (const item of returning) {
      const missing = missingInDraft(draftOf(item.item_id));
      if (missing) return `Xe ${item.license_plate || item.model_name}: ${missing}.`;
    }
    if (mustSettleRent && !rentChoice) return 'Chọn đã thu hoặc ghi công nợ cho tiền thuê còn thiếu.';
    if (!staffSignature || !customerSignature) return 'Cần chữ ký của nhân viên và khách hàng.';
    return null;
  })();

  /** Trạm khác vừa nhận xe của cùng hợp đồng: tải lại, giữ nguyên những gì đã nhập. */
  const reloadAfterConflict = async (agreementId: string) => {
    const fresh = (await fetchReturnableAgreements(agreementId)).find(
      (a) => a.agreement_id === agreementId,
    );
    const stillOut = (fresh?.items || []).map((i) => i.item_id);
    if (!fresh || !selectedIds.some((id) => stillOut.includes(id))) {
      toast.warning('Xe đã được nhận ở nơi khác', 'Các xe bạn chọn không còn ở ngoài.');
      setAgreement(null);
      setStep(1);
      await loadOwnList();
      return;
    }
    setAgreement(fresh);
    setSelectedIds((prev) => prev.filter((id) => stillOut.includes(id)));
    // Số tiền thuê còn thiếu có thể đã khác, nên phải chọn lại cách xử lý theo số mới
    setRentChoice('');
    setPreviewRetry((n) => n + 1);
    toast.warning(
      'Chưa nhận xe',
      'Hợp đồng vừa được cập nhật ở nơi khác, kiểm tra lại rồi xác nhận.',
    );
  };

  const loadDebts = async (agreementId: string) => {
    setDebtsLoading(true);
    try {
      const unpaid = await fetchDebts(undefined, 'UNPAID');
      setDebts(unpaid.filter((d) => d.agreement_id === agreementId));
    } catch (err: any) {
      setDebts([]);
      toast.error('Không tải được các khoản chờ thu', err.message);
    } finally {
      setDebtsLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!agreement || !preview || !staffSignature || !customerSignature) return;
    setSubmitting(true);
    try {
      const res = await checkinRentalAgreement({
        agreement_id: agreement.agreement_id,
        return_branch_id: branchId,
        staff_signature: staffSignature,
        customer_signature: customerSignature,
        expected_unpaid_rent: mustSettleRent ? preview.unpaid_rent : 0,
        ...(mustSettleRent &&
          (rentChoice === 'DEBT'
            ? { unpaid_rent: 'DEBT' as const }
            : {
                unpaid_rent: 'COLLECTED' as const,
                unpaid_rent_method: rentChoice as 'CASH' | 'BANK_TRANSFER',
              })),
        items: returning.map((item) => {
          const draft = draftOf(item.item_id);
          return {
            item_id: item.item_id,
            checkin_odometer: draft.odometer as number,
            checkin_condition: draft.note.trim() || undefined,
            checkin_photos: vehiclePhotoList(draft.photos),
            charges: chargesOf(draft, policies),
            heavy_damage: draft.heavyDamage
              ? { description: draft.damageDescription.trim(), photos: draft.damagePhotos }
              : undefined,
          };
        }),
      });
      toast.success('Đã nhận xe', res.message);
      setResult(res);
      setStep(4);
      await loadDebts(agreement.agreement_id);
    } catch (err: any) {
      if (err.status === 409) {
        await reloadAfterConflict(agreement.agreement_id).catch((reloadErr: any) =>
          toast.error('Không tải lại được hợp đồng', reloadErr.message),
        );
      } else {
        toast.error('Chưa nhận được xe', err.message || 'Vui lòng kiểm tra lại thông tin.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDebtCollected = async (debt: HydratedDebt) => {
    setSettlingDebtId(debt.debt_id);
    try {
      await settleDebt(debt.debt_id, collectMethod, Number(debt.amount));
      setDebts((prev) => prev.filter((d) => d.debt_id !== debt.debt_id));
      toast.success(
        'Đã thu',
        `${formatVnd(debt.amount)} (${DEBT_TYPE_META[debt.debt_type]?.label || debt.debt_type})`,
      );
    } catch (err: any) {
      toast.error('Không ghi nhận được khoản thu', err.message);
    } finally {
      setSettlingDebtId(null);
    }
  };

  const startOver = async () => {
    setStep(1);
    setAgreement(null);
    setResult(null);
    setDebts([]);
    setSearchQuery('');
    await loadOwnList();
  };

  const continueSameAgreement = async () => {
    if (!agreement) return;
    try {
      const fresh = (await fetchReturnableAgreements(agreement.agreement_id)).find(
        (a) => a.agreement_id === agreement.agreement_id,
      );
      if (fresh) selectAgreement(fresh);
      else await startOver();
    } catch (err: any) {
      toast.error('Không tải lại được hợp đồng', err.message);
    }
  };

  const invalidOdometer = returning.some((i) =>
    odometerError(draftOf(i.item_id).odometer, i.checkout_odometer),
  );
  const branchName = branches.find((b) => b.branch_id === branchId)?.branch_name;

  return (
    <div className="max-w-4xl mx-auto space-y-8 font-sans">
      <div>
        <h1 className="text-2xl font-medium text-ink tracking-tight">Nhận xe trả</h1>
        <p className="text-sm text-muted mt-0.5">
          Nhận từng xe ở trạm bất kỳ. Phụ thu tính theo biểu phí của trạm nhận xe.
        </p>
      </div>

      <ol className="grid grid-cols-4 gap-2 text-center text-xs font-medium">
        {STEPS.map((label, idx) => {
          const n = idx + 1;
          return (
            <li
              key={label}
              aria-current={step === n ? 'step' : undefined}
              className={`p-2.5 rounded-sm border ${
                step === n
                  ? 'bg-primary text-on-primary border-primary'
                  : step > n
                    ? 'bg-success-bg text-success border-success-border'
                    : 'bg-canvas text-muted border-hairline'
              }`}
            >
              {n}. {label}
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <form onSubmit={handleSearch} className="space-y-2">
            <label htmlFor="return-search" className="block text-sm font-medium text-ink">
              Biển số, số điện thoại hoặc mã hợp đồng
            </label>
            <div className="flex gap-2">
              <input
                id="return-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="VD: 49B1 12345"
                className="flex-1 h-11 px-4 text-sm bg-surface-soft border border-hairline rounded-sm text-ink placeholder:text-subtle focus:bg-canvas focus:border-info-border"
              />
              <button
                type="submit"
                disabled={searching}
                className="h-11 px-6 bg-primary hover:bg-primary-active text-on-primary rounded-sm text-sm font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                {searching ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                Tìm
              </button>
            </div>
            <p className="text-xs text-subtle">
              Tìm được hợp đồng của mọi trạm. Để trống rồi bấm Tìm để xem lại danh sách của trạm mình.
            </p>
          </form>

          {linkError && <AlertBanner variant="danger">{linkError}</AlertBanner>}
          {listError && <AlertBanner variant="danger">{listError}</AlertBanner>}

          <div className="pt-4 border-t border-hairline space-y-3">
            <h2 className="text-xs font-medium text-muted">
              {searchedFor
                ? `Kết quả cho "${searchedFor}" (${results.length})`
                : `Hợp đồng đang có xe ở ngoài (${results.length})`}
            </h2>
            {results.length === 0 && !searching && !listError ? (
              <p className="p-4 text-xs text-subtle bg-surface-soft rounded-sm border border-hairline">
                {searchedFor
                  ? 'Không có hợp đồng nào còn xe ở ngoài khớp với từ khóa này.'
                  : 'Không có xe nào đang ở ngoài.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {results.map((ag) => (
                  <button
                    key={ag.agreement_id}
                    type="button"
                    onClick={() => selectAgreement(ag)}
                    className="p-3.5 text-left rounded-sm border border-hairline bg-surface-soft hover:bg-canvas hover:border-info-border transition-colors space-y-1.5"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-link">
                        {shortCode(ag.agreement_id)}
                      </span>
                      <StatusBadge meta={AGREEMENT_STATUS_META[ag.status]} fallback={ag.status} />
                    </span>
                    <span className="block text-xs font-medium text-ink">
                      {ag.customer_name || 'Khách thuê'} · {ag.customer_phone}
                    </span>
                    <span className="block text-xs text-ink font-mono">
                      {ag.items.map((i) => i.license_plate || i.model_name).join(', ')}
                    </span>
                    <span className="block text-xs text-subtle">
                      Trạm trả theo hợp đồng:{' '}
                      <strong className="font-medium text-ink">{ag.return_branch_name}</strong>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {step === 2 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <div className="flex justify-between items-start gap-4 pb-4 border-b border-hairline">
            <div className="space-y-0.5">
              <h2 className="text-lg font-medium text-ink font-mono">
                {shortCode(agreement.agreement_id)}
              </h2>
              <p className="text-xs text-subtle">
                {agreement.customer_name || 'Khách thuê'} · {agreement.customer_phone}
              </p>
              <p className="text-xs text-subtle">
                Hẹn trả{' '}
                {new Date(agreement.expected_return_at).toLocaleString('vi-VN', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}{' '}
                tại {agreement.return_branch_name}
              </p>
            </div>
            <StatusBadge
              meta={AGREEMENT_STATUS_META[agreement.status]}
              fallback={agreement.status}
            />
          </div>

          {isAdmin && (
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="block text-xs font-medium text-muted">Trạm nhận xe *</span>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full h-10 px-3 border border-hairline rounded-sm text-sm text-ink bg-canvas"
                >
                  <option value="">Chọn trạm đang nhận xe</option>
                  {branches.map((b) => (
                    <option key={b.branch_id} value={b.branch_id}>
                      {b.branch_name}
                    </option>
                  ))}
                </select>
              </label>
              {branchesError && (
                <AlertBanner variant="danger" title="Không tải được danh sách chi nhánh">
                  {branchesError}
                </AlertBanner>
              )}
            </div>
          )}

          <fieldset className="space-y-3">
            <legend className="text-xs font-medium text-muted mb-2">
              Xe trả lần này ({returning.length}/{agreement.items.length} xe còn ở ngoài)
            </legend>
            {agreement.items.map((item) => {
              const selected = selectedIds.includes(item.item_id);
              const odo = draftOf(item.item_id).odometer;
              const odoError = odo === undefined ? null : odometerError(odo, item.checkout_odometer);
              const outPhotos = (
                inspection?.items.find((i) => i.item_id === item.item_id)?.checkout.photos || []
              ).filter((src) => src.startsWith('data:image') || src.startsWith('http'));
              return (
                <div
                  key={item.item_id}
                  className={`p-3.5 border rounded-sm space-y-3 ${
                    selected ? 'border-info-border bg-info-bg/20' : 'border-hairline bg-surface-soft/50'
                  }`}
                >
                  <label className="flex items-center gap-3 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked
                            ? [...prev, item.item_id]
                            : prev.filter((id) => id !== item.item_id),
                        )
                      }
                      className="w-4 h-4 rounded-xs"
                    />
                    <span className="font-medium text-ink flex-1">
                      {item.model_name || 'Xe máy'}
                    </span>
                    <span className="font-mono font-semibold text-ink px-2 py-0.5 rounded-xs bg-canvas border border-border-strong">
                      {item.license_plate || 'Chưa có biển số'}
                    </span>
                  </label>
                  {selected && (
                    <>
                      <label className="block space-y-1">
                        <span className="block text-xs font-medium text-muted">
                          Số km khi trả * (lúc giao{' '}
                          <Highlight>{item.checkout_odometer.toLocaleString('vi-VN')} km</Highlight>)
                        </span>
                        <NumberInput
                          min={item.checkout_odometer}
                          max={MAX_ODOMETER}
                          value={odo ?? ''}
                          onChange={(v) =>
                            patchDraft(item.item_id, {
                              odometer: v,
                            })
                          }
                          className={`w-full h-10 px-3 border rounded-sm text-ink bg-canvas font-mono tabular-nums text-sm focus:border-info-border ${
                            odoError ? 'border-danger' : 'border-hairline'
                          }`}
                        />
                      </label>
                      <ValidationMessage message={odoError} />
                      {outPhotos.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-xs text-muted block">Ảnh lúc giao xe để đối chiếu</span>
                          <div className="grid grid-cols-4 gap-2">
                            {outPhotos.map((src, idx) => (
                              <a key={idx} href={src} target="_blank" rel="noreferrer">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={src}
                                  alt={`Ảnh lúc giao ${idx + 1}`}
                                  className="h-16 w-full object-cover rounded-xs border border-hairline"
                                />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </fieldset>

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              Tìm hợp đồng khác
            </button>
            <button
              type="button"
              disabled={!branchId || returning.length === 0 || invalidOdometer}
              onClick={() => setStep(3)}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50"
            >
              Tiếp tục giám định
            </button>
          </div>
        </div>
      )}

      {step === 3 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-medium text-ink">
              Giám định {returning.length} xe{branchName ? ` tại ${branchName}` : ''}
            </h2>
            {preview && (
              <span
                className={`text-xs ${
                  preview.late_hours > preview.late_grace_hours ? 'text-danger font-medium' : 'text-muted'
                }`}
              >
                <Highlight>
                  {preview.late_hours > 0
                    ? preview.late_grace_hours > 0
                      ? `Trễ ${formatLate(preview.late_hours)}. Trễ tới ${preview.late_grace_hours} giờ không tính phí.`
                      : `Trễ ${formatLate(preview.late_hours)}. Hợp đồng không có ân hạn trả trễ.`
                    : 'Trả đúng hạn'}
                </Highlight>
              </span>
            )}
          </div>

          {policiesError && (
            <AlertBanner
              variant="danger"
              title="Không tải được biểu phí của trạm"
              action={
                <button
                  type="button"
                  onClick={() => setPoliciesRetry((n) => n + 1)}
                  className="h-8 px-3 rounded-sm border border-danger-border bg-canvas text-danger text-xs font-medium"
                >
                  Tải lại
                </button>
              }
            >
              {policiesError}
            </AlertBanner>
          )}

          {preview && !preview.capacity.canAccept && (
            <AlertBanner variant="warning" title="Trạm vượt sức chứa">
              Trạm đang có {preview.capacity.currentCount}/{preview.capacity.maxCapacity} xe. Vẫn nhận
              xe được, sau đó nên lập phiếu điều chuyển.
            </AlertBanner>
          )}

          {returning.map((item) => (
            <ReturnItemForm
              key={item.item_id}
              item={item}
              draft={draftOf(item.item_id)}
              policies={policies}
              quote={preview?.items.find((q) => q.item_id === item.item_id)}
              onChange={(patch) => patchDraft(item.item_id, patch)}
              onError={(msg) => toast.error('Lỗi ảnh', msg)}
            />
          ))}

          {preview && (
            <div className="p-4 bg-surface-soft border border-hairline rounded-sm space-y-3 text-xs">
              <div className="flex justify-between text-sm font-medium text-ink">
                <span>Tổng phụ thu lần trả này</span>
                <span className="font-mono tabular-nums">
                  {previewing ? 'Đang tính...' : formatVnd(preview.total)}
                </span>
              </div>
              {preview.total > 0 && (
                <p className="text-subtle">
                  Phụ thu được ghi thành công nợ khi nhận xe. Khách trả ngay thì xác nhận thu ở bước
                  sau.
                </p>
              )}
              {preview.unpaid_rent > 0 && !preview.is_last_return && (
                <p className="text-subtle">
                  Hợp đồng còn thiếu{' '}
                  <strong className="font-semibold text-danger">{formatVnd(preview.unpaid_rent)}</strong> tiền
                  thuê, sẽ thu khi trả xe cuối cùng.
                </p>
              )}
              {mustSettleRent && (
                <fieldset className="pt-3 border-t border-hairline space-y-2">
                  <legend className="text-sm font-medium text-ink">
                    Tiền thuê còn thiếu: {formatVnd(preview.unpaid_rent)}
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {RENT_CHOICES.map((opt) => (
                      <label
                        key={opt.value}
                        className={`px-3 h-9 rounded-sm border cursor-pointer inline-flex items-center gap-1.5 ${
                          rentChoice === opt.value
                            ? 'border-info-border bg-info-bg/50 text-ink'
                            : 'border-hairline bg-canvas text-muted'
                        }`}
                      >
                        <input
                          type="radio"
                          name="unpaidRent"
                          checked={rentChoice === opt.value}
                          onChange={() => setRentChoice(opt.value)}
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            </div>
          )}

          {previewError && (
            <AlertBanner
              variant="danger"
              title="Chưa tính được phụ thu nên chưa thể nhận xe"
              action={
                <button
                  type="button"
                  onClick={() => setPreviewRetry((n) => n + 1)}
                  className="h-8 px-3 rounded-sm border border-danger-border bg-canvas text-danger text-xs font-medium"
                >
                  Tính lại
                </button>
              }
            >
              {previewError}
            </AlertBanner>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-hairline">
            <SignaturePad label="Chữ ký nhân viên nhận xe" onChange={setStaffSignature} />
            <SignaturePad label="Chữ ký khách hàng" onChange={setCustomerSignature} />
          </div>

          <ValidationMessage message={blocker} />

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              type="button"
              onClick={() => {
                // Khung ký bị gỡ khi đổi bước nên phải ký lại
                setStaffSignature(null);
                setCustomerSignature(null);
                setStep(2);
              }}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              Quay lại
            </button>
            <button
              type="button"
              disabled={submitting || previewing || !preview || !!policiesError || !!blocker}
              onClick={() => setConfirmOpen(true)}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50"
            >
              {submitting ? 'Đang nhận xe...' : `Nhận ${returning.length} xe`}
            </button>
          </div>
        </div>
      )}

      {step === 4 && result && (
        <div className="bg-canvas p-10 rounded-md border border-hairline shadow-subtle text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-success-bg text-success border border-success-border flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-medium text-ink">{result.message}</h2>
          <p className="text-xs text-muted">
            {returning.map((i) => i.license_plate || i.model_name).join(', ')} · Phụ thu{' '}
            {formatVnd(result.preview.total)}
          </p>
          {returning.some((i) => draftOf(i.item_id).heavyDamage) && (
            <p className="text-xs text-muted">
              Hồ sơ hư hỏng nặng đã được mở. Quản lý chốt tiền ở trang{' '}
              <Link href="/operations/incidents" className="text-link underline">
                Sự cố
              </Link>
              .
            </p>
          )}

          {(debtsLoading || debts.length > 0) && (
            <div className="max-w-xl mx-auto p-4 bg-surface-soft border border-hairline rounded-sm text-left space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium text-ink">Khoản chờ thu ({debts.length})</h3>
                <select
                  value={collectMethod}
                  onChange={(e) => setCollectMethod(e.target.value as 'CASH' | 'BANK_TRANSFER')}
                  aria-label="Cách thu"
                  className="h-8 px-2 border border-hairline rounded-xs text-ink bg-canvas"
                >
                  <option value="CASH">Tiền mặt</option>
                  <option value="BANK_TRANSFER">Chuyển khoản</option>
                </select>
              </div>
              {debtsLoading ? (
                <p className="text-subtle">Đang tải các khoản chờ thu...</p>
              ) : (
                debts.map((debt) => (
                  <div
                    key={debt.debt_id}
                    className="flex items-center justify-between gap-3 p-2.5 bg-canvas border border-hairline rounded-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-ink">
                        {DEBT_TYPE_META[debt.debt_type]?.label || debt.debt_type}:{' '}
                        <span className="font-mono tabular-nums">{formatVnd(debt.amount)}</span>
                      </div>
                      {debt.description && <div className="text-subtle">{debt.description}</div>}
                    </div>
                    <button
                      type="button"
                      disabled={settlingDebtId !== null}
                      onClick={() => confirmDebtCollected(debt)}
                      className="h-8 px-3 shrink-0 rounded-sm bg-primary text-on-primary text-xs font-medium disabled:opacity-50"
                    >
                      {settlingDebtId === debt.debt_id ? 'Đang ghi...' : 'Đã thu'}
                    </button>
                  </div>
                ))
              )}
              <p className="text-subtle">Khoản chưa thu vẫn là công nợ và khách bị khóa quyền thuê.</p>
            </div>
          )}

          <div className="pt-4 flex flex-wrap justify-center gap-3">
            {result.status !== 'COMPLETED' && (
              <button
                type="button"
                onClick={continueSameAgreement}
                className="h-10 px-4 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-xs font-medium"
              >
                Nhận tiếp xe còn lại
              </button>
            )}
            <button
              type="button"
              onClick={startOver}
              className="h-10 px-4 rounded-md bg-primary text-on-primary hover:bg-primary-active text-xs font-medium"
            >
              Nhận xe của hợp đồng khác
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmOpen}
        loading={submitting}
        title={`Nhận ${returning.length} xe?`}
        description={`${returning
          .map((i) => {
            const driven = (draftOf(i.item_id).odometer ?? i.checkout_odometer) - i.checkout_odometer;
            return `${i.license_plate || i.model_name} (đã đi ${driven.toLocaleString('vi-VN')} km)`;
          })
          .join(', ')}. Phụ thu ${formatVnd(preview?.total ?? 0)}.${
          mustSettleRent
            ? ` Tiền thuê còn thiếu ${formatVnd(preview?.unpaid_rent ?? 0)}: ${
                RENT_CHOICES.find((c) => c.value === rentChoice)?.label.toLowerCase() || ''
              }.`
            : ''
        }${preview?.is_last_return ? ' Hợp đồng sẽ hoàn tất.' : ' Hợp đồng còn xe ở ngoài.'}`}
        confirmLabel="Nhận xe"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={async () => {
          setConfirmOpen(false);
          await handleSubmit();
        }}
      />
    </div>
  );
}
