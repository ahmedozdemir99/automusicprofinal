const INACTIVITY_TIMEOUT_MS = 30_000;

export async function downloadAudio(url: string, onProgress: (percent: number) => void): Promise<Blob> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const resetTimeout = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => controller.abort(), INACTIVITY_TIMEOUT_MS);
  };

  resetTimeout();
  try {
    const response = await fetch(url, { signal: controller.signal });
    const contentType = response.headers.get('content-type') || 'audio/mpeg';
    if (!response.ok || response.status === 206 || !response.body ||
        /^(text\/|application\/(json|xml|xhtml|problem\+json))/i.test(contentType)) {
      await response.body?.cancel();
      throw new Error('Kaynak geçerli bir ses dosyası döndürmedi.');
    }

    const expectedBytes = Number(response.headers.get('content-length'));
    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let receivedBytes = 0;
    let lastProgress = -1;
    try {
      while (true) {
        resetTimeout();
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        receivedBytes += value.byteLength;
        if (expectedBytes > 0) {
          const progress = Math.min(98, Math.floor(receivedBytes * 100 / expectedBytes));
          if (progress !== lastProgress) {
            onProgress(progress);
            lastProgress = progress;
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (!receivedBytes) throw new Error('Kaynak boş bir ses dosyası döndürdü.');
    if (expectedBytes > 0 && !response.headers.has('content-encoding') && receivedBytes !== expectedBytes) {
      throw new Error('Ses dosyasının aktarımı tamamlanamadı.');
    }
    return new Blob(chunks, { type: contentType });
  } finally {
    clearTimeout(timeout);
  }
}
