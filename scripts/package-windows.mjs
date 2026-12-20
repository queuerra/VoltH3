// Run from the repository root with `pnpm release:win`.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const read = (path) => readFileSync(path, "utf8");
const manifest = JSON.parse(read("package.json"));
const { version } = manifest;
const config = JSON.parse(read("src-tauri/tauri.conf.json"));
const { productName } = config;
const cargo = JSON.parse(
  execFileSync(
    "cargo",
    [
      "metadata",
      "--format-version",
      "1",
      "--locked",
      "--offline",
      "--manifest-path",
      "src-tauri/Cargo.toml",
      "--filter-platform",
      "x86_64-pc-windows-msvc",
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  ),
);
const packages = new Map(cargo.packages.map((p) => [p.id, p]));
if (
  packages.get(cargo.resolve.root).version !== version ||
  config.version !== version
) {
  throw Error(
    "Version mismatch between package.json, Cargo.toml and tauri.conf.json",
  );
}
const exe = join(cargo.target_directory, "release", "volth3.exe");
const pe = readFileSync(exe);
if (pe.readUInt16LE(pe.readUInt32LE(0x3c) + 4) !== 0x8664)
  throw Error("Expected an x64 Windows executable");

// Include the original license texts once per distinct notice, with source links.
const notices = new Map();
function collect(dir, label) {
  const files = readdirSync(dir).filter((f) =>
    /^(licen[cs]e|copying|notice|copyright)/i.test(f),
  );
  if (!files.length) throw Error(`Missing license: ${label}`);
  for (const file of files) {
    const text = read(join(dir, file)).trim();
    if (!notices.has(text)) notices.set(text, []);
    notices.get(text).push(label);
  }
}
const seen = new Set();
function npmDeps(file, pkg) {
  const require = createRequire(file);
  for (const name of Object.keys(pkg.dependencies ?? {})) {
    const path = require.resolve(`${name}/package.json`);
    if (seen.has(path)) continue;
    seen.add(path);
    const dep = JSON.parse(read(path));
    collect(
      dirname(path),
      `${name} ${dep.version} · https://www.npmjs.com/package/${name}/v/${dep.version}`,
    );
    npmDeps(path, dep);
  }
}
npmDeps(resolve("package.json"), manifest);

const graph = new Map(cargo.resolve.nodes.map((n) => [n.id, n.deps]));
const ids = new Set([cargo.resolve.root]);
for (const id of ids) {
  for (const dep of graph.get(id)) {
    if (dep.dep_kinds.some((k) => k.kind === null)) ids.add(dep.pkg);
  }
}
ids.delete(cargo.resolve.root);
for (const id of ids) {
  const { name, version, manifest_path } = packages.get(id);
  const label = `${name} ${version} · https://crates.io/crates/${name}/${version}`;
  // These crates omit the workspace license from their published subdirectories.
  if (name.startsWith("webview2-com")) {
    // https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE
    const text = read("scripts/webview2-rs.LICENSE").trim();
    if (!notices.has(text)) notices.set(text, []);
    notices.get(text).push(label);
  } else if (name === "alloc-stdlib" || name === "selectors") {
    // Dropbox's BSD-3-Clause notice and the standard MPL 2.0 text respectively.
    const sibling = name === "alloc-stdlib" ? "alloc-no-stdlib" : "cssparser";
    collect(
      dirname(cargo.packages.find((p) => p.name === sibling).manifest_path),
      label,
    );
  } else collect(dirname(manifest_path), label);
}
const output = resolve("release");
mkdirSync(output, { recursive: true });
const stage = mkdtempSync(join(output, "stage-"));
const archive = `${productName}-${version}-windows-x64.zip`;
try {
  mkdirSync(join(stage, "docs"));
  for (const file of ["README.md", "docs/volth3.png", "launch-tela.cmd"]) {
    copyFileSync(file, join(stage, file));
  }
  copyFileSync(exe, join(stage, `${productName}.exe`));
  const sections = [...notices].map(
    ([text, labels]) => `${labels.sort().join("\n")}\n\n${text}`,
  );
  writeFileSync(
    join(stage, "THIRD-PARTY-NOTICES.txt"),
    `Third-party notices for ${productName} ${version}\nUnmodified component sources are available from the package links below.\n\n${sections.join("\n\n-----\n\n")}\n`,
  );
  const zip = join(output, archive);
  execFileSync(join(process.env.SystemRoot, "System32", "tar.exe"), [
    "-a",
    "-cf",
    zip,
    "-C",
    stage,
    ...readdirSync(stage),
  ]);
  const hash = createHash("sha256").update(readFileSync(zip)).digest("hex");
  writeFileSync(`${zip}.sha256`, `${hash}  ${archive}\n`);
  console.log(`${zip}\nSHA-256: ${hash}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
