// Always use the assets deployed by this owner, even on older configurations.
export function interfaceResponse(request, env) {
  const path = new URL(request.url).pathname;
  return env.ASSETS.fetch(
    new Request(new URL(path, env.SITE), { method: request.method }),
  );
}

// No request data, account identifier, version, cookies or credentials are forwarded.
export async function latestVersion(get = fetch) {
  const response = await get(
    "https://api.github.com/repos/ValliappanRamanathan-dev/FINMAP-Public/releases/latest",
    {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "FINMAP-release-check",
      },
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(8000),
      cf: { cacheEverything: true, cacheTtl: 3600 },
    },
  );
  if (!response.ok) return null;
  const { tag_name, draft, prerelease, assets } = await response.json();
  if (
    draft ||
    prerelease ||
    typeof tag_name !== "string" ||
    !/^v\d{1,5}\.\d{1,5}\.\d{1,5}-[a-f0-9]{12}$/.test(tag_name) ||
    !assets?.some(
      (a) => a.name === "FINMAP-Setup.html" && a.state === "uploaded",
    )
  )
    return null;
  return tag_name.slice(1);
}
