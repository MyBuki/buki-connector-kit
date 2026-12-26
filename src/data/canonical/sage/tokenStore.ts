
import {
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

export interface StoredSageTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

const TOKEN_PATH = path.join(
  process.cwd(),
  ".data",
  "sage-tokens.json",
);

export async function readSageTokens(): Promise<StoredSageTokens | null> {
  try {
    const text = await readFile(TOKEN_PATH, "utf8");
    const data = JSON.parse(text) as StoredSageTokens;

    if (
      typeof data.accessToken !== "string" ||
      typeof data.refreshToken !== "string" ||
      typeof data.expiresAt !== "number"
    ) {
      throw new Error("Sage token file has an invalid format");
    }

    return data;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }

    throw err;
  }
}

export async function writeSageTokens(
  tokens: StoredSageTokens,
): Promise<void> {
  await mkdir(path.dirname(TOKEN_PATH), { recursive: true });

  // Give every write a unique temporary filename.
  const tempPath = `${TOKEN_PATH}.${randomUUID()}.tmp`;

  try {
    await writeFile(
      tempPath,
      JSON.stringify(tokens, null, 2) + "\n",
      "utf8",
    );

    await rename(tempPath, TOKEN_PATH);
  } catch (error) {
    // Clean up the temporary file if the write or rename fails.
    await import("node:fs/promises").then(({ unlink }) =>
      unlink(tempPath).catch(() => {}),
    );

    throw error;
  }
}
