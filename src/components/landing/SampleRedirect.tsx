"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** The flyover moved from `/` to `/fly`; old `/?sample` demo links still go straight to it. */
export function SampleRedirect() {
  const router = useRouter();
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("sample")) router.replace("/fly?sample");
  }, [router]);
  return null;
}
