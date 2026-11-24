export const logger = {
  info: (...args: unknown[]) => console.info("[OrbBloop]", ...args),
  warn: (...args: unknown[]) => console.warn("[OrbBloop]", ...args),
  error: (...args: unknown[]) => console.error("[OrbBloop]", ...args),
  debug: (...args: unknown[]) => {
    if (process.env.NODE_ENV !== "production") {
      console.debug("[OrbBloop]", ...args);
    }
  },
};
