import { z } from "../../shared/schema";
import { bindingSchema } from "../bindings/binding.schema";
export const templateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  nodeId: z.string().min(1),
  schemaVersion: z.literal(1),
  revision: z.number().int().positive(),
  bindings: z.array(bindingSchema),
  exportTargetKeys: z.array(z.string()),
});
export type Template = z.infer<typeof templateSchema>;
