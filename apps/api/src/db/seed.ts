/**
 * Demo seed: one company, an owner, two electricians and a two-level site.
 * Logins: admin / admin (owner), job / job (worker 张伟). Mike has no login.
 * Usage: pnpm --filter @sparkytalk/api db:seed
 * Does nothing if the database already has a company, so it is safe to run on every deploy
 * of a test environment.
 */
import { db } from "./client";
import { companies, employees } from "./schema";
import { addDefaultMaterials } from "../lib/materials";
import { createSite } from "../lib/sites";
import { hashPassword } from "../lib/password";

const [existing] = await db.select({ id: companies.id }).from(companies).limit(1);
if (existing) {
  console.log("Seed skipped: database already has data.");
  process.exit(0);
}

const [company] = await db.insert(companies).values({ name: "Demo Electrical Ltd" }).returning();
if (!company) throw new Error("seed failed");

await addDefaultMaterials(db, company.id);
const staff = await db
  .insert(employees)
  .values([
    {
      companyId: company.id,
      name: "Aaron Li",
      username: "admin",
      passwordHash: await hashPassword("admin"),
      aliases: ["老板", "Aaron"],
      role: "owner",
    },
    {
      companyId: company.id,
      name: "张伟",
      username: "job",
      passwordHash: await hashPassword("job"),
      aliases: ["小张", "Zhang", "David"],
      role: "worker",
    },
    { companyId: company.id, name: "Mike Brown", username: null, aliases: ["Mike"], role: "worker" },
  ])
  .returning();

await db.transaction(async (tx) => {
  await createSite(tx, company.id, {
    displayName: "151 Coast Rd",
    officialAddress: "151 Coast Road, Wainuiomata, Lower Hutt",
    legalDescription: null,
    aliases: [],
    floorAreaM2: 186,
    levels: [
      { name: "Ground", rooms: ["Garage", "Kitchen", "Lounge", "Laundry", "Bed 3"] },
      { name: "First", rooms: ["Master Suite", "Ensuite", "Bed 2", "Bathroom"] },
    ],
  });
  await createSite(tx, company.id, {
    displayName: "Lot 23, Stage 2 Kāpiti Views",
    officialAddress: null,
    legalDescription: "Lot 23 DP 512345",
    aliases: ["老王那个新房"],
    floorAreaM2: null,
    levels: [],
  });
});

console.log("Seeded company", company.id);
for (const e of staff) {
  const login = e.username ? `用户名 ${e.username} / 密码 ${e.username}` : "不能登录";
  console.log(`  ${e.role.padEnd(6)} ${e.name}  ${login}`);
}
process.exit(0);
