import * as React from "react";

export type ChatSpan = { text: string; bold: boolean };
export type ChatBlock =
  | { kind: "paragraph"; spans: ChatSpan[] }
  | { kind: "list"; ordered: boolean; items: ChatSpan[][] };

/** Bold with **pairs**. A lone marker stays as plain text. */
export function parseInline(text: string): ChatSpan[] {
  const spans: ChatSpan[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf("**", cursor);
    if (open === -1) {
      spans.push({ text: text.slice(cursor), bold: false });
      break;
    }
    const close = text.indexOf("**", open + 2);
    if (close === -1) {
      spans.push({ text: text.slice(cursor), bold: false });
      break;
    }
    if (open > cursor) {
      spans.push({ text: text.slice(cursor, open), bold: false });
    }
    const inner = text.slice(open + 2, close);
    if (inner) spans.push({ text: inner, bold: true });
    cursor = close + 2;
  }
  return spans.filter((span) => span.text.length > 0);
}

/**
 * Small, safe markdown reader for chat replies: paragraphs, short lists and
 * bold text. It returns plain data; React renders the elements.
 */
export function parseChatMarkdown(text: string): ChatBlock[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ChatBlock[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({
      kind: "paragraph",
      spans: parseInline(paragraph.join("\n")),
    });
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    blocks.push({
      kind: "list",
      ordered: list.ordered,
      items: list.items.map((item) => parseInline(item)),
    });
    list = null;
  };

  for (const line of lines) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = !bullet && Boolean(numbered);
      const body = (bullet ? bullet[1] : numbered?.[1]) ?? "";
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push(body);
    } else if (heading) {
      flushList();
      flushParagraph();
      blocks.push({
        kind: "paragraph",
        spans: [{ text: heading[1] ?? "", bold: true }],
      });
    } else if (line.trim() === "") {
      flushList();
      flushParagraph();
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushList();
  flushParagraph();
  return blocks;
}

function renderSpans(spans: ChatSpan[]) {
  return spans.map((span, index) =>
    span.bold ? (
      <strong key={index} className="font-semibold">
        {span.text}
      </strong>
    ) : (
      <React.Fragment key={index}>{span.text}</React.Fragment>
    ),
  );
}

export function ChatMarkdown({ text }: { text: string }) {
  const blocks = React.useMemo(() => parseChatMarkdown(text), [text]);
  return (
    <div className="space-y-1.5 break-words">
      {blocks.map((block, blockIndex) =>
        block.kind === "paragraph" ? (
          <p key={blockIndex} className="whitespace-pre-line">
            {renderSpans(block.spans)}
          </p>
        ) : block.ordered ? (
          <ol key={blockIndex} className="list-decimal space-y-0.5 pl-4">
            {block.items.map((item, index) => (
              <li key={index} className="whitespace-pre-line">
                {renderSpans(item)}
              </li>
            ))}
          </ol>
        ) : (
          <ul key={blockIndex} className="list-disc space-y-0.5 pl-4">
            {block.items.map((item, index) => (
              <li key={index} className="whitespace-pre-line">
                {renderSpans(item)}
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}
