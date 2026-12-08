// node scripts/pack.mjs: packs every text file of the site into site.packed; node unpack.mjs restores them.
import { brotliCompressSync, constants as Z } from "zlib";
import { execFileSync } from "child_process";
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from "fs";
import { compress } from "./codec.mjs";

const root = new URL("..", import.meta.url).pathname;
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter((f) => f && !/\.(png|jpe?g|gif|webp|mp4|webm|woff2?|pdf)$|^site\.(packed|slack.*\.txt)$|^unpack\.mjs$|^scripts\/codec\.mjs$/.test(f));
const archive = Buffer.concat(files.map((f) => {
  const body = readFileSync(root + f);
  return Buffer.concat([Buffer.from(`${f}\n${body.length}\n`), body]);
}));
const codec = readFileSync(root + "scripts/codec.mjs");
const inner = Buffer.concat([Buffer.from(`${codec.length}\n`), codec, Buffer.from(`${archive.length}\n`), compress(archive)]);
const bytes = brotliCompressSync(inner, { params: { [Z.BROTLI_PARAM_QUALITY]: 11, [Z.BROTLI_PARAM_SIZE_HINT]: inner.length } });

// Digits are code points in planes 3-13, 15 and 16, minus each plane's two noncharacters: no combining marks,
// nothing Unicode normalisation rewrites, and one code point (one character) per digit.
const BASE = 13n * 65534n;
let n = BigInt("0x01" + bytes.toString("hex"));
const digits = [];
for (; n; n /= BASE) {
  const d = Number(n % BASE), plane = 3 + Math.floor(d / 65534);
  digits.push((plane + (plane > 13)) * 65536 + (d % 65534));
}
writeFileSync(root + "site.packed", String.fromCodePoint(...digits.reverse()));
const unpacker = readFileSync(root + "unpack.mjs", "utf8");
console.log(`${files.length + 1} files, ${archive.length + codec.length} bytes -> site.packed ${digits.length} + unpack.mjs ${unpacker.length} = ${digits.length + unpacker.length} characters`);

// site.slack-N.txt: the same bytes as CJK + Hangul (15 bits per character), split into Slack messages. Slack's composer
// allows 12,000 characters per message, one per code point in any script. To unpack, save the parts in order into one file;
// other text in it is ignored.
const cjk = [];
for (let m = BigInt("0x01" + bytes.toString("hex")); m; m /= 32164n) {
  const d = Number(m % 32164n);
  cjk.push(d < 20992 ? 0x4e00 + d : 0xac00 + d - 20992);
}
const text = String.fromCharCode(...cjk.reverse()), head = `\`\`\`\n${unpacker}\`\`\`\n`, chunks = [];
for (let i = 0, room = 11900 - head.length; i < text.length; i += room, room = 11900) chunks.push(text.slice(i, i + room));
for (const f of readdirSync(root)) if (/^site\.slack.*\.txt$/.test(f)) unlinkSync(root + f);
chunks.forEach((chunk, i) => {
  const body = `${i + 1}/${chunks.length}\n${i ? "" : head}${chunk}\n`;
  writeFileSync(root + `site.slack-${i + 1}.txt`, body);
  console.log(`site.slack-${i + 1}.txt: ${[...body].length} characters`);
});
