ALTER TABLE social_saved_drafts ADD COLUMN author_page_id INTEGER REFERENCES social_pages(id) ON DELETE SET NULL;

CREATE TABLE social_saved_draft_files (
    id TEXT PRIMARY KEY NOT NULL,
    draft_id TEXT NOT NULL REFERENCES social_saved_drafts(id) ON DELETE CASCADE,
    storage_key TEXT NOT NULL UNIQUE,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    media_kind TEXT NOT NULL CHECK (media_kind IN ('image','video','file')),
    file_size INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX social_saved_draft_files_by_draft ON social_saved_draft_files(draft_id);

CREATE TABLE social_draft_publish_queue (
    draft_id TEXT PRIMARY KEY NOT NULL,
    user_id INTEGER NOT NULL,
    published_at TEXT NOT NULL,
    post_id INTEGER
);

CREATE TRIGGER social_publish_draft AFTER INSERT ON social_draft_publish_queue
BEGIN
    INSERT INTO social_posts (user_id,author_page_id,content,created_at,updated_at)
    SELECT user_id,author_page_id,trim(content),NEW.published_at,NEW.published_at
    FROM social_saved_drafts WHERE id=NEW.draft_id AND user_id=NEW.user_id;

    UPDATE social_draft_publish_queue SET post_id=last_insert_rowid() WHERE draft_id=NEW.draft_id;

    INSERT INTO social_post_media (post_id,storage_key,file_name,mime_type,media_kind,file_size,created_at)
    SELECT q.post_id,f.storage_key,f.file_name,f.mime_type,f.media_kind,f.file_size,NEW.published_at
    FROM social_saved_draft_files f JOIN social_draft_publish_queue q ON q.draft_id=f.draft_id
    WHERE f.draft_id=NEW.draft_id;

    DELETE FROM social_saved_drafts WHERE id=NEW.draft_id AND user_id=NEW.user_id;
END;
