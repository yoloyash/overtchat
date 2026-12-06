import type { AgentToolActivity } from "@overtchat/shared/agent-presentation";

type Option = { label: string; description?: string };
export type SummaryQuestion = {
  header?: string;
  question: string;
  options: Option[];
  multiple?: boolean;
};

function isQuestion(value: unknown): value is SummaryQuestion {
  if (!value || typeof value !== "object") return false;
  const q = value as Record<string, unknown>;
  return (
    typeof q.question === "string" &&
    (q.header === undefined || typeof q.header === "string") &&
    (q.multiple === undefined || typeof q.multiple === "boolean") &&
    Array.isArray(q.options) &&
    q.options.every((option: unknown) =>
      !!option &&
      typeof option === "object" &&
      "label" in option &&
      typeof option.label === "string" &&
      (!("description" in option) || typeof option.description === "string"),
    )
  );
}

// OpenCode's transcript contains the formatted result, without its metadata.
// Match the supplied question texts so punctuation in an answer stays intact.
function readAnswers(questions: SummaryQuestion[], output: string): string[] | null {
  const start = "User has answered your questions: ";
  const end = `". You can now continue with the user's answers in mind.`;
  if (!output.startsWith(start) || !output.endsWith(end)) return null;
  let rest = output.slice(start.length, -end.length);
  const answers: string[] = [];
  for (const [index, question] of questions.entries()) {
    const prefix = `"${question.question}"="`;
    if (!rest.startsWith(prefix)) return null;
    rest = rest.slice(prefix.length);
    const next = questions[index + 1];
    if (!next) return [...answers, rest];
    const separator = `", `;
    const marker = `${separator}"${next.question}"="`;
    const boundary = rest.indexOf(marker);
    if (boundary < 0) return null;
    answers.push(rest.slice(0, boundary));
    rest = rest.slice(boundary + separator.length);
  }
  return null;
}

export function questionSummary(tool: AgentToolActivity) {
  if (tool.name !== "question" || !tool.args || typeof tool.args !== "object" ||
      !("questions" in tool.args)) return null;
  const questions = tool.args.questions;
  if (!Array.isArray(questions) || !questions.length || !questions.every(isQuestion))
    return null;
  return { questions, answers: readAnswers(questions, tool.output) };
}
