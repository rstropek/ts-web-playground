import { Database, SqlQuerySpec } from "@azure/cosmos";
import { Collections, getContainer } from "../helpers/cosmosHelper.js";
import { UserMasterData, UserWithId } from "./model.js";
import crypto from "crypto";
import { generateTan, hashTan, isWellFormedTan, normalizeTan } from "../helpers/tan.js";

export async function storeLogin(cosmosDb: Database, userData: UserMasterData): Promise<UserWithId> {
  let user = await getUserById(cosmosDb, userData.userId);
  if (!user) {
    user = await createNewUser(cosmosDb, userData);
  } else {
    await update(cosmosDb, userData);
  }

  return user;
}

export async function getUserById(cosmosDb: Database, userId: string): Promise<UserWithId | undefined> {
  const container = await getContainer(cosmosDb, Collections.Users);

  const querySpec: SqlQuerySpec = {
    query: `SELECT * FROM ${Collections.Users} u WHERE u.userId = @userId`,
    parameters: [
      {
        name: "@userId",
        value: userId,
      },
    ],
  };
  const items = await container.items.query<UserWithId>(querySpec).fetchAll();
  if (items.resources.length === 0) {
    return;
  }

  return items.resources[0];
}

export async function getAllUsers(cosmosDb: Database, filter?: string): Promise<UserWithId[]> {
  const container = await getContainer(cosmosDb, Collections.Users);

  let query = `SELECT * FROM ${Collections.Users} u`;
  if (filter) {
    query += ` WHERE CONTAINS(u.accountName, @filter, true) OR CONTAINS(u.firstName, @filter, true) OR CONTAINS(u.lastName, @filter, true) OR CONTAINS(u.class, @filter, true)`;
  }

  query += " ORDER BY u.lastName ASC, u.firstName ASC";

  const querySpec: SqlQuerySpec = {
    query: query,
  };
  if (filter) {
    querySpec.parameters = [
      {
        name: "@filter",
        value: filter,
      },
    ];
  }
  const items = await container.items.query<UserWithId>(querySpec).fetchAll();

  return items.resources;
}

async function createNewUser(cosmosDb: Database, userData: UserMasterData): Promise<UserWithId> {
  const container = await getContainer(cosmosDb, Collections.Users);

  const loginTime = new Date().toISOString();
  const newUser: UserWithId = {
    ...userData,
    id: crypto.randomUUID(),
    firstLogin: loginTime,
    lastLogin: loginTime,
  };

  await container.items.create(newUser);
  return newUser;
}

async function update(cosmosDb: Database, userData: UserMasterData): Promise<void> {
  const container = await getContainer(cosmosDb, Collections.Users);

  const user = await getUserById(cosmosDb, userData.userId);
  if (!user) {
    return; /* should never happen */
  }

  user.accountName = userData.accountName;
  user.firstName = userData.firstName;
  user.lastName = userData.lastName;

  user.lastLogin = new Date().toISOString();

  await container.items.upsert(user);
}

export async function updateUser(cosmosDb: Database, userData: UserWithId): Promise<void> {
  const container = await getContainer(cosmosDb, Collections.Users);

  await container.items.upsert(userData);
}

export type RegenerateUserTansResult = {
  accountName: string;
  firstName: string;
  lastName: string;
  plainTan: string;
}

async function isTanHashInUse(cosmosDb: Database, tanHash: string): Promise<boolean> {
  const container = await getContainer(cosmosDb, Collections.Users);

  const querySpec: SqlQuerySpec = {
    query: `SELECT VALUE COUNT(1) FROM ${Collections.Users} u WHERE u.tanHash = @tanHash`,
    parameters: [{ name: "@tanHash", value: tanHash }],
  };
  const items = await container.items.query<number>(querySpec).fetchAll();
  return (items.resources[0] ?? 0) > 0;
}

export async function regenerateUserTans(cosmosDb: Database, tanKey: Buffer, userIds: string[]): Promise<RegenerateUserTansResult[]> {
  const container = await getContainer(cosmosDb, Collections.Users);

  const users: RegenerateUserTansResult[] = [];
  const hashesInBatch = new Set<string>();
  for (const userId of userIds) {
    const user = await getUserById(cosmosDb, userId);
    if (!user) {
      continue;
    }

    // The TAN alone identifies the user, so it must be unique. Collisions are
    // astronomically unlikely, but checking is cheap.
    let tan: string;
    let tanHash: string;
    do {
      tan = generateTan();
      tanHash = hashTan(tan, tanKey);
    } while (hashesInBatch.has(tanHash) || await isTanHashInUse(cosmosDb, tanHash));
    hashesInBatch.add(tanHash);

    user.tanHash = tanHash;
    delete user.tan; // bcrypt hash from the old user-name-plus-TAN login
    await container.items.upsert(user);
    users.push({
      accountName: user.accountName,
      firstName: user.firstName,
      lastName: user.lastName,
      plainTan: tan,
    });
  }

  return users;
}

export async function getUserWithTan(cosmosDb: Database, tanKey: Buffer, enteredTan: string): Promise<UserWithId | undefined> {
  const tan = normalizeTan(enteredTan ?? "");
  if (!isWellFormedTan(tan)) {
    return;
  }

  const container = await getContainer(cosmosDb, Collections.Users);

  const querySpec: SqlQuerySpec = {
    query: `SELECT * FROM ${Collections.Users} u WHERE u.tanHash = @tanHash`,
    parameters: [{ name: "@tanHash", value: hashTan(tan, tanKey) }],
  };
  const items = await container.items.query<UserWithId>(querySpec).fetchAll();
  const [user] = items.resources;
  if (items.resources.length !== 1 || !user) {
    return;
  }

  // TANs are single-use.
  delete user.tanHash;
  delete user.tan;
  await container.items.upsert(user);
  return user;
}
