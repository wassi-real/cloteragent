-- CloterAgent SQLite schema
-- One database per agent (lives at <agent>/memory.db).
-- Designed for fast keyword recall via FTS5 on memories and messages.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS agents (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL UNIQUE,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Conversation log. session_id groups a single chat session, source identifies
-- which gateway it came from (cli, telegram, discord, ...).
CREATE TABLE IF NOT EXISTS messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id    TEXT NOT NULL,
  source        TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('system','user','assistant','tool')),
  content       TEXT NOT NULL,
  tool_call_id  TEXT,
  tool_name     TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, id);
CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);

-- Long-term memories curated by the agent.
CREATE TABLE IF NOT EXISTS memories (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  type          TEXT NOT NULL CHECK (type IN (
                  'user_profile','project_info','preference',
                  'task_result','important_fact','other'
                )),
  title         TEXT NOT NULL,
  content       TEXT NOT NULL,
  tags          TEXT,
  source        TEXT,
  importance    INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_memories_type ON memories(type);

-- FTS index for memories (title + content + tags).
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  title, content, tags,
  content='memories', content_rowid='id'
);

CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, title, content, tags)
  VALUES (new.id, new.title, new.content, COALESCE(new.tags,''));
END;
CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, title, content, tags)
  VALUES ('delete', old.id, old.title, old.content, COALESCE(old.tags,''));
END;
CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, title, content, tags)
  VALUES ('delete', old.id, old.title, old.content, COALESCE(old.tags,''));
  INSERT INTO memories_fts(rowid, title, content, tags)
  VALUES (new.id, new.title, new.content, COALESCE(new.tags,''));
END;

-- Reusable skills (mirrored to disk as SKILL.md inside <agent>/skills/<slug>/).
CREATE TABLE IF NOT EXISTS skills (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  slug          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  description   TEXT NOT NULL,
  body          TEXT NOT NULL,
  tags          TEXT,
  uses          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE VIRTUAL TABLE IF NOT EXISTS skills_fts USING fts5(
  name, description, body, tags,
  content='skills', content_rowid='id'
);

CREATE TRIGGER IF NOT EXISTS skills_ai AFTER INSERT ON skills BEGIN
  INSERT INTO skills_fts(rowid, name, description, body, tags)
  VALUES (new.id, new.name, new.description, new.body, COALESCE(new.tags,''));
END;
CREATE TRIGGER IF NOT EXISTS skills_ad AFTER DELETE ON skills BEGIN
  INSERT INTO skills_fts(skills_fts, rowid, name, description, body, tags)
  VALUES ('delete', old.id, old.name, old.description, old.body, COALESCE(old.tags,''));
END;
CREATE TRIGGER IF NOT EXISTS skills_au AFTER UPDATE ON skills BEGIN
  INSERT INTO skills_fts(skills_fts, rowid, name, description, body, tags)
  VALUES ('delete', old.id, old.name, old.description, old.body, COALESCE(old.tags,''));
  INSERT INTO skills_fts(rowid, name, description, body, tags)
  VALUES (new.id, new.name, new.description, new.body, COALESCE(new.tags,''));
END;

-- Audit log of every tool invocation.
CREATE TABLE IF NOT EXISTS tool_runs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id    TEXT,
  tool_name     TEXT NOT NULL,
  args_json     TEXT NOT NULL,
  result_json   TEXT,
  error         TEXT,
  duration_ms   INTEGER,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tool_runs_name ON tool_runs(tool_name);
CREATE INDEX IF NOT EXISTS idx_tool_runs_session ON tool_runs(session_id);

-- Scheduled / queued tasks.
CREATE TABLE IF NOT EXISTS tasks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  prompt        TEXT NOT NULL,
  cron          TEXT,
  run_at        TEXT,
  enabled       INTEGER NOT NULL DEFAULT 1,
  last_run_at   TEXT,
  last_status   TEXT,
  last_output   TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tasks_enabled ON tasks(enabled);
