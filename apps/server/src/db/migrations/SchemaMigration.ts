import { Schema, model, type Document, type Model } from 'mongoose';

export interface ISchemaMigrationDocument extends Document {
  migrationId: string;
  name: string;
  appliedAt: Date;
  durationMs: number;
}

export const SchemaMigrationSchema = new Schema<ISchemaMigrationDocument>(
  {
    migrationId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    appliedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    durationMs: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    collection: 'schema_migrations',
    timestamps: false,
  }
);

export const SchemaMigration: Model<ISchemaMigrationDocument> = model<ISchemaMigrationDocument>(
  'SchemaMigration',
  SchemaMigrationSchema
);
