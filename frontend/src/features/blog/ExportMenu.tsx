import { useState } from "react";
import { Archive, ClipboardCopy, ClipboardType, Code, Download, FileText, FileType, Printer } from "lucide-react";
import { Menu } from "@/components/ui/Menu";
import { api } from "@/lib/api/blogs";
import { errorMessage } from "@/lib/api/client";
import type { Blog, ExportFormat } from "@/lib/api/types";
import { toast } from "@/lib/toast";
import { copyRichText, copyText } from "./copy";

export function ExportMenu({ blog }: { blog: Blog }) {
  const [busy, setBusy] = useState(false);

  async function download(format: ExportFormat) {
    setBusy(true);
    try {
      const { blob, filename } = await api.export(blog.id, format, blog.seo?.slug || "blog");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      // Safari reads the blob after the click handler returns.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast(`Downloaded ${filename}`, "success");
    } catch (error) {
      toast(errorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  }

  const icon = "size-4 shrink-0 text-lead";
  return (
    <Menu
      label="Export"
      busy={busy}
      icon={<Download aria-hidden className="size-4" />}
      items={[
        { label: "Markdown", detail: "Text only, images as links", icon: <FileText aria-hidden className={icon} />, onSelect: () => void download("md") },
        { label: "HTML", detail: "One file for the web", icon: <Code aria-hidden className={icon} />, onSelect: () => void download("html") },
        { label: "Word", detail: "For review in documents", icon: <FileType aria-hidden className={icon} />, onSelect: () => void download("docx") },
        { label: "ZIP", detail: "Markdown with its images", icon: <Archive aria-hidden className={icon} />, onSelect: () => void download("zip") },
        { label: "Print or save as PDF", icon: <Printer aria-hidden className={icon} />, onSelect: () => setTimeout(() => window.print(), 150) },
        { label: "Copy Markdown", icon: <ClipboardCopy aria-hidden className={icon} />, onSelect: () => void copyText(blog.markdown, "Markdown copied") },
        { label: "Copy rich text", icon: <ClipboardType aria-hidden className={icon} />, onSelect: () => void copyRichText(blog.title, blog.markdown) },
      ]}
    />
  );
}
