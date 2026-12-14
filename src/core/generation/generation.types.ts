export interface GenerationPlan {
  id: string;
  datasetId: string;
  tasks: { recordId: string; templateId: string; revision: number }[];
}
