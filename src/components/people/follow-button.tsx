"use client";

import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { apiPost } from "@/lib/posts/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/providers/toast-provider";
import { cn } from "@/lib/utils";

/**
 * One-way follow toggle. The optimistic state is rolled back if the server
 * rejects the change; the counter shown elsewhere is refreshed by navigation.
 */
export function FollowButton({
  username,
  initialFollowing,
  fullWidth = false,
  className,
}: {
  username: string;
  initialFollowing: boolean;
  fullWidth?: boolean;
  className?: string;
}) {
  const [following, setFollowing] = useState(initialFollowing);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  async function toggle() {
    if (busy) return;
    const next = !following;
    setFollowing(next);
    setBusy(true);
    try {
      await apiPost<{ following: boolean }>("/api/follow", { username, follow: next });
      if (next) window.dispatchEvent(new CustomEvent("konnekt:followed", { detail: { username } }));
    } catch (error) {
      setFollowing(!next);
      toast({
        title: next ? "Couldn't follow" : "Couldn't unfollow",
        description: error instanceof Error ? error.message : undefined,
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      type="button"
      onClick={() => void toggle()}
      variant={following ? "secondary" : "primary"}
      fullWidth={fullWidth}
      loading={busy}
      loadingLabel={following ? "Unfollowing…" : "Following…"}
      aria-pressed={following}
      leftIcon={
        following ? (
          <Check aria-hidden="true" className="size-4" />
        ) : (
          <Plus aria-hidden="true" className="size-4" />
        )
      }
      className={cn("rounded-full", className)}
    >
      {following ? "Following" : "Follow"}
    </Button>
  );
}
