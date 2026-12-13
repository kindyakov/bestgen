// https://ai.google.dev/gemini-api/docs/speech-generation#prebuilt-voices
export const geminiVoiceDescriptions = {
  Zephyr: "Яркое звучание",
  Puck: "Бодрая подача",
  Charon: "Информативная подача",
  Kore: "Твёрдая подача",
  Fenrir: "Эмоциональная подача",
  Leda: "Молодое звучание",
  Orus: "Твёрдая подача",
  Aoede: "Лёгкая подача",
  Callirrhoe: "Непринуждённая подача",
  Autonoe: "Яркое звучание",
  Enceladus: "С придыханием",
  Iapetus: "Чёткое звучание",
  Umbriel: "Непринуждённая подача",
  Algieba: "Плавное звучание",
  Despina: "Плавное звучание",
  Erinome: "Чёткое звучание",
  Algenib: "С хрипотцой",
  Rasalgethi: "Информативная подача",
  Laomedeia: "Бодрая подача",
  Achernar: "Мягкое звучание",
  Alnilam: "Твёрдая подача",
  Schedar: "Ровная подача",
  Gacrux: "Зрелое звучание",
  Pulcherrima: "Напористая подача",
  Achird: "Дружелюбная подача",
  Zubenelgenubi: "Разговорная подача",
  Vindemiatrix: "Нежная подача",
  Sadachbia: "Живая подача",
  Sadaltager: "Подача знатока",
  Sulafat: "Тёплое звучание",
};

// https://x.ai/voice/text-to-speech
const grokVoices: Record<string, string> = {
  eve: "Энергичная, бодрая подача",
  ara: "Тёплая, дружелюбная подача",
  rex: "Уверенная, чёткая подача",
  sal: "Плавная, уравновешенная подача",
  leo: "Авторитетная, сильная подача",
};

// Subjective descriptions from the voice comparison in the OpenAI developer community.
// https://community.openai.com/t/feedback-on-voice-models-customization/1272619
// OpenAI recommends marin and cedar: https://developers.openai.com/api/docs/guides/text-to-speech
const openaiVoices: Record<string, string> = {
  alloy: "Низкий тембр с лёгкой хрипотцой",
  ash: "Бодрое звучание с шероховатым тембром",
  ballad: "Чёткое звучание, тенор",
  coral: "Чёткое звучание",
  echo: "Энергичное, тёплое звучание",
  fable: "Средний тембр, альт",
  onyx: "Низкий тембр с лёгкой хрипотцой",
  nova: "Альт, хорошо реагирует на указания",
  sage: "Сопрано, хорошо реагирует на указания",
  shimmer: "Мягкое, успокаивающее звучание",
  verse: "Хорошо реагирует на указания",
  marin: "Рекомендован OpenAI по качеству звучания",
  cedar: "Рекомендован OpenAI по качеству звучания",
};

export function voiceDescription(model: string, voice: string) {
  if (/^(google\/)?gemini-/i.test(model) && Object.hasOwn(geminiVoiceDescriptions, voice))
    return geminiVoiceDescriptions[voice as keyof typeof geminiVoiceDescriptions];
  if (model === "x-ai/grok-voice-tts-1.0" && Object.hasOwn(grokVoices, voice))
    return grokVoices[voice];
  if (model.startsWith("openai/gpt-4o-mini-tts") && Object.hasOwn(openaiVoices, voice))
    return openaiVoices[voice];
  // The RouterAI model card lists the localized voice IDs without timbre descriptions.
  if (model === "qwen/qwen-audio-3.1-tts-flash" && voice === "qwen-audio-3.1-tts-flash-veter_ru")
    return "Русскоязычный голос";
}
