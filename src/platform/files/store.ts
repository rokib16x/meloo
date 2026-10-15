import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Where the bytes of attachments live. The database holds only the index, so swapping this for object storage (S3 and the like) changes nothing else. */
export interface FileStore {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

/** Plain files on disk under MELOO_FILES_DIR (default ./.data/files). Keys are generated here, never taken from users. */
export class DiskStore implements FileStore {
  constructor(private readonly root: string) {}
  private resolve(key: string): string {
    const p = path.resolve(this.root, key);
    // Belt and braces: a key can never reach outside the folder.
    if (!p.startsWith(path.resolve(this.root) + path.sep)) throw new Error("Bad storage key.");
    return p;
  }
  async put(key: string, data: Buffer): Promise<void> {
    const p = this.resolve(key);
    await mkdir(path.dirname(p), { recursive: true });
    await writeFile(p, data, { flag: "wx", mode: 0o600 });
  }
  get(key: string): Promise<Buffer> {
    return readFile(this.resolve(key));
  }
  async remove(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }
}

let current: FileStore | undefined;
export const fileStore = (): FileStore => (current ??= new DiskStore(process.env.MELOO_FILES_DIR ?? path.resolve(process.cwd(), ".data/files")));
/** For tests. */
export const useFileStore = (s: FileStore | undefined): void => { current = s; };
