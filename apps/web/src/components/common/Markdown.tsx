import { Fragment, type ReactNode } from 'react';

// A tiny, safe renderer for the engine's report text: headings, lists, bold,
// italic and paragraphs. It never injects HTML, so report text cannot run code.
function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).filter(Boolean);
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith('_') && p.endsWith('_') && p.length > 2) return <em key={i} className="text-muted-foreground">{p.slice(1, -1)}</em>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}

export function Markdown({ source }: { source: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`ul-${blocks.length}`} className="my-2 list-disc space-y-1 ps-5">{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>);
    list = [];
  };
  source.split('\n').forEach((line, i) => {
    if (line.startsWith('- ')) { list.push(line.slice(2)); return; }
    flush();
    if (line.startsWith('### ')) blocks.push(<h4 key={i} className="mt-4 text-sm font-semibold">{inline(line.slice(4))}</h4>);
    else if (line.startsWith('## ')) blocks.push(<h3 key={i} className="mt-6 border-b pb-1 text-base font-semibold">{inline(line.slice(3))}</h3>);
    else if (line.startsWith('# ')) blocks.push(<h2 key={i} className="text-lg font-semibold">{inline(line.slice(2))}</h2>);
    else if (line.trim()) blocks.push(<p key={i} className="my-2">{inline(line)}</p>);
  });
  flush();
  return <div dir="ltr" lang="en" className="text-start text-sm leading-relaxed">{blocks}</div>;
}
