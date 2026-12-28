/**
 * The voice panel with a conversation that is written down beforehand. Used by
 * tests only: there is no microphone, no sound and no director. Packet 2D.
 */
import {
  CLOSED,
  voiceReducer,
  type VoiceEvent,
  type VoiceState,
} from "@/components/Voice/state";
import { VoiceOverlay } from "@/components/Voice/VoiceOverlay";
import { useEffect, useReducer } from "react";

export interface Cue {
  /** Milliseconds after the start. */
  at: number;
  event: VoiceEvent;
}

interface FakeVoiceProps {
  /** Keep the same list between draws: a new one starts over. */
  cues: readonly Cue[];
  onState?: (state: VoiceState) => void;
}

const wordsOf = (state: VoiceState) => ("words" in state ? state.words : "");

export function FakeVoice({ cues, onState }: FakeVoiceProps) {
  const [state, send] = useReducer(voiceReducer, CLOSED);

  useEffect(() => {
    const timers = cues.map(({ at, event }) =>
      window.setTimeout(() => send(event), at),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [cues]);

  useEffect(() => {
    onState?.(state);
  }, [state, onState]);

  return (
    <VoiceOverlay
      state={state}
      mic={{
        onPointerDown: () => undefined,
        onClick: () => send({ type: "open", grip: "free" }),
        onContextMenu: () => undefined,
      }}
      onSend={() => send({ type: "sent", words: wordsOf(state) })}
      onCancel={() => send({ type: "close" })}
      onAnswer={({ label }) => send({ type: "sent", words: label })}
      onRetry={() => send({ type: "open", grip: "free" })}
      onTypeInstead={() => send({ type: "close" })}
      onInterrupt={() => send({ type: "spoken" })}
      onClose={() => send({ type: "close" })}
    />
  );
}
