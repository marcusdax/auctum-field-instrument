import { createFileRoute } from "@tanstack/react-router";
import { FieldApp } from "@/components/field/FieldApp";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <FieldApp />;
}
