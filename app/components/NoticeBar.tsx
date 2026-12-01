"use client";

import type { Notice } from "./client";

export default function NoticeBar({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  if (!notice) return null;
  return (
    <div className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
      <span>{notice.text}</span>
      <button type="button" onClick={onClose} aria-label="Fechar">×</button>
    </div>
  );
}
