import { User } from './models/user.model.js';
import type { PasswordResetStore } from './password-reset.service.js';

export const passwordResetStore: PasswordResetStore = {
  async findUserIdByEmail(email) {
    const user = await User.findOne({ email }).select('_id').lean();
    return user?._id.toString() ?? null;
  },

  async saveToken(userId, tokenHash, expiresAt) {
    await User.updateOne(
      { _id: userId },
      {
        $set: {
          passwordResetTokenHash: tokenHash,
          passwordResetExpiresAt: expiresAt,
        },
      },
    );
  },

  async updatePassword(tokenHash, now, passwordHash) {
    const result = await User.updateOne(
      {
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { $gt: now },
      },
      {
        $set: { passwordHash },
        $unset: {
          passwordResetTokenHash: 1,
          passwordResetExpiresAt: 1,
        },
      },
    );
    return result.modifiedCount === 1;
  },
};
