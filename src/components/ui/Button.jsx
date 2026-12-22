import React from 'react';

const VARIANT_CLASSES = {
  primary:
    'bg-accent text-accent-fg border border-transparent hover-primary active:bg-accent-hover',
  secondary:
    'bg-surface text-ink-primary border border-subtle hover-surface active:bg-raised',
  ghost:
    'bg-transparent text-ink-secondary border border-transparent hover-surface hover-text active:bg-raised',
  danger:
    'bg-status-danger-tint text-status-danger-fg border border-transparent active:opacity-90',
};

const SIZE_CLASSES = {
  md: 'min-h-[44px] lg:min-h-[40px] px-4 text-[14px]',
  sm: 'min-h-[44px] lg:min-h-[36px] px-3 text-[13px]',
  cta: 'min-h-[48px] lg:min-h-[44px] px-5 text-[15px]',
};

/**
 * Standard Button primitive using semantic theme variables.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  fullWidth = false,
  className = '',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-45 ${
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary
      } ${SIZE_CLASSES[size] || SIZE_CLASSES.md} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * Touch-safe IconButton (44px touch, 36px desktop).
 */
export function IconButton({
  label,
  variant = 'secondary',
  active = false,
  type = 'button',
  className = '',
  children,
  ...props
}) {
  const activeStyle = active
    ? 'bg-raised text-accent border border-subtle'
    : VARIANT_CLASSES[variant] || VARIANT_CLASSES.secondary;

  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control transition-colors duration-100 lg:h-9 lg:w-9 disabled:cursor-not-allowed disabled:opacity-45 ${activeStyle} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
