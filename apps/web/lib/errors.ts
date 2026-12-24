export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Record<string, string[]> = {},
    public details: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** True when the answer never came. The request may still have reached the server. */
export const isUnreachable = (error: unknown) => error instanceof ApiError && error.code === "offline";
