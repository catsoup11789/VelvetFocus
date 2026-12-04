import { mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const databasePath = resolve(projectRoot, ".data", "mongodb");

mkdirSync(databasePath, { recursive: true });

const mongo = spawn("mongod", ["--dbpath", databasePath], {
  stdio: "inherit",
});

mongo.on("error", (error) => {
  console.error(`Could not start MongoDB: ${error.message}`);
  console.error(
    "Install MongoDB Community Server and ensure mongod is on PATH.",
  );
  process.exitCode = 1;
});

mongo.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code ?? 1;
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (mongo.exitCode === null && mongo.signalCode === null) {
      mongo.kill(signal);
    }
  });
}
