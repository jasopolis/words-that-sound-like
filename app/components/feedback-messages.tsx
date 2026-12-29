import type { AsrStatus } from "../utils/asr";

type FeedbackMessagesProps = {
  error?: string;
  asrError?: string;
  asrStatus: AsrStatus;
};

export function FeedbackMessages({
  error,
  asrError,
  asrStatus,
}: FeedbackMessagesProps) {
  const alerts = [error, asrError].filter(
    (message, index, all): message is string =>
      Boolean(message) && all.indexOf(message) === index,
  );
  const showListening = asrStatus === "recording";
  const showTranscribing = asrStatus === "transcribing";

  if (alerts.length === 0 && !showListening && !showTranscribing) return null;

  return (
    <div className="mt-3 space-y-2.5">
      {alerts.map((alert) => (
        <p
          key={alert}
          role="alert"
          className="rounded-xl border border-red-400/35 bg-red-500/10 px-4 py-3 text-[15px] text-red-200"
        >
          {alert}
        </p>
      ))}
      {showListening && (
        <p role="status" className="flex items-center gap-2 text-sm text-fg-2">
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 rounded-full bg-red-400 motion-safe:animate-pulse"
          />
          Listening… (one word per search)
        </p>
      )}
      {showTranscribing && (
        <p role="status" className="text-sm text-fg-2">
          Transcribing…
        </p>
      )}
    </div>
  );
}
