export class ToolRateLimitError extends Error {
  constructor() {
    super("PolyMesh MCP rate limit reached. Wait briefly before retrying.");
    this.name = "ToolRateLimitError";
  }
}

export class SlidingWindowRateLimiter {
  private readonly timestamps: number[] = [];

  constructor(
    private readonly maximumCalls: number,
    private readonly windowMilliseconds: number,
  ) {}

  consume(now = Date.now()): void {
    while (this.timestamps.length && now - this.timestamps[0] >= this.windowMilliseconds) {
      this.timestamps.shift();
    }

    if (this.timestamps.length >= this.maximumCalls) throw new ToolRateLimitError();
    this.timestamps.push(now);
  }
}
