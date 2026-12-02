// #35/AK2: tracks are identified by the SHA-256 of their contents (64 hex digits), as `crypto.sha256` in the Flutter
// app; Web Crypto in the browser and in the WebView of Tauri.

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}
