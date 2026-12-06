-- Add source_episode column to watch_progress for resume from history
ALTER TABLE watch_progress ADD COLUMN source_episode TEXT;
