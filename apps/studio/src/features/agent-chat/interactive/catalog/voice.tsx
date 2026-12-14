import { createComponentImplementation } from "@a2ui/react";
import { components } from "@bestgen/interactive-chat/catalog";
import { voiceIdentity } from "@bestgen/interactive-chat/voice";
import { Pause, Volume2 } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { ActionButton } from "@/shared/ui/action-button";
import { SurfaceInteraction } from "../surface/surface-interaction";

const badgeTones = {
  neutral: "border-edge bg-raised text-ink",
  success: "border-edge bg-raised text-success",
  warning: "border-edge bg-raised text-subtle",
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
  const Icon = playing ? Pause : Volume2;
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
        intent="quiet"
        aria-label={`${label} ${title}`}
        className="w-fit"
        onClick={toggle}
      >
        <Icon size={16} aria-hidden="true" />
        {label}
      </ActionButton>
    </>
  );
}

export const voiceImplementations = {
  Badge: createComponentImplementation(components.Badge, ({ props }) => (
    <span
      className={`inline-block max-w-full rounded-full border px-2 py-0.5 text-xs font-medium ${badgeTones[props.tone ?? "neutral"]}`}
    >
      {props.label}
    </span>
  )),
  Audio: createComponentImplementation(components.Audio, ({ props }) => {
    const { voices } = useContext(SurfaceInteraction);
    const url = voices?.get(props.sample)?.url;
    return (
      <figure className="grid min-w-0 gap-1 rounded-lg border border-edge bg-canvas p-2.5">
        <figcaption className="min-w-0 wrap-anywhere">
          <p className="font-semibold">{props.title}</p>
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
