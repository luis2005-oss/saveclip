import { randomUUID } from 'node:crypto';

import type {
  Account,
  AccountRole,
  AuditLogRecord,
  DownloadStatus,
  EmailTokenPurpose,
  JobState,
  LoginUser,
  MediaPlatform,
  PaymentMethod,
  PaymentRequestRecord,
  PaymentStatus,
  Persistence,
  PlanLimitsMap,
  RefreshTokenRecord,
  TikTokConnection,
  TikTokDataExport,
  TikTokOAuthState,
  UserRecord,
} from '../src/persistence.ts';

export class MemoryPersistence implements Persistence {
  private readonly devices = new Map<string, Account>();
  private readonly accounts = new Map<string, Omit<Account, 'deviceId'>>();
  private readonly loginUsers = new Map<string, LoginUser>();
  private readonly rateLimits = new Map<string, number>();
  private readonly jobs = new Map<
    string,
    { deviceId: string; state: JobState; downloadId?: string }
  >();
  private readonly downloads = new Map<
    string,
    {
      deviceId: string;
      platform: MediaPlatform;
      height: number | null;
      sizeBytes: bigint | null;
      status: DownloadStatus;
      jobId: string;
    }
  >();
  private readonly tiktokOAuthStates = new Map<string, TikTokOAuthState>();
  private readonly tiktokConnections = new Map<string, TikTokConnection>();
  private readonly tiktokDataExports = new Map<string, TikTokDataExport>();
  private readonly usersById = new Map<string, UserRecord>();
  private readonly refreshTokens = new Map<string, RefreshTokenRecord>();
  private readonly emailTokens = new Map<
    string,
    { userId: string; purpose: EmailTokenPurpose; expiresAt: Date; usedAt: Date | null }
  >();
  readonly plansConfig: PlanLimitsMap = {
    FREE: { maxHeight: 720, maxAudioBitrate: 192 },
    PREMIUM: { maxHeight: 4320, maxAudioBitrate: 320 },
    ADMIN: { maxHeight: null, maxAudioBitrate: null },
  };
  readonly auditLogs: AuditLogRecord[] = [];
  readonly paymentRequests = new Map<string, PaymentRequestRecord>();
  readonly providerErrors = new Map<string, number>();

  setRole(installationId: string, role: AccountRole, premiumUntil: Date | null = null) {
    const account = this.devices.get(installationId);
    if (!account) throw new Error('device not registered');
    account.role = role;
    account.premiumUntil = premiumUntil;
    this.accounts.set(account.userId, {
      userId: account.userId,
      role,
      status: account.status,
      premiumUntil,
    });
    const user = this.usersById.get(account.userId);
    if (user) {
      user.role = role;
      user.premiumUntil = premiumUntil;
    }
  }

  getRole(installationId: string) {
    const account = this.devices.get(installationId);
    if (!account) throw new Error('device not registered');
    return account.role;
  }

  getDownload(downloadId: string) {
    return this.downloads.get(downloadId);
  }

  addLoginUser(email: string, user: LoginUser) {
    this.loginUsers.set(email, user);
  }

  async registerDevice({ installationId }: { installationId: string; appVersion: string; platform: 'ANDROID' | 'IOS' | 'OTHER' }) {
    const previous = this.devices.get(installationId);
    if (previous) return previous;
    const account: Account = {
      userId: randomUUID(),
      deviceId: randomUUID(),
      role: 'FREE',
      status: 'ACTIVE',
    };
    this.devices.set(installationId, account);
    this.accounts.set(account.userId, {
      userId: account.userId,
      role: account.role,
      status: account.status,
    });
    return account;
  }

  async authenticate(installationId: string) {
    return this.devices.get(installationId) ?? null;
  }

  async findUserForLogin(email: string) {
    return this.loginUsers.get(email) ?? null;
  }

