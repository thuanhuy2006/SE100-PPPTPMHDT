'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, ShieldCheck, UploadCloud } from 'lucide-react';
import type {
  Customer,
  OcrDocumentType,
  OcrExtractResponse,
  KycStatus,
  LicenseClass,
  ReceivableDebt,
  UpdateCustomerDto,
} from '@shared/types';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import { useLanguage } from '@/i18n/LanguageContext';
import DebtsPanel from '@/components/DebtsPanel';
import { requiresLicenseExpiry } from '@/lib/kyc';
import {
  idNumberChars,
  isEmail,
  isLicenseNumber,
  isPersonName,
  isPhone,
  KYC_IMAGE_TYPES,
  latestAdultBirthDate,
  licenseChars,
  normalizePhone,
  phoneChars,
  toLocalInput,
} from '@/lib/input-rules';
import { fitPhotoSize, moreAccentedName, OPEN_CAMERA_CHOICE } from '@/lib/ocr-image';
import {
  extractDocumentOcr,
  fetchCustomerProfile,
  fetchMyDebts,
  getKycImageUrl,
  updateCustomerKyc,
  uploadKycImage,
} from '@/services/api';
import { useLiveRefresh } from '@/lib/realtime';

type IdType = 'CCCD' | 'PASSPORT';
type ImgKey = 'front' | 'back' | 'license';

interface OcrState {
  loading: boolean;
  result?: OcrExtractResponse;
  error?: string;
}

interface ImgState {
  url: string;
  preview: string;
}

const MAX_BYTES = 5 * 1024 * 1024;
const LICENSE_VALUES: LicenseClass[] = ['A1', 'A', 'A2', 'INTERNATIONAL'];
const KYC_UI: Record<KycStatus, { badge: string; done: number }> = {
  PENDING: { badge: 'bg-[#ffc709]/25 text-[#7A5100]', done: 1 },
  PRE_VERIFIED: { badge: 'bg-[#ff8800]/15 text-[#ff8800]', done: 2 },
  ORIGINAL_VERIFIED: { badge: 'bg-[#12a05c]/15 text-[#0F884E]', done: 3 },
};

const inputCls =
  'min-h-[44px] px-3.5 border border-[#ced4da] rounded-xl text-sm font-medium text-[#141419] bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30 w-full transition';
const labelCls = 'text-xs font-bold text-[#141419]';
const btn =
  'inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition';

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-[1100px] w-full mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-6">
        {children}
      </main>
      <Footer />
    </div>
  );
}

