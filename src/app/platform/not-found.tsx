import type { Metadata } from "next";
import { NotFoundView } from "@/components/app/not-found-view";

export const metadata: Metadata = { title: { absolute: "Page not found · Konnekt" } };

export default function PlatformNotFound() {
  return <NotFoundView />;
}
