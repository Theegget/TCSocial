CREATE TABLE IF NOT EXISTS social_saved_drafts (
    id TEXT PRIMARY KEY NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS social_saved_drafts_by_user
    ON social_saved_drafts(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS social_communities (
    id TEXT PRIMARY KEY NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL CHECK (visibility IN ('public','private')),
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS social_community_members (
    community_id TEXT NOT NULL REFERENCES social_communities(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('pending','member','moderator','banned')),
    PRIMARY KEY (community_id, user_id)
);
CREATE TABLE IF NOT EXISTS social_community_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    community_id TEXT NOT NULL REFERENCES social_communities(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
    created_at TEXT NOT NULL,
    deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS social_community_posts_by_community
    ON social_community_posts(community_id, id DESC) WHERE deleted_at IS NULL;
