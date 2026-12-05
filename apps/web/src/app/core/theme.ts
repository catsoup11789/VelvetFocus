export const THEMES = [
  { value: 'dark', label: 'Velvet (default)' },
  { value: 'forest', label: 'Moss & Moonlight' },
  { value: 'midnight', label: 'Midnight Blue' },
  { value: 'ember', label: 'Warm Ember' },
  { value: 'rose', label: 'Dusty Rose' },
] as const;

export type Theme = (typeof THEMES)[number]['value'];
