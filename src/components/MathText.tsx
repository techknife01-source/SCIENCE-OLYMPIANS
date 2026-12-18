import { useEffect, useRef } from 'react';
import katex from 'katex';

interface MathSegment {
  type: 'text' | 'inline' | 'display';
  value: string;
}

function parseMathSegments(input: string): MathSegment[] {
  const segments: MathSegment[] = [];
  const regex = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: input.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('$$') && token.endsWith('$$')) {
      segments.push({ type: 'display', value: token.slice(2, -2).trim() });
    } else {
      segments.push({ type: 'inline', value: token.slice(1, -1).trim() });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({ type: 'text', value: input.slice(lastIndex) });
  }
  return segments;
}

function KatexNode({ formula, displayMode }: { formula: string; displayMode: boolean }) {
  const spanRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!spanRef.current) return;
    katex.render(formula, spanRef.current, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  }, [formula, displayMode]);

  return (
    <span
      ref={spanRef}
      className={displayMode ? 'block my-2 overflow-x-auto py-1' : 'inline-block align-middle mx-0.5'}
    />
  );
}

export function MathText({ text, className = '' }: { text: string; className?: string }) {
  const segments = parseMathSegments(text);
  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.type === 'text' ? (
          <span key={idx}>{seg.value}</span>
        ) : (
          <KatexNode key={idx} formula={seg.value} displayMode={seg.type === 'display'} />
        )
      )}
    </span>
  );
}
