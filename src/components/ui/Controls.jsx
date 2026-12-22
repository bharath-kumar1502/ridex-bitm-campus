import React from 'react';

/**
 * Tonal segmented control: avoids competing solid accent fills so each view keeps one primary CTA.
 */
export function SegmentedControl({
  options,
  value,
  onChange,
  ariaLabel,
  fullWidth = false,
  compactOnDesktop = true,
  className = '',
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex min-w-0 items-center gap-1 rounded-control bg-canvas p-1 ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex min-w-0 items-center justify-center gap-1.5 rounded-badge px-3 text-[13px] font-medium transition-colors duration-100 ${
              compactOnDesktop ? 'min-h-[44px] lg:min-h-[34px]' : 'min-h-[44px]'
            } ${fullWidth ? 'flex-1' : 'shrink-0'} ${
              active
                ? 'bg-raised text-ink-primary'
                : 'text-ink-secondary hover-text active:bg-raised'
            }`}
          >
            {Icon && (
              <Icon
                className={`h-4 w-4 shrink-0 ${active ? 'text-accent' : 'text-ink-tertiary'}`}
                strokeWidth={1.75}
              />
            )}
            <span className="truncate">{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`rounded-badge px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums ${
                  active ? 'bg-accent-tint text-accent' : 'bg-surface text-ink-tertiary'
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Filter or quick-pick chip using tonal surface / tinted accent active state.
 */
export function Chip({
  selected = false,
  type = 'button',
  className = '',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={`inline-flex min-h-[36px] shrink-0 snap-start items-center gap-1.5 rounded-control px-3 text-[13px] font-medium transition-colors duration-100 ${
        selected
          ? 'bg-accent-tint text-accent'
          : 'bg-raised text-ink-secondary hover-text active:bg-surface'
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * Desktop-only tooltip wrapper.
 */
export function Tooltip({ content, side = 'bottom', children }) {
  if (!content) return children;
  const pos =
    side === 'top'
      ? 'bottom-full left-1/2 -translate-x-1/2 mb-1.5'
      : side === 'left'
        ? 'right-full top-1/2 -translate-y-1/2 mr-1.5'
        : side === 'right'
          ? 'left-full top-1/2 -translate-y-1/2 ml-1.5'
          : 'top-full left-1/2 -translate-x-1/2 mt-1.5';

  return (
    <span className="group/tip relative inline-flex">
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute z-50 hidden whitespace-nowrap rounded-control border border-subtle bg-surface px-2 py-1 text-[12px] font-medium text-ink-primary opacity-0 transition-opacity duration-100 lg:block lg:group-hover/tip:opacity-100 lg:group-focus-within/tip:opacity-100 ${pos}`}
      >
        {content}
      </span>
    </span>
  );
}
