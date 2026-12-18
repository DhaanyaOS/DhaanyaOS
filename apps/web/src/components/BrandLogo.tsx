import React from 'react';

export interface BrandLogoProps {
  alt?: string;
  className?: string;
  imgClassName?: string;
  showWordmark?: boolean;
  wordmark?: string;
  wordmarkClassName?: string;
}

/**
 * Renders the icon-only DhaanyaOS logo with instant theme-aware swapping (`dark:hidden` / `dark:block`),
 * and optionally renders the DhaanyaOS wordmark in theme-matched navy (light) or crisp white (dark).
 */
export const BrandLogo: React.FC<BrandLogoProps> = React.memo(
  ({
    alt = 'DhaanyaOS Logo',
    className = 'p-1 bg-[#F7F8F7] dark:bg-[#15181F] rounded-lg border border-[#E5E9EF] dark:border-[#2A2F38]',
    imgClassName = 'h-8 w-auto object-contain',
    showWordmark = false,
    wordmark = 'DhaanyaOS',
    wordmarkClassName = 'text-base font-black tracking-[-0.025em] text-[#15548A] dark:text-white leading-none select-none',
  }) => {
    const iconBox = (
      <div className={className}>
        <img
          src="/brand/dhaanyaos-logo.png"
          alt={alt}
          className={`${imgClassName} block dark:hidden`}
        />
        <img
          src="/brand/dhaanyaos-logo-dark.png"
          alt={alt}
          className={`${imgClassName} hidden dark:block rounded-md`}
        />
      </div>
    );

    if (!showWordmark) {
      return iconBox;
    }

    return (
      <div className="inline-flex items-center gap-2.5 shrink-0">
        {iconBox}
        <span className={wordmarkClassName}>{wordmark}</span>
      </div>
    );
  }
);
