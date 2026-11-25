import React from 'react';

interface BrandLogoProps {
  variant?: 'dark' | 'light';
  className?: string;
}

/**
 * Custom MotoRental brand logo (geometric emblem + bold wordmark).
 * - variant="light": white text for dark/transparent headers & footer
 * - variant="dark": dark #141419 text for white headers
 */
export default function BrandLogo({ variant = 'dark', className = '' }: BrandLogoProps) {
  const mainText = variant === 'light' ? 'text-white' : 'text-[#141419]';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width="38"
        height="38"
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="40" height="40" rx="11" fill="#FFC709" />
        {/* Stylized dynamic wheel & wing/speed emblem */}
        <circle cx="13.5" cy="25.5" r="4.5" stroke="#141419" strokeWidth="2.6" />
        <circle cx="27.5" cy="25.5" r="4.5" stroke="#141419" strokeWidth="2.6" />
        <path
          d="M13.5 25.5L18.5 16H24.5L27.5 25.5"
          stroke="#141419"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M22.5 12H27L29 16"
          stroke="#141419"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9 17.5H15.5"
          stroke="#141419"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
      <span className={`text-[21px] font-extrabold tracking-tight leading-none ${mainText}`}>
        Moto<span className="text-[#ffc709]">Rental</span>
      </span>
    </span>
  );
}
