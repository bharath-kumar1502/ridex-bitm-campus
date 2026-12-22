import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useIsDesktop } from '../../hooks/useMediaQuery';
import { IconButton } from './Button';

/**
 * Accessible adaptive Modal using semantic theme variables.
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  dismissible = true,
  maxWidthClass = 'lg:max-w-[480px]',
}) {
  const isDesktop = useIsDesktop();
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    previousFocusRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = setTimeout(() => {
      if (!dialogRef.current) return;
      if (dialogRef.current.contains(document.activeElement)) return;
      const focusables = dialogRef.current.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length > 0) focusables[0].focus();
      else dialogRef.current.focus();
    }, 20);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (dismissible) onCloseRef.current?.();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [open, dismissible]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--overlay-scrim)] lg:items-center lg:p-6"
      onClick={dismissible ? onClose : undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Dialog'}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[88dvh] w-full min-w-0 flex-col border border-subtle bg-surface ${
          isDesktop
            ? `rounded-card ${maxWidthClass}`
            : 'rounded-t-card rounded-b-none border-b-0 pb-[env(safe-area-inset-bottom)]'
        }`}
      >
        {!isDesktop && (
          <div className="flex justify-center pt-2.5 pb-1">
            <span className="h-1 w-9 rounded-full bg-subtle" />
          </div>
        )}

        {(title || onClose) && (
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-divider px-4 py-3.5 lg:px-5">
            <div className="min-w-0">
              {title && (
                <h3 className="truncate text-[17px] font-semibold leading-6 text-ink-primary">
                  {title}
                </h3>
              )}
              {subtitle && <p className="mt-0.5 text-[13px] text-ink-secondary">{subtitle}</p>}
            </div>
            {dismissible && onClose && (
              <IconButton label="Close dialog" variant="ghost" onClick={onClose}>
                <X className="h-4 w-4" strokeWidth={1.75} />
              </IconButton>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-5">{children}</div>

        {footer && (
          <div className="shrink-0 border-t border-divider px-4 py-3 lg:px-5">{footer}</div>
        )}
      </div>
    </div>,
    document.body
  );
}
