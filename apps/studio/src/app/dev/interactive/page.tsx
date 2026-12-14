import { notFound } from "next/navigation";
import { InteractiveStand } from "@/features/agent-chat/interactive-dev/stand";

export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <InteractiveStand />;
}
