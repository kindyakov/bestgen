import { fileURLToPath } from "node:url";
import openapiTS, { astToString, type OpenAPI3 } from "openapi-typescript";
import { api } from "./api";

const response = await api.request("/openapi.json");
const document = (await response.json()) as OpenAPI3;
const target = fileURLToPath(
  new URL("../../studio/src/shared/api/schema.generated.ts", import.meta.url),
);
await Bun.write(target, astToString(await openapiTS(document)));
const format = Bun.spawnSync([process.execPath, "fmt", target], {
  stdout: "inherit",
  stderr: "inherit",
});
process.exitCode = format.exitCode;
