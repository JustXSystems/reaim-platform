#!/usr/bin/env node
/**
 * Pre-production at https://justxsystems.com/vidit, driven from this machine. See docs/DEPLOYMENT.md.
 *
 *   npm run preprod:setup [-- --open | --protected]   prepare the server. Safe to repeat.
 *   npm run preprod:deploy [-- <commit>]              build a commit, upload it, and switch to it
 *   npm run preprod -- rollback | status | access | logs | detach
 *   npm run preprod -- build [<commit>]               build only, without touching the server
 *
 * The app is built here from a clean copy of the commit. The server only receives the result, because it also
 * runs other live products and has no memory to spare for a build.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";

const local = join(repo, "deploy/.env.preprod");
if (existsSync(local)) process.loadEnvFile(local);
const config = {
  host: process.env.PREPROD_HOST || "justxsystems.com",
  user: process.env.PREPROD_USER || "deploy",
  key: (process.env.PREPROD_SSH_KEY || "").replace(/^~(?=[\\/])/, homedir()),
  domain: process.env.PREPROD_DOMAIN || "justxsystems.com",
  base: process.env.PREPROD_BASE_PATH || "/vidit",
  root: process.env.PREPROD_ROOT || "/var/www/reaim-vidit",
};
for (const [name, value] of Object.entries(config)) if (name !== "key" && !/^[\w./@-]+$/.test(value)) fail(`${name} has characters that are not allowed: ${value}`);

const started = Date.now();
function say(text) {
  console.log(`\x1b[36m==>\x1b[0m ${text} \x1b[2m${((Date.now() - started) / 1000).toFixed(0)} s\x1b[0m`);
}
function fail(text) {
  console.error(`\x1b[31mfailed:\x1b[0m ${text}`);
  process.exit(1);
}

/** Runs a command and stops everything when it fails. */
function run(command, args, options = {}) {
  const done = spawnSync(command, args, { stdio: "inherit", ...options });
  if (done.error) fail(`${command} could not be started: ${done.error.message}`);
  if (done.status !== 0) fail(`${command} ${args.slice(0, 3).join(" ")} ended with ${done.status}`);
  return done;
}
const read = (command, args, options = {}) => run(command, args, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", maxBuffer: 1e8, ...options }).stdout.trim();
// npm is a script on Windows, so it is run through node instead of a shell.
const npm = (args, options) => {
  const cli = process.env.npm_execpath || join(dirname(process.execPath), windows ? "node_modules/npm/bin/npm-cli.js" : "../lib/node_modules/npm/bin/npm-cli.js");
  return run(process.execPath, [cli, ...args], options);
};
const tar = windows ? join(process.env.SystemRoot || "C:\\Windows", "System32/tar.exe") : "tar";

const sshArgs = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=20", ...(config.key ? ["-i", config.key] : []), `${config.user}@${config.host}`];
const server = `REAIM_ROOT=${config.root} REAIM_DOMAIN=${config.domain} REAIM_BASE=${config.base} bash`;

/** Packs a folder and unpacks it on the server in one stream. It arrives under a temporary name, so a dropped line leaves nothing half done. */
async function upload(folder, target) {
  const part = `${config.root}/incoming/${target.replaceAll("/", "-")}`;
  const pack = spawn(tar, ["-czf", "-", "-C", folder, "."], { stdio: ["ignore", "pipe", "inherit"] });
  const remote = `set -e; rm -rf ${part}; mkdir -p ${part} $(dirname ${config.root}/${target}); tar -xzf - -C ${part} --no-same-owner --no-same-permissions; chmod -R u=rwX,go=rX ${part}; rm -rf ${config.root}/${target}; mv ${part} ${config.root}/${target}`;
  const send = spawn("ssh", [...sshArgs, remote], { stdio: ["pipe", "inherit", "inherit"] });
  let bytes = 0;
  pack.stdout.on("data", (chunk) => (bytes += chunk.length));
  pack.stdout.pipe(send.stdin);
  send.stdin.on("error", () => {});
  const ended = (child) => new Promise((resolve) => child.on("close", resolve).on("error", () => resolve(-1)));
  const codes = await Promise.all([ended(pack), ended(send)]);
  if (codes.some(Boolean)) fail(`${target} could not be uploaded`);
  return (bytes / 1e6).toFixed(1);
}

function filesIn(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

function hashOf(folder) {
  const hash = createHash("sha256");
  for (const file of filesIn(folder)) hash.update(relative(folder, file).replaceAll("\\", "/")).update("\0").update(readFileSync(file)).update("\0");
  return hash.digest("hex").slice(0, 16);
}

/** Builds a commit in a folder of its own. Packages and the build cache are kept there for the next time. */
function build(commit, id) {
  const work = join(tmpdir(), "reaim-preprod");
  const source = join(work, "source");
  mkdirSync(source, { recursive: true });
  const lock = read("git", ["-C", repo, "rev-parse", `${commit}:web/package-lock.json`]);
  const stamp = join(work, "packages");

  say(`Copying ${id}`);
  for (const name of readdirSync(source)) if (name !== "web") rmSync(join(source, name), { recursive: true, force: true });
  if (existsSync(join(source, "web"))) for (const name of readdirSync(join(source, "web"))) if (name !== "node_modules" && name !== ".next") rmSync(join(source, "web", name), { recursive: true, force: true });
  const archive = join(work, "source.tar");
  // Line endings stay as they are in git, so a Windows machine and a Linux one make the same release.
  run("git", ["-C", repo, "-c", "core.autocrlf=false", "archive", "--format=tar", "-o", archive, commit, "web", "api", "deploy"]);
  run(tar, ["-xf", archive, "-C", source]);
  rmSync(archive);

  const web = join(source, "web");
  if (!existsSync(join(web, "node_modules")) || !existsSync(stamp) || readFileSync(stamp, "utf8") !== lock) {
    say("Installing packages");
    rmSync(stamp, { force: true });
    npm(["ci", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: web });
    writeFileSync(stamp, lock);
  }

  say("Building");
  rmSync(join(web, ".next/standalone"), { recursive: true, force: true });
  rmSync(join(web, ".next/static"), { recursive: true, force: true });
  npm(["run", "build"], {
    cwd: web,
    env: { ...process.env, NODE_ENV: "production", REAIM_PACKAGE: "1", NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_BASE_PATH: config.base, NEXT_PUBLIC_API_URL: `${config.base}/api` },
  });

  const out = join(work, "release");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const packed = join(web, ".next/standalone");
  if (!existsSync(join(packed, "server.js"))) fail("the build made no server.js");
  renameSync(packed, join(out, "web"));
  cpSync(join(web, ".next/static"), join(out, "static"), { recursive: true });
  for (const name of ["app", "sql", "requirements.txt"]) cpSync(join(source, "api", name), join(out, "api", name), { recursive: true });
  cpSync(join(source, "deploy/preprod"), join(out, "ops"), { recursive: true });
  for (const file of filesIn(join(out, "web"))) if (/[\\/]\.env[^\\/]*$/.test(file)) rmSync(file);
  // The server runs Linux whatever this machine runs, so nothing compiled for this one may be inside.
  const native = filesIn(join(out, "web")).filter((file) => file.endsWith(".node"));
  if (native.length) fail(`the build holds files compiled for this machine: ${native.map((file) => relative(out, file)).join(", ")}`);
  const pages = join(web, "public");
  const assets = hashOf(pages);
  writeFileSync(join(out, "public-id"), assets);
  writeFileSync(join(out, "release.json"), JSON.stringify({ id, commit: read("git", ["-C", repo, "rev-parse", commit]), built: new Date().toISOString() }, null, 2));
  const size = filesIn(out).reduce((sum, file) => sum + statSync(file).size, 0);
  say(`Built ${id}, ${(size / 1e6).toFixed(0)} MB`);
  return { out, pages, assets };
}

const commands = {
  async setup(...flags) {
    if (flags.some((flag) => flag !== "--open" && flag !== "--protected")) fail("setup takes --open or --protected");
    say(`Setting up ${config.host}`);
    // The first time the folder does not exist yet, so the scripts go through /tmp. Never the home folder: nginx serves it.
    const ops = `/tmp/reaim-preprod-setup-${process.pid}-${Date.now()}`;
    const pack = spawnSync(tar, ["-cf", "-", "-C", join(repo, "deploy/preprod"), "."], { maxBuffer: 1e7 });
    if (pack.status !== 0) fail("the setup scripts could not be packed");
    run("ssh", [...sshArgs, `set -e; mkdir -m 700 ${ops}; trap 'rm -rf ${ops}' EXIT; tar -xf - -C ${ops}; sed -i 's/\\r$//' ${ops}/*; ${server} ${ops}/server.sh setup ${flags.join(" ")}; rm -rf ${config.root}/ops; cp -r ${ops} ${config.root}/ops`], { input: pack.stdout, stdio: ["pipe", "inherit", "inherit"] });
    say("Set up. Deploy with: npm run preprod:deploy");
  },

  async build(commit = "HEAD") {
    const id = read("git", ["-C", repo, "rev-parse", "--short=10", "--verify", `${commit}^{commit}`]);
    console.log(build(id, id).out);
  },

  async deploy(commit = "HEAD") {
    const id = read("git", ["-C", repo, "rev-parse", "--short=10", "--verify", `${commit}^{commit}`]);
    if (commit === "HEAD" && read("git", ["-C", repo, "status", "--porcelain", "--untracked-files=no"])) console.warn("Changes that are not committed are left out of this release.");
    const known = read("ssh", [...sshArgs, `test -f ${config.root}/.env && ls ${config.root}/public && cat ${config.root}/state/live 2>/dev/null; true`]);
    if (!known && read("ssh", [...sshArgs, `test -f ${config.root}/.env && echo ready; true`]) !== "ready") fail("the server is not set up yet. Run: npm run preprod:setup");

    const { out, pages, assets } = build(id, id);
    // Running containers read their files from the release folder, so the same commit gets a new folder each time.
    const release = `${id}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
    if (!known.split(/\s+/).includes(assets)) say(`Uploaded samples and readers, ${await upload(pages, `public/${assets}`)} MB`);
    say(`Uploaded the release, ${await upload(out, `releases/${release}`)} MB`);
    run("ssh", [...sshArgs, `sed -i 's/\\r$//' ${config.root}/releases/${release}/ops/* && rm -rf ${config.root}/ops && cp -r ${config.root}/releases/${release}/ops ${config.root}/ops && ${server} ${config.root}/ops/server.sh release ${release}`]);

    const answer = await fetch(`https://${config.domain}${config.base}`, { signal: AbortSignal.timeout(20_000) }).catch((error) => error);
    if (answer.status === 200) say(`https://${config.domain}${config.base} is open and answering`);
    else if (answer.status === 401) say(`https://${config.domain}${config.base} is answering and asks for a password. See it with: npm run preprod -- access`);
    else fail(`the server is happy, but https://${config.domain}${config.base} answers ${answer.status ?? answer.message} from here`);
  },
};
for (const name of ["rollback", "status", "access", "logs", "detach"]) {
  commands[name] = async (...args) => {
    if (args.some((arg) => !/^\w+$/.test(arg))) fail(`${name} does not take ${args.join(" ")}`);
    run("ssh", [...sshArgs, `test -f ${config.root}/ops/server.sh || { echo 'the server is not set up yet' >&2; exit 1; }; ${server} ${config.root}/ops/server.sh ${name} ${args.join(" ")}`]);
  };
}

const [command, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, command ?? "")) {
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(2, 12).map((line) => line.replace(/^ \* ?/, "")).join("\n"));
  process.exit(command ? 1 : 0);
}
await commands[command](...args);
