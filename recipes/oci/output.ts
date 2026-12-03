/**
 * Cleanup of engine and Compose output for logs and error messages. Internal to the
 * container recipes.
 */

const ANSI_CODES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')
/** Compose progress lines, e.g. `Container app-web-run-1a2b Created`. */
const PROGRESS_LINE = /^(Container|Network|Volume|Image) \S+ \S+$/
const FAILURE_LINES = 20

/** Removes ANSI codes and the banner `podman compose` prints before running a provider. */
export function cleanOutput(output: string): string {
  return output
    .replaceAll(ANSI_CODES, '')
    .split('\n')
    .filter((line) => !line.includes('>>>>'))
    .join('\n')
    .trim()
}

/**
 * What a failed command printed, stdout then stderr, without Compose progress lines:
 * one-off commands such as migrations often report their error on stdout. A long
 * output keeps its first and last lines.
 */
export function failureOutput(error: unknown): string {
  const { stdout, stderr } = error as { stdout?: unknown; stderr?: unknown }
  const lines = [stdout, stderr]
    .map((stream) => cleanOutput(typeof stream === 'string' ? stream : ''))
    .join('\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() && !PROGRESS_LINE.test(line.trim()))
  if (lines.length <= FAILURE_LINES) return lines.join('\n')
  // Keep both ends: some tools (npm) print the cause first and their usage last.
  return [...lines.slice(0, 8), '...', ...lines.slice(-(FAILURE_LINES - 8))].join('\n')
}

/** Exit code of a failed subprocess, when known. */
export function exitCodeOf(error: unknown): number | undefined {
  const code = (error as { exitCode?: unknown })?.exitCode
  return typeof code === 'number' ? code : undefined
}
