export function speechProvider() {
  return process.env.BESTGEN_TTS_PROVIDER === "polza"
    ? {
        name: "PolzaAI",
        baseUrl: "https://polza.ai/api/v1",
        token: process.env.POLZA_API_KEY,
        tokenName: "POLZA_API_KEY",
        defaultVoiceModel: "openai/gpt-4o-mini-tts",
      }
    : {
        name: "RouterAI",
        baseUrl: "https://routerai.ru/api/v1",
        token: process.env.ROUTERAI_API_KEY,
        tokenName: "ROUTERAI_API_KEY",
        defaultVoiceModel: "x-ai/grok-voice-tts-1.0",
      };
}