  async loginDevice({ installationId, userId }: {
    installationId: string;
    appVersion: string;
    platform: 'ANDROID' | 'IOS' | 'OTHER';
    userId: string;
  }) {
    const user = [...this.loginUsers.values()].find((item) => item.userId === userId);
    if (!user) throw new Error('user not found');
    const previous = this.devices.get(installationId);
    const account: Account = {
      userId,
      deviceId: previous?.deviceId ?? randomUUID(),
      role: user.role,
      status: user.status,
    };
    this.devices.set(installationId, account);
    this.accounts.set(userId, { userId, role: user.role, status: user.status });
    return account;
  }

  async logoutDevice(installationId: string) {
    const previous = this.devices.get(installationId);
    if (!previous) return null;
    const account: Account = {
      userId: randomUUID(),
      deviceId: previous.deviceId,
      role: 'FREE',
      status: 'ACTIVE',
    };
    this.devices.set(installationId, account);
    this.accounts.set(account.userId, {
      userId: account.userId,
      role: account.role,
      status: account.status,
    });
    return account;
  }

  async getAccount(userId: string) {
    return this.accounts.get(userId) ?? null;
  }

  async createUser({ email, passwordHash, role = 'FREE' }: { email: string; passwordHash: string; role?: AccountRole }) {
    for (const u of this.usersById.values()) {
      if (u.email === email) throw new Error('EMAIL_EXISTS');
    }
    const id = randomUUID();
    const record: UserRecord = {
      id,
      email,
      passwordHash,
      role,
      premiumUntil: null,
      status: 'ACTIVE',
      emailVerifiedAt: null,
    };
    this.usersById.set(id, record);
    this.accounts.set(id, { userId: id, role, status: 'ACTIVE', premiumUntil: null, email, emailVerifiedAt: null });
    this.loginUsers.set(email, { userId: id, role, status: 'ACTIVE', passwordHash });
    return record;
  }

  async findUserByEmail(email: string) {
    for (const u of this.usersById.values()) {
      if (u.email === email) return u;
    }
    return null;
  }

  async findUserById(userId: string) {
    return this.usersById.get(userId) ?? null;
  }

  async updateUserPassword(userId: string, passwordHash: string) {
    const user = this.usersById.get(userId);
    if (user) {
      user.passwordHash = passwordHash;
      if (user.email) {
        this.loginUsers.set(user.email, { userId, role: user.role, status: user.status, passwordHash });
      }
    }
  }

  async markEmailVerified(userId: string, at: Date) {
    const user = this.usersById.get(userId);
    if (user) user.emailVerifiedAt = at;
    const acc = this.accounts.get(userId);
    if (acc) acc.emailVerifiedAt = at;
  }

  async downgradeExpiredPremium(now: Date) {
    let count = 0;
    for (const user of this.usersById.values()) {
      if (user.role === 'PREMIUM' && user.premiumUntil && user.premiumUntil <= now) {
        user.role = 'FREE';
        user.premiumUntil = null;
        const acc = this.accounts.get(user.id);
        if (acc) {
          acc.role = 'FREE';
          acc.premiumUntil = null;
        }
        count += 1;
      }
    }
    return count;
  }

  async createRefreshToken({
    id = randomUUID(),
    userId,
    familyId,
    tokenHash,
    deviceId = null,
    userAgent = null,
    expiresAt,
  }: {
    id?: string;
    userId: string;
    familyId: string;
    tokenHash: string;
    deviceId?: string | null;
    userAgent?: string | null;
    expiresAt: Date;
  }) {
    const record: RefreshTokenRecord = {
      id,
      userId,
      familyId,
      tokenHash,
      deviceId,
      userAgent,
      expiresAt,
      revokedAt: null,
      replacedBy: null,
    };
    this.refreshTokens.set(tokenHash, record);
    return { id };
  }

  async findRefreshTokenByHash(tokenHash: string) {
    return this.refreshTokens.get(tokenHash) ?? null;
  }

