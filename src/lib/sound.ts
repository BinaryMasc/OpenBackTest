export const SOUND_NAMES = ['chime', 'bell', 'click'] as const;
export type SoundName = typeof SOUND_NAMES[number];

interface Note {
  frequency: number;
  /** Seconds after the sound starts. */
  delay: number;
  /** Seconds until the note fades out. */
  duration: number;
  wave: OscillatorType;
}

const SOUNDS: Record<SoundName, readonly Note[]> = {
  chime: [
    { frequency: 659.25, delay: 0, duration: 0.18, wave: 'sine' },
    { frequency: 987.77, delay: 0.09, duration: 0.32, wave: 'sine' },
  ],
  bell: [
    { frequency: 880, delay: 0, duration: 0.6, wave: 'sine' },
    { frequency: 2217.46, delay: 0, duration: 0.25, wave: 'sine' },
  ],
  click: [{ frequency: 1200, delay: 0, duration: 0.05, wave: 'triangle' }],
};

const ATTACK_SECONDS = 0.005;
const PEAK_GAIN = 0.35;
const SILENCE = 0.0001;

let context: AudioContext | null = null;

/** Plays a synthesized sound. Does nothing when the browser has no audio available. */
export function playSound(name: SoundName, volume: number): void {
  const notes = SOUNDS[name];
  if (!notes || !(volume > 0) || typeof AudioContext === 'undefined') return;
  try {
    context ??= new AudioContext();
    // Browsers suspend audio until the user interacts with the page.
    if (context.state === 'suspended') void context.resume().catch(() => undefined);

    for (const { frequency, delay, duration, wave } of notes) {
      const start = context.currentTime + delay;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = wave;
      oscillator.frequency.value = frequency;
      // Short ramps avoid the pop of a note that starts or stops abruptly.
      gain.gain.setValueAtTime(SILENCE, start);
      gain.gain.exponentialRampToValueAtTime(Math.min(1, volume) * PEAK_GAIN, start + ATTACK_SECONDS);
      gain.gain.exponentialRampToValueAtTime(SILENCE, start + duration);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + duration);
    }
  } catch {
    // A sound must never interrupt the trade that triggered it.
  }
}
