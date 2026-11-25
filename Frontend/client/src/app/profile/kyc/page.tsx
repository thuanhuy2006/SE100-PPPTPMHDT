'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Customer, KycStatus, LicenseClass, UpdateCustomerDto } from '@shared/types';
import Navbar from '@/components/Navbar';
import { useAuth } from '@/context/auth-context';
import { fetchCustomerProfile, updateCustomerKyc } from '@/services/api';
import { IS_DEMO_MODE } from '@/services/demo-store';

type IdType = 'CCCD' | 'PASSPORT';
type ImgKey = 'front' | 'back' | 'license';

interface ImgState {
  url: string; // existing URL or demo-upload/<name>
  preview: string; // local blob preview ('' when none)
}

const MAX_BYTES = 5 * 1024 * 1024;
const LICENSE_OPTIONS: { value: LicenseClass; label: string }[] = [
  { value: 'A1', label: 'A1' },
  { value: 'A', label: 'A' },
  { value: 'A2', label: 'A2' },
  { value: 'INTERNATIONAL', label: 'Bằng quốc tế (IDP)' },
];
const KYC_UI: Record<KycStatus, { label: string; badge: string; done: number }> = {
  PENDING: { label: 'Chờ duyệt', badge: 'bg-amber-100 text-amber-800', done: 1 },
  PRE_VERIFIED: { label: 'Đã xác minh online', badge: 'bg-indigo-100 text-indigo-800', done: 2 },
  ORIGINAL_VERIFIED: { label: 'Đã xác minh đầy đủ', badge: 'bg-emerald-100 text-emerald-800', done: 3 },
};
const KYC_STEPS = [
  { title: 'Gửi hồ sơ online', sub: 'Ảnh CCCD và bằng lái' },
  { title: 'Xác minh sơ bộ', sub: 'Nhân viên kiểm tra ảnh' },
  { title: 'Đối chiếu bản gốc', sub: 'Tại quầy khi nhận xe' },
];

const inputCls = 'min-h-[44px] px-3.5 border border-slate-300 rounded-xl text-[15px] text-slate-900 bg-white w-full';
const labelCls = 'text-[13px] font-semibold text-slate-700';

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-6">{children}</main>
    </div>
  );
}

function MessageCard({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {text && <p className="text-sm text-slate-600">{text}</p>}
      {action}
    </div>
  );
}

const btn =
  'inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm';

function ImageSlot({
  label,
  img,
  error,
  onPick,
  tall,
}: {
  label: string;
  img: ImgState;
  error?: string;
  onPick: (file: File) => void;
  tall?: boolean;
}) {
  const src = img.preview || (img.url && !img.url.startsWith('demo-upload/') ? img.url : '');
  return (
    <label className="flex flex-col gap-2 cursor-pointer">
      <span className={labelCls}>{label}</span>
      <span
        className={`relative overflow-hidden rounded-2xl flex flex-col items-center justify-center gap-1.5 text-[13px] text-slate-500 ${
          tall ? 'h-32' : 'aspect-[16/10]'
        } ${img.url || img.preview ? 'bg-slate-100 border border-slate-200' : 'border-2 border-dashed border-slate-300'}`}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={label} className="absolute inset-0 w-full h-full object-cover" />
        ) : img.url ? (
          <span className="text-emerald-800 font-semibold">{img.url.replace('demo-upload/', '')}</span>
        ) : (
          <span>Chọn ảnh (JPG, PNG ≤ 5MB)</span>
        )}
        {(img.url || img.preview) && (
          <span className="absolute left-2.5 bottom-2.5 text-xs font-semibold text-emerald-800 bg-emerald-100 px-2 py-1 rounded-lg">
            Đã chọn · Thay ảnh
          </span>
        )}
      </span>
      {error && <span className="text-xs text-rose-700" role="alert">{error}</span>}
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = '';
        }}
      />
    </label>
  );
}

const emptyImg: ImgState = { url: '', preview: '' };

