/**
 * Give an existing employee a login, or change their password.
 * Usage: pnpm --filter @sparkytalk/api user:set-login <current username or employee id> <password> [new username]
 * e.g.   pnpm --filter @sparkytalk/api user:set-login worker1 job job   (renames worker1 → job, password job)
 * Changing the password signs the employee out everywhere.
 */
import { eq } from "drizzle-orm";
import { db } from "./client";
import { employees, sessions } from "./schema";
import { hashPassword } from "../lib/password";

const [who, password, newUsername] = process.argv.slice(2);
if (!who || !password) {
  console.error("Usage: user:set-login <username|employee id> <password> [new username]");
  process.exit(1);
}

const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(who);
const [row] = await db
  .select({ id: employees.id, name: employees.name })
  .from(employees)
  .where(isUuid ? eq(employees.id, who) : eq(employees.username, who.toLowerCase()))
  .limit(1);
if (!row) {
  console.error(`No employee with username or id "${who}"`);
  process.exit(1);
}

await db
  .update(employees)
  .set({
    passwordHash: await hashPassword(password),
    ...(newUsername ? { username: newUsername.trim().toLowerCase() } : {}),
  })
  .where(eq(employees.id, row.id));
await db.delete(sessions).where(eq(sessions.employeeId, row.id));

console.log(`${row.name}: login updated${newUsername ? `, username is now ${newUsername.toLowerCase()}` : ""}`);
process.exit(0);
