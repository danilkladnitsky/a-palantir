const required = [
  "VERCEL_TOKEN",
  "VERCEL_ORG_ID",
  "VERCEL_PROJECT_ID",
  "SUPABASE_ACCESS_TOKEN",
  "SUPABASE_DB_PASSWORD",
  "SUPABASE_PROJECT_REF",
  "VERCEL_AUTOMATION_BYPASS_SECRET",
];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(
    "Configure the GitHub production environment first. Missing: " +
      missing.join(", "),
  );
  process.exit(1);
}
console.log("Deployment credential names verified; values are never logged.");
