import { useState } from "react";
import type { AttachmentInfo } from "../../../types/replies";
import { RichText } from "./RichText";

/** An email's own words, with the whole email and its formatted version on request. */
export function EmailContent({
  text,
  fullText,
  html,
}: {
  text: string;
  fullText?: string | null;
  html?: string | null;
}) {
  const [full, setFull] = useState(false);
  const [formatted, setFormatted] = useState(false);
  const shown = full && fullText ? fullText : text;

  return (
    <>
      <div className="mt-1.5">
        {shown?.trim() ? <RichText text={shown} /> : <p className="text-[13px] text-muted-foreground">(No text)</p>}
      </div>
      {fullText && fullText !== text ? (
        <button type="button" className="mt-1 text-[12px] font-semibold text-primary" onClick={() => setFull((v) => !v)}>
          {full ? "Show customer words" : "Show full email"}
        </button>
      ) : null}
      {html ? (
        <div className="mt-2">
          <button type="button" className="text-[12px] font-semibold text-primary" onClick={() => setFormatted((v) => !v)}>
            {formatted ? "Hide formatted email" : "Show formatted email"}
          </button>
          {formatted ? (
            <iframe
              title="Formatted email"
              sandbox=""
              srcDoc={html}
              className="mt-2 h-48 w-full rounded border border-border bg-white"
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function fileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Received files. Without `onOpen` they are listed only. */
export function EmailAttachments({
  files,
  onOpen,
}: {
  files?: AttachmentInfo[] | null;
  onOpen?: (file: AttachmentInfo) => void;
}) {
  if (!files?.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {files.map((file) => (
        <li key={file.id} className="rounded border border-border bg-card px-2 py-0.5 text-[11px]">
          {file.status === "refused" ? (
            <span>
              {file.file_name} — {file.refused_reason || "Refused"}
            </span>
          ) : onOpen ? (
            <button type="button" className="font-medium text-primary" onClick={() => onOpen(file)}>
              {file.file_name}
            </button>
          ) : (
            <span className="font-medium text-foreground">{file.file_name}</span>
          )}
          {fileSize(file.size) ? <span className="ml-1 text-muted-foreground">{fileSize(file.size)}</span> : null}
          {file.status === "not_scanned" ? (
            <span className="ml-1 text-muted-foreground">not scanned for viruses</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
