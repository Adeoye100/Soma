import React from 'react';

export interface AppIconProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
  alt?: string;
}

/**
 * AppIcon component that displays the Somma mark with rounded circular corners.
 * Uses optimized 128px WebP assets (~1 KB each) instead of full-resolution JPEGs.
 */
export const AppIcon: React.FC<AppIconProps> = ({
  className = 'size-8',
  alt = 'Somma Logo',
  ...rest
}) => {
  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 rounded-full overflow-hidden border border-border/40 ${className}`}
      {...rest}
    >
      {/* Light mode logo */}
      <img
        src="/Somma-logo-white-128.webp"
        alt={alt}
        width={32}
        height={32}
        decoding="async"
        className="w-full h-full object-cover rounded-full dark:hidden"
      />
      {/* Dark mode logo */}
      <img
        src="/Somma-logo-128.webp"
        alt={alt}
        width={32}
        height={32}
        decoding="async"
        className="w-full h-full object-cover rounded-full hidden dark:block"
      />
    </div>
  );
};

export default AppIcon;
