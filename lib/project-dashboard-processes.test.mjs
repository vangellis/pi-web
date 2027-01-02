import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
  moduleCache: false,
});
const { commandSignature, matchRunningProjectCommands } = await jiti.import("./project-dashboard-processes.ts");

const commands = [
  { name: "dev", command: "npm run dev", source: "package.json", script: "next dev -H 127.0.0.1 -p 30141" },
  { name: "start", command: "npm run start", source: "package.json", script: "node bin/next-server.js start -H 127.0.0.1 -p 30141" },
  { name: "install", command: "npm install", source: "README" },
];

test("command signatures follow the script tool and subcommand", () => {
  assert.deepEqual(commandSignature("npm run dev", "next dev -H 127.0.0.1 -p 30141"), ["next", "dev"]);
  assert.deepEqual(commandSignature("npm run start", "node bin/next-server.js start -H 127.0.0.1"), ["next-server.js", "start"]);
  assert.deepEqual(commandSignature("npm install"), ["npm", "install"]);
  assert.deepEqual(commandSignature("npm run x", "node --experimental-strip-types --test foo.mjs"), ["foo.mjs"]);
  assert.deepEqual(commandSignature("npm run x", "--test"), []);
});

test("running project commands match processes in the project folder only", () => {
  const processes = [
    { pid: 10, cwd: "/work/app", argv: ["node", "node_modules/.bin/next", "dev", "-H", "127.0.0.1", "-p", "30142"] },
    { pid: 20, cwd: "/work/app", argv: ["node", "/work/other/node_modules/.bin/vite"] },
    { pid: 30, cwd: "/work/app-other", argv: ["npm", "install"] },
    { pid: 40, cwd: "/work/app", argv: ["/bin/bash", "-c", "npm install"] },
  ];
  assert.deepEqual(
    matchRunningProjectCommands("/work/app", commands, processes),
    [
      { name: "dev", command: "npm run dev", pid: 10 },
      { name: "install", command: "npm install", pid: 40 },
    ],
  );
});

test("the same command is reported once and empty signatures never match", () => {
  const processes = [
    { pid: 1, cwd: "/work/app", argv: ["npm", "run", "dev"] },
    { pid: 2, cwd: "/work/app", argv: ["node", "node_modules/.bin/next", "dev"] },
  ];
  const result = matchRunningProjectCommands("/work/app", [
    { name: "dev", command: "npm run dev", source: "package.json", script: "next dev" },
    { name: "blank", command: "npm run blank", source: "package.json", script: "--test" },
  ], processes);
  assert.deepEqual(result, [{ name: "dev", command: "npm run dev", pid: 2 }]);
  assert.deepEqual(matchRunningProjectCommands("/work/app", [
    { name: "dev", command: "npm run dev", source: "package.json", script: "next dev" },
    { name: "dev:lan", command: "npm run dev:lan", source: "package.json", script: "next dev -H 0.0.0.0" },
  ], processes), [{ name: "dev", command: "npm run dev", pid: 2 }]);
  assert.deepEqual(matchRunningProjectCommands("/work/app", [{ name: "test", command: "npm test", source: "package.json", script: "node --test" }], processes), []);
});
