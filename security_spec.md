# Security Specification — UBE-MS Gestão Financeira (Firestore Rules TDD)

## 1. Data Invariants & Access Model (RBAC + LGPD)
1. **Default Deny**: All unmatched paths deny read and write (`allow read, write: if false`).
2. **Verified Staff Only**: No unauthenticated or unverified (`email_verified != true`) user may read or write any collection.
3. **RBAC Hierarchy**:
   - `admin`: Bootstrapped owner (`cassiojosems@gmail.com` with verified email) OR active `/usuarios/{uid}` with `papel == 'admin'`. Can manage users, settings, backups, and all financial collections.
   - `tesouraria`: Active `/usuarios/{uid}` with `papel == 'tesouraria'`. Can read/write `associados`, `anuidades`, `parcelas`, `lancamentos`, `cobrancas`, `vinculosPendentes`, `mail`, and create `auditoria`. Cannot modify `usuarios`, `config`, or `configExercicios`.
   - `consulta`: Active `/usuarios/{uid}` with `papel == 'consulta'`. Strictly read-only on operational collections; cannot write any financial or member document.
4. **Immutable Audit Trail**: `/auditoria/{auditId}` allows ONLY `create` (with `uid == request.auth.uid`) and `read` for authorized staff; `update` and `delete` are permanently forbidden (`if false`).
5. **No Self-Privilege Escalation**: Users cannot create or update their own `/usuarios/{uid}` document to set `papel = 'admin'` or `papel = 'tesouraria'`.
6. **Strict Schema & Bounds**: Every string field enforces `.size()`, every document ID enforces `isValidId(id)`, monetary amounts are validated as numbers, and arrays are bounded.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read of `/associados/UBE-0001`**: `auth = null` -> DENIED.
2. **Unverified email admin spoofing**: `auth.token.email = 'cassiojosems@gmail.com'`, `email_verified = false` -> DENIED.
3. **Unauthorized Google user blanket read**: Authenticated Google account NOT in `/usuarios` reading `/associados` -> DENIED.
4. **Self-assigned admin role on `/usuarios/{uid}`**: Non-admin user creating `/usuarios/{uid}` with `{ papel: 'admin', ativo: true }` -> DENIED.
5. **Shadow field injection on `/associados/UBE-0001`**: Adding `isVerified: true` ghost key -> DENIED via `hasOnly()`.
6. **Consulta role trying to register payment on `/parcelas/p1`**: User with `papel == 'consulta'` writing `/parcelas` -> DENIED.
7. **Tesouraria trying to edit `/usuarios/{uid}`**: User with `papel == 'tesouraria'` modifying user roles -> DENIED.
8. **Audit log tampering**: Admin or tesouraria trying to `update` or `delete` `/auditoria/{id}` -> DENIED.
9. **Resource poisoning via oversized ID**: Creating `/associados/<200-char-id>` -> DENIED via `isValidId()`.
10. **Value poisoning via oversized string**: Updating `observacoes` with 50KB string -> DENIED via `.size() <= 1000`.
11. **Negative cash entry**: Creating `/lancamentos/l1` with `valor: -5000` -> DENIED (`valor >= 0`).
12. **Audit identity spoofing**: Creating `/auditoria/a1` with `uid: 'other-user-uid'` != `request.auth.uid` -> DENIED.
