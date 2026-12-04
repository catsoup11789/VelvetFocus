import { model, Schema, Types } from 'mongoose';

export interface SessionShape {
  userId: Types.ObjectId;
  taskName: string;
  category: string;
  durationMinutes: number;
  notes: string;
  isManual: boolean;
  completedAt: Date;
}

const sessionSchema = new Schema<SessionShape>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    taskName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 30,
      default: 'General',
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: 1,
      max: 240,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    isManual: {
      type: Boolean,
      default: false,
    },
    completedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true },
);

sessionSchema.index({ userId: 1, completedAt: -1 });

export const Session = model<SessionShape>('Session', sessionSchema);
