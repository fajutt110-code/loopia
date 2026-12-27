# Security Specification — Loopia

## Data Invariants
1. Public creator profiles (`/profiles/{userId}`) never contain PII (email, phone, address). Private emails reside strictly in `/userPrivate/{userId}` readable only by the owner.
2. Every post (`/posts/{postId}`) requires `authorId == request.auth.uid`, `isPublic == true`, server timestamps (`request.time`), and strict schema keys. Posts targeting a `group` require membership in that group; posts targeting a `page` require ownership of that page.
3. Like counts (`likesCount`) and comment counts (`commentsCount`) cannot be modified arbitrarily; every increment/decrement is atomically verified via `existsAfter` / `getAfter` against the subcollection write in the same batch.
4. Direct message conversations (`/conversations/{conversationId}`) contain strictly 2 participants and can only be read/listed by those participants. Messages inside a conversation verify parent conversation membership via `get()`.
5. All group memberships and page follows are stored in subcollections (`/members/{uid}`, `/followers/{uid}`) and synchronized atomically with `membersCount` / `followersCount`.
6. All document IDs are validated via `isValidId()` matching `^[a-zA-Z0-9_\-]+$`, and every string field has an explicit `.size()` cap.

## Dirty Dozen Adversarial Payloads
1. **Identity Spoofing on Post Create**: `{ authorId: "victimUid", ... }` by `attackerUid` -> DENIED.
2. **Shadow Field Injection on Profile**: `{ ..., isAdmin: true }` -> DENIED by `hasOnly`.
3. **PII Read by Non-Owner**: `GET /userPrivate/victimUid` by `attackerUid` -> DENIED.
4. **Unverified Email Write**: `CREATE /posts/p1` with `email_verified: false` -> DENIED.
5. **Counter Tampering on Post**: `UPDATE /posts/p1 { likesCount: 99999 }` without creating a like doc -> DENIED by `existsAfter`.
6. **Unauthorized Post Edit**: `UPDATE /posts/p1 { text: "hacked" }` by non-author -> DENIED.
7. **Posting to Unjoined Group**: `CREATE /posts/p2 { spaceType: "group", spaceId: "g1" }` without member doc -> DENIED by `exists()`.
8. **Posting to Another User's Page**: `CREATE /posts/p3 { spaceType: "page", spaceId: "pg1" }` by non-owner -> DENIED.
9. **Eavesdropping on Private Chat**: `LIST /conversations` or `GET /conversations/a_b/messages/m1` by user `c` -> DENIED.
10. **Oversized ID Poisoning**: `CREATE /posts/<200-char-junk-id>` -> DENIED by `isValidId()`.
11. **Timestamp Forgery**: `CREATE /posts/p4 { createdAt: "2020-01-01" }` -> DENIED by `createdAt == request.time`.
12. **Role Self-Elevation in Group**: `CREATE /groups/g1/members/attacker { role: "owner" }` by non-creator -> DENIED.
