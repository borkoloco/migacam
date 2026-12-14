const ts = () => Temporal.Now.plainDateTimeISO().toString().slice(0, 19).replace("T", " ");

export const log = {
  info: (...args: unknown[]) => console.log(ts(), "INFO", ...args),
  warn: (...args: unknown[]) => console.warn(ts(), "WARN", ...args),
  error: (...args: unknown[]) => console.error(ts(), "ERROR", ...args),
};

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
