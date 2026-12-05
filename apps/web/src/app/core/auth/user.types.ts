import type { AudioPreference } from '../focus/audio-tracks';
import type { Theme } from '../theme';

export type AudioMode = 'focus' | 'break' | 'mute';

export interface UserPreferences {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  selectedTrack: AudioPreference;
  audioMode: AudioMode;
  theme: Theme;
}

export interface UserSummary {
  id: string;
  username: string;
  email: string;
  categories: string[];
  preferences: UserPreferences;
}

export interface AuthResponse {
  token: string;
  user: UserSummary;
}

export interface ApiUserResponse {
  user: UserSummary;
}
