/**
 * The bytes of a file in the library. With the web view's own fetch, like every other request:
 * the http plugin only reaches addresses written in the app's permissions, and the library can be
 * anywhere. no-store: the copy cached by an <img> has no CORS headers and would be refused.
 */
export async function download(url: string): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`Could not download the file (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}
