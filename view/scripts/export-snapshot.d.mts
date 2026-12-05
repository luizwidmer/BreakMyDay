export type GraphInput = Record<string, unknown> & {
  task_id: string;
  nodes: unknown[];
  edges: unknown[];
};

export declare function validateGraph(value: unknown, expectedKind: 'exploration' | 'coverage'): GraphInput;
export declare function buildSnapshotHtml(template: string, explorationInput: unknown, coverageInput: unknown, options?: { editablePreview?: boolean }): string;
export declare function buildDashboardHtml(template: string): string;
