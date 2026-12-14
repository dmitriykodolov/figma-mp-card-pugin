import { z } from "../../shared/schema";
export const bindingSchema = z
  .object({
    id: z.string().min(1),
    targetKey: z.string().min(1),
    type: z.enum([
      "TEXT",
      "IMAGE",
      "COLOR",
      "VISIBILITY",
      "WIDTH",
      "HEIGHT",
      "POSITION_X",
      "POSITION_Y",
      "OPACITY",
    ]),
    source: z.string().regex(/^(attributes|assets)\.[^.\u0000-\u001f]+$/),
    required: z.boolean(),
    format: z.string().optional(),
    imageMode: z.enum(["KEEP", "FILL", "FIT", "CROP"]).optional(),
    imageTarget: z.enum(["FILL_SLOT", "GRAPHIC_CONTAINER"]).optional(),
    paintIndex: z.number().int().nonnegative().optional(),
  })
  .superRefine((binding, ctx) => {
    const [scope, key] = binding.source.split(".");
    if (["__proto__", "prototype", "constructor"].includes(key))
      ctx.addIssue({ code: "custom", message: "Зарезервированный ключ поля" });
    if ((binding.type === "IMAGE") !== (scope === "assets"))
      ctx.addIssue({
        code: "custom",
        message: "IMAGE требует assets, остальные свойства требуют attributes",
      });
    if (binding.format && /[{}]/.test(binding.format.split("{value}").join("")))
      ctx.addIssue({
        code: "custom",
        message: "Формат поддерживает только {value}",
      });
  });
export type Binding = z.infer<typeof bindingSchema>;
