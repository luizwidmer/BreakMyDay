import { App } from "@modelcontextprotocol/ext-apps";
import { applyHostAppearance } from "./appearance.ts";
import { parseKnowledgeResult, type KnowledgeEntry } from "./knowledge-data.ts";
import "./style.css";

const app = new App({ name: "BreakMyDay Knowledge", version: "0.7.28" },
  { availableDisplayModes: ["inline", "fullscreen"] });
const demo = new URLSearchParams(window.location.search).get("demo") === "1";
const connection = document.querySelector<HTMLElement>("#knowledge-connection")!;
const status = document.querySelector<HTMLElement>("#knowledge-status")!;
const list = document.querySelector<HTMLElement>("#knowledge-list")!;
const search = document.querySelector<HTMLInputElement>("#knowledge-search")!;
const form = document.querySelector<HTMLFormElement>("#knowledge-form")!;
const count = document.querySelector<HTMLElement>("#knowledge-count")!;
let closed = false;
let refreshTimer: number | undefined;

const demoEntries: KnowledgeEntry[] = [{ id: "1", version: 1, status: "active",
  kind: "mechanism", title: "Synthetic identity boundary example",
  summary: "A name-derived alias could select one backing object for two identities.",
  applicability: "Only when the same transform feeds selection and no later identity check exists.",
  falsifier: "The final read checks the exact tenant identity independently.",
  tags: ["tenant", "alias"], evidenceLevel: "hypothesis", sourceRef: "Synthetic demo entry",
  sourceTaskId: null }];

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  const response = await app.callServerTool({ name, arguments: args });
  if (response.isError) {
    const detail = response.content?.find(block => block.type === "text");
    throw new Error(detail?.type === "text" ? detail.text : "Knowledge request failed.");
  }
  return response;
}

function render(entries: KnowledgeEntry[]): void {
  list.replaceChildren();
  const filtered = search.value.trim().length > 0;
  status.textContent = `${entries.length} lesson${entries.length === 1 ? "" : "s"} ${filtered ? "matched" : "in the recent archive"}.`;
  count.textContent = `${entries.length} lesson${entries.length === 1 ? "" : "s"} shown`;
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.textContent = filtered ? "No lessons match your search." : "No lessons yet.";
    list.append(empty);
  }
  for (const entry of entries) {
    const card = document.createElement("article");
    card.className = "knowledge-card";
    const title = document.createElement("h3");
    title.textContent = entry.title;
    card.append(title);
    for (const [label, value] of [["Lesson", entry.summary], ["Applies", entry.applicability],
      ["Falsifier", entry.falsifier], ["Source", entry.sourceRef]] as const) {
      const line = document.createElement("p");
      const strong = document.createElement("strong");
      strong.textContent = `${label}: `;
      line.append(strong, value);
      card.append(line);
    }
    const meta = document.createElement("div");
    meta.className = "knowledge-card-meta";
    for (const value of [`#${entry.id}`, entry.kind.replaceAll("_", " "),
      entry.evidenceLevel.replaceAll("_", " "), entry.status, ...entry.tags]) {
      const chip = document.createElement("span");
      chip.textContent = value;
      meta.append(chip);
    }
    card.append(meta);
    if (!demo && entry.status === "active") {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary";
      button.textContent = "Supersede lesson";
      button.addEventListener("click", () => { void (async () => {
        button.disabled = true;
        try {
          await call("breakmyday_knowledge_supersede",
            { id: entry.id, expected_version: entry.version });
          await refresh();
        } catch (error) {
          status.textContent = error instanceof Error ? error.message : "Could not supersede lesson.";
          button.disabled = false;
        }
      })(); });
      card.append(button);
    }
    list.append(card);
  }
}

async function refresh(): Promise<void> {
  status.textContent = "Loading shared knowledge…";
  try {
    if (demo) { render(demoEntries.filter(row => !search.value.trim() ||
      JSON.stringify(row).toLowerCase().includes(search.value.trim().toLowerCase()))); return; }
    const query = search.value.trim();
    render(parseKnowledgeResult(await call(query ? "breakmyday_knowledge_search" :
      "breakmyday_knowledge_list", query ? { query, limit: 20 } : { limit: 100 })));
    connection.textContent = "Local library · live";
    connection.classList.remove("error");
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "Knowledge is unavailable.";
    connection.textContent = "Library disconnected";
    connection.classList.add("error");
  }
}

document.querySelector<HTMLButtonElement>("#knowledge-search-button")!.addEventListener("click", () => { void refresh(); });
document.querySelector<HTMLButtonElement>("#knowledge-refresh")!.addEventListener("click", () => { void refresh(); });
search.addEventListener("keydown", event => {
  if (event.key === "Enter") { event.preventDefault(); void refresh(); }
});
form.addEventListener("submit", event => { void (async () => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const data = new FormData(form);
  const tags = String(data.get("tags") ?? "").split(/[\s,]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
  if (tags.length < 1 || tags.length > 8) { status.textContent = "Enter 1–8 tags."; return; }
  const args: Record<string, unknown> = { kind: String(data.get("kind") ?? ""),
    evidence_level: String(data.get("evidence_level") ?? ""), title: String(data.get("title") ?? ""),
    summary: String(data.get("summary") ?? ""), applicability: String(data.get("applicability") ?? ""),
    falsifier: String(data.get("falsifier") ?? ""), tags, source_ref: String(data.get("source_ref") ?? ""),
    shareable: data.get("shareable") === "on" };
  const sha = String(data.get("source_sha256") ?? "").trim();
  if (sha) args.source_sha256 = sha;
  const submit = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
  submit.disabled = true;
  try {
    await call("breakmyday_knowledge_add", args);
    form.reset();
    search.value = "";
    await refresh();
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "Could not save lesson.";
  } finally { submit.disabled = false; }
})(); });

app.onhostcontextchanged = () => applyHostAppearance(app.getHostContext() ?? {});
app.ontoolresult = result => { try { render(parseKnowledgeResult(result)); } catch { /* other tool result */ } };
app.onteardown = async () => {
  closed = true;
  if (refreshTimer !== undefined) window.clearInterval(refreshTimer);
  return {};
};

if (demo) {
  connection.textContent = "Synthetic demo · read only";
  form.closest("details")!.hidden = true;
  render(demoEntries);
} else {
  void app.connect().then(() => {
    applyHostAppearance(app.getHostContext() ?? {});
    void refresh();
    refreshTimer = window.setInterval(() => { if (!closed && !document.hidden) void refresh(); }, 15000);
  }).catch(error => {
    connection.textContent = "Library disconnected";
    connection.classList.add("error");
    status.textContent = error instanceof Error ? error.message : "Could not connect to Codex.";
  });
}
