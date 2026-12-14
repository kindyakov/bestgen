import { createComponentImplementation } from "@a2ui/react";
import { components } from "@bestgen/interactive-chat/catalog";
import { voiceIdentity } from "@bestgen/interactive-chat/voice";
import { Pause, Play, AudioLines } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { SurfaceInteraction } from "../surface/surface-interaction";

const badgeTones = {
  neutral: "border-edge bg-raised text-ink",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-amber-500/30 bg-amber-500/10 text-ink",
};

function VoiceAudio({ title, url }: { title: string; url: string }) {
  const { onVoicePlaying, onVoiceError } = useContext(SurfaceInteraction);
  const player = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const audio = player.current;
    return () => audio?.pause();
  }, []);

  const toggle = () => {
    const audio = player.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    onVoicePlaying?.(audio);
    void audio.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) onVoiceError?.(url);
    });
  };
  const label = playing ? "Пауза" : "Послушать";
  const Icon = playing ? Pause : Play;
  return (
    <>
      <audio
        ref={player}
        src={url}
        preload="none"
        aria-label={title}
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => onVoiceError?.(url)}
      />
      <ActionButton
        intent={playing ? "primary" : "secondary"}
        aria-label={`${label} ${title}`}
        title={label}
        className="size-9 shrink-0 rounded-full! px-0!"
        onClick={toggle}
      >
        <Icon size={16} aria-hidden="true" />
      </ActionButton>
    </>
  );
}

export const voiceImplementations = {
  Badge: createComponentImplementation(components.Badge, ({ props }) => (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] leading-4 font-semibold ${badgeTones[props.tone ?? "neutral"]}`}
    >
      <span
        aria-hidden="true"
        className={
          "size-1.5 shrink-0 rounded-full " +
          (props.tone === "warning"
            ? "bg-amber-500"
            : props.tone === "success"
              ? "bg-success"
              : "bg-subtle")
        }
      />
      {props.label}
    </span>
  )),
  Audio: createComponentImplementation(components.Audio, ({ props }) => {
    const { voices } = useContext(SurfaceInteraction);
    const url = voices?.get(props.sample)?.url;
    return (
      <figure className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-edge bg-canvas p-3">
        <AudioLines size={22} className={url ? "text-focus" : "text-subtle"} aria-hidden="true" />
        <figcaption className="min-w-0 flex-1 basis-28 wrap-anywhere">
          <p className="text-[13px] font-semibold">{props.title}</p>
          <p className="text-xs text-subtle">{voiceIdentity(props)}</p>
        </figcaption>
        {url ? (
          <VoiceAudio key={url} title={props.title} url={url} />
        ) : (
          <p className="text-xs text-subtle">Образец недоступен</p>
        )}
      </figure>
    );
  }),
};
