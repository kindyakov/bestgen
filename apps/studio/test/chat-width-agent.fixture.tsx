import { createAgent } from "@ui-sdk/react/agent";
import { createRoot } from "react-dom/client";
import { ChatWidthMenu, useChatWidth } from "../src/features/agent-chat/chat-width";

function Fixture() {
  const width = useChatWidth();
  return (
    <>
      <ChatWidthMenu width={width} />
      <output>{width.value}</output>
    </>
  );
}

Object.assign(window, { chatWidthAgent: createAgent() });
createRoot(document.body).render(<Fixture />);
