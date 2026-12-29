// JSON encoding keeps registry-controlled messages on a single log line.
export const logFailure = (context: string, error: unknown, secret?: string): void => {
  const { code, message } = error instanceof Error ? (error as NodeJS.ErrnoException) : { message: String(error) };
  const line = `${context}: ${code ?? 'ERROR'} ${JSON.stringify(message)}`;
  console.error(secret ? line.replaceAll(secret, '[redacted]') : line);
};
