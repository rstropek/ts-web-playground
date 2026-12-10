// Data types for CosmosDB

export type UserMasterData = {
  userId: string;
  accountName: string;
  firstName: string;
  lastName: string;
  repository?: string;
  class?: string;
  tanHash?: string; // HMAC of the outstanding one-time TAN, see helpers/tan.ts
  tan?: string; // Legacy bcrypt hash from the old user-name-plus-TAN login; no longer accepted, removed on next TAN generation
};

export type User = UserMasterData & {
  firstLogin: string; // Date/time in ISO 8601 UTC format
  lastLogin: string; // Date/time in ISO 8601 UTC format
};

export type UserWithId = User & { id: string };

export type ExerciseMasterData = {
  category?: string;
  sortOrder?: string;
  title: string;
  yamlUrl?: string;
  displayFrom?: string; // Date/time in ISO 8601 UTC format (e.g. 2024-10-01T03:15:59Z)
  displayUntil?: string; // Date/time in ISO 8601 UTC format (e.g. 2024-10-01T03:15:59Z)
}

export type Exercise = ExerciseMasterData & {
  created: string; // Date/time in ISO 8601 UTC format
  lastChanged: string; // Date/time in ISO 8601 UTC format
};

export type ExerciseWithId = Exercise & { id: string };
