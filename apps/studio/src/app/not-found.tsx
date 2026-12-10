import { StudioErrorScreen } from "@/shared/ui/studio-error-screen";

export default function NotFound() {
  return (
    <StudioErrorScreen
      title="404 — страница не найдена"
      description="Проверьте адрес или вернитесь в студию."
    />
  );
}
