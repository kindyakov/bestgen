import { AsyncLocalStorage } from "node:async_hooks";
import pino from "pino";

const requestContext = new AsyncLocalStorage<string>();
const level =
  process.env.BESTGEN_LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info");
const file = process.env.BESTGEN_LOG_FILE;

const root = pino(
  {
    level,
    base: { service: "bestgen", pid: process.pid },
    timestamp: pino.stdTimeFunctions.isoTime,
    mixin() {
      const requestId = requestContext.getStore();
      return requestId ? { requestId } : {};
    },
  },
  file ? pino.destination({ dest: file, mkdir: true, sync: true }) : process.stdout,
);

export function logger(component: string) {
  return root.child({ component });
}

export function withRequestId<T>(requestId: string, operation: () => T): T {
  return requestContext.run(requestId, operation);
}

// Error messages and stacks from providers or child processes can contain project data.
export function errorKind(error: unknown) {
  return error instanceof Error ? error.constructor.name : typeof error;
}
