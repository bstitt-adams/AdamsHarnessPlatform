import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { queryToSql } = await import("../lib/db/server");
const { default: pg } = await import("pg");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

// 1) the == shape the code now generates
const q = queryToSql({ collection: "teamMembers",
  wheres: [{ field: "entraOid", op: "==", value: "abc-123" }], orderBys: [], limitCount: 2 });
console.log("SQL:", q.sql, "\nparams:", JSON.stringify(q.params));
const plan = await pool.query("EXPLAIN " + q.sql, q.params);
console.log(plan.rows.map(r => r["QUERY PLAN"]).join("\n"));

// 2) array-contains on tags
const q2 = queryToSql({ collection: "lms_courses",
  wheres: [{ field: "tags", op: "array-contains", value: "safety" }], orderBys: [] });
console.log("\nSQL2:", q2.sql);
const plan2 = await pool.query("EXPLAIN " + q2.sql, q2.params);
console.log(plan2.rows.map(r => r["QUERY PLAN"]).join("\n"));
await pool.end(); process.exit(0);
