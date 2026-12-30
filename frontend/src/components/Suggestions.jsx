// Replies to pick from in a chat. `onPick(text)` sends one.
export default function Suggestions({ texts, onPick }) {
  return (
    <div className="suggestions">
      {texts.map((text) => (
        <button key={text} type="button" onClick={() => onPick(text)}>{text}</button>
      ))}
    </div>
  );
}
