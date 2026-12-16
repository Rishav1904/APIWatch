import React from "react";
import { renderSafeMarkdown } from "../utils/formatters.js";

export function MarkdownRenderer({ content, className = "" }) {
  const html = renderSafeMarkdown(content);
  return (
    <div
      className={`prose prose-sm dark:prose-invert max-w-none break-words [&_pre]:bg-slate-950 [&_pre]:text-slate-100 [&_pre]:p-3 [&_pre]:rounded-lg [&_code]:text-indigo-500 dark:[&_code]:text-indigo-400 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h1]:text-lg [&_h2]:text-base [&_h3]:text-sm [&_h1,_h2,_h3]:font-semibold [&_h1,_h2,_h3]:mt-3 [&_p]:my-1.5 ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
