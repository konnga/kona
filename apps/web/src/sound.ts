export type NotificationCueKind = 'complete' | 'awaiting' | 'error'

let audioCtx: AudioContext | null = null

export function playNotificationCue(kind: NotificationCueKind): void {
  try {
    const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextCtor) return
    audioCtx ??= new AudioContextCtor()
    if (audioCtx.state === 'suspended') void audioCtx.resume()

    const now = audioCtx.currentTime
    const notes: { freq: number; start: number; duration: number }[] =
      kind === 'complete'
        ? [{ freq: 587.33, start: 0, duration: 0.11 }, { freq: 880, start: 0.09, duration: 0.16 }]
        : kind === 'awaiting'
          ? [{ freq: 523.25, start: 0, duration: 0.12 }, { freq: 659.25, start: 0.11, duration: 0.16 }]
          : [{ freq: 349.23, start: 0, duration: 0.14 }, { freq: 293.66, start: 0.12, duration: 0.18 }]

    for (const note of notes) {
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(note.freq, now + note.start)
      gain.gain.setValueAtTime(0.0001, now + note.start)
      gain.gain.exponentialRampToValueAtTime(0.055, now + note.start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration)
      osc.connect(gain)
      gain.connect(audioCtx.destination)
      osc.start(now + note.start)
      osc.stop(now + note.start + note.duration + 0.02)
    }
  } catch {
    // Ignore audio context restrictions in headless/muted environments.
  }
}
