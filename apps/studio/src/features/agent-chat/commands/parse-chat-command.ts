export function parseChatCommand(text: string) {
  const shortcut = /^\/(\S*)(?:\s+([\s\S]*))?$/.exec(text.trim());
  return { command: shortcut?.[1]?.toLowerCase(), task: shortcut?.[2]?.trim() };
}
