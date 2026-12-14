import { z } from "zod";
// Figma sandbox and the offline iframe prohibit dynamic code generation.
z.config({ jitless: true });
export { z };
