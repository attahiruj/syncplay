import { createHash } from "crypto";
import fs from "fs";

export async function fingerprintFile(
  filePath: string,
  durationMs: number
): Promise<string> {
  const stat = fs.statSync(filePath);
  const h = createHash("sha1");
  h.update(String(stat.size));
  h.update("|");
  h.update(String(durationMs));
  h.update("|");
  h.update(filePath.split(/[\\/]/).pop() || "");
  return h.digest("hex").slice(0, 16);
}
