/** Chunk long text for messenger limits (conservative defaults). */
export function chunkText(s: string, max: number): string[] {
  if (s.length <= max) return [s];
  const chunks: string[] = [];
  for (let i = 0; i < s.length; i += max) {
    chunks.push(s.slice(i, i + max));
  }
  return chunks;
}
