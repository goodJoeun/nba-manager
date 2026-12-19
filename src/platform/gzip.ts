// 세이브 묶기 (RELEASE_PLAN.md 5.3절): 큰 값을 JSON으로 펴서 gzip으로 묶는다. 100시즌 세이브가 4.0MB에서 0.9MB로 준다.
// 브라우저·앱(WebView)·Electron의 CompressionStream을 쓴다. 없는 곳에서는 묶지 않는다 (packJson이 null을 돌려준다)
export const canGzip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<ArrayBuffer> {
  return new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer();
}

// 값을 묶는다. 묶을 수 없으면 null
export async function packJson(value: unknown): Promise<ArrayBuffer | null> {
  if (!canGzip()) return null;
  return through(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream('gzip'));
}

// 묶은 것을 풀어 값으로
export async function unpackJson<T>(data: ArrayBuffer): Promise<T> {
  const raw = await through(new Uint8Array(data), new DecompressionStream('gzip'));
  return JSON.parse(new TextDecoder().decode(raw)) as T;
}
