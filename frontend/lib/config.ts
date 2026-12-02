// One place to decide whether a service URL is for the browser or for Next.js
// server rendering. Server components run inside the frontend container, where
// "localhost" points at the frontend container itself rather than the host
// machine. The internal URLs are therefore used only on the server.
//
// Next.js inlines only NEXT_PUBLIC_* values into the browser bundle. The
// non-public API_INTERNAL_URL / GRAPH_INTERNAL_URL / BIOMETRICS_INTERNAL_URL
// references are replaced with an empty string on the client, so the
// `typeof window` branch keeps them out of browser requests.

const isServer = typeof window === "undefined";

function pick(
  serverValue: string | undefined,
  publicValue: string | undefined,
  fallback: string,
): string {
  return (isServer ? serverValue ?? publicValue : publicValue) ?? fallback;
}

export const API_URL = pick(
  process.env.API_INTERNAL_URL,
  process.env.NEXT_PUBLIC_API_URL,
  "http://localhost:18000",
);

export const GRAPH_URL = pick(
  process.env.GRAPH_INTERNAL_URL,
  process.env.NEXT_PUBLIC_GRAPH_API_URL,
  "http://localhost:18001",
);

export const BIOMETRICS_URL = pick(
  process.env.BIOMETRICS_INTERNAL_URL,
  process.env.NEXT_PUBLIC_BIOMETRICS_API_URL,
  "http://localhost:18002",
);
