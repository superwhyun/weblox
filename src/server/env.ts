/** Reads secrets from `.env`, which git ignores. Variables that are already set win. */
try {
  process.loadEnvFile();
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") { throw error; }
}
