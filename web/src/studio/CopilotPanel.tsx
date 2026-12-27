"use client";

import { FormEvent } from "react";
import type { ChatMessage } from "./types";

export const COPILOT_PROMPTS = [
  "Optimize the layout for 72 workstations",
  "Reduce the cost, keep all seats",
  "4 meeting rooms and 2 cabins",
  "Warm lighting with terrazzo floor",
];

export function CopilotPanel({
  chat,
  onAsk,
}: {
  chat: ChatMessage[];
  onAsk: (text: string) => void;
}) {
  return (
    <>
      <div className="studio-chat">
        {chat.map((message, index) => (
          <p key={`${message.t}-${index}`} className={message.w ? "me" : undefined}>
            {message.t}
          </p>
        ))}
      </div>
      <div className="studio-chips">
        {COPILOT_PROMPTS.map((prompt) => (
          <button key={prompt} type="button" onClick={() => onAsk(prompt)}>
            {prompt}
          </button>
        ))}
      </div>
      <form
        className="studio-ask"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem("ask") as HTMLInputElement;
          if (input.value.trim()) onAsk(input.value.trim());
          input.value = "";
        }}
      >
        <input name="ask" placeholder="Describe a change" aria-label="Describe a change" />
        <button className="studio-go" type="submit">
          Send
        </button>
      </form>
    </>
  );
}
