/**
 * Login is switched off for now. Instead of a sign-in screen, each browser quietly gets its own
 * private space the first time it opens the app. Set to false to bring the login screens back.
 */
export const GUEST_MODE = true;

const DOMAIN = "@guest.invalid";
const KEY = "deen:guest";

export const isGuest = (user: { email: string } | null | undefined) => Boolean(user?.email.endsWith(DOMAIN));

type Credentials = { email: string; password: string };

const random = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");

function saved(): Credentials | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return c?.email && c?.password ? c : null;
  } catch {
    return null;
  }
}

const post = (path: string, body: object) =>
  fetch(`/api/auth/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function start(): Promise<boolean> {
  try {
    const existing = saved();
    if (existing) {
      const res = await post("sign-in/email", existing);
      if (res.ok) return true;
      // Only a definite "no such account" may start over; any other failure is retried later.
      if (res.status !== 401) return false;
    }
    const creds = existing ?? { email: `${random()}${DOMAIN}`, password: random() };
    // Saved first, so a lost response can't strand the new space.
    localStorage.setItem(KEY, JSON.stringify(creds));
    return (await post("sign-up/email", { ...creds, name: "Guest" })).ok;
  } catch {
    return false;
  }
}

let pending: Promise<boolean> | null = null;

/** Opens this browser's private space, creating it on first use. Concurrent calls share one attempt. */
export function startGuestSession() {
  pending ??= start().finally(() => {
    pending = null;
  });
  return pending;
}
