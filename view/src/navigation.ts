/** Moving focus never activates a view. Enter and Space use the native button click. */
export function nextTabIndex(key: string, current: number, count: number): number | null {
  switch (key) {
    case "ArrowLeft": return (current + count - 1) % count;
    case "ArrowRight": return (current + 1) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}

/** The compact picker and the tab strip share labels and activation handlers. */
export function setupNavigation(shell: HTMLElement) {
  const strip = shell.querySelector<HTMLElement>('[role="tablist"]')!;
  const tabs = Array.from(strip.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const picker = shell.querySelector<HTMLSelectElement>(".view-picker")!;
  const panels = shell.querySelectorAll<HTMLElement>('[role="tabpanel"]');

  for (const [index, tab] of tabs.entries()) {
    picker.add(new Option(tab.textContent!.trim(), tab.id));
    tab.addEventListener("keydown", event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const next = nextTabIndex(event.key, index, tabs.length);
      if (next === null) return;
      event.preventDefault();
      tabs[next].focus();
    });
  }
  picker.addEventListener("change", () => tabs[picker.selectedIndex].click());

  function setTabStop(current: Element) {
    for (const tab of tabs) tab.tabIndex = tab === current ? 0 : -1;
  }
  strip.addEventListener("focusin", event => setTabStop(event.target as Element));
  strip.addEventListener("focusout", event => {
    if (!(event.relatedTarget instanceof Node) || !strip.contains(event.relatedTarget)) {
      setTabStop(tabs[picker.selectedIndex]);
    }
  });

  return (view: string) => {
    const selected = tabs.find(tab => tab.id === `${view}-tab`)!;
    const panelId = selected.getAttribute("aria-controls");
    shell.dataset.view = view;
    picker.value = selected.id;
    setTabStop(selected);
    for (const tab of tabs) tab.setAttribute("aria-selected", String(tab === selected));
    for (const panel of panels) {
      const visible = panel.id === panelId;
      if (!visible && panel.contains(document.activeElement)) {
        // A link inside the old panel initiated the change. Keep focus in the app.
        (picker.getClientRects().length ? picker : selected).focus({ preventScroll: true });
      }
      panel.hidden = !visible;
      if (visible) panel.setAttribute("aria-labelledby", selected.id);
    }
  };
}
