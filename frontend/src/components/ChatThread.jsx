import { useEffect, useRef } from 'react';

// The messages of a chat, as [{ id, role, content }], scrolled to the last one.
export default function ChatThread({ messages, loading }) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, loading]);

  return (
    <div className="chat-thread" role="log" aria-live="polite">
      {messages.map(({ id, role, content }) => (
        <p key={id} className={`chat-bubble chat-bubble--${role === 'user' ? 'user' : 'bot'}`}>
          {content}
        </p>
      ))}
      {loading && (
        <p className="chat-bubble chat-bubble--bot chat-bubble--loading" role="img" aria-label="Assistant is typing">
          <i /><i /><i />
        </p>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
