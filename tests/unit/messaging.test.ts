import { describe, expect, it } from "vitest";
import {
  canDeleteForEveryone,
  canEditMessage,
  canGroup,
  canReadConversation,
  canSend,
  canStartConversation,
  dmKeyFor,
  firstMessageFlags,
  groupAddOutcome,
  isAllowedReaction,
  isDuplicateSpam,
  MESSAGE_REACTIONS,
  MESSAGE_TOMBSTONE,
  normalizeGroupName,
  normalizeMessageBody,
  tombstoneBody,
} from "@/lib/domain/messaging";

describe("who can message whom", () => {
  const base = {
    whoCanMessage: "EVERYONE" as const,
    recipientFollowsSender: false,
    blockedEitherWay: false,
    recipientActive: true,
  };

  it("sends first contact to Requests under Everyone", () => {
    expect(canStartConversation(base)).toEqual({ allowed: true, delivery: "REQUEST" });
  });

  it("goes straight to the inbox when the recipient follows the sender", () => {
    expect(canStartConversation({ ...base, recipientFollowsSender: true })).toEqual({
      allowed: true,
      delivery: "INBOX",
    });
  });

  it("honours People I follow and Nobody", () => {
    expect(canStartConversation({ ...base, whoCanMessage: "FOLLOWING" })).toEqual({
      allowed: false,
      reason: "not_followed",
    });
    expect(
      canStartConversation({ ...base, whoCanMessage: "FOLLOWING", recipientFollowsSender: true }),
    ).toEqual({ allowed: true, delivery: "INBOX" });
    expect(canStartConversation({ ...base, whoCanMessage: "NOBODY" })).toEqual({
      allowed: false,
      reason: "nobody",
    });
  });

  it("blocks, suspended recipients and inactive accounts fail closed", () => {
    expect(canStartConversation({ ...base, blockedEitherWay: true })).toEqual({
      allowed: false,
      reason: "blocked",
    });
    expect(canStartConversation({ ...base, recipientActive: false })).toEqual({
      allowed: false,
      reason: "inactive",
    });
  });

  it("adds a person directly only when a follow exists either way", () => {
    expect(groupAddOutcome({ followsEitherWay: true })).toBe("ADD");
    expect(groupAddOutcome({ followsEitherWay: false })).toBe("INVITE");
  });

  it("uses a deterministic DM key independent of who starts", () => {
    expect(dmKeyFor("b", "a")).toBe("a:b");
    expect(dmKeyFor("a", "b")).toBe(dmKeyFor("b", "a"));
  });
});

describe("member states and group roles", () => {
  it("only ACTIVE members in the same tenant read a conversation", () => {
    for (const state of ["REQUESTED", "INVITED", "DECLINED", "LEFT", "REMOVED", null] as const) {
      expect(canReadConversation({ memberState: state, memberUniversityId: "u", viewerUniversityId: "u" })).toBe(false);
    }
    expect(canReadConversation({ memberState: "ACTIVE", memberUniversityId: "u", viewerUniversityId: "u" })).toBe(true);
    expect(canReadConversation({ memberState: "ACTIVE", memberUniversityId: "other", viewerUniversityId: "u" })).toBe(false);
  });

  it("only ACTIVE members send", () => {
    expect(canSend({ memberState: "ACTIVE", conversationType: "DM" })).toBe(true);
    expect(canSend({ memberState: "LEFT", conversationType: "GROUP" })).toBe(false);
    expect(canSend({ memberState: "INVITED", conversationType: "GROUP" })).toBe(false);
  });

  it("gives the owner every action, admins management and members private controls", () => {
    expect(canGroup({ role: "OWNER", state: "ACTIVE", action: "TRANSFER_OWNER" })).toBe(true);
    expect(canGroup({ role: "OWNER", state: "ACTIVE", action: "SET_ADMIN" })).toBe(true);
    expect(canGroup({ role: "ADMIN", state: "ACTIVE", action: "REMOVE_MEMBER" })).toBe(true);
    expect(canGroup({ role: "ADMIN", state: "ACTIVE", action: "TRANSFER_OWNER" })).toBe(false);
    expect(canGroup({ role: "ADMIN", state: "ACTIVE", action: "SET_ADMIN" })).toBe(false);
    expect(canGroup({ role: "MEMBER", state: "ACTIVE", action: "ADD_MEMBER" })).toBe(false);
    expect(canGroup({ role: "MEMBER", state: "ACTIVE", action: "PIN" })).toBe(true);
    expect(canGroup({ role: "OWNER", state: "REMOVED", action: "VIEW" })).toBe(false);
  });
});

describe("message rules", () => {
  it("accepts only the fixed six reactions", () => {
    for (const emoji of MESSAGE_REACTIONS) expect(isAllowedReaction(emoji)).toBe(true);
    expect(isAllowedReaction("🔥")).toBe(false);
    expect(isAllowedReaction("text")).toBe(false);
  });

  it("normalizes text and rejects empty, non-string and oversized bodies", () => {
    expect(normalizeMessageBody("  hello\r\nworld  ")).toBe("hello\nworld");
    expect(normalizeMessageBody("   ")).toBeNull();
    expect(normalizeMessageBody(42)).toBeNull();
    expect(normalizeMessageBody("x".repeat(2001))).toBeNull();
    expect(normalizeMessageBody("x".repeat(2000))).toBe("x".repeat(2000));
  });

  it("normalizes group names", () => {
    expect(normalizeGroupName("  Software   Guys ")).toBe("Software Guys");
    expect(normalizeGroupName("x")).toBeNull();
    expect(normalizeGroupName("x".repeat(81))).toBeNull();
  });

  it("edits inside 15 minutes and deletes for everyone inside an hour", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    const tenMin = new Date(now.getTime() - 10 * 60 * 1000);
    const sixteenMin = new Date(now.getTime() - 16 * 60 * 1000);
    const fiftyMin = new Date(now.getTime() - 50 * 60 * 1000);
    const ninetyMin = new Date(now.getTime() - 90 * 60 * 1000);
    expect(canEditMessage({ senderId: "a", viewerId: "a", createdAt: tenMin, deletedForAll: false, now })).toBe(true);
    expect(canEditMessage({ senderId: "a", viewerId: "a", createdAt: sixteenMin, deletedForAll: false, now })).toBe(false);
    expect(canEditMessage({ senderId: "b", viewerId: "a", createdAt: tenMin, deletedForAll: false, now })).toBe(false);
    expect(canDeleteForEveryone({ senderId: "a", viewerId: "a", createdAt: fiftyMin, now })).toBe(true);
    expect(canDeleteForEveryone({ senderId: "a", viewerId: "a", createdAt: ninetyMin, now })).toBe(false);
  });

  it("renders one tombstone for a deleted-for-everyone message", () => {
    expect(tombstoneBody({ deletedForAll: true, body: null })).toBe(MESSAGE_TOMBSTONE);
    expect(tombstoneBody({ deletedForAll: false, body: "still here" })).toBe("still here");
  });

  it("treats the same body to five conversations as spam", () => {
    expect(isDuplicateSpam(4)).toBe(false);
    expect(isDuplicateSpam(5)).toBe(true);
  });

  it("flags phone numbers, emails and repeated links without storing them", () => {
    expect(firstMessageFlags("call 08031234567").phone).toBe(true);
    expect(firstMessageFlags("mail me at a@b.co").email).toBe(true);
    expect(firstMessageFlags("see https://a.co and https://b.co").repeatedLinks).toBe(true);
    expect(firstMessageFlags("see you at the library").repeatedLinks).toBe(false);
  });
});
