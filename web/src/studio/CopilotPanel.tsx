"use client";

import { FormEvent } from "react";
import { Feature, useStudioFeatures } from "./StudioFeature";
import { featureOn } from "./studioFeatures";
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
  const features = useStudioFeatures();
  const canAsk = featureOn(features, "copilot.ask");
  return (
    <>
      <div className="studio-chat">
        {chat.map((message, index) => (
          <p key={`${message.t}-${index}`} className={message.w ? "me" : undefined}>
            {message.t}
          </p>
        ))}
      </div>
      <Feature id="copilot.prompts">
      <div className="studio-chips">
        {COPILOT_PROMPTS.map((prompt) => (
          <button key={prompt} type="button" disabled={!featureOn(features, "copilot.prompts")} onClick={() => onAsk(prompt)}>
            {prompt}
          </button>
        ))}
      </div>
      </Feature>
      <Feature id="copilot.ask">
      <form
        className="studio-ask"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          if (!canAsk) return;
          const input = event.currentTarget.elements.namedItem("ask") as HTMLInputElement;
          if (input.value.trim()) onAsk(input.value.trim());
          input.value = "";
        }}
      >
        <input name="ask" disabled={!canAsk} placeholder="Describe a change" aria-label="Describe a change" />
        <button className="studio-go" type="submit" disabled={!canAsk}>
          Send
        </button>
      </form>
      </Feature>
    </>
  );
}
