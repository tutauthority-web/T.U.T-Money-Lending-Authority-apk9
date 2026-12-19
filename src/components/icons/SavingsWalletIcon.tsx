import React from 'react';

export interface SavingsWalletIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
  strokeWidth?: number | string;
}

/**
 * Custom thin-outline SVG icon (Option 02): a wallet outline with a coin
 * bearing the Bengali Taka symbol (৳) rising from the top slot.
 * Drawn on a 24x24 grid with rounded caps/joins and currentColor strokes
 * to match neighboring Lucide navigation icons seamlessly.
 */
export const SavingsWalletIcon: React.FC<SavingsWalletIconProps> = ({
  size = 24,
  strokeWidth = 2,
  className = '',
  width,
  height,
  ...props
}) => {
  const numStroke = typeof strokeWidth === 'number' ? strokeWidth : parseFloat(String(strokeWidth)) || 2;
  const takaStroke = Math.max(1.25, Number((numStroke * 0.8).toFixed(2)));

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
      {/* Coin rising from the top slot */}
      <path d="M8.5 11a4.9 4.9 0 1 1 7 0" />
      {/* Bengali Taka symbol (৳) inside coin — font-independent stroke */}
      <path
        d="M10.45 4.85c.5-.06.88.24.88.78v2.22c0 .92.52 1.4 1.24 1.4.72 0 1.24-.45 1.24-1.08 0-.56-.38-.96-.9-.96-.36 0-.66.18-.82.46"
        strokeWidth={takaStroke}
      />
      <path d="M10.2 6.55h2.95" strokeWidth={takaStroke} />
      {/* Wallet back top edge flanking the coin */}
      <path d="M4 9.2C4 8.2 4.8 7.5 5.8 7.5h1.3" />
      <path d="M16.9 7.5h.3A1.8 1.8 0 0 1 19 9.3V11" />
      {/* Wallet outer body */}
      <path d="M4 9.2v9.3A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-1.1" />
      {/* Wallet front top lip */}
      <path d="M20 13.6V13a2 2 0 0 0-2-2H5.8A1.8 1.8 0 0 1 4 9.2" />
      {/* Right magnetic snap clasp */}
      <path d="M20.5 13.6h-3.3a1.9 1.9 0 0 0 0 3.8h3.3a.5.5 0 0 0 .5-.5v-2.8a.5.5 0 0 0-.5-.5Z" />
      <circle cx="17.5" cy="15.5" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
};

export default SavingsWalletIcon;
