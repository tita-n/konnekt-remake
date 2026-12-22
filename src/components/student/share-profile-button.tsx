"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/providers/toast-provider";

export function ShareProfileButton({ username }: { username: string }) {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  async function share() {
    const url = `${window.location.origin}/profile/${username}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Student profile on Konnekt", url });
        return;
      } catch {
        // Fall back to copying when the share sheet is dismissed or unavailable.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast({ title: "Link copied", description: "Share this profile link with a classmate." });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this profile link", url);
    }
  }

  return (
    <Button
      variant="secondary"
      fullWidth
      className="rounded-full"
      leftIcon={copied ? <Check aria-hidden="true" className="size-4" /> : <Share2 aria-hidden="true" className="size-4" />}
      onClick={() => void share()}
    >
      {copied ? "Link copied" : "Share profile"}
    </Button>
  );
}
