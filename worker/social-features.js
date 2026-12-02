function respond(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" }
  });
}

function fail(status, message) {
  return respond({ message }, status);
}

async function authenticate(request, env) {
  const token = (request.headers.get("authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{32,256})$/i)?.[1];
  if (!token) return { response: fail(401, "Sign in with TC to continue.") };
  if (!env.TC_SOCIAL_CLIENT_ID) return { response: fail(503, "Social sign-in is temporarily unavailable.") };
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  const hash = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const user = await env.TC.prepare(`SELECT u.id,u.username FROM oauth_tokens t JOIN users u ON u.id=t.user_id
    WHERE t.token_hash=? AND t.client_id=? AND t.revoked_at IS NULL AND t.expires_at>?
      AND u.status='active' AND coalesce(u.role,1)<>0 LIMIT 1`)
    .bind(hash, env.TC_SOCIAL_CLIENT_ID, new Date().toISOString()).first();
  return user ? { user: { id: String(user.id), username: user.username } } :
    { response: fail(401, "Your Social sign-in has expired. Sign in again.") };
}

async function readBody(request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  if (Number(request.headers.get("content-length")) > 12000) return null;
  const text = await request.text();
  if (text.length > 12000) return null;
  const value = JSON.parse(text);
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function textField(value, max) {
  return typeof value === "string" && value.length <= max ? value.trim() : null;
}

async function drafts(request, db, user, path) {
  const [id, action, extra] = path;
  const method = request.method;
  if (extra || (id && !/^[0-9a-f-]{36}$/.test(id))) return fail(404, "Draft not found.");
  if (!id && method === "GET") {
    const rows = await db.prepare(
      "SELECT id, content, updated_at FROM social_saved_drafts WHERE user_id=? ORDER BY updated_at DESC"
    ).bind(user.id).all();
    return respond({ drafts: rows.results });
  }
  if (id && action === "publish" && method === "POST") {
    const now = new Date().toISOString();
    // A D1 batch is a single transaction. Concurrent requests can publish this ID only once.
    const [post] = await db.batch([
      db.prepare(`INSERT INTO social_posts (user_id, content, created_at, updated_at)
        SELECT user_id, content, ?, ? FROM social_saved_drafts WHERE id=? AND user_id=?`)
        .bind(now, now, id, user.id),
      db.prepare("DELETE FROM social_saved_drafts WHERE id=? AND user_id=?").bind(id, user.id)
    ]);
    return post.meta.changes === 1
      ? respond({ post_id: post.meta.last_row_id }, 201)
      : fail(404, "Draft not found.");
  }
  if (action) return fail(404, "Draft not found.");
  if (id && method === "DELETE") {
    const result = await db.prepare("DELETE FROM social_saved_drafts WHERE id=? AND user_id=?")
      .bind(id, user.id).run();
    return result.meta.changes === 1 ? respond({ ok: true }) : fail(404, "Draft not found.");
  }
  if ((!id && method === "POST") || (id && method === "PUT")) {
    const body = await readBody(request);
    const content = textField(body?.content, 2000);
    if (!content) return fail(400, "Enter up to 2,000 characters to save a draft.");
    const updatedAt = new Date().toISOString();
    if (id) {
      const result = await db.prepare(
        "UPDATE social_saved_drafts SET content=?, updated_at=? WHERE id=? AND user_id=?"
      ).bind(content, updatedAt, id, user.id).run();
      if (!result.meta.changes) return fail(404, "Draft not found.");
    } else {
      const draftId = crypto.randomUUID();
      const result = await db.prepare(`INSERT INTO social_saved_drafts (id,user_id,content,updated_at)
        SELECT ?,?,?,? WHERE (SELECT count(*) FROM social_saved_drafts WHERE user_id=?) < 100`)
        .bind(draftId, user.id, content, updatedAt, user.id).run();
      if (!result.meta.changes) return fail(409, "Delete an existing draft before saving another.");
      return respond({ draft: { id: draftId, content, updated_at: updatedAt } }, 201);
    }
    return respond({ draft: { id, content, updated_at: updatedAt } });
  }
  return fail(405, "Method unavailable.");
}

function communitySettings(body) {
  const name = textField(body?.name, 80);
  const description = textField(body?.description, 500);
  const visibility = body?.visibility;
  if (!name || description === null || !["public", "private"].includes(visibility)) return null;
  return { name, description, visibility };
}

async function communityDirectory(request, db, user) {
  if (request.method === "GET") {
    const rows = await db.prepare(`SELECT c.slug,c.name,c.description,c.visibility
      FROM social_communities c LEFT JOIN social_community_members m ON m.community_id=c.id AND m.user_id=?
      WHERE c.visibility='public' OR c.owner_id=? OR m.status IN ('member','moderator')
      ORDER BY c.name COLLATE NOCASE,c.slug LIMIT 100`).bind(user?.id ?? null, user?.id ?? null).all();
    return respond({ communities: rows.results });
  }
  if (request.method !== "POST") return fail(405, "Method unavailable.");
  const body = await readBody(request);
  const settings = communitySettings(body);
  const slug = textField(body?.slug, 32)?.toLowerCase();
  if (!settings || !slug || !/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(slug)) {
    return fail(400, "Enter a community name, privacy setting and a 3–32 character address using letters, numbers or dashes.");
  }
  const { name, description, visibility } = settings;
  const result = await db.prepare(`INSERT INTO social_communities (id,slug,name,description,visibility,owner_id,created_at)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(slug) DO NOTHING`)
    .bind(crypto.randomUUID(), slug, name, description, visibility, user.id, new Date().toISOString()).run();
  return result.meta.changes ? respond({ slug }, 201) : fail(409, "That community address is already taken.");
}

async function communityPosts(request, db, community, user, role, postId) {
  const isMember = ["owner", "member", "moderator"].includes(role);
  if (!postId && request.method === "POST") {
    if (!isMember) return fail(403, "Join this community to post.");
    const body = await readBody(request);
    const content = textField(body?.content, 2000);
    if (!content) return fail(400, "Enter up to 2,000 characters.");
    const result = await db.prepare(`INSERT INTO social_community_posts (community_id,user_id,content,created_at)
      SELECT c.id,?,?,? FROM social_communities c WHERE c.id=? AND (
        c.owner_id=? OR EXISTS (SELECT 1 FROM social_community_members m
          WHERE m.community_id=c.id AND m.user_id=? AND m.status IN ('member','moderator'))
      )`).bind(user.id, content, new Date().toISOString(), community.id, user.id, user.id).run();
    return result.meta.changes ? respond({ ok: true }, 201) : fail(403, "Join this community to post.");
  }
  if (postId && request.method === "DELETE" && /^[1-9][0-9]{0,14}$/.test(postId)) {
    if (!isMember) return fail(403, "Community members can remove their posts.");
    const result = await db.prepare(`UPDATE social_community_posts SET deleted_at=?
      WHERE id=? AND community_id=? AND deleted_at IS NULL AND (
        EXISTS (SELECT 1 FROM social_communities c WHERE c.id=? AND c.owner_id=?) OR
        EXISTS (SELECT 1 FROM social_community_members m WHERE m.community_id=? AND m.user_id=?
          AND (m.status='moderator' OR (m.status='member' AND social_community_posts.user_id=m.user_id)))
      )`).bind(new Date().toISOString(), Number(postId), community.id, community.id, user.id, community.id, user.id).run();
    return result.meta.changes ? respond({ ok: true }) : fail(404, "Post not found.");
  }
  return fail(405, "Method unavailable.");
}

async function communityMembership(request, db, community, user, role) {
  if (request.method === "POST") {
    if (role === "banned") return fail(403, "You are banned from this community.");
    if (role) return respond({ status: role });
    await db.prepare(`INSERT INTO social_community_members (community_id,user_id,status)
      SELECT id,?,CASE visibility WHEN 'public' THEN 'member' ELSE 'pending' END FROM social_communities WHERE id=?
      ON CONFLICT(community_id,user_id) DO NOTHING`).bind(user.id, community.id).run();
    const membership = await db.prepare("SELECT status FROM social_community_members WHERE community_id=? AND user_id=?")
      .bind(community.id, user.id).first();
    return respond({ status: membership?.status });
  }
  if (request.method === "DELETE") {
    if (role === "owner" || role === "banned") return fail(403, "This membership cannot be removed.");
    await db.prepare("DELETE FROM social_community_members WHERE community_id=? AND user_id=? AND status!='banned'")
      .bind(community.id, user.id).run();
    return respond({ ok: true });
  }
  return fail(405, "Method unavailable.");
}

async function communityMembers(request, db, community, user, role) {
  if (role !== "owner" && role !== "moderator") return fail(403, "Community moderators only.");
  if (request.method === "GET") {
    const rows = await db.prepare(`SELECT u.username,m.status FROM social_community_members m
      JOIN users u ON u.id=m.user_id WHERE m.community_id=? AND u.status='active'
      ORDER BY m.status='pending' DESC,u.username COLLATE NOCASE LIMIT 200`).bind(community.id).all();
    return respond({ members: rows.results });
  }
  if (request.method !== "POST") return fail(405, "Method unavailable.");
  const body = await readBody(request);
  const username = textField(body?.username, 48);
  const action = body?.action;
  const changes = {
    approve: ["pending", "member"],
    promote: ["member", "moderator"],
    demote: ["moderator", "member"],
    unban: ["banned", null],
    reject: ["pending", null]
  };
  const transition = Object.hasOwn(changes, action) ? changes[action] : null;
  if (!username || (!transition && action !== "ban")) return fail(400, "Choose a member and moderation action.");
  if ((action === "promote" || action === "demote") && role !== "owner") return fail(403, "Only the owner can change moderator roles.");
  const [from, to] = transition ?? ["member", "banned"];
  const actor = `EXISTS (SELECT 1 FROM social_communities c WHERE c.id=? AND (
    c.owner_id=? OR (?=0 AND EXISTS (SELECT 1 FROM social_community_members m
      WHERE m.community_id=c.id AND m.user_id=? AND m.status='moderator'))))`;
  const ownerOnly = Number(action === "promote" || action === "demote");
  const target = "user_id=(SELECT id FROM users WHERE username=? COLLATE NOCASE AND status='active') AND community_id=? AND status=?";
  const bindings = [username, community.id, from, community.id, user.id, ownerOnly, user.id];
  const result = to
    ? await db.prepare(`UPDATE social_community_members SET status=? WHERE ${target} AND ${actor}`).bind(to, ...bindings).run()
    : await db.prepare(`DELETE FROM social_community_members WHERE ${target} AND ${actor}`).bind(...bindings).run();
  return result.meta.changes ? respond({ ok: true }) : fail(409, "The member’s current status does not allow that action.");
}

async function communities(request, db, user, path, url) {
  const [slug, section, postId, extra] = path;
  if (!slug) return communityDirectory(request, db, user);
  if (extra || !/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(slug)) return fail(404, "Community not found.");
  const community = await db.prepare(`SELECT c.id,c.slug,c.name,c.description,c.visibility,c.owner_id,m.status
    FROM social_communities c LEFT JOIN social_community_members m ON m.community_id=c.id AND m.user_id=?
    WHERE c.slug=?`).bind(user?.id ?? null, slug).first();
  if (!community) return fail(404, "Community not found.");
  const role = user && String(community.owner_id) === user.id ? "owner" : community.status;
  if (section === "membership" && !postId) return communityMembership(request, db, community, user, role);
  if (section === "posts") return communityPosts(request, db, community, user, role, postId);
  if (section === "members" && !postId) return communityMembers(request, db, community, user, role);
  if (section) return fail(404, "Community page not found.");
  if (request.method === "PATCH") {
    if (role !== "owner") return fail(403, "Only the owner can edit settings.");
    const settings = communitySettings(await readBody(request));
    if (!settings) return fail(400, "Enter a name and privacy setting.");
    await db.prepare("UPDATE social_communities SET name=?,description=?,visibility=? WHERE id=? AND owner_id=?")
      .bind(settings.name, settings.description, settings.visibility, community.id, user.id).run();
    return respond({ ok: true });
  }
  if (request.method !== "GET") return fail(405, "Method unavailable.");
  const canRead = role !== "banned" && (community.visibility === "public" || ["owner","moderator","member"].includes(role));
  const before = Number(url.searchParams.get("before") || Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before) || before < 1) return fail(400, "Invalid pagination cursor.");
  const posts = canRead ? await db.prepare(`SELECT p.id,p.content,p.created_at,u.username,p.user_id=? AS own
    FROM social_community_posts p JOIN users u ON u.id=p.user_id
    JOIN social_communities c ON c.id=p.community_id
    LEFT JOIN social_community_members m ON m.community_id=c.id AND m.user_id=?
    WHERE p.community_id=? AND p.id<? AND p.deleted_at IS NULL AND u.status='active'
      AND coalesce(m.status,'')!='banned' AND (
        c.visibility='public' OR c.owner_id=? OR m.status IN ('member','moderator'))
    ORDER BY p.id DESC LIMIT 51`).bind(user?.id ?? null, user?.id ?? null, community.id, before, user?.id ?? null).all() : { results: [] };
  const rows = posts.results.slice(0, 50);
  return respond({
    community: {
      slug, visibility: community.visibility, role, can_read: canRead,
      name: canRead ? community.name : null, description: canRead ? community.description : null
    },
    posts: rows,
    before: posts.results.length > 50 ? rows.at(-1).id : null
  });
}

export async function handleSocialFeatures(request, env, url) {
  const match = url.pathname.match(/^\/api\/(drafts|communities)(?:\/(.*))?$/);
  if (!match) return null;
  const [, feature, tail] = match;
  const path = tail ? tail.split("/") : [];
  try {
    const publicRead = feature === "communities" && request.method === "GET" && path.length < 2;
    const identity = !request.headers.has("authorization") && publicRead ? {} : await authenticate(request, env);
    if (identity.response) return identity.response;
    if (feature === "drafts") return await drafts(request, env.TC, identity.user, path);
    return await communities(request, env.TC, identity.user, path, url);
  } catch (error) {
    if (error instanceof SyntaxError) return fail(400, "Enter valid JSON.");
    console.error("TC Social feature request failed", error?.message || error);
    return fail(503, "This feature is temporarily unavailable.");
  }
}
