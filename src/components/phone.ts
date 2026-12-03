import { useSyncExternalStore } from "react";

/** Below Tailwind's `sm`: the flyover's controls move to a bottom bar and panels open as sheets. */
const PHONE_QUERY = "(max-width: 639px)";

export const isPhone = () => typeof window !== "undefined" && matchMedia(PHONE_QUERY).matches;

function subscribe(onChange: () => void) {
  const mq = matchMedia(PHONE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => matchMedia(PHONE_QUERY).matches, () => false);
}
