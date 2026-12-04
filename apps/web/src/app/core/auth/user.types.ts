export type AudioMode = 'focus' | 'break' | 'mute';
export type AudioTrack = 'midnight-study';

export interface UserPreferences {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  selectedTrack: AudioTrack;
  audioMode: AudioMode;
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
