import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Script } from "node:vm";
import test from "node:test";
import worker from "../worker/index.js";

const bearer = name => name.padEnd(43, "0");

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL, status TEXT NOT NULL, role INTEGER DEFAULT 1);
    INSERT INTO users VALUES (1,'alice','active',1),(2,'bob','active',1),(3,'cara','active',1);
    CREATE TABLE oauth_tokens (token_hash TEXT PRIMARY KEY,client_id TEXT,user_id TEXT,expires_at TEXT,revoked_at TEXT);
    CREATE TABLE social_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, content TEXT, created_at TEXT, updated_at TEXT);
  `);
  const mint = db.prepare("INSERT INTO oauth_tokens (token_hash,client_id,user_id,expires_at) VALUES (?,?,?,?)");
  for (const [name,id,client] of [["alice",1,"social"],["bob",2,"social"],["cara",3,"social"],["other-app",1,"other"]]) {
    mint.run(createHash("sha256").update(bearer(name)).digest("base64url"),client,String(id),"2099-01-01T00:00:00Z");
  }
  const schema = readFileSync(new URL("../migrations/20261202_social_communities_drafts.sql", import.meta.url), "utf8");
  db.exec(schema);
  db.exec(schema);
  const prepare = sql => ({
    bind: (...values) => ({
      first: () => db.prepare(sql).get(...values),
      all: () => ({ results: db.prepare(sql).all(...values) }),
      run: () => {
        const { changes, lastInsertRowid } = db.prepare(sql).run(...values);
        return { meta: { changes, last_row_id: lastInsertRowid } };
      }
    })
  });
  return { prepare, batch: statements => {
    db.exec("BEGIN");
    try {
      const results = statements.map(statement => statement.run());
      db.exec("COMMIT");
      return results;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } };
}

test("Social feature routes, permissions and draft publishing", async () => {
  const env = {
    TC: database(),
    TC_SOCIAL_CLIENT_ID: "social",
    ASSETS: {
      fetch: () => new Response(readFileSync(new URL("../public/index.html", import.meta.url), "utf8"), {
        headers: { "content-type": "text/html" }
      })
    }
  };
  async function call(path, { user, method = "GET", body, expected = 200 } = {}) {
    const response = await worker.fetch(new Request("https://social.example" + path, {
      method,
      headers: { ...(user ? { authorization: "Bearer " + bearer(user) } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }), env);
    assert.equal(response.status, expected, method + " " + path);
    return response;
  }
  const page = await (await call("/communities/secret")).text();
  assert.match(page, /social-features\.js/);
  const workerApp = await (await call("/app.js")).text();
  new Script(workerApp);
  assert.ok(workerApp.includes("drafts|communities"));
  await call("/api/drafts", { expected: 401 });
  await call("/api/drafts", { user: "other-app", expected: 401 });
  const { draft } = await (await call("/api/drafts", { user: "alice", method: "POST", body: { content: "private draft" }, expected: 201 })).json();
  assert.deepEqual((await (await call("/api/drafts", { user: "bob" })).json()).drafts, []);
  const draftUrl = "/api/drafts/" + draft.id;
  await call(draftUrl, { user: "bob", method: "DELETE", expected: 404 });
  await call(draftUrl, { user: "alice", method: "PUT", body: { content: "edited" } });
  await call(draftUrl + "/publish", { user: "bob", method: "POST", expected: 404 });
  await call(draftUrl + "/publish", { user: "alice", method: "POST", expected: 201 });
  await call(draftUrl + "/publish", { user: "alice", method: "POST", expected: 404 });
  assert.equal(env.TC.prepare("SELECT content FROM social_posts").bind().first().content, "edited");
  const { draft: deleted } = await (await call("/api/drafts", { user: "alice", method: "POST", body: { content: "discard" }, expected: 201 })).json();
  await call("/api/drafts/" + deleted.id, { user: "alice", method: "DELETE" });
  await call("/api/drafts/" + deleted.id + "/publish", { user: "alice", method: "POST", expected: 404 });

  const community = { slug: "secret", name: "Secret", description: "Members only", visibility: "private" };
  const directory = "/api/communities";
  const detail = directory + "/secret";
  await call(directory, { user: "alice", method: "POST", body: community, expected: 201 });
  assert.deepEqual((await (await call(directory)).json()).communities, []);
  await call(detail + "/posts", { user: "alice", method: "POST", body: { content: "Owner post" }, expected: 201 });
  assert.deepEqual((await (await call(detail)).json()).posts, []);
  await call(detail + "/posts", { user: "bob", method: "POST", body: { content: "Denied" }, expected: 403 });
  assert.equal((await (await call(detail + "/membership", { user: "bob", method: "POST" })).json()).status, "pending");
  assert.deepEqual((await (await call(detail, { user: "bob" })).json()).posts, []);
  await call(detail + "/members", { user: "bob", method: "POST", body: { action: "approve", username: "bob" }, expected: 403 });
  await call(detail + "/members", { user: "alice", method: "POST", body: { action: "approve", username: "bob" } });
  assert.equal((await (await call(detail, { user: "bob" })).json()).posts[0].content, "Owner post");
  await call(detail + "/posts/1", { user: "bob", method: "DELETE", expected: 404 });
  await call(detail + "/posts", { user: "bob", method: "POST", body: { content: "Member post" }, expected: 201 });
  await call(detail + "/members", { user: "alice", method: "POST", body: { action: "promote", username: "bob" } });
  await call(detail + "/posts/1", { user: "bob", method: "DELETE" });
  await call(detail, { user: "bob", method: "PATCH", body: { ...community, visibility: "public" }, expected: 403 });
  await call(detail + "/members", { user: "alice", method: "POST", body: { action: "demote", username: "bob" } });
  await call(detail + "/members", { user: "alice", method: "POST", body: { action: "ban", username: "bob" } });
  await call(detail + "/membership", { user: "bob", method: "DELETE", expected: 403 });
  await call(detail + "/membership", { user: "bob", method: "POST", expected: 403 });
  assert.deepEqual((await (await call(detail, { user: "bob" })).json()).posts, []);
  await call(detail + "/members", { user: "alice", method: "POST", body: { action: "unban", username: "bob" } });
  await call(detail, { user: "alice", method: "PATCH", body: { ...community, visibility: "public" } });
  assert.equal((await (await call(detail)).json()).posts.length, 1);
  assert.equal((await (await call(detail + "/membership", { user: "cara", method: "POST" })).json()).status, "member");
  await call(detail + "/membership", { user: "cara", method: "DELETE" });
});
