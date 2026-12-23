# Security Specification — BamShahr Cloud Sync (`firestore.rules`)

## 1. Data Invariants
1. Every document under `/users/{userId}/private/profile` belongs strictly to `userId` and contains PII (`email`), readable and writable **only** by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. Every document under `/users/{userId}/worlds/{worldId}` belongs strictly to `userId`, with `ownerId == userId` immutable after creation.
3. No unauthenticated user, unverified email account, or other signed-in user may `get`, `list`, `create`, `update`, or `delete` another user's profile or world saves.
4. All document IDs (`userId`, `worldId`) must match `^[a-zA-Z0-9_\-]+$` with length `1..128`.
5. No shadow/ghost fields are permitted on `create` (`hasAll` + `hasOnly`) or `update` (`affectedKeys().hasOnly(...)`).
6. All timestamps (`createdAt`, `updatedAt`) are strictly bound to `request.time`; `createdAt` and `ownerId` are immutable after creation.
7. All arrays (`residents`, `logs`, `recentEvents`) have strict maximum lengths (`30`, `60`, `10`) and element type validation on index `0` when non-empty.
8. Native Firestore maps and lists are used — no `JSON.stringify` blob storage.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated read** of `/users/alice/worlds/main`.
2. **Cross-tenant read** (`bob` attempts `get` on `/users/alice/worlds/main`).
3. **Cross-tenant PII read** (`bob` attempts `get` on `/users/alice/private/profile`).
4. **Unverified email spoof** (`email_verified == false` attempts `create` on `/users/alice/private/profile`).
5. **Identity spoofing on create** (`alice` sets `ownerId: "bob"` on `/users/alice/worlds/main`).
6. **Shadow/ghost field injection** (`alice` includes `isAdmin: true` on `create` or `update`).
7. **Owner mutation on update** (`alice` tries changing `ownerId` from `"alice"` to `"bob"`).
8. **CreatedAt tampering** (`alice` sets `createdAt` to a client timestamp instead of `request.time`).
9. **ID poisoning** (`alice` writes to `/users/alice/worlds/bad id with spaces!!!`).
10. **Denial-of-Wallet array flooding** (`alice` sends `residents` list with 500 items or `recentEvents` with 50 items).
11. **Value poisoning** (`alice` sends `townName: 12345` or a 500-char `townName`).
12. **Blanket list scraping** (`bob` attempts `list` on `/users/alice/worlds`).
