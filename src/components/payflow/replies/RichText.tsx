export function RichText({ text }: { text: string }) {
  const inline = (line: string) =>
    line.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).map((part, i) => {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return <strong key={i}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith("_") && part.endsWith("_") && part.length > 2) {
        return <em key={i}>{part.slice(1, -1)}</em>;
      }
      return <span key={i}>{part}</span>;
    });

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
