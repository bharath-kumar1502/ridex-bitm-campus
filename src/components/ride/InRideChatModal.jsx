import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { Modal, Button } from '../ui';
import { formatTime } from '../../utils/formatters';

export default function InRideChatModal({
  open,
  onClose,
  messages = [],
  currentUserId,
  onSendMessage,
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    const res = await onSendMessage(text);
    setSending(false);
    if (res?.ok) setText('');
  };

  return (
    <Modal open={open} onClose={onClose} title="Trip messages" subtitle="Visible only to matched participants">
      <div className="space-y-3">
        <div className="max-h-64 space-y-2 overflow-y-auto rounded-control border border-subtle bg-canvas p-3">
          {messages.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-ink-tertiary">
              No messages yet. Coordinate pickup point here.
            </p>
          ) : (
            messages.map((msg) => {
              const mine = msg.sender_id === currentUserId;
              return (
                <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[82%] rounded-lg px-3 py-2 text-[13px] ${
                      mine ? 'bg-accent text-accent-fg' : 'bg-surface text-ink-primary border border-subtle'
                    }`}
                  >
                    <p>{msg.body}</p>
                  </div>
                  <span className="mt-0.5 font-mono text-[10px] text-ink-tertiary tabular-nums">
                    {formatTime(msg.created_at)}
                  </span>
                </div>
              );
            })
          )}
        </div>

        <form onSubmit={handleSend} className="flex items-center gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Message..."
            className="min-h-[44px] flex-1 rounded-control border border-subtle bg-canvas px-3 text-[16px] lg:text-[14px] text-ink-primary placeholder:text-ink-tertiary outline-none"
          />
          <Button type="submit" variant="primary" size="md" disabled={sending || !text.trim()}>
            <Send className="h-4 w-4" strokeWidth={1.75} />
          </Button>
        </form>
      </div>
    </Modal>
  );
}
