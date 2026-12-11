-- Expand: bios are a resolvable mention source, like posts and comments.
ALTER TYPE "MentionSourceType" ADD VALUE IF NOT EXISTS 'BIO';
