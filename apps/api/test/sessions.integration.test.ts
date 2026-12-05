import * as assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import * as jwt from 'jsonwebtoken';
import { createApp } from "../src/app.js";
import { User } from "../src/models/user.model.js";

const uri = process.env["TEST_MONGODB_URI"];
const secret = "integration-test-secret-with-at-least-32-characters";
const firstUser = new mongoose.Types.ObjectId().toString();
const otherUser = new mongoose.Types.ObjectId().toString();
const firstToken = jwt.sign({ sub: firstUser }, secret);
const otherToken = jwt.sign({ sub: otherUser }, secret);
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;
let baseUrl: string;
let sessionId: string;
const body = {
  taskName: "Plan API routes",
  category: "Coding",
  durationMinutes: 25,
  notes: "Map routes",
  completedAt: "2026-03-01T12:00:00.000Z",
  isManual: true,
};

async function createUser(id: string): Promise<void> {
  await User.create({ _id: id, username: "Test user", email: `${id}@example.test`, passwordHash: "test-hash" });
}

before(async () => {
  if (!uri) return;
  await mongoose.connect(uri, {
    dbName: `velvetfocus_test_${randomUUID().replaceAll("-", "")}`,
  });
  await Promise.all([firstUser, otherUser].map((id) => createUser(id)));
  server = createApp(secret).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/sessions`;
});

after(async () => {
  if (!uri) return;
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test(
  "create, filter, update, reload, and delete an owned session",
  { skip: !uri },
  async () => {
    const created = await request("", "POST", firstToken, body);
    assert.equal(created.status, 201);
    const data = (await created.json()) as {
      session: { id: string; taskName: string };
    };
    sessionId = data.session.id;
    assert.equal(data.session.taskName, body.taskName);

    const filtered = await request(
      "?q=API&category=Coding&from=2026-03-01T00%3A00%3A00.000Z&to=2026-03-02T00%3A00%3A00.000Z",
      "GET",
      firstToken,
    );
    const page = (await filtered.json()) as {
      total: number;
      totalMinutes: number;
    };
    assert.equal(page.total, 1);
    assert.equal(page.totalMinutes, 25);
    const missing = await request("?q=not+found", "GET", firstToken);
    assert.equal(((await missing.json()) as { total: number }).total, 0);

    const updated = await request(`/${sessionId}`, "PATCH", firstToken, {
      taskName: "Updated task",
      durationMinutes: 40,
    });
    assert.equal(updated.status, 200);
    const reloaded = await request(`/${sessionId}`, "GET", firstToken);
    assert.equal(
      ((await reloaded.json()) as { session: { taskName: string } }).session
        .taskName,
      "Updated task",
    );

    for (const method of ["GET", "PATCH", "DELETE"]) {
      const response = await request(
        `/${sessionId}`,
        method,
        otherToken,
        method === "PATCH" ? { taskName: "Other user" } : undefined,
      );
      assert.equal(response.status, 404);
    }
    assert.equal((await request("", "GET", otherToken)).status, 200);
    assert.equal(
      (await request(`/${sessionId}`, "DELETE", firstToken)).status,
      204,
    );
    assert.equal(
      (await request(`/${sessionId}`, "GET", firstToken)).status,
      404,
    );
  },
);

test(
  "session API rejects unauthenticated, invalid, and missing records",
  { skip: !uri },
  async () => {
    assert.equal((await request("", "GET", "")).status, 401);
    assert.equal(
      (await request("", "POST", firstToken, { ...body, durationMinutes: 241 }))
        .status,
      400,
    );
    assert.equal((await request("/bad-id", "GET", firstToken)).status, 404);
    assert.equal(
      (
        await request(
          "?from=2026-03-02T00%3A00%3A00.000Z&to=2026-03-01T00%3A00%3A00.000Z",
          "GET",
          firstToken,
        )
      ).status,
      400,
    );
  },
);

test(
  "timer session completion can be retried without creating duplicates",
  { skip: !uri },
  async () => {
    const user = new mongoose.Types.ObjectId().toString();
    await createUser(user);
    const token = jwt.sign({ sub: user }, secret);
    const completionId = new mongoose.Types.ObjectId().toString();
    const timer = { ...body, isManual: false, completionId };
    const first = await request("", "POST", token, timer);
    const second = await request("", "POST", token, timer);
    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(
      ((await first.json()) as { session: { id: string } }).session.id,
      ((await second.json()) as { session: { id: string } }).session.id,
    );
    const page = await request("", "GET", token);
    assert.equal(((await page.json()) as { total: number }).total, 1);
    assert.equal(
      (await request("", "POST", token, { ...timer, isManual: true })).status,
      400,
    );
    assert.equal((await request("", "POST", otherToken, timer)).status, 409);
  },
);

test(
  "sorts all matching sessions before pagination and validates sort parameters",
  { skip: !uri },
  async () => {
    const user = new mongoose.Types.ObjectId().toString();
    await createUser(user);
    const token = jwt.sign({ sub: user }, secret);
    for (const [taskName, category, durationMinutes, completedAt] of [
      ["zebra", "Coding", 30, "2026-03-03T00:00:00.000Z"],
      ["Apple", "Coding", 10, "2026-03-01T00:00:00.000Z"],
      ["banana", "coding", 20, "2026-03-02T00:00:00.000Z"],
      ["apricot", "Coding", 10, "2026-03-04T00:00:00.000Z"],
    ] as const) {
      assert.equal((await request("", "POST", token, {
        ...body, taskName, category, durationMinutes, completedAt,
      })).status, 201);
    }

    async function names(query: string): Promise<string[]> {
      const response = await request(query, "GET", token);
      assert.equal(response.status, 200);
      const page = (await response.json()) as { sessions: Array<{ taskName: string }> };
      return page.sessions.map((session) => session.taskName);
    }
    assert.deepEqual(await names(""), ["apricot", "zebra", "banana", "Apple"]);
    assert.deepEqual(await names("?sortBy=taskName&sortDirection=asc&limit=2&page=1"), ["Apple", "apricot"]);
    assert.deepEqual(await names("?sortBy=taskName&sortDirection=asc&limit=2&page=2"), ["banana", "zebra"]);
    assert.deepEqual(await names("?sortBy=taskName&sortDirection=desc&category=Coding"), ["zebra", "apricot", "Apple"]);
    assert.deepEqual(await names("?sortBy=durationMinutes&sortDirection=desc"), ["zebra", "banana", "apricot", "Apple"]);
    assert.deepEqual(await names("?sortBy=durationMinutes&sortDirection=asc&limit=1&page=1"), ["apricot"]);
    assert.deepEqual(await names("?sortBy=durationMinutes&sortDirection=asc&limit=1&page=2"), ["Apple"]);
    assert.deepEqual(await names("?sortBy=completedAt&sortDirection=asc"), ["Apple", "banana", "zebra", "apricot"]);
    assert.deepEqual(await names("?sortBy=category&sortDirection=desc"), ["apricot", "banana", "Apple", "zebra"]);
    assert.deepEqual(await names("?sortBy=category&sortDirection=asc&q=banana"), ["banana"]);
    assert.equal((await request("?sortBy=notes", "GET", token)).status, 400);
    assert.equal((await request("?sortDirection=sideways", "GET", token)).status, 400);
  },
);

test(
  "filters, historical categories, totals, and pagination remain user-scoped",
  { skip: !uri },
  async () => {
    const user = new mongoose.Types.ObjectId().toString();
    await createUser(user);
    const token = jwt.sign({ sub: user }, secret);
    for (const [taskName, category, completedAt, durationMinutes] of [
      ["Literal [task]", "Old category", "2026-03-01T00:00:00.000Z", 20],
      ["Second task", "Coding", "2026-03-01T12:00:00.000Z", 30],
      ["Next day", "Coding", "2026-03-02T00:00:00.000Z", 40],
    ] as const) {
      assert.equal(
        (
          await request("", "POST", token, {
            ...body,
            taskName,
            category,
            completedAt,
            durationMinutes,
          })
        ).status,
        201,
      );

    }

    const response = await request(
      "?from=2026-03-01T00%3A00%3A00.000Z&to=2026-03-02T00%3A00%3A00.000Z&limit=1&page=2",
      "GET",
      token,
    );
    const page = (await response.json()) as {
      sessions: Array<{ taskName: string }>;
      total: number;
      totalMinutes: number;
      categories: string[];
    };
    assert.equal(page.total, 2);
    assert.equal(page.totalMinutes, 50);
    assert.deepEqual(
      page.sessions.map((session) => session.taskName),
      ["Literal [task]"],
    );
    assert.deepEqual(page.categories.sort(), ["Coding", "Old category"]);
    const literal = await request(
      "?q=%5Btask%5D&category=Old%20category",
      "GET",
      token,
    );
    assert.equal(((await literal.json()) as { total: number }).total, 1);
    const other = await request("?category=Old%20category", "GET", otherToken);
    const otherPage = (await other.json()) as {
      total: number;
      categories: string[];
    };
    assert.equal(otherPage.total, 0);
    assert.deepEqual(otherPage.categories, []);
  },
);

function request(
  path: string,
  method: string,
  token: string,
  value?: unknown,
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(value ? { "content-type": "application/json" } : {}),
    },
    ...(value ? { body: JSON.stringify(value) } : {}),
  });
}
