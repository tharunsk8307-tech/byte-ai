import React, { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';
import type { HLJSApi } from 'highlight.js';

let hljsPromise: Promise<HLJSApi> | null = null;

function loadHljs(): Promise<HLJSApi> {
  if (!hljsPromise) {
    hljsPromise = Promise.all([
      import('highlight.js/lib/core'),
      import('highlight.js/lib/languages/javascript'),
      import('highlight.js/lib/languages/typescript'),
      import('highlight.js/lib/languages/python'),
      import('highlight.js/lib/languages/bash'),
      import('highlight.js/lib/languages/json'),
      import('highlight.js/lib/languages/sql'),
      import('highlight.js/lib/languages/css'),
      import('highlight.js/lib/languages/xml'),
      import('highlight.js/lib/languages/java'),
      import('highlight.js/lib/languages/kotlin'),
      import('highlight.js/lib/languages/go'),
      import('highlight.js/lib/languages/rust'),
      import('highlight.js/lib/languages/c'),
      import('highlight.js/lib/languages/cpp'),
      import('highlight.js/lib/languages/yaml'),
      import('highlight.js/lib/languages/markdown'),
      import('highlight.js/lib/languages/php'),
      import('highlight.js/lib/languages/ruby'),
      import('highlight.js/lib/languages/swift'),
      import('highlight.js/lib/languages/csharp'),
    ]).then(
      ([
        coreMod,
        js,
        ts,
        py,
        sh,
        json,
        sql,
        css,
        xml,
        java,
        kotlin,
        go,
        rust,
        c,
        cpp,
        yaml,
        md,
        php,
        ruby,
        swift,
        csharp,
      ]) => {
        const core = coreMod.default;
        core.registerLanguage('javascript', js.default);
        core.registerLanguage('js', js.default);
        core.registerLanguage('jsx', js.default);
        core.registerLanguage('typescript', ts.default);
        core.registerLanguage('ts', ts.default);
        core.registerLanguage('tsx', ts.default);
        core.registerLanguage('python', py.default);
        core.registerLanguage('py', py.default);
        core.registerLanguage('bash', sh.default);
        core.registerLanguage('sh', sh.default);
        core.registerLanguage('shell', sh.default);
        core.registerLanguage('json', json.default);
        core.registerLanguage('sql', sql.default);
        core.registerLanguage('css', css.default);
        core.registerLanguage('xml', xml.default);
        core.registerLanguage('html', xml.default);
        core.registerLanguage('java', java.default);
        core.registerLanguage('kotlin', kotlin.default);
        core.registerLanguage('go', go.default);
        core.registerLanguage('rust', rust.default);
        core.registerLanguage('c', c.default);
        core.registerLanguage('cpp', cpp.default);
        core.registerLanguage('yaml', yaml.default);
        core.registerLanguage('yml', yaml.default);
        core.registerLanguage('markdown', md.default);
        core.registerLanguage('md', md.default);
        core.registerLanguage('php', php.default);
        core.registerLanguage('ruby', ruby.default);
        core.registerLanguage('swift', swift.default);
        core.registerLanguage('csharp', csharp.default);
        core.registerLanguage('cs', csharp.default);
        return core;
      },
    );
  }
  return hljsPromise;
}

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  if (href.startsWith('#')) return true;
  try {
    const parsed = new URL(href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function CodeBlock({
  language,
  value,
  isStreaming = false,
}: {
  language: string;
  value: string;
  isStreaming?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [highlighted, setHighlighted] = useState('');

  useEffect(() => {
    if (isStreaming || !value) {
      setHighlighted('');
      return;
    }
    let cancelled = false;
    loadHljs()
      .then((hljs) => {
        if (cancelled) return;
        const lang = language.toLowerCase();
        try {
          if (lang && hljs.getLanguage(lang)) {
            setHighlighted(hljs.highlight(value, { language: lang }).value);
          } else {
            setHighlighted(hljs.highlightAuto(value).value);
          }
        } catch {
          setHighlighted('');
        }
      })
      .catch(() => {
        // Fallback to plain monospace code
      });
    return () => {
      cancelled = true;
    };
  }, [language, value, isStreaming]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-3 w-full min-w-0 max-w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100/90 dark:border-white/[0.07] dark:bg-[#0E0C18]">
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-slate-200 px-3 py-1.5 text-xs text-slate-500 dark:border-white/[0.07] dark:text-slate-400">
        <span className="min-w-0 truncate font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="w-full max-w-full overflow-x-auto p-3 text-[12.5px] leading-relaxed sm:p-3.5 sm:text-[13px]">
        {highlighted ? (
          <code
            className="hljs font-mono"
            dangerouslySetInnerHTML={{ __html: highlighted }}
          />
        ) : (
          <code className="font-mono text-slate-800 dark:text-slate-200">{value}</code>
        )}
      </pre>
    </div>
  );
}

export function MarkdownRenderer({
  content,
  isStreaming = false,
}: {
  content: string;
  isStreaming?: boolean;
}) {
  return (
    <div className="byte-prose min-w-0 max-w-full text-slate-800 dark:text-slate-200">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children }) {
            const match = /language-([\w-]+)/.exec(className || '');
            const text = String(children).replace(/\n$/, '');
            if (match || text.includes('\n')) {
              return (
                <CodeBlock
                  language={match?.[1] ?? 'text'}
                  value={text}
                  isStreaming={isStreaming}
                />
              );
            }
            return (
              <code className="rounded bg-slate-200/75 px-1.5 py-0.5 font-mono text-[0.85em] text-indigo-700 [overflow-wrap:anywhere] dark:bg-slate-800/80 dark:text-cyan-300">
                {children}
              </code>
            );
          },
          a({ href, children }) {
            if (!isSafeHref(href)) {
              return <span>{children}</span>;
            }
            const isInternal = href?.startsWith('#');
            return (
              <a
                href={href}
                target={isInternal ? undefined : '_blank'}
                rel={isInternal ? undefined : 'noopener noreferrer'}
                className="font-medium text-indigo-600 underline decoration-indigo-300 underline-offset-2 [overflow-wrap:anywhere] hover:text-indigo-700 dark:text-[#A78BFA] dark:decoration-cyan-700 dark:hover:text-cyan-300"
              >
                {children}
              </a>
            );
          },
          table({ children }) {
            return (
              <div className="my-3 w-full min-w-0 max-w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-white/[0.07]">
                <table className="w-full border-collapse text-left text-sm">{children}</table>
              </div>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
