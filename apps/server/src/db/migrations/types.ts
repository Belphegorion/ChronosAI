import type { Db } from 'mongodb';

export interface MigrationDefinition {
  id: string;
  name: string;
  description: string;
  up: (db: Db) => Promise<void>;
  down: (db: Db) => Promise<void>;
}
