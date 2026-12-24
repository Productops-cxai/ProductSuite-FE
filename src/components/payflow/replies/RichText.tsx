import type { ReactNode } from "react";

const isWord = (char: string | undefined) => Boolean(char && /\w/.test(char));

/** **bold** and _italic_, by the same rules PayFlow uses when it sends the email. */
function inline(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  const marks = /\*\*(\S|\S.*?\S)\*\*|_(\S|\S.*?\S)_/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = marks.exec(line))) {
    const end = match.index + match[0].length;
    // An underscore inside a word or a link is just an underscore.
    if (match[2] != null && (isWord(line[match.index - 1]) || isWord(line[end]))) {
      marks.lastIndex = match.index + 1;
      continue;
    }
    if (match.index > last) out.push(<span key={last}>{line.slice(last, match.index)}</span>);
    out.push(
      match[1] != null ? (
        <strong key={match.index}>{match[1]}</strong>
      ) : (
        <em key={match.index}>{match[2]}</em>
      ),
    );
    last = end;
  }
  if (last < line.length) out.push(<span key={`${last}-end`}>{line.slice(last)}</span>);
  return out;
}

export function RichText({ text }: { text: string }) {
  return (
    <div className="space-y-1 text-[13px] leading-relaxed break-words">
      {text.split("\n").map((line, i) =>
        line.startsWith("- ") ? (
          <p key={i} className="pl-4">
            <span className="mr-1.5">•</span>
            {inline(line.slice(2))}
          </p>
        ) : line.trim() ? (
          <p key={i}>{inline(line)}</p>
        ) : (
          <div key={i} className="h-1.5" />
        ),
      )}
    </div>
  );
}
