// A soft two-note chime, made in the browser so there is no sound file to load.
const NOTES = {
  break: [659.25, 523.25], // E5 down to C5: put the pen down
  focus: [523.25, 783.99], // C5 up to G5: back to it
};
const NOTE_GAP = 0.22; // seconds
const NOTE_LENGTH = 1.4;
const VOLUME = 0.12;

let context = null;

// Browsers allow sound only after a click or key press, so this is called from one. Without
// it the chime stays silent.
export function prepareChime() {
  const AudioContext = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioContext) return Promise.resolve();
  try {
    context ??= new AudioContext();
    return context.resume().catch(() => {});
  } catch {
    return Promise.resolve(); // no sound device; the timer works without
  }
}

function playNote(frequency, start) {
  const oscillator = context.createOscillator();
  const volume = context.createGain();
  oscillator.frequency.value = frequency;
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(VOLUME, start + 0.03);
  volume.gain.exponentialRampToValueAtTime(0.0001, start + NOTE_LENGTH);
  oscillator.connect(volume).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + NOTE_LENGTH);
}

// `kind` is what begins now: 'break' or 'focus'. Notes sent to a stopped context would sound
// much later, whenever it runs again, so they are left out.
export function playChime(kind) {
  if (context?.state !== 'running') return;
  NOTES[kind].forEach((frequency, i) => playNote(frequency, context.currentTime + i * NOTE_GAP));
}
