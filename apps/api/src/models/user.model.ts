import { model, Schema } from 'mongoose';

export const DEFAULT_CATEGORIES = [
  'Coding',
  'Homework',
  'Exam Prep',
  'Reading',
];
export const AUDIO_TRACKS = [
  '2-am-debug-loop', 'chapter-by-lamplight', 'coffee-ring-notebook',
  'graphite-in-the-quiet', 'almost-floating', 'moonlit-moss', 'soft-weightless-hours',
  'warm-constellations', 'dust-on-the-morning-keys', 'porchlight-golden-hour',
  'soft-gold-sky', 'window-seat-daydream', 'candlelit-at-70-bpm', 'dust-and-hardcovers',
  'midnight-amber-room', 'stacks-of-quiet-books', 'amber-windowpane',
  'autumn-on-the-window-glass', 'midnight-window-glow', 'rain-off-the-neon-signs',
] as const;
export const LEGACY_AUDIO_TRACK = 'chapter-by-lamplight';
export const AUDIO_PREFERENCES = ['random', ...AUDIO_TRACKS] as const;
const STORED_AUDIO_TRACKS = [...AUDIO_PREFERENCES, 'midnight-study'] as const;
export const AUDIO_MODES = ['focus', 'break', 'mute'] as const;
export const THEMES = ['dark', 'forest', 'midnight', 'ember', 'rose'] as const;

export interface UserPreferences {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  selectedTrack: (typeof STORED_AUDIO_TRACKS)[number];
  audioMode: (typeof AUDIO_MODES)[number];
  theme: (typeof THEMES)[number];
}

export interface UserShape {
  username: string;
  email: string;
  passwordHash: string;
  passwordResetTokenHash?: string;
  passwordResetExpiresAt?: Date;
  sessionWriteVersion?: number;
  categories: string[];
  preferences: UserPreferences;
}

const preferencesSchema = new Schema<UserPreferences>(
  {
    focusMinutes: { type: Number, min: 1, max: 120, default: 25 },
    shortBreakMinutes: { type: Number, min: 1, max: 30, default: 5 },
    longBreakMinutes: { type: Number, min: 1, max: 60, default: 15 },
    selectedTrack: {
      type: String,
      enum: STORED_AUDIO_TRACKS,
      default: 'random',
    },
    audioMode: {
      type: String,
      enum: AUDIO_MODES,
      default: 'focus',
    },
    theme: { type: String, enum: THEMES, default: 'dark' },
  },
  { _id: false },
);

const userSchema = new Schema<UserShape>(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 30,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    passwordResetTokenHash: {
      type: String,
      select: false,
    },
    passwordResetExpiresAt: {
      type: Date,
      select: false,
    },
    sessionWriteVersion: {
      type: Number,
      default: 0,
      select: false,
    },
    categories: {
      type: [
        {
          type: String,
          trim: true,
          minlength: 1,
          maxlength: 30,
        },
      ],
      default: DEFAULT_CATEGORIES,
      validate: {
        validator: (categories: string[]) => categories.length <= 20,
        message: 'A maximum of 20 categories is allowed.',
      },
    },
    preferences: {
      type: preferencesSchema,
      default: () => ({}),
    },
  },
  { timestamps: true },
);

export const User = model<UserShape>('User', userSchema);
