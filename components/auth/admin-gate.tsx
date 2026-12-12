"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUserProfile } from "@/contexts/user-profile-context";
import { Loader2 } from "lucide-react";

/**
 * Client-side auth gate for /portal/admin/*.
 *
 * Admin APIs are Bearer-protected server-side; this gate covers the page layer
 * — unauthenticated visitors are redirected to /sign-in instead of seeing the
 * admin shell. (Sessions are Bearer tokens, not cookies, so edge middleware
 * can't verify them — the client gate is the enforcement point for pages.)
 */
export function AdminGate({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated } = useUserProfile();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/sign-in");
    }
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return <>{children}</>;
}
