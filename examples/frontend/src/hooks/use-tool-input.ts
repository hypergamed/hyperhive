import { useState, useCallback, useMemo } from "react";
import type { AskUserQuestionQuestion } from "../api/types";

export interface UseToolInputOptions {
  questions: AskUserQuestionQuestion[];
  onRespond: (answers: Record<string, string>) => void;
  onSkip: (reason?: string) => void;
}

/** Special label for the "Other" option */
export const OTHER_OPTION_LABEL = "__other__";

export interface UseToolInputResult {
  // Navigation
  currentQuestionIndex: number;
  currentQuestion: AskUserQuestionQuestion;
  totalQuestions: number;
  goToQuestion: (index: number) => void;
  goNext: () => void;
  goPrevious: () => void;
  canGoNext: boolean;
  canGoPrevious: boolean;

  // Selection
  getSelectedOptions: (questionText: string) => Set<string>;
  toggleOption: (questionText: string, label: string, multiSelect: boolean) => void;
  isOptionSelected: (questionText: string, label: string) => boolean;

  // Custom text for "Other" option
  getOtherText: (questionText: string) => string;
  setOtherText: (questionText: string, text: string) => void;

  // Submission
  canSubmit: boolean;
  submit: () => void;
  skip: () => void;
}

/**
 * Hook for managing question answering logic.
 * Handles navigation between questions, option selection, and submission.
 */
export function useToolInput(options: UseToolInputOptions): UseToolInputResult {
  const { questions, onRespond, onSkip } = options;

  // Current question index
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);

  // Selected options per question (question text -> Set of selected labels)
  const [selectedOptions, setSelectedOptions] = useState<Map<string, Set<string>>>(new Map());

  // Custom text for "Other" option per question
  const [otherTexts, setOtherTexts] = useState<Map<string, string>>(new Map());

  // Get current question (with fallback for empty questions array)
  const currentQuestion = useMemo(() => {
    const question = questions[currentQuestionIndex];
    if (!question) {
      return {
        question: "",
        header: "",
        options: [],
        multiSelect: false,
      };
    }
    return question;
  }, [questions, currentQuestionIndex]);

  const totalQuestions = questions.length;

  // Navigation
  const goToQuestion = useCallback(
    (index: number) => {
      if (index >= 0 && index < questions.length) {
        setCurrentQuestionIndex(index);
      }
    },
    [questions.length]
  );

  const goNext = useCallback(() => {
    if (currentQuestionIndex < questions.length - 1) {
      setCurrentQuestionIndex(currentQuestionIndex + 1);
    }
  }, [currentQuestionIndex, questions.length]);

  const goPrevious = useCallback(() => {
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex(currentQuestionIndex - 1);
    }
  }, [currentQuestionIndex]);

  const canGoNext = currentQuestionIndex < questions.length - 1;
  const canGoPrevious = currentQuestionIndex > 0;

  // Selection
  const getSelectedOptions = useCallback(
    (questionText: string): Set<string> => {
      return selectedOptions.get(questionText) ?? new Set();
    },
    [selectedOptions]
  );

  const toggleOption = useCallback((questionText: string, label: string, multiSelect: boolean) => {
    setSelectedOptions((prev) => {
      const newMap = new Map(prev);
      const currentSet = newMap.get(questionText) ?? new Set<string>();

      if (multiSelect) {
        // Toggle: add if not present, remove if present
        const newSet = new Set(currentSet);
        if (newSet.has(label)) {
          newSet.delete(label);
        } else {
          newSet.add(label);
        }
        newMap.set(questionText, newSet);
      } else {
        // Single select: replace with new selection
        newMap.set(questionText, new Set([label]));
      }

      return newMap;
    });
  }, []);

  const isOptionSelected = useCallback(
    (questionText: string, label: string): boolean => {
      return selectedOptions.get(questionText)?.has(label) ?? false;
    },
    [selectedOptions]
  );

  // Other text handling
  const getOtherText = useCallback(
    (questionText: string): string => {
      return otherTexts.get(questionText) ?? "";
    },
    [otherTexts]
  );

  const setOtherText = useCallback((questionText: string, text: string) => {
    setOtherTexts((prev) => {
      const newMap = new Map(prev);
      newMap.set(questionText, text);
      return newMap;
    });
  }, []);

  // Submission
  const canSubmit = useMemo(() => {
    // Check that every question has at least one valid answer
    return questions.every((q) => {
      const selected = selectedOptions.get(q.question);
      if (selected === undefined || selected.size === 0) {
        return false;
      }
      // If "Other" is selected, custom text must be provided
      if (selected.has(OTHER_OPTION_LABEL)) {
        const otherText = otherTexts.get(q.question);
        if (!otherText || otherText.trim() === "") {
          return false;
        }
      }
      return true;
    });
  }, [questions, selectedOptions, otherTexts]);

  const submit = useCallback(() => {
    if (!canSubmit) return;

    // Build answers object
    const answers: Record<string, string> = {};
    for (const q of questions) {
      const selected = selectedOptions.get(q.question);
      if (selected && selected.size > 0) {
        // Build array of selected labels, replacing "Other" with custom text
        const labels: string[] = [];
        for (const label of selected) {
          if (label === OTHER_OPTION_LABEL) {
            const otherText = otherTexts.get(q.question);
            if (otherText && otherText.trim() !== "") {
              labels.push(otherText.trim());
            }
          } else {
            labels.push(label);
          }
        }
        // Join with ", " for multi-select
        answers[q.question] = labels.join(", ");
      }
    }

    onRespond(answers);
  }, [canSubmit, questions, selectedOptions, otherTexts, onRespond]);

  const skip = useCallback(() => {
    onSkip("User skipped");
  }, [onSkip]);

  return {
    // Navigation
    currentQuestionIndex,
    currentQuestion,
    totalQuestions,
    goToQuestion,
    goNext,
    goPrevious,
    canGoNext,
    canGoPrevious,

    // Selection
    getSelectedOptions,
    toggleOption,
    isOptionSelected,

    // Other text
    getOtherText,
    setOtherText,

    // Submission
    canSubmit,
    submit,
    skip,
  };
}
