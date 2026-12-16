const {
  VERCEL_TOKEN,
  VERCEL_PROJECT_ID,
  VERCEL_ORG_ID,
  DEPLOYMENT_URL,
  EXPECTED_SHA,
} = process.env;
if (!VERCEL_TOKEN || !VERCEL_PROJECT_ID || !VERCEL_ORG_ID || !DEPLOYMENT_URL)
  throw new Error("Missing deployment verification inputs");
const origin = new URL(DEPLOYMENT_URL);
if (origin.protocol !== "https:" || origin.username || origin.password)
  throw new Error("Invalid deployment origin");
const response = await fetch(
  `https://api.vercel.com/v13/deployments/${encodeURIComponent(origin.hostname)}?teamId=${encodeURIComponent(VERCEL_ORG_ID)}`,
  { headers: { Authorization: `Bearer ${VERCEL_TOKEN}` }, redirect: "error" },
);
if (!response.ok)
  throw new Error("Unable to verify Vercel deployment: " + response.status);
const data = await response.json();
if (
  (data.projectId ?? data.project?.id) !== VERCEL_PROJECT_ID ||
  (data.ownerId ?? data.team?.id) !== VERCEL_ORG_ID ||
  data.target !== "production" ||
  data.url !== origin.hostname ||
  data.readyState !== "READY"
)
  throw new Error("Deployment identity/environment/readiness mismatch");
const sha = data.meta?.githubCommitSha ?? data.meta?.gitCommitSha;
if (EXPECTED_SHA && sha !== EXPECTED_SHA)
  throw new Error("Deployment commit mismatch");
console.log(
  "Verified deployment owner, project, production target, ready state and commit.",
);
