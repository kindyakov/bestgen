export function assistantStream() {
  let lastSequence = -1;
  let text = "";
  return {
    push(sequence: number, event: { type: string; delta?: unknown }) {
      if (sequence <= lastSequence || event.type !== "content_block_delta") return text;
      const delta = event.delta;
      if (
        delta &&
        typeof delta === "object" &&
        "type" in delta &&
        delta.type === "text_delta" &&
        "text" in delta &&
        typeof delta.text === "string"
      ) {
        lastSequence = sequence;
        text += delta.text;
      }
      return text;
    },
    clear() {
      text = "";
    },
  };
}
