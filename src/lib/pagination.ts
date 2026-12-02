export async function collectPages<T>(load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, size = 200): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const result = await load(from, from + size - 1);
    if (result.error) throw result.error;
    if (!Array.isArray(result.data)) throw new Error("Risposta non disponibile");
    rows.push(...result.data);
    if (result.data.length < size) return rows;
  }
}
