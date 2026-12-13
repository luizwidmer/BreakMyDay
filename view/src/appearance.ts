import { applyDocumentTheme, applyHostStyleVariables, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";

export function viewHeight({ displayMode, containerDimensions: bounds }: McpUiHostContext): string {
  if (displayMode === "fullscreen" || (bounds && "height" in bounds)) return "100dvh";
  // Give auto-sizing inline hosts a useful initial height even when the iframe starts small.
  const preferred = "max(650px, 100dvh)";
  return bounds?.maxHeight ? `min(${bounds.maxHeight}px, ${preferred})` : preferred;
}

export function applyHostAppearance(context: McpUiHostContext): void {
  if (context.theme) applyDocumentTheme(context.theme);
  if (context.styles?.variables) applyHostStyleVariables(context.styles.variables);
  document.documentElement.style.setProperty("--view-height", viewHeight(context));
}
