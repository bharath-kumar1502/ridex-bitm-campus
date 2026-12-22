import React, { useState } from 'react';
import { Star, Flag, CheckCircle2 } from 'lucide-react';
import { Modal, Button } from '../ui';

const TAG_OPTIONS = ['Polite', 'Safe riding', 'On time', 'Clear pickup'];

export default function CompletedRatingModal({
  open,
  ride,
  onClose,
  onSubmitRating,
  onSubmitReport,
  submitting = false,
}) {
  const [stars, setStars] = useState(5);
  const [tags, setTags] = useState(['Safe riding', 'On time']);
  const [comment, setComment] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Unsafe riding');
  const [reportDetails, setReportDetails] = useState('');

  if (!ride) return null;

  const toggleTag = (tag) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    await onSubmitRating({
      rideId: ride.id,
      stars,
      tags,
      comment,
    });
  };

  const handleReport = async (e) => {
    e.preventDefault();
    const res = await onSubmitReport({
      rideId: ride.id,
      reason: reportReason,
      details: reportDetails,
    });
    if (res?.ok) {
      setReportOpen(false);
      setReportDetails('');
    }
  };

  const distKm = ((Number(ride.distance_m || 0) || 0) / 1000).toFixed(1);
  const durMins = Math.max(1, Math.round(Number(ride.duration_s || 0) / 60));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Trip completed"
      subtitle="Free campus pool summary & rating"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-control bg-raised px-3.5 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-status-success-fg" strokeWidth={1.75} />
            <div className="min-w-0">
              <p className="truncate text-[14px] font-medium text-ink-primary">
                {ride.pickup_text} → {ride.drop_text}
              </p>
              <p className="font-mono text-[12px] text-ink-secondary tabular-nums">
                {distKm} km · {durMins} min
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-secondary">Rate your peer</p>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setStars(n)}
                  aria-label={`Rate ${n} stars`}
                  className="flex h-11 w-11 items-center justify-center rounded-control border border-subtle bg-canvas transition-colors active:bg-raised"
                >
                  <Star
                    className={`h-5 w-5 ${
                      n <= stars ? 'fill-status-warning text-status-warning' : 'text-ink-tertiary'
                    }`}
                    strokeWidth={1.75}
                  />
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-[12px] font-medium text-ink-secondary">Quick tags</p>
            <div className="flex flex-wrap gap-1.5">
              {TAG_OPTIONS.map((tag) => {
                const selected = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`min-h-[36px] rounded-control border px-3 text-[12px] font-medium ${
                      selected
                        ? 'border-accent bg-accent-tint text-accent'
                        : 'border-subtle bg-canvas text-ink-secondary'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-ink-secondary">
              Optional comment
            </label>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share brief feedback..."
              className="min-h-[44px] w-full rounded-control border border-subtle bg-canvas px-3 text-[16px] lg:text-[14px] text-ink-primary placeholder:text-ink-tertiary outline-none"
            />
          </div>

          <Button type="submit" variant="primary" size="cta" fullWidth disabled={submitting}>
            Submit rating
          </Button>
        </form>

        <div className="border-t border-divider pt-3">
          {!reportOpen ? (
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              className="flex items-center gap-1.5 text-[13px] font-medium text-status-danger-fg"
            >
              <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />
              Report an issue
            </button>
          ) : (
            <form onSubmit={handleReport} className="space-y-2.5">
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                aria-label="Report reason"
                className="min-h-[44px] w-full rounded-control border border-subtle bg-canvas px-3 text-[14px] text-ink-primary outline-none"
              >
                <option value="Unsafe riding">Unsafe riding</option>
                <option value="Wrong vehicle / plate">Wrong vehicle / plate</option>
                <option value="No helmet">No helmet</option>
                <option value="Harassment or misconduct">Harassment or misconduct</option>
              </select>
              <input
                type="text"
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Describe what happened..."
                className="min-h-[44px] w-full rounded-control border border-subtle bg-canvas px-3 text-[16px] lg:text-[14px] text-ink-primary outline-none"
              />
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setReportOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="danger" size="sm">
                  Submit report
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </Modal>
  );
}
