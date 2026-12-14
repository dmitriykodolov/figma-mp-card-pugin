import type { Dataset } from "../../src/core/data/data.types";
export const data: Dataset = {
  id: "dataset",
  name: "Example",
  fields: [{ key: "title", label: "Title", type: "string", required: true }],
  records: [
    {
      id: "0001",
      attributes: { title: "Первый", count: 0, enabled: false, empty: "" },
      assets: {},
    },
    { id: "0002", attributes: { title: "Второй" }, assets: {} },
  ],
};
