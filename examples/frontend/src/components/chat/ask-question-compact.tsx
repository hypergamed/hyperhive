import type { ToolInputExecution, AskUserQuestionInput } from "../../api/types";

interface AskQuestionCompactProps {
  toolInput: ToolInputExecution;
}

/**
 * Compact read-only view of a tool input that has been answered, skipped, or timed out.
 */
export function AskQuestionCompact({ toolInput }: AskQuestionCompactProps) {
  const { status, result, input } = toolInput;

  // Parse the input as AskUserQuestionInput
  const askInput = input as unknown as AskUserQuestionInput;
  const questions = askInput.questions;

  // Get the first question's header for display (or fallback)
  const firstQuestion = questions[0];
  const headerLabel = firstQuestion?.header ?? "Question";

  // Get status styling
  const getStatusConfig = () => {
    switch (status) {
      case "responded":
        return {
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 13l4 4L19 7"
              />
            </svg>
          ),
          label: "Answered",
          bgClass: "bg-success/10 border-success/30",
          textClass: "text-success",
        };
      case "skipped":
        return {
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
              />
            </svg>
          ),
          label: "Skipped",
          bgClass: "bg-warning/10 border-warning/30",
          textClass: "text-warning",
        };
      case "timeout":
        return {
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          ),
          label: "Timeout",
          bgClass: "bg-error/10 border-error/30",
          textClass: "text-error",
        };
      default:
        return {
          icon: null,
          label: status,
          bgClass: "bg-surface/50 border-border",
          textClass: "text-text-muted",
        };
    }
  };

  const statusConfig = getStatusConfig();

  // Parse answers from result if available
  const answers = (result as { answers?: Record<string, string> } | undefined)?.answers ?? {};

  return (
    <div className="flex justify-start my-2">
      <div className={`${statusConfig.bgClass} border rounded-lg px-3 py-2 max-w-md`}>
        {/* Header row */}
        <div className="flex items-center gap-2">
          <span className={statusConfig.textClass}>{statusConfig.icon}</span>
          <span className={`text-xs font-medium ${statusConfig.textClass}`}>
            {statusConfig.label}
          </span>
          <span className="text-text-muted">-</span>
          <span className="text-xs font-mono text-neon-magenta bg-neon-magenta/10 px-1.5 py-0.5 rounded">
            {headerLabel}
          </span>
        </div>

        {/* Show answers if status is "responded" */}
        {status === "responded" && Object.keys(answers).length > 0 && (
          <div className="mt-2 space-y-1">
            {questions.map((q, index) => {
              const answer = answers[q.question];
              if (!answer) return null;

              return (
                <div key={index} className="text-xs">
                  {questions.length > 1 && <span className="text-text-muted">{q.header}: </span>}
                  <span className="text-text-primary">{answer}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
