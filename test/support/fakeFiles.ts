/** The phone's files, kept in a Map: what the app uses of expo-file-system. */
export const files = new Map<string, string>();

const join = (parts: (string | { uri: string })[]) => parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
const missing = (uri: string) => new Error(`No such file: ${uri}`);

export class File {
  uri: string;
  constructor(...parts: (string | { uri: string })[]) { this.uri = join(parts); }
  get name() { return this.uri.split('/').at(-1)!; }
  get exists() { return files.has(this.uri); }
  create() { files.set(this.uri, ''); }
  async write(s: string) { await null; files.set(this.uri, s); }
  delete() { if (!files.delete(this.uri)) throw missing(this.uri); }
  async move(to: File) {
    const s = files.get(this.uri);
    if (s === undefined) throw missing(this.uri);
    await null;
    files.delete(this.uri);
    files.set(to.uri, s);
    this.uri = to.uri;
  }
}

/** A folder is there as long as something is in it, or it was made. */
export class Directory {
  uri: string;
  constructor(...parts: (string | { uri: string })[]) { this.uri = join(parts); }
  get exists() { return [...files.keys()].some((f) => f.startsWith(`${this.uri}/`)); }
  create() { files.set(`${this.uri}/.`, ''); }
  delete() { if (!this.exists) throw missing(this.uri); for (const f of [...files.keys()]) if (f.startsWith(`${this.uri}/`)) files.delete(f); }
}

export const Paths = { document: 'file:///documents', cache: 'file:///cache' };
