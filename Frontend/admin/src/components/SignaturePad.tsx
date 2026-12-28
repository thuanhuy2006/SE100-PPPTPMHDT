'use client';

import React, { useRef, useState } from 'react';
import { RotateCcw, CheckCircle2 } from 'lucide-react';

interface SignaturePadProps {
  label: string;
  /** Ảnh chữ ký PNG (data URL, vài KB) sau mỗi nét ký; null khi xóa để ký lại */
  onChange: (signature: string | null) => void;
}

export default function SignaturePad({ label, onChange }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasInkRef = useRef(false);
  const [signed, setSigned] = useState(false);

  const getCoords = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    if ('touches' in e && e.touches.length > 0) {
      return {
        x: (e.touches[0].clientX - rect.left) * scaleX,
        y: (e.touches[0].clientY - rect.top) * scaleY,
      };
    }
    const me = e as React.MouseEvent<HTMLCanvasElement>;
    return {
      x: (me.clientX - rect.left) * scaleX,
      y: (me.clientY - rect.top) * scaleY,
    };
  };

  const startDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
  ) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#181d26';
  };

  const moveDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
  ) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    hasInkRef.current = true;
    if (!signed) setSigned(true);
  };

  const stopDraw = () => {
    if (drawingRef.current && hasInkRef.current && canvasRef.current) {
      onChange(canvasRef.current.toDataURL('image/png'));
    }
    drawingRef.current = false;
  };

  const clear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    hasInkRef.current = false;
    setSigned(false);
    onChange(null);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-muted flex items-center gap-1.5">
          <span>{label}</span>
          {signed && (
            <span className="inline-flex items-center gap-1 text-[11px] text-success">
              <CheckCircle2 className="w-3 h-3" /> Đã ký
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={clear}
          className="text-[11px] text-subtle hover:text-ink inline-flex items-center gap-1"
        >
          <RotateCcw className="w-3 h-3" />
          Ký lại
        </button>
      </div>
      <div className="border border-dashed border-border-strong rounded-sm bg-canvas overflow-hidden">
        <canvas
          ref={canvasRef}
          width={420}
          height={110}
          onMouseDown={startDraw}
          onMouseMove={moveDraw}
          onMouseUp={stopDraw}
          onMouseLeave={stopDraw}
          onTouchStart={startDraw}
          onTouchMove={moveDraw}
          onTouchEnd={stopDraw}
          className="w-full h-24 cursor-crosshair touch-none block"
        />
      </div>
    </div>
  );
}
