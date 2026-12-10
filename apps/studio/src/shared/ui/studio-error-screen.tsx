const actionClass =
  "rounded-lg px-5 py-3 font-bold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus";
const primaryClass = "bg-action text-on-action hover:bg-action-hover";

export function StudioErrorScreen({
  title,
  description,
  retry,
}: {
  title: string;
  description: string;
  retry?: () => void;
}) {
  return (
    <main className="grid min-h-svh place-items-center bg-canvas p-6 text-ink">
      <div className="w-full max-w-[34rem]">
        <img
          src="/bestgen-wordmark.png"
          alt="Bestgen"
          className="studio-wordmark"
          width="144"
          height="48"
        />
        <h1 className="mt-8 mb-3 text-3xl leading-tight font-extrabold tracking-tight sm:text-5xl">
          {title}
        </h1>
        <p className="text-subtle">{description}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          {retry && (
            <button type="button" className={`${actionClass} ${primaryClass}`} onClick={retry}>
              Попробовать снова
            </button>
          )}
          <a
            href="/"
            className={`${actionClass} ${retry ? "bg-raised text-ink hover:bg-control-hover" : primaryClass}`}
          >
            В студию
          </a>
        </div>
      </div>
    </main>
  );
}
