import { joinNames } from '../lib/format';

// After photos were read: what to check, and which of them gave nothing.
export default function PhotoNotice({ fromImages = false, unreadable = [] }) {
  if (!fromImages) return null;
  return (
    <div className="editor-notice">
      <p>Read from photos. Check the names and dates, because a photo is easy to misread.</p>
      {unreadable.length > 0 && (
        <p>
          {joinNames(unreadable)} couldn&apos;t be read. Add {unreadable.length === 1 ? 'a sharper photo' : 'sharper photos'},
          or type in what&apos;s missing.
        </p>
      )}
    </div>
  );
}
