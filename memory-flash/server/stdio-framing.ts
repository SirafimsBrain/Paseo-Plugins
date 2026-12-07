/**
 * Newline framing for the stdio MCP transport (0.18.2).
 *
 * Both stdio paths — the serving server and the "Paseo is down" gate — read
 * newline-delimited JSON from stdin, and both used to accumulate an unbounded
 * `buffer` string while waiting for that newline. A client that opened the
 * server and then wrote a long run of characters without a `\n` (a truncated
 * request, a binary stream, a broken harness) made the process grow without
 * limit until the daemon reclaimed it.
 *
 * The reader keeps the same framing semantics — one line per message, empty
 * lines ignored — and bounds the pending line: past {@link MAX_LINE_LENGTH}
 * characters the rest of that line is dropped and reported once, so the
 * process stays healthy and the client gets a protocol error for the message it
 * could not send.
 */

/**
 * Longest request line accepted (characters, i.e. UTF-16 code units).
 *
 * Generous for a real tool call — a `memory_save` body of several megabytes is
 * far beyond anything an agent sends — and small enough that a runaway line
 * cannot exhaust the daemon's memory.
 */
export const MAX_LINE_LENGTH = 8 * 1024 * 1024;

export interface LineReaderOptions {
  /** Called once per non-empty line, without its newline. */
  onLine: (line: string) => void;
  /**
   * Called once when a line exceeds `maxLineLength`; the rest of that line is
   * discarded and the next line is read normally.
   */
  onOverflow?: (length: number) => void;
  /** Override for tests; defaults to {@link MAX_LINE_LENGTH}. */
  maxLineLength?: number;
}

export interface LineReader {
  /** Feeds one decoded chunk from stdin. */
  push(chunk: string): void;
}

export function createLineReader(options: LineReaderOptions): LineReader {
  const max = options.maxLineLength ?? MAX_LINE_LENGTH;
  let buffer = "";
  /** True while the tail of an over-long line is being dropped. */
  let discarding = false;

  return {
    push(chunk: string): void {
      if (discarding) {
        const newline = chunk.indexOf("\n");
        if (newline < 0) return; // still inside the dropped line
        discarding = false;
        chunk = chunk.slice(newline + 1);
      }

      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line.length > 0) options.onLine(line);
        newline = buffer.indexOf("\n");
      }

      if (buffer.length > max) {
        // Report and drop: the tail of this line is unknowable, and keeping it
        // is exactly the unbounded growth this module exists to prevent.
        options.onOverflow?.(buffer.length);
        buffer = "";
        discarding = true;
      }
    },
  };
}