  async rotateRefreshToken({
    oldId,
    newId,
    userId,
    familyId,
    newTokenHash,
    deviceId = null,
    userAgent = null,
    newExpiresAt,
    now,
  }: {
    oldId: string;
    newId: string;
    userId: string;
    familyId: string;
    newTokenHash: string;
    deviceId?: string | null;
    userAgent?: string | null;
    newExpiresAt: Date;
    now: Date;
  }) {
    for (const token of this.refreshTokens.values()) {
      if (token.id === oldId) {
        token.revokedAt = now;
        token.replacedBy = newId;
      }
    }
    this.refreshTokens.set(newTokenHash, {
      id: newId,
      userId,
      familyId,
      tokenHash: newTokenHash,
      deviceId,
      userAgent,
      expiresAt: newExpiresAt,
      revokedAt: null,
      replacedBy: null,
    });
  }

  async revokeRefreshTokenFamily(familyId: string, now: Date) {
    for (const token of this.refreshTokens.values()) {
      if (token.familyId === familyId && !token.revokedAt) token.revokedAt = now;
    }
  }

  async revokeRefreshTokenByHash(tokenHash: string, now: Date) {
    const token = this.refreshTokens.get(tokenHash);
    if (!token || token.revokedAt) return false;
    token.revokedAt = now;
    return true;
  }

  async revokeAllUserRefreshTokens(userId: string, now: Date) {
    for (const token of this.refreshTokens.values()) {
      if (token.userId === userId && !token.revokedAt) token.revokedAt = now;
    }
  }

  async createEmailToken({
    userId,
    purpose,
    tokenHash,
    expiresAt,
  }: {
    userId: string;
    purpose: EmailTokenPurpose;
    tokenHash: string;
    expiresAt: Date;
  }) {
    this.emailTokens.set(tokenHash, { userId, purpose, expiresAt, usedAt: null });
  }

  async consumeEmailToken({
    purpose,
    tokenHash,
    now,
  }: {
    purpose: EmailTokenPurpose;
    tokenHash: string;
    now: Date;
  }) {
    const record = this.emailTokens.get(tokenHash);
    if (!record || record.purpose !== purpose || record.usedAt || record.expiresAt <= now) {
      return null;
    }
    record.usedAt = now;
    return { userId: record.userId };
  }

  async getPlansConfig() {
    return this.plansConfig;
  }

  async writeAuditLog(input: {
    actorId: string | null;
    action: string;
    target: string;
    meta?: Record<string, unknown>;
  }) {
    this.auditLogs.push({
      id: randomUUID(),
      actorId: input.actorId,
      action: input.action,
      target: input.target,
      meta: input.meta ?? null,
      createdAt: new Date(),
    });
  }

  async countPendingPaymentRequests(userId: string) {
    let count = 0;
    for (const p of this.paymentRequests.values()) {
      if (p.userId === userId && p.status === 'PENDING') count += 1;
    }
    return count;
  }

  async countDailyPaymentRequests(userId: string, since: Date) {
    let count = 0;
    for (const p of this.paymentRequests.values()) {
      if (p.userId === userId && p.createdAt >= since) count += 1;
    }
    return count;
  }

  async findPaymentRequestByReference(userId: string, referenceCode: string) {
    for (const p of this.paymentRequests.values()) {
      if (p.userId === userId && p.referenceCode === referenceCode) return p;
    }
    return null;
  }

  async createPaymentRequest(input: {
    userId: string;
    planMonths: number;
    amountPen: number;
    method: PaymentMethod;
    operationNumber: string;
    referenceCode: string;
    receiptKey: string;
  }) {
    for (const p of this.paymentRequests.values()) {
      if (p.method === input.method && p.operationNumber === input.operationNumber) {
        const err = new Error('Unique constraint failed on method,operationNumber') as Error & { code?: string };
        err.code = 'P2002';
        throw err;
      }
      if (p.referenceCode === input.referenceCode) {
        const err = new Error('Unique constraint failed on referenceCode') as Error & { code?: string };
        err.code = 'P2002';
        throw err;
      }
    }
    const record: PaymentRequestRecord = {
      id: randomUUID(),
      ...input,
      status: 'PENDING',
      rejectReason: null,
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date(),
    };
    this.paymentRequests.set(record.id, record);
    return record;
  }

