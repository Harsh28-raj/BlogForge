import { toast } from "@/lib/toast";

export async function copyText(text: string, message = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast(message, "success");
  } catch {
    toast("The browser blocked copying. Select the text and copy it yourself.", "error");
  }
}

/** Copies the rendered article, so pasting into a CMS or a document keeps headings, links and images. */
export async function copyRichText(title: string, markdown: string) {
  const source = document.querySelector("[data-article] .article");
  if (!source) return;
  const clone = source.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("[class], [tabindex], [id], [loading], [decoding]").forEach((el) => {
    for (const name of ["class", "tabindex", "id", "loading", "decoding"]) el.removeAttribute(name);
  });
  const heading = document.createElement("h1");
  heading.textContent = title;
  const html = heading.outerHTML + clone.innerHTML;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([markdown], { type: "text/plain" }) }),
    ]);
    toast("Rich text copied", "success");
  } catch {
    toast("This browser cannot copy rich text. Download the HTML file instead.", "error");
  }
}
