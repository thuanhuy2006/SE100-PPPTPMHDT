'use client';

import { useEffect, useState } from 'react';
import { Bike } from 'lucide-react';

/** Backend thumbnail, with a neutral placeholder when missing or failing to load. */
export default function ModelImage({ src, alt, className }: { src?: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (!src || failed) {
    return (
      <div className={`${className ?? ''} bg-slate-100 flex items-center justify-center text-slate-400`}>
        <Bike className="w-1/4 h-1/4 min-w-8 min-h-8 max-w-14 max-h-14" aria-label={alt} />
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />;
}
