import React from 'react';

/**
 * Single page gutter & max-width wrapper for all scrollable views.
 */
export function Screen({ children, className = '', flush = false }) {
  if (flush) {
    return <div className={`w-full max-w-full min-w-0 ${className}`}>{children}</div>;
  }
  return (
    <div
      className={`mx-auto w-full max-w-[1280px] min-w-0 px-4 py-4 md:px-6 lg:px-8 lg:py-6 ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Tonal surface card separated primarily by tone and at most 1px outer border.
 * Never nest bordered boxes inside a Card; separate inner sections with divider lines.
 */
export function Card({
  children,
  raised = false,
  bordered = true,
  padding = 'none',
  className = '',
  as: Component = 'div',
  ...props
}) {
  const padMap = {
    none: '',
    sm: 'p-3',
    md: 'p-4',
    lg: 'p-4 lg:p-6',
  };
  const bg = raised ? 'bg-raised' : 'bg-surface';
  const borderCls = bordered ? 'border border-subtle' : '';
  return (
    <Component
      className={`min-w-0 rounded-card ${borderCls} ${bg} ${padMap[padding] || ''} ${className}`}
      {...props}
    >
      {children}
    </Component>
  );
}

/**
 * Crisp section heading inside a Card or Screen.
 */
export function SectionHeader({
  title,
  subtitle,
  badge,
  action,
  className = '',
}) {
  return (
    <div className={`flex min-w-0 items-start justify-between gap-3 ${className}`}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="truncate text-[17px] font-semibold leading-6 text-ink-primary">
            {title}
          </h2>
          {badge}
        </div>
        {subtitle && (
          <p className="mt-0.5 text-[14px] leading-5 text-ink-secondary">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/**
 * Calm Stat block: no colored icon tile; single 16px tertiary icon, 24px/600 value, 13px secondary label.
 * Mono tabular-nums strictly when `mono` prop is true (numeric IDs/times/distances).
 */
export function Stat({
  label,
  value,
  sub,
  icon: Icon,
  mono = false,
  inline = false,
  onClick,
  className = '',
}) {
  if (inline) {
    return (
      <div className={`flex min-w-0 items-center gap-2 text-[13px] ${className}`}>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-ink-tertiary" strokeWidth={1.75} />}
        <span className="font-mono font-semibold text-ink-primary tabular-nums">{value}</span>
        {label && <span className="truncate text-ink-secondary">{label}</span>}
      </div>
    );
  }

  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`flex min-w-0 flex-col justify-between rounded-card border border-subtle bg-surface p-4 text-left transition-colors duration-100 ${
        onClick ? 'hover-surface cursor-pointer active:bg-raised' : ''
      } ${className}`}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate text-[13px] font-medium text-ink-secondary">{label}</span>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-ink-tertiary" strokeWidth={1.75} />}
      </div>
      <div className="mt-2 min-w-0">
        <p
          className={`truncate text-[24px] font-semibold leading-7 text-ink-primary tabular-nums ${
            mono ? 'font-mono' : 'font-sans'
          }`}
        >
          {value}
        </p>
        {sub && <p className="mt-1 truncate text-[12px] text-ink-tertiary">{sub}</p>}
      </div>
    </Tag>
  );
}

/**
 * Muted status badge: 12px, weight 500, 6px radius, 12% tinted background, no glow, no pulsing dot.
 */
export function StatusBadge({
  label,
  tone = 'neutral', // 'neutral' | 'info' | 'accent' | 'success' | 'warning' | 'danger'
  dot = false,
  mono = false,
  icon: Icon,
  className = '',
}) {
  const styles = {
    neutral: {
      wrap: 'bg-raised text-ink-secondary',
      dot: 'bg-ink-tertiary',
    },
    info: {
      wrap: 'bg-accent-tint text-accent',
      dot: 'bg-accent',
    },
    accent: {
      wrap: 'bg-accent-tint text-accent',
      dot: 'bg-accent',
    },
    success: {
      wrap: 'bg-status-success-tint text-status-success-fg',
      dot: 'bg-status-success',
    },
    warning: {
      wrap: 'bg-status-warning-tint text-status-warning-fg',
      dot: 'bg-status-warning',
    },
    danger: {
      wrap: 'bg-status-danger-tint text-status-danger-fg',
      dot: 'bg-status-danger',
    },
  };
  const cfg = styles[tone] || styles.neutral;

  return (
    <span
      className={`inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-badge px-2 py-0.5 text-[12px] font-medium leading-4 ${
        mono ? 'font-mono tabular-nums' : 'font-sans'
      } ${cfg.wrap} ${className}`}
    >
      {Icon ? (
        <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
      ) : (
        dot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cfg.dot}`} />
      )}
      <span className="truncate">{label}</span>
    </span>
  );
}

/**
 * Form field wrapper using semantic tokens.
 */
export function Field({
  label,
  htmlFor,
  trailing,
  caption,
  error,
  children,
  className = '',
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      {(label || trailing) && (
        <div className="mb-1.5 flex min-w-0 items-center justify-between gap-2">
          {label && (
            <label
              htmlFor={htmlFor}
              className="truncate text-[13px] font-medium text-ink-secondary"
            >
              {label}
            </label>
          )}
          {trailing && <div className="shrink-0">{trailing}</div>}
        </div>
      )}
      {children}
      {error && (
        <p className="mt-1.5 text-[12px] font-medium text-status-danger-fg" role="alert">
          {error}
        </p>
      )}
      {!error && caption && (
        <p className="mt-1.5 text-[12px] leading-4 text-ink-tertiary">{caption}</p>
      )}
    </div>
  );
}

/**
 * Tonal skeleton placeholder.
 */
export function Skeleton({ className = 'h-4 w-full' }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-control bg-raised ${className}`}
    />
  );
}
