import type { ToolInputExecution, AskUserQuestionInput } from "../../api/types";
import { useToolInput, OTHER_OPTION_LABEL } from "../../hooks/use-tool-input";

interface AskQuestionInteractiveProps {
  toolInput: ToolInputExecution;
  onRespond: (id: string, result: Record<string, unknown>) => void;
  onSkip: (id: string, reason?: string) => void;
}

/**
 * Interactive UI for answering questions when status is "pending".
 */
export function AskQuestionInteractive({
  toolInput,
  onRespond,
  onSkip,
}: AskQuestionInteractiveProps) {
  const { id, input } = toolInput;

  // Parse the input as AskUserQuestionInput
  const askInput = input as unknown as AskUserQuestionInput;
  const questions = askInput.questions;

  // Use the tool input hook for all business logic
  const {
    currentQuestionIndex,
    currentQuestion,
    totalQuestions,
    goNext,
    goPrevious,
    canGoNext,
    canGoPrevious,
    toggleOption,
    isOptionSelected,
    getOtherText,
    setOtherText,
    canSubmit,
    submit,
    skip,
  } = useToolInput({
    questions,
    onRespond: (answers) => {
      onRespond(id, { answers });
    },
    onSkip: (reason) => {
      onSkip(id, reason);
    },
  });

  // Handle empty questions
  if (questions.length === 0) {
    return (
      <div className="flex justify-start my-2">
        <div className="bg-warning/10 border border-warning/30 rounded-lg px-4 py-3 max-w-lg">
          <p className="text-warning text-sm">No questions to answer</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start my-2">
      <div className="bg-surface/50 border border-neon-cyan/30 rounded-lg overflow-hidden max-w-lg w-full">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2 border-b border-border/50 bg-bg-dark/50">
          <div className="flex items-center gap-2">
            <span className="text-lg">🤔</span>
            <span className="text-sm text-text-primary font-medium">Claude has a question</span>
          </div>

          {/* Question counter (step indicator) */}
          {totalQuestions > 1 && (
            <div className="flex items-center gap-1.5">
              {Array.from({ length: totalQuestions }).map((_, index) => (
                <div
                  key={index}
                  className={`w-2 h-2 rounded-full transition-colors ${
                    index === currentQuestionIndex
                      ? "bg-neon-cyan"
                      : index < currentQuestionIndex
                        ? "bg-neon-cyan/50"
                        : "bg-text-muted/30"
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Question content */}
        <div className="p-4 space-y-4">
          {/* Header badge */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-neon-magenta bg-neon-magenta/10 px-2 py-1 rounded">
              {currentQuestion.header}
            </span>
            {currentQuestion.multiSelect && (
              <span className="text-xs text-text-muted">(select multiple)</span>
            )}
          </div>

          {/* Question text */}
          <p className="text-text-primary text-sm">{currentQuestion.question}</p>

          {/* Options */}
          <div className="space-y-2">
            {currentQuestion.options.map((option, index) => {
              const isSelected = isOptionSelected(currentQuestion.question, option.label);

              return (
                <button
                  key={index}
                  type="button"
                  onClick={() => {
                    toggleOption(
                      currentQuestion.question,
                      option.label,
                      currentQuestion.multiSelect
                    );
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition-all ${
                    isSelected
                      ? "bg-neon-cyan/20 border-neon-cyan shadow-[0_0_10px_rgba(0,240,255,0.2)]"
                      : "bg-bg-dark border-border hover:border-neon-cyan/50 hover:bg-bg-dark/80"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {/* Selection indicator */}
                    <div
                      className={`w-5 h-5 mt-0.5 flex-shrink-0 rounded-${currentQuestion.multiSelect ? "md" : "full"} border-2 flex items-center justify-center transition-colors ${
                        isSelected ? "border-neon-cyan bg-neon-cyan" : "border-text-muted"
                      }`}
                    >
                      {isSelected && (
                        <svg
                          className="w-3 h-3 text-bg-dark"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={3}
                            d="M5 13l4 4L19 7"
                          />
                        </svg>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div
                        className={`text-sm font-medium ${isSelected ? "text-neon-cyan" : "text-text-primary"}`}
                      >
                        {option.label}
                      </div>
                      <div className="text-xs text-text-muted mt-0.5">{option.description}</div>
                    </div>
                  </div>
                </button>
              );
            })}

            {/* "Other" option - always available */}
            {(() => {
              const isOtherSelected = isOptionSelected(
                currentQuestion.question,
                OTHER_OPTION_LABEL
              );
              const otherText = getOtherText(currentQuestion.question);

              return (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      toggleOption(
                        currentQuestion.question,
                        OTHER_OPTION_LABEL,
                        currentQuestion.multiSelect
                      );
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition-all ${
                      isOtherSelected
                        ? "bg-neon-cyan/20 border-neon-cyan shadow-[0_0_10px_rgba(0,240,255,0.2)]"
                        : "bg-bg-dark border-border hover:border-neon-cyan/50 hover:bg-bg-dark/80"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {/* Selection indicator */}
                      <div
                        className={`w-5 h-5 mt-0.5 flex-shrink-0 rounded-${currentQuestion.multiSelect ? "md" : "full"} border-2 flex items-center justify-center transition-colors ${
                          isOtherSelected ? "border-neon-cyan bg-neon-cyan" : "border-text-muted"
                        }`}
                      >
                        {isOtherSelected && (
                          <svg
                            className="w-3 h-3 text-bg-dark"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={3}
                              d="M5 13l4 4L19 7"
                            />
                          </svg>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div
                          className={`text-sm font-medium ${isOtherSelected ? "text-neon-cyan" : "text-text-primary"}`}
                        >
                          Other
                        </div>
                        <div className="text-xs text-text-muted mt-0.5">
                          Provide your own custom response
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Text input when "Other" is selected */}
                  {isOtherSelected && (
                    <div className="pl-8">
                      <input
                        type="text"
                        value={otherText}
                        onChange={(e) => {
                          setOtherText(currentQuestion.question, e.target.value);
                        }}
                        placeholder="Type your response..."
                        className="w-full px-3 py-2 text-sm bg-bg-dark border border-neon-cyan/50 rounded-lg text-text-primary placeholder-text-muted focus:outline-none focus:border-neon-cyan focus:ring-1 focus:ring-neon-cyan/50"
                        autoFocus
                      />
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>

        {/* Footer with actions */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-border/50 bg-bg-dark/30">
          {/* Skip button */}
          <button
            type="button"
            onClick={skip}
            className="px-3 py-1.5 text-xs text-text-muted hover:text-text-primary transition-colors"
          >
            Skip
          </button>

          {/* Navigation / Submit buttons */}
          <div className="flex items-center gap-2">
            {/* Previous button - only show if not on first question */}
            {canGoPrevious && (
              <button
                type="button"
                onClick={goPrevious}
                className="px-3 py-1.5 text-sm text-text-secondary hover:text-text-primary border border-border hover:border-text-muted rounded-lg transition-colors"
              >
                Back
              </button>
            )}

            {/* Next button - show if not on last question */}
            {canGoNext ? (
              <button
                type="button"
                onClick={goNext}
                disabled={
                  !isOptionSelected(currentQuestion.question, OTHER_OPTION_LABEL) &&
                  !currentQuestion.options.some((opt) =>
                    isOptionSelected(currentQuestion.question, opt.label)
                  )
                }
                className={`px-4 py-1.5 text-sm font-medium rounded-lg transition-all ${
                  isOptionSelected(currentQuestion.question, OTHER_OPTION_LABEL) ||
                  currentQuestion.options.some((opt) =>
                    isOptionSelected(currentQuestion.question, opt.label)
                  )
                    ? "bg-neon-cyan text-bg-dark hover:shadow-[0_0_15px_rgba(0,240,255,0.4)] active:scale-95"
                    : "bg-neon-cyan/20 text-neon-cyan/50 cursor-not-allowed"
                }`}
              >
                Next
              </button>
            ) : (
              /* Submit button - only on last question */
              <button
                type="button"
                onClick={submit}
                disabled={!canSubmit}
                className={`px-4 py-1.5 text-sm font-medium rounded-lg transition-all ${
                  canSubmit
                    ? "bg-neon-cyan text-bg-dark hover:shadow-[0_0_15px_rgba(0,240,255,0.4)] active:scale-95"
                    : "bg-neon-cyan/20 text-neon-cyan/50 cursor-not-allowed"
                }`}
              >
                Submit
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
