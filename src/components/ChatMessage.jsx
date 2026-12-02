import { Bot, Download, FileText, UserRound } from 'lucide-react';
import { API_BASE_URL } from '../lib/api';

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInline(text) {
  // escape first, then apply simple markdown-ish replacements
  let html = escapeHtml(text);
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`(.+?)`/g, '<code class="px-1 py-0.5 rounded bg-slate-100 text-slate-800 text-[0.85em]">$1</code>');
  // links
  html = html.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noreferrer" class="underline underline-offset-2">$1</a>');
  return html;
}

function ReportCard({ reportPath, content }) {
  const conditionMatch = String(content || '').match(/\*\*Condition:\*\*\s*(.+)/i);
  const severityMatch = String(content || '').match(/\*\*Severity Level:\*\*\s*(.+)/i);
  const condition = conditionMatch ? conditionMatch[1].trim() : 'Eye Assessment';
  const severity = severityMatch ? severityMatch[1].trim() : 'Pending';
  const sev = severity.toLowerCase();
  const sevClass = sev.includes('emergency') ? 'bg-rose-100 text-rose-800 border-rose-200'
    : sev.includes('high') ? 'bg-orange-100 text-orange-800 border-orange-200'
    : sev.includes('moderate') ? 'bg-amber-100 text-amber-800 border-amber-200'
    : 'bg-emerald-100 text-emerald-800 border-emerald-200';

  const downloadUrl = `${API_BASE_URL}/download-report?file_path=${encodeURIComponent(reportPath)}`;

  return (
    <div className="mt-3 rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">Eye Care AI Diagnosis Report</p>
            <p className="text-xs text-slate-500">Professional clinical triage summary</p>
          </div>
        </div>
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${sevClass}`}>{severity}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
          <p className="text-slate-500">Condition</p>
          <p className="font-medium text-slate-800">{condition}</p>
        </div>
        <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
          <p className="text-slate-500">Format</p>
          <p className="font-medium text-slate-800">PDF Report</p>
        </div>
      </div>
      <a
        href={downloadUrl}
        target="_blank"
        rel="noreferrer"
        className="mt-3 inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
      >
        <Download className="h-3.5 w-3.5" /> Download Report
      </a>
    </div>
  );
}

function MessageContent({ content, isUser, meta }) {
  const lines = String(content || '').split('\n');
  const blocks = [];
  let listItems = [];

  const flushList = (key) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${key}`} className="my-1 ml-4 list-disc space-y-1">
        {listItems.map((li, i) => (
          <li key={i} dangerouslySetInnerHTML={{ __html: renderInline(li) }} />
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((line, idx) => {
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet) {
      listItems.push(bullet[1]);
      return;
    }
    flushList(idx);
    if (line.trim() === '') {
      blocks.push(<div key={`br-${idx}`} className="h-2" />);
    } else {
      blocks.push(
        <p
          key={`p-${idx}`}
          className="leading-6"
          dangerouslySetInnerHTML={{ __html: renderInline(line) }}
        />,
      );
    }
  });
  flushList('end');

  const reportPath = meta?.reportPdfPath || (String(content || '').match(/(\/[^\s]*reports\/[^\s]*\.pdf|[A-Za-z]:\\[^\s]*reports\/[^\s]*\.pdf)/i)?.[1]);

  return (
    <div className="text-sm">
      {blocks}
      {!isUser && reportPath && <ReportCard reportPath={reportPath} content={content} />}
    </div>
  );
}

export default function ChatMessage({ role, content, createdAt, meta }) {
  const isUser = role === 'user';
  const time = createdAt ? new Date(createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <div className={`mb-4 flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className={`flex max-w-[88%] gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
        <div
          className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-2xl ${
            isUser ? 'bg-slate-100 text-slate-700' : 'bg-teal-100 text-teal-800'
          }`}
          aria-hidden="true"
        >
          {isUser ? <UserRound className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
        </div>

        <div
          className={`rounded-3xl px-4 py-3 shadow-sm ${
            isUser
              ? 'bg-teal-700 text-white'
              : 'border border-slate-200 bg-white text-slate-800'
          }`}
        >
          <MessageContent content={content} isUser={isUser} meta={meta} />
          {time && <p className={`mt-1 text-[11px] ${isUser ? 'text-teal-100/90' : 'text-slate-400'}`}>{time}</p>}
        </div>
      </div>
    </div>
  );
}
