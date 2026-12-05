export const AUDIO_TRACKS = [
  { value: '2-am-debug-loop', label: '2 AM Debug Loop', src: '/audio/2-am-debug-loop.mp3' },
  { value: 'chapter-by-lamplight', label: 'Chapter By Lamplight', src: '/audio/chapter-by-lamplight.mp3' },
  { value: 'coffee-ring-notebook', label: 'Coffee Ring Notebook', src: '/audio/coffee-ring-notebook.mp3' },
  { value: 'graphite-in-the-quiet', label: 'Graphite in the Quiet', src: '/audio/graphite-in-the-quiet.mp3' },
  { value: 'almost-floating', label: 'Almost Floating', src: '/audio/almost-floating.mp3' },
  { value: 'moonlit-moss', label: 'Moonlit Moss', src: '/audio/moonlit-moss.mp3' },
  { value: 'soft-weightless-hours', label: 'Soft Weightless Hours', src: '/audio/soft-weightless-hours.mp3' },
  { value: 'warm-constellations', label: 'Warm Constellations', src: '/audio/warm-constellations.mp3' },
  { value: 'dust-on-the-morning-keys', label: 'Dust on the Morning Keys', src: '/audio/dust-on-the-morning-keys.mp3' },
  { value: 'porchlight-golden-hour', label: 'Porchlight Golden Hour', src: '/audio/porchlight-golden-hour.mp3' },
  { value: 'soft-gold-sky', label: 'Soft Gold Sky', src: '/audio/soft-gold-sky.mp3' },
  { value: 'window-seat-daydream', label: 'Window Seat Daydream', src: '/audio/window-seat-daydream.mp3' },
  { value: 'candlelit-at-70-bpm', label: 'Candlelit at 70 BPM', src: '/audio/candlelit-at-70-bpm.mp3' },
  { value: 'dust-and-hardcovers', label: 'Dust and Hardcovers', src: '/audio/dust-and-hardcovers.mp3' },
  { value: 'midnight-amber-room', label: 'Midnight Amber Room', src: '/audio/midnight-amber-room.mp3' },
  { value: 'stacks-of-quiet-books', label: 'Stacks of Quiet Books', src: '/audio/stacks-of-quiet-books.mp3' },
  { value: 'amber-windowpane', label: 'Amber Windowpane', src: '/audio/amber-windowpane.mp3' },
  { value: 'autumn-on-the-window-glass', label: 'Autumn on the Window Glass', src: '/audio/autumn-on-the-window-glass.mp3' },
  { value: 'midnight-window-glow', label: 'Midnight Window Glow', src: '/audio/midnight-window-glow.mp3' },
  { value: 'rain-off-the-neon-signs', label: 'Rain Off the Neon Signs', src: '/audio/rain-off-the-neon-signs.mp3' },
] as const;

export type AudioTrack = (typeof AUDIO_TRACKS)[number]['value'];
export type AudioPreference = AudioTrack | 'random';
export const DEFAULT_AUDIO_TRACK: AudioTrack = 'chapter-by-lamplight';
