import React, { useState, useRef } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';
import { useIsDesktop } from '../../hooks/useMediaQuery';

/**
 * Adaptive Ride Pool sheet/panel using semantic surface & divider variables.
 */
export function ResponsiveSheet({
  header,
  footer,
  children,
  onSnapChange,
  className = '',
}) {
  const isDesktop = useIsDesktop();
  const [expanded, setExpanded] = useState(false);
  const touchStartYRef = useRef(null);

  const toggleExpand = () => {
    setExpanded((prev) => {
      const next = !prev;
      setTimeout(() => onSnapChange?.(next ? 'full' : 'half'), 50);
      return next;
    });
  };

  if (isDesktop) {
    return (
      <aside
        aria-label="Ride Pool panel"
        className={`flex h-full w-[400px] shrink-0 flex-col border-l border-subtle bg-surface min-w-0 ${className}`}
      >
        {header && (
          <div className="shrink-0 border-b border-divider px-4 py-3">
            {header}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-divider bg-surface px-4 py-3">
            {footer}
          </div>
        )}
      </aside>
    );
  }

  return (
    <section
      aria-label="Ride Pool controls"
      className={`relative z-20 flex w-full max-w-full flex-col rounded-t-card border-t border-subtle bg-surface min-w-0 transition-all duration-150 ${
        expanded ? '-mt-28 min-h-[72dvh]' : '-mt-3'
      } ${className}`}
    >
      <div
        onTouchStart={(e) => {
          touchStartYRef.current = e.touches?.[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartYRef.current == null) return;
          const endY = e.changedTouches?.[0]?.clientY ?? touchStartYRef.current;
          const delta = touchStartYRef.current - endY;
          touchStartYRef.current = null;
          if (delta > 36 && !expanded) toggleExpand();
          else if (delta < -36 && expanded) toggleExpand();
        }}
        className="flex shrink-0 items-center justify-between px-4 pt-2 pb-1"
      >
        <span className="w-8" aria-hidden="true" />
        <button
          type="button"
          onClick={toggleExpand}
          aria-label={expanded ? 'Collapse sheet' : 'Expand sheet'}
          aria-expanded={expanded}
          className="flex h-6 items-center gap-1.5 rounded-control px-3 text-[12px] font-medium text-ink-tertiary active:bg-raised"
        >
          <span className="h-1 w-8 rounded-full bg-subtle" />
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </button>
        <span className="w-8" aria-hidden="true" />
      </div>

      {header && (
        <div className="shrink-0 border-b border-divider px-4 pb-2.5">
          {header}
        </div>
      )}

      <div className="min-w-0 flex-1 px-4 py-3">{children}</div>

      {footer && (
        <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-10 shrink-0 border-t border-divider bg-surface px-4 py-2.5">
          {footer}
        </div>
      )}
    </section>
  );
}
