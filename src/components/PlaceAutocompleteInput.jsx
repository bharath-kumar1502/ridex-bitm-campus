import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import {
  PLACE_SEARCH_DEBOUNCE_MS,
  createDebouncedPlaceSearch,
} from '../lib/placeSearch';
import { Skeleton } from './ui';

/**
 * Keyboard-accessible Ballari location autocomplete input using semantic theme tokens.
 */
export default function PlaceAutocompleteInput({
  id,
  value,
  onChange,
  onSelectPlace,
  onClear,
  onFocus,
  placeholder,
  required = false,
  ariaLabel,
  trailingAction = null,
  containerClassName = '',
  inputClassName = '',
}) {
  const autoId = useId();
  const inputId = id || `place-input-${autoId}`;
  const listboxId = `${inputId}-listbox`;

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const debouncedSearcher = useMemo(
    () => createDebouncedPlaceSearch(PLACE_SEARCH_DEBOUNCE_MS),
    []
  );

  useEffect(() => () => debouncedSearcher.cancel(), [debouncedSearcher]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, []);

  const runSearch = (nextText) => {
    const trimmed = String(nextText || '').trim();
    if (trimmed.length < 2) {
      debouncedSearcher.cancel();
      setSuggestions([]);
      setLoading(false);
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    setOpen(true);
    setLoading(true);
    debouncedSearcher.search(trimmed, ({ results, loading: isBusy }) => {
      setSuggestions(results);
      setLoading(isBusy);
      setActiveIndex(results.length > 0 ? 0 : -1);
    });
  };

  const handleInputChange = (e) => {
    const nextVal = e.target.value;
    onChange(nextVal);
    runSearch(nextVal);
  };

  const handleInputFocus = (e) => {
    if (onFocus) onFocus(e);
    if (String(value || '').trim().length >= 2) {
      runSearch(value);
    }
  };

  const handleClearClick = () => {
    debouncedSearcher.cancel();
    setSuggestions([]);
    setLoading(false);
    setOpen(false);
    setActiveIndex(-1);
    if (onClear) onClear();
    else onChange('');
    inputRef.current?.focus();
  };

  const handlePickSuggestion = (place) => {
    debouncedSearcher.cancel();
    setOpen(false);
    setLoading(false);
    setActiveIndex(-1);
    onSelectPlace(place);
  };

  const handleKeyDown = (e) => {
    if (!open || suggestions.length === 0) {
      if (e.key === 'Escape') setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      handlePickSuggestion(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  const activeDescendantId =
    open && activeIndex >= 0 && suggestions[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <div ref={containerRef} className={`w-full min-w-0 flex-1 ${containerClassName}`}>
      <div className="flex w-full min-w-0 items-center gap-1">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-activedescendant={activeDescendantId}
          aria-label={ariaLabel || placeholder}
          required={required}
          value={value}
          onFocus={handleInputFocus}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          className={`min-h-[44px] lg:min-h-[40px] w-full min-w-0 flex-1 truncate bg-transparent px-2 py-2 text-[16px] lg:text-[14px] text-ink-primary placeholder:text-ink-tertiary outline-none ${inputClassName}`}
        />

        {value && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleClearClick}
            aria-label={`Clear ${ariaLabel || 'location'}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-ink-secondary hover-surface hover-text active:bg-raised"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        )}

        {trailingAction}
      </div>

      {open && String(value || '').trim().length >= 2 && (
        <div className="mt-2 overflow-hidden rounded-control bg-surface border-t border-divider">
          {loading && suggestions.length === 0 ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ) : suggestions.length === 0 ? (
            <p className="px-3 py-3 text-[13px] text-ink-secondary">
              No matching places found in Ballari. Tap the map to place a pin.
            </p>
          ) : (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel || 'Location suggestions'}
              className="max-h-56 divide-y divide-divider overflow-y-auto"
            >
              {suggestions.map((item, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <li
                    key={item.id}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={isSelected}
                  >
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handlePickSuggestion(item)}
                      className={`flex min-h-[52px] lg:min-h-[44px] w-full min-w-0 items-center gap-3 px-3 py-2 text-left transition-colors duration-100 ${
                        isSelected ? 'bg-raised' : 'hover-surface active:bg-raised'
                      }`}
                    >
                      <MapPin
                        className={`h-4 w-4 shrink-0 ${
                          item.isLocalHub ? 'text-status-success' : 'text-accent'
                        }`}
                        strokeWidth={1.75}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium text-ink-primary">
                          {item.name}
                        </p>
                        <p className="truncate text-[12px] text-ink-secondary">
                          {item.subtitle}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