function MessageCard({
  title,
  text,
  action,
}: {
  title: string;
  text?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-[#ebebef] rounded-3xl p-10 text-center space-y-3 shadow-sm">
      <h2 className="text-xl font-bold">{title}</h2>
      {text && <p className="text-sm text-[#6a6a74]">{text}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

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
  const { t } = useLanguage();
  const tk = t.account.kyc;
  const src = img.preview;
  return (
    <label className="flex flex-col gap-2 cursor-pointer group">
      <span className={labelCls}>{label}</span>
      <span
        className={`relative overflow-hidden rounded-2xl flex flex-col items-center justify-center gap-1.5 text-xs text-[#6a6a74] transition ${
          tall ? 'h-36' : 'aspect-[16/10]'
        } ${
          img.url || img.preview
            ? 'bg-[#fafafa] border border-[#ebebef]'
            : 'border-2 border-dashed border-[#ced4da] hover:border-[#ffc709] bg-[#fafafa]'
        }`}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={label} className="absolute inset-0 w-full h-full object-cover" />
        ) : img.url ? (
          <span className="inline-flex items-center gap-1.5 text-[#0F884E] font-bold">
            <CheckCircle2 className="w-4 h-4" />
            {tk.imgUploaded}
          </span>
        ) : (
          <>
            <UploadCloud className="w-6 h-6 text-[#8a8a94] group-hover:text-[#ff8800] transition" />
            <span>{tk.imgPick}</span>
          </>
        )}
        {(img.url || img.preview) && (
          <span className="absolute left-2.5 bottom-2.5 text-xs font-bold text-[#141419] bg-[#ffc709] px-2.5 py-1 rounded-lg shadow-sm">
            {tk.imgChange}
          </span>
        )}
      </span>
      {error && (
        <span className="text-xs text-rose-700 font-semibold" role="alert">
          {error}
        </span>
      )}
      <input
        type="file"
        accept={[...KYC_IMAGE_TYPES, OPEN_CAMERA_CHOICE].join(',')}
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

function OcrPanel({
  state,
  canRescan,
  onRescan,
}: {
  state?: OcrState;
  canRescan: boolean;
  onRescan: () => void;
}) {
  const { t } = useLanguage();
  const tk = t.account.kyc;
  if (!state) return null;
  const res = state.result;
  const pct = res ? Math.round(res.confidence * 100) : 0;
  const warn = state.error || res?.warning || (res && res.confidence < 0.6 ? tk.ocrLowConfidence : '');
  return (
    <div className="bg-[#fafafa] border border-[#ebebef] rounded-xl px-3.5 py-3 space-y-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {state.loading ? (
          <span className="font-bold text-[#6a6a74]">{tk.ocrScanning}</span>
        ) : (
          <>
            {res && (
              <span
                className={`font-bold px-2.5 py-1 rounded-full ${
                  pct >= 80 ? 'bg-emerald-100 text-emerald-800' : pct >= 50 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                }`}
              >
                {tk.ocrConfidence(pct)}
              </span>
            )}
            <button
              type="button"
              disabled={!canRescan}
              onClick={onRescan}
              className="font-bold text-[#ff8800] hover:underline disabled:opacity-50"
            >
              {tk.ocrRescan}
            </button>
          </>
        )}
      </div>
      {warn && !state.loading && <p className="text-rose-700 font-semibold">{warn} {tk.ocrManual}</p>}
      {!state.loading && (
        <p className="text-[#6a6a74]">
          {tk.ocrReview}
        </p>
      )}
    </div>
  );
}

const emptyImg: ImgState = { url: '', preview: '' };

export default function KycPage() {
  const { user, isAuthenticated, isLoading, updateUser } = useAuth();
  const toast = useToast();
  const { t } = useLanguage();
  const tk = t.account.kyc;
  const customerId = user?.type === 'CUSTOMER' ? user.id : null;

  const [profile, setProfile] = useState<Customer | null>(null);
  const [debts, setDebts] = useState<ReceivableDebt[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [dob, setDob] = useState('');
  const [nationality, setNationality] = useState('Việt Nam');
  const [idType, setIdType] = useState<IdType>('CCCD');
  const [idNumber, setIdNumber] = useState('');
  const [idExpiry, setIdExpiry] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseClass, setLicenseClass] = useState<LicenseClass | ''>('');
  const [issueDate, setIssueDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [imgs, setImgs] = useState<Record<ImgKey, ImgState>>({
    front: emptyImg,
    back: emptyImg,
    license: emptyImg,
  });
  const [ocr, setOcr] = useState<Partial<Record<ImgKey, OcrState>>>({});
  const [uploading, setUploading] = useState(0);
  /** Kết quả đọc từ mã QR trên CCCD: đúng từng chữ nên kết quả nhận dạng chữ không được ghi đè. */
  const qrCard = useRef<OcrExtractResponse | null>(null);
  const filesRef = useRef<Partial<Record<ImgKey, File>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const applyProfile = useCallback((c: Customer) => {
    setProfile(c);
    setFullName(c.full_name ?? '');
    setPhone(c.phone ?? '');
    setEmail(c.email ?? '');
    setAddress(c.address ?? '');
    setDob(c.date_of_birth?.slice(0, 10) ?? '');
    setNationality(c.nationality ?? 'Việt Nam');
    setIdType(c.id_type ?? 'CCCD');
    setIdNumber(c.id_number ?? '');
    setIdExpiry(c.id_expiry_date?.slice(0, 10) ?? '');
    setLicenseNumber(c.license_number ?? '');
    setLicenseClass(c.license_class ?? '');
    setIssueDate(c.license_issue_date?.slice(0, 10) ?? '');
    setExpiryDate(c.license_expiry_date?.slice(0, 10) ?? '');
    setImgs({
      front: { url: c.id_front_image_url ?? '', preview: '' },
      back: { url: c.id_back_image_url ?? '', preview: '' },
      license: { url: c.license_image_url ?? '', preview: '' },
    });
    // Ảnh lưu trong bucket private: lấy signed URL để xem trước.
    (['front', 'back', 'license'] as ImgKey[]).forEach((key) => {
      const url = { front: c.id_front_image_url, back: c.id_back_image_url, license: c.license_image_url }[key];
      if (!url) return;
      getKycImageUrl(url)
        .then((signed) => {
          if (signed) setImgs((p) => (p[key].url === url && !p[key].preview ? { ...p, [key]: { url, preview: signed } } : p));
        })
        .catch(() => undefined);
    });
  }, []);

  const load = useCallback(() => {
    if (!customerId) return;
    setLoadError(null);
    setProfile(null);
    Promise.all([
      fetchCustomerProfile(customerId),
      fetchMyDebts(customerId).catch(() => [] as ReceivableDebt[]),
    ])
      .then(([cust, debts]) => {
        applyProfile(cust);
        setDebts(debts || []);
      })
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : tk.loadFailed));
  }, [customerId, applyProfile]);

  useEffect(load, [load]);

  // Sau khi thanh toán công nợ: tải lại hồ sơ (is_restricted) + công nợ, không đụng vào form đang sửa.
  const refreshDebts = useCallback(() => {
    if (!customerId) return;
    return Promise.all([fetchCustomerProfile(customerId), fetchMyDebts(customerId)])
      .then(([cust, list]) => {
        setProfile(cust);
        setDebts(list || []);
      })
      .catch(() => undefined);
  }, [customerId]);

  // Form giấy tờ chỉ được điền ở lần tải đầu, nên chưa tải xong hồ sơ thì chưa làm mới ngầm
  useLiveRefresh(['debts', 'customers'], refreshDebts, !profile || submitting);

  const imgsRef = useRefValue(imgs);
  useEffect(
    () => () => {
      Object.values(imgsRef.current).forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
    },
    [],
  );

  const runOcr = async (key: ImgKey, file: File) => {
    const docType: OcrDocumentType = key === 'license' ? 'DRIVER_LICENSE' : idType;
    setOcr((o) => ({ ...o, [key]: { loading: true } }));
    try {
      const res = await extractDocumentOcr(file, docType);
      setOcr((o) => ({ ...o, [key]: { loading: false, result: res } }));
      // Chỉ điền giá trị OCR không rỗng; mọi trường vẫn sửa tay được.
      const isoDate = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '');
      if (res.provider === 'cccd-qr') qrCard.current = res;
      else if (key !== 'license' && qrCard.current && res.id_number === qrCard.current.id_number) return;
      const scannedName = res.full_name;
      if (scannedName) {
        // Tên lấy theo mặt trước giấy tờ tùy thân; hai ảnh kia chỉ bổ sung dấu bị đọc sót
        setFullName((current) => {
          const same = moreAccentedName(current, scannedName);
          if (res.provider === 'cccd-qr') return scannedName;
          if (same && current === qrCard.current?.full_name) return current;
          return same ?? (key === 'front' || !current.trim() ? scannedName : current);
        });
      }
      if (key !== 'license') {
        if (res.id_number) setIdNumber(res.id_number);
        if (docType === 'PASSPORT' && isoDate(res.expiry_date)) setIdExpiry(isoDate(res.expiry_date));
        if (isoDate(res.date_of_birth)) setDob(isoDate(res.date_of_birth));
        if (res.nationality) setNationality(res.nationality);
        if (res.address) setAddress(res.address);
      } else {
        if (res.license_number) setLicenseNumber(res.license_number);
        if (res.license_class) setLicenseClass(res.license_class);
        if (isoDate(res.issue_date)) setIssueDate(isoDate(res.issue_date));
        if (isoDate(res.expiry_date)) setExpiryDate(isoDate(res.expiry_date));
      }
    } catch (e) {
      setOcr((o) => ({
        ...o,
        [key]: { loading: false, error: e instanceof Error ? e.message : tk.ocrFailed },
      }));
    }
  };

  const pickFile = async (key: ImgKey, picked: File) => {
    if (!KYC_IMAGE_TYPES.includes(picked.type)) {
      setErrors((e) => ({ ...e, [key]: tk.errNotImage }));
      return;
    }
    const file = await fitPhotoSize(picked, MAX_BYTES);
    if (file.size > MAX_BYTES) {
      setErrors((e) => ({ ...e, [key]: tk.errTooBig }));
      return;
    }
    setErrors((e) => ({ ...e, [key]: '' }));
    setSuccess(false);
    filesRef.current[key] = file;
    setImgs((prev) => {
      if (prev[key].preview) URL.revokeObjectURL(prev[key].preview);
      return { ...prev, [key]: { ...prev[key], preview: URL.createObjectURL(file) } };
    });
    void runOcr(key, file);
    setUploading((n) => n + 1);
    try {
      const path = await uploadKycImage(file, key);
      setImgs((prev) => ({ ...prev, [key]: { ...prev[key], url: path } }));
    } catch (e) {
      setErrors((er) => ({ ...er, [key]: e instanceof Error ? e.message : tk.uploadFailed }));
    } finally {
      setUploading((n) => n - 1);
    }
  };

  const today = toLocalInput(new Date()).slice(0, 10);
  const maxDob = latestAdultBirthDate();

  const validate = (): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!fullName.trim()) e.fullName = tk.errFullName;
    else if (!isPersonName(fullName)) e.fullName = tk.errNameFormat;
    if (!isPhone(phone)) e.phone = tk.errPhone;
    if (email.trim() && !isEmail(email)) e.email = tk.errEmail;
    const id = idNumber.trim();
    if (idType === 'CCCD' && !/^\d{12}$/.test(id)) e.idNumber = tk.errCccd;
    if (idType === 'PASSPORT' && !/^[A-Za-z0-9]{6,9}$/.test(id))
      e.idNumber = tk.errPassport;
    if (!licenseNumber.trim()) e.licenseNumber = tk.errLicenseNumber;
    else if (!isLicenseNumber(licenseNumber.trim())) e.licenseNumber = tk.errLicenseFormat;
    if (!licenseClass) e.licenseClass = tk.errLicenseClass;
    if (dob > maxDob) e.dob = tk.errDob;
    if (issueDate > today) e.issueDate = tk.errIssueDate;
    if (expiryDate && issueDate && expiryDate <= issueDate)
      e.expiryDate = tk.errExpiry;
    return e;
  };

  // Bắt buộc đủ mọi ô + ảnh giấy tờ mới cho gửi hồ sơ. Mặt sau chỉ với CCCD, ngày hết hạn chỉ với
  // hộ chiếu và bằng quốc tế
  const allFilled =
    [fullName, phone, email, address, dob, nationality, idNumber, licenseNumber, licenseClass, issueDate].every(
      (v) => v.trim() !== '',
    ) &&
    (!!expiryDate || !requiresLicenseExpiry(licenseClass)) &&
    !!imgs.front.url &&
    (idType !== 'CCCD' || !!imgs.back.url) &&
    (idType !== 'PASSPORT' || !!idExpiry) &&
    !!imgs.license.url;

  const onSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!customerId) return;
    const e = validate();
    setErrors((prev) => ({
      ...prev,
      fullName: '',
      phone: '',
      email: '',
      dob: '',
      issueDate: '',
      idNumber: '',
      licenseNumber: '',
      licenseClass: '',
      expiryDate: '',
      ...e,
    }));
    if (Object.keys(e).length || !allFilled) return;
    if (uploading > 0) {
      setSubmitError(tk.uploadingWait);
      return;
    }
    setSubmitting(true);
    setSuccess(false);
    setSubmitError(null);
    const dto: UpdateCustomerDto = {
      full_name: fullName.trim(),
      phone: normalizePhone(phone),
      email: email.trim() || undefined,
      address: address.trim() || undefined,
      date_of_birth: dob || undefined,
      nationality: nationality.trim() || undefined,
      id_type: idType,
      id_number: idNumber.trim(),
      // Đổi sang CCCD thì xóa ngày hết hạn của hộ chiếu cũ
      id_expiry_date: idType === 'PASSPORT' ? idExpiry || null : null,
      id_front_image_url: imgs.front.url || undefined,
      id_back_image_url: idType === 'CCCD' ? imgs.back.url || undefined : undefined,
      license_number: licenseNumber.trim(),
      license_class: licenseClass || undefined,
      license_issue_date: issueDate || undefined,
      license_expiry_date: expiryDate || null,
      license_image_url: imgs.license.url || undefined,
    };
    try {
      const updated = await updateCustomerKyc(customerId, dto);
      setProfile(updated);
      updateUser({
        fullName: updated.full_name,
        phone: updated.phone,
        email: updated.email ?? email.trim(),
        address: updated.address,
        idNumber: updated.id_number ?? undefined,
        licenseClass: updated.license_class,
        licenseNumber: updated.license_number,
      });
      setSuccess(true);
      toast.success(
        tk.submitOkTitle,
        tk.submitOkDesc,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : tk.submitFailed;
      setSubmitError(msg);
      toast.error(tk.submitFailed, msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <Shell>
        <div className="space-y-4 animate-pulse">
          <div className="h-9 w-64 bg-zinc-200 rounded-xl" />
          <div className="h-64 bg-zinc-200 rounded-2xl" />
        </div>
      </Shell>
    );
  }
  if (!isAuthenticated) {
    return (
      <Shell>
        <MessageCard
          title={tk.loginTitle}
          text={tk.loginDesc}
          action={
            <Link href="/login?redirect=/profile/kyc" className={btn}>
              {tk.loginNow}
              <ArrowRight className="w-4 h-4" />
            </Link>
          }
        />
      </Shell>
    );
  }
  if (!customerId) {
    return (
      <Shell>
        <MessageCard
          title={tk.customerOnlyTitle}
          text={tk.customerOnlyDesc}
        />
      </Shell>
    );
  }
  if (loadError) {
    return (
      <Shell>
        <MessageCard
          title={tk.loadErrorTitle}
          text={loadError}
          action={
            <button type="button" onClick={load} className={btn}>
              {tk.retry}
            </button>
          }
        />
      </Shell>
    );
  }
  if (!profile) {
    return (
      <Shell>
        <div className="space-y-4 animate-pulse">
          <div className="h-9 w-64 bg-zinc-200 rounded-xl" />
          <div className="h-64 bg-zinc-200 rounded-2xl" />
        </div>
      </Shell>
    );
  }

  const kyc = KYC_UI[profile.kyc_status ?? 'PENDING'];
  const fieldErr = (k: string) =>
    errors[k] ? (
      <span className="text-xs text-rose-700 font-semibold" role="alert">
        {errors[k]}
      </span>
    ) : null;
  const fieldset =
    'border border-[#ebebef] rounded-2xl bg-white p-6 space-y-5 shadow-sm [&>*:not(legend)]:clear-both';

  return (
    <Shell>
      <div className="space-y-1">
        <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">
          {tk.headerLabel}
        </span>
        <h1 className="text-3xl font-bold tracking-tight text-[#141419]">{tk.title}</h1>
        <p className="text-sm text-[#6a6a74]">
          {tk.subtitle}
        </p>
      </div>

      <div className="flex flex-wrap gap-6 items-start">
        <form onSubmit={onSubmit} noValidate className="flex-[999_1_560px] min-w-0 space-y-5">
          {success && (
            <div
              role="status"
              className="bg-[#12a05c]/10 border border-[#12a05c]/30 text-[#0F884E] text-sm font-bold rounded-2xl px-5 py-4"
            >
              {tk.successBanner}
            </div>
          )}
          {submitError && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-900 text-sm font-semibold rounded-2xl px-5 py-4"
            >
              {submitError}
            </div>
          )}

          <fieldset className={fieldset}>
            <legend className="float-left w-full text-lg font-bold text-[#141419]">
              {tk.personal}
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="fname" className={labelCls}>
                  {tk.fullName} <span className="text-rose-500">*</span>
                </label>
                <input
                  id="fname"
                  type="text"
                  maxLength={150}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  aria-invalid={!!errors.fullName}
                  placeholder={tk.fullNamePlaceholder}
                  className={inputCls}
                />
                {fieldErr('fullName')}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="fphone" className={labelCls}>
                  {tk.phone} <span className="text-rose-500">*</span>
                </label>
                <input
                  id="fphone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(phoneChars(e.target.value))}
                  aria-invalid={!!errors.phone}
                  placeholder={tk.phonePlaceholder}
                  className={inputCls}
                />
                {fieldErr('phone')}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="femail" className={labelCls}>
                  {tk.email}
                </label>
                <input
                  id="femail"
                  type="email"
                  maxLength={150}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={!!errors.email}
                  placeholder={tk.emailPlaceholder}
                  className={inputCls}
                />
                {fieldErr('email')}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="fnat" className={labelCls}>
                  {tk.nationality}
                </label>
                <input
                  id="fnat"
                  type="text"
                  maxLength={80}
                  value={nationality}
                  onChange={(e) => setNationality(e.target.value)}
                  placeholder={tk.nationalityPlaceholder}
                  className={inputCls}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="fdob" className={labelCls}>
                  {tk.dob}
                </label>
                <input
                  id="fdob"
                  type="date"
                  max={maxDob}
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  aria-invalid={!!errors.dob}
                  className={inputCls}
                />
                {fieldErr('dob')}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="faddr" className={labelCls}>
                {tk.address}
              </label>
              <input
                id="faddr"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={tk.addressPlaceholder}
                className={inputCls}
              />
            </div>
          </fieldset>

          <fieldset className={fieldset}>
            <legend className="float-left w-full text-lg font-bold text-[#141419]">
              {tk.idSection}
            </legend>
            <div
              role="radiogroup"
              aria-label={tk.idTypeAria}
              className="inline-flex gap-1 p-1 bg-[#fafafa] border border-[#ebebef] rounded-xl"
            >
              {([
                ['CCCD', tk.idCccd],
                ['PASSPORT', tk.idPassport],
              ] as [IdType, string][]).map(([v, l]) => (
                <label
                  key={v}
                  className={`min-h-[40px] px-4 rounded-lg text-sm font-bold cursor-pointer inline-flex items-center transition ${
                    idType === v ? 'bg-[#141419] text-[#ffc709] shadow-sm' : 'text-[#6a6a74]'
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
                {idType === 'CCCD' ? tk.cccdNumber : tk.passportNumber}
              </label>
              <input
                id="idn"
                type="text"
                inputMode={idType === 'CCCD' ? 'numeric' : 'text'}
                value={idNumber}
                onChange={(e) => setIdNumber(idNumberChars(idType, e.target.value))}
                aria-invalid={!!errors.idNumber}
                className={inputCls}
              />
              {fieldErr('idNumber')}
            </div>

            {idType === 'PASSPORT' && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="idx" className={labelCls}>
                  {tk.passportExpiry}
                </label>
                <input
                  id="idx"
                  type="date"
                  value={idExpiry}
                  onChange={(e) => setIdExpiry(e.target.value)}
                  className={inputCls}
                />
                <span className="text-xs text-[#8a8a94]">{tk.passportExpiryHint}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <ImageSlot
                label={tk.front}
                img={imgs.front}
                error={errors.front}
                onPick={(f) => pickFile('front', f)}
              />
              {idType === 'CCCD' && (
                <ImageSlot
                  label={tk.back}
                  img={imgs.back}
                  error={errors.back}
                  onPick={(f) => pickFile('back', f)}
                />
              )}
            </div>
            <OcrPanel state={ocr.front} canRescan={!!filesRef.current.front} onRescan={() => filesRef.current.front && runOcr('front', filesRef.current.front)} />
            {idType === 'CCCD' && (
              <OcrPanel state={ocr.back} canRescan={!!filesRef.current.back} onRescan={() => filesRef.current.back && runOcr('back', filesRef.current.back)} />
            )}
          </fieldset>

          <fieldset className={fieldset}>
            <legend className="float-left w-full text-lg font-bold text-[#141419]">
              {tk.licenseSection}
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="lic" className={labelCls}>
                  {tk.licenseNumber}
                </label>
                <input
                  id="lic"
                  type="text"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(licenseChars(e.target.value))}
                  aria-invalid={!!errors.licenseNumber}
                  className={inputCls}
                />
                {fieldErr('licenseNumber')}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cls" className={labelCls}>
                  {tk.licenseClass}
                </label>
                <select
                  id="cls"
                  value={licenseClass}
                  onChange={(e) => {
                    setLicenseClass(e.target.value as LicenseClass | '');
                    setErrors((prev) => ({ ...prev, licenseClass: '' }));
                  }}
                  aria-invalid={!!errors.licenseClass}
                  className={inputCls}
                >
                  <option value="">{tk.licenseClassPlaceholder}</option>
                  {LICENSE_VALUES.map((v) => (
                    <option key={v} value={v}>
                      {tk.licenseOptions[v]}
                    </option>
                  ))}
                </select>
                {fieldErr('licenseClass')}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="iss" className={labelCls}>
                  {tk.issueDate}
                </label>
                <input
                  id="iss"
                  type="date"
                  max={today}
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  aria-invalid={!!errors.issueDate}
                  className={inputCls}
                />
                {fieldErr('issueDate')}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="exp" className={labelCls}>
                  {tk.expiryDate}
                </label>
                <input
                  id="exp"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  aria-invalid={!!errors.expiryDate}
                  className={inputCls}
                />
                {fieldErr('expiryDate') ?? (
                  <span className="text-xs text-[#8a8a94]">{tk.expiryHint}</span>
                )}
              </div>
            </div>
            <ImageSlot
              tall
              label={tk.licenseFront}
              img={imgs.license}
              error={errors.license}
              onPick={(f) => pickFile('license', f)}
            />
            <OcrPanel state={ocr.license} canRescan={!!filesRef.current.license} onRescan={() => filesRef.current.license && runOcr('license', filesRef.current.license)} />
            <p className="text-xs text-[#6a6a74] bg-[#fafafa] border border-[#ebebef] rounded-xl px-3.5 py-2.5">
              {tk.rule2025}
            </p>
          </fieldset>

          {!allFilled && <p className="text-right text-xs font-semibold text-rose-600">{tk.fillAll}</p>}
          <div className="flex flex-wrap justify-end gap-3">
            <Link
              href="/my-rentals"
              className="inline-flex items-center justify-center h-12 px-5 rounded-xl border border-[#ced4da] bg-white hover:border-[#141419] font-bold text-sm transition"
            >
              {tk.back_}
            </Link>
            <button
              type="submit"
              disabled={submitting || uploading > 0 || !allFilled}
              className="h-12 px-7 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] disabled:opacity-60 text-[#141419] font-bold text-sm transition shadow-sm"
            >
              {submitting ? tk.submitting : tk.submit}
            </button>
          </div>
        </form>

        <aside className="flex-1 basis-80 min-w-0 space-y-5">
          <div className="bg-white border border-[#ebebef] rounded-2xl p-6 space-y-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-base">{tk.verifyStatus}</h2>
              <span
                className={`shrink-0 whitespace-nowrap text-xs font-bold px-2.5 py-1 rounded-full ${kyc.badge}`}
              >
                {tk.status[profile.kyc_status ?? 'PENDING']}
              </span>
            </div>
            <ol className="space-y-3.5 list-none">
              {tk.steps.map((s, i) => (
                <li key={s.title} className="flex gap-3">
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center flex-none ${
                      i < kyc.done ? 'bg-[#ffc709] text-[#141419]' : 'bg-[#ebebef] text-[#6a6a74]'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-bold text-[#141419]">{s.title}</span>
                    <span className="text-xs text-[#6a6a74]">{s.sub}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <div className="bg-[#141419] text-white rounded-2xl p-5 space-y-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#ffc709]">
              <ShieldCheck className="w-4 h-4" />
              {tk.ruleTitle}
            </span>
            <p className="text-xs leading-relaxed text-white/80">
              {tk.ruleBody}
            </p>
          </div>
        </aside>
      </div>

      <DebtsPanel debts={debts} isRestricted={profile.is_restricted} onPaid={refreshDebts} />
    </Shell>
  );
}

function useRefValue<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
