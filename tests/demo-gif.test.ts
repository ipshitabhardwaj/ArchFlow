import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";

// The browser part of scripts/demo-gif.mjs needs Chrome; the encoder does not, so it is tested here.
const script = "../scripts/demo-gif.mjs";
const { encodeGif } = (await import(/* @vite-ignore */ script)) as {
  encodeGif: (frames: { png: Buffer; delay: number }[]) => Buffer;
};

function solid(rgb: [number, number, number]): Buffer {
  const png = new PNG({ width: 64, height: 36 });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = rgb[0];
    png.data[i + 1] = rgb[1];
    png.data[i + 2] = rgb[2];
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

describe("demo GIF encoder", () => {
  it("writes a valid GIF with one image per frame", () => {
    const bytes = encodeGif([
      { png: solid([10, 10, 10]), delay: 500 },
      { png: solid([20, 200, 120]), delay: 700 },
    ]);
    expect(bytes.subarray(0, 6).toString("latin1")).toBe("GIF89a");
    expect(bytes.readUInt16LE(6)).toBe(64);
    expect(bytes.readUInt16LE(8)).toBe(36);
    let images = 0;
    for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0x2c) images++;
    expect(images).toBeGreaterThanOrEqual(2);
  });

  it("keeps the recorder's contract: dark theme, real run, results tabs", () => {
    const text = readFileSync("scripts/demo-gif.mjs", "utf8");
    expect(text).toContain('localStorage.setItem("archflow.theme", "dark")');
    expect(text).toContain('name: "Run", exact: true');
    for (const tab of ["Stations", "Trace", "Overview"])
      expect(text).toContain(`"${tab}"`);
    expect(text).toContain("docs/assets/demo.gif");
  });
});
