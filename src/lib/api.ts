import { fb } from "./firebase/client";

export class ApiClientError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls one of our own API routes with the signed-in user's ID token. */
export async function api<T = { ok: true }>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await fb().auth.currentUser?.getIdToken();
  let res: Response;
  try {
    res = await fetch(path, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiClientError(0, "No internet connection. Please try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiClientError(res.status, data.error ?? "Something went wrong. Please try again.");
  return data as T;
}

/** Downloads a file from one of our API routes (signed in) and saves it as [filename]. */
export async function apiDownload(path: string, filename: string) {
  const token = await fb().auth.currentUser?.getIdToken();
  let res: Response;
  try {
    res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch {
    throw new ApiClientError(0, "No internet connection. Please try again.");
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiClientError(res.status, data.error ?? "Something went wrong. Please try again.");
  }
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoked a little later: some browsers still read the file after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : "Something went wrong. Please try again.";
}
