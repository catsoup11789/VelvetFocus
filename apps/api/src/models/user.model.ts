import { model, Schema } from 'mongoose';

export const DEFAULT_CATEGORIES = [
  'Coding',
  'Homework',
  'Exam Prep',
  'Reading',
];
export const AUDIO_TRACKS = ['midnight-study'] as const;
export const AUDIO_MODES = ['focus', 'break', 'mute'] as const;

export interface UserPreferences {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  selectedTrack: (typeof AUDIO_TRACKS)[number];
  audioMode: (typeof AUDIO_MODES)[number];
}

export interface UserShape {
  username: string;
  email: string;
  passwordHash: string;
  passwordResetTokenHash?: string;
  passwordResetExpiresAt?: Date;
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
      enum: AUDIO_TRACKS,
      default: 'midnight-study',
    },
    audioMode: {
      type: String,
      enum: AUDIO_MODES,
      default: 'focus',
    },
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
