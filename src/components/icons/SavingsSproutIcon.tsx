import React from 'react';

export interface SavingsSproutIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
  strokeWidth?: number | string;
}

/**
 * Custom thin-outline SVG icon depicting a two-leaf sprout growing out of stacked coins.
 * Drawn on a 24x24 grid with rounded caps/joins and currentColor strokes to match Lucide icons.
 */
export const SavingsSproutIcon: React.FC<SavingsSproutIconProps> = ({
  size = 24,
  strokeWidth = 2,
  className = '',
  width,
  height,
  ...props
}) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={width ?? size}
      height={height ?? size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {/* Left leaf (smaller) */}
      <path d="M11.6 9.6C8.4 9.6 5.2 7.8 5 4.6c3.2-.1 5.8 1.6 6.6 5Z" />
      {/* Right leaf (larger) */}
      <path d="M11.7 9.1C12 5 15.2 2.8 19.4 2.8c-.2 4.2-3 6.6-7.7 6.3Z" />
      {/* Stem emerging from center of top coin */}
      <path d="M11.3 12.8c0-1.4.2-2.6.4-3.6" />
      {/* Top coin upper face */}
      <ellipse cx="11" cy="12.8" rx="5.2" ry="1.9" />
      {/* Top coin side/bottom rim */}
      <path d="M5.8 12.8v2.1a5.2 1.9 0 0 0 10.4 0v-2.1" />
      {/* Bottom coin exposed rim around top coin */}
      <path d="M5.8 14.9c-.8.4-1.3 1-1.3 1.6a7.5 2.3 0 0 0 15 0c0-.7-1.3-1.4-3.3-1.7" />
      {/* Bottom coin lower edge */}
      <path d="M4.5 16.5v2.3a7.5 2.3 0 0 0 15 0v-2.3" />
    </svg>
  );
};

export default SavingsSproutIcon;