export default function KycPage() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const customerId = user?.type === 'CUSTOMER' ? user.id : null;

  const [profile, setProfile] = useState<Customer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [idType, setIdType] = useState<IdType>('CCCD');
  const [idNumber, setIdNumber] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseClass, setLicenseClass] = useState<LicenseClass>('A1');
  const [issueDate, setIssueDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [imgs, setImgs] = useState<Record<ImgKey, ImgState>>({ front: emptyImg, back: emptyImg, license: emptyImg });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const applyProfile = useCallback((c: Customer) => {
    setProfile(c);
    setIdType(c.id_type ?? 'CCCD');
    setIdNumber(c.id_number ?? '');
    setLicenseNumber(c.license_number ?? '');
    setLicenseClass(c.license_class ?? 'A1');
    setIssueDate(c.license_issue_date?.slice(0, 10) ?? '');
    setExpiryDate(c.license_expiry_date?.slice(0, 10) ?? '');
    setImgs({
      front: { url: c.id_front_image_url ?? '', preview: '' },
      back: { url: c.id_back_image_url ?? '', preview: '' },
      license: { url: c.license_image_url ?? '', preview: '' },
    });
  }, []);

  const load = useCallback(() => {
    if (!customerId) return;
    setLoadError(null);
    setProfile(null);
    fetchCustomerProfile(customerId)
      .then(applyProfile)
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : 'Không thể tải hồ sơ'));
  }, [customerId, applyProfile]);

  useEffect(load, [load]);

  const imgsRef = useRefValue(imgs);
  // Revoke blob previews on unmount
  useEffect(
    () => () => {
      Object.values(imgsRef.current).forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
    },
    [],
  );

  const pickFile = (key: ImgKey, file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrors((e) => ({ ...e, [key]: 'Vui lòng chọn tệp ảnh' }));
      return;
    }
    if (file.size > MAX_BYTES) {
      setErrors((e) => ({ ...e, [key]: 'Ảnh vượt quá 5MB' }));
      return;
    }
    setErrors((e) => ({ ...e, [key]: '' }));
    setSuccess(false);
    setImgs((prev) => {
      if (prev[key].preview) URL.revokeObjectURL(prev[key].preview);
      return {
        ...prev,
        [key]: {
          // TODO [KYC-UPLOAD]: upload to Supabase Storage when Backend exposes an endpoint
          url: IS_DEMO_MODE ? `demo-upload/${file.name}` : prev[key].url,
          preview: URL.createObjectURL(file),
        },
      };
    });
  };

  const validate = (): Record<string, string> => {
    const e: Record<string, string> = {};
    const id = idNumber.trim();
    if (idType === 'CCCD' && !/^\d{12}$/.test(id)) e.idNumber = 'CCCD phải gồm đúng 12 chữ số';
    if (idType === 'PASSPORT' && !/^[A-Za-z0-9]{6,9}$/.test(id)) e.idNumber = 'Số hộ chiếu gồm 6–9 chữ cái hoặc chữ số';
    if (!licenseNumber.trim()) e.licenseNumber = 'Vui lòng nhập số bằng lái';
    if (expiryDate && issueDate && expiryDate <= issueDate) e.expiryDate = 'Ngày hết hạn phải sau ngày cấp';
    return e;
  };

  const onSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!customerId) return;
    const e = validate();
    setErrors((prev) => ({ ...prev, idNumber: '', licenseNumber: '', expiryDate: '', ...e }));
    if (Object.keys(e).length) return;
    setSubmitting(true);
    setSuccess(false);
    setSubmitError(null);
    const dto: UpdateCustomerDto = {
      id_type: idType,
      id_number: idNumber.trim(),
      id_front_image_url: imgs.front.url || undefined,
      id_back_image_url: idType === 'CCCD' ? imgs.back.url || undefined : undefined,
      license_number: licenseNumber.trim(),
      license_class: licenseClass,
      license_issue_date: issueDate || undefined,
      license_expiry_date: expiryDate || undefined,
      license_image_url: imgs.license.url || undefined,
    };
    try {
      const updated = await updateCustomerKyc(customerId, dto);
      setProfile(updated);
      setSuccess(true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Gửi hồ sơ thất bại');
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <Shell>
        <div className="space-y-4 animate-pulse">
          <div className="h-9 w-64 bg-slate-200 rounded-xl" />
          <div className="h-64 bg-slate-200 rounded-2xl" />
        </div>
      </Shell>
    );
  }
  if (!isAuthenticated) {
    return (
      <Shell>
        <MessageCard
          title="Bạn chưa đăng nhập"
          text="Đăng nhập để cập nhật hồ sơ định danh."
          action={<Link href="/login" className={btn}>Đăng nhập</Link>}
        />
      </Shell>
    );
  }
  if (!customerId) {
    return (
      <Shell>
        <MessageCard title="Trang dành cho khách hàng" text="Hồ sơ định danh chỉ áp dụng cho tài khoản khách hàng." />
      </Shell>
    );
  }
  if (loadError) {
    return (
      <Shell>
        <MessageCard
          title="Không tải được hồ sơ"
          text={loadError}
          action={<button type="button" onClick={load} className={btn}>Thử lại</button>}
        />
      </Shell>
    );
  }
  if (!profile) {
    return (
      <Shell>
        <div className="space-y-4 animate-pulse">
          <div className="h-9 w-64 bg-slate-200 rounded-xl" />
          <div className="h-64 bg-slate-200 rounded-2xl" />
        </div>
      </Shell>
    );
  }

  const kyc = KYC_UI[profile.kyc_status ?? 'PENDING'];
  const fieldErr = (k: string) =>
    errors[k] ? (
      <span className="text-xs text-rose-700" role="alert">{errors[k]}</span>
    ) : null;
  const fieldset = 'border border-slate-200 rounded-2xl bg-white p-6 space-y-5 [&>*:not(legend)]:clear-both';

  return (
    <Shell>
      <div className="space-y-1.5">
        <h1 className="text-3xl font-extrabold tracking-tight">Hồ sơ định danh</h1>
        <p className="text-slate-500">Xác minh một lần, nhận xe nhanh hơn ở mọi trạm.</p>
      </div>

      <div className="flex flex-wrap gap-6 items-start">
        <form onSubmit={onSubmit} noValidate className="flex-[999_1_560px] min-w-0 space-y-5">
          {success && (
            <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-semibold rounded-2xl px-5 py-4">
              Đã gửi hồ sơ. Nhân viên sẽ xác minh trong thời gian sớm nhất.
            </div>
          )}
          {submitError && (
            <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-900 text-sm font-semibold rounded-2xl px-5 py-4">
              {submitError}
            </div>
          )}

          <fieldset className={fieldset}>
            <legend className="float-left w-full text-lg font-bold">Giấy tờ tùy thân</legend>
            <div role="radiogroup" aria-label="Loại giấy tờ" className="inline-flex gap-1 p-1 bg-slate-100 rounded-xl">
              {([['CCCD', 'CCCD'], ['PASSPORT', 'Hộ chiếu']] as [IdType, string][]).map(([v, l]) => (
                <label
                  key={v}
                  className={`min-h-[44px] px-4 rounded-lg text-sm font-semibold cursor-pointer inline-flex items-center focus-within:ring-2 focus-within:ring-indigo-500 ${
                    idType === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  <input
                    type="radio"
                    name="id_type"
                    value={v}
                    checked={idType === v}
                    onChange={() => {
                      setIdType(v);
                      setErrors((e) => ({ ...e, idNumber: '' }));
                    }}
                    className="sr-only"
                  />
                  {l}
                </label>
              ))}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="idn" className={labelCls}>
                {idType === 'CCCD' ? 'Số CCCD (12 số)' : 'Số hộ chiếu'}
              </label>
              <input
                id="idn"
                type="text"
                inputMode={idType === 'CCCD' ? 'numeric' : 'text'}
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                aria-invalid={!!errors.idNumber}
                className={inputCls}
              />
              {fieldErr('idNumber')}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <ImageSlot label="Mặt trước" img={imgs.front} error={errors.front} onPick={(f) => pickFile('front', f)} />
              {idType === 'CCCD' && (
                <ImageSlot label="Mặt sau" img={imgs.back} error={errors.back} onPick={(f) => pickFile('back', f)} />
              )}
            </div>
          </fieldset>

          <fieldset className={fieldset}>
            <legend className="float-left w-full text-lg font-bold">Giấy phép lái xe</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="lic" className={labelCls}>Số bằng lái</label>
                <input id="lic" type="text" value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} aria-invalid={!!errors.licenseNumber} className={inputCls} />
                {fieldErr('licenseNumber')}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cls" className={labelCls}>Hạng</label>
                <select id="cls" value={licenseClass} onChange={(e) => setLicenseClass(e.target.value as LicenseClass)} className={inputCls}>
                  {LICENSE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="iss" className={labelCls}>Ngày cấp</label>
                <input id="iss" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className={inputCls} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="exp" className={labelCls}>Ngày hết hạn</label>
                <input id="exp" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} aria-invalid={!!errors.expiryDate} className={inputCls} />
                {fieldErr('expiryDate') ?? <span className="text-xs text-slate-500">Để trống nếu bằng không thời hạn.</span>}
              </div>
            </div>
            <ImageSlot tall label="Ảnh bằng lái" img={imgs.license} error={errors.license} onPick={(f) => pickFile('license', f)} />
          </fieldset>

          <div className="flex flex-wrap justify-end gap-3">
            <Link href="/my-rentals" className="inline-flex items-center justify-center min-h-[48px] px-5 rounded-2xl border border-slate-200 bg-white font-semibold text-[15px]">
              Hủy
            </Link>
            <button type="submit" disabled={submitting} className="min-h-[48px] px-6 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-[15px]">
              {submitting ? 'Đang gửi…' : 'Gửi xác minh'}
            </button>
          </div>
        </form>

        <aside className="flex-1 basis-80 min-w-0 space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold">Trạng thái xác minh</h2>
              <span className={`shrink-0 whitespace-nowrap text-xs font-semibold px-2.5 py-1 rounded-full ${kyc.badge}`}>{kyc.label}</span>
            </div>
            <ol className="space-y-3.5 list-none">
              {KYC_STEPS.map((s, i) => (
                <li key={s.title} className="flex gap-3">
                  <span className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center flex-none ${i < kyc.done ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700'}`}>
                    {i + 1}
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold">{s.title}</span>
                    <span className="text-[13px] text-slate-500">{s.sub}</span>
                  </span>
                </li>
              ))}
            </ol>
            {profile.is_restricted && (
              <p className="text-sm font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
                Tài khoản đang bị hạn chế thuê xe do còn công nợ
              </p>
            )}
          </div>
          <div className="bg-indigo-50 rounded-2xl p-5 space-y-2">
            <span className="block text-sm font-bold text-indigo-900">Vì sao cần bằng lái?</span>
            <p className="text-[13px] leading-relaxed text-indigo-800">
              Xe đến 125cc (hoặc xe điện đến 11kW) cần bằng A1; xe trên 125cc cần bằng A. Hồ sơ chỉ dùng để xác minh thuê xe.
            </p>
          </div>
        </aside>
      </div>
    </Shell>
  );
}

// Keeps the latest value in a ref so unmount cleanup can revoke current blob URLs.
function useRefValue<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
