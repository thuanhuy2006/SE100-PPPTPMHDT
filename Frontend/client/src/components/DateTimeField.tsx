'use client';

import { useRef } from 'react';
import { CalendarDays } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';

/**
 * O chon ngay gio hien thi co dinh dd/mm/yyyy + gio 24h (khong phu thuoc locale trinh duyet).
 * value / min theo dinh dang cua datetime-local: "YYYY-MM-DDTHH:mm".
 */
interface DateTimeFieldProps {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  label: string;
  /** class cho tung o (ngay & gio) de khop giao dien trang dang dung */
  controlClassName?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`);

function toDisplayDate(isoDate: string, placeholder: string): string {
  const [y, m, d] = isoDate.split('-');
  return y && m && d ? `${d}/${m}/${y}` : placeholder;
}

export default function DateTimeField({ value, onChange, min, label, controlClassName = '' }: DateTimeFieldProps) {
  const { t } = useLanguage();
  const tdt = t.account.dateTime;
  const dateRef = useRef<HTMLInputElement>(null);
  const [date = '', time = ''] = value.split('T');
  const [minDate = '', minTime = ''] = (min || '').split('T');

  const times = TIME_OPTIONS.includes(time) || !time ? TIME_OPTIONS : [...TIME_OPTIONS, time].sort();

  const openPicker = () => {
    const input = dateRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
      input.click();
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      <div className="relative flex-[999_1_0%] min-w-max">
        <button
          type="button"
          onClick={openPicker}
          aria-label={tdt.dateAria(label)}
          className={`w-full flex items-center justify-between gap-2 text-left ${controlClassName}`}
        >
          <span>{toDisplayDate(date, tdt.datePlaceholder)}</span>
          <CalendarDays className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
        </button>
        <input
          ref={dateRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={date}
          min={minDate || undefined}
          onChange={(e) => e.target.value && onChange(`${e.target.value}T${time || '08:00'}`)}
          className="absolute left-0 bottom-0 w-full h-0 opacity-0 pointer-events-none"
        />
      </div>
      <select
        aria-label={tdt.timeAria(label)}
        value={time}
        disabled={!date}
        onChange={(e) => onChange(`${date}T${e.target.value}`)}
        className={`grow disabled:opacity-50 ${controlClassName}`}
      >
        {!time && <option value="">--:--</option>}
        {times.map((t) => (
          <option key={t} value={t} disabled={date === minDate && !!minTime && t < minTime && t !== time}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );
}
