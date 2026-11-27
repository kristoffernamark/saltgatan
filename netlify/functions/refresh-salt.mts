// Rebuilds the site every morning so the salt data is fetched fresh from the city.
// Needs a Netlify build hook URL in the BUILD_HOOK_URL environment variable.
import type { Config } from "@netlify/functions";

export default async () => {
  const hook = process.env.BUILD_HOOK_URL;
  if (!hook) {
    console.log("BUILD_HOOK_URL is not set; skipping the daily refresh.");
    return;
  }
  const res = await fetch(hook, { method: "POST" });
  console.log(`Triggered a rebuild: ${res.status}`);
};

// 04:30 UTC is 05:30 in Stockholm in winter, before the morning runs
export const config: Config = { schedule: "30 4 * * *" };
