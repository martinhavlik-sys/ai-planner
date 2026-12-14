/** @type {import('next').NextConfig} */
const testExport = process.env.CLOUDFLARE_TEST_EXPORT === "1";
const pilotReadOnly = testExport && process.env.WORKERS_CI === "1" &&
  process.env.WORKERS_CI_BRANCH === "codex/pilot-supabase-auth-cloud-crud";
// Cloudový Planner (/planner/) iba v TEST buildoch povolených vetiev alebo lokálne s CLOUD_PLANNER_LOCAL=1.
// Pripája sa výhradne na ai-planner-test; adresu a hostiteľa kontroluje aj app/planner/api.ts.
const cloudPlannerBranches = ["codex/pilot-supabase-auth-cloud-crud", "claude/test-styri-roly"];
const cloudPlanner = (testExport && process.env.WORKERS_CI === "1" && cloudPlannerBranches.includes(process.env.WORKERS_CI_BRANCH ?? "")) ||
  process.env.CLOUD_PLANNER_LOCAL === "1";
const nextConfig = {
  ...(testExport ? { output: "export", trailingSlash: true } : {}),
  env: {
    NEXT_PUBLIC_TEST_READ_ONLY: pilotReadOnly ? "1" : "0",
    NEXT_PUBLIC_TEST_WRITES_READY: pilotReadOnly && process.env.PILOT_TEST_WRITES_VERIFIED === "1" ? "1" : "0",
    NEXT_PUBLIC_CLOUD_PLANNER: cloudPlanner ? "1" : "0",
  },
};

module.exports = nextConfig;
