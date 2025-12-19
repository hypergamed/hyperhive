import type { ToolInputExecution } from "../../api/types";
import { AskQuestionInteractive } from "./ask-question-interactive";
import { AskQuestionCompact } from "./ask-question-compact";

interface AskQuestionItemProps {
  toolInput: ToolInputExecution;
  onRespond: (id: string, result: Record<string, unknown>) => void;
  onSkip: (id: string, reason?: string) => void;
}

/**
 * Main wrapper component for tool input items.
 * Routes to interactive or compact view based on status.
 */
export function AskQuestionItem({ toolInput, onRespond, onSkip }: AskQuestionItemProps) {
  const isPending = toolInput.status === "pending";

  if (!isPending) {
    return <AskQuestionCompact toolInput={toolInput} />;
  }

  return <AskQuestionInteractive toolInput={toolInput} onRespond={onRespond} onSkip={onSkip} />;
}
