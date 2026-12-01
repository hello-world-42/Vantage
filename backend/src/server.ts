import { fileURLToPath } from "node:url";
import { env } from "./config/env.js";
import { createApp } from "./app.js";

const frontendDirectory = env.NODE_ENV === "production"
  ? fileURLToPath(new URL("../../frontend/dist/", import.meta.url))
  : undefined;

createApp({ frontendDirectory }).listen(env.PORT, () => {
  console.log(`Vantage backend listening on http://localhost:${env.PORT}`);
});
