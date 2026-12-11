import JSZip from 'jszip';
import type { GenerationResult } from './generate';

export async function buildZip(gen: GenerationResult): Promise<Blob> {
  const zip = new JSZip();
  const root = zip.folder(gen.resolved.names.base)!;
  for (const a of gen.artifacts) root.file(a.path, a.content);
  const preserved = gen.resolved.project.preserved ?? [];
  preserved.forEach((p, i) => root.file(`preserved/${String(i + 1).padStart(2, '0')}-${p.label.replace(/[^A-Za-z0-9._-]+/g, '_')}.json`, JSON.stringify(p.value, null, 2) + '\n'));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