  async listUserPaymentRequests(userId: string) {
    return [...this.paymentRequests.values()]
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async listAdminPaymentRequests(status?: PaymentStatus) {
    return [...this.paymentRequests.values()]
      .filter((p) => !status || p.status === status)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((p) => ({ ...p, userEmail: this.usersById.get(p.userId)?.email ?? null }));
  }

  async approvePaymentRequest({
    paymentId,
    adminId,
    now,
  }: {
    paymentId: string;
    adminId: string;
    now: Date;
  }) {
    const payment = this.paymentRequests.get(paymentId);
    if (!payment || payment.status !== 'PENDING') return null;
    const user = this.usersById.get(payment.userId);
    if (!user) return null;

    const base =
      user.role === 'PREMIUM' && user.premiumUntil && user.premiumUntil > now
        ? user.premiumUntil
        : now;
    const nextPremiumUntil = new Date(base);
    nextPremiumUntil.setUTCMonth(nextPremiumUntil.getUTCMonth() + payment.planMonths);

    payment.status = 'APPROVED';
    payment.reviewedBy = adminId;
    payment.reviewedAt = now;

    user.role = 'PREMIUM';
    user.premiumUntil = nextPremiumUntil;
    const acc = this.accounts.get(user.id);
    if (acc) {
      acc.role = 'PREMIUM';
      acc.premiumUntil = nextPremiumUntil;
    }

    await this.writeAuditLog({
      actorId: adminId,
      action: 'PAYMENT_APPROVED',
      target: payment.id,
      meta: { userId: user.id, planMonths: payment.planMonths, premiumUntil: nextPremiumUntil.toISOString() },
    });
    return { payment, premiumUntil: nextPremiumUntil };
  }

  async rejectPaymentRequest({
    paymentId,
    adminId,
    reason,
    now,
  }: {
    paymentId: string;
    adminId: string;
    reason: string;
    now: Date;
  }) {
    const payment = this.paymentRequests.get(paymentId);
    if (!payment || payment.status !== 'PENDING') return null;
    payment.status = 'REJECTED';
    payment.rejectReason = reason;
    payment.reviewedBy = adminId;
    payment.reviewedAt = now;
    await this.writeAuditLog({
      actorId: adminId,
      action: 'PAYMENT_REJECTED',
      target: payment.id,
      meta: { userId: payment.userId, reason },
    });
    return payment;
  }

  async searchUsers(query: string) {
    const q = query.trim().toLowerCase();
    return [...this.usersById.values()]
      .filter((u) => !q || u.id.toLowerCase() === q || (u.email ?? '').toLowerCase().includes(q))
      .map(({ passwordHash: _p, totpSecretEncrypted: _t, ...rest }) => rest);
  }

  async adminUpdateUserPlan({
    userId,
    adminId,
    role,
    premiumUntil,
  }: {
    userId: string;
    adminId: string;
    role: AccountRole;
    premiumUntil: Date | null;
    now: Date;
  }) {
    const user = this.usersById.get(userId);
    if (!user) return null;
    user.role = role;
    user.premiumUntil = premiumUntil;
    const acc = this.accounts.get(userId);
    if (acc) {
      acc.role = role;
      acc.premiumUntil = premiumUntil;
    }
    await this.writeAuditLog({
      actorId: adminId,
      action: 'USER_PLAN_UPDATED',
      target: userId,
      meta: { role, premiumUntil: premiumUntil?.toISOString() ?? null },
    });
    return user;
  }

  async adminUpdateUserStatus({
    userId,
    adminId,
    status,
  }: {
    userId: string;
    adminId: string;
    status: 'ACTIVE' | 'SUSPENDED';
  }) {
    const user = this.usersById.get(userId);
    if (!user) return null;
    user.status = status;
    const acc = this.accounts.get(userId);
    if (acc) acc.status = status;
    await this.writeAuditLog({
      actorId: adminId,
      action: 'USER_STATUS_UPDATED',
      target: userId,
      meta: { status },
    });
    return user;
  }

  async listAuditLogs(limit = 100) {
    return [...this.auditLogs].reverse().slice(0, limit);
  }

  async setUserAdminTotp(userId: string, totpSecretEncrypted: string) {
    const user = this.usersById.get(userId);
    if (user) user.totpSecretEncrypted = totpSecretEncrypted;
  }

  async incrementRateLimit(key: string, windowStart: Date) {
    const id = `${key}|${windowStart.toISOString()}`;
    const count = (this.rateLimits.get(id) ?? 0) + 1;
    this.rateLimits.set(id, count);
    return count;
  }

  async cleanupRateLimits(before: Date) {
    for (const [key] of this.rateLimits) {
      const timestamp = key.slice(key.lastIndexOf('|') + 1);
      if (new Date(timestamp) < before) this.rateLimits.delete(key);
    }
  }

  async createJob(deviceId: string, downloadId?: string) {
    const id = randomUUID();
    this.jobs.set(id, { deviceId, state: 'RUNNING', downloadId });
    return id;
  }

  async finishJob(id: string, state: Exclude<JobState, 'RUNNING'>) {
    const job = this.jobs.get(id);
    if (job) this.jobs.set(id, { ...job, state });
  }

  async recordProviderError(extractorVersion: string, errorCode: string, day: Date) {
    const key = `${extractorVersion}:${errorCode}:${day.toISOString()}`;
    this.providerErrors.set(key, (this.providerErrors.get(key) ?? 0) + 1);
  }

  async createDownload(input: {
    userId: string;
    deviceId: string;
    platform: MediaPlatform;
    height: number | null;
    sizeBytes: bigint | null;
  }) {
    const downloadId = randomUUID();
    const jobId = randomUUID();
    this.downloads.set(downloadId, { ...input, status: 'STARTED', jobId });
    this.jobs.set(jobId, { deviceId: input.deviceId, state: 'RUNNING', downloadId });
    return { downloadId, jobId };
  }

  async finishDownload({
    downloadId,
    deviceId,
    status,
    sizeBytes,
  }: {
    downloadId: string;
    deviceId: string;
    status: Exclude<DownloadStatus, 'STARTED'>;
    sizeBytes?: bigint | null;
    errorCode?: string | null;
  }) {
    const download = this.downloads.get(downloadId);
    if (!download || download.deviceId !== deviceId) return false;
    this.downloads.set(downloadId, {
      ...download,
      status,
      sizeBytes: sizeBytes ?? download.sizeBytes,
    });
    const job = this.jobs.get(download.jobId);
    if (job) this.jobs.set(download.jobId, {
      ...job,
      state: status === 'COMPLETED' ? 'SUCCEEDED' : 'FAILED',
    });
    return true;
  }

  async createTikTokOAuthState(input: TikTokOAuthState) {
    this.tiktokOAuthStates.set(input.stateHash, input);
  }

  async consumeTikTokOAuthState(stateHash: string, now: Date) {
    const state = this.tiktokOAuthStates.get(stateHash);
    this.tiktokOAuthStates.delete(stateHash);
    if (!state || state.expiresAt <= now) return null;
    return { userId: state.userId, deviceId: state.deviceId, expiresAt: state.expiresAt };
  }

  async cleanupTikTokOAuthStates(before: Date) {
    for (const [hash, state] of this.tiktokOAuthStates) {
      if (state.expiresAt < before) this.tiktokOAuthStates.delete(hash);
    }
  }

  async upsertTikTokConnection(input: TikTokConnection) {
    this.tiktokConnections.set(input.userId, input);
  }

  async getTikTokConnection(userId: string) {
    return this.tiktokConnections.get(userId) ?? null;
  }

  async deleteTikTokConnection(userId: string) {
    this.tiktokConnections.delete(userId);
  }

  async createTikTokDataExport(input: TikTokDataExport) {
    this.tiktokDataExports.set(input.requestId, input);
  }

  async getTikTokDataExport(requestId: string, userId: string) {
    const item = this.tiktokDataExports.get(requestId);
    return item?.userId === userId ? item : null;
  }

  async getLatestTikTokDataExport(userId: string, deviceId: string) {
    return (
      [...this.tiktokDataExports.values()]
        .filter((item) => item.userId === userId && item.deviceId === deviceId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null
    );
  }
}
