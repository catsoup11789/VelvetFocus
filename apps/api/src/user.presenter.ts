import type { UserShape } from './models/user.model.js';
import { LEGACY_AUDIO_TRACK } from './models/user.model.js';
import type { HydratedDocument } from 'mongoose';

export type UserDocument = HydratedDocument<UserShape>;

export function presentUser(user: UserDocument) {
  return {
    id: user._id.toString(),
    username: user.username,
    email: user.email,
    categories: [...user.categories],
    preferences: {
      focusMinutes: user.preferences.focusMinutes,
      shortBreakMinutes: user.preferences.shortBreakMinutes,
      longBreakMinutes: user.preferences.longBreakMinutes,
      selectedTrack: user.preferences.selectedTrack === 'midnight-study'
        ? LEGACY_AUDIO_TRACK : user.preferences.selectedTrack,
      audioMode: user.preferences.audioMode,
      theme: user.preferences.theme ?? 'dark',
    },
  };
}
