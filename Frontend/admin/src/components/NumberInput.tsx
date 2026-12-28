'use client';

import { useEffect, useRef, type ChangeEvent, type InputHTMLAttributes } from 'react';
import {
  caretAfterFormat,
  cleanPastedNumber,
  formatNumber,
  numberError,
  parseNumber,
} from '@/lib/input-rules';

type NativeProps = InputHTMLAttributes<HTMLInputElement>;

interface NumberInputProps extends Omit<NativeProps, 'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'> {
  value: number | string | undefined;
  min?: number;
  max?: number;
  step?: number;
  /** `undefined` khi ô trống. */
  onChange: (value: number | undefined) => void;
}

/** Ô số nguyên không âm: chỉ nhận chữ số, tự hiện dấu chấm hàng nghìn, báo lỗi bằng tiếng Việt. */
export default function NumberInput({ value, min, max, step, onChange, ...rest }: NumberInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const current = value === '' || value === undefined ? undefined : Number(value);
  const error = numberError(current, { min, max, step, required: rest.required });

  useEffect(() => {
    ref.current?.setCustomValidity(error);
  }, [error]);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    const digitsAfter = el.value.slice(el.selectionStart ?? el.value.length).replace(/\D/g, '').length;
    const next = parseNumber(el.value);
    const isForwardDelete = (e.nativeEvent as InputEvent).inputType === 'deleteContentForward';
    el.value = formatNumber(next);
    const caret = caretAfterFormat(el.value, digitsAfter, isForwardDelete);
    el.setSelectionRange(caret, caret);
    onChange(next);
  };

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={formatNumber(current)}
      onChange={handleChange}
      onPaste={(e) => {
        e.preventDefault();
        const digits = cleanPastedNumber(e.clipboardData.getData('text'));
        if (!digits) return;
        const el = e.currentTarget;
        el.setRangeText(digits, el.selectionStart ?? 0, el.selectionEnd ?? 0, 'end');
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const next = (current ?? 0) + (e.key === 'ArrowUp' ? 1 : -1) * (step ?? 1);
        onChange(Math.min(max ?? Infinity, Math.max(min ?? 0, next)));
      }}
    />
  );
}
