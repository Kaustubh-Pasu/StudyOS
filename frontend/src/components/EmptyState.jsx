import Icon from './Icon';

// What a screen shows when there is nothing on it yet. `children` are its buttons.
export default function EmptyState({ icon, title, inline = false, body, children }) {
  return (
    <div className={`empty-state${inline ? ' empty-state--inline' : ''}`}>
      <span className="empty-state__icon"><Icon name={icon} /></span>
      <p className="empty-state__title">{title}</p>
      {body && <p className="empty-state__body">{body}</p>}
      {children}
    </div>
  );
}
