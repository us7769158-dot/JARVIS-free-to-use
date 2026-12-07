import { Fragment } from "react";

interface ChatMessageContentProps {
  text: string;
}

function toSafeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function renderInlineSegments(line: string, keyPrefix: string) {
  // Tokenize inline code (`...`), markdown links ([text](url)), and bare http(s) URLs
  const tokenRegex =
    /(`[^`]+`|\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>()]+)/g;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <Fragment key={`${keyPrefix}_t_${idx++}`}>
          {line.slice(lastIndex, match.index)}
        </Fragment>
      );
    }

    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`") && token.length >= 2) {
      nodes.push(
        <code
          key={`${keyPrefix}_c_${idx++}`}
          className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[0.85em] text-white"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("[")) {
      const mdMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      const safeUrl = mdMatch ? toSafeHttpUrl(mdMatch[2]) : null;
      if (mdMatch && safeUrl) {
        nodes.push(
          <a
            key={`${keyPrefix}_a_${idx++}`}
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-white/60 underline-offset-2 text-white hover:text-white/80"
          >
            {mdMatch[1]}
          </a>
        );
      } else {
        nodes.push(<Fragment key={`${keyPrefix}_p_${idx++}`}>{token}</Fragment>);
      }
    } else {
      let cleanUrl = token;
      let trailing = "";
      while (/[.,!?;:]$/.test(cleanUrl)) {
        trailing = cleanUrl.slice(-1) + trailing;
        cleanUrl = cleanUrl.slice(0, -1);
      }
      const safeUrl = toSafeHttpUrl(cleanUrl);
      if (safeUrl) {
        nodes.push(
          <Fragment key={`${keyPrefix}_u_${idx++}`}>
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all underline decoration-white/60 underline-offset-2 text-white hover:text-white/80"
            >
              {cleanUrl}
            </a>
            {trailing}
          </Fragment>
        );
      } else {
        nodes.push(<Fragment key={`${keyPrefix}_r_${idx++}`}>{token}</Fragment>);
      }
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(
      <Fragment key={`${keyPrefix}_end_${idx++}`}>
        {line.slice(lastIndex)}
      </Fragment>
    );
  }

  return nodes;
}

export function ChatMessageContent({ text }: ChatMessageContentProps) {
  if (!text) return null;

  // Split by fenced code blocks ```...```
  const parts = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-white break-words">
      {parts.map((part, idx) => {
        if (part.startsWith("```") && part.endsWith("```") && part.length >= 6) {
          const inner = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "");
          return (
            <pre
              key={`code_${idx}`}
              className="overflow-x-auto rounded-lg bg-white/10 p-3 font-mono text-xs leading-relaxed text-white/95"
            >
              <code>{inner.trim()}</code>
            </pre>
          );
        }

        const lines = part.split("\n");
        return (
          <div key={`txt_${idx}`} className="space-y-1">
            {lines.map((line, lineIdx) => (
              <p key={`ln_${idx}_${lineIdx}`} className="whitespace-pre-wrap">
                {renderInlineSegments(line, `${idx}_${lineIdx}`)}
              </p>
            ))}
          </div>
        );
      })}
    </div>
  );
}
